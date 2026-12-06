import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeComponent3D } from '../src/index.js';
import { stableHash } from '../src/core/stableHash.js';
import { buildFlatShellQm6Mitc4 } from '../src/solver/shell/flatShellQm6Mitc4.js';
import { createRectangularPlateMesh, solveRectangularPlate } from '../src/solver/shell/plateWorkflow.js';
import {
  buildShellElements,
  buildShellSoaBatch,
  evaluateShellStiffnessBatch,
  getShellWasmStatus,
  initShellWasm,
  recoverShellStressBatch,
  setShellWasmEnabled,
} from '../src/solver/shell/shellBatch.js';
import { buildShellLocalFrame } from '../src/solver/shell/shellElementMath.js';
import { buildSlabPlateMitc4 } from '../src/solver/shell/slabPlateMitc4.js';
import { buildWallMembraneQm6 } from '../src/solver/shell/wallMembraneQm6.js';

const PARITY_TOLERANCE = 1e-10;
const wasmUrl = new URL('../src/nonlinear/equilibrium/backends/phase8_solver.wasm', import.meta.url);
const wasmModule = new WebAssembly.Module(readFileSync(wasmUrl));
const exportNames = WebAssembly.Module.exports(wasmModule).map((item) => item.name);

// ABI surface and self-containment.
assert.deepEqual(WebAssembly.Module.imports(wasmModule), [], 'WASM must have no runtime imports');
for (const name of [
  'p12_shell_abi_version',
  'p12_shell_input_stride',
  'p12_shell_output_stride',
  'p12_shell_scratch',
  'p12_shell_eval_batch',
  'p12_shell_recover_input_stride',
  'p12_shell_recover_output_stride',
  'p12_shell_recover_scratch',
  'p12_shell_recover_stress_batch',
]) assert.ok(exportNames.includes(name), `missing WASM export ${name}`);
const rawExports = new WebAssembly.Instance(wasmModule, {}).exports;
assert.equal(rawExports.p12_shell_abi_version(), 1);
assert.equal(rawExports.p12_shell_eval_batch(0, 0, 0), 0, 'empty batch is a no-op');
const statusBefore = getShellWasmStatus();
assert.equal(statusBefore.loaded, true, `resident shell WASM must load synchronously in Node: ${statusBefore.error}`);
assert.equal(statusBefore.active, true);
assert.equal(await initShellWasm(), true, 'pre-warm resolves immediately once loaded');

// Seeded geometry corpus.
let seed = 0x1234567;
const random = () => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 2 ** 32;
};
const rotate = (nodes, [ax, ay, az], offset = [0, 0, 0]) => {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay), Math.cos(az), Math.sin(az)];
  return nodes.map(({ x, y, z = 0 }) => {
    const y1 = cx * y - sx * z; const z1 = sx * y + cx * z;
    const x2 = cy * x + sy * z1; const z2 = -sy * x + cy * z1;
    return { x: cz * x2 - sz * y1 + offset[0], y: sz * x2 + cz * y1 + offset[1], z: z2 + offset[2] };
  });
};
const square = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }];
const distorted = [{ x: 0, y: 0, z: 0 }, { x: 2.1, y: 0.2, z: 0 }, { x: 2.4, y: 1.6, z: 0 }, { x: -0.3, y: 1.2, z: 0 }];
const warped = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0.012 }, { x: 0, y: 1, z: 0 }];
const rotated3d = rotate(distorted, [0.7, -0.4, 1.3], [3, -2, 5]);
const randomQuad = () => {
  const jitter = () => (random() - 0.5) * 0.5;
  const scale = 0.5 + random() * 3;
  const quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ x: (x + jitter()) * scale, y: (y + jitter()) * scale, z: (random() - 0.5) * 0.002 * scale }));
  return rotate(quad, [random() * 6, random() * 6, random() * 6], [random() * 10, random() * 10, random() * 10]);
};
const geometries = [
  ['square', square],
  ['distorted', distorted],
  ['warped-warning', warped],
  ['rotated-3d', rotated3d],
  ...Array.from({ length: 24 }, (_, index) => [`random-${index}`, randomQuad()]),
];

