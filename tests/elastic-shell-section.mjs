import assert from 'node:assert/strict';
import { createModel } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import { buildSlabPlateMitc4 } from '../src/solver/shell/slabPlateMitc4.js';
import { buildWallMembraneQm6 } from '../src/solver/shell/wallMembraneQm6.js';
import { buildFlatShellQm6Mitc4 } from '../src/solver/shell/flatShellQm6Mitc4.js';
import { recoverElasticShellResult } from '../src/solver/shell/elasticSection.js';

const close = (a, b, tol = 1e-9) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' != ' + b);
const E = 30e6, nu = 0.22, thickness = 0.2, shearFactor = 0.72;
const ex = 1.2e-4, ey = -0.75e-4, gxy = -0.33e-4;
const kx = -0.002, ky = 0.003, kxy = 0.0014, gxz = 0.00015, gyz = -0.00012;
const bases = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  [[0.6, 0.8, 0], [-0.64, 0.48, 0.6], [0.48, -0.36, 0.8]],
];
const builders = { membrane: buildWallMembraneQm6, plate: buildSlabPlateMitc4, shell: buildFlatShellQm6Mitc4 };

// Prescribe a polynomial field independently of every solver B-matrix.
// The four MITC tying-point tangential shears are exact for this quadratic w.
function patch(basis, skew = false) {
  const global = (u, v, w) => [0, 1, 2].map(i => basis[0][i] * u + basis[1][i] * v + basis[2][i] * w);
  const xy = skew ? [[0, 0], [2, 0], [2.5, 1.4], [0.25, 1.25]] : [[0, 0], [2, 0], [2, 1.4], [0, 1.4]];
  const nodes = xy.map(([u, v], i) => {
    const [x, y, z] = global(u, v, 0);
    return { id: 'N' + i, x: x + 7, y: y - 4, z: z + 3 };
  });
  const d = xy.flatMap(([x, y]) => {
    const u = ex * x + gxy * y / 2, v = ey * y + gxy * x / 2;
    const w = -(kx * x * x + ky * y * y + kxy * x * y) / 2 + gxz * x + gyz * y;
    const rx = -ky * y - kxy * x / 2, ry = kx * x + kxy * y / 2;
    return [...global(u, v, w), ...global(rx, ry, 0)];
  });
  return { input: { nodes, E, nu, thickness, shearFactor }, d };
}

const D = E * thickness ** 3 / (12 * (1 - nu ** 2)), A = E * thickness / (1 - nu ** 2), G = E / (2 * (1 + nu));
const expected = {
  Nx: A * (ex + nu * ey), Ny: A * (ey + nu * ex), Nxy: G * thickness * gxy,
  Mx: D * (kx + nu * ky), My: D * (ky + nu * kx), Mxy: G * thickness ** 3 / 12 * kxy,
  Qx: shearFactor * G * thickness * gxz, Qy: shearFactor * G * thickness * gyz,
};
const zero = Object.fromEntries(Object.keys(expected).map(k => [k, 0]));

