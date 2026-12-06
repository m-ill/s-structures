import { buildFlatShellQm6Mitc4, FLAT_SHELL_QM6_MITC4_VERSION, FLAT_SHELL_QUALIFIED_WARP_TOLERANCE_MAX } from './flatShellQm6Mitc4.js';
import {
  buildSlabPlateMitc4,
  MITC4_QUALIFIED_ELEMENT_ASPECT_RATIO_MAX,
  MITC4_QUALIFIED_JACOBIAN_RECIPROCAL_CONDITION_MIN,
  MITC4_QUALIFIED_WARP_RATIO_MAX,
  SLAB_PLATE_MITC4_VERSION,
  SLAB_PLATE_NUMERICAL_QUALIFICATION_VERSION,
} from './slabPlateMitc4.js';
import {
  buildWallMembraneQm6,
  DRILLING_ALPHA_QUALIFIED_RANGE,
  DRILLING_STIFFNESS_RATIO_QUALIFIED_MAX,
  WALL_MEMBRANE_QM6_VERSION,
  WALL_MEMBRANE_QUALIFIED_ELEMENT_ASPECT_RATIO_MAX,
  WALL_MEMBRANE_QUALIFIED_JACOBIAN_RECIPROCAL_CONDITION_MIN,
  WALL_MEMBRANE_QUALIFIED_WARP_RATIO_MAX,
} from './wallMembraneQm6.js';
import {
  addMatrices,
  buildShellLocalFrame,
  DRILLING_FORMULATION,
  embedMembrane24,
  embedPlate24,
  matrixIsFinite,
  MITC4_FORMULATION,
  mitc4PlateLocal,
  plateBendingMatrix,
  q4GeometryQuality,
  QM6_FORMULATION,
  qm6MembraneLocal,
  quadAreaInPlane,
  recoverMembraneStress,
  recoverMitc4PlateResult,
  SHELL_ELEMENT_MATH_VERSION,
  symmetryError,
  zeros,
} from './shellElementMath.js';

export const SHELL_BATCH_VERSION = 'p10-m9-shell-soa-batch-v4-fail-closed-qualified';
export const SHELL_TYPE = Object.freeze({ membrane: 1, plate: 2, shell: 3, fem: 3 });

// Resident WASM kernel (native/phase8-solver/src/shell.rs, p12_* ABI). The kernel evaluates the
// QM6/MITC4 local stiffness and the 24x24 embedding with the JS operand order, so matrices agree
// bit for bit with shellElementMath.js. The JS builders stay the reference and the fallback for
// every non-OK status, so failure reasons are unchanged. Element records built on the resident
// path carry the same fields as the JS builders; matrices that no solver path consumes
// (local/component matrices) are computed lazily by the JS builder on first access.
const SHELL_WASM_ABI_VERSION = 1;
const SHELL_WASM_CAPACITY = 64;
const SHELL_MODE = Object.freeze({ membrane: 0, plate: 1, shell: 2 });
const SHELL_IN = Object.freeze({
  mode: 0,
  E: 1,
  nuMembrane: 2,
  nuPlate: 3,
  thickness: 4,
  drillingAlpha: 5,
  shearFactor: 6,
  bendingScale: 7,
  characteristicLength: 8,
  e1: 9,
  e2: 12,
  normal: 15,
  projected: 18,
  stride: 32,
});
const SHELL_OUT = Object.freeze({
  status: 0,
  symmetryError: 1,
  drillingPenaltyModulus: 2,
  drillingMaxAbs: 3,
  drillingRatio: 4,
  membraneSymmetryError: 5,
  plateSymmetryError: 6,
  internalOperator: 7,
  matrix: 40,
  membraneMatrix: 616,
  plateMatrix: 1192,
  stride: 1768,
});
const SHELL_RECOVER_IN = Object.freeze({
  mode: 0,
  E: 1,
  nu: 2,
  thickness: 3,
  shearFactor: 4,
  bendingScale: 5,
  xi: 6,
  eta: 7,
  hasInternalOperator: 8,
  projected: 9,
  displacement: 17,
  internalOperator: 29,
  stride: 64,
});
const SHELL_RECOVER_OUT = Object.freeze({ status: 0, values: 1, stride: 12 });
// Record assembly below mirrors these builder revisions; any other revision disables the
// resident path instead of silently diverging from the JS builders.
const MIRRORED_BUILDER_VERSIONS = Object.freeze([
  [SHELL_ELEMENT_MATH_VERSION, 'p10-m9-shell-element-math-v3-mitc4-qm6-eas'],
  [WALL_MEMBRANE_QM6_VERSION, 'p10-m9a-wall-membrane-qm6-eas-v5-finite-dimensionless-qualified'],
  [SLAB_PLATE_MITC4_VERSION, 'p10-m9b-slab-plate-mitc4-v5-finite-geometry-qualified'],
  [FLAT_SHELL_QM6_MITC4_VERSION, 'p10-m9c-flat-shell-qm6-mitc4-v5-propagated-hard-scope'],
]);
const SHELL_WASM_URL = new URL('../../nonlinear/equilibrium/backends/phase8_solver.wasm', import.meta.url);
let shellKernel = null;
let shellWasmEnabled = MIRRORED_BUILDER_VERSIONS.every(([actual, expected]) => actual === expected);
let shellWasmLoadError = shellWasmEnabled ? null : new Error('Shell builder revision differs from the resident kernel mirror.');

function installShellKernel(module) {
  if (WebAssembly.Module.imports(module).length !== 0) {
    throw shellError('SHELL_WASM_IMPORTS', 'Resident shell WASM must be self-contained.');
  }
  const exports = new WebAssembly.Instance(module, {}).exports;
  if (
    typeof exports.p12_shell_abi_version !== 'function'
    || typeof exports.p12_shell_eval_batch !== 'function'
    || typeof exports.p12_shell_recover_stress_batch !== 'function'
    || typeof exports.p12_shell_scratch !== 'function'
    || typeof exports.p12_shell_recover_scratch !== 'function'
    || !(exports.memory instanceof WebAssembly.Memory)
    || exports.p12_shell_abi_version() >>> 0 !== SHELL_WASM_ABI_VERSION
    || exports.p12_shell_input_stride() >>> 0 !== SHELL_IN.stride
    || exports.p12_shell_output_stride() >>> 0 !== SHELL_OUT.stride
    || exports.p12_shell_recover_input_stride() >>> 0 !== SHELL_RECOVER_IN.stride
    || exports.p12_shell_recover_output_stride() >>> 0 !== SHELL_RECOVER_OUT.stride
  ) {
    throw shellError('SHELL_WASM_ABI', 'Resident shell WASM ABI mismatch.');
  }
  const capacity = SHELL_WASM_CAPACITY;
  const inputPointer = exports.p12_shell_scratch(capacity) >>> 0;
  const recoverInputPointer = exports.p12_shell_recover_scratch(capacity) >>> 0;
  shellKernel = {
    exports,
    capacity,
    inputPointer,
    outputPointer: inputPointer + capacity * SHELL_IN.stride * Float64Array.BYTES_PER_ELEMENT,
    recoverInputPointer,
    recoverOutputPointer: recoverInputPointer + capacity * SHELL_RECOVER_IN.stride * Float64Array.BYTES_PER_ELEMENT,
    buffer: null,
    input: null,
    output: null,
    recoverInput: null,
    recoverOutput: null,
    evaluations: 0,
    fallbacks: 0,
  };
  shellWasmLoadError = null;
}