// 1. Kernel-level parity: 24x24 stiffness, WASM vs JS reference.
const relativeError = (a, b) => {
  let diff = 0; let norm = 0;
  for (let index = 0; index < a.length; index += 1) { diff += (a[index] - b[index]) ** 2; norm += b[index] ** 2; }
  return Math.sqrt(diff) / Math.max(Math.sqrt(norm), Number.MIN_VALUE);
};
const bitIdentical = (a, b) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const kernelRecords = [];
for (const [, nodes] of geometries) {
  const frame = buildShellLocalFrame(nodes);
  assert.equal(frame.ok, true);
  for (const formulation of ['membrane', 'plate', 'shell']) {
    kernelRecords.push({ formulation, frame, E: 30e9 * (0.5 + random()), nu: 0.15 + random() * 0.2, thickness: 0.05 + random() * 0.3, drillingAlpha: 1e-5 * (0.2 + random() * 5), shearFactor: 5 / 6 });
  }
}
const wasmKernel = evaluateShellStiffnessBatch(kernelRecords, { backend: 'wasm' });
const jsKernel = evaluateShellStiffnessBatch(kernelRecords, { backend: 'js' });
const kernelStats = { membrane: [], plate: [], shell: [] };
let identicalMatrices = 0;
for (let index = 0; index < kernelRecords.length; index += 1) {
  const wasm = wasmKernel[index]; const js = jsKernel[index];
  assert.equal(wasm.ok, true); assert.equal(js.ok, true);
  assert.equal(wasm.backend, 'wasm'); assert.equal(js.backend, 'js');
  const error = relativeError(wasm.matrix, js.matrix);
  assert.ok(error <= PARITY_TOLERANCE, `${kernelRecords[index].formulation} #${index} relative error ${error}`);
  kernelStats[kernelRecords[index].formulation].push(error);
  if (bitIdentical(wasm.matrix, js.matrix)) identicalMatrices += 1;
  assert.ok(Object.is(wasm.symmetryError, js.symmetryError));
  for (const key of ['drillingPenaltyModulus', 'drillingStiffness', 'drillingStiffnessRatio']) assert.ok(Object.is(wasm[key], js[key]), key);
  if (js.internalDisplacementOperator) assert.ok(bitIdentical(wasm.internalDisplacementOperator, js.internalDisplacementOperator));
  if (js.membraneMatrix) {
    assert.ok(bitIdentical(wasm.membraneMatrix, js.membraneMatrix));
    assert.ok(bitIdentical(wasm.plateMatrix, js.plateMatrix));
  }
}
assert.equal(identicalMatrices, kernelRecords.length, 'every 24x24 matrix is bit-identical to the JS reference');

// 2. Fail-closed: invalid Jacobians and degenerate inputs return the JS reason codes.
const bowTie = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }];
const reentrant = [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 0.3, y: 0.3, z: 0 }, { x: 0, y: 2, z: 0 }];
for (const nodes of [bowTie, reentrant]) {
  const frame = buildShellLocalFrame(nodes);
  for (const formulation of ['membrane', 'plate', 'shell']) {
    const [wasm] = evaluateShellStiffnessBatch([{ formulation, frame, E: 30e9, nu: 0.2, thickness: 0.2 }]);
    const [js] = evaluateShellStiffnessBatch([{ formulation, frame, E: 30e9, nu: 0.2, thickness: 0.2 }], { backend: 'js' });
    assert.equal(wasm.ok, false, `${formulation} invalid Jacobian must fail closed`);
    assert.equal(wasm.reason, js.reason);
    assert.match(wasm.reason, /JACOBIAN/);
    assert.ok(wasm.wasmStatus > 0, 'WASM reports a non-OK status');
  }
}
const [nonFinite] = evaluateShellStiffnessBatch([{ formulation: 'shell', frame: buildShellLocalFrame(square), E: Number.NaN, nu: 0.2, thickness: 0.2 }]);
assert.equal(nonFinite.ok, false);
assert.equal(nonFinite.wasmStatus, 1, 'non-finite input is rejected by the kernel');

