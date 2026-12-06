import { COROTATIONAL_FRAME_3D_STATE_VERSION, COROTATIONAL_FRAME_3D_VERSION, HINGED_COROTATIONAL_FRAME_3D_STATE_VERSION, HINGED_COROTATIONAL_FRAME_3D_VERSION } from '../../metadata/numericVersions.js';
export { COROTATIONAL_FRAME_3D_STATE_VERSION, COROTATIONAL_FRAME_3D_VERSION, HINGED_COROTATIONAL_FRAME_3D_STATE_VERSION, HINGED_COROTATIONAL_FRAME_3D_VERSION };
import {
  localK12,
  localTrussK12,
  solveLinear,
} from '../../solver/linear3dElement.js';
import { collectMemberSpanLoads, recoverMemberStations } from '../../solver/linear3dRecovery.js';
import { CANONICAL_ELEMENT_DESCRIPTOR_VERSION } from '../../solver/domain/elementDescriptor.js';
import { createNonlinearElementContract } from '../core/elementContract.js';
import {
  SECOND_ORDER_JET_VERSION,
  jetAdd,
  jetAddProduct,
  jetAddScaled,
  jetAtan2,
  jetConstant,
  jetCos,
  jetDiv,
  jetMul,
  jetScale,
  jetSin,
  jetSqrt,
  jetSub,
  jetVariable,
} from '../math/secondOrderJet.js';
import {
  ROTATION_VECTOR_LIMIT,
  pushForwardGeneralizedMoment,
  requirePrincipalRotationVector,
  rotationCoordinateIncrementToSpatial,
  spatialRotationIncrementToCoordinates,
} from '../math/rotationCoordinates.js';
import { evaluateFiberCoupledHingeTrial } from '../fiber/hingeInteraction.js';






const DOF_COUNT = 12;
const ROTATION_LOG_LIMIT = ROTATION_VECTOR_LIMIT;

// Resident WASM kernel (native/phase8-solver/src/corotational.rs, p11_* ABI). Core records
// (no internal rotations) return the exact second-order energy gradient/Hessian; condensed records
// (releases, series hinges) return the first-order member forces the internal Newton loop and
// condensation consume. The JS jet path stays the reference and the fallback for every non-OK
// status, so error codes and messages are unchanged.
const RESIDENT_ABI_VERSION = 1;
const RESIDENT_MAX_INTERNAL = 6;
const RESIDENT_DUAL_RECORD = 1 + DOF_COUNT + RESIDENT_MAX_INTERNAL;
const RESIDENT_IN = Object.freeze({
  behavior: 0,
  referenceLength: 1,
  minimumLength: 2,
  referenceMatrix: 3,
  referenceAxes: 12,
  referenceJointJ: 21,
  offsetI: 24,
  offsetJ: 27,
  u: 30,
  initialStrainForce: 42,
  mechanicalJointForce: 54,
  localStiffness: 66,
  internalCount: 210,
  internalValues: 211,
  internalEnd: 217,
  internalAxis: 223,
  stride: 232,
});
const RESIDENT_OUT = Object.freeze({
  status: 0,
  symmetryError: 1,
  energy: 2,
  elasticEnergy: 3,
  initialStrainPotential: 4,
  currentLength: 5,
  resistingForce: 6,
  tangent: 18,
  deformation: 162,
  physicalElastic: 174,
  physicalInternal: 186,
  physicalMechanical: 198,
  physicalTotal: 210,
  axes: 222,
  totalDuals: 232,
  forceDuals: 232 + DOF_COUNT * RESIDENT_DUAL_RECORD,
  stride: 232 + 2 * DOF_COUNT * RESIDENT_DUAL_RECORD,
});
const RESIDENT_WASM_URL = new URL('../equilibrium/backends/phase8_solver.wasm', import.meta.url);
let residentKernel = null;
let residentEnabled = true;
let residentLoadError = null;

function installResidentKernel(module) {
  if (WebAssembly.Module.imports(module).length !== 0) {
    throw elementError('COROTATIONAL_WASM_IMPORTS', 'Resident corotational WASM must be self-contained.');
  }
  const exports = new WebAssembly.Instance(module, {}).exports;
  if (
    typeof exports.p11_element_abi_version !== 'function'
    || typeof exports.p11_corotational_eval_batch !== 'function'
    || typeof exports.p11_corotational_scratch !== 'function'
    || !(exports.memory instanceof WebAssembly.Memory)
    || exports.p11_element_abi_version() >>> 0 !== RESIDENT_ABI_VERSION
    || exports.p11_corotational_input_stride() >>> 0 !== RESIDENT_IN.stride
    || exports.p11_corotational_output_stride() >>> 0 !== RESIDENT_OUT.stride
  ) {
    throw elementError('COROTATIONAL_WASM_ABI', 'Resident corotational WASM ABI mismatch.');
  }
  const capacity = 1;
  const inputPointer = exports.p11_corotational_scratch(capacity) >>> 0;
  residentKernel = {
    exports,
    inputPointer,
    outputPointer: inputPointer + capacity * RESIDENT_IN.stride * Float64Array.BYTES_PER_ELEMENT,
    input: null,
    output: null,
    evaluations: 0,
    fallbacks: 0,
  };
  refreshResidentViews(residentKernel);
  residentLoadError = null;
}

function refreshResidentViews(kernel) {
  const buffer = kernel.exports.memory.buffer;
  kernel.input = new Float64Array(buffer, kernel.inputPointer, RESIDENT_IN.stride);
  kernel.output = new Float64Array(buffer, kernel.outputPointer, RESIDENT_OUT.stride);
}

function loadResidentKernelSync() {
  const runtime = globalThis.process;
  if (
    typeof WebAssembly !== 'object'
    || !runtime?.versions?.node
    || typeof runtime.getBuiltinModule !== 'function'
    || RESIDENT_WASM_URL.protocol !== 'file:'
  ) return;
  if (/^(0|false|off)$/i.test(String(runtime.env?.S_STRUCTURES_COROTATIONAL_WASM ?? ''))) {
    residentEnabled = false;
    return;
  }
  try {
    const { readFileSync } = runtime.getBuiltinModule('node:fs');
    installResidentKernel(new WebAssembly.Module(readFileSync(RESIDENT_WASM_URL)));
  } catch (error) {
    residentKernel = null;
    residentLoadError = error;
  }
}

loadResidentKernelSync();

/**
 * Pre-warms the resident WASM corotational kernel where synchronous loading is unavailable
 * (browsers). Until it resolves, element evaluation uses the JS jet path.
 */
export async function initCorotationalWasm({ wasmBytes, wasmUrl } = {}) {
  if (residentKernel) return true;
  try {
    let module;
    if (wasmBytes instanceof WebAssembly.Module) {
      module = wasmBytes;
    } else if (wasmBytes != null) {
      module = await WebAssembly.compile(wasmBytes);
    } else {
      const response = await fetch(wasmUrl ?? RESIDENT_WASM_URL);
      if (!response.ok) throw new Error(`Failed to fetch corotational WASM (${response.status}).`);
      module = await WebAssembly.compile(await response.arrayBuffer());
    }
    installResidentKernel(module);
    return true;
  } catch (error) {
    residentKernel = null;
    residentLoadError = error;
    return false;
  }
}

/** Enables or disables the resident WASM kernel (the JS jet path is always available). */
export function setCorotationalWasmEnabled(enabled) {
  residentEnabled = Boolean(enabled);
}

export function getCorotationalWasmStatus() {
  return {
    loaded: residentKernel != null,
    enabled: residentEnabled,
    active: residentKernel != null && residentEnabled,
    abiVersion: residentKernel ? residentKernel.exports.p11_element_abi_version() >>> 0 : null,
    evaluations: residentKernel ? residentKernel.evaluations : 0,
    fallbacks: residentKernel ? residentKernel.fallbacks : 0,
    error: residentLoadError ? String(residentLoadError.message || residentLoadError) : null,
  };
}