function shellKernelViews(kernel) {
  const buffer = kernel.exports.memory.buffer;
  if (kernel.buffer !== buffer) {
    kernel.buffer = buffer;
    kernel.input = new Float64Array(buffer, kernel.inputPointer, kernel.capacity * SHELL_IN.stride);
    kernel.output = new Float64Array(buffer, kernel.outputPointer, kernel.capacity * SHELL_OUT.stride);
    kernel.recoverInput = new Float64Array(buffer, kernel.recoverInputPointer, kernel.capacity * SHELL_RECOVER_IN.stride);
    kernel.recoverOutput = new Float64Array(buffer, kernel.recoverOutputPointer, kernel.capacity * SHELL_RECOVER_OUT.stride);
  }
  return kernel;
}

function loadShellKernelSync() {
  const runtime = globalThis.process;
  if (
    typeof WebAssembly !== 'object'
    || !runtime?.versions?.node
    || typeof runtime.getBuiltinModule !== 'function'
    || SHELL_WASM_URL.protocol !== 'file:'
  ) return;
  if (/^(0|false|off)$/i.test(String(runtime.env?.S_STRUCTURES_SHELL_WASM ?? ''))) {
    shellWasmEnabled = false;
    return;
  }
  try {
    const { readFileSync } = runtime.getBuiltinModule('node:fs');
    installShellKernel(new WebAssembly.Module(readFileSync(SHELL_WASM_URL)));
  } catch (error) {
    shellKernel = null;
    shellWasmLoadError = error;
  }
}

loadShellKernelSync();

/**
 * Pre-warms the resident WASM shell kernel where synchronous loading is unavailable (browsers).
 * Until it resolves, shell elements are built by the JS reference path.
 */
export async function initShellWasm({ wasmBytes, wasmUrl } = {}) {
  if (shellKernel) return true;
  try {
    let module;
    if (wasmBytes instanceof WebAssembly.Module) {
      module = wasmBytes;
    } else if (wasmBytes != null) {
      module = await WebAssembly.compile(wasmBytes);
    } else {
      const response = await fetch(wasmUrl ?? SHELL_WASM_URL);
      if (!response.ok) throw new Error(`Failed to fetch shell WASM (${response.status}).`);
      module = await WebAssembly.compile(await response.arrayBuffer());
    }
    installShellKernel(module);
    return true;
  } catch (error) {
    shellKernel = null;
    shellWasmLoadError = error;
    return false;
  }
}

/** Enables or disables the resident WASM kernel (the JS builders are always available). */
export function setShellWasmEnabled(enabled) {
  shellWasmEnabled = Boolean(enabled);
}

export function getShellWasmStatus() {
  return {
    loaded: shellKernel != null,
    enabled: shellWasmEnabled,
    active: shellKernel != null && shellWasmEnabled,
    abiVersion: shellKernel ? shellKernel.exports.p12_shell_abi_version() >>> 0 : null,
    evaluations: shellKernel ? shellKernel.evaluations : 0,
    fallbacks: shellKernel ? shellKernel.fallbacks : 0,
    error: shellWasmLoadError ? String(shellWasmLoadError.message || shellWasmLoadError) : null,
  };
}

function activeShellKernel() {
  return shellKernel && shellWasmEnabled ? shellKernelViews(shellKernel) : null;
}

export function buildShellSoaBatch(elements = [], nodeIndex = new Map()) {
  if (!Array.isArray(elements) || elements.length === 0) {
    return { ok: false, reason: 'SHELL_BATCH_EMPTY' };
  }
  const requests = [];
  let unsupported = null;
  for (const input of elements) {
    const formulation = normalizeFormulation(input.formulation);
    if (!formulation) {
      unsupported = { ok: false, reason: 'SHELL_FORMULATION_UNSUPPORTED', elementId: input.id || null };
      break;
    }
    requests.push({ input, formulation });
  }
  const builtElements = buildShellElements(requests);
  const count = elements.length;
  const typeCodes = new Uint8Array(count);
  const nodeIndices = new Int32Array(count * 4);
  const properties = new Float64Array(count * 4);
  const matrixOffsets = new Int32Array(count + 1);
  const dofOffsets = new Int32Array(count + 1);
  const matrices = [];
  const rows = [];
  for (let index = 0; index < requests.length; index += 1) {
    const { input, formulation } = requests[index];
    const built = builtElements[index];
    if (!built.ok) return { ok: false, reason: built.reason, elementId: input.id || null, element: built };
    typeCodes[index] = SHELL_TYPE[formulation];
    const ids = input.nodeIds || input.nodes.map((node) => node.id);
    const resolvedNodeIndices = ids.map((id) => lookupNode(nodeIndex, id));
    const missingLocal = resolvedNodeIndices.findIndex((value) => !Number.isInteger(value) || value < 0);
    if (missingLocal >= 0) {
      return {
        ok: false,
        reason: 'SHELL_NODE_INDEX_MISSING',
        elementId: input.id || null,
        nodeId: ids[missingLocal] ?? null,
      };
    }
    if (new Set(resolvedNodeIndices).size !== 4) {
      return { ok: false, reason: 'SHELL_NODE_INDEX_DUPLICATE', elementId: input.id || null };
    }
    for (let local = 0; local < 4; local += 1) nodeIndices[index * 4 + local] = resolvedNodeIndices[local];
    properties.set([built.thickness, built.material?.E || built.membrane?.material.E || 0, built.material?.nu ?? built.membrane?.material.nu ?? 0, built.area], index * 4);
    matrices.push(Float64Array.from(built.matrix.flat()));
    matrixOffsets[index + 1] = matrixOffsets[index] + 24 * 24;
    dofOffsets[index + 1] = dofOffsets[index] + 24;
    rows.push(built);
  }
  if (unsupported) return unsupported;
  const blockers = [...new Set(rows.flatMap(elementQualificationBlockers))];
  return {
    ok: true,
    version: SHELL_BATCH_VERSION,
    elementCount: count,
    typeCodes,
    nodeIndices,
    properties,
    matrixOffsets,
    dofOffsets,
    matrices,
    rows,
    elementVersions: rows.map((row) => row.version),
    elementFormulations: rows.map((row) => row.elementFormulation),
    qualificationStatus: blockers.length ? 'blocked' : 'qualified',
    designTransferAllowed: blockers.length === 0,
    blockers,
  };
}

