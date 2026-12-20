import { createResourceBudget, retainedBytes } from '../core/resourceBudget.js';
import { stableHash } from '../core/stableHash.js';
import { createWorkflowInputIdentity, sameWorkflowInput } from '../core/workflowIdentity.js';
import { validateModel } from '../core/validation.js';
import { canEditWorkflow } from '../platform/workflowLock.js';
import { applyModelChangeSet, commitModelTransaction } from './transaction.js';
import { fail } from './designInputCommands.js';
import { createProjectReader, markInputRestored, matchesUndoSource, prepareInputCommit, undoSource } from './inputHistory.js';
import { coincidentNodes, geometryImpact, geometryReferenceErrors } from './geometryImpact.js';
import { geometryChanges, validateAddedLoads } from './geometryPatchInputs.js';

export const GEOMETRY_PATCH_VERSION = 'geometry-patch-v1';
const copy = (value) => structuredClone(value);
const blocked = (error) => ({
  ok: false, changed: false, status: 'blocked', code: error.code || 'GEOMETRY_PATCH_FAILED',
  message: error.message, details: copy(error.details ?? null),
});

function compile(model, request) {
  const changes = geometryChanges(model, request);
  const result = applyModelChangeSet(model, { id: request.requestId, changes });
  if (!result.ok) fail('TRANSACTION_INVALID', result.errors);
  const next = result.model, impact = geometryImpact(model, next, changes);
  validateAddedLoads(next, changes);
  if (changes.every((row) => row.op === 'update') && stableHash(model) === stableHash(next)) fail('NO_CHANGES');
  const touched = new Set(changes.filter((row) => row.collection === 'nodes').map((row) => row.id));
  const conflicts = coincidentNodes(next.nodes.filter((node) => !touched.has(node.id)), next.nodes.filter((node) => touched.has(node.id)));
  if (conflicts.length) fail('DUPLICATE_NODE_COORDS', conflicts);
  const validation = validateModel(next);
  const errors = [...geometryReferenceErrors(model, next, changes), ...validation.errors];
  if (errors.length) fail('MODEL_VALIDATION_FAILED', { errors, impact });
  const idMap = changes.map(({ collection, op, id }) => ({
    collection, beforeId: op === 'add' ? null : id, afterId: op === 'remove' ? null : id,
  }));
  return { next, inverse: result.transaction.inverse, details: { changes, idMap, impact, warnings: validation.warnings } };
}