export function createCorotationalFrame3dKernel(descriptor, options = {}) {
  const prepared = prepareDescriptor(descriptor, options);
  return createNonlinearElementContract({
    type: prepared.hingeVariables.length
      ? 'hinged-corotational-frame-3d'
      : prepared.behavior === 'truss' ? 'corotational-truss-3d' : 'corotational-frame-3d',
    stateVersion: prepared.hingeVariables.length
      ? HINGED_COROTATIONAL_FRAME_3D_STATE_VERSION
      : COROTATIONAL_FRAME_3D_STATE_VERSION,
    dofCount: DOF_COUNT,
    evaluate(input = {}) {
      const mode = input.mode || 'static';
      if (prepared.releases.length > 0 && mode !== 'static') {
        throw elementError(
          'COROTATIONAL_RELEASE_ENERGY_MODE_UNSUPPORTED',
          `Element ${descriptor.id} finite release is static-only and cannot run in ${mode} mode.`,
        );
      }
      if (input.elementLoads?.trace?.some((row) => row?.source?.follower === true)) {
        throw elementError('FOLLOWER_LOAD_UNSUPPORTED', `Element ${descriptor.id} contains a follower load.`);
      }
      if (prepared.behavior === 'truss') validateTrussMemberLoads(input.elementLoads?.trace, descriptor.id);
      const u = finiteVector(input?.trialKinematics?.uGlobal, DOF_COUNT, 'trialKinematics.uGlobal');
      if (prepared.behavior === 'frame' || prepared.offsets.i !== 0) {
        requirePrincipalRotationVector(u.slice(3, 6), `${descriptor.id}.rotationI`);
      }
      if (prepared.behavior === 'frame' || prepared.offsets.j !== 0) {
        requirePrincipalRotationVector(u.slice(9, 12), `${descriptor.id}.rotationJ`);
      }
      const loadFactor = input?.trialKinematics?.lambda ?? 0;
      const originalFixedEndForce = originalFixedEndFromTrace(
        input.elementLoads?.trace,
        loadFactor,
        DOF_COUNT,
      );
      const initialStrainForce = initialStrainFixedEndFromTrace(
        input.elementLoads?.trace,
        loadFactor,
        DOF_COUNT,
      );
      const mechanicalFixedEndForce = mechanicalOriginalFixedEndFromTrace(
        input.elementLoads?.trace,
        loadFactor,
        DOF_COUNT,
      );
      const condensedMechanicalFixedEndForce = mechanicalRecoveryFixedEndFromTrace(
        input.elementLoads?.trace,
        loadFactor,
        DOF_COUNT,
      );
      const mechanicalReferenceJointForce = numericTransposeMatrixVector(
        prepared.referenceTransform,
        mechanicalFixedEndForce,
      );
      const condensed = evaluateCondensedElement(
        prepared,
        u,
        initialStrainForce,
        mechanicalReferenceJointForce,
        input.committedState,
      );
      const response = numericCoreResponse(condensed.response);
      const tangentGlobal = condensed.tangentGlobal;
      const resistingForceGlobal = condensed.resistingForceGlobal;
      const rawTangentSymmetryError = condensed.rawTangentSymmetryError;
      if (
        prepared.internalRotationVariables.length === 0
        && mechanicalFixedEndForce.every((value) => value === 0)
        && rawTangentSymmetryError > prepared.tangentSymmetryTolerance
      ) {
        throw elementError(
          'COROTATIONAL_TANGENT_NOT_SYMMETRIC',
          `Element ${descriptor.id} raw energy Hessian symmetry error is ${rawTangentSymmetryError}.`,
        );
      }
      const spatialResistingForceGlobal = resistingForceGlobal.slice();
      if (prepared.behavior === 'frame' || prepared.offsets.i !== 0) {
        spatialResistingForceGlobal.splice(3, 3, ...pushForwardGeneralizedMoment(u.slice(3, 6), resistingForceGlobal.slice(3, 6)));
      }
      if (prepared.behavior === 'frame' || prepared.offsets.j !== 0) {
        spatialResistingForceGlobal.splice(9, 3, ...pushForwardGeneralizedMoment(u.slice(9, 12), resistingForceGlobal.slice(9, 12)));
      }
      requireFiniteVector(resistingForceGlobal, 'resistingForceGlobal');
      requireFiniteMatrix(tangentGlobal, 'tangentGlobal');

      const deformation = response.deformation;
      const generalizedElasticEndForce = numericMatrixVector(prepared.localStiffness, deformation);
      const elasticEndForce = response.physicalElasticEndForce;
      const internalEndForce = response.physicalInternalEndForce;
      const fixedEndForce = originalFixedEndForce;
      const currentAxes = response.currentAxes;
      const currentInternalEndForce = internalEndForce;
      const recoveredEndForce = response.physicalTotalEndForce;
      const referenceInternalEndForce = transformLocalEndForce(
        currentInternalEndForce,
        currentAxes,
        prepared.referenceAxes,
      );
      const referenceRecoveredEndForce = transformLocalEndForce(
        recoveredEndForce,
        currentAxes,
        prepared.referenceAxes,
      );
      const effectiveDeformation = deformation;
      const inactiveModesGlobal = buildReleaseNullModes(prepared, u, condensed.releaseRotations);
      const basicRotationI = response.rotationI;
      const basicRotationJ = response.rotationJ;
      const currentLength = response.currentLength;
      const memberStrainEnergy = response.elasticEnergy;
      const hingeRecoverableEnergy = condensed.hingeResponses.reduce(
        (sum, item) => sum + Number(item.response.energies.recoverable || 0),
        0,
      );
      const hingeDissipatedEnergy = condensed.hingeResponses.reduce(
        (sum, item) => sum + Number(item.response.energies.dissipated || 0),
        0,
      );
      const hingeWork = condensed.hingeResponses.reduce(
        (sum, item) => sum + Number(item.response.energies.work || 0),
        0,
      );
      const strainEnergy = memberStrainEnergy + hingeRecoverableEnergy;
      const initialStrainPotential = response.initialStrainPotential;
      const elementPotential = response.energy;
      if (strainEnergy < -1e-8 * Math.max(1, Math.abs(strainEnergy))) {
        throw elementError('COROTATIONAL_ENERGY_NEGATIVE', `Element ${descriptor.id} produced negative strain energy.`);
      }

      const trialState = {
        version: prepared.hingeVariables.length
          ? HINGED_COROTATIONAL_FRAME_3D_STATE_VERSION
          : COROTATIONAL_FRAME_3D_STATE_VERSION,
        elementId: descriptor.id,
        descriptorHash: descriptor.descriptorHash || null,
        currentLength,
        lengthRatio: currentLength / prepared.referenceLength,
        currentAxes,
        basicDeformation: effectiveDeformation,
        localEndForce: recoveredEndForce,
        axialForce: 0.5 * (recoveredEndForce[6] - recoveredEndForce[0]),
        strainEnergy,
        initialStrainPotential,
        memberStrainEnergy,
        hingeRecoverableEnergy,
        hingeDissipatedEnergy,
        hingeWork,
        elementPotential: prepared.internalRotationVariables.length ? null : elementPotential,
        energyConservative: prepared.internalRotationVariables.length === 0,
        energyDissipative: prepared.hingeVariables.length > 0,
        releaseRotations: condensed.releaseRotations,
        releaseResidual: condensed.releaseResidual,
        internalRotations: condensed.internalRotations,
        internalResidual: condensed.internalResidual,
        hinges: Object.fromEntries(condensed.hingeResponses.map((item) => [item.assignment.id, item.response.trialState])),
        hingeInteractions: Object.fromEntries(condensed.hingeResponses
          .filter((item) => item.interaction)
          .map((item) => [item.assignment.id, item.interaction])),
      };
      const scaledLoads = scaleMemberLoads(input.elementLoads?.trace, response.lambda ?? input?.trialKinematics?.lambda ?? 0);
      const stationLoads = collectMemberSpanLoads(descriptor.id, scaledLoads, {
        L: prepared.referenceLength,
        x: prepared.referenceAxes[0],
        y: prepared.referenceAxes[1],
        z: prepared.referenceAxes[2],
      });
      const stations = recoverMemberStations(
        referenceRecoveredEndForce,
        stationLoads,
        prepared.referenceLength,
        prepared.stationCount,
      );
      return {
        version: prepared.hingeVariables.length
          ? HINGED_COROTATIONAL_FRAME_3D_VERSION
          : COROTATIONAL_FRAME_3D_VERSION,
        resistingForceGlobal,
        tangentGlobal,
        Pint: resistingForceGlobal.slice(),
        Kt: tangentGlobal.map((row) => row.slice()),
        inactiveModesGlobal,
        trialState,
        energies: {
          strain: strainEnergy,
          memberStrain: memberStrainEnergy,
          hingeRecoverable: hingeRecoverableEnergy,
          hingeDissipated: hingeDissipatedEnergy,
          hingeWork,
          initialStrainPotential,
          ...(prepared.internalRotationVariables.length ? {} : { elementPotential }),
        },
        globalResponse: {
          generalizedResistingForce: resistingForceGlobal.slice(),
          resistingForce: spatialResistingForceGlobal,
        },
        localResponse: {
          deformation: effectiveDeformation,
          nodalBasicDeformation: condensed.nodalDeformation,
          basicRotationI,
          basicRotationJ,
          generalizedElasticResistingForce: generalizedElasticEndForce,
          elasticResistingForce: elasticEndForce,
          internalResistingForce: internalEndForce,
          fixedEndForce,
          condensedMechanicalFixedEndForce,
          resistingForce: recoveredEndForce,
          currentInternalResistingForce: currentInternalEndForce,
          referenceInternalResistingForce: referenceInternalEndForce,
          referenceResistingForce: referenceRecoveredEndForce,
          recoveryCoordinate: 'reference',
          currentLength,
          referenceLength: prepared.referenceLength,
          currentAxes,
          referenceAxes: prepared.referenceAxes.map((axis) => axis.slice()),
          releases: prepared.releases.slice(),
          hinges: condensed.hingeResponses.map((item) => ({
            id: item.assignment.id,
            propertyId: item.assignment.propertyId,
            end: item.assignment.end,
            axis: item.assignment.axis,
            localDof: item.assignment.localDof,
            rotation: item.response.rotation,
            moment: item.response.moment,
            tangent: item.response.tangent,
            constitutiveTangent: item.response.constitutiveTangent,
            state: item.response.state,
            point: item.response.point,
            branch: item.response.branch,
            events: item.response.events,
            energies: item.response.energies,
            diagnostics: item.response.diagnostics,
            source: item.assignment.source,
            qualification: item.interactionProperty?.qualification || item.assignment.property.qualification,
            axialRatioTrace: item.interaction
              ? { ...item.assignment.axialRatioTrace, iterationCoupled: true, interaction: item.interaction }
              : item.assignment.axialRatioTrace,
            pmmInteraction: item.interaction,
          })),
          stations,
          stationLoadIssues: stationLoads.issues || [],
        },
        diagnostics: {
          version: prepared.hingeVariables.length
            ? HINGED_COROTATIONAL_FRAME_3D_VERSION
            : COROTATIONAL_FRAME_3D_VERSION,
          formulation: prepared.hingeVariables.length
            ? 'objective-corotational-3d-series-concentrated-plasticity'
            : 'objective-energy-corotational-3d',
          tangent: prepared.hingeVariables.length
            ? 'exact-member-ad-plus-consistent-hinge-condensation'
            : 'exact-second-order-automatic-differentiation',
          rawTangentSymmetryError,
          jetVersion: SECOND_ORDER_JET_VERSION,
          behavior: prepared.behavior,
          finiteRotationCoordinates: 'total-global-rotation-vector-principal-branch',
          rotationLogLimit: ROTATION_LOG_LIMIT,
          followerLoads: 'unsupported-fail-closed',
          rigidOffsets: prepared.offsets.i !== 0 || prepared.offsets.j !== 0,
          released: prepared.releases.length > 0,
          releaseIterations: condensed.releaseIterations,
          releaseResidual: condensed.releaseResidual,
          hinged: prepared.hingeVariables.length > 0,
          hingeCount: prepared.hingeVariables.length,
          hingeIterations: condensed.internalIterations,
          hingeResidual: condensed.hingeResidual,
          hingeRequiredMatrixClass: prepared.requiredMatrixClass,
          fiberPmmCoupledHingeCount: condensed.hingeResponses.filter((item) => item.interaction).length,
          energyConservative: prepared.internalRotationVariables.length === 0,
          energyDissipative: prepared.hingeVariables.length > 0,
          releaseFormulation: prepared.releases.length
            ? 'physical-current-axis-zero-moment-internal-newton'
            : null,
        },
      };
    },
  });
}

export function buildCorotationalFrame3dEntries(domain, options = {}) {
  if (!domain?.ok || !Array.isArray(domain.elements)) {
    throw elementError('COROTATIONAL_DOMAIN_INVALID', 'A valid canonical analysis domain is required.');
  }
  return domain.elements.map((descriptor) => Object.freeze({
    id: descriptor.id,
    dofs: Int32Array.from(descriptor.fullDofs),
    descriptor,
    handlesMemberPrestress: true,
    handlesMechanicalMemberLoads: true,
    usesFiniteRotationCoordinates: true,
    kernel: createCorotationalFrame3dKernel(descriptor, options),
  }));
}