export function buildShellElementScatters(batch, dofPerNode = 6) {
  return Array.from({ length: batch.elementCount }, (_, element) => {
    const dofs = [];
    for (let local = 0; local < 4; local += 1) {
      const node = batch.nodeIndices[element * 4 + local];
      for (let component = 0; component < 6; component += 1) dofs.push(node * dofPerNode + component);
    }
    return { element, dofs: Int32Array.from(dofs) };
  });
}

/**
 * Builds shell element records for `requests = [{ input, formulation, options }]`, where
 * `formulation` is 'membrane' | 'plate' | 'shell' and `options` is the builder option argument.
 * Each record equals what buildWallMembraneQm6 / buildSlabPlateMitc4 / buildFlatShellQm6Mitc4
 * return for the same arguments. Stiffness is evaluated in resident WASM batches when available;
 * any record outside the mirrored success path is built by the JS builder.
 */
export function buildShellElements(requests = []) {
  const results = new Array(requests.length);
  const kernel = activeShellKernel();
  const pending = [];
  for (let index = 0; index < requests.length; index += 1) {
    const { input = {}, formulation, options } = requests[index];
    const prepared = kernel ? prepareShellElement(input, formulation, options) : null;
    if (prepared) pending.push({ index, prepared });
    else results[index] = buildByFormulation(input, formulation, options);
  }
  for (let start = 0; start < pending.length; start += kernel.capacity) {
    const chunk = pending.slice(start, start + kernel.capacity);
    chunk.forEach(({ prepared }, slot) => writeStiffnessRecord(kernel.input, slot * SHELL_IN.stride, prepared.record));
    kernel.exports.p12_shell_eval_batch(chunk.length, kernel.inputPointer, kernel.outputPointer);
    shellKernelViews(kernel);
    kernel.evaluations += chunk.length;
    chunk.forEach(({ index, prepared }, slot) => {
      const base = slot * SHELL_OUT.stride;
      if (kernel.output[base + SHELL_OUT.status] !== 0) {
        kernel.fallbacks += 1;
        const { input = {}, formulation, options } = requests[index];
        results[index] = buildByFormulation(input, formulation, options);
        return;
      }
      results[index] = prepared.finish(kernel.output, base);
    });
  }
  return results;
}

/**
 * Low-level stiffness batch: `records = [{ formulation, frame, E, nu, nuMembrane?, nuPlate?,
 * thickness, drillingAlpha?, shearFactor? }]` with `frame` from buildShellLocalFrame. Returns per
 * record `{ ok, backend, matrix: Float64Array(576), ... }`. `options.backend` selects 'auto'
 * (default), 'wasm' or 'js'; WASM failures are re-evaluated on the JS path for the reason code.
 */
export function evaluateShellStiffnessBatch(records = [], options = {}) {
  const backend = options.backend || 'auto';
  const kernel = backend === 'js' ? null : activeShellKernel();
  if (backend === 'wasm' && !kernel) throw shellError('SHELL_WASM_UNAVAILABLE', 'Resident shell WASM is not active.');
  const normalized = records.map(normalizeStiffnessRecord);
  if (!kernel) return normalized.map(evaluateStiffnessJs);
  const results = new Array(normalized.length);
  const pending = [];
  normalized.forEach((record, index) => {
    if (record.mode != null && record.frame?.ok) pending.push(index);
    else results[index] = evaluateStiffnessJs(record);
  });
  for (let start = 0; start < pending.length; start += kernel.capacity) {
    const chunk = pending.slice(start, start + kernel.capacity);
    chunk.forEach((index, slot) => writeStiffnessRecord(kernel.input, slot * SHELL_IN.stride, normalized[index]));
    kernel.exports.p12_shell_eval_batch(chunk.length, kernel.inputPointer, kernel.outputPointer);
    shellKernelViews(kernel);
    kernel.evaluations += chunk.length;
    chunk.forEach((index, slot) => {
      const record = normalized[index];
      const base = slot * SHELL_OUT.stride;
      const status = kernel.output[base + SHELL_OUT.status];
      if (status !== 0) {
        kernel.fallbacks += 1;
        results[index] = { ...evaluateStiffnessJs(record), wasmStatus: status };
        return;
      }
      const out = kernel.output;
      const shell = record.mode === SHELL_MODE.shell;
      const membrane = record.mode !== SHELL_MODE.plate;
      results[index] = {
        ok: true,
        backend: 'wasm',
        formulation: record.formulation,
        matrix: out.slice(base + SHELL_OUT.matrix, base + SHELL_OUT.matrix + 576),
        membraneMatrix: shell ? out.slice(base + SHELL_OUT.membraneMatrix, base + SHELL_OUT.membraneMatrix + 576) : null,
        plateMatrix: shell ? out.slice(base + SHELL_OUT.plateMatrix, base + SHELL_OUT.plateMatrix + 576) : null,
        symmetryError: out[base + SHELL_OUT.symmetryError],
        drillingPenaltyModulus: membrane ? out[base + SHELL_OUT.drillingPenaltyModulus] : null,
        drillingStiffness: membrane ? out[base + SHELL_OUT.drillingMaxAbs] : null,
        drillingStiffnessRatio: membrane ? out[base + SHELL_OUT.drillingRatio] : null,
        internalDisplacementOperator: membrane ? out.slice(base + SHELL_OUT.internalOperator, base + SHELL_OUT.internalOperator + 32) : null,
      };
    });
  }
  return results;
}

/**
 * Batch stress recovery: `records = [{ formulation: 'membrane' | 'plate', projected, E, nu,
 * thickness, shearFactor?, xi?, eta?, localDisplacements, internalDisplacementOperator? }]`.
 * Results match recoverMembraneStress / recoverMitc4PlateResult.
 */