function verify(row, form, ref) {
  assert.equal(row.ok, true, row.reason);
  const s = row.elasticSection;
  assert.equal(s.status, 'AVAILABLE');
  assert.equal(s.designTransferAllowed, false);
  assert.deepEqual(s.units, { N: 'kN/m', M: 'kN.m/m', Q: 'kN/m' });
  assert.deepEqual([s.location, s.xi, s.eta], ['center', 0, 0]);
  for (const [k, v] of Object.entries(ref)) {
    if (form === 'plate' && k.startsWith('N') || form === 'membrane' && !k.startsWith('N')) {
      assert.equal(s[k], null);
      assert.ok(s.unavailableReasons[k[0]]);
    } else {
      close(s[k], v);
      if (form === 'membrane') close(row.resultants[k], v);
    }
  }
  assert.doesNotMatch(JSON.stringify(row), /stiffnessMatrix|internalDisplacementOperator|transform":/i);
}

for (const basis of bases) {
  for (const skew of [false, true]) {
    const { input, d } = patch(basis, skew);
    const [a, b, c] = [0.0003, -0.0005, 0.0001];
    const rigid = input.nodes.flatMap(({ x, y, z }) => [
      0.002 + b * z - c * y, -0.003 + c * x - a * z, 0.004 + a * y - b * x, a, b, c,
    ]);
    for (const [form, build] of Object.entries(builders)) {
      const element = build(input);
      const row = recoverElasticShellResult(element, Float64Array.from(d));
      verify(row, form, expected);
      verify(recoverElasticShellResult(element, rigid), form, zero);
      for (const [axis, name] of ['x', 'y', 'z'].entries()) {
        row.elasticSection.axes[name].forEach((x, j) => close(x, basis[axis][j]));
        close(row.elasticSection.center[axis], input.nodes.reduce((s, node) => s + node[name], 0) / 4);
      }
    }
    if (!skew) {
      // Reverse connectivity while preserving physical displacements.
      // x' = y, y' = x, z' = -z. Bending and transverse shear change sign.
      const order = [0, 3, 2, 1];
      const flipped = buildFlatShellQm6Mitc4({ ...input, nodes: order.map(i => input.nodes[i]) });
      const sameField = order.flatMap(i => d.slice(6 * i, 6 * i + 6));
      verify(recoverElasticShellResult(flipped, sameField), 'shell', {
        Nx: expected.Ny, Ny: expected.Nx, Nxy: expected.Nxy,
        Mx: -expected.My, My: -expected.Mx, Mxy: -expected.Mxy,
        Qx: -expected.Qy, Qy: -expected.Qx,
      });
    }
  }
}

{
  const { input, d } = patch(bases[0]);
  const shell = buildFlatShellQm6Mitc4(input);
  for (const [element, displacement, reason] of [
    [shell, d.slice(1), 'SHELL_DISPLACEMENT_VECTOR_INVALID'],
    [shell, d.with(5, NaN), 'SHELL_DISPLACEMENT_VECTOR_INVALID'],
    [shell, new Array(24), 'SHELL_DISPLACEMENT_VECTOR_INVALID'],
    [{ ...shell, formulation: 'equivalent' }, d, 'SHELL_SECTION_FORMULATION_UNSUPPORTED'],
    [{ ...shell, plate: null }, d, 'SHELL_PLATE_RECOVERY_DATA_INVALID'],
    [{ ...shell, membrane: null }, d, 'SHELL_MEMBRANE_RECOVERY_DATA_INVALID'],
    [{ ...shell, frame: null }, d, 'SHELL_SECTION_AXES_INVALID'],
  ]) {
    const row = recoverElasticShellResult(element, displacement);
    assert.equal(row.ok, false);
    assert.equal(row.elasticSection.status, 'NOT_AVAILABLE');
    assert.equal(row.elasticSection.reason, reason);
    assert.equal(row.elasticSection.designTransferAllowed, false);
    for (const key of Object.keys(expected)) assert.equal(row.elasticSection[key], null);
  }
  const long = buildSlabPlateMitc4({ ...input, nodes: input.nodes.map(n => ({ ...n, x: n.x * 8 })) });
  const s = recoverElasticShellResult(long, d).elasticSection;
  assert.equal(s.qualification, 'blocked');
  assert.equal(s.qualificationReason, 'SHELL_ELEMENT_ASPECT_RATIO_OUTSIDE_QUALIFIED_RANGE');
  assert.equal(s.designTransferAllowed, false);
}

function plateFixture(n, form, dx = 0, tag = '') {
  const m = createModel();
  m.nodes = []; m.members = []; m.loads = []; m.shells = [];
  m.analysisSettings.responseSpectrum.enabled = false;
  m.analysisSettings.includeSelfWeight = false;
  m.loadCases = [{ id: 'D', type: 'dead' }];
  m.loadCombinations = [{ id: 'PC', type: 'strength', factors: { D: 1 } }];
  const id = (i, j) => tag + 'N' + i + '_' + j;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const onX = i === 0 || i === n, onY = j === 0 || j === n;
      // Hard simple supports: w and rotation about the boundary normal fixed.
      m.nodes.push({
        id: id(i, j), x: dx + 2 * i / n, y: 2 * j / n, z: 0, support: 'custom',
        fix: [true, true, onX || onY, onX, onY, true],
      });
      if (!i || !j) continue;
      const key = tag + 'S' + i + '_' + j;
      m.shells.push({
        id: key, nodeIds: [id(i - 1, j - 1), id(i, j - 1), id(i, j), id(i - 1, j)],
        formulation: form, matId: 'concrete', thickness: 0.1, nu: 0.2,
      });
      m.loads.push({ id: 'Q' + key, type: 'shellPressure', shell: key, q: -1, case: 'D' });
    }
  }
  return m;
}

