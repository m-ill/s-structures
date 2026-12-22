import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStoryDriftTrace } from '../src/results/story/drift.js';
import { buildStoryShearTrace } from '../src/results/story/shear.js';
import { buildStoryOverturningTrace } from '../src/results/story/overturning.js';
import { buildRsaStoryResponse } from '../src/results/story/rsaResponse.js';
import { buildPhase6M4ResultTrace } from '../src/results/phase6M4Trace.js';
import { analyzeDynamics } from '../src/dynamics/modal.js';
import { createTwoStoryElasticFrameModel } from '../src/index.js';

const units = { length: 'm', force: 'kN', moment: 'kN.m' };
const model = { units, nodes: [0, 3, 6].map((z, i) => ({ id: 'N' + i, x: 0, y: 0, z })) };
const close = (actual, expected) => assert.ok(Number.isFinite(actual)
  && Math.abs(actual - expected) <= 1e-11 * Math.max(Math.abs(expected), 1), [actual, expected].join(' != '));
const rows = (a, b) => model.nodes.map(({ id }, i) => ({ nodeId: id, vector: [[0, a, b][i], 0, 0] }));

function fixture() {
  const responses = [
    { mode: 'A', period: 1, nodalDisplacements: rows(1, 2), nodalInertiaForces: rows(10, 20) },
    { mode: 'B', period: 0.5, nodalDisplacements: rows(1, -1), nodalInertiaForces: rows(3, -1) },
  ];
  return { method: 'SRSS', modal: [{ direction: 'x', responses }], combined: { x: { method: 'SRSS' } },
    provenance: { modeIds: ['A', 'B'], analysisCaseId: 'RSA' } };
}

function twoDirections() {
  const rsa = fixture();
  rsa.combined.y = {};
  rsa.modal.push({ direction: 'y', responses: structuredClone(rsa.modal[0].responses).reverse() });
  return rsa;
}

function blocked(input, rsa, options = {}, code = null) {
  for (const build of [buildRsaStoryResponse, buildStoryDriftTrace, buildStoryShearTrace, buildStoryOverturningTrace]) {
    const out = build(input, { dynamics: { rsa }, byCombo: { STATIC: { disp: { N2: [999, 0, 0] } } } }, options);
    assert.equal(out.status, 'unsupported', build.name + ' ' + out.reason);
    assert.equal(out.designBlocked, true);
    assert.deepEqual(out.rows, []);
    assert.equal(out.summary.rowCount, 0);
    assert.equal(out.summary.directionCount, 0);
    assert.ok(out.reason);
    if (code) assert.equal(out.reason, code);
    for (const [name, value] of Object.entries(out.summary)) if (name.startsWith('max')) assert.equal(value, null);
    if (out.sectionResultants) assert.equal(out.sectionResultants.status, 'unsupported');
  }
}

test('SRSS combines signed interstory differences and signed cut forces before taking component peaks', () => {
  const rsa = fixture();
  const drift = buildStoryDriftTrace(model, rsa);
  const shear = buildStoryShearTrace(model, { rsa });
  const overturning = buildStoryOverturningTrace(model, { dynamics: { rsa } });
  close(drift.rows[0].driftX, Math.sqrt(2));
  close(drift.rows[1].driftX, Math.sqrt(1 ** 2 + (-2) ** 2));
  close(drift.rows[1].driftRatio, Math.sqrt(5) / 3);
  const wrong = Math.sqrt(5) - Math.sqrt(2);
  close(wrong, 0.8218544151266947);
  assert.ok(Math.abs(drift.rows[1].driftX - wrong) > 1);
  close(shear.rows[0].storyShearX, Math.sqrt(30 ** 2 + 2 ** 2));
  close(overturning.rows[0].overturningY, Math.sqrt(150 ** 2 + 3 ** 2));
  for (const trace of [drift, shear, overturning]) {
    assert.equal(trace.status, 'available');
    assert.equal(trace.designBlocked, true);
    assert.equal(trace.reason, 'RSA_STORY_DESIGN_QUALIFICATION_UNAVAILABLE');
    assert.equal(trace.summary.staticReferenceCount, 0);
  }
  assert.equal(shear.sectionResultants.status, 'unsupported');
  assert.equal(shear.sectionResultants.reason, 'RSA_STORY_SECTION_RAW_SIX_DOF_UNAVAILABLE');
  assert.equal(shear.rows[0].sectionResultants, null);
  const uneven = structuredClone(model);
  uneven.nodes[2].z = 12;
  const check = buildStoryDriftTrace(uneven, rsa);
  close(check.summary.maxDrift, Math.sqrt(5));
  close(check.summary.maxDriftRatio, Math.sqrt(2) / 3);
});

