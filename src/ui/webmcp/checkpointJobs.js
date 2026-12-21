import { id, choice } from './schemas.js';

// A large verified checkpoint can outlive a single WebMCP call. Dispatch on a
// new task so the acknowledgement is observable even before partitioning starts.
// The bridge still owns the transaction, validation and exclusive writer lock.
export function checkpointJobs({ tool, object, bridge, active, identity, once, save, get, handles, fail }) {
  const kind = 'checkpoint';
  let pending = null;
  const binding = { isCurrent: active };

  function start(args) {
    return once(kind, args, () => {
      if (pending) fail('CHECKPOINT_BUSY');
      const { operation, projectId } = args;
      const inputHash = identity().inputHash;
      const initial = { operation, projectId, status: 'running', result: null };
      const handle = save(kind, initial);
      function finish(result) {
        if (!active()) return;
        const value = { ...initial, status: result.ok ? 'completed' : 'failed', result };
        // Account for the returned metadata. The checkpoint itself belongs to
        // the repository, never to a WebMCP handle.
        try {
          handles.setCopy(handle, { kind, value });
        } catch {
          initial.status = 'failed';
          initial.result = { ok: false, code: 'CHECKPOINT_STATUS_UNAVAILABLE' };
        }
      }
      const timer = setTimeout(async () => {
        if (!active()) return;
        try {
          if (identity().inputHash !== inputHash) fail('STALE_INPUT');
          const result = operation === 'save'
            ? await bridge.saveWorkflowCheckpoint({ projectId })
            : await bridge.restoreWorkflowCheckpoint({ projectId }, binding);
          if (!result?.ok) fail(result?.code || 'CHECKPOINT_FAILED');
          if (result.projectId !== projectId || (operation === 'save' && result.durable !== true)) {
            fail('CHECKPOINT_NOT_VERIFIED');
          }
          finish(result);
        } catch (error) {
          finish({ ok: false, code: error?.code || 'CHECKPOINT_FAILED' });
        } finally {
          pending = null;
        }
      }, 0);
      pending = { timer };
      return Object.freeze({ ok: true, handle, operation, projectId, status: 'running' });
    });
  }

  return {
    tools: [
      tool('start_workflow_checkpoint',
        'Start saving or restoring a browser checkpoint. Prefer this for large projects. Restore replaces the model in an empty session. Poll get_workflow_checkpoint_job before reloading or editing. A running response does not confirm storage.',
        object({ operation: choice('save', 'restore'), projectId: id, requestId: id },
          ['operation', 'projectId', 'requestId']), false, start),
      tool('get_workflow_checkpoint_job',
        'Read a checkpoint job in this document. Require completed and result.ok. A failed job includes result.code. A saved checkpoint must have durable=true. No write or retry.',
        object({ handle: id }, ['handle']), true,
        ({ handle }) => ({ ok: true, ...structuredClone(get(handle, kind)) })),
    ],
    // Do not let direct calls overtake a queued operation in the same session.
    saveNow(args) {
      if (pending) fail('CHECKPOINT_BUSY');
      return bridge.saveWorkflowCheckpoint(args);
    },
    restoreNow(args) {
      if (pending) fail('CHECKPOINT_BUSY');
      return bridge.restoreWorkflowCheckpoint(args, binding);
    },
    dispose() {
      if (pending) clearTimeout(pending.timer);
      pending = null;
    },
  };
}