async function solve(model) {
  const { result } = await executeProductionElastic({ model, computeTarget: 'cpu' });
  assert.equal(result.ok, true, JSON.stringify(result.validation.errors));
  assert.equal(result.designEligibility.eligible, false);
  assert.equal(result.shellFemQualification.status, 'blocked');
  const combo = result.byCombo.PC;
  assert.equal(combo.summary.equilibriumStatus, 'PASS');
  combo.summary.residualResultant.forEach(v => close(v, 0));
  assert.equal(Object.keys(combo.shellResults).length, model.shells.length);
  return combo;
}

// Global assembly must use the complete physical displacement vector,
// including values imposed on all 24 constrained DOFs in a tilted element.
for (const form of Object.keys(builders)) {
  const model = plateFixture(1, form);
  const { input, d } = patch(bases[2], true);
  model.nodes = input.nodes.map((node, i) => ({
    ...node, support: 'fixed',
    prescribedDisplacement: Object.fromEntries(['ux', 'uy', 'uz', 'rx', 'ry', 'rz'].map((k, j) => [k, d[i * 6 + j]])),
  }));
  model.shells = [{ ...model.shells[0], nodeIds: model.nodes.map(n => n.id), E, nu, thickness, shearFactor }];
  model.loads = [{ id: 'FORCE', type: 'nodal', P: 1, node: 'N0', dir: '+x', case: 'D' }];
  const combo = await solve(model);
  close(combo.summary.totalReaction[0], -1);
  verify(combo.shellResults.S1_1, form, expected);
}

// Navier's independent odd Fourier series for Mx at the center of a square
// plate under uniform pressure. No FEM stiffness or interpolation is used.
function navier(limit, q = -1, L = 2, poisson = 0.2) {
  let sum = 0;
  for (let m = 1; m <= limit; m += 2) {
    for (let n = 1; n <= limit; n += 2) {
      sum += (-1) ** ((m + n - 2) / 2) * (m * m + poisson * n * n) / (m * n * (m * m + n * n) ** 2);
    }
  }
  return 16 * q * L ** 2 * sum / Math.PI ** 4;
}
const reference = navier(1001);
close(navier(501), reference, 1e-8);
for (const form of ['plate', 'shell']) {
  let previous = 1;
  for (const n of [3, 5, 9]) {
    const combo = await solve(plateFixture(n, form));
    close(combo.summary.totalReaction[2], 4);
    const i = (n + 1) / 2;
    const s = combo.shellResults['S' + i + '_' + i].elasticSection;
    assert.equal(s.status, 'AVAILABLE');
    assert.equal(s.designTransferAllowed, false);
    const error = Math.abs(s.Mx / reference - 1);
    assert.ok(error < previous, 'mesh refinement must reduce center bending error');
    previous = error;
    close(s.My, s.Mx);
    for (const key of ['Qx', 'Qy', 'Mxy']) close(s[key], 0);
  }
  assert.ok(previous < 0.01, '9 × 9 center bending error ' + previous);
}

// Each disconnected domain must assemble just its own pressure and elements.
const multi = plateFixture(3, 'plate'), other = plateFixture(3, 'shell', 4, 'T');
for (const k of ['nodes', 'shells', 'loads']) multi[k].push(...other[k]);
const both = await solve(multi);
close(both.summary.totalReaction[2], 8);
close(both.shellResults.S2_2.elasticSection.Mx, both.shellResults.TS2_2.elasticSection.Mx);
close(both.shellResults.S2_2.elasticSection.center[0], 1);
close(both.shellResults.TS2_2.elasticSection.center[0], 5);

console.log('PASS QM6/MITC4 local section forces, tilted patches, qualifications and square plate convergence');