test('P7 complete XYZ, legacy force key, unsorted nodes and modes, true zero and horizontal offsets', () => {
  const rsa = twoDirections();
  const item = rsa.modal[1].responses[0];
  item.inertiaForces = item.nodalInertiaForces.map(({ nodeId, vector: [x, y, z] }) => ({ nodeId, x, y, z })).reverse();
  delete item.nodalInertiaForces;
  delete rsa.provenance;
  item.nodalDisplacements.reverse();
  const offset = structuredClone(model);
  offset.nodes[1].x = 2;
  const out = buildRsaStoryResponse(offset, rsa, { rsaScaleFactors: { y: 2 } });
  assert.equal(out.rows.length, 4);
  assert.equal(out.rows[3].lowerNode, null);
  close(out.rows[3].driftX, 2 * Math.sqrt(5));
  close(out.rows[2].cumulativeShearX, 2 * Math.hypot(30, 2));
  close(out.rows[2].cumulativeShearY, 0);
  for (const response of rsa.modal[0].responses) {
    response.nodalInertiaForces = rows(0, 0);
    response.nodalDisplacements = rows(0, 0);
  }
  const zero = buildRsaStoryResponse(model, rsa);
  assert.equal(zero.status, 'available');
  close(zero.rows[0].driftX, 0);
  close(zero.rows[0].cumulativeShearX, 0);
});

test('no missing, duplicate, foreign, contradictory or nonfinite nodal values, including zero supports', () => {
  for (const key of ['nodalInertiaForces', 'nodalDisplacements']) {
    for (const corrupt of [
      (r) => r.pop(), (r) => r.shift(), (r) => { r[1].nodeId = 'other'; },
      (r) => { r[0].nodeId = r[1].nodeId; }, (r) => { delete r[2]; },
      (r) => { r[0].vector.pop(); }, (r) => { delete r[1].vector[1]; },
      (r) => { r[1].x = 77; }, (r) => { r[0].provenance = { modeId: 'B' }; },
      (r) => { r[0].provenance = { direction: 'x' }; },
      ...[NaN, Infinity, null, '', false, '2'].map((v) => (r) => { r[2].vector[0] = v; }),
    ]) {
      const rsa = twoDirections();
      corrupt(rsa.modal[1].responses[1][key]);
      blocked(model, rsa);
    }
  }
  const rsa = fixture();
  const r = rsa.modal[0].responses[0];
  r.inertiaForces = structuredClone(r.nodalInertiaForces);
  r.nodalInertiaForces.length = 0;
  blocked(model, rsa);
  for (const changes of [{ x: NaN }, { z: null }, { id: 'N2' }, { id: '' }]) {
    const bad = structuredClone(model);
    Object.assign(bad.nodes[1], changes);
    blocked(bad, fixture());
  }
});

test('invalid direction or mode cancels every trace, even if another direction remains usable', () => {
  for (const corrupt of [
    (r) => r.modal.pop(), (r) => { delete r.combined.x; }, (r) => { r.modal[1].direction = 'X'; },
    (r) => { r.modal[1].responses.pop(); }, (r) => { r.modal[1].responses = []; },
    (r) => { r.modal[1].responses[1].mode = 'B'; }, (r) => { r.modal[0].responses[1].period = 0; },
    (r) => { r.modal[0].responses[1].recoveryStatus = 'partial'; }, (r) => { r.modal[1].ok = false; },
    (r) => { r.spectrum = { directions: ['x', 'y', 'z'] }; }, (r) => { r.spectrum = { dampingRatio: NaN }; },
    (r) => { r.method = 'OTHER'; }, (r) => { r.modal[0].responses[1].period = Infinity; },
    (r) => { r.modal[1].responses[0].nodalDisplacements[2].vector[0] = 1e300; },
    (r) => { r.modal[1].responses[0].nodalInertiaForces[2].vector[0] = 1e307; },
  ]) {
    const rsa = twoDirections();
    corrupt(rsa);
    blocked(model, rsa);
  }
  const rsa = fixture();
  rsa.modal[0].responses.pop();
  blocked(model, rsa, {}, 'RSA_STORY_MODE_MISMATCH');
  for (const factor of [Infinity, Number.MAX_VALUE, -1, 0, NaN]) blocked(model, fixture(), { scaleFactors: { x: factor } });
  blocked(model, fixture(), { analysisCaseId: 'other' }, 'RSA_STORY_SOURCE_MISMATCH');
  blocked(model, fixture(), { directions: ['x', 'y'] }, 'RSA_STORY_DIRECTION_MISMATCH');
  for (const ratio of [NaN, Infinity, 0, Number.MIN_VALUE]) {
    const drift = buildStoryDriftTrace(model, fixture(), { driftLimitRatio: ratio });
    assert.equal(drift.reason, 'RSA_STORY_DRIFT_CRITERIA_INVALID');
    assert.deepEqual(drift.rows, []);
  }
});