function evaluateEnergy(
  prepared,
  q,
  initialStrainForce = new Array(DOF_COUNT).fill(0),
  mechanicalReferenceJointForce = new Array(DOF_COUNT).fill(0),
  committedState = {},
) {
  const n = q[0].size;
  const zero = () => jetConstant(0, n);
  const one = () => jetConstant(1, n);
  const rotationI = rotationMatrix(q.slice(3, 6));
  const rotationJ = rotationMatrix(q.slice(9, 12));
  const baseOrientationI = matrixMultiplyConstantRight(rotationI, prepared.referenceMatrix);
  const baseOrientationJ = matrixMultiplyConstantRight(rotationJ, prepared.referenceMatrix);
  const hingeRotationI = [zero(), zero(), zero()];
  const hingeRotationJ = [zero(), zero(), zero()];
  for (const internal of prepared.internalRotationVariables) {
    const value = q[internal.variableIndex] || zero();
    (internal.end === 'i' ? hingeRotationI : hingeRotationJ)[internal.axisIndex] = value;
  }
  const orientationI = matrixMultiply(baseOrientationI, rotationMatrix(hingeRotationI));
  const orientationJ = matrixMultiply(baseOrientationJ, rotationMatrix(hingeRotationJ));

  const endpointI = vectorAdd(
    [q[0], q[1], q[2]],
    matrixVector(rotationI, prepared.offsetVectorI.map((value) => jetConstant(value, n))),
  );
  const referenceJointJ = prepared.referenceJointJ.map((value) => jetConstant(value, n));
  const endpointJ = vectorAdd(
    vectorAdd(referenceJointJ, [q[6], q[7], q[8]]),
    matrixVector(rotationJ, prepared.offsetVectorJ.map((value) => jetConstant(value, n))),
  );
  const chord = vectorSub(endpointJ, endpointI);
  const currentLength = vectorNorm(chord);
  if (!(currentLength.value > prepared.minimumLength)) {
    throw elementError('COROTATIONAL_LENGTH_COLLAPSE', `Element ${prepared.id} current length is below the admissible limit.`);
  }
  const e1 = vectorScale(chord, jetDiv(one(), currentLength));
  let e2;
  let e3;
  let localRotationI;
  let localRotationJ;
  if (prepared.behavior === 'truss') {
    const referenceY = prepared.referenceAxes[1].map((value) => jetConstant(value, n));
    const projectedY = vectorSub(referenceY, vectorScale(e1, vectorDot(e1, referenceY)));
    if (vectorNormValue(projectedY) > 1e-8) {
      e2 = vectorNormalize(projectedY);
      e3 = vectorNormalize(vectorCross(e1, e2));
      e2 = vectorNormalize(vectorCross(e3, e1));
    } else {
      const referenceZ = prepared.referenceAxes[2].map((value) => jetConstant(value, n));
      const projectedZ = vectorSub(referenceZ, vectorScale(e1, vectorDot(e1, referenceZ)));
      if (!(vectorNormValue(projectedZ) > 1e-8)) {
        throw elementError('COROTATIONAL_TRIAD_DEGENERATE', `Element ${prepared.id} cannot form a current local triad.`);
      }
      e3 = vectorNormalize(projectedZ);
      e2 = vectorNormalize(vectorCross(e3, e1));
      e3 = vectorNormalize(vectorCross(e1, e2));
    }
    localRotationI = [zero(), zero(), zero()];
    localRotationJ = [zero(), zero(), zero()];
  } else {
    const averageY = vectorAdd(matrixColumn(orientationI, 1), matrixColumn(orientationJ, 1));
    const projectedY = vectorSub(averageY, vectorScale(e1, vectorDot(e1, averageY)));
    if (vectorNormValue(projectedY) > 1e-8) {
      e2 = vectorNormalize(projectedY);
      e3 = vectorNormalize(vectorCross(e1, e2));
      e2 = vectorNormalize(vectorCross(e3, e1));
    } else {
      const averageZ = vectorAdd(matrixColumn(orientationI, 2), matrixColumn(orientationJ, 2));
      const projectedZ = vectorSub(averageZ, vectorScale(e1, vectorDot(e1, averageZ)));
      if (!(vectorNormValue(projectedZ) > 1e-8)) {
        throw elementError('COROTATIONAL_TRIAD_DEGENERATE', `Element ${prepared.id} cannot form a current local triad.`);
      }
      e3 = vectorNormalize(projectedZ);
      e2 = vectorNormalize(vectorCross(e3, e1));
      e3 = vectorNormalize(vectorCross(e1, e2));
    }
    const currentMatrix = matrixFromColumns(e1, e2, e3);
    const relativeI = matrixMultiply(matrixTranspose(currentMatrix), orientationI);
    const relativeJ = matrixMultiply(matrixTranspose(currentMatrix), orientationJ);
    localRotationI = rotationLog(relativeI);
    localRotationJ = rotationLog(relativeJ);
  }
  const currentMatrix = matrixFromColumns(e1, e2, e3);
  const extension = jetSub(currentLength, jetConstant(prepared.referenceLength, n));
  const deformation = [
    zero(), zero(), zero(),
    ...localRotationI,
    extension, zero(), zero(),
    ...localRotationJ,
  ];
  const localForce = constantMatrixVector(prepared.localStiffness, deformation);
  const generalizedInternalForce = localForce.map((value, index) => jetAdd(
    value,
    jetConstant(Number(initialStrainForce[index] || 0), n),
  ));
  const physicalElasticEndForce = physicalLocalEndForceJets(localForce, localRotationI, localRotationJ);
  const physicalInternalEndForce = physicalLocalEndForceJets(generalizedInternalForce, localRotationI, localRotationJ);
  if (prepared.internalRotationVariables.length) {
    // Condensed ends are recovered in the current chord frame. Reference-length
    // shears from localK12 violate moment equilibrium after axial shortening.
    // Keep the constitutive end moments and differentiate current-length shear
    // recovery through the same jets used by the condensed tangent.
    for (const force of [physicalElasticEndForce, physicalInternalEndForce]) {
      force[1] = jetDiv(jetAdd(force[5], force[11]), currentLength);
      force[7] = jetScale(force[1], -1);
      force[2] = jetScale(jetDiv(jetAdd(force[4], force[10]), currentLength), -1);
      force[8] = jetScale(force[2], -1);
    }
  }
  const physicalMechanicalEndForce = mechanicalJointToCurrentFaceJets(
    prepared,
    q,
    [e1, e2, e3],
    mechanicalReferenceJointForce,
  );
  const physicalTotalEndForce = physicalInternalEndForce.map((value, index) => (
    jetAdd(value, physicalMechanicalEndForce[index])
  ));
  let elasticEnergy = zero();
  let initialStrainPotential = zero();
  for (let index = 0; index < DOF_COUNT; index += 1) {
    elasticEnergy = jetAddScaled(elasticEnergy, jetMul(deformation[index], localForce[index]), 0.5);
    initialStrainPotential = jetAddScaled(
      initialStrainPotential,
      deformation[index],
      Number(initialStrainForce[index] || 0),
    );
  }
  const energy = jetAdd(elasticEnergy, initialStrainPotential);
  const hingeResponses = prepared.hingeVariables.map((hinge) => {
    const forceState = hingeSectionForceJets(hinge.assignment, physicalTotalEndForce);
    const coupled = evaluateFiberCoupledHingeTrial(
      -(q[hinge.variableIndex] || zero()).value,
      hinge.assignment,
      committedState?.hinges?.[hinge.assignment.id],
      Object.fromEntries(Object.entries(forceState).map(([key, value]) => [key, value.value])),
      {
        elementId: prepared.id,
        assignmentId: hinge.assignment.id,
        end: hinge.assignment.end,
        axis: hinge.assignment.axis,
      },
    );
    return {
      assignment: hinge.assignment,
      response: coupled.response,
      interaction: coupled.interaction,
      interactionProperty: coupled.property,
      sensitivities: coupled.sensitivities,
      forceState,
    };
  });
  const hingeResponseById = new Map(hingeResponses.map((item) => [item.assignment.id, item]));
  const internalResiduals = prepared.internalRotationVariables.map((internal) => {
    const memberMoment = physicalTotalEndForce[internal.dof];
    if (internal.kind === 'release') return memberMoment;
    const coupled = hingeResponseById.get(internal.assignment.id);
    const response = coupled.response;
    const springMoment = jetConstant(response.moment, n);
    for (let index = 0; index < n; index += 1) {
      springMoment.gradient[index] = (
        coupled.sensitivities.axialForce * coupled.forceState.axialForce.gradient[index]
        + coupled.sensitivities.momentY * coupled.forceState.momentY.gradient[index]
        + coupled.sensitivities.momentZ * coupled.forceState.momentZ.gradient[index]
      );
    }
    springMoment.gradient[internal.variableIndex] += -response.tangent;
    return jetSub(memberMoment, springMoment);
  });
  const releaseResiduals = prepared.releaseVariables.map((release) => (
    internalResiduals[release.internalIndex]
  ));
  return {
    coordinates: q,
    energy,
    elasticEnergy,
    initialStrainPotential,
    physicalElasticEndForce,
    physicalInternalEndForce,
    physicalMechanicalEndForce,
    physicalTotalEndForce,
    internalResiduals,
    releaseResiduals,
    hingeResponses,
    deformation,
    currentLength,
    currentAxes: [e1, e2, e3],
    rotationI: localRotationI,
    rotationJ: localRotationJ,
  };
}

function hingeSectionForceJets(assignment, endForce) {
  const base = assignment.end === 'i' ? 0 : 6;
  return {
    axialForce: jetScale(jetSub(endForce[6], endForce[0]), 0.5),
    momentY: endForce[base + 4],
    momentZ: endForce[base + 5],
  };
}

