// Synthetic tilted cantilever. Cross-check the story screen, independent
// load resultants, and all six solved support reactions. kN, m, kN·m.
import assert from 'node:assert/strict';
import { createModel } from '../../src/core/model.js';
import { buildPDeltaPracticeValidation } from '../../src/platform/pDeltaPracticeValidation.js';
import { buildAdvancedElasticTrace } from '../../src/results/advancedElasticTrace.js';
import { buildIndexResultViewModel, renderIndexResultsMarkup } from '../../src/ui/indexResultsPanel.js';
import { analyzeModel } from '../../src/compute/product/elasticAnalysisWorkflow.js';
import {
  lateralFloorLoads, storyShearVectors, buildPDeltaDesignSummary,
} from '../../src/solver/pdelta/combinations.js';

function near(x, expected, eps = 1e-9) {
  assert.ok(Number.isFinite(x) && Math.abs(x - expected) <= eps * Math.max(1, Math.abs(expected)),
    String(x) + ' vs ' + String(expected));
}

function tilted(load, factor = 1, pDeltaMethod = 'off') {
  const m = createModel();
  Object.assign(m.analysisSettings, {
    includeSelfWeight: false, pDeltaMethod, responseSpectrum: { enabled: false },
  });
  m.nodes = [{ id: 'A', x: 0, y: 0, z: 0, support: 'fixed' }, { id: 'B', x: 3, y: -2, z: 6 }];
  m.members = [{ id: 'C', n1: 'A', n2: 'B', type: 'frame', matId: 'concrete', secId: 'rc3050' }];
  m.loads = [{ id: 'P', case: 'D', member: 'C', ...load }];
  m.loadCombinations = [{ id: 'U', type: 'strength', name: 'U', factors: { D: factor } }];
  return m;
}

const factors = { D: 1 };
const trap = { type: 'trapezoid', w1: 12, w2: 17, from: .2, to: .9 };
for (const method of ['off', 'direct']) {
  const m = tilted({ ...trap, coordinate: 'local', dir: '-x' }, 1, method);
  const result = analyzeModel(m);
  assert.equal(result.byCombo.U.ok, true);
  const design = method === 'off' ? result.pDeltaDesignScreening : result.pDelta.design;
  const rows = design.storyRows;
  near(rows.find(r => r.direction === 'X').storyShearSigned, -17.36);
  near(rows.find(r => r.direction === 'Y').storyShearSigned, 17.36 * 2 / 3);
  near(rows[0].gravityLoad, 71.05);
  assert.equal(design.designEligibility.eligible, true);
  for (const row of rows) near(row.theta, row.gravityLoad * row.storyDrift / (row.height * row.storyShear));
}

// Integrate the load and the spatial first moment by independent two-point
// Gauss quadrature. Keep signed trapezoids, including zero net force.
function integrate(load, L) {
  if (load.type === 'point') return [load.P, load.P * (load.t ?? load.at ?? .5)];
  const a = load.from ?? 0, b = load.to ?? 1;
  let f = 0, m = 0;
  for (const s of [-1, 1]) {
    const u = (1 + s / Math.sqrt(3)) / 2, r = a + (b - a) * u;
    const q = load.type === 'trapezoid' ? load.w1 + (load.w2 - load.w1) * u
      : load.shape === 'asc' ? load.w * r : load.shape === 'desc' ? load.w * (1 - r) : load.w;
    const df = q * L * (b - a) / 2;
    f += df;
    m += r * df;
  }
  return [f, m];
}