export function recoverShellStressBatch(records = [], options = {}) {
  const backend = options.backend || 'auto';
  const kernel = backend === 'js' ? null : activeShellKernel();
  if (backend === 'wasm' && !kernel) throw shellError('SHELL_WASM_UNAVAILABLE', 'Resident shell WASM is not active.');
  const normalized = records.map(normalizeRecoveryRecord);
  if (!kernel) return normalized.map(recoverStressJs);
  const results = new Array(normalized.length);
  for (let start = 0; start < normalized.length; start += kernel.capacity) {
    const chunk = normalized.slice(start, start + kernel.capacity);
    const slots = [];
    chunk.forEach((record, offset) => {
      if (!record.valid) {
        results[start + offset] = recoverStressJs(record);
        return;
      }
      writeRecoveryRecord(kernel.recoverInput, slots.length * SHELL_RECOVER_IN.stride, record);
      slots.push(offset);
    });
    if (!slots.length) continue;
    kernel.exports.p12_shell_recover_stress_batch(slots.length, kernel.recoverInputPointer, kernel.recoverOutputPointer);
    shellKernelViews(kernel);
    kernel.evaluations += slots.length;
    slots.forEach((offset, slot) => {
      const record = chunk[offset];
      const base = slot * SHELL_RECOVER_OUT.stride;
      if (kernel.recoverOutput[base + SHELL_RECOVER_OUT.status] !== 0) {
        kernel.fallbacks += 1;
        results[start + offset] = recoverStressJs(record);
        return;
      }
      const v = kernel.recoverOutput.subarray(base + SHELL_RECOVER_OUT.values, base + SHELL_RECOVER_OUT.stride);
      results[start + offset] = record.mode === SHELL_MODE.membrane
        ? {
          ok: true,
          strain: { ex: v[0], ey: v[1], gxy: v[2] },
          stress: { sx: v[3], sy: v[4], txy: v[5] },
          enhancedParameters: record.internalDisplacementOperator ? [v[6], v[7], v[8], v[9]] : null,
        }
        : {
          ok: true,
          xi: record.xi,
          eta: record.eta,
          curvature: { kx: v[0], ky: v[1], kxy: v[2] },
          moment: { Mx: v[3], My: v[4], Mxy: v[5] },
          shearStrain: { gxz: v[6], gyz: v[7] },
          shear: { Qx: v[8], Qy: v[9] },
          shearFactor: record.shearFactor,
        };
    });
  }
  return results;
}

function normalizeStiffnessRecord(record = {}) {
  const formulation = normalizeFormulation(record.formulation) || record.formulation;
  const nu = record.nu;
  return {
    formulation,
    mode: SHELL_MODE[formulation],
    frame: record.frame,
    E: record.E,
    nuMembrane: record.nuMembrane ?? nu,
    nuPlate: record.nuPlate ?? nu,
    thickness: record.thickness,
    drillingAlpha: record.drillingAlpha ?? 1e-5,
    shearFactor: record.shearFactor ?? MITC4_FORMULATION.shearFactor,
  };
}

function evaluateStiffnessJs(record) {
  const { frame, E, thickness } = record;
  const failure = (built) => ({ ok: false, backend: 'js', formulation: record.formulation, reason: built?.reason || 'SHELL_FORMULATION_UNSUPPORTED' });
  if (record.mode == null || !frame?.ok) return failure(frame);
  let membrane = null;
  let plate = null;
  if (record.mode !== SHELL_MODE.plate) {
    const local = qm6MembraneLocal(frame.projected, E, record.nuMembrane, thickness);
    if (!local.ok) return failure(local);
    const embedded = embedMembrane24(local.matrix, frame, record.drillingAlpha, { E, nu: record.nuMembrane, thickness });
    if (!embedded.ok) return failure(embedded);
    membrane = { local, embedded };
  }
  if (record.mode !== SHELL_MODE.membrane) {
    const local = mitc4PlateLocal(frame.projected, E, record.nuPlate, thickness, record.shearFactor);
    if (!local.ok) return failure(local);
    const embedded = embedPlate24(local.matrix, frame);
    if (!matrixIsFinite(local.matrix) || !matrixIsFinite(embedded.matrix)) return failure({ reason: 'SHELL_STIFFNESS_NONFINITE' });
    plate = { local, embedded };
  }
  const matrix = membrane && plate
    ? addMatrices(membrane.embedded.matrix, plate.embedded.matrix)
    : (membrane || plate).embedded.matrix;
  return {
    ok: true,
    backend: 'js',
    formulation: record.formulation,
    matrix: Float64Array.from(matrix.flat()),
    membraneMatrix: membrane && plate ? Float64Array.from(membrane.embedded.matrix.flat()) : null,
    plateMatrix: membrane && plate ? Float64Array.from(plate.embedded.matrix.flat()) : null,
    symmetryError: symmetryError(matrix),
    drillingPenaltyModulus: membrane ? membrane.embedded.drillingPenaltyModulus : null,
    drillingStiffness: membrane ? membrane.embedded.drillingStiffness : null,
    drillingStiffnessRatio: membrane ? membrane.embedded.drillingStiffnessRatio : null,
    internalDisplacementOperator: membrane ? Float64Array.from(membrane.local.internalDisplacementOperator.flat()) : null,
  };
}

function writeStiffnessRecord(view, base, record) {
  const { frame } = record;
  view[base + SHELL_IN.mode] = record.mode;
  view[base + SHELL_IN.E] = record.E;
  view[base + SHELL_IN.nuMembrane] = record.mode === SHELL_MODE.plate ? 0 : record.nuMembrane;
  view[base + SHELL_IN.nuPlate] = record.mode === SHELL_MODE.membrane ? 0 : record.nuPlate;
  view[base + SHELL_IN.thickness] = record.thickness;
  view[base + SHELL_IN.drillingAlpha] = record.mode === SHELL_MODE.plate ? 0 : record.drillingAlpha;
  view[base + SHELL_IN.shearFactor] = record.mode === SHELL_MODE.membrane ? 0 : record.shearFactor;
  view[base + SHELL_IN.bendingScale] = record.thickness ** 3 / 12;
  view[base + SHELL_IN.characteristicLength] = frame.characteristicLength;
  for (let axis = 0; axis < 3; axis += 1) {
    view[base + SHELL_IN.e1 + axis] = frame.e1[axis];
    view[base + SHELL_IN.e2 + axis] = frame.e2[axis];
    view[base + SHELL_IN.normal + axis] = frame.normal[axis];
  }
  for (let node = 0; node < 4; node += 1) {
    const point = frame.projected[node];
    view[base + SHELL_IN.projected + node * 3] = point.x;
    view[base + SHELL_IN.projected + node * 3 + 1] = point.y;
    view[base + SHELL_IN.projected + node * 3 + 2] = point.d;
  }
  for (let slot = SHELL_IN.projected + 12; slot < SHELL_IN.stride; slot += 1) view[base + slot] = 0;
}

function normalizeRecoveryRecord(record = {}) {
  const formulation = record.formulation === 'plate' ? 'plate' : 'membrane';
  const displacements = Array.from(record.localDisplacements || []);
  const operator = record.internalDisplacementOperator || null;
  const size = formulation === 'plate' ? 12 : 8;
  const projected = record.projected || [];
  const valid = projected.length === 4
    && displacements.length === size
    && displacements.every((value) => Number.isFinite(Number(value)))
    && (!operator || (operator.length === 4 && Array.from(operator).every((row) => row.length === 8)));
  return {
    formulation,
    mode: SHELL_MODE[formulation],
    valid,
    projected,
    E: record.E,
    nu: record.nu,
    thickness: record.thickness,
    shearFactor: record.shearFactor ?? MITC4_FORMULATION.shearFactor,
    xi: Number(record.xi ?? 0),
    eta: Number(record.eta ?? 0),
    localDisplacements: displacements,
    internalDisplacementOperator: operator,
  };
}