// 3. Element-record parity: every field of the JS builders, including lazily computed matrices.
const referenceBuild = ({ input, formulation, options }) => (formulation === 'membrane'
  ? buildWallMembraneQm6(input, options)
  : formulation === 'plate' ? buildSlabPlateMitc4(input) : buildFlatShellQm6Mitc4(input, options));
const variants = [
  {},
  { nu: 0.25, density: 2400 },
  { material: { E: '2.1e11', nu: '0.3', rho: 7850 } },
  { drillingAlpha: 1e-3 },
  { drillingAlpha: 'invalid' },
  { drillingStiffnessRatioMax: 1e-9 },
  { drillingStiffnessRatioMax: -1 },
  { shearFactor: 0.9 },
  { warpTol: 0.005 },
  { warpTol: 'bad' },
];
const requests = [];
for (const [name, nodes] of geometries) {
  for (const variant of variants) {
    const input = { id: `${name}`, nodes, E: 30e9, t: 0.2, ...variant };
    if (variant.material) delete input.E;
    requests.push({ input, formulation: 'membrane', options: {} });
    requests.push({ input, formulation: 'membrane', options: { drillingAlpha: 2e-5, drillingStiffnessRatioMax: 5e-5 } });
    requests.push({ input, formulation: 'plate' });
    requests.push({ input, formulation: 'shell', options: {} });
    requests.push({ input, formulation: 'shell', options: undefined });
  }
}
const elongated = [{ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 5, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }];
const splitWarp = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0.2 }, { x: 0, y: 1, z: 0 }];
for (const input of [
  { id: 'aspect-blocked', nodes: elongated, E: 30e9, t: 0.2 },
  { id: 'split-warp', nodes: splitWarp, E: 30e9, t: 0.2 },
  { id: 'bow-tie', nodes: bowTie, E: 30e9, t: 0.2 },
  { id: 'bad-thickness', nodes: square, E: 30e9, t: 0 },
  { id: 'bad-shear-factor', nodes: square, E: 30e9, t: 0.2, shearFactor: 2 },
  { id: 'collinear', nodes: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], E: 30e9, t: 0.2 },
]) {
  for (const formulation of ['membrane', 'plate', 'shell']) requests.push({ input, formulation, options: {} });
}
const statusBeforeRecords = getShellWasmStatus();
const residentRecords = buildShellElements(requests);
const statusAfterRecords = getShellWasmStatus();
let residentEvaluated = 0;
for (let index = 0; index < requests.length; index += 1) {
  assert.deepStrictEqual(residentRecords[index], referenceBuild(requests[index]), `record ${index} (${requests[index].input.id}/${requests[index].formulation})`);
  if (residentRecords[index].ok) residentEvaluated += 1;
}
assert.ok(statusAfterRecords.evaluations - statusBeforeRecords.evaluations >= residentEvaluated - 6, 'successful records are evaluated by the resident kernel');
assert.ok(statusAfterRecords.fallbacks - statusBeforeRecords.fallbacks >= 3, 'invalid Jacobians route back to the JS builders');

// SoA batch keeps its contract on the resident path.
const soaElements = geometries.slice(0, 3).map(([name, nodes], index) => ({
  id: `SOA-${index}`, nodes: nodes.map((node, local) => ({ ...node, id: `${name}-${local}` })), E: 30e9, t: 0.2, formulation: ['membrane', 'plate', 'shell'][index],
}));
const soaIndex = new Map(soaElements.flatMap((element) => element.nodes.map((node) => node.id)).map((id, index) => [id, index]));
const soaResident = buildShellSoaBatch(soaElements, soaIndex);
setShellWasmEnabled(false);
const soaJs = buildShellSoaBatch(soaElements, soaIndex);
setShellWasmEnabled(true);
assert.deepStrictEqual(soaResident, soaJs);

