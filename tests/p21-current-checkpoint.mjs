import assert from 'node:assert/strict';
import {createResourceBudget} from '../src/core/resourceBudget.js';
import {sha256} from '../src/core/stableHash.js';
import {
  createWorkflowCheckpointRepository, PARTITIONED_CHECKPOINT_VERSION, WORKFLOW_CHECKPOINT_VERSION,
} from '../src/compute/product/workflowCheckpoint.js';

const rows = new Map();
let puts = 0, failAt = -1;
const storage = {
  get: async key => structuredClone(rows.get(key)),
  put: async (key, value) => {
    if (++puts === failAt) throw new Error('simulated quota');
    rows.set(key, structuredClone(value));
  },
  delete: async key => rows.delete(key),
};
const budget = createResourceBudget({maxBytes:220 * 1024**2});
const repo = createWorkflowCheckpointRepository({budget, storage});
const small = {
  modelBook:{id:'small'}, inputIdentity:{inputHash:'identity'}, interruptedJobs:[],
  catalog:{version:'v1', analyses:[], designs:[]}, reports:[],
};
const first = await repo.save('case', small);
assert.equal(rows.get('case').version, WORKFLOW_CHECKPOINT_VERSION);
const before = [...rows.keys()];
const text = '가😀\n"\\'.repeat(1_100_000);
const checks = Array.from({length:650}, (_, i) => ({i, text:'체'.repeat(14000)}));
const big = {
  ...small, catalog:{...small.catalog, designs:[{id:'D',result:{checks,approval:false}}]},
  reports:[['D',{json:text, reports:{ko:{html:'x'.repeat(8*1024**2+9)}}}]],
};
failAt = puts + 6;
await assert.rejects(repo.save('case', big), /simulated quota/);
assert.equal((await repo.inspect('case')).sha256, first.sha256);
assert.deepEqual([...rows.keys()], before, 'no orphaned parts after a failed write');
assert.equal(budget.snapshot().totalBytes, 0);

const second = await repo.save('case', big);
const saved = rows.get('case'), manifest = JSON.parse(saved.content);
assert.equal(saved.version, PARTITIONED_CHECKPOINT_VERSION);
assert.ok(manifest.segments.some(s=>s.kind === 'array' && s.part === 1));
assert.ok(manifest.segments.some(s=>s.kind === 'string' && s.part === 1));
const roundtrip = await repo.read('case');
assert.deepEqual(roundtrip.bundle.catalog, big.catalog);
assert.deepEqual(roundtrip.bundle.reports, big.reports);
assert.equal(roundtrip.sha256, second.sha256);
repo.releaseRead();
assert.equal((await repo.matches('case', big)).matches, true);
big.catalog.designs[0].result.checks.at(-1).i++;
assert.equal((await repo.matches('case', big)).matches, false);
const tail = manifest.segments.find(s=>s.kind === 'string' && s.part === 1);
const original = rows.get(tail.key);
rows.set(tail.key, {content:original.content.slice(0,-1) + 'x'});
await assert.rejects(repo.read('case'), {code:'CHECKPOINT_HASH_MISMATCH'});
assert.equal(budget.snapshot().totalBytes, 0);
rows.set(tail.key, original);
for (const mutate of [
  m=>m.segments.splice(m.segments.findIndex(s=>s.part===1), 1),
  m=>m.segments.find(s=>s.part===1).part=0,
  m=>m.segments.at(-1).path=['catalog','__proto__','polluted'],
]) {
  const altered = structuredClone(manifest);
  mutate(altered);
  const content = JSON.stringify(altered);
  rows.set('case', {...saved, content, sha256:sha256(content)});
  await assert.rejects(repo.read('case'), {code:'CHECKPOINT_MANIFEST_INVALID'});
}
assert.equal({}.polluted, undefined);
rows.set('case', saved);
await repo.save('case', small);
assert.equal(rows.size, before.length);
assert.equal(budget.snapshot().totalBytes, 0);
console.log('PASS v2/v3 checkpoint round trip, late-part corruption, staged cleanup, failed overwrite, bounded I/O');