function recoverStressJs(record) {
  if (record.mode === SHELL_MODE.plate) {
    return recoverMitc4PlateResult(record.projected, record.localDisplacements, record.E, record.nu, record.thickness, record.xi, record.eta, record.shearFactor);
  }
  return recoverMembraneStress(record.projected, record.localDisplacements, record.E, record.nu, record.xi, record.eta, {
    internalDisplacementOperator: record.internalDisplacementOperator,
  });
}

function writeRecoveryRecord(view, base, record) {
  const plate = record.mode === SHELL_MODE.plate;
  view[base + SHELL_RECOVER_IN.mode] = record.mode;
  view[base + SHELL_RECOVER_IN.E] = record.E;
  view[base + SHELL_RECOVER_IN.nu] = record.nu;
  view[base + SHELL_RECOVER_IN.thickness] = plate ? record.thickness : 0;
  view[base + SHELL_RECOVER_IN.shearFactor] = plate ? record.shearFactor : 0;
  view[base + SHELL_RECOVER_IN.bendingScale] = plate ? record.thickness ** 3 / 12 : 0;
  view[base + SHELL_RECOVER_IN.xi] = record.xi;
  view[base + SHELL_RECOVER_IN.eta] = record.eta;
  view[base + SHELL_RECOVER_IN.hasInternalOperator] = !plate && record.internalDisplacementOperator ? 1 : 0;
  for (let node = 0; node < 4; node += 1) {
    view[base + SHELL_RECOVER_IN.projected + node * 2] = record.projected[node].x;
    view[base + SHELL_RECOVER_IN.projected + node * 2 + 1] = record.projected[node].y;
  }
  for (let index = 0; index < 12; index += 1) {
    view[base + SHELL_RECOVER_IN.displacement + index] = index < record.localDisplacements.length ? Number(record.localDisplacements[index]) : 0;
  }
  for (let row = 0; row < 4; row += 1) for (let column = 0; column < 8; column += 1) {
    const value = !plate && record.internalDisplacementOperator ? record.internalDisplacementOperator[row][column] : 0;
    view[base + SHELL_RECOVER_IN.internalOperator + row * 8 + column] = value;
  }
  for (let slot = SHELL_RECOVER_IN.internalOperator + 32; slot < SHELL_RECOVER_IN.stride; slot += 1) view[base + slot] = 0;
}

// --- Resident element records -------------------------------------------------------------
// The functions below repeat the success path of buildWallMembraneQm6, buildSlabPlateMitc4 and
// buildFlatShellQm6Mitc4 (same field order and expressions). They return null whenever an input
// would leave that path, which routes the element to the JS builder.

function prepareShellElement(input, formulation, options) {
  if (formulation === 'membrane') {
    const membrane = prepareMembrane(input, options === undefined ? {} : options);
    if (!membrane) return null;
    return {
      record: stiffnessRecord(SHELL_MODE.membrane, membrane, null),
      finish: (out, base) => membrane.finish(out, base, SHELL_OUT.matrix, SHELL_OUT.symmetryError),
    };
  }
  if (formulation === 'plate') {
    const plate = preparePlate(input);
    if (!plate) return null;
    return {
      record: stiffnessRecord(SHELL_MODE.plate, null, plate),
      finish: (out, base) => plate.finish(out, base, SHELL_OUT.matrix, SHELL_OUT.symmetryError),
    };
  }
  if (formulation === 'shell') return prepareFlatShell(input, options === undefined ? {} : options);
  return null;
}

function stiffnessRecord(mode, membrane, plate) {
  const source = membrane || plate;
  return {
    mode,
    frame: source.frame,
    E: source.E,
    nuMembrane: membrane ? membrane.nu : 0,
    nuPlate: plate ? plate.nu : 0,
    thickness: source.thickness,
    drillingAlpha: membrane ? membrane.drillingAlpha : 0,
    shearFactor: plate ? plate.shearFactor : 0,
  };
}