// 4. Stress recovery parity.
const recoveryRecords = [];
for (const request of requests.slice(0, 200)) {
  const built = residentRecords[requests.indexOf(request)];
  if (!built.ok || request.formulation === 'shell') continue;
  const projected = built.frame.projected;
  const displacements = Array.from({ length: request.formulation === 'plate' ? 12 : 8 }, () => (random() - 0.5) * 1e-3);
  for (const [xi, eta] of [[0, 0], [-0.5, 0.3], [1, -1]]) {
    recoveryRecords.push({
      formulation: request.formulation,
      projected,
      E: built.material.E,
      nu: built.material.nu,
      thickness: built.thickness,
      shearFactor: built.shearFactor,
      xi,
      eta,
      localDisplacements: displacements,
      internalDisplacementOperator: request.formulation === 'membrane' && xi !== 1 ? built.internalDisplacementOperator : null,
    });
  }
}
recoveryRecords.push({ formulation: 'plate', projected: buildShellLocalFrame(square).projected, E: 1, nu: 0.2, thickness: 0.1, localDisplacements: [1, 2] });
assert.deepStrictEqual(recoverShellStressBatch(recoveryRecords, { backend: 'wasm' }), recoverShellStressBatch(recoveryRecords, { backend: 'js' }));

// 5. Solver integration: identical results with the resident kernel enabled and disabled.
function shellModel(formulation, n = 6) {
  const nodes = [];
  const shells = [];
  // Membranes carry no out-of-plane and plates no in-plane stiffness: keep those meshes
  // axis-aligned (wall in x-z, slab in x-y) and load them accordingly.
  const plane = formulation === 'membrane'
    ? (u, v) => ({ x: u, y: 0, z: v })
    : formulation === 'plate'
      ? (u, v) => ({ x: u, y: v, z: 0 })
      : (u, v) => rotate([{ x: u, y: v, z: 0 }], [0.3, 0.2, 0.1])[0];
  for (let j = 0; j <= n; j += 1) for (let i = 0; i <= n; i += 1) {
    nodes.push({ id: `N${i}-${j}`, ...plane(i * 0.5, j * 0.5), support: j === 0 ? 'fixed' : undefined });
  }
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    shells.push({ id: `S${i}-${j}`, nodeIds: [`N${i}-${j}`, `N${i + 1}-${j}`, `N${i + 1}-${j + 1}`, `N${i}-${j + 1}`], formulation, matId: 'C', thickness: 0.2 });
  }
  const loads = [
    { type: 'nodal', node: `N${n}-${n}`, P: 1e4, dir: formulation === 'plate' ? '+z' : '+x' },
    { type: 'nodal', node: `N0-${n}`, P: -2e4, dir: '+z' },
    ...(formulation === 'membrane' ? [] : [{ type: 'pressure', target: `S1-${n - 1}`, q: 5e3 }]),
  ];
  return { nodes, shells, loads };
}
const material = { id: 'C', E: 30e9, G: 12.5e9, nu: 0.2, density: 2400 };
for (const formulation of ['membrane', 'plate', 'shell']) {
  const { nodes, shells, loads } = shellModel(formulation);
  const solve = () => analyzeComponent3D(nodes, [], loads, { shells, mat: () => material, sec: () => ({}), criteriaModel: {} });
  const resident = solve();
  setShellWasmEnabled(false);
  const reference = solve();
  setShellWasmEnabled(true);
  assert.equal(resident.ok, true, `${formulation} model solves: ${resident.reason}`);
  assert.equal(stableHash({ disp: resident.disp, reactions: resident.reactions, shellResults: resident.shellResults }),
    stableHash({ disp: reference.disp, reactions: reference.reactions, shellResults: reference.shellResults }), `${formulation} solver results`);
}
const plateMesh = createRectangularPlateMesh({ width: 4, height: 4, nx: 6, ny: 6 });
const plateProperties = { E: 30e9, nu: 0.2, t: 0.15 };
const plateResident = solveRectangularPlate(plateMesh, plateProperties, { pressure: 1e4 });
setShellWasmEnabled(false);
const plateReference = solveRectangularPlate(plateMesh, plateProperties, { pressure: 1e4 });
setShellWasmEnabled(true);
assert.equal(plateResident.runHash, plateReference.runHash, 'plate workflow runHash is unchanged');