function evaluateCondensedElement(
  prepared,
  u,
  initialStrainForce,
  mechanicalReferenceJointForce,
  committedState,
) {
  const internalCount = prepared.internalRotationVariables.length;
  if (internalCount === 0) {
    const resident = evaluateResidentCore(prepared, u, initialStrainForce, mechanicalReferenceJointForce);
    if (resident) return resident;
    const variables = u.map((value, index) => jetVariable(value, index, DOF_COUNT));
    const response = evaluateEnergy(prepared, variables, initialStrainForce, mechanicalReferenceJointForce, committedState);
    const mechanicalJets = mechanicalJointGeneralizedJets(variables, mechanicalReferenceJointForce);
    const tangentGlobal = hessianMatrix(response.energy.hessian, DOF_COUNT);
    for (let row = 0; row < DOF_COUNT; row += 1) {
      for (let column = 0; column < DOF_COUNT; column += 1) {
        tangentGlobal[row][column] += mechanicalJets[row].gradient[column];
      }
    }
    return {
      response,
      resistingForceGlobal: Array.from(response.energy.gradient, (value, index) => value + mechanicalJets[index].value),
      tangentGlobal,
      rawTangentSymmetryError: mechanicalReferenceJointForce.every((value) => value === 0)
        ? flatHessianSymmetryError(response.energy.hessian, DOF_COUNT)
        : matrixSymmetryError(tangentGlobal),
      releaseRotations: [],
      releaseResidual: 0,
      releaseIterations: 0,
      internalRotations: [],
      internalResidual: 0,
      internalIterations: 0,
      hingeResidual: 0,
      hingeResponses: [],
      nodalDeformation: response.deformation.map((value) => value.value),
    };
  }

  let internalRotations = optionalInternalRotationState(prepared, committedState);
  let evaluated;
  let residualNorm = Infinity;
  let iteration = 0;
  for (; iteration < prepared.internalMaxIterations; iteration += 1) {
    evaluated = evaluateInternalJets(
      prepared,
      u,
      internalRotations,
      initialStrainForce,
      mechanicalReferenceJointForce,
      committedState,
    );
    const internalIndices = prepared.internalRotationVariables.map((item) => item.variableIndex);
    const residual = evaluated.internalResiduals.map((value) => value.value);
    residualNorm = Math.max(0, ...residual.map((value) => Math.abs(Number(value))));
    const internalScaleVector = numericMatrixVector(
      prepared.localStiffness,
      evaluated.deformation.map((value) => value.value),
    );
    const momentScale = Math.max(
      1,
      ...[3, 4, 5, 9, 10, 11].map((index) => Math.abs(internalScaleVector[index])),
      ...[3, 4, 5, 9, 10, 11].map((index) => Math.abs(initialStrainForce[index])),
      ...[3, 4, 5, 9, 10, 11].map((index) => Math.abs(evaluated.physicalMechanicalEndForce[index].value)),
    );
    if (residualNorm <= prepared.internalAbsoluteTolerance + prepared.internalTolerance * momentScale) break;
    const hessian = evaluated.internalResiduals.map((residualJet) => (
      internalIndices.map((column) => residualJet.gradient[column])
    ));
    const correction = solveLinear(hessian.map((row) => row.slice()), residual.map((value) => -value));
    if (!correction || correction.some((value) => !Number.isFinite(value))) {
      throw elementError(
        internalErrorCode(prepared, 'SINGULAR'),
        `Element ${prepared.id} internal rotational tangent is singular.`,
      );
    }
    let accepted = null;
    for (const alpha of [1, 0.5, 0.25, 0.125, 0.0625, 0.03125]) {
      const candidate = internalRotations.map((value, index) => value + alpha * correction[index]);
      const trial = evaluateInternalJets(
        prepared,
        u,
        candidate,
        initialStrainForce,
        mechanicalReferenceJointForce,
        committedState,
      );
      const norm = Math.max(0, ...trial.internalResiduals.map((value) => Math.abs(value.value)));
      if (!accepted || norm < accepted.norm) accepted = { values: candidate, response: trial, norm };
      if (norm < residualNorm) break;
    }
    if (!accepted || !(accepted.norm < residualNorm)) {
      throw elementError(
        internalErrorCode(prepared, 'LINE_SEARCH'),
        `Element ${prepared.id} internal rotational equilibrium did not improve.`,
      );
    }
    internalRotations = accepted.values;
    evaluated = accepted.response;
  }
  if (!evaluated || iteration >= prepared.internalMaxIterations) {
    throw elementError(
      internalErrorCode(prepared, 'NONCONVERGENCE'),
      `Element ${prepared.id} internal rotational equilibrium did not converge.`,
    );
  }

  const forceJets = evaluated.releasedForceJets ?? releasedGlobalInternalForceJets(prepared, evaluated);
  const resistingForceGlobal = forceJets.map((value) => value.value);
  const internalIndices = prepared.internalRotationVariables.map((item) => item.variableIndex);
  const internalJacobian = evaluated.internalResiduals.map((residualJet) => (
    internalIndices.map((column) => residualJet.gradient[column])
  ));
  const tangentGlobal = forceJets.map((forceJet) => Array.from(forceJet.gradient.slice(0, DOF_COUNT)));
  for (let column = 0; column < DOF_COUNT; column += 1) {
    const coupling = evaluated.internalResiduals.map((residualJet) => residualJet.gradient[column]);
    const internalDerivative = solveLinear(internalJacobian.map((row) => row.slice()), coupling);
    if (!internalDerivative) {
      throw elementError(
        internalErrorCode(prepared, 'SINGULAR'),
        `Element ${prepared.id} internal tangent condensation failed.`,
      );
    }
    for (let row = 0; row < DOF_COUNT; row += 1) {
      for (let internal = 0; internal < internalCount; internal += 1) {
        tangentGlobal[row][column] -= forceJets[row].gradient[internalIndices[internal]] * internalDerivative[internal];
      }
    }
  }
  // Nodal-only deformation: absent internal coordinates evaluate as zero rotations.
  const nodalResident = evaluateResidentInternal(
    prepared,
    u,
    new Array(internalCount).fill(0),
    initialStrainForce,
    mechanicalReferenceJointForce,
    committedState,
  );
  const nodalDeformation = (nodalResident || evaluateEnergy(
    prepared,
    u.map((value, index) => jetVariable(value, index, DOF_COUNT)),
    initialStrainForce,
    mechanicalReferenceJointForce,
    committedState,
  )).deformation.map((value) => value.value);
  const releaseRotations = prepared.releaseVariables.map((item) => internalRotations[item.internalIndex]);
  const releaseResidual = maxResidualForKind(prepared, evaluated, 'release');
  const hingeResidual = maxResidualForKind(prepared, evaluated, 'hinge');
  return {
    response: evaluated,
    resistingForceGlobal,
    tangentGlobal,
    rawTangentSymmetryError: matrixSymmetryError(tangentGlobal),
    releaseRotations,
    releaseResidual,
    releaseIterations: prepared.releaseVariables.length ? iteration : 0,
    internalRotations,
    internalResidual: residualNorm,
    internalIterations: iteration,
    hingeResidual,
    hingeResponses: evaluated.hingeResponses,
    nodalDeformation,
  };
}

function evaluateInternalJets(
  prepared,
  u,
  internalRotations,
  initialStrainForce,
  mechanicalReferenceJointForce,
  committedState,
) {
  const resident = evaluateResidentInternal(
    prepared,
    u,
    internalRotations,
    initialStrainForce,
    mechanicalReferenceJointForce,
    committedState,
  );
  if (resident) return resident;
  const values = [...u, ...internalRotations];
  const variables = values.map((value, index) => jetVariable(value, index, values.length));
  return evaluateEnergy(prepared, variables, initialStrainForce, mechanicalReferenceJointForce, committedState);
}

function residentCoreTemplate(prepared) {
  const template = new Float64Array(RESIDENT_IN.stride);
  template[RESIDENT_IN.internalCount] = prepared.internalRotationVariables.length;
  prepared.internalRotationVariables.forEach((internal, index) => {
    template[RESIDENT_IN.internalEnd + index] = internal.end === 'i' ? 0 : 1;
    template[RESIDENT_IN.internalAxis + index] = internal.axisIndex;
  });
  template[RESIDENT_IN.behavior] = prepared.behavior === 'truss' ? 1 : 0;
  template[RESIDENT_IN.referenceLength] = prepared.referenceLength;
  template[RESIDENT_IN.minimumLength] = prepared.minimumLength;
  template.set(prepared.referenceMatrix.flat(), RESIDENT_IN.referenceMatrix);
  template.set(prepared.referenceAxes.flat(), RESIDENT_IN.referenceAxes);
  template.set(prepared.referenceJointJ, RESIDENT_IN.referenceJointJ);
  template.set(prepared.offsetVectorI, RESIDENT_IN.offsetI);
  template.set(prepared.offsetVectorJ, RESIDENT_IN.offsetJ);
  template.set(prepared.localStiffness.flat(), RESIDENT_IN.localStiffness);
  return template;
}

// Returns the same condensed record as the internal-count-zero JS branch, or null so the JS jet
// path evaluates (and reports any failure) instead.
function runResidentKernel(prepared, u, internalRotations, initialStrainForce, mechanicalReferenceJointForce) {
  const kernel = residentKernel;
  if (!kernel || !residentEnabled || !prepared.residentTemplate) return null;
  if (kernel.input.buffer !== kernel.exports.memory.buffer) refreshResidentViews(kernel);
  const { input, output } = kernel;
  input.set(prepared.residentTemplate);
  input.set(u, RESIDENT_IN.u);
  if (internalRotations.length) input.set(internalRotations, RESIDENT_IN.internalValues);
  input.set(initialStrainForce, RESIDENT_IN.initialStrainForce);
  input.set(mechanicalReferenceJointForce, RESIDENT_IN.mechanicalJointForce);
  kernel.evaluations += 1;
  if (kernel.exports.p11_corotational_eval_batch(1, kernel.inputPointer, kernel.outputPointer) !== 0) {
    kernel.fallbacks += 1;
    return null;
  }
  return output;
}

function evaluateResidentCore(prepared, u, initialStrainForce, mechanicalReferenceJointForce) {
  const output = runResidentKernel(prepared, u, [], initialStrainForce, mechanicalReferenceJointForce);
  if (!output) return null;
  const read = (offset, length) => Array.from(output.subarray(offset, offset + length));
  const tangentGlobal = new Array(DOF_COUNT);
  for (let row = 0; row < DOF_COUNT; row += 1) {
    tangentGlobal[row] = read(RESIDENT_OUT.tangent + row * DOF_COUNT, DOF_COUNT);
  }
  const deformation = read(RESIDENT_OUT.deformation, DOF_COUNT);
  return {
    response: {
      numeric: true,
      energy: output[RESIDENT_OUT.energy],
      elasticEnergy: output[RESIDENT_OUT.elasticEnergy],
      initialStrainPotential: output[RESIDENT_OUT.initialStrainPotential],
      currentLength: output[RESIDENT_OUT.currentLength],
      deformation,
      physicalElasticEndForce: read(RESIDENT_OUT.physicalElastic, DOF_COUNT),
      physicalInternalEndForce: read(RESIDENT_OUT.physicalInternal, DOF_COUNT),
      physicalMechanicalEndForce: read(RESIDENT_OUT.physicalMechanical, DOF_COUNT),
      physicalTotalEndForce: read(RESIDENT_OUT.physicalTotal, DOF_COUNT),
      currentAxes: [0, 1, 2].map((axis) => read(RESIDENT_OUT.axes + axis * 3, 3)),
      rotationI: deformation.slice(3, 6),
      rotationJ: deformation.slice(9, 12),
    },
    resistingForceGlobal: read(RESIDENT_OUT.resistingForce, DOF_COUNT),
    tangentGlobal,
    rawTangentSymmetryError: output[RESIDENT_OUT.symmetryError],
    releaseRotations: [],
    releaseResidual: 0,
    releaseIterations: 0,
    internalRotations: [],
    internalResidual: 0,
    internalIterations: 0,
    hingeResidual: 0,
    hingeResponses: [],
    nodalDeformation: deformation.slice(),
  };
}