function prepareMembrane(input, options) {
  if (options == null) return null;
  const nodes = input.nodes || [];
  const properties = resolveProperties(input, input.material || {}, 0.2);
  if (!properties.ok) return null;
  const { E, nu, thickness, density } = properties;
  const frame = buildShellLocalFrame(nodes);
  if (!frame.ok) return null;
  const suppliedDrillingAlpha = options.drillingAlpha ?? input.drillingAlpha;
  const requestedDrillingAlpha = suppliedDrillingAlpha == null ? 1e-5 : strictNumeric(suppliedDrillingAlpha);
  const drillingAlphaInRange = Number.isFinite(requestedDrillingAlpha)
    && requestedDrillingAlpha >= DRILLING_ALPHA_QUALIFIED_RANGE.min
    && requestedDrillingAlpha <= DRILLING_ALPHA_QUALIFIED_RANGE.max;
  const drillingAlpha = drillingAlphaInRange
    ? requestedDrillingAlpha
    : Math.min(
      DRILLING_ALPHA_QUALIFIED_RANGE.max,
      Math.max(
        DRILLING_ALPHA_QUALIFIED_RANGE.min,
        Number.isFinite(requestedDrillingAlpha) ? requestedDrillingAlpha : 1e-5,
      ),
    );
  const area = quadAreaInPlane(frame.projected);
  if (!Number.isFinite(density * thickness * area)) return null;
  const suppliedRatioMax = options.drillingStiffnessRatioMax !== undefined
    ? options.drillingStiffnessRatioMax
    : input.drillingStiffnessRatioMax;
  const reference = lazyReference(buildWallMembraneQm6, snapshotInput(input), { ...options });
  return {
    frame,
    E,
    nu,
    thickness,
    drillingAlpha,
    finish(out, base, matrixOffset, symmetryOffset) {
      const drillingStiffnessRatio = out[base + SHELL_OUT.drillingRatio];
      const ratioLimitProvided = suppliedRatioMax !== undefined;
      const requestedRatioMax = strictNumeric(suppliedRatioMax);
      const ratioLimitValid = !ratioLimitProvided || (Number.isFinite(requestedRatioMax) && requestedRatioMax > 0);
      const drillingStiffnessRatioMax = Math.min(
        DRILLING_STIFFNESS_RATIO_QUALIFIED_MAX,
        ratioLimitValid && ratioLimitProvided
          ? requestedRatioMax
          : DRILLING_STIFFNESS_RATIO_QUALIFIED_MAX,
      );
      const drillingRatioQualified = drillingStiffnessRatio <= drillingStiffnessRatioMax;
      const geometry = q4GeometryQuality(frame.projected);
      const geometryBlockers = [
        geometry.aspectRatio > WALL_MEMBRANE_QUALIFIED_ELEMENT_ASPECT_RATIO_MAX * (1 + 1e-12)
          ? 'SHELL_ELEMENT_ASPECT_RATIO_OUTSIDE_QUALIFIED_RANGE' : null,
        geometry.minimumJacobianReciprocalCondition < WALL_MEMBRANE_QUALIFIED_JACOBIAN_RECIPROCAL_CONDITION_MIN * (1 - 1e-12)
          ? 'SHELL_ELEMENT_JACOBIAN_CONDITION_OUTSIDE_QUALIFIED_RANGE' : null,
        frame.maxWarpRatio > WALL_MEMBRANE_QUALIFIED_WARP_RATIO_MAX * (1 + 1e-12)
          ? 'SHELL_WARP_EXCEEDS_QUALIFIED_LIMIT' : null,
      ].filter(Boolean);
      const drillingQualified = drillingAlphaInRange && ratioLimitValid && drillingRatioQualified;
      const drillingBlocker = !drillingAlphaInRange
        ? 'SHELL_DRILLING_ALPHA_OUTSIDE_QUALIFIED_RANGE'
        : !ratioLimitValid
          ? 'SHELL_DRILLING_STIFFNESS_RATIO_LIMIT_INVALID'
          : !drillingRatioQualified
            ? 'SHELL_DRILLING_STIFFNESS_RATIO_EXCEEDED'
            : null;
      const qualificationBlockers = [...geometryBlockers, ...(drillingBlocker ? [drillingBlocker] : [])];
      const numericallyQualified = qualificationBlockers.length === 0;
      const matrix = matrixRows(out, base + matrixOffset, 24, 24);
      const cornerDeterminants = geometry.jacobianSamples.slice(1).map((sample) => sample.determinant);
      const symmetry = out[base + symmetryOffset];
      return {
        ok: true,
        version: WALL_MEMBRANE_QM6_VERSION,
        id: input.id || null,
        formulation: 'membrane',
        elementFormulation: QM6_FORMULATION.name,
        enhancedStrainMapping: QM6_FORMULATION.mapping,
        dofPerNode: 6,
        matrixSize: 24,
        matrix,
        get compatibleMatrix() { return reference().compatibleMatrix; },
        get drillingMatrix() { return reference().drillingMatrix; },
        get localMatrix() { return reference().localMatrix; },
        get uncondensedCompatibleLocalMatrix() { return reference().uncondensedCompatibleLocalMatrix; },
        get enhancedCorrectionLocalMatrix() { return reference().enhancedCorrectionLocalMatrix; },
        get internalStiffnessMatrix() { return reference().internalStiffnessMatrix; },
        transform: membraneTransform(frame),
        frame,
        area,
        thickness,
        material: { E, nu, density },
        internalModeCount: QM6_FORMULATION.enhancedModeCount,
        internalDisplacementOperator: matrixRows(out, base + SHELL_OUT.internalOperator, 4, 8),
        jacobianQuality: {
          minCornerDetJ: Math.min(...cornerDeterminants),
          maxCornerDetJ: Math.max(...cornerDeterminants),
          minMaxRatio: Math.min(...cornerDeterminants) / Math.max(...cornerDeterminants),
        },
        geometry,
        reference: QM6_FORMULATION.reference,
        drilling: {
          method: DRILLING_FORMULATION.method,
          alpha: drillingAlpha,
          requestedAlpha: requestedDrillingAlpha,
          qualifiedAlphaRange: DRILLING_ALPHA_QUALIFIED_RANGE,
          penaltyModulus: out[base + SHELL_OUT.drillingPenaltyModulus],
          maxMatrixEntry: out[base + SHELL_OUT.drillingMaxAbs],
          stiffnessRatio: drillingStiffnessRatio,
          stiffnessRatioMax: drillingStiffnessRatioMax,
          requestedStiffnessRatioMax: ratioLimitProvided ? requestedRatioMax : null,
          stiffnessRatioLimitValid: ratioLimitValid,
          dofScalingCharacteristicLength: frame.characteristicLength,
        },
        diagnostics: {
          symmetryError: symmetry,
          maxWarpRatio: frame.maxWarpRatio,
          drillingStiffnessRatio,
          minimumJacobianReciprocalCondition: geometry.minimumJacobianReciprocalCondition,
        },
        qualification: {
          status: numericallyQualified ? 'pass' : 'blocked',
          reason: qualificationBlockers[0] || null,
          membranePatchStatus: 'PASS',
          drillingStatus: drillingQualified ? 'PASS' : 'BLOCKED',
          allowedUse: numericallyQualified ? 'qualified-linear-elastic-membrane' : 'diagnostic-only',
          designTransferAllowed: false,
          modelMeshConvergenceRequired: true,
          elementAspectRatioMax: WALL_MEMBRANE_QUALIFIED_ELEMENT_ASPECT_RATIO_MAX,
          jacobianReciprocalConditionMin: WALL_MEMBRANE_QUALIFIED_JACOBIAN_RECIPROCAL_CONDITION_MIN,
          warpRatioMax: WALL_MEMBRANE_QUALIFIED_WARP_RATIO_MAX,
        },
        designEligibility: {
          allowed: false,
          reasonCodes: [...qualificationBlockers, 'SHELL_MODEL_MESH_CONVERGENCE_REQUIRED'],
        },
        limitations: [
          'M9a covers in-plane membrane response only.',
          'Element formulation qualification does not certify a user model mesh; design transfer requires model-level mesh-convergence provenance.',
          'Design transfer requires element edge-aspect ratio at most 4, Q4 Jacobian condition number at most 10, and node warp ratio at most 1%.',
          'Drilling rotation uses a Hughes-Brezzi curl-compatible penalty; sensitivity remains governed by drillingAlpha.',
        ],
      };
    },
  };
}