export function createGeometryPatchService(options) {
  const budget = options.budget || createResourceBudget(), owner = budget.nextOwner('geometry-patches');
  const getIdentity = (model) => options.getIdentity?.(model) || createWorkflowInputIdentity({ model });
  let history = [], requests = new Map(), plan = null, sequence = 0;
  function dispose() {
    plan = null;
    history.length = 0;
    requests.clear();
    budget.release(owner);
  }
  const readProject = createProjectReader(options, dispose);
  function account(pending, entries, records) {
    if (!pending && !entries.length && !records.size) budget.release(owner);
    else budget.reserve(owner, retainedBytes([pending, entries, records]));
  }
  function commitState(model, next, entries, records) {
    account(null, entries, records);
    try {
      if (!commitModelTransaction(model, { ok: true, model: next })) fail('COMMIT_FAILED');
    } catch (error) { account(plan, history, requests); throw error; }
    plan = null;
    history = entries;
    requests = records;
  }
  function editable(model) {
    if (!model || !canEditWorkflow(model)) fail('WORKFLOW_LOCKED');
    if (options.canEdit && options.canEdit(model) !== true) fail('EDIT_FORBIDDEN');
  }
  function notify(receipt) {
    try { options.onCommitted?.(copy(receipt)); }
    catch (error) { return { ...copy(receipt), notificationWarning: error.message }; }
    return copy(receipt);
  }

  function preview(request) {
    try {
      const { model, sessionId, modelId } = readProject();
      editable(model);
      const sourceIdentity = getIdentity(model);
      if (request?.inputHash !== undefined && request.inputHash !== sourceIdentity.inputHash) fail('STALE_INPUT');
      if ((request?.sessionId !== undefined && sessionId !== request.sessionId)
        || (request?.modelId !== undefined && modelId !== request.modelId)) fail('PROJECT_CHANGED');
      const { next, details } = compile(model, request);
      if (requests.has(request.requestId)) fail('REQUEST_ID_CONFLICT');
      const value = {
        ok: true, changed: false, status: 'ready', version: GEOMETRY_PATCH_VERSION, id: 'geometry-' + (++sequence),
        requestId: request.requestId, sourceIdentity, sessionId, modelId, units: request.units,
        ...details, affectedMemberIds: details.impact.affectedMemberIds, affectedNodeIds: details.impact.affectedNodeIds,
        geometry: { nodes: next.nodes, members: next.members, stories: next.stories },
      };
      const candidate = { id: value.id, hash: stableHash(value), request: copy(request), sourceIdentity };
      const previous = plan;
      account(candidate, history, requests);
      plan = candidate;
      // Rendering has its own capacity limit. Keep the previous preview valid
      // until its replacement has been accepted by the native viewer too.
      try {
        const shown = options.showPreview?.(value);
        if (shown?.ok === false) fail(shown.code || 'PREVIEW_DISPLAY_FAILED');
      } catch (error) {
        plan = previous;
        account(previous, history, requests);
        throw error;
      }
      if (previous) options.retireDraft?.(previous.id);
      return copy(value);
    } catch (error) { return blocked(error); }
  }

  function discard(input) {
    try {
      const id = input?.id;
      const { changed } = readProject();
      if (changed) fail('PROJECT_CHANGED');
      if (!plan || id !== plan.id) fail('PREVIEW_INVALID');
      account(null, history, requests);
      plan = null;
      options.retireDraft?.(id);
      return { ok: true, changed: false, discarded: true, id };
    } catch (error) { return blocked(error); }
  }

  function apply(value) {
    try {
      const { model, changed, sessionId, modelId } = readProject();
      if (changed) fail('PROJECT_CHANGED');
      editable(model);
      const prior = requests.get(value?.requestId);
      if (prior && prior.hash === stableHash(value)) return { ...copy(prior.receipt), changed: false, replayed: true };
      if (!plan || value?.id !== plan.id || plan.hash !== stableHash(value)) fail('PREVIEW_INVALID');
      const sourceIdentity = getIdentity(model);
      if (!sameWorkflowInput(plan.sourceIdentity, sourceIdentity)) fail('STALE_INPUT');
      if (requests.size >= 256) fail('REQUEST_HISTORY_LIMIT');
      const { requestId } = plan.request;
      const { next, inverse, details } = compile(model, plan.request);
      const { impact } = details;
      prepareInputCommit(model, next, 'geometry-patch');
      const inputIdentity = getIdentity(next);
      const receipt = { ok: true, changed: true, version: GEOMETRY_PATCH_VERSION, transactionId: plan.id,
        requestId, sessionId, modelId, sourceIdentity, inputIdentity, ...details,
        affectedNodeIds: impact.affectedNodeIds, affectedMemberIds: impact.affectedMemberIds, undoDepth: Math.min(20, history.length + 1) };
      const entry = { requestId, inverse, sourceIdentity: undoSource(model, sourceIdentity), afterIdentity: inputIdentity };
      const record = { hash: plan.hash, receipt };
      commitState(model, next, [...history, entry].slice(-20), new Map(requests).set(requestId, record));
      return notify(receipt);
    } catch (error) { return blocked(error); }
  }

  function undo(input) {
    try {
      const { expectedRequestId, expectedTransactionId } = input || {};
      const { model, changed, sessionId, modelId } = readProject();
      if (changed) fail('UNDO_STALE');
      editable(model);
      const row = history.at(-1);
      if (!row) fail('UNDO_EMPTY');
      const receipt = requests.get(row.requestId).receipt;
      if (row.requestId !== expectedRequestId || (expectedTransactionId !== undefined && expectedTransactionId !== receipt.transactionId)) fail('UNDO_TARGET_MISMATCH');
      const sourceIdentity = getIdentity(model);
      if (!matchesUndoSource(model, row.afterIdentity, sourceIdentity)) fail('UNDO_STALE');
      // Restore only the touched rows. A solve performed after the patch may
      // have published a newer lastRun on an otherwise unchanged input.
      const restored = applyModelChangeSet(model, row.inverse);
      if (!restored.ok) fail('UNDO_STALE', restored.errors);
      const next = restored.model;
      prepareInputCommit(model, next, 'geometry-patch-undo');
      const inputIdentity = getIdentity(next);
      const idMap = receipt.idMap.map(({ collection, beforeId, afterId }) => ({ collection, beforeId: afterId, afterId: beforeId }));
      const impact = geometryImpact(model, next, idMap.map(({ collection, beforeId, afterId }) => ({
        collection, id: afterId ?? beforeId, op: beforeId == null ? 'add' : afterId == null ? 'remove' : 'update',
      })));
      const record = { ...requests.get(row.requestId), receipt: { ...receipt, undone: true } };
      commitState(model, next, history.slice(0, -1), new Map(requests).set(row.requestId, record));
      markInputRestored(model, row.sourceIdentity, inputIdentity);
      return notify({ ok: true, version: GEOMETRY_PATCH_VERSION, changed: true, undoneRequestId: row.requestId,
        sessionId, modelId, sourceIdentity, inputIdentity, idMap, impact, undoDepth: history.length,
        affectedMemberIds: receipt.affectedMemberIds, affectedNodeIds: receipt.affectedNodeIds });
    } catch (error) { return blocked(error); }
  }

  return Object.freeze({ preview, apply, discard, undo, dispose,
    matchesDraft(id, inputHash) {
      readProject();
      return !!plan && plan.id === id && plan.sourceIdentity.inputHash === inputHash;
    },
    hasRetainedState() { readProject(); return !!(plan || history.length || requests.size); },
  });
}