// Disabled kernel falls back to the JS builders with an explicit status.
setShellWasmEnabled(false);
assert.equal(getShellWasmStatus().active, false);
assert.deepStrictEqual(buildShellElements(requests.slice(0, 5)), requests.slice(0, 5).map(referenceBuild));
setShellWasmEnabled(true);

// 6. Throughput: 1,000 flat-shell elements, JS builders vs resident batch.
const performanceRequests = Array.from({ length: 1000 }, (_, index) => {
  const i = index % 40; const j = Math.floor(index / 40);
  const nodes = rotate([{ x: i, y: j }, { x: i + 1.05, y: j + 0.02 }, { x: i + 1, y: j + 1 }, { x: i - 0.03, y: j + 0.97 }], [0.4, 0.1, 0.2]);
  return { input: { id: `P${index}`, nodes, E: 30e9, nu: 0.2, t: 0.2 }, formulation: ['shell', 'plate', 'membrane'][index % 3], options: {} };
});
const kernelPerformanceRecords = performanceRequests.map(({ input, formulation }) => ({ formulation, frame: buildShellLocalFrame(input.nodes), E: 30e9, nu: 0.2, thickness: 0.2 }));
const time = (fn, repeats = 5) => {
  fn();
  const samples = [];
  for (let run = 0; run < repeats; run += 1) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return samples.sort((a, b) => a - b)[Math.floor(repeats / 2)];
};
const jsRecordMs = time(() => performanceRequests.map(referenceBuild));
const wasmRecordMs = time(() => buildShellElements(performanceRequests));
const jsKernelMs = time(() => evaluateShellStiffnessBatch(kernelPerformanceRecords, { backend: 'js' }));
const wasmKernelMs = time(() => evaluateShellStiffnessBatch(kernelPerformanceRecords, { backend: 'wasm' }));
const maxError = (values) => Math.max(0, ...values);
const report = {
  version: 'p12-m1-shell-wasm-parity-v1',
  abiVersion: rawExports.p12_shell_abi_version(),
  wasmImports: WebAssembly.Module.imports(wasmModule).length,
  kernelParity: {
    records: kernelRecords.length,
    bitIdenticalMatrices: identicalMatrices,
    maxRelativeError: { membraneQm6: maxError(kernelStats.membrane), plateMitc4: maxError(kernelStats.plate), flatShell: maxError(kernelStats.shell) },
    tolerance: PARITY_TOLERANCE,
  },
  elementRecordParity: { records: requests.length, residentEvaluated },
  recoveryParity: { records: recoveryRecords.length },
  performance1000: {
    elementRecords: { jsMs: round(jsRecordMs), wasmMs: round(wasmRecordMs), speedup: round(jsRecordMs / wasmRecordMs) },
    stiffnessKernel: { jsMs: round(jsKernelMs), wasmMs: round(wasmKernelMs), speedup: round(jsKernelMs / wasmKernelMs) },
  },
  status: getShellWasmStatus(),
};
assert.ok(wasmKernelMs < jsKernelMs, 'resident kernel is faster than the JS reference');
console.log(JSON.stringify(report, null, 2));
console.log('PASS p12-m1 shell WASM parity: QM6/MITC4/flat-shell 24x24 bit-identical, fail-closed, solver hashes unchanged');

function round(value) { return Math.round(value * 100) / 100; }
