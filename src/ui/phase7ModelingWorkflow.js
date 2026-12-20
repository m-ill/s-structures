import {
  gridStoryChangeSet,
  planCopyStory,
  planGridStoryModel,
} from '../modeling/gridStory.js';
import {
  inspectModelGeometry,
  planModelRepairs,
} from '../modeling/repair.js';
import {
  selectMembersByFilter,
  selectNodesByFilter,
} from '../modeling/selection.js';
import {
  applyModelChangeSet,
  validateChangeSet,
} from '../modeling/transaction.js';
import { validatePhase7LibraryReferences } from './phase7LibraryWorkflow.js';
import { stableHash } from '../core/stableHash.js';
import { workflowModelInput } from '../core/workflowIdentity.js';
import { validateModel } from '../core/validation.js';
import { canEditWorkflow } from '../platform/workflowLock.js';
import { geometryReferenceErrors } from '../modeling/geometryImpact.js';

export const PHASE7_MODELING_WORKFLOW_VERSION = 'p7-m3-native-modeling-workflow-v1';

const previews = new WeakMap();
let sequence = 0;

export function previewPhase7GridStory(model = {}, input = {}, options = {}) {
  if (!input || !canEditWorkflow(model)) return failedPreview(model, [{ code: input ? 'WORKFLOW_LOCKED' : 'GRID_PREVIEW_REQUIRED' }]);
  const assignmentErrors = explicitRoleAssignmentErrors(input);
  const plan = planGridStoryModel(input);
  if (!plan.ok || assignmentErrors.length) {
    return failedPreview(model, [...assignmentErrors, ...(plan.errors || [])], { plan });
  }
  const references = validatePhase7LibraryReferences({ ...model, members: plan.members });
  if (!references.ok) {
    return failedPreview(model, references.errors, { plan, references, warnings: references.warnings });
  }
  const changeSet = gridStoryChangeSet(model, plan, { ...options, mode: options.mode ?? input.mode });
  if (!changeSet.ok) return failedPreview(model, changeSet.errors, { plan, changeSet, references });
  const simulation = simulateGeometry(model, changeSet);
  if (!simulation.ok) return failedPreview(model, simulation.errors, { plan, changeSet, references, deleted: changeSet.deleted });
  return rememberPreview(model, 'grid', options, {
    version: PHASE7_MODELING_WORKFLOW_VERSION,
    ok: true,
    changed: false,
    model,
    plan,
    mode: changeSet.mode,
    deleted: changeSet.deleted,
    changeSet,
    preview: changeSet.preview,
    references,
    warnings: references.warnings,
    errors: [],
  });
}

export function applyPhase7GridStory(model = {}, inputOrPreview = {}, options = {}) {
  const supplied = !!inputOrPreview?.changeSet?.changes;
  const preview = supplied
    ? inputOrPreview
    : previewPhase7GridStory(model, inputOrPreview, options);
  if (!preview.ok) return { ...preview, changed: false, model };
  if (!supplied && Object.values(preview.deleted).some((ids) => ids.length)) {
    return failedPreview(model, [{ code: 'GRID_PREVIEW_REQUIRED' }], { preview, deleted: preview.deleted });
  }
  if (options.mode !== undefined && options.mode !== preview.mode) return failedPreview(model, [{ code: 'GRID_MODE_MISMATCH' }]);
  return applyPreview(model, 'grid', preview, options);
}

export function previewPhase7CopyStory(model = {}, options = {}) {
  if (!options || !canEditWorkflow(model)) return failedPreview(model, [{ code: options ? 'WORKFLOW_LOCKED' : 'COPY_PREVIEW_REQUIRED' }]);
  const changeSet = planCopyStory(model, options);
  if (!changeSet.ok) return failedPreview(model, changeSet.errors, { changeSet });
  const simulated = simulateGeometry(model, changeSet);
  if (!simulated.ok) return failedPreview(model, simulated.errors, { changeSet });
  const addedIds = new Set(changeSet.changes
    .filter((change) => change.collection === 'members' && change.op === 'add')
    .map((change) => change.id));
  const addedMembers = (simulated.model?.members || []).filter((member) => addedIds.has(member.id));
  const references = validatePhase7LibraryReferences({ ...simulated.model, members: addedMembers });
  if (!references.ok) return failedPreview(model, references.errors, { changeSet, references, warnings: references.warnings });
  return rememberPreview(model, 'copy', options, {
    version: PHASE7_MODELING_WORKFLOW_VERSION,
    ok: true,
    changed: false,
    model,
    changeSet,
    preview: changeSet.preview,
    references,
    warnings: references.warnings,
    errors: [],
  });
}

