import assert from 'node:assert/strict';
import {
  createCantileverTipLoad, createCantileverUdl, createReleasedSimpleBeamUdl,
  runSecondOrderPDelta, buildPDeltaTangentStiffness,
} from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import { runCooperativeCpuPDelta } from '../src/solver/pdelta/secondOrder.js';
import { memberForceFromRecovery } from '../src/solver/memberForceField.js';
import { assembleGlobalGeometricStiffness } from '../src/solver/geometricStiffness.js';
import { condenseTangentConnections } from '../src/solver/pdelta/connectionCondensation.js';

function close(actual, expected, tol = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
}

// Independent uncondensed 2x2 system. Keep the face rotation as an actual
// unknown and load the member span, so stiffness-only condensation cannot pass.
function loadedBeam(spring, P=600, w=3) {
  const m = createCantileverUdl({ L: 4, w }).model;
  Object.assign(m.nodes[1], { support: 'custom', fix: [false, true, false, true, true, true] });
  m.members[0].releases = spring === 'pin'
    ? { i: 'rigid', j: 'pin' }
    : { i: 'rigid', j: 'rigid', spring: { rzJ: spring } };
  m.loads.push({ id: 'AXIAL', type: 'nodal', node: 'N2', P, dir: '-x', case: 'D' });
  m.analysisSettings.responseSpectrum.enabled = false;
  m.analysisSettings.pDeltaMethod = 'direct';
  return m;
}
function exactSingleElement(k, P = 600, w = 3) {
  const L = 4;
  const EI = 20000;
  const a = 12 * EI / L ** 3 - 36 * P / (30 * L);
  const b = -6 * EI / L ** 2 + 3 * P / 30;
  const c = 4 * EI / L - 4 * P * L / 30 + k;
  const f = -w * L / 2, m = w * L ** 2 / 12;
  return { v: (c * f - b * m) / (a * c - b ** 2), theta: (a * m - b * f) / (a * c - b ** 2) };
}

for (const spring of ['pin', 0, 1234, 1e12]) {
  const k = spring === 'pin' ? 0 : spring;
  const model = loadedBeam(spring);
  const before = structuredClone(model);
  const expected = exactSingleElement(k);
  const sync = runSecondOrderPDelta(model, { D: 1 }, { loadSteps: 4 });
  const asyncResult = await runCooperativeCpuPDelta(model, { D: 1 }, { loadSteps: 2 });
  const product = await executeProductionElastic({ model, computeTarget: 'cpu' });
  assert.equal(product.result.ok, true);
  assert.equal(product.result.design.analysisSource, 'direct-pdelta-envelope');
  assert.deepEqual(model, before);
  for (const run of [sync, asyncResult, product.result.pDelta.byCombo.D_ONLY]) {
    assert.equal(run.ok, true, run.reason);
    assert.equal(run.designEligibility.eligible, true);
    assert.deepEqual(run.designEligibility.limitationCodes, []);
    const r = run.result, m = r.memberResults.M1;
    close(r.disp.N2[2], expected.v, 1e-13);
    close(r.disp.N2[4], 0);
    close(m.dl[11], expected.theta, 1e-13);
    close(m.shape.at(-1)[2], expected.v, 1e-13);
    close(m.end[11], -k * expected.theta);
    close(r.reactions.N2.rmy, k * expected.theta);
    close(r.reactions.N1.rz, 12);
    close(r.reactions.N1.rmy + r.reactions.N2.rmy, -24 + 600 * expected.v);
    close(m.end[11], m.elasticEnd[11] + m.geometricEnd[11]);
    assert.ok(m.connection.internalStable);
    assert.ok(m.connection.maxRelativeClosureResidual < 1e-10);
    assert.equal(m.stationEndClosure.qualified, true);
    assert.equal(r.recovery.elementNodeClosure.qualified, true);
    assert.equal(r.summary.equilibriumStatus, 'PASS');
    assert.ok(r.solver.forceResidualNorm < 1e-10);
    for (const [index, x] of m.xs.entries()) {
      const f = memberForceFromRecovery(m.forceRecoveryInput, x);
      for (const key of ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz']) close(m[key][index], f[key]);
    }
  }
}

// A beam-column with its far end pinned. Global Y points against the local
// bending rotation. Exact dM/dtheta comes from EI*v'''' + P*v'' = 0,
// v(0) = v(L) = v''(L) = 0. The cubic element converges under refinement.
function stabilityFunction(n, torque = 1, P = 1000) {
  const m = createCantileverTipLoad({ L: 4 }).model;
  m.sections[0].Iz = 0.000016;
  m.nodes = Array.from({ length: n + 1 }, (_, i) => ({
    id: 'N' + i, x: 4 * i / n, y: 0, z: 0, support: 'custom',
    fix: [i === 0, true, i === 0 || i === n, true, i === n, true],
  }));
  m.members = Array.from({ length: n }, (_, i) => ({
    ...m.members[0], id: 'M' + i, n1: 'N' + i, n2: 'N' + (i + 1),
    releases: { i: 'rigid', j: i === n - 1 ? 'pin' : 'rigid' },
  }));
  m.loads = [
    { id: 'ax', type: 'nodal', P, node: 'N' + n, dir: '-x', case: 'D' },
    { id: 'M', type: 'nmoment', M: -torque, node: 'N0', axis: 'y', case: 'D' },
  ];
  return m;
}
const beta = Math.sqrt(1000 / 3200) * 4;
const exact = 4000 / (1 - beta / Math.tan(beta));
const euler = Math.PI ** 2 * 3200 / 4 ** 2;
const measured = [];
for (const n of [1, 2, 4, 8, 16, 32]) {
  const run = runSecondOrderPDelta(stabilityFunction(n), { D: 1 }, { loadSteps: 1 });
  assert.equal(run.ok, true, run.reason);
  const k = -1 / run.result.disp.N0[4];
  const pcr = run.stability.critical.estimatedPcr;
  assert.equal(run.stability.basis, 'beam-column-chord-rotation-stability-v1');
  close(pcr, euler, 3e-6);
  close(run.result.memberResults['M' + (n - 1)].end[11], 0);
  assert.equal(run.result.summary.equilibriumStatus, 'PASS');
  if (n === 1) {
    // 4EI/L - 4PL/30 and 2EI/L + PL/30 are the two rotational stiffnesses.
    const c = 3200 - 4 * 1000 * 4 / 30, d = 1600 + 1000 * 4 / 30;
    close(k, c - d * d / c);
    close(k, 1540);
    const pos = runSecondOrderPDelta(stabilityFunction(1, 0.001), { D: 1 });
    const neg = runSecondOrderPDelta(stabilityFunction(1, -0.001), { D: 1 });
    close(-0.002 / (pos.result.disp.N0[4] - neg.result.disp.N0[4]), k);
  } else {
    assert.ok(Math.abs(k - exact) < Math.abs(measured.at(-1).k - exact));
  }
  measured.push({ n, k, pcr });
}
close(measured.at(-1).k, exact, 1e-7);
close(measured.at(-1).pcr, euler, 1e-6);

// The cubic internal block alone predicts 12 EI/L². The continuous pinned
// mode becomes unstable earlier at pi² EI/L², even with both joints held.
const pinned = createReleasedSimpleBeamUdl({ L: 6, w: 4 }).model;
const pcr = Math.PI ** 2 * 16000 / 6 ** 2;
const stable = buildPDeltaTangentStiffness(pinned, { axialForces: { M1: -0.99 * pcr } });
assert.ok(stable.ok);
for (const coefficient of [1, 1.01, 2]) {
  const failed = buildPDeltaTangentStiffness(pinned, { axialForces: { M1: -coefficient * pcr } });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'DIRECT_PDELTA_CONNECTION_INSTABILITY');
  assert.equal(failed.designEligibility.eligible, false);
}
pinned.nodes[1].support = 'fixed';
pinned.nodes[1].settlement = { ux: -(1.02 * pcr) * 6 / (200e6 * 0.02) };
const unstable = runSecondOrderPDelta(pinned, { D: 1 });
assert.equal(unstable.ok, false);
assert.equal(unstable.status, 'unstable');
assert.equal(unstable.designEligibility.eligible, false);
assert.equal(unstable.reason, 'DIRECT_PDELTA_CONNECTION_INSTABILITY');