// Condensed counterpart of evaluateInternalJets: member forces come from the resident kernel as
// first-order duals ({ value, gradient }) over the 12 nodal and internal coordinates, and the
// hinge / release residual tail repeats evaluateEnergy. Returns null to defer to the JS jet path.
function evaluateResidentInternal(
  prepared,
  u,
  internalRotations,
  initialStrainForce,
  mechanicalReferenceJointForce,
  committedState,
) {
  const output = runResidentKernel(prepared, u, internalRotations, initialStrainForce, mechanicalReferenceJointForce);
  if (!output) return null;
  const size = DOF_COUNT + internalRotations.length;
  const duals = (offset) => Array.from({ length: DOF_COUNT }, (_value, row) => {
    const record = offset + row * RESIDENT_DUAL_RECORD;
    return { value: output[record], gradient: output.slice(record + 1, record + 1 + size) };
  });
  const scalars = (offset, length) => Array.from(output.subarray(offset, offset + length), (value) => ({ value }));
  const physicalTotalEndForce = duals(RESIDENT_OUT.totalDuals);
  const releasedForceJets = duals(RESIDENT_OUT.forceDuals);
  const values = [...u, ...internalRotations];
  const tail = residentInternalTail(prepared, values, physicalTotalEndForce, committedState);
  if (!tail) return null;
  return {
    coordinates: null,
    energy: { value: output[RESIDENT_OUT.energy] },
    elasticEnergy: { value: output[RESIDENT_OUT.elasticEnergy] },
    initialStrainPotential: { value: output[RESIDENT_OUT.initialStrainPotential] },
    physicalElasticEndForce: scalars(RESIDENT_OUT.physicalElastic, DOF_COUNT),
    physicalInternalEndForce: scalars(RESIDENT_OUT.physicalInternal, DOF_COUNT),
    physicalMechanicalEndForce: scalars(RESIDENT_OUT.physicalMechanical, DOF_COUNT),
    physicalTotalEndForce,
    internalResiduals: tail.internalResiduals,
    releaseResiduals: prepared.releaseVariables.map((release) => tail.internalResiduals[release.internalIndex]),
    hingeResponses: tail.hingeResponses,
    deformation: scalars(RESIDENT_OUT.deformation, DOF_COUNT),
    currentLength: { value: output[RESIDENT_OUT.currentLength] },
    currentAxes: [0, 1, 2].map((axis) => scalars(RESIDENT_OUT.axes + axis * 3, 3)),
    rotationI: scalars(RESIDENT_OUT.deformation + 3, 3),
    rotationJ: scalars(RESIDENT_OUT.deformation + 9, 3),
    releasedForceJets,
  };
}

function residentInternalTail(prepared, values, physicalTotalEndForce, committedState) {
  const size = values.length;
  const subtract = (left, right) => ({
    value: left.value - right.value,
    gradient: left.gradient.map((value, index) => value + right.gradient[index] * -1),
  });
  const hingeResponses = prepared.hingeVariables.map((hinge) => {
    const base = hinge.assignment.end === 'i' ? 0 : 6;
    const axial = subtract(physicalTotalEndForce[6], physicalTotalEndForce[0]);
    const forceState = {
      axialForce: { value: axial.value * 0.5, gradient: axial.gradient.map((value) => value * 0.5) },
      momentY: physicalTotalEndForce[base + 4],
      momentZ: physicalTotalEndForce[base + 5],
    };
    const coupled = evaluateFiberCoupledHingeTrial(
      -values[hinge.variableIndex],
      hinge.assignment,
      committedState?.hinges?.[hinge.assignment.id],
      Object.fromEntries(Object.entries(forceState).map(([key, value]) => [key, value.value])),
      {
        elementId: prepared.id,
        assignmentId: hinge.assignment.id,
        end: hinge.assignment.end,
        axis: hinge.assignment.axis,
      },
    );
    return {
      assignment: hinge.assignment,
      response: coupled.response,
      interaction: coupled.interaction,
      interactionProperty: coupled.property,
      sensitivities: coupled.sensitivities,
      forceState,
    };
  });
  const hingeResponseById = new Map(hingeResponses.map((item) => [item.assignment.id, item]));
  const internalResiduals = prepared.internalRotationVariables.map((internal) => {
    const memberMoment = physicalTotalEndForce[internal.dof];
    if (internal.kind === 'release') return memberMoment;
    const coupled = hingeResponseById.get(internal.assignment.id);
    const response = coupled.response;
    const springMoment = { value: Number(response.moment), gradient: new Float64Array(size) };
    for (let index = 0; index < size; index += 1) {
      springMoment.gradient[index] = (
        coupled.sensitivities.axialForce * coupled.forceState.axialForce.gradient[index]
        + coupled.sensitivities.momentY * coupled.forceState.momentY.gradient[index]
        + coupled.sensitivities.momentZ * coupled.forceState.momentZ.gradient[index]
      );
    }
    springMoment.gradient[internal.variableIndex] += -response.tangent;
    return subtract(memberMoment, springMoment);
  });
  // Non-finite spring data: the JS jet path reproduces the exact contract error.
  const finiteDual = (dual) => Number.isFinite(dual.value) && dual.gradient.every(Number.isFinite);
  if (!internalResiduals.every(finiteDual)) return null;
  return { hingeResponses, internalResiduals };
}

function numericCoreResponse(response) {
  if (response.numeric) return response;
  const values = (jets) => jets.map((value) => value.value);
  return {
    numeric: true,
    lambda: response.lambda,
    energy: response.energy.value,
    elasticEnergy: response.elasticEnergy.value,
    initialStrainPotential: response.initialStrainPotential.value,
    currentLength: response.currentLength.value,
    deformation: values(response.deformation),
    physicalElasticEndForce: values(response.physicalElasticEndForce),
    physicalInternalEndForce: values(response.physicalInternalEndForce),
    physicalMechanicalEndForce: values(response.physicalMechanicalEndForce),
    physicalTotalEndForce: values(response.physicalTotalEndForce),
    currentAxes: response.currentAxes.map(values),
    rotationI: values(response.rotationI),
    rotationJ: values(response.rotationJ),
  };
}

function mechanicalJointGeneralizedJets(coordinates, jointForce) {
  const size = coordinates[0].size;
  const output = Array.from({ length: DOF_COUNT }, () => jetConstant(0, size));
  for (const base of [0, 6]) {
    output.splice(base, 3, ...jointForce.slice(base, base + 3).map((value) => jetConstant(value, size)));
    const spatialMoment = jointForce.slice(base + 3, base + 6).map((value) => jetConstant(value, size));
    output.splice(
      base + 3,
      3,
      ...pullBackSpatialMomentJets(coordinates.slice(base + 3, base + 6), spatialMoment),
    );
  }
  return output;
}

function mechanicalJointToCurrentFaceJets(prepared, coordinates, axes, jointForce) {
  const size = coordinates[0].size;
  const output = Array.from({ length: DOF_COUNT }, () => jetConstant(0, size));
  for (const end of [0, 1]) {
    const base = end * 6;
    const forceGlobal = jointForce.slice(base, base + 3).map((value) => jetConstant(value, size));
    const momentJoint = jointForce.slice(base + 3, base + 6).map((value) => jetConstant(value, size));
    const offsetReference = end === 0 ? prepared.offsetVectorI : prepared.offsetVectorJ;
    const offset = matrixVector(
      rotationMatrix(coordinates.slice(base + 3, base + 6)),
      offsetReference.map((value) => jetConstant(value, size)),
    );
    const momentFace = vectorSub(momentJoint, vectorCross(offset, forceGlobal));
    output.splice(base, 3, ...globalToLocalVectorJets(axes, forceGlobal));
    output.splice(base + 3, 3, ...globalToLocalVectorJets(axes, momentFace));
  }
  return output;
}

function releasedGlobalInternalForceJets(prepared, response) {
  const coordinates = response.coordinates;
  const size = coordinates[0].size;
  const axes = response.currentAxes;
  const local = response.physicalTotalEndForce;
  const output = Array.from({ length: DOF_COUNT }, () => jetConstant(0, size));
  for (const end of [0, 1]) {
    const localBase = end * 6;
    const globalBase = end * 6;
    const force = localToGlobalVectorJets(axes, local.slice(localBase, localBase + 3));
    const momentAtFace = localToGlobalVectorJets(axes, local.slice(localBase + 3, localBase + 6));
    const nodalRotation = coordinates.slice(globalBase + 3, globalBase + 6);
    const offsetReference = end === 0 ? prepared.offsetVectorI : prepared.offsetVectorJ;
    const offset = matrixVector(
      rotationMatrix(nodalRotation),
      offsetReference.map((value) => jetConstant(value, size)),
    );
    const momentAtJoint = vectorAdd(momentAtFace, vectorCross(offset, force));
    output.splice(globalBase, 3, ...force);
    output.splice(globalBase + 3, 3, ...pullBackSpatialMomentJets(nodalRotation, momentAtJoint));
  }
  return output;
}

function localToGlobalVectorJets(axes, local) {
  const size = local[0].size;
  return [0, 1, 2].map((globalAxis) => (
    [0, 1, 2].reduce(
      (sum, localAxis) => jetAdd(sum, jetMul(axes[localAxis][globalAxis], local[localAxis])),
      jetConstant(0, size),
    )
  ));
}

function globalToLocalVectorJets(axes, global) {
  return axes.map((axis) => vectorDot(axis, global));
}

function pullBackSpatialMomentJets(rotation, spatialMoment) {
  const size = rotation[0].size;
  const zero = jetConstant(0, size);
  const one = jetConstant(1, size);
  const angle2 = vectorDot(rotation, rotation);
  let a;
  let b;
  if (angle2.value < 1e-8) {
    const angle4 = jetMul(angle2, angle2);
    const angle6 = jetMul(angle4, angle2);
    a = jetAdd(
      jetAdd(jetConstant(0.5, size), jetScale(angle2, -1 / 24)),
      jetAdd(jetScale(angle4, 1 / 720), jetScale(angle6, -1 / 40320)),
    );
    b = jetAdd(
      jetAdd(jetConstant(1 / 6, size), jetScale(angle2, -1 / 120)),
      jetAdd(jetScale(angle4, 1 / 5040), jetScale(angle6, -1 / 362880)),
    );
  } else {
    const angle = jetSqrt(angle2);
    a = jetDiv(jetSub(one, jetCos(angle)), angle2);
    b = jetDiv(jetSub(angle, jetSin(angle)), jetMul(angle2, angle));
  }
  const [x, y, z] = rotation;
  const skewJets = [
    [zero, jetScale(z, -1), y],
    [z, zero, jetScale(x, -1)],
    [jetScale(y, -1), x, zero],
  ];
  const skew2 = matrixMultiply(skewJets, skewJets);
  const transposeJacobian = identityMatrix(size).map((row, i) => row.map((value, j) => jetAdd(
    value,
    jetAdd(jetScale(jetMul(a, skewJets[i][j]), -1), jetMul(b, skew2[i][j])),
  )));
  return matrixVector(transposeJacobian, spatialMoment);
}

