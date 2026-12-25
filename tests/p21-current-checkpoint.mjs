import assert from 'node:assert/strict';
import {createResourceBudget, retainedBytes} from '../src/core/resourceBudget.js';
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
// One huge array item is split by index and then by key, with holes and
// adjacent nulls materialized exactly as they would be in JSON.
const oversized = {text:'가'.repeat(8 * 1024**2 + 1)};
const nested = {...small, reports:[['D', {items:[null, oversized, {i:3}]}]]};
await repo.save('case', nested);
const fragments = JSON.parse(rows.get('case').content).segments;
assert.ok(fragments.every(s => s.characters <= 8 * 1024**2));
assert.ok(fragments.some(s => s.kind === 'string' && s.part > 0 && s.path.at(-2) === 1));
assert.deepEqual((await repo.read('case')).bundle.reports, nested.reports);
repo.releaseRead();
assert.equal((await repo.matches('case', nested)).matches, true);
const immutableKeys = [...rows.keys()];
await assert.rejects(repo.save('case', {...small, reports:[['D', {items:[oversized,...Array(1024)]}]]}),
  {code:'CHECKPOINT_SEGMENT_LIMIT'});
assert.deepEqual([...rows.keys()], immutableKeys);
assert.equal(budget.snapshot().totalBytes, 0);

// Equal references on the write side become independent objects after JSON
// decoding. Check both the new reservation and compatibility with an older
// v2 manifest recording only the size of the original, shared object.
const shared = {message:'결과'.repeat(8000), note:'😀"\\\t\n\u0001\ud800',
  values:[true,false,null,-1.37e-9,Array.from({length:11},(_,i)=>({[i]:i}))]};
const aliases = {...small, reports:[['D', {items:Array(8).fill(shared)}]]};
await repo.save('case', aliases);
const stored = rows.get('case'), old = JSON.parse(stored.content);
assert.equal(stored.version, WORKFLOW_CHECKPOINT_VERSION);
const list = old.segments.find(s => s.path.at(-1) === 'items');
const decoded = JSON.parse(rows.get(list.key).content);
assert.equal(list.retainedBytes, retainedBytes(decoded));
assert.ok(list.retainedBytes > retainedBytes(aliases.reports[0][1].items));
const replaceHeader = manifest => {
  const content = JSON.stringify(manifest);
  rows.set('case', {...stored, content, sha256:sha256(content)});
};
// Hold a previous analysis while loading the saved result. The retained
// reservation includes the incoming segment. The I/O owner must still cover
// all transient bytes, even at the exact admission boundary.
const previousSolve = 18000;
async function exerciseBoundary(header, decodedRetained, legacy = false) {
  let retained = 4096;
  const trace = header.segments.map(s => {
    retained += decodedRetained.get(s.key);
    const io = s.characters * 12 + 4096;
    return {key:s.key, retained, io, total:previousSolve+retained+io};
  });
  const end = trace.at(-1);
  assert.equal(end.total, Math.max(...trace.map(t => t.total)));
  for (const deficit of [1, 0]) {
    const tracker = createResourceBudget({maxBytes:end.total-deficit});
    tracker.reserve('prior',previousSolve);
    const observed = [];
    const reader = createWorkflowCheckpointRepository({budget:tracker,storage:{
      ...storage, async get(key) {
        if (key !== 'case') {
          const {owners} = tracker.snapshot();
          const owned = name => Object.entries(owners).find(([k]) => k.startsWith(name+':'))?.[1];
          observed.push({key, retained:owned('checkpoint-read'), io:owned('checkpoint-io')});
        }
        return storage.get(key);
      },
    }});
    if (deficit) {
      const parse = JSON.parse, body = rows.get(end.key).content;
      let expanded = false;
      try {
        JSON.parse = (value,...args) => {
          if (value === body) expanded = true;
          return parse(value,...args);
        };
        await assert.rejects(reader.read('case'), error => {
          assert.equal(error.code,'MANAGED_MEMORY_BUDGET_EXCEEDED');
          assert.match(error.details.owner, legacy ? /^checkpoint-read:/ : /^checkpoint-io:/);
          return true;
        });
      } finally {
        JSON.parse = parse;
      }
      assert.equal(expanded,false,'reject before expanding the last segment');
      // A current header blocks before fetching. An underestimated legacy
      // header is corrected after fetching and before parsing.
      assert.equal(observed.length, trace.length-(legacy?0:1));
    } else {
      const r = await reader.read('case');
      assert.deepEqual(r.bundle.reports,aliases.reports);
      assert.notEqual(r.bundle.reports[0][1].items[0],r.bundle.reports[0][1].items[1]);
      if (!legacy) assert.deepEqual(observed,trace.map(({key,retained,io})=>({key,retained,io})));
      assert.equal(tracker.snapshot().peakBytes,end.total);
      assert.equal(tracker.snapshot().totalBytes,previousSolve+end.retained);
      reader.releaseRead();
    }
    assert.deepEqual(tracker.snapshot().owners,{prior:previousSolve});
  }
}
const decodedRetained = new Map(old.segments.map(s=>[s.key,retainedBytes(JSON.parse(rows.get(s.key).content))]));
assert.equal(old.segments.at(-1).key,list.key);
await exerciseBoundary(old,decodedRetained);
assert.deepEqual(rows.get('case'),stored);
list.retainedBytes = retainedBytes(aliases.reports[0][1].items);
replaceHeader(old);
await exerciseBoundary(old,decodedRetained,true);
const legacyDecoded = await repo.read('case');
assert.ok(budget.snapshot().totalBytes >= retainedBytes(legacyDecoded.bundle));
assert.notEqual(legacyDecoded.bundle.reports[0][1].items[0], legacyDecoded.bundle.reports[0][1].items[1]);
repo.releaseRead();

// A damaged older manifest cannot remove segments from a different project.
await repo.save('other', small);
const otherKey = JSON.parse(rows.get('other').content).segments[0].key;
old.segments[0].key = otherKey;
replaceHeader(old);
await assert.rejects(repo.save('case', small), {code:'CHECKPOINT_MANIFEST_INVALID'});
await assert.rejects(repo.save(otherKey, small), {code:'CHECKPOINT_PROJECT_ID_RESERVED'});
assert.equal((await repo.inspect('other')).durable, true);
assert.equal(budget.snapshot().totalBytes, 0);
console.log('PASS v2/v3 checkpoint, nested arrays, decoded alias accounting, isolation, rollback and bounded I/O');