for (const [release, root, unsafe] of [['pin', Math.PI, 11], ['rigid', 4.493409457909064, 25]]) {
  // Pinned/pinned sin(beta)=0, fixed/pinned tan(beta)=beta. Apply axial
  // load through a free x translation and restrain only the lateral ends.
  if (release === 'rigid') close(Math.tan(root), root);
  for (const n of [1, 2, 4, 8]) {
    for (const z of [root ** 2 * 0.9999, root ** 2 * 1.0001, unsafe]) {
      const m = stabilityFunction(n, 0, z * 3200 / 16);
      m.nodes[0].fix[4] = true;
      m.members[0].releases.i = release;
      m.loads.pop();
      const run = runSecondOrderPDelta(m, { D: 1 }, { loadSteps: 1 });
      assert.equal(run.ok, z < root ** 2, `${release} n=${n} z=${z} ${run.reason}`);
      if (run.ok) close(run.stability.critical.estimatedPcr, root ** 2 * 3200 / 16, 3e-6);
      else {
        assert.equal(run.status, 'unstable');
        assert.equal(run.designEligibility.eligible, false);
        assert.equal(run.reason, n === 1 ? 'DIRECT_PDELTA_CONNECTION_INSTABILITY' : 'TANGENT_INSTABILITY');
      }
    }
  }
}

// A failed second member must leave the complete geometric assembly intact.
const pair = stabilityFunction(2);
pair.members[0].releases.spring = { rzI: 1234 };
pair.members[1].releases = { i: 'rigid', j: 'rigid', spring: { rzJ: 0 } };
const { assembly } = buildPDeltaTangentStiffness(pair, { axialForces: {} });
const geometric = assembleGlobalGeometricStiffness(pair, assembly, { axialForces: { M0: -100, M1: -25000 } });
const before = structuredClone(geometric);
assert.equal(condenseTangentConnections(assembly, geometric, ['M0', 'M1']).ok, false);
assert.deepEqual(geometric, before);
const partial = condenseTangentConnections(assembly, geometric, ['M0']);
assert.equal(partial.ok, true);
assert.equal(geometric.summary.partialFixityApproximationCount, 1);
assert.ok(geometric.summary.limitationCodes.includes('PARTIAL_FIXITY_PRISMATIC_KG_APPROXIMATION'));
const once = structuredClone(geometric);
assert.equal(condenseTangentConnections(assembly, geometric, ['M0']).reason, 'DIRECT_PDELTA_CONNECTIONS_ALREADY_CONDENSED');
assert.deepEqual(geometric, once);
const duplicate = assembleGlobalGeometricStiffness(pair, assembly, { axialForces: { M0: -100, M1: -100 } });
assembly.memData.M1.rel.push(11);
const merged = condenseTangentConnections(assembly, duplicate, ['M0', 'M1']);
assert.equal(merged.ok, true);
assert.equal(merged.members.M1.entries.length, 1);

console.log(JSON.stringify({ ok: true, exact, euler, measured }));
