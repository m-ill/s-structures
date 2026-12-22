import assert from 'node:assert/strict';
import { analyzeModel, createCantileverTipLoad, runSecondOrderPDelta, buildPDeltaTangentStiffness } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import { analyzeAll } from '../src/solver/linear3dFirstOrder.js';
import { runCooperativeCpuPDelta } from '../src/solver/pdelta/secondOrder.js';

function close(actual, expected, tol = 1e-10) {
  assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);
}

function baseModel() {
  const m = createCantileverTipLoad().model;
  m.analysisSettings.pDeltaMethod = 'direct';
  m.analysisSettings.responseSpectrum.enabled = false;
  return m;
}

function parallel() {
  const m = baseModel();
  const base = m.members[0];
  m.nodes.push({ ...m.nodes[0], id: 'BT', x: -4 }, { ...m.nodes[0], id: 'BC', x: -8 });
  m.members.push({ ...base, id: 'T', n1: 'BT', type: 'tensionOnly' },
    { ...base, id: 'C', n1: 'BC', behavior: 'compressionOnly' });
  m.loads[0].dir = '+x';
  m.loads[0].P = 100;
  m.loadCombinations.push({ ...m.loadCombinations[0], id: 'R', factors: { D: -1 } });
  return m;
}

for (const gravity of [false, true]) {
  const model = parallel();
  model.analysisSettings.includeSelfWeight = gravity;
  model.materials[0].density = 7.85;
  const snapshot = structuredClone(model);
  const cpu = await executeProductionElastic({ model, computeTarget: 'cpu' });
  assert.deepEqual(model, snapshot);
  assert.equal(cpu.result.ok, true);
  for (const [combo, sign, active, slack, length] of [['D_ONLY', 1, 'T', 'C', 8], ['R', -1, 'C', 'T', 12]]) {
    const run = cpu.result.pDelta.byCombo[combo];
    const dx = sign * 100 / (4e6 / 4 + 4e6 / length);
    for (const r of [cpu.result.byCombo[combo], run.result]) {
      assert.equal(r.unilateral.converged, true);
      assert.deepEqual(r.unilateral.inactiveMemberIds, [slack]);
      assert.equal(r.memberResults[slack], undefined);
      close(r.disp.N2[0], dx);
      close(r.memberResults[active].N[0], dx * 4e6 / length);
      close(r.reactions['B' + slack].rx, 0);
      close(r.reactions['B' + active].rx, -dx * 4e6 / length);
      assert.equal(r.summary.equilibriumStatus, 'PASS');
      const rz = Object.values(r.reactions).reduce((sum, row) => sum + row.rz, 0);
      close(rz, gravity ? sign * (4 + 8 + 12) * 7.85 * 9.80665 * 0.02 : 0);
    }
    close(run.result.axialForces[slack], 0);
    assert.equal(run.stability.critical.criticalLoadFactor, null);
    assert.equal(run.stability.critical.reason, 'UNILATERAL_ACTIVE_SET_LOAD_DEPENDENT');
  }
}

// Two unit support springs and two unit compression struts, u and v in
// micrometres. All active gives [[3,-1],[-1,2]] [u,v]' = [1,-4]'.
// Both slack gives (1,-4), which must re-engage A. The only admissible
// solution is u=0.5, v=-4, NA=-0.5, NB=0 with trial NB=u-v=4.5.
function reactivation() {
  const m = baseModel();
  m.nodes = [
    { id: 'B1', x: 8, y: 0, z: 0, support: 'fixed' }, { id: 'N2', x: 4, y: 0, z: 0 },
    { id: 'V', x: 0, y: 0, z: 0 }, { id: 'B2', x: -4, y: 0, z: 0, support: 'fixed' },
  ];
  const base = { ...m.members[0], type: 'compressionOnly' };
  m.members = [{ ...base, id: 'A', n1: 'B1' }, { ...base, id: 'B', n1: 'V' }];
  m.links = [
    { id: 'S1', n1: 'B1', n2: 'N2', stiffness: Array(6).fill(1e6) },
    { id: 'S2', n1: 'B2', n2: 'V', stiffness: Array(6).fill(1e6) },
  ];
  m.loads = [
    { id: 'P1', node: 'N2', type: 'nodal', P: 1, dir: '+x', case: 'D' },
    { id: 'P2', node: 'V', type: 'nodal', P: 4, dir: '-x', case: 'D' },
  ];
  return m;
}

for (const reverseOrder of [false, true]) {
  const m = reactivation();
  if (reverseOrder) {
    m.members.reverse();
    m.nodes.reverse();
    m.loads.reverse();
    m.analysisSettings.useSparseSolver = true;
    m.analysisSettings.sparseThreshold = 1;
  }
  const direct = runSecondOrderPDelta(m, { D: 1 });
  assert.equal(direct.ok, true, direct.reason);
  const iterations = direct.linear.unilateral.iterations;
  assert.equal(iterations.length, 3);
  assert.deepEqual(iterations[0].inactiveMemberIds, ['A', 'B']);
  assert.equal(iterations[1].newlyActive[0].memberId, 'A');
  close(iterations[1].newlyActive[0].axial, -1);
  close(iterations[2].trials.find(row => row.memberId === 'B').trialAxial, 4.5);
  for (const r of [direct.linear, direct.result]) {
    close(r.disp.N2[0] * 1e6, 0.5);
    close(r.disp.V[0] * 1e6, -4);
    close(r.memberResults.A.N[0], -0.5);
    assert.deepEqual(r.unilateral.inactiveMemberIds, ['B']);
  }
}

