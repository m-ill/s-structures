import assert from 'node:assert/strict';
import { createCantileverTipLoad, createCantileverUdl, analyzeModel, runSecondOrderPDelta, validateModel } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';

function close(actual, expected, tol = 1e-10) {
  assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);
}

function proppedBeam() {
  const model = createCantileverUdl({ L: 4, w: 12 }).model;
  model.analysisSettings.pDeltaMethod = 'direct';
  model.analysisSettings.responseSpectrum.enabled = false;
  return model;
}

const paths = ['pin', 'custom', 'roller', 'prescribedDisplacement', 'prescribed', 'spring', 'mpc', 'only-prescribed'];
for (const path of paths) {
  const m = proppedBeam();
  const b = m.nodes[1], settlement = { uz: -0.01 };
  switch (path) {
    case 'custom':
      b.fix = [false, false, true, false, false, false];
      // falls through
    case 'pin':
    case 'roller':
      Object.assign(b, { support: path, settlement });
      break;
    case 'prescribedDisplacement':
      b.prescribedDisplacement = settlement;
      break;
    case 'prescribed':
      b.prescribed = { kz: -0.01 };
      break;
    case 'spring':
      Object.assign(b, { support: 'spring', spring: { kz: 12345 },
        settlement: { uz: -0.005 }, prescribedDisplacement: settlement });
      break;
    case 'mpc':
      m.nodes.push({ id: 'R', x: 4, y: 0, z: -1, prescribed: settlement });
      m.constraints = [{ id: 'tie', type: 'mpc', slave: { node: 'N2', dof: 'uz' },
        terms: [{ node: 'R', dof: 'uz', c: 1 }] }];
      break;
    case 'only-prescribed':
      delete m.nodes[0].support;
      m.nodes[0].prescribed = { ux: 0, uy: 0, uz: 0, rx: 0, ry: 0, rz: 0 };
      b.prescribedDisplacement = settlement;
      break;
  }
  const snapshot = structuredClone(m);
  assert.equal(validateModel(m).ok, true, path);
  const direct = runSecondOrderPDelta(m, { D: 1 }, { loadSteps: 3 });
  const cpu = await executeProductionElastic({ model: m, computeTarget: 'cpu' });
  assert.deepEqual(m, snapshot);
  assert.equal(direct.ok, true, path + ' ' + direct.reason);
  assert.equal(cpu.result.ok, true, path);
  assert.equal(direct.prescribedDisplacements.count, path === 'only-prescribed' ? 7 : 1);
  const right = path === 'mpc' ? 'R' : 'N2';
  // R = 3wL/8 - |d|*3EI/L^3. A spring at a prescribed DOF carries
  // part of that same reaction. It must not be added to the total twice.
  const R = 3 * 12 * 4 / 8 - 0.01 * 3 * 20000 / 4 ** 3;
  for (const result of [direct.result, cpu.result.byCombo.D_ONLY, cpu.result.pDelta.byCombo.D_ONLY.result]) {
    close(result.disp.N2[2], -0.01);
    close(result.reactions[right].rz, R);
    close(result.reactions.N1.rz, 48 - R);
    close(result.reactions.N1.rmy, -48 * 2 + R * 4);
    assert.equal(result.summary.equilibriumStatus, 'PASS');
  }
}

const floor = createCantileverTipLoad().model;
floor.nodes = [-2, 2].flatMap((x, i) => [
  { id: 'B' + i, x, y: 0, z: 0, support: 'fixed' }, { id: 'T' + i, x, y: 0, z: 4 },
]);
floor.members = [0, 1].map(i => ({ ...floor.members[0], id: 'C' + i, n1: 'B' + i, n2: 'T' + i }));
floor.diaphragms = [{ id: 'D1', type: 'rigid', nodeIds: ['T0', 'T1'] }];
floor.nodes[1].prescribed = { ux: 0.001 };
floor.loads = [];
const dx = runSecondOrderPDelta(floor, { D: 1 }, { loadSteps: 4 });
assert.equal(dx.ok, true, dx.reason);
for (const i of [0, 1]) {
  close(dx.result.disp['T' + i][0], 0.001);
  close(dx.result.reactions['B' + i].rx, -0.001 * 3 * 20000 / 4 ** 3);
}
close(dx.result.reactions.T0.rx, 1.875);
floor.nodes[3].prescribed = { ux: 0.003 };
const conflict = runSecondOrderPDelta(floor, { D: 1 });
assert.equal(conflict.ok, false);
assert.equal(conflict.reason, 'CONSTRAINT_SYSTEM_INCONSISTENT');
assert.equal(conflict.designEligibility.eligible, false);

const invalid = [
  { support: 'roller', settlement: { ux: 0.001 } },
  { support: 'pin', settlement: { rz: 0.001 } },
  { support: 'custom', fix: [true, true, false, false, false, false], settlement: { uz: 0.001 } },
  { support: 'spring', spring: { kx: 20 }, settlement: { uz: 0.001 } },
  { prescribed: { uz: true } }, { prescribed: { uz: NaN } }, { prescribed: { ux: null } },
  { prescribed: { uz: 0.001, kz: 0.002 } }, { prescribedDisplacement: { unknown: 1 } },
  { prescribed: { uz: 0 }, prescribedDisplacement: { uz: 0.001 } },
  { support: 'pin', settlement: { uz: 0.001 }, prescribed: { rx: 0 } },
];
for (const invalidInput of invalid) {
  const m = proppedBeam();
  Object.assign(m.nodes[1], invalidInput);
  assert.equal(validateModel(m).ok, false);
  assert.equal(analyzeModel(m).ok, false);
  const failure = runSecondOrderPDelta(m, { D: 1 });
  assert.equal(failure.ok, false);
  assert.equal(failure.designEligibility.eligible, false);
  assert.equal(failure.result, null);
}
console.log(JSON.stringify({ ok: true, paths, invalid: invalid.length, diaphragm: true }));