function preparePlate(input) {
  const nodes = input.nodes || [];
  const properties = resolveProperties(input, input.material || {}, 0.3);
  if (!properties.ok) return null;
  const { E, nu, thickness, density } = properties;
  const frame = buildShellLocalFrame(nodes);
  if (!frame.ok) return null;
  const shearFactor = input.shearFactor == null ? 5 / 6 : strictNumeric(input.shearFactor);
  if (!Number.isFinite(shearFactor) || shearFactor <= 0 || shearFactor > 1) return null;
  const area = quadAreaInPlane(frame.projected);
  if (!Number.isFinite(density * thickness * area)) return null;
  const reference = lazyReference(buildSlabPlateMitc4, snapshotInput(input));
  return {
    frame,
    E,
    nu,
    thickness,
    shearFactor,
    finish(out, base, matrixOffset, symmetryOffset) {
      const quality = q4GeometryQuality(frame.projected);
      const geometry = { ...quality, shortestEdgeThicknessRatio: quality.shortestEdge / thickness };
      const aspectQualified = geometry.aspectRatio
        <= MITC4_QUALIFIED_ELEMENT_ASPECT_RATIO_MAX * (1 + 1e-12);
      const jacobianQualified = geometry.minimumJacobianReciprocalCondition
        >= MITC4_QUALIFIED_JACOBIAN_RECIPROCAL_CONDITION_MIN * (1 - 1e-12);
      const warpQualified = frame.maxWarpRatio
        <= MITC4_QUALIFIED_WARP_RATIO_MAX * (1 + 1e-12);
      const geometryBlockers = [
        !aspectQualified ? 'SHELL_ELEMENT_ASPECT_RATIO_OUTSIDE_QUALIFIED_RANGE' : null,
        !jacobianQualified ? 'SHELL_ELEMENT_JACOBIAN_CONDITION_OUTSIDE_QUALIFIED_RANGE' : null,
        !warpQualified ? 'SHELL_WARP_EXCEEDS_QUALIFIED_LIMIT' : null,
      ].filter(Boolean);
      const geometryQualified = geometryBlockers.length === 0;
      const geometryBlocker = geometryBlockers[0] || null;
      const G = E / (2 * (1 + nu));
      return {
        ok: true,
        version: SLAB_PLATE_MITC4_VERSION,
        id: input.id || null,
        formulation: 'plate',
        elementFormulation: 'MITC4',
        theory: 'Reissner-Mindlin',
        dofPerNode: 6,
        matrixSize: 24,
        matrix: matrixRows(out, base + matrixOffset, 24, 24),
        get localMatrix() { return reference().localMatrix; },
        get localBendingStiffnessMatrix() { return reference().localBendingStiffnessMatrix; },
        get localShearStiffnessMatrix() { return reference().localShearStiffnessMatrix; },
        get bendingComponentMatrix() { return reference().bendingComponentMatrix; },
        get shearComponentMatrix() { return reference().shearComponentMatrix; },
        transform: plateTransform(frame),
        frame,
        area,
        thickness,
        material: { E, nu, density },
        geometry,
        bendingMatrix: plateBendingMatrix(E, nu, thickness),
        shearMatrix: [[shearFactor * G * thickness, 0], [0, shearFactor * G * thickness]],
        shearFactor,
        constitutiveProvenance: {
          theory: 'Reissner-Mindlin first-order shear-deformation theory',
          shearModulusEquation: 'G=E/(2*(1+nu))',
          transverseShearEquation: 'Ds=kappa*G*t*I2',
          shearCorrectionFactor: shearFactor,
        },
        integration: 'mitc4-mixed-covariant-shear-2x2',
        pressureLoadIntegration: 'q4-consistent-2x2',
        diagnostics: {
          symmetryError: out[base + symmetryOffset],
          maxWarpRatio: frame.maxWarpRatio,
          minimumJacobianReciprocalCondition: geometry.minimumJacobianReciprocalCondition,
        },
        qualification: {
          version: SLAB_PLATE_NUMERICAL_QUALIFICATION_VERSION,
          status: geometryQualified ? 'pass' : 'blocked',
          reason: geometryBlocker,
          allowedUse: geometryQualified ? 'qualified-static-linear-elastic-plate' : 'diagnostic-only',
          designTransferAllowed: false,
          modelMeshConvergenceRequired: true,
          elementAspectRatioMax: MITC4_QUALIFIED_ELEMENT_ASPECT_RATIO_MAX,
          jacobianReciprocalConditionMin: MITC4_QUALIFIED_JACOBIAN_RECIPROCAL_CONDITION_MIN,
          warpRatioMax: MITC4_QUALIFIED_WARP_RATIO_MAX,
          basis: [
            'rigid-body-invariants',
            'constant-curvature-patch',
            'rectangular-aspect-thickness-matrix',
            'q4-jacobian-condition-number',
            'mesh-convergence',
          ],
        },
        designEligibility: {
          allowed: false,
          reasonCodes: [...geometryBlockers, 'SHELL_MODEL_MESH_CONVERGENCE_REQUIRED'],
        },
        limitations: [
          'MITC4 element qualification requires edge-aspect ratio at most 4, Q4 Jacobian condition number at most 10, and node warp ratio at most 1%.',
          'The panel short-edge/thickness range exercised by the formulation benchmarks is evidence metadata, not an element-local acceptance limit.',
          'Element formulation qualification does not certify a user model mesh; design transfer requires model-level mesh-convergence provenance.',
          'Pressure is a linear initial-geometry dead load integrated consistently over the element reference plane.',
          'Thin-plate pressure response excludes punching shear and reinforcement design.',
        ],
      };
    },
  };
}