// A 4 m cantilever carries 1000 kN compression and 10 kN transverse
// force. The moving support of a vertical strut rises 12 mm. P-Delta
// changes the active set between load steps 1 and 2.
function transition(behavior) {
  const m = baseModel();
  m.nodes.push({ id: 'G', x: 4, y: 0, z: -4, support: 'fixed', prescribed: { uz: 0.012 } });
  m.sections.push({ ...m.sections[0], id: 'tie', A: 0.00002 });
  m.members.push({ ...m.members[0], n1: 'G', id: 'T', secId: 'tie', type: behavior });
  m.loads = [
    { id: 'Q', node: 'N2', type: 'nodal', P: 10, dir: '+z', case: 'D' },
    { id: 'P', node: 'N2', type: 'nodal', P: 1000, dir: '-x', case: 'D' },
  ];
  return m;
}

function transverseStiffness(P) {
  const EI = 20000, L = 4;
  const a = 12 * EI / L ** 3 - 6 * P / (5 * L);
  const b = -6 * EI / L ** 2 + P / 10;
  const c = 4 * EI / L - 2 * P * L / 15;
  return a - b ** 2 / c;
}

// Independent scalar equilibrium. Axial force N in the tie adds N/L to
// horizontal stiffness. Eliminate the free-end rotation of the column.
let lower = 0, upper = 10;
for (let i = 0; i < 60; ++i) {
  const N = (lower + upper) / 2;
  const P = 1000 * 1e6 / (1e6 + N / 4);
  const v = (10 + 1000 * 0.012) / (transverseStiffness(P) + 1000);
  if (N > 1000 * (v - 0.012)) upper = N;
  else lower = N;
}
close(lower, 1.4393296546110994);
for (const behavior of ['tensionOnly', 'compressionOnly']) {
  const m = transition(behavior);
  const tension = behavior === 'tensionOnly';
  const analysis = analyzeModel(m);
  assert.equal(analysis.ok, true);
  assert.equal(!!analysis.design.demandPackage.members.T, tension);
  assert.deepEqual(analysis.design.demandPackage.source.combinations[0].inactiveMemberIds, tension ? [] : ['T']);
  close(analysis.design.demandPackage.foundations.G.reactions.rz.min, tension ? -lower : 0);
  for (const run of [analysis.pDelta.byCombo.D_ONLY, await runCooperativeCpuPDelta(m, { D: 1 }, { loadSteps: 4 })]) {
    assert.equal(run.ok, true, run.reason);
    assert.equal(run.result.summary.equilibriumStatus, 'PASS');
    assert.deepEqual(run.linear.unilateral.inactiveMemberIds, tension ? ['T'] : []);
    assert.deepEqual(run.result.unilateral.inactiveMemberIds, tension ? [] : ['T']);
    const change = run.unilateral.iterations.find(row => row.newlyActive.length || row.newlyInactive.length);
    assert.equal(change.step, 2);
    assert.equal((tension ? change.newlyActive : change.newlyInactive)[0].memberId, 'T');
    const N = tension ? lower : 0;
    close(run.result.disp.N2[2], tension ? 0.012 + N / 1000 : 10 / transverseStiffness(1000));
    close(run.result.axialForces.T, N);
    close(run.result.reactions.G.rz, -N);
  }
}

const limited = reactivation();
limited.analysisSettings.unilateralMaxIterations = 2;
assert.equal(analyzeAll(limited, { D: 1 }).reason, 'UNILATERAL_NOT_CONVERGED');
assert.equal(runSecondOrderPDelta(limited, { D: 1 }).ok, false);
const switching = transition('compressionOnly');
switching.analysisSettings.unilateralMaxIterations = 1;
const failed = runSecondOrderPDelta(switching, { D: 1 });
assert.equal(failed.ok, false);
assert.equal(failed.reason, 'UNILATERAL_NOT_CONVERGED');
assert.equal(failed.designEligibility.eligible, false);
const unsupported = parallel();
unsupported.loads.push({ id: 'bad', type: 'udl', member: 'C', w: 1, dir: '-z', case: 'D' });
assert.equal(analyzeAll(unsupported, { D: 1 }).reason, 'UNILATERAL_MEMBER_LOAD_UNSUPPORTED');
assert.equal(runSecondOrderPDelta(unsupported, { D: 1 }).reason, 'UNILATERAL_MEMBER_LOAD_UNSUPPORTED');
const mechanism = parallel();
mechanism.members = mechanism.members.filter(member => member.id === 'C');
assert.equal(runSecondOrderPDelta(mechanism, { D: 1 }).ok, false);
assert.equal(buildPDeltaTangentStiffness(parallel()).reason, 'DIRECT_PDELTA_ACTIVE_SET_REQUIRED');
console.log('Reversible axial active sets passed reversed loads, persistent gravity, recovery, transitions and rejection cases.');