const cutModel = { units, nodes: [
  { id: 'B', x: 0, y: 0, z: 0 }, { id: 'A', x: -1, y: -1, z: 3 }, { id: 'D', x: 3, y: 1, z: 3 },
  { id: 'T', x: 2, y: 2, z: 6 }, { id: 'U', x: 4, y: 4, z: 6 },
] };
const wrench = { A: [4, -2, 6, 2, 1, -3], T: [-1, 5, -2, -4, 7, 8] };
const zero6 = [0, 0, 0, 0, 0, 0];
function fullRsa(loads = [wrench], method = 'SRSS') {
  const responses = loads.map((load, i) => {
    const force = cutModel.nodes.map((node) => load[node.id] || zero6);
    return {
      mode: 'M' + (i + 1), period: 1, recoveryStatus: 'available',
      nodalDisplacements: cutModel.nodes.map(({ id }) => ({ nodeId: id, vector: [0, 0, 0] })),
      nodalInertiaForces: cutModel.nodes.map(({ id }, j) => ({
        nodeId: id, vector: force[j].slice(0, 3), rotation: force[j].slice(3),
      })),
      inertiaForceVector: force.flat(),
    };
  });
  return { method, units, modal: [{ direction: 'x', responses }], combined: { x: { method } },
    status: 'candidate', designBlocked: false, designTransferQualification: { eligible: true, status: 'qualified' } };
}
const components = ['Fx', 'Fy', 'Fz', 'Mx', 'My', 'Mz'];
function compareSix(cut, values) {
  components.forEach((key, i) => close(cut[key], values[i]));
}

test('six signed components at eccentric floor cuts preserve the separate P7 lateral-only result', () => {
  const rsa = fullRsa();
  const out = buildStoryShearTrace(cutModel, rsa);
  const overturning = buildStoryOverturningTrace(cutModel, rsa);
  assert.equal(out.status, 'available');
  assert.equal(out.designBlocked, true);
  assert.ok(out.warnings.includes('RSA_STORY_VERTICAL_FORCE_MOMENT_EXCLUDED'));
  assert.ok(out.warnings.includes('RSA_STORY_DIRECT_INERTIA_MOMENT_EXCLUDED'));
  assert.equal(out.sectionResultants.status, 'available');
  assert.equal(out.sectionResultants.designBlocked, true);
  assert.equal(out.sectionResultants.units.Mz, 'kN.m');
  assert.equal(out.sectionResultants.units.Fy, 'kN');
  assert.match(out.sectionResultants.signConvention, /right-hand/);
  const [lower, upper] = out.rows.map((row) => row.sectionResultants);
  assert.deepEqual(lower.referencePoint, { x: 1, y: 0, z: 0 });
  assert.deepEqual(upper.referencePoint, { x: 3, y: 3, z: 3 });
  assert.equal(lower.reviewOnly, true);
  // Independent direct moments at (1,0,0) from A and T are (2,25,5)
  // and (-38,3,15). At (3,3,3) only T contributes (-17,2,2).
  compareSix(lower, [3, 3, 4, 36, 28, 20]);
  compareSix(upper, [1, 5, 2, 17, 2, 2]);
  assert.deepEqual(overturning.rows[0].sectionResultants, lower);
  close(overturning.rows[0].overturningX, 24);
  close(overturning.rows[0].overturningY, 6);
  close(out.rows[0].storyTorsionMz, 15);
  const scaled = buildStoryShearTrace(cutModel, rsa, { rsaScaleFactors: { x: 3 } }).rows[0].sectionResultants;
  compareSix(scaled, [9, 9, 12, 108, 84, 60]);
  compareSix(scaled.beforeValue, [3, 3, 4, 36, 28, 20]);
});