function optionalInternalRotationState(prepared, committedState = {}) {
  const releaseValues = committedState.releaseRotations == null
    ? new Array(prepared.releaseVariables.length).fill(0)
    : finiteVector(
      committedState.releaseRotations,
      prepared.releaseVariables.length,
      'committedState.releaseRotations',
    );
  let releaseIndex = 0;
  return prepared.internalRotationVariables.map((internal) => {
    if (internal.kind === 'release') {
      const value = releaseValues[releaseIndex];
      releaseIndex += 1;
      return value;
    }
    const rotation = committedState.hinges?.[internal.assignment.id]?.rotation;
    return rotation == null ? 0 : -finite(rotation, `committedState.hinges.${internal.assignment.id}.rotation`);
  });
}

function maxResidualForKind(prepared, evaluated, kind) {
  const values = prepared.internalRotationVariables.flatMap((internal, index) => (
    internal.kind === kind ? [Math.abs(Number(evaluated.internalResiduals[index].value))] : []
  ));
  return Math.max(0, ...values);
}

function internalErrorCode(prepared, suffix) {
  return prepared.hingeVariables.length
    ? `HINGE_SERIES_TANGENT_${suffix}`
    : `COROTATIONAL_RELEASE_INTERNAL_${suffix}`;
}

function prepareDescriptor(descriptor, options) {
  if (
    !descriptor
    || descriptor.version !== CANONICAL_ELEMENT_DESCRIPTOR_VERSION
    || descriptor.fullDofs?.length !== DOF_COUNT
  ) {
    throw elementError('COROTATIONAL_DESCRIPTOR_INVALID', 'A canonical 12-DOF element descriptor is required.');
  }
  if (descriptor.partialFixity?.enabled) {
    throw elementError(
      'NONLINEAR_PARTIAL_FIXITY_UNSUPPORTED',
      `Element ${descriptor.id} uses rotational connection springs that are not implemented in the corotational formulation.`,
    );
  }
  const referenceLength = positive(descriptor.geometry?.length, 'geometry.length');
  const grossLength = positive(descriptor.geometry?.grossLength ?? referenceLength, 'geometry.grossLength');
  const axes = descriptor.geometry?.axes;
  const referenceAxes = ['x', 'y', 'z'].map((key) => finiteVector(axes?.[key], 3, `geometry.axes.${key}`));
  validateOrthonormal(referenceAxes);
  const referenceMatrix = matrixFromNumericColumns(...referenceAxes);
  const referenceTransform = descriptor.geometry?.transform?.map((row) => Array.from(row, Number));
  requireFiniteMatrix(referenceTransform, 'geometry.transform');
  if (referenceTransform.length !== DOF_COUNT || referenceTransform.some((row) => row.length !== DOF_COUNT)) {
    throw elementError('COROTATIONAL_REFERENCE_TRANSFORM_INVALID', 'Reference transform must be 12 by 12.');
  }
  const offsets = {
    i: nonnegative(descriptor.geometry?.offsets?.i ?? 0, 'geometry.offsets.i'),
    j: nonnegative(descriptor.geometry?.offsets?.j ?? 0, 'geometry.offsets.j'),
    rigidFactor: finite(descriptor.geometry?.offsets?.rigidFactor ?? 1, 'geometry.offsets.rigidFactor'),
  };
  if (descriptor.geometry?.offsets?.vector3d === true) {
    throw elementError(
      'COROTATIONAL_3D_OFFSET_UNSUPPORTED',
      'Corotational analysis does not yet support three-dimensional rigid-arm offsets.',
    );
  }
  if (Math.abs(offsets.rigidFactor - 1) > 1e-12) {
    throw elementError('COROTATIONAL_OFFSET_RIGID_FACTOR_UNSUPPORTED', 'Corotational rigid offsets require rigidFactor=1.');
  }
  if (Math.abs(grossLength - offsets.i - offsets.j - referenceLength) > 1e-8 * Math.max(1, grossLength)) {
    throw elementError('COROTATIONAL_OFFSET_LENGTH_INCONSISTENT', 'Gross length, offsets, and clear length are inconsistent.');
  }
  const material = descriptor.propertySnapshot?.effectiveMaterial || descriptor.propertySnapshot?.material || {};
  const section = descriptor.propertySnapshot?.effectiveSection || descriptor.propertySnapshot?.section || {};
  const E = positive(material.E, 'material.E');
  const A = positive(section.A, 'section.A');
  const sourceBehavior = descriptor.behavior || descriptor.type;
  if (!['frame', 'truss', 'tensionOnly', 'compressionOnly'].includes(sourceBehavior)) {
    throw elementError(
      'COROTATIONAL_BEHAVIOR_UNSUPPORTED',
      `Element ${descriptor.id} behavior ${sourceBehavior || '(missing)'} is unsupported.`,
    );
  }
  if (['tensionOnly', 'compressionOnly'].includes(sourceBehavior)) {
    throw elementError(
      'COROTATIONAL_UNILATERAL_UNSUPPORTED',
      `Element ${descriptor.id} requires an active-set unilateral formulation that is not available in P8-M3.`,
    );
  }
  const behavior = sourceBehavior === 'truss' ? 'truss' : 'frame';
  let localStiffness;
  if (behavior === 'truss') {
    localStiffness = localTrussK12(E, A, referenceLength);
  } else {
    const G = positive(material.G, 'material.G');
    const Iy = nonnegative(section.Iy, 'section.Iy');
    const Iz = nonnegative(section.Iz, 'section.Iz');
    const J = nonnegative(section.J, 'section.J');
    const shear = descriptor.formulation?.shearDeformation || {};
    localStiffness = localK12(E, G, A, Iy, Iz, J, referenceLength, shear.phiY, shear.phiZ);
  }
  const releases = normalizeReleases(descriptor.releases?.localDofs, descriptor.id);
  validateReleaseContract(descriptor.releases?.contract, releases, descriptor.id);
  if (behavior === 'truss' && releases.length) {
    throw elementError('COROTATIONAL_TRUSS_RELEASE_REDUNDANT', `Truss element ${descriptor.id} cannot carry frame end releases.`);
  }
  if (releases.some((dof) => ![3, 4, 5, 9, 10, 11].includes(dof))) {
    throw elementError('COROTATIONAL_RELEASE_TRANSLATION_UNSUPPORTED', `Element ${descriptor.id} contains a non-rotational release.`);
  }
  requireFiniteMatrix(localStiffness, 'localStiffness');
  const releaseVariables = releases.map((dof, index) => Object.freeze({
    kind: 'release',
    dof,
    variableIndex: DOF_COUNT + index,
    internalIndex: index,
    end: dof < 6 ? 'i' : 'j',
    axis: dof % 6 - 3,
    axisIndex: dof % 6 - 3,
  }));
  const hingeAssignments = normalizeHingeAssignments(options.hingeAssignments || [], descriptor.id);
  if (behavior !== 'frame' && hingeAssignments.length) {
    throw elementError('HINGED_FRAME_BEHAVIOR_REQUIRED', `Element ${descriptor.id} must use frame behavior for rotational hinges.`);
  }
  const releaseSet = new Set(releases);
  const hingeKeys = new Set();
  const hingeVariables = hingeAssignments.map((assignment, index) => {
    const dof = Number(assignment.localDof);
    if (![4, 5, 10, 11].includes(dof)) {
      throw elementError('HINGE_ASSIGNMENT_DOF_UNSUPPORTED', `Element ${descriptor.id} hinge ${assignment.id} must use local y/z rotation.`);
    }
    if (releaseSet.has(dof)) {
      throw elementError('HINGE_RELEASE_AXIS_CONFLICT', `Element ${descriptor.id} has a release and hinge on local DOF ${dof}.`);
    }
    const key = `${assignment.end}:${assignment.axis}`;
    if (hingeKeys.has(key)) throw elementError('HINGE_ASSIGNMENT_DUPLICATE', `Element ${descriptor.id} has duplicate hinge ${key}.`);
    hingeKeys.add(key);
    const internalIndex = releaseVariables.length + index;
    return Object.freeze({
      kind: 'hinge',
      dof,
      variableIndex: DOF_COUNT + internalIndex,
      internalIndex,
      end: assignment.end,
      axis: assignment.axis === 'y' ? 1 : 2,
      axisIndex: assignment.axis === 'y' ? 1 : 2,
      assignment,
    });
  });
  const internalRotationVariables = Object.freeze([...releaseVariables, ...hingeVariables]);
  const referenceX = referenceAxes[0];
  const prepared = {
    id: descriptor.id,
    behavior,
    referenceLength,
    grossLength,
    referenceAxes,
    referenceMatrix,
    referenceTransform,
    referenceJointJ: referenceX.map((value) => value * grossLength),
    offsetVectorI: referenceX.map((value) => value * offsets.i),
    offsetVectorJ: referenceX.map((value) => -value * offsets.j),
    offsets,
    releases,
    releaseVariables,
    hingeVariables,
    internalRotationVariables,
    requiredMatrixClass: hingeAssignments.some((assignment) => assignment.requiredMatrixClass === 'general') ? 'general' : 'spd',
    localStiffness,
    minimumLength: positive(options.minimumLength, Math.max(1e-10, referenceLength * 1e-9)),
    stationCount: Math.max(21, Math.trunc(positive(options.stationCount, 21))),
    tangentSymmetryTolerance: nonnegative(options.tangentSymmetryTolerance ?? 1e-12, 'tangentSymmetryTolerance'),
    releaseTolerance: positive(options.releaseTolerance, 1e-11),
    releaseAbsoluteTolerance: positive(options.releaseAbsoluteTolerance, 1e-8),
    releaseMaxIterations: Math.max(4, Math.trunc(positive(options.releaseMaxIterations, 24))),
    internalTolerance: positive(options.internalTolerance ?? options.releaseTolerance, 1e-11),
    internalAbsoluteTolerance: positive(options.internalAbsoluteTolerance ?? options.releaseAbsoluteTolerance, 1e-8),
    internalMaxIterations: Math.max(4, Math.trunc(positive(options.internalMaxIterations ?? options.releaseMaxIterations, 32))),
  };
  prepared.residentTemplate = internalRotationVariables.length <= RESIDENT_MAX_INTERNAL
    ? residentCoreTemplate(prepared)
    : null;
  return Object.freeze(prepared);
}

function scaleMemberLoads(trace, lambda) {
  const scaleKeys = new Set(['P', 'M', 'w', 'w1', 'w2', 'dT', 'dTtop', 'dTbot']);
  return (Array.isArray(trace) ? trace : []).flatMap((row) => {
    if (!row?.source || row.status === 'failed') return [];
    const factor = row.role === 'constant' ? 1 : Number(lambda);
    if (!Number.isFinite(factor)) throw elementError('COROTATIONAL_LOAD_FACTOR_NONFINITE', 'Member-load factor must be finite.');
    const load = structuredCloneSafe(row.source);
    for (const key of scaleKeys) {
      if (load[key] == null) continue;
      const value = Number(load[key]);
      if (!Number.isFinite(value)) throw elementError('COROTATIONAL_MEMBER_LOAD_NONFINITE', `${load.id || load.type}.${key} must be finite.`);
      load[key] = value * factor;
    }
    return [load];
  });
}

