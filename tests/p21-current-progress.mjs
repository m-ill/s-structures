import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { createModel } from '../src/core/model.js';
import { elasticPhysicalParityHash, executeProductionElastic } from '../src/compute/adapters/elasticProductionAdapter.js';
import { createElasticAnalysisService } from '../src/compute/product/elasticAnalysisService.js';
import { buildConstraintSystem, reduceConstraintMatrix } from '../src/solver/domain/constraintSystem.js';
import { runCooperativeCpuPDelta, runSecondOrderPDelta } from '../src/solver/pdelta/secondOrder.js';
import { bracketCriticalLoadScale } from '../src/solver/pdelta/stability.js';

// Independent original dot-product order. Constraint rows prune tiny values,
// so they are not interchangeable with the dense transform in this path.
function multiply(a, b) {
  return a.map(row => Array.from({ length: b[0].length }, (_, column) =>
    row.reduce((sum, x, index) => sum + Number(x || 0) * Number(b[index][column] || 0), 0)));
}
function reference(transform, matrix) {
  const transposed = transform[0].map((_, i) => transform.map(row => row[i]));
  return multiply(transposed, multiply(matrix, transform));
}

const nodes = [
  { id: 'A', x: 0, y: 0, z: 0, support: 'fixed' },
  { id: 'B', x: 0, y: 0, z: 4 }, { id: 'C', x: 4, y: 2, z: 4 },
];
const dense = buildConstraintSystem(nodes);
const sparse = buildConstraintSystem(nodes, [], { sparseThreshold: 1 });
assert.equal(sparse.storage, 'sparse-rows');
const rigid = buildConstraintSystem(nodes, [{ id: 'F', type: 'rigid', nodeIds: ['B', 'C'], center: { x: 2, y: 1 } }]);
const tiny = structuredClone(rigid);
tiny.transform[0][0] = 1e-14;
for (const seed of [0, 1, 2, 3]) {
  const K = Array.from({ length: 18 }, (_, i) => Array.from({ length: 18 }, (_, j) => {
    const n = i * 7 - j * 3 + seed;
    return n % 3 ? 0 : (n % 7) * 10 ** ((i + j) % 19 - 9);
  }));
  K[0][0] = 1e32;
  for (const constraint of [dense, rigid, tiny]) {
    assert.deepEqual(reduceConstraintMatrix(constraint, K), reference(constraint.transform, K));
  }
  assert.notDeepEqual(reduceConstraintMatrix(rigid, K), reduceConstraintMatrix(tiny, K));
  assert.deepEqual(reduceConstraintMatrix(sparse, K), reduceConstraintMatrix(dense, K));
  K[0][0] = NaN;
  for (const constraint of [dense, sparse, rigid]) {
    assert.throws(() => reduceConstraintMatrix(constraint, K), { code: 'CONSTRAINT_VALUE_NONFINITE' });
    assert.throws(() => reduceConstraintMatrix(constraint, K.slice(1)), { code: 'CONSTRAINT_FULL_SIZE' });
  }
}

const evaluations = [], scales = [];
const critical = bracketCriticalLoadScale(scale => {
  scales.push(scale);
  return [[10 - scale]];
}, [0], { referenceCompression: 1, referenceMatrix: [[10]], onProgress: event => evaluations.push(event) });
assert.equal(critical.status, 'bracketed');
assert.deepEqual(evaluations.map(e => e.scale), scales);
assert.ok(evaluations.every((e, i) => e.evaluation === i + 1));
assert.deepEqual([...new Set(evaluations.map(e => e.phase))], ['reference', 'bracket', 'bisection']);
assert.ok(Math.abs(critical.criticalLoadFactor - 10) < 1e-5);