const eX = [3 / 7, -2 / 7, 6 / 7];
const eY = [-18, 12, 13].map(x => x / (7 * Math.sqrt(13)));
const eZ = [-2, -3, 0].map(x => x / Math.sqrt(13));
const neg = a => a.map(x => -x);
const directions = [
  [{ dir: '+x' }, [1, 0, 0]],
  [{ direction: [0, -3, 4], coordinateSystem: 'world' }, [0, -.6, .8]],
  [{ coordinate: 'local', dir: '-x' }, neg(eX)],
  [{ coord: 'member-local', dir: '+y' }, eY],
  [{ coordinate: 'local', dir: '-z' }, neg(eZ)],
  [{ coordinate: 'local', dir: '+y' }, eZ, { roll: 90 }],
  [{ coordinate: 'local', direction: [0, 3, 4] }, eZ.map((z, i) => .6 * eY[i] + .8 * z)],
];
const loads = [
  { type: 'point', t: .37, P: -4 },
  { type: 'udl', w: 1.5 },
  { type: 'udl', w: -3.4, shape: 'asc' },
  { type: 'udl', w: 3.4, shape: 'desc' },
  { type: 'udl-partial', w: 2.5, from: .11, to: .4 },
  trap, { ...trap, w1: -9, w2: 9 },
];
let solves = 0;
for (const [dir, axis, localAxis] of directions) for (const force of loads) {
  const factor = -1.3, m = tilted({ ...force, ...dir }, factor);
  if (localAxis) m.members[0].localAxis = localAxis;
  const copy = structuredClone(m);
  const [p, first] = integrate(force, 7);
  const map = lateralFloorLoads(m, m.loadCombinations[0].factors);
  const reaction = analyzeModel(m).byCombo.U.reactions.A;
  assert.deepEqual(m, copy);
  for (const [i, key] of ['x', 'y', 'z'].entries()) {
    const j = (i + 1) % 3, k = (i + 2) % 3;
    near(reaction['r' + key], -factor * p * axis[i]);
    near(reaction['rm' + key], -factor * 7 * first * (eX[j] * axis[k] - eX[k] * axis[j]));
    if (key === 'z') continue;
    const high = map.get(6)?.[key] ?? 0, low = map.get(0)?.[key] ?? 0;
    near(high + low, factor * p * axis[i]);
    near(high, factor * first * axis[i]);
  }
  solves++;
}

