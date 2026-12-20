import { sameWorkflowInput } from '../core/workflowIdentity.js';

const sessions = new WeakMap(), restored = new WeakMap();

// A page may load a new project into the same mutable model container.
// Keep retained previews, idempotency keys and history scoped to both identities.
export function createProjectReader(options, reset) {
  let current;
  return () => {
    const model = options.getModel();
    const { sessionId = null, modelId = null } = options.getSession?.() || {};
    const changed = !!current && (current.model !== model || current.sessionId !== sessionId || current.modelId !== modelId);
    if (changed) reset();
    // Both editors can observe the same project change at different times.
    if (model && options.getSession) {
      const previous = sessions.get(model);
      if (previous && (previous.sessionId !== sessionId || previous.modelId !== modelId)) restored.delete(model);
      sessions.set(model, { sessionId, modelId });
    }
    current = { model, sessionId, modelId };
    return { ...current, changed };
  };
}

// Undo changes the monotonic input revision. Only the exact state restored by
// an actual undo can re-enable a preceding transaction from another editor.
export function undoSource(model, identity) {
  const point = restored.get(model);
  return point && sameWorkflowInput(point.current, identity) ? point.source : identity;
}

export function matchesUndoSource(model, expected, current) {
  return sameWorkflowInput(expected, current) || sameWorkflowInput(expected, undoSource(model, current));
}

export function markInputRestored(model, source, current) {
  if (source) restored.set(model, { source, current });
  else restored.delete(model);
}

export function matchesUndoModelHash(model, expected, actual) {
  const point = restored.get(model);
  return expected === actual || (actual === point?.current.modelHash && expected === point.source.modelHash);
}

export function prepareInputCommit(model, next, reason) {
  if (!Object.isExtensible(model)
    || Object.values(Object.getOwnPropertyDescriptors(model)).some((d) => !d.configurable || !d.writable)) {
    throw Object.assign(new Error('MODEL_NOT_WRITABLE'), { code: 'MODEL_NOT_WRITABLE' });
  }
  next.meta = { ...(next.meta || {}), p19InputRevision: (model.meta?.p19InputRevision || 0) + 1 };
  for (const row of next.analysisCases || []) {
    if (row.lastRun || !['not-run', undefined].includes(row.status)) {
      row.status = 'stale';
      row.staleReason = reason;
    }
  }
}