function portal(P) {
  const m = createModel();
  m.nodes = [0, 4].flatMap((x, i) => [
    { id: 'B' + i, x, y: 0, z: 0, support: 'fixed' },
    { id: 'T' + i, x, y: 0, z: 4 },
  ]);
  m.members = [0, 1].map(i => ({
    id: 'C' + i, n1: 'B' + i, n2: 'T' + i, type: 'frame', matId: 'steel', secId: 'rcsq400',
  }));
  m.diaphragms = [{ id: 'Roof', type: 'rigid', nodeIds: ['T0', 'T1'] }];
  m.loadCases = [{ id: 'D', type: 'dead', name: 'D' }, { id: 'W', type: 'wind', name: 'W' }];
  m.loads = [
    ...[0, 1].map(i => ({ id: 'P' + i, type: 'nodal', node: 'T' + i, case: 'D', P, dir: '-z' })),
    { id: 'L', type: 'nodal', node: 'T0', case: 'W', P: 20, dir: '+x' },
  ];
  m.loadCombinations = [1, -1].map(w => ({ id: 'DW' + w, type: 'strength', name: 'DW' + w, factors: { D: 1, W: w } }));
  Object.assign(m.analysisSettings, { includeSelfWeight: false, pDeltaMethod: 'direct', responseSpectrum: { enabled: false } });
  return m;
}

for (const P of [0, 100, 1e7]) {
  const m = portal(P);
  const sync = runSecondOrderPDelta(m, { D: 1, W: 1 });
  const events = [];
  let turns = 0;
  const cooperative = await runCooperativeCpuPDelta(m, { D: 1, W: 1 }, {
    onProgress: event => events.push(event), yieldControl: () => { turns++; },
  });
  assert.equal(elasticPhysicalParityHash(cooperative), elasticPhysicalParityHash(sync));
  assert.equal(cooperative.ok, P !== 1e7);
  assert.equal(cooperative.status, P === 1e7 ? 'unstable' : 'converged');
  assert.equal(turns, events.length);
  assert.equal(events.filter(e => e.stage === 'direct-pdelta-iteration').length, sync.convergence.iterationCount);
  assert.equal(events.some(e => e.stage === 'direct-pdelta-stability'), P !== 0);
}

const events = [];
const production = await executeProductionElastic({ model: portal(100) }, {
  reportProgress: e => events.push(e), yieldControl: () => Promise.resolve(),
});
assert.equal(production.result.ok, true);
assert.equal(production.resultHash, elasticPhysicalParityHash(production.result));
assert.equal(production.execution.resourceBalanced, true);
assert.equal(production.execution.fallbackUsed, false);
assert.deepEqual(events.filter(e => e.stage === 'direct-pdelta-recovered').map(e => e.comboId), ['DW1', 'DW-1']);
assert.ok(events.every((event, i) => event.value >= (events[i - 1]?.value || 0) && !event.result));
assert.equal(events.at(-1).stage, 'complete');

for (const target of ['direct-pdelta-stability', 'direct-pdelta-iteration', 'direct-pdelta-recovered']) {
  let requested = false, cancelled = false;
  const events = [];
  await assert.rejects(executeProductionElastic({ model: portal(100) }, {
    reportProgress(e) { events.push(e.stage); if (e.stage === target) requested = true; },
    yieldControl() { if (requested) cancelled = true; },
    throwIfCancelled() { if (cancelled) throw Object.assign(Error('cancelled'), { code: 'CANCELLED' }); },
  }), { code: 'CANCELLED' });
  assert.equal(events.at(-1), target);
  assert.ok(!events.includes('complete'));
}
const service = createElasticAnalysisService({ worker: { workerFactory: (url, options) => new Worker(url, options) } });
try {
  let acknowledgement;
  const pending = service.run(portal(100), {
    runId: 'dispatch',
    onProgress(event) {
      if (event.stage === 'elastic-plan-dispatched') acknowledgement = pending.cancel();
    },
  });
  const duplicateEvents = [];
  await assert.rejects(service.run(portal(100), {
    runId: 'dispatch', onProgress: event => duplicateEvents.push(event),
  }), { code: 'COMPUTE_RUN_ACTIVE' });
  await assert.rejects(pending, { code: 'CANCELLED' });
  assert.equal((await acknowledgement).accepted, true);
  assert.deepEqual(duplicateEvents, []);
} finally {
  await service.dispose();
}
console.log('PASS direct progress, exact dense/sparse reductions, synchronous parity, instability and cancellation');