{
  // A vertical member with a rotated reference vector, descending member
  // order, an at alias, and axial end offsets. Forces go to joint levels.
  const m = tilted({ type: 'udl', w: 5, coordinate: 'local', dir: '+y', shape: 'asc' });
  Object.assign(m.nodes[1], { x: 0, y: 0 });
  Object.assign(m.members[0], {
    n1: 'B', n2: 'A', localAxis: { refVector: [0, 1, 0] }, endOffset: { i: .4, j: .2 },
  });
  m.loads.push({ type: 'point', case: 'D', member: 'C', at: .25, P: 8, dir: '+x' });
  const map = lateralFloorLoads(m, factors);
  near(map.get(6).x, 6); near(map.get(0).x, 2);
  near(map.get(6).y, 5 * 5.4 / 6); near(map.get(0).y, 5 * 5.4 / 3);
}
{
  const m = tilted({ type: 'point', t: 0, P: 4, dir: '-x' });
  m.nodes.push({ id: 'H', x: 3, y: 2, z: 6 }, { id: 'I', x: 2, y: 4, z: 2 });
  m.members.push({ id: 'beam', n1: 'B', n2: 'H' });
  m.loads.push(
    { type: 'point', case: 'D', t: 1, P: 12, member: 'C', dir: '+y' },
    { type: 'udl-partial', case: 'L', w: 5, from: .3, to: .8, member: 'beam', coordinate: 'local', dir: '-x' },
    { type: 'nodal', case: 'D', node: 'I', direction: [3, 4, 0], P: 10 },
    { type: 'mmoment', case: 'L', member: 'C', coordinate: 'local', axis: 'x', M: 12 },
    { type: 'temperature', case: 'D', member: 'C', coordinate: 'local', dT: 40 },
    { type: 'nodal', case: 'W', node: 'I', P: 100, dir: '+x' },
  );
  const f = { D: 1, L: -.5 };
  const floor = lateralFloorLoads(m, f), shear = storyShearVectors(m, f, [0, 2, 6]);
  near(floor.get(0).x, -4);
  near(shear.get(6).x, 0); near(shear.get(6).y, 17);
  near(shear.get(2).x, 6); near(shear.get(2).y, 25);
}
{
  const m = tilted({ ...trap, coordinate: 'global', dir: '-z' });
  assert.equal(lateralFloorLoads(m, factors).size, 0);
  const summary = analyzeModel(m).pDeltaDesignScreening;
  assert.ok(summary.storyRows.length > 0);
  assert.ok(summary.storyRows.every(row => row.status === 'N/A' && row.theta === null && row.bDelta === null));
  assert.equal(summary.summary.status, 'N/A');
  assert.equal(summary.summary.governing, null);
  for (const row of [...summary.rows, summary.summary]) {
    assert.equal(row.maxTheta, null);
    assert.equal(row.maxBDelta, null);
  }
}
// Propagate an unavailable ratio through the validation, exported trace and
// actual results table without confusing it with a valid zero.
for (const dir of ['-z', '+x']) {
  const m=tilted({ ...trap, coordinate:'global', dir }, 1, 'direct');
  const r=analyzeModel(m);
  assert(r.ok);
  const view=buildIndexResultViewModel(m, r, {activeTab:'pdelta'});
  const validation=buildPDeltaPracticeValidation(m, r);
  const trace=buildAdvancedElasticTrace(m, r);
  const na=dir==='-z';
  assert.equal(validation.designMaxTheta, na ? null : 0);
  assert.equal(validation.designMaxBDelta, na ? null : 1);
  assert.equal(trace.summary.pDeltaMaxTheta, na ? null : 0);
  const table=renderIndexResultsMarkup(view).split('Design P-Delta Summary')[1].split('</table>')[0];
  assert.equal(table.match(/<th>/g).length, 8);
  for (const row of table.match(/<tr><td>.*?<\/tr>/g)) {
    assert.equal(row.match(/<td>/g).length, 8);
    if (row.includes('N/A')) assert.equal(row.match(/<td>-<\/td>/g).length, 5);
  }
  assert.equal(table.includes('0 kN-m'), !na);
}
// An unavailable row appears first, then a valid Y row, including true
// zero amplification demand or a theta for which B-delta is undefined.
for (const theta of [0, .04, 1, 1.1]) {
  const model = {
    nodes: ['A', 'B', 'C'].map((id, z) => ({ id, x: 0, y: 0, z })),
    members: [{ id: 'AB', n1: 'A', n2: 'B' }, { id: 'BC', n1: 'B', n2: 'C' }],
    loads: [{ id: 'F', case: 'E', type: 'nodal', node: 'B', dir: '+y', P: 10 }],
  };
  const combinations = [{ id: 'none', factors: {} }, { id: 'E', factors: { E: 1 } }];
  const state = { converged: true, result: {
    ok: true, disp: { A: [0, 0], B: [20, theta], C: [25, 30] },
    memberResults: { AB: { N: [-10, -10] }, BC: { N: [-10, -10] } },
  } };
  const out = buildPDeltaDesignSummary(model, combinations, { none: state, E: state });
  assert.equal(out.summary.governing.comboId, 'E');
  assert.equal(out.summary.governing.direction, 'Y');
  assert.equal(out.summary.governing.governingStory, 'ST1');
  assert.ok(out.rows.filter(r => r.status === 'N/A').every(r => r.maxTheta === null && r.maxBDelta === null));
  for (const row of [out.summary.governing, out.summary]) {
    near(row.maxTheta, theta);
    near(row.maxPDeltaShear, theta * 10);
    near(row.maxPDeltaMoment, theta * 10);
    if (theta < 1) near(row.maxBDelta, 1 / (1 - theta));
    else {
      assert.equal(row.maxBDelta, null);
      assert.equal(row.status, 'NG');
      assert.equal(out.designEligibility.eligible, false);
    }
  }
}
for (const [partial, code] of [
  [{ to: .1 }, 'INVALID_MEMBER_LOAD_RANGE'],
  [{ w2: Infinity }, 'NONFINITE_LOAD_COMPONENT'],
  [{ direction: [0, 0, 0] }, 'INVALID_LOAD_DIRECTION'],
  [{ coordinate: 'unsupported' }, 'UNSUPPORTED_LOAD_COORDINATE_SYSTEM'],
  [{ member: 'missing' }, 'LOAD_MEMBER_REFERENCE_INVALID'],
  [{ type: 'point', P: 7, t: 1.1 }, 'INVALID_MEMBER_LOAD_POSITION'],
  [{ type: 'udl', w: 5, shape: 'other' }, 'UNSUPPORTED_MEMBER_LOAD_SHAPE'],
]) {
  const m = tilted({ ...trap, dir: '+x', ...partial });
  const summary = buildPDeltaDesignSummary(m, m.loadCombinations,
    { U: { result: { ok: true }, converged: true } }, m.analysisSettings);
  assert.equal(summary.designEligibility.eligible, false);
  assert.equal(summary.designEligibility.reason, 'PDELTA_FLOOR_LOAD_INVALID');
  assert.equal(summary.floorLoadIssues[0].code, code);
  assert.throws(() => lateralFloorLoads(m, factors), { code });
  assert.equal(lateralFloorLoads(m, { D: 0 }).size, 0);
}
console.log(JSON.stringify({ suite: 'floor-loads-42', solves, modes: ['off', 'direct'], ok: true }));