function originalFixedEndFromTrace(trace, lambda, length) {
  const output = new Array(length).fill(0);
  for (const row of Array.isArray(trace) ? trace : []) {
    const values = row?.fixedEnd?.q0;
    if (values == null || values.length !== length) continue;
    const factor = row.role === 'constant' ? 1 : Number(lambda);
    if (!Number.isFinite(factor)) throw elementError('COROTATIONAL_LOAD_FACTOR_NONFINITE', 'Member-load factor must be finite.');
    values.forEach((value, index) => {
      const number = Number(value);
      if (!Number.isFinite(number)) throw elementError('COROTATIONAL_MEMBER_LOAD_NONFINITE', 'Original fixed-end force must be finite.');
      output[index] += factor * number;
    });
  }
  return output;
}

function mechanicalRecoveryFixedEndFromTrace(trace, lambda, length) {
  const output = new Array(length).fill(0);
  for (const row of Array.isArray(trace) ? trace : []) {
    if (['temperature', 'tgradient'].includes(row?.source?.type)) continue;
    const values = row?.condensedFixedEnd || row?.fixedEnd?.q0;
    if (values == null || values.length !== length) continue;
    const factor = row.role === 'constant' ? 1 : Number(lambda);
    if (!Number.isFinite(factor)) throw elementError('COROTATIONAL_LOAD_FACTOR_NONFINITE', 'Mechanical member-load factor must be finite.');
    values.forEach((value, index) => {
      const number = Number(value);
      if (!Number.isFinite(number)) throw elementError('COROTATIONAL_MEMBER_LOAD_NONFINITE', 'Condensed mechanical fixed-end force must be finite.');
      output[index] += factor * number;
    });
  }
  return output;
}

function mechanicalOriginalFixedEndFromTrace(trace, lambda, length) {
  const output = new Array(length).fill(0);
  for (const row of Array.isArray(trace) ? trace : []) {
    if (['temperature', 'tgradient'].includes(row?.source?.type)) continue;
    const values = row?.fixedEnd?.q0;
    if (values == null || values.length !== length) continue;
    const factor = row.role === 'constant' ? 1 : Number(lambda);
    if (!Number.isFinite(factor)) throw elementError('COROTATIONAL_LOAD_FACTOR_NONFINITE', 'Mechanical member-load factor must be finite.');
    values.forEach((value, index) => {
      const number = Number(value);
      if (!Number.isFinite(number)) throw elementError('COROTATIONAL_MEMBER_LOAD_NONFINITE', 'Original mechanical fixed-end force must be finite.');
      output[index] += factor * number;
    });
  }
  return output;
}

function initialStrainFixedEndFromTrace(trace, lambda, length) {
  const output = new Array(length).fill(0);
  for (const row of Array.isArray(trace) ? trace : []) {
    if (!['temperature', 'tgradient'].includes(row?.source?.type)) continue;
    const values = row?.fixedEnd?.q0;
    if (values == null || values.length !== length) continue;
    const factor = row.role === 'constant' ? 1 : Number(lambda);
    if (!Number.isFinite(factor)) throw elementError('COROTATIONAL_LOAD_FACTOR_NONFINITE', 'Initial-strain load factor must be finite.');
    values.forEach((value, index) => {
      const number = Number(value);
      if (!Number.isFinite(number)) throw elementError('COROTATIONAL_MEMBER_LOAD_NONFINITE', 'Initial-strain fixed-end force must be finite.');
      output[index] += factor * number;
    });
  }
  return output;
}

function validateTrussMemberLoads(trace, id) {
  for (const row of Array.isArray(trace) ? trace : []) {
    const values = row?.fixedEnd?.q0;
    if (values == null || values.length !== DOF_COUNT) continue;
    const scale = Math.max(1, ...Array.from(values, (value) => Math.abs(Number(value))));
    const transverse = values.some((value, index) => ![0, 6].includes(index) && Math.abs(Number(value)) > 1e-12 * scale);
    if (transverse) {
      throw elementError(
        'COROTATIONAL_TRUSS_TRANSVERSE_MEMBER_LOAD_UNSUPPORTED',
        `Truss element ${id} contains a transverse member load that requires a frame formulation.`,
      );
    }
  }
}

function structuredCloneSafe(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function rotationMatrix(vector) {
  const n = vector[0].size;
  const one = jetConstant(1, n);
  const zero = jetConstant(0, n);
  const [x, y, z] = vector;
  const skew = [
    [zero, jetScale(z, -1), y],
    [z, zero, jetScale(x, -1)],
    [jetScale(y, -1), x, zero],
  ];
  const angle2 = vectorDot(vector, vector);
  let a;
  let b;
  if (angle2.value < 1e-8) {
    const angle4 = jetMul(angle2, angle2);
    const angle6 = jetMul(angle4, angle2);
    a = jetAdd(
      jetAdd(one, jetScale(angle2, -1 / 6)),
      jetAdd(jetScale(angle4, 1 / 120), jetScale(angle6, -1 / 5040)),
    );
    b = jetAdd(
      jetAdd(jetConstant(0.5, n), jetScale(angle2, -1 / 24)),
      jetAdd(jetScale(angle4, 1 / 720), jetScale(angle6, -1 / 40320)),
    );
  } else {
    const angle = jetSqrt(angle2);
    a = jetDiv(jetSin(angle), angle);
    b = jetDiv(jetSub(one, jetCos(angle)), angle2);
  }
  const skew2 = matrixMultiply(skew, skew);
  const identity = identityMatrix(n);
  return identity.map((row, i) => row.map((value, j) => (
    jetAdd(value, jetAdd(jetMul(a, skew[i][j]), jetMul(b, skew2[i][j])))
  )));
}

function rotationLog(matrix) {
  const n = matrix[0][0].size;
  const trace = jetAdd(matrix[0][0], jetAdd(matrix[1][1], matrix[2][2]));
  const wArgument = jetAdd(jetConstant(1, n), trace);
  if (!(wArgument.value > 1e-8)) {
    throw elementError('COROTATIONAL_RELATIVE_ROTATION_LIMIT', 'Relative element rotation reached the principal-log branch limit.');
  }
  const w = jetScale(jetSqrt(wArgument), 0.5);
  const denominator = jetScale(w, 4);
  const quaternion = [
    jetDiv(jetSub(matrix[2][1], matrix[1][2]), denominator),
    jetDiv(jetSub(matrix[0][2], matrix[2][0]), denominator),
    jetDiv(jetSub(matrix[1][0], matrix[0][1]), denominator),
  ];
  const vector2 = vectorDot(quaternion, quaternion);
  let factor;
  if (vector2.value < 1e-10) {
    const vector4 = jetMul(vector2, vector2);
    factor = jetAdd(
      jetConstant(2, n),
      jetAdd(jetScale(vector2, 1 / 3), jetScale(vector4, 3 / 20)),
    );
  } else {
    const vectorNorm = jetSqrt(vector2);
    const angle = jetScale(jetAtan2(vectorNorm, w), 2);
    if (Math.abs(angle.value) >= ROTATION_LOG_LIMIT) {
      throw elementError('COROTATIONAL_RELATIVE_ROTATION_LIMIT', 'Relative element rotation reached the principal-log branch limit.');
    }
    factor = jetDiv(angle, vectorNorm);
  }
  return vectorScale(quaternion, factor);
}

function identityMatrix(size) {
  return Array.from({ length: 3 }, (_row, i) => (
    Array.from({ length: 3 }, (_column, j) => jetConstant(i === j ? 1 : 0, size))
  ));
}

function matrixMultiply(left, right) {
  return left.map((row, i) => right[0].map((_value, j) => {
    let value = jetConstant(0, left[0][0].size);
    for (let k = 0; k < right.length; k += 1) value = jetAddProduct(value, left[i][k], right[k][j]);
    return value;
  }));
}

function matrixMultiplyConstantRight(left, right) {
  return left.map((row, i) => right[0].map((_value, j) => {
    let value = jetConstant(0, left[0][0].size);
    for (let k = 0; k < right.length; k += 1) value = jetAddScaled(value, left[i][k], right[k][j]);
    return value;
  }));
}

function matrixTranspose(matrix) {
  return matrix[0].map((_value, column) => matrix.map((row) => row[column]));
}

function matrixVector(matrix, vector) {
  return matrix.map((row) => row.reduce(
    (sum, value, index) => jetAddProduct(sum, value, vector[index]),
    jetConstant(0, matrix[0][0].size),
  ));
}

function constantMatrixVector(matrix, vector) {
  return matrix.map((row) => row.reduce(
    (sum, value, index) => jetAddScaled(sum, vector[index], value),
    jetConstant(0, vector[0].size),
  ));
}

function vectorAdd(left, right) {
  return left.map((value, index) => jetAdd(value, right[index]));
}

function vectorSub(left, right) {
  return left.map((value, index) => jetSub(value, right[index]));
}

function vectorScale(vector, scalar) {
  return vector.map((value) => jetMul(value, scalar));
}

function vectorDot(left, right) {
  let value = jetConstant(0, left[0].size);
  for (let index = 0; index < left.length; index += 1) value = jetAddProduct(value, left[index], right[index]);
  return value;
}

function vectorCross(left, right) {
  return [
    jetSub(jetMul(left[1], right[2]), jetMul(left[2], right[1])),
    jetSub(jetMul(left[2], right[0]), jetMul(left[0], right[2])),
    jetSub(jetMul(left[0], right[1]), jetMul(left[1], right[0])),
  ];
}

function vectorNorm(vector) {
  return jetSqrt(vectorDot(vector, vector));
}

function vectorNormValue(vector) {
  return Math.hypot(...vector.map((value) => value.value));
}

function vectorNormalize(vector) {
  const norm = vectorNorm(vector);
  return vectorScale(vector, jetDiv(jetConstant(1, norm.size), norm));
}

function matrixColumn(matrix, column) {
  return matrix.map((row) => row[column]);
}

function matrixFromColumns(...columns) {
  return columns[0].map((_value, row) => columns.map((column) => column[row]));
}

function matrixFromNumericColumns(...columns) {
  return columns[0].map((_value, row) => columns.map((column) => column[row]));
}

function hessianMatrix(values, size) {
  const output = Array.from({ length: size }, () => new Array(size).fill(0));
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      output[row][column] = 0.5 * (values[row * size + column] + values[column * size + row]);
    }
  }
  return output;
}

