import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { createIndexStartupSampleModel } from '../src/examples/indexStartupSample.js';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { createWebMcpTools } from '../src/ui/webmcp/tools.js';

const projectId = 'P21-CHECKPOINT-JOBS';
function session(bridge, agent = {}) {
  const tools = createWebMcpTools({ bridge, agent });
  const get = name => tools.find(t => t.name === name);
  assert.equal(get('start_workflow_checkpoint').annotations.readOnlyHint, false);
  assert.equal(get('get_workflow_checkpoint_job').annotations.readOnlyHint, true);
  const start = (operation, requestId) => get('start_workflow_checkpoint').execute({ operation, projectId, requestId });
  const poll = handle => get('get_workflow_checkpoint_job').execute({handle});
  async function finish(handle, status) {
    for (let i = 0; i < 500; i++) {
      const row = await poll(handle);
      if (row.status !== 'running') {
        assert.equal(row.status, status, JSON.stringify(row));
        assert.equal(row.operation === 'restore' || row.operation === 'save', true);
        return row.result;
      }
      assert.equal(row.result, null);
      await delay(10);
    }
    assert.fail('Checkpoint operation did not settle');
  }
  return { start, poll, finish, get, dispose: tools.dispose };
}

// No real timer requirement for the host. Hold a write open until the first
// read and both replay paths have had a chance to inspect it.
let calls = 0, hash = 'a'.repeat(64);
const budget = createResourceBudget();
const entered = Promise.withResolvers();
const hold = Promise.withResolvers();
const bridge = {
  getResourceBudget: () => budget,
  getWorkflowInputIdentity: () => ({inputHash: hash}),
  async saveWorkflowCheckpoint() {
    calls++;
    entered.resolve();
    await hold.promise;
    return { ok: true, durable: true, projectId, designRunIds: ['A'] };
  },
  async restoreWorkflowCheckpoint() { throw Object.assign(new Error('Corrupt'), {code:'CHECKPOINT_SEGMENT_INVALID'}); },
};
const a = session(bridge), b = session(bridge);
const first = await a.start('save', 'save-1');
assert.equal(first.status, 'running');
assert.equal(first.result, undefined);
assert.equal(calls, 0);
assert.deepEqual(await a.start('save', 'save-1'), first);
await entered.promise;
assert.equal((await a.poll(first.handle)).status, 'running');
await assert.rejects(a.start('restore', 'save-1'), {code:'REQUEST_ID_CONFLICT'});
await assert.rejects(a.start('save', 'save-2'), {code:'CHECKPOINT_BUSY'});
await assert.rejects(a.get('restore_workflow_checkpoint').execute({projectId}), {code:'CHECKPOINT_BUSY'});
await assert.rejects(a.get('save_workflow_checkpoint').execute({projectId}), {code:'CHECKPOINT_BUSY'});
await assert.rejects(a.start('delete', 'invalid'), {code:'INVALID_INPUT'});
await assert.rejects(b.poll(first.handle), {code:'HANDLE_NOT_FOUND'});
hold.resolve();
const result = await a.finish(first.handle, 'completed');
assert.equal(result.durable, true);
result.designRunIds.push('mutated');
assert.deepEqual((await a.poll(first.handle)).result.designRunIds, ['A']);
assert.deepEqual(await a.start('save', 'save-1'), first);
assert.equal(calls, 1);
const failed = await a.start('restore', 'save-2');
assert.deepEqual(await a.finish(failed.handle, 'failed'), {ok:false, code:'CHECKPOINT_SEGMENT_INVALID'});
const stale = await a.start('save', 'save-3');
hash = 'b'.repeat(64);
assert.deepEqual(await a.finish(stale.handle, 'failed'), {ok:false, code:'STALE_INPUT'});
bridge.saveWorkflowCheckpoint = () => ({ok:true, projectId, durable:false});
const partial = await a.start('save', 'partial');
assert.deepEqual(await a.finish(partial.handle, 'failed'), {ok:false, code:'CHECKPOINT_NOT_VERIFIED'});
bridge.saveWorkflowCheckpoint = () => { calls++; };
const queued = await a.start('save', 'save-4');
a.dispose();
b.dispose();
await delay(10);
assert.equal(calls, 1);
await assert.rejects(a.poll(queued.handle), {code:'SESSION_DISPOSED'});
assert.equal(budget.snapshot().totalBytes, 0);

// Exercise the real serializers and legacy one-call API through an isolated
// adapter. Actual durable IndexedDB is checked in the browser pilot.
const data = new Map();
const storage = { get: k => data.get(k), put: (k,v) => data.set(k,v), delete: k => data.delete(k) };
function real() {
  const model = createIndexStartupSampleModel();
  const target = {model: () => model, location: {search:''}, SStructuresCheckpointStorage: storage};
  const api = installIndexEngineBridge(target);
  return { api, tools: session(api, target.SStructuresAgent) };
}
const saved = real(), restored = real();
try {
  const job = await saved.tools.start('save', 'save');
  const written = await saved.tools.finish(job.handle, 'completed');
  assert.ok(written.durable && written.byteLength > 0);
  const inspected = await restored.tools.get('get_workflow_checkpoint').execute({projectId});
  assert.equal(inspected.sha256, written.sha256);
  const resume = await restored.tools.start('restore', 'restore');
  const loaded = await restored.tools.finish(resume.handle, 'completed');
  assert.equal(loaded.sha256, written.sha256);
  assert.equal(loaded.designTransferAllowed, false);
  assert.equal(loaded.inputIdentity.inputHash, saved.api.getWorkflowInputIdentity().inputHash);
  const again = await saved.tools.get('save_workflow_checkpoint').execute({projectId});
  assert.ok(again.durable && again.ok);
} finally {
  for (const s of [saved, restored]) {
    s.tools.dispose();
    await s.api.disposeRuntime();
    assert.equal(s.api.getResourceState().totalBytes, 0);
  }
}
console.log('PASS WebMCP checkpoint jobs, replay, isolation, busy, stale, disposal, legacy and restore');