export function applyPhase7CopyStory(model = {}, inputOrPreview = {}, options = {}) {
  const preview = inputOrPreview?.changeSet?.changes
    ? inputOrPreview
    : previewPhase7CopyStory(model, { ...inputOrPreview, session: options.session });
  if (!preview.ok) return { ...preview, changed: false, model };
  return applyPreview(model, 'copy', preview, options);
}

export function selectPhase7ModelEntities(model = {}, options = {}) {
  const type = String(options.type || options.entityType || 'member').toLowerCase();
  const { type: _type, entityType: _entityType, ...filterOptions } = options;
  const filter = options.filter || filterOptions;
  const rows = type === 'node'
    ? selectNodesByFilter(model, filter)
    : selectMembersByFilter(model, filter);
  return {
    version: PHASE7_MODELING_WORKFLOW_VERSION,
    ok: true,
    changed: false,
    type: type === 'node' ? 'node' : 'member',
    count: rows.length,
    ids: rows.map((row) => row.id),
    items: clone(rows),
  };
}

export function previewPhase7ModelRepairs(model = {}, options = {}) {
  const inspection = inspectModelGeometry(model, options);
  const changeSet = planModelRepairs(model, options);
  const validation = validateChangeSet(model, changeSet.changes);
  return rememberPreview(model, 'repairs', options, {
    version: PHASE7_MODELING_WORKFLOW_VERSION,
    ok: validation.ok,
    changed: false,
    model,
    inspection,
    changeSet,
    preview: changeSet.changes.reduce((summary, change) => {
      const key = `${change.collection}.${change.op}`;
      summary[key] = (summary[key] || 0) + 1;
      return summary;
    }, {}),
    errors: validation.errors,
    warnings: [],
  });
}

export function applyPhase7ModelRepairs(model = {}, inputOrOptions = {}, options = {}) {
  const preview = inputOrOptions?.changeSet?.changes
    ? inputOrOptions
    : previewPhase7ModelRepairs(model, { ...inputOrOptions, session: options.session });
  if (!preview.ok) return { ...preview, changed: false, model };
  return applyPreview(model, 'repairs', preview, options);
}

function simulateGeometry(model, changeSet) {
  const simulated = applyModelChangeSet(model, changeSet);
  if (!simulated.ok) return simulated;
  const errors = geometryReferenceErrors(model, simulated.model, changeSet.changes);
  // Legacy standalone modeler fixtures lack a schema and the full registry.
  if (model.schemaVersion != null) errors.push(...validateModel(simulated.model).errors);
  return errors.length ? { ok: false, errors } : simulated;
}

function rememberPreview(model, kind, options, value) {
  const preview = clone({ ...value, previewId: `model-${kind}-${++sequence}` });
  if (preview.ok) {
    // A command name such as "grid-story-apply" repeats across submissions.
    preview.changeSet.id = options.transactionId || options.id || `${preview.changeSet.id}:${preview.previewId}`;
    if (!previews.has(model)) previews.set(model, new Map());
    previews.get(model).set(kind, {
      hash: stableHash(preview), source: stableHash(workflowModelInput(model)),
      session: stableHash(options.session ?? null),
    });
  }
  return preview;
}

function applyPreview(model, kind, preview, options) {
  if (!canEditWorkflow(model)) return failedPreview(model, [{ code: 'WORKFLOW_LOCKED' }]);
  const previous = previews.get(model)?.get(kind);
  if (!previous || previous.hash !== stableHash(preview)) return failedPreview(model, [{ code: 'PREVIEW_INVALID' }]);
  if (previous.session !== stableHash(options.session ?? null)) return failedPreview(model, [{ code: 'PROJECT_CHANGED' }]);
  if (previous.source !== stableHash(workflowModelInput(model))) return failedPreview(model, [{ code: 'STALE_INPUT' }]);
  const result = applyModelChangeSet(model, preview.changeSet, options);
  if (result.ok) previews.get(model).delete(kind);
  return { ...result, preview, warnings: preview.warnings || [] };
}

function explicitRoleAssignmentErrors(input) {
  const errors = [];
  for (const role of ['column', 'beam']) {
    const defaults = input.roleDefaults?.[role];
    if (!defaults?.matId) errors.push(`roleDefaults.${role}.matId:required`);
    if (!defaults?.secId) errors.push(`roleDefaults.${role}.secId:required`);
  }
  return errors;
}

function failedPreview(model, errors = [], context = {}) {
  return {
    version: PHASE7_MODELING_WORKFLOW_VERSION,
    ok: false,
    changed: false,
    code: errors[0]?.code || 'PREVIEW_INVALID',
    model: clone(model),
    errors: (errors || []).map(normalizeError),
    warnings: context.warnings || [],
    ...context,
  };
}

function normalizeError(error) {
  if (typeof error === 'string') return error;
  if (error?.code) return error;
  return { code: 'PHASE7_MODELING_PREVIEW_FAILED', detail: clone(error) };
}

function clone(value) {
  if (value == null) return value;
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}