test('vertical loads, pure couples, zero horizontal force and opposite signed CQC contributions', () => {
  const atBase = (rsa) => buildStoryShearTrace(cutModel, rsa).rows[0];
  const vertical = atBase(fullRsa([{ T: [0, 0, -2, 0, 0, 0] }]));
  compareSix(vertical.sectionResultants, [0, 0, 2, 4, 2, 0]);
  const couple = atBase(fullRsa([{ T: [0, 0, 0, 4, -5, 6], B: [777, 888, 0, 0, 0, 999] }]));
  compareSix(couple.sectionResultants, [0, 0, 0, 4, 5, 6]);
  close(couple.storyShear, 0);
  close(couple.storyTorsionMz, 0);
  const opposite = Object.fromEntries(Object.entries(wrench).map(([id, v]) => [id, v.map((x) => -x)]));
  compareSix(atBase(fullRsa([wrench, opposite], 'CQC')).sectionResultants, zero6);
  for (const [method, factor] of [['ABS', 2], ['NRC10', 2], ['SRSS', Math.sqrt(2)]]) {
    compareSix(atBase(fullRsa([wrench, opposite], method)).sectionResultants,
      [3, 3, 4, 36, 28, 20].map((value) => factor * value));
  }
});

test('raw six-DOF source is mandatory for all section rows, design qualification remains separate', () => {
  const rsa = fullRsa([wrench, wrench]);
  delete rsa.modal[0].responses[1].inertiaForceVector;
  const review = buildStoryShearTrace(cutModel, rsa);
  assert.equal(review.status, 'available');
  assert.equal(review.designBlocked, true);
  assert.equal(review.sectionResultants.status, 'unsupported');
  assert.ok(review.rows.every((row) => row.sectionResultants === null));
  for (const corrupt of [
    (r) => { r.inertiaForceVector[8] *= -1; }, (r) => { r.inertiaForceVector[9] = NaN; },
    (r) => { r.inertiaForceVector.pop(); }, (r) => { delete r.nodalInertiaForces[1].rotation; },
    (r) => { r.nodalInertiaForces[1].rotation[0] = Infinity; },
    (r) => { r.nodalInertiaMomentByNode = {}; },
  ]) {
    const broken = fullRsa();
    corrupt(broken.modal[0].responses[0]);
    blocked(cutModel, broken);
  }
  const mismatch = fullRsa();
  mismatch.modal[0].responses[0].nodalInertiaForces[1].rotationalUnit = 'N.mm';
  assert.equal(buildStoryShearTrace(cutModel, mismatch).sectionResultants.status, 'unsupported');
  const candidate = fullRsa([{ T: [1, 0, 0, 0, 0, 0] }]);
  const ok = buildStoryShearTrace(cutModel, candidate);
  assert.equal(ok.designBlocked, false);
  assert.equal(ok.sectionResultants.designBlocked, true);
  const adjusted = buildStoryShearTrace(cutModel, candidate, { scaleFactors: { x: 0.5 } });
  assert.equal(adjusted.designBlocked, true);
  assert.equal(adjusted.reason, 'RSA_STORY_MANUAL_SCALE_REVIEW_REQUIRED');
  candidate.designTransferQualification.eligible = false;
  assert.equal(buildStoryShearTrace(cutModel, candidate).designBlocked, true);
});

test('native solver domain order, serialized 6DOF RSA, downstream P6 traces and actual upstream blockers', () => {
  const frame = createTwoStoryElasticFrameModel();
  for (const node of frame.nodes) if (node.z > 0) node.mass = [20, 20, 20, 0.1, 0.2, 0.3];
  frame.analysisSettings.modalModeCount = 3;
  frame.analysisSettings.responseSpectrum = { enabled: true, method: 'CQC', directions: ['x', 'y'] };
  const dynamics = analyzeDynamics(frame);
  assert.equal(dynamics.ok, true);
  const state = { dynamics: JSON.parse(JSON.stringify(dynamics)) };
  const copy = { ...frame, nodes: [...frame.nodes].reverse() };
  const trace = buildPhase6M4ResultTrace(copy, state);
  assert.equal(trace.story.shear.status, 'available', trace.story.shear.warnings.join(' '));
  assert.equal(trace.story.shear.rows.length, 4);
  assert.equal(trace.story.shear.sectionResultants.status, 'available');
  assert.equal(trace.story.shear.designBlocked, true);
  assert.equal(trace.designBlocked, true);
  for (const row of trace.story.shear.rows) {
    close(row.sectionResultants.Fx, row.storyShearX);
    close(row.sectionResultants.Fy, row.storyShearY);
    close(row.sectionResultants.Fz, row.storyShearZ);
  }
  state.dynamics.rsa.modal[1].responses.pop();
  const damaged = buildPhase6M4ResultTrace(copy, state);
  assert.equal(damaged.designBlocked, true);
  assert.deepEqual(damaged.story.shear.rows, []);
  assert.deepEqual(damaged.story.drift.rows, []);
  assert.deepEqual(damaged.story.overturning.rows, []);
});