function matrixSymmetryError(matrix) {
  let scale = 0;
  for (const row of matrix) for (const value of row) scale = Math.max(scale, Math.abs(Number(value)));
  if (scale === 0) return 0;
  let norm = 0;
  let difference = 0;
  for (let row = 0; row < matrix.length; row += 1) {
    for (let column = 0; column < matrix.length; column += 1) {
      const value = Number(matrix[row][column]) / scale;
      const transpose = Number(matrix[column][row]) / scale;
      norm += value * value;
      difference += (value - transpose) ** 2;
    }
  }
  return norm === 0 ? 0 : Math.sqrt(difference / norm);
}

function flatHessianSymmetryError(values, size) {
  let scale = 0;
  for (const value of values) scale = Math.max(scale, Math.abs(Number(value)));
  if (scale === 0) return 0;
  let norm = 0;
  let difference = 0;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const value = Number(values[row * size + column]) / scale;
      const transpose = Number(values[column * size + row]) / scale;
      norm += value * value;
      difference += (value - transpose) ** 2;
    }
  }
  return norm === 0 ? 0 : Math.sqrt(difference / norm);
}

function numericMatrixVector(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, index) => sum + Number(value) * Number(vector[index]), 0));
}

function numericTransposeMatrixVector(matrix, vector) {
  return matrix[0].map((_value, column) => matrix.reduce(
    (sum, row, index) => sum + Number(row[column]) * Number(vector[index]),
    0,
  ));
}

function transformLocalEndForce(values, fromAxes, toAxes) {
  const output = new Array(DOF_COUNT).fill(0);
  for (const base of [0, 6]) {
    for (const component of [0, 3]) {
      const local = values.slice(base + component, base + component + 3);
      const global = [0, 1, 2].map((globalAxis) => fromAxes.reduce(
        (sum, axis, localAxis) => sum + Number(axis[globalAxis]) * Number(local[localAxis]),
        0,
      ));
      const transformed = toAxes.map((axis) => axis.reduce(
        (sum, value, globalAxis) => sum + Number(value) * global[globalAxis],
        0,
      ));
      output.splice(base + component, 3, ...transformed);
    }
  }
  return output;
}

function physicalLocalEndForceJets(generalized, rotationI, rotationJ) {
  const output = generalized.slice();
  output.splice(3, 3, ...pushForwardGeneralizedMomentJets(rotationI, generalized.slice(3, 6)));
  output.splice(9, 3, ...pushForwardGeneralizedMomentJets(rotationJ, generalized.slice(9, 12)));
  return output;
}

function buildReleaseNullModes(prepared, u, releaseRotations) {
  const modes = [];
  const hingeRotations = { i: [0, 0, 0], j: [0, 0, 0] };
  prepared.releaseVariables.forEach((release, index) => {
    hingeRotations[release.end][release.axis] = Number(releaseRotations[index] || 0);
  });
  for (const release of prepared.releaseVariables) {
    const base = release.end === 'i' ? 0 : 6;
    const nodalRotation = u.slice(base + 3, base + 6);
    const unitIncrement = [0, 0, 0];
    unitIncrement[release.axis] = 1;
    const hingeSpatialIncrement = rotationCoordinateIncrementToSpatial(
      hingeRotations[release.end],
      unitIncrement,
    );
    const referenceSpatialIncrement = numericMatrixVector(prepared.referenceMatrix, hingeSpatialIncrement);
    const globalSpatialIncrement = numericMatrixVector(
      numericRotationMatrix(nodalRotation),
      referenceSpatialIncrement,
    ).map((value) => -value);
    const offsetReference = release.end === 'i' ? prepared.offsetVectorI : prepared.offsetVectorJ;
    const currentOffset = numericMatrixVector(numericRotationMatrix(nodalRotation), offsetReference);
    const translationIncrement = numericCross(globalSpatialIncrement, currentOffset).map((value) => -value);
    const coordinates = spatialRotationIncrementToCoordinates(
      nodalRotation,
      globalSpatialIncrement,
    );
    const mode = new Array(DOF_COUNT).fill(0);
    mode.splice(base, 3, ...translationIncrement);
    mode.splice(base + 3, 3, ...coordinates);
    modes.push(mode);
  }
  return modes;
}

function numericRotationMatrix(vector) {
  return rotationMatrix(vector.map((value) => jetConstant(Number(value), 1)))
    .map((row) => row.map((value) => value.value));
}

function numericCross(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0],
  ];
}

function pushForwardGeneralizedMomentJets(rotation, generalized) {
  const size = rotation[0].size;
  const zero = jetConstant(0, size);
  const angle2 = vectorDot(rotation, rotation);
  let coefficient;
  if (angle2.value < 1e-8) {
    const angle4 = jetMul(angle2, angle2);
    const angle6 = jetMul(angle4, angle2);
    coefficient = jetAdd(
      jetAdd(jetConstant(1 / 12, size), jetScale(angle2, 1 / 720)),
      jetAdd(jetScale(angle4, 1 / 30240), jetScale(angle6, 1 / 1209600)),
    );
  } else {
    const angle = jetSqrt(angle2);
    const numerator = jetAdd(jetConstant(1, size), jetCos(angle));
    const denominator = jetMul(jetScale(angle, 2), jetSin(angle));
    coefficient = jetSub(jetDiv(jetConstant(1, size), angle2), jetDiv(numerator, denominator));
  }
  const [x, y, z] = rotation;
  const skew = [
    [zero, jetScale(z, -1), y],
    [z, zero, jetScale(x, -1)],
    [jetScale(y, -1), x, zero],
  ];
  const skew2 = matrixMultiply(skew, skew);
  const inverseTranspose = identityMatrix(size).map((row, i) => row.map((value, j) => jetAdd(
    value,
    jetAdd(jetScale(skew[i][j], 0.5), jetMul(coefficient, skew2[i][j])),
  )));
  return matrixVector(inverseTranspose, generalized);
}

function normalizeReleases(values, id) {
  if (values == null) return [];
  if (!Array.isArray(values) || values.some((value) => !Number.isInteger(value) || value < 0 || value >= DOF_COUNT)) {
    throw elementError('COROTATIONAL_RELEASE_INVALID', `Element ${id} contains invalid release DOFs.`);
  }
  return [...new Set(values)].sort((a, b) => a - b);
}

function normalizeHingeAssignments(values, elementId) {
  if (values == null) return [];
  if (!Array.isArray(values)) {
    throw elementError('HINGE_ASSIGNMENTS_INVALID', `Element ${elementId} hinge assignments must be an array.`);
  }
  return values.map((input, index) => {
    const assignment = structuredCloneSafe(input);
    const end = assignment?.end;
    const axis = assignment?.axis;
    const expectedDof = end === 'i'
      ? axis === 'y' ? 4 : axis === 'z' ? 5 : null
      : end === 'j' ? axis === 'y' ? 10 : axis === 'z' ? 11 : null : null;
    if (
      !assignment
      || typeof assignment !== 'object'
      || !assignment.id
      || assignment.memberId !== elementId
      || !assignment.propertyId
      || !assignment.property
      || assignment.property.id !== assignment.propertyId
      || expectedDof == null
      || Number(assignment.localDof) !== expectedDof
    ) {
      throw elementError(
        'HINGE_ASSIGNMENT_INVALID',
        `Element ${elementId} hinge assignment ${assignment?.id || index} is invalid.`,
      );
    }
    return Object.freeze(assignment);
  }).sort((a, b) => `${a.end}:${a.axis}:${a.id}`.localeCompare(`${b.end}:${b.axis}:${b.id}`));
}

function validateReleaseContract(contract, releases, id) {
  if (contract == null) return;
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) {
    throw elementError('COROTATIONAL_RELEASE_CONTRACT_INVALID', `Element ${id} release contract must be an object.`);
  }
  const keys = Object.keys(contract);
  if (keys.some((key) => !['i', 'j'].includes(key))) {
    throw elementError('COROTATIONAL_RELEASE_CONTRACT_INVALID', `Element ${id} release contract contains unsupported fields.`);
  }
  for (const end of ['i', 'j']) {
    if (contract[end] != null && !['rigid', 'pin'].includes(contract[end])) {
      throw elementError('COROTATIONAL_RELEASE_CONTRACT_INVALID', `Element ${id}.${end} release must be rigid or pin.`);
    }
  }
  const expected = [];
  if (contract.i === 'pin') expected.push(4, 5);
  if (contract.j === 'pin') expected.push(10, 11);
  if (expected.length !== releases.length || expected.some((value, index) => value !== releases[index])) {
    throw elementError('COROTATIONAL_RELEASE_CONTRACT_MISMATCH', `Element ${id} release contract and local DOFs disagree.`);
  }
}

function validateOrthonormal(axes) {
  const tolerance = 1e-9;
  for (const axis of axes) {
    if (Math.abs(Math.hypot(...axis) - 1) > tolerance) throw elementError('COROTATIONAL_REFERENCE_TRIAD_INVALID', 'Reference axes must be unit vectors.');
  }
  for (let i = 0; i < axes.length; i += 1) {
    for (let j = i + 1; j < axes.length; j += 1) {
      const dot = axes[i].reduce((sum, value, index) => sum + value * axes[j][index], 0);
      if (Math.abs(dot) > tolerance) throw elementError('COROTATIONAL_REFERENCE_TRIAD_INVALID', 'Reference axes must be orthogonal.');
    }
  }
}

function finiteVector(values, length, name) {
  if (values == null || values.length !== length) throw elementError('COROTATIONAL_VECTOR_SIZE', `${name} must contain ${length} values.`);
  return Array.from(values, (value, index) => finite(value, `${name}[${index}]`));
}

function requireFiniteVector(values, name) {
  if (!values.every(Number.isFinite)) throw elementError('COROTATIONAL_RESPONSE_NONFINITE', `${name} contains a non-finite value.`);
}

function requireFiniteMatrix(matrix, name) {
  if (!Array.isArray(matrix) || matrix.some((row) => !Array.isArray(row) || row.some((value) => !Number.isFinite(Number(value))))) {
    throw elementError('COROTATIONAL_RESPONSE_NONFINITE', `${name} contains a non-finite value.`);
  }
}

function positive(value, nameOrFallback) {
  const number = Number(value);
  if (Number.isFinite(number) && number > 0) return number;
  if (typeof nameOrFallback === 'number' && Number.isFinite(nameOrFallback) && nameOrFallback > 0) return nameOrFallback;
  throw elementError('COROTATIONAL_PROPERTY_INVALID', `${nameOrFallback} must be positive and finite.`);
}

function nonnegative(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw elementError('COROTATIONAL_PROPERTY_INVALID', `${name} must be nonnegative and finite.`);
  return number;
}

function finite(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw elementError('COROTATIONAL_VALUE_NONFINITE', `${name} must be finite.`);
  return number;
}

function elementError(code, message) {
  const error = new TypeError(message);
  error.code = code;
  return error;
}