function prepareFlatShell(input, options) {
  if (options == null) return null;
  const membrane = prepareMembrane(input, {
    drillingAlpha: options.drillingAlpha ?? input.drillingAlpha ?? 1e-5,
    drillingStiffnessRatioMax: options.drillingStiffnessRatioMax ?? input.drillingStiffnessRatioMax,
  });
  if (!membrane) return null;
  const plate = preparePlate(input);
  if (!plate) return null;
  const suppliedWarpTol = options.warpTol ?? input.warpTol;
  const requestedWarpTol = suppliedWarpTol == null
    ? FLAT_SHELL_QUALIFIED_WARP_TOLERANCE_MAX
    : strictNumeric(suppliedWarpTol);
  const warpToleranceValid = Number.isFinite(requestedWarpTol) && requestedWarpTol > 0;
  const warpTol = Math.min(
    warpToleranceValid ? requestedWarpTol : FLAT_SHELL_QUALIFIED_WARP_TOLERANCE_MAX,
    FLAT_SHELL_QUALIFIED_WARP_TOLERANCE_MAX,
  );
  const warpRatio = membrane.frame.maxWarpRatio;
  const warpStatus = warpRatio > 3 * warpTol ? 'split-required' : warpRatio > warpTol ? 'warning' : 'planar';
  // Split-required elements are reported as failed records with full payloads; keep them on the
  // JS builder.
  if (warpStatus === 'split-required') return null;
  return {
    record: stiffnessRecord(SHELL_MODE.shell, membrane, plate),
    finish(out, base) {
      const membraneBuilt = membrane.finish(out, base, SHELL_OUT.membraneMatrix, SHELL_OUT.membraneSymmetryError);
      const plateBuilt = plate.finish(out, base, SHELL_OUT.plateMatrix, SHELL_OUT.plateSymmetryError);
      const matrix = matrixRows(out, base + SHELL_OUT.matrix, 24, 24);
      const drillingStiffnessRatio = membraneBuilt.drilling.stiffnessRatio;
      const membraneQualified = membraneBuilt.qualification?.status === 'pass';
      const plateQualified = plateBuilt.qualification?.status === 'pass';
      const elementNumericallyQualified = warpToleranceValid
        && warpStatus === 'planar'
        && membraneQualified
        && plateQualified;
      const qualificationReason = !warpToleranceValid
        ? 'SHELL_WARP_TOLERANCE_INVALID'
        : !membraneQualified
          ? membraneBuilt.qualification?.reason || 'SHELL_MEMBRANE_NUMERICAL_QUALIFICATION_REQUIRED'
          : !plateQualified
            ? plateBuilt.qualification?.reason || 'SHELL_PLATE_NUMERICAL_QUALIFICATION_REQUIRED'
            : warpStatus === 'warning'
              ? 'SHELL_WARP_REQUIRES_ENGINEERING_REVIEW'
              : null;
      return {
        ok: true,
        reason: null,
        version: FLAT_SHELL_QM6_MITC4_VERSION,
        id: input.id || null,
        formulation: 'shell',
        elementFormulation: 'QM6-EAS+MITC4',
        dofPerNode: 6,
        matrixSize: 24,
        matrix,
        membrane: membraneBuilt,
        plate: plateBuilt,
        frame: membraneBuilt.frame,
        area: membraneBuilt.area,
        thickness: membraneBuilt.thickness,
        material: membraneBuilt.material,
        warp: {
          ratio: warpRatio,
          tolerance: warpTol,
          requestedTolerance: requestedWarpTol,
          qualifiedToleranceMax: FLAT_SHELL_QUALIFIED_WARP_TOLERANCE_MAX,
          status: warpStatus,
          correction: 'reference-plane-projection-with-rigid-arm',
        },
        drilling: { ...membraneBuilt.drilling },
        diagnostics: { symmetryError: out[base + SHELL_OUT.symmetryError], drillingStiffnessRatio },
        qualification: {
          status: elementNumericallyQualified ? 'pass' : 'blocked',
          reason: qualificationReason,
          allowedUse: elementNumericallyQualified ? 'qualified-analysis-mesh-review-required' : 'diagnostic-only',
          designTransferAllowed: false,
          modelMeshConvergenceRequired: true,
          membraneStatus: membraneBuilt.qualification?.status || 'unknown',
          plateStatus: plateBuilt.qualification?.status || 'unknown',
        },
        designEligibility: {
          allowed: false,
          reasonCodes: [...(qualificationReason ? [qualificationReason] : []), 'SHELL_MODEL_MESH_CONVERGENCE_REQUIRED'],
        },
        limitations: [
          ...(plateBuilt.limitations || []),
          'Warning-level warped elements remain analysis-only until an engineering review accepts the reference-plane approximation.',
          'Element formulation qualification does not certify a user model mesh; design transfer requires model-level mesh-convergence provenance.',
          'Shell initial-stress geometric stiffness is not included in M9c; frame Kg remains the P-Delta basis.',
        ],
      };
    },
  };
}

function membraneTransform(frame) {
  const T = zeros(8, 24);
  for (let node = 0; node < 4; node += 1) {
    const offset = Number(frame.projected?.[node]?.d || 0);
    for (let axis = 0; axis < 3; axis += 1) {
      T[node * 2][node * 6 + axis] = frame.e1[axis];
      T[node * 2 + 1][node * 6 + axis] = frame.e2[axis];
      T[node * 2][node * 6 + 3 + axis] = -offset * frame.e2[axis];
      T[node * 2 + 1][node * 6 + 3 + axis] = offset * frame.e1[axis];
    }
  }
  return T;
}

function plateTransform(frame) {
  const T = zeros(12, 24);
  for (let node = 0; node < 4; node += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      T[node * 3][node * 6 + axis] = frame.normal[axis];
      T[node * 3 + 1][node * 6 + 3 + axis] = frame.e1[axis];
      T[node * 3 + 2][node * 6 + 3 + axis] = frame.e2[axis];
    }
  }
  return T;
}

// Indexed copies; Array.from(typedArray) is an order of magnitude slower for 24-entry rows.
function matrixRows(view, offset, rows, columns) {
  const out = new Array(rows);
  for (let row = 0; row < rows; row += 1) {
    const start = offset + row * columns;
    const values = new Array(columns);
    for (let column = 0; column < columns; column += 1) values[column] = view[start + column];
    out[row] = values;
  }
  return out;
}

function lazyReference(build, ...args) {
  let value = null;
  return () => (value ??= build(...args));
}

// Lazy reference builds must see the geometry and properties of the original call even if the
// caller mutates its model afterwards.
function snapshotInput(input) {
  return {
    ...input,
    nodes: (input.nodes || []).map((node) => (Array.isArray(node) ? [...node] : node && typeof node === 'object' ? { ...node } : node)),
    material: input.material && typeof input.material === 'object' ? { ...input.material } : input.material,
  };
}

function resolveProperties(input, material, defaultNu) {
  const E = strictNumeric(input.E ?? material.E);
  if (!Number.isFinite(E) || E <= 0) return { ok: false, reason: 'SHELL_MATERIAL_E_INVALID' };
  const suppliedNu = input.nu ?? material.nu;
  const nu = suppliedNu == null ? defaultNu : strictNumeric(suppliedNu);
  if (!Number.isFinite(nu) || nu < 0 || nu >= 0.5) return { ok: false, reason: 'SHELL_MATERIAL_NU_INVALID' };
  const suppliedThickness = input.t ?? input.thickness;
  const thickness = strictNumeric(suppliedThickness);
  if (!Number.isFinite(thickness) || thickness <= 0) return { ok: false, reason: 'SHELL_THICKNESS_INVALID' };
  const suppliedDensity = input.density ?? material.density ?? material.rho;
  const density = suppliedDensity == null ? 0 : strictNumeric(suppliedDensity);
  if (!Number.isFinite(density) || density < 0) return { ok: false, reason: 'SHELL_DENSITY_INVALID' };
  return { ok: true, E, nu, thickness, density };
}

function strictNumeric(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

function buildByFormulation(input, formulation, options) {
  if (formulation === 'membrane') return buildWallMembraneQm6(input, options);
  if (formulation === 'plate') return buildSlabPlateMitc4(input);
  return buildFlatShellQm6Mitc4(input, options);
}
function normalizeFormulation(value) {
  if (value === 'membrane' || value === 'plate') return value;
  if (value == null || value === 'shell' || value === 'fem') return 'shell';
  return null;
}
function elementQualificationBlockers(element = {}) {
  const explicit = element.designEligibility?.reasonCodes || [];
  const status = String(element.qualification?.status || '').toLowerCase();
  if (status === 'pass' && element.designEligibility?.allowed === true && explicit.length === 0) return [];
  if (explicit.length) return explicit;
  return [element.qualification?.reason || 'SHELL_NUMERICAL_QUALIFICATION_REQUIRED'];
}
function lookupNode(map, id) {
  if (map instanceof Map) return Number(map.get(id));
  if (typeof map === 'object' && map != null) return Number(map[id]);
  return Number(id);
}
function shellError(code, message) { return Object.assign(new Error(message), { code }); }
