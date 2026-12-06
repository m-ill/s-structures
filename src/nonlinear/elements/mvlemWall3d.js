import {
  MVLEM_WALL_3D_STATE_VERSION,
  MVLEM_WALL_3D_VERSION,
  MVLEM_WALL_SECTION_VERSION,
} from '../../metadata/numericVersions.js';
export { MVLEM_WALL_3D_STATE_VERSION, MVLEM_WALL_3D_VERSION, MVLEM_WALL_SECTION_VERSION };
import { stableHash } from '../../core/stableHash.js';
import { createNonlinearElementContract } from '../core/elementContract.js';
import {
  commitFiberMaterialTrial,
  createConcreteMaterial,
  createFiberMaterialState,
  createSteelBilinearMaterial,
  evaluateFiberMaterialTrial,
} from '../fiber/materialModels.js';

// Multiple-Vertical-Line-Element-Model (Vulcano/Orakcal) wall panel between two
// six-DOF nodes. Local x runs from node i to node j (wall height), the in-plane
// wall length lies along local y (planeAxis 'y', default) or local z.
//
// Kinematics are small-displacement and linear in the nodal DOFs:
//   vertical fiber k at in-plane offset y_k:  delta_k = du_x - s * y_k * dtheta
//   horizontal shear spring at height c*h:    delta_s = du_l - s * (theta_i * c*h + theta_j * (1-c)*h)
// with s = +1 for planeAxis 'y' (theta = rz, l = uy) and s = -1 for planeAxis 'z'
// (theta = ry, l = uz). Fiber and shear materials are the serializable uniaxial
// contracts from fiber/materialModels.js (stress in Pa); element forces are kN.
// Out-of-plane bending and torsion are linear elastic and uncoupled.

export const MVLEM_WALL_3D_TYPE = 'mvlem-wall-3d';
export const MVLEM_WALL_LIMITATIONS = Object.freeze([
  'MVLEM_SHEAR_FLEXURE_UNCOUPLED',
  'MVLEM_SMALL_DISPLACEMENT',
  'MVLEM_OUT_OF_PLANE_ELASTIC',
]);

const STRESS_TO_FORCE = 1 / 1000; // Pa * m2 -> kN; J -> kN*m

export function isMvlemWallDescriptor(descriptor) {
  return descriptor?.nonlinear?.formulation === 'mvlem' || record(descriptor?.nonlinear?.mvlem);
}

export function resolveMvlemWallSection(descriptor, wallSection = null) {
  if (wallSection?.version === MVLEM_WALL_SECTION_VERSION) return verifySectionContract(wallSection, descriptor);
  const spec = wallSection || descriptor?.nonlinear?.mvlem;
  if (!record(spec)) {
    throw mvlemError('MVLEM_WALL_SECTION_REQUIRED', `Element ${descriptor?.id || '(missing)'} requires an MVLEM wall section.`);
  }
  const height = positive(descriptor?.geometry?.length, 'geometry.length');
  const c = bounded(spec.c ?? spec.rotationCenter ?? 0.4, 'c', 0, 1);
  const planeAxis = spec.planeAxis ?? 'y';
  if (!['y', 'z'].includes(planeAxis)) throw mvlemError('MVLEM_PLANE_AXIS_INVALID', 'planeAxis must be "y" or "z".');
  const length = positive(spec.length ?? spec.lw, 'length');
  const thickness = positive(spec.thickness ?? spec.tw, 'thickness');
  const materials = normalizeMaterials(spec.materials);
  const fibers = normalizeFibers(spec, length, thickness, materials);
  const shear = normalizeShear(spec.shear || {}, descriptor, length, thickness);
  const outOfPlane = normalizeOutOfPlane(spec.outOfPlane || {}, descriptor, materials, fibers, shear, length, thickness);
  const core = {
    version: MVLEM_WALL_SECTION_VERSION,
    id: typeof spec.id === 'string' && spec.id.trim() ? spec.id.trim() : `MVLEM:${descriptor?.id || 'wall'}`,
    elementId: descriptor?.id || null,
    height,
    c,
    planeAxis,
    length,
    thickness,
    units: { length: 'm', stress: 'Pa', force: 'kN', moment: 'kN*m' },
    fibers,
    materials,
    shear,
    outOfPlane,
    limitations: [...MVLEM_WALL_LIMITATIONS],
  };
  return deepFreeze({ ...core, contentHash: stableHash(core) });
}

export function validateMvlemWallSection(descriptor, wallSection = null) {
  try {
    validateDescriptor(descriptor);
    const section = resolveMvlemWallSection(descriptor, wallSection);
    return { ok: true, section, issues: [] };
  } catch (error) {
    return {
      ok: false,
      section: null,
      issues: [{ code: error.code || 'MVLEM_WALL_SECTION_INVALID', elementId: descriptor?.id || null, message: error.message }],
    };
  }
}

export function createMvlemWall3dKernel(descriptor, wallSection = null) {
  validateDescriptor(descriptor);
  const section = resolveMvlemWallSection(descriptor, wallSection);
  const axes = descriptorAxes(descriptor);
  const h = section.height;
  const sign = section.planeAxis === 'y' ? 1 : -1;
  const rot = section.planeAxis === 'y' ? 5 : 4;
  const lat = section.planeAxis === 'y' ? 1 : 2;
  const shearRow = new Array(12).fill(0);
  shearRow[lat] = -1;
  shearRow[lat + 6] = 1;
  shearRow[rot] = -sign * section.c * h;
  shearRow[rot + 6] = -sign * (1 - section.c) * h;
  const fiberRows = section.fibers.map((fiber) => {
    const row = new Array(12).fill(0);
    row[0] = -1;
    row[6] = 1;
    row[rot] = sign * fiber.y;
    row[rot + 6] = -sign * fiber.y;
    return row;
  });
  const elasticLocal = elasticOutOfPlaneMatrix(section);
  const context = { descriptor, section, axes, h, sign, rot, lat, shearRow, fiberRows, elasticLocal };

  const contract = createNonlinearElementContract({
    type: MVLEM_WALL_3D_TYPE,
    stateVersion: MVLEM_WALL_3D_STATE_VERSION,
    dofCount: 12,
    evaluate(input = {}) {
      return evaluateMvlem(context, input);
    },
  });
  return Object.freeze({
    ...contract,
    version: MVLEM_WALL_3D_VERSION,
    section,
    createInitialState() {
      return initialState(section);
    },
    commitState(trialState) {
      return deepFreeze(plain(requireState(section, trialState)));
    },
    rollback(committedState) {
      return committedState == null || isEmptyRecord(committedState)
        ? initialState(section)
        : requireState(section, committedState);
    },
  });
}

function evaluateMvlem(context, input) {
  const { section, axes, h, sign, rot, lat, shearRow, fiberRows, elasticLocal } = context;
  const uGlobal = finiteVector(input.trialKinematics?.uGlobal ?? input.uGlobal, 12, 'trialKinematics.uGlobal');
  const uLocal = rotateToLocal(axes, uGlobal);
  const committed = readCommittedState(section, input.committedState);
  const fLocal = new Array(12).fill(0);
  const kLocal = zeroMatrix(12);
  const axialDeformation = uLocal[6] - uLocal[0];
  const relativeRotation = uLocal[rot + 6] - uLocal[rot];
  const fiberStates = {};
  const fiberRowsOut = [];
  let axialForce = 0;
  let inPlaneMoment = 0;
  let fiberRecoverable = 0;
  let fiberDissipated = 0;
  let fiberWork = 0;
  let yieldedFiberCount = 0;
  let crackedFiberCount = 0;
  let crushedFiberCount = 0;

  for (let index = 0; index < section.fibers.length; index += 1) {
    const fiber = section.fibers[index];
    const row = fiberRows[index];
    const material = section.materials[fiber.materialId];
    const deformation = axialDeformation - sign * fiber.y * relativeRotation;
    const strain = deformation / h;
    const trial = evaluateFiberMaterialTrial(material, committed.fibers[fiber.id] || null, strain);
    const force = trial.response.stress * fiber.area * STRESS_TO_FORCE;
    const stiffness = trial.response.tangent * fiber.area * STRESS_TO_FORCE / h;
    addScaledRow(fLocal, row, force);
    addOuter(kLocal, row, stiffness);
    axialForce += force;
    inPlaneMoment += sign * fiber.y * force;
    const volume = fiber.area * h * STRESS_TO_FORCE;
    fiberRecoverable += trial.state.energy.recoverable * volume;
    fiberDissipated += trial.state.energy.dissipated * volume;
    fiberWork += trial.state.energy.work * volume;
    const branch = trial.response.branch;
    if (strengthLimitReached(branch)) yieldedFiberCount += 1;
    if (branch.startsWith('tension-') && branch !== 'tension-elastic') crackedFiberCount += 1;
    if (branch.includes('compression-descending') || branch.includes('compression-residual')) crushedFiberCount += 1;
    fiberStates[fiber.id] = commitFiberMaterialTrial(trial);
    fiberRowsOut.push({
      id: fiber.id,
      materialId: fiber.materialId,
      y: fiber.y,
      area: fiber.area,
      deformation,
      strain,
      stress: trial.response.stress,
      tangent: trial.response.tangent,
      force,
      branch,
    });
  }

  const shearDeformation = dotRow(shearRow, uLocal);
  const shearStrain = shearDeformation / h;
  let shearForce;
  let shearStiffness;
  let shearState = null;
  let shearBranch = 'elastic';
  let shearRecoverable = 0;
  let shearDissipated = 0;
  let shearWork = 0;
  const shearVolume = section.shear.area * h * STRESS_TO_FORCE;
  if (section.shear.model === 'elastic') {
    shearForce = section.shear.G * shearStrain * section.shear.area * STRESS_TO_FORCE;
    shearStiffness = section.shear.G * section.shear.area * STRESS_TO_FORCE / h;
    shearRecoverable = 0.5 * shearForce * shearDeformation;
    shearWork = shearRecoverable;
  } else {
    const trial = evaluateFiberMaterialTrial(section.shear.material, committed.shear || null, shearStrain);
    shearForce = trial.response.stress * section.shear.area * STRESS_TO_FORCE;
    shearStiffness = trial.response.tangent * section.shear.area * STRESS_TO_FORCE / h;
    shearBranch = trial.response.branch;
    shearRecoverable = trial.state.energy.recoverable * shearVolume;
    shearDissipated = trial.state.energy.dissipated * shearVolume;
    shearWork = trial.state.energy.work * shearVolume;
    shearState = commitFiberMaterialTrial(trial);
  }
  addScaledRow(fLocal, shearRow, shearForce);
  addOuter(kLocal, shearRow, shearStiffness);
  const shearYielded = shearBranch.startsWith('plastic-');

  let elasticEnergy = 0;
  for (let i = 0; i < 12; i += 1) {
    let value = 0;
    for (let j = 0; j < 12; j += 1) {
      value += elasticLocal[i][j] * uLocal[j];
      kLocal[i][j] += elasticLocal[i][j];
    }
    fLocal[i] += value;
    elasticEnergy += 0.5 * value * uLocal[i];
  }

  const resistingForceGlobal = rotateToGlobal(axes, fLocal);
  const tangentGlobal = rotateMatrixToGlobal(axes, kLocal);
  const recoverable = fiberRecoverable + shearRecoverable + elasticEnergy;
  const dissipated = fiberDissipated + shearDissipated;
  const committedEnergy = committed.energy || zeroEnergy();
  const energy = {
    recoverable,
    dissipated,
    fiberRecoverable,
    fiberDissipated,
    fiberWork,
    shearRecoverable,
    shearDissipated,
    shearWork,
    elastic: elasticEnergy,
    dissipatedIncrement: dissipated - Number(committedEnergy.dissipated || 0),
  };
  const deformation = {
    axial: axialDeformation,
    rotation: relativeRotation,
    shear: shearDeformation,
    axialStrain: axialDeformation / h,
    curvature: relativeRotation / h,
    shearStrain,
  };
  const trialState = deepFreeze({
    version: MVLEM_WALL_3D_STATE_VERSION,
    formulation: 'mvlem',
    sectionHash: section.contentHash,
    step: committed.step + 1,
    fibers: fiberStates,
    shear: shearState,
    deformation,
    energy,
  });
  const generalizedStrain = {
    epsilon0: deformation.axialStrain,
    kappaY: section.planeAxis === 'z' ? deformation.curvature : 0,
    kappaZ: section.planeAxis === 'y' ? deformation.curvature : 0,
  };
  const sectionForce = {
    N: axialForce,
    My: section.planeAxis === 'z' ? -inPlaneMoment : 0,
    Mz: section.planeAxis === 'y' ? inPlaneMoment : 0,
  };
  const panelYieldCount = yieldedFiberCount + (shearYielded ? 1 : 0);
  const fiberCount = section.fibers.length + (section.shear.model === 'elastic' ? 0 : 1);
  return {
    version: MVLEM_WALL_3D_VERSION,
    resistingForceGlobal,
    tangentGlobal,
    Pint: resistingForceGlobal.slice(),
    Kt: tangentGlobal.map((row) => row.slice()),
    trialState,
    energies: {
      strain: recoverable,
      dissipated,
      mvlemFiberRecoverable: fiberRecoverable,
      mvlemFiberDissipated: fiberDissipated,
      mvlemShearDissipated: shearDissipated,
      mvlemWork: fiberWork + shearWork + elasticEnergy,
    },
    energy,
    globalResponse: {
      resistingForce: resistingForceGlobal.slice(),
      generalizedResistingForce: resistingForceGlobal.slice(),
    },
    localResponse: {
      formulation: 'mvlem',
      referenceAxes: [axes.x.slice(), axes.y.slice(), axes.z.slice()],
      currentAxes: [axes.x.slice(), axes.y.slice(), axes.z.slice()],
      deformation: uLocal,
      resistingForce: fLocal,
      referenceResistingForce: fLocal.slice(),
      distributedFiber: {
        sectionId: section.id,
        integrationRule: 'mvlem-single-panel',
        points: [{
          id: 'MVLEM',
          station: section.c,
          weight: h,
          generalizedStrain,
          force: sectionForce,
          energy: { recoverable, dissipated, work: fiberWork + shearWork + elasticEnergy },
          yieldedFiberCount: panelYieldCount,
          fiberCount,
        }],
      },
      mvlem: {
        sectionId: section.id,
        sectionHash: section.contentHash,
        planeAxis: section.planeAxis,
        c: section.c,
        height: h,
        deformation,
        axialForce,
        inPlaneMoment,
        fibers: fiberRowsOut,
        shear: {
          model: section.shear.model,
          deformation: shearDeformation,
          strain: shearStrain,
          force: shearForce,
          tangent: shearStiffness,
          branch: shearBranch,
          yielded: shearYielded,
        },
        energy,
      },
    },
    diagnostics: {
      formulation: 'mvlem',
      elementType: MVLEM_WALL_3D_TYPE,
      planeAxis: section.planeAxis,
      rotationCenter: section.c,
      fiberCount: section.fibers.length,
      yieldedFiberCount,
      crackedFiberCount,
      crushedFiberCount,
      shearYielded,
      distributedFiberYieldedPointCount: panelYieldCount > 0 ? 1 : 0,
      tangentLinearization: 'analytic-consistent-spring-tangent',
      tangentSymmetryError: symmetryError(kLocal),
      limitations: [...MVLEM_WALL_LIMITATIONS],
    },
  };
}

function initialState(section) {
  const fibers = {};
  for (const fiber of section.fibers) fibers[fiber.id] = createFiberMaterialState(section.materials[fiber.materialId]);
  return deepFreeze({
    version: MVLEM_WALL_3D_STATE_VERSION,
    formulation: 'mvlem',
    sectionHash: section.contentHash,
    step: 0,
    fibers,
    shear: section.shear.model === 'elastic' ? null : createFiberMaterialState(section.shear.material),
    deformation: { axial: 0, rotation: 0, shear: 0, axialStrain: 0, curvature: 0, shearStrain: 0 },
    energy: zeroEnergy(),
  });
}

function readCommittedState(section, value) {
  if (value == null || isEmptyRecord(value)) return { step: 0, fibers: {}, shear: null, energy: zeroEnergy() };
  const state = requireState(section, value);
  return {
    step: Number(state.step) || 0,
    fibers: plain(state.fibers) || {},
    shear: plain(state.shear) || null,
    energy: plain(state.energy) || zeroEnergy(),
  };
}

function requireState(section, value) {
  if (!record(value) || value.version !== MVLEM_WALL_3D_STATE_VERSION || value.formulation !== 'mvlem') {
    throw mvlemError('MVLEM_STATE_INVALID', 'MVLEM committed state has an unsupported version.');
  }
  if (value.sectionHash !== section.contentHash) {
    throw mvlemError('MVLEM_STATE_SECTION_MISMATCH', 'MVLEM committed state belongs to a different wall section.');
  }
  return value;
}

function verifySectionContract(section, descriptor) {
  const { contentHash, ...core } = section;
  if (!contentHash || stableHash(plain(core)) !== contentHash) {
    throw mvlemError('MVLEM_WALL_SECTION_HASH_MISMATCH', 'MVLEM wall section content hash does not match.');
  }
  const height = Number(descriptor?.geometry?.length);
  if (Math.abs(height - section.height) > 1e-9 * Math.max(1, height)) {
    throw mvlemError('MVLEM_WALL_SECTION_HEIGHT_MISMATCH', 'MVLEM wall section height does not match the element length.');
  }
  return section;
}

function normalizeMaterials(input) {
  if (!record(input) || !Object.keys(input).length) {
    throw mvlemError('MVLEM_MATERIALS_REQUIRED', 'MVLEM wall section requires a material map.');
  }
  const output = {};
  for (const [id, value] of Object.entries(input).sort(([a], [b]) => a.localeCompare(b))) {
    if (value?.contract === 'serializable-uniaxial-fiber-material-v1' && value.contentHash) {
      output[id] = value;
      continue;
    }
    const type = String(value?.type || '').toLowerCase();
    if (type === 'concrete') output[id] = createConcreteMaterial({ ...value, id: value.id || id });
    else if (type === 'steel' || type === 'steel-bilinear') output[id] = createSteelBilinearMaterial({ ...value, id: value.id || id });
    else throw mvlemError('MVLEM_MATERIAL_TYPE_UNSUPPORTED', `MVLEM material ${id} must be concrete, steel, or a fiber material contract.`);
  }
  return output;
}

function normalizeFibers(spec, length, thickness, materials) {
  const rows = [];
  if (Array.isArray(spec.fibers) && spec.fibers.length) {
    spec.fibers.forEach((fiber, index) => rows.push({
      id: String(fiber.id || `F${index + 1}`),
      y: finite(fiber.y, `fibers[${index}].y`),
      area: positive(fiber.area, `fibers[${index}].area`),
      materialId: String(fiber.materialId || ''),
      role: fiber.role || 'fiber',
    }));
  } else {
    const zones = Array.isArray(spec.concreteZones) && spec.concreteZones.length
      ? spec.concreteZones
      : [{ from: -length / 2, to: length / 2, materialId: spec.concreteMaterialId || 'concrete', count: spec.concreteFiberCount ?? 8 }];
    zones.forEach((zone, zoneIndex) => {
      const from = finite(zone.from, `concreteZones[${zoneIndex}].from`);
      const to = finite(zone.to, `concreteZones[${zoneIndex}].to`);
      const count = Math.trunc(Number(zone.count ?? 1));
      if (!(to > from) || !(count >= 1)) {
        throw mvlemError('MVLEM_CONCRETE_ZONE_INVALID', `concreteZones[${zoneIndex}] requires to > from and count >= 1.`);
      }
      const width = (to - from) / count;
      const zoneThickness = positive(zone.thickness ?? thickness, `concreteZones[${zoneIndex}].thickness`);
      for (let index = 0; index < count; index += 1) {
        rows.push({
          id: `${zone.id || `C${zoneIndex + 1}`}-${index + 1}`,
          y: from + (index + 0.5) * width,
          area: width * zoneThickness,
          materialId: String(zone.materialId || spec.concreteMaterialId || 'concrete'),
          role: 'concrete',
        });
      }
    });
  }
  (Array.isArray(spec.reinforcement) ? spec.reinforcement : []).forEach((bar, index) => rows.push({
    id: String(bar.id || `S${index + 1}`),
    y: finite(bar.y, `reinforcement[${index}].y`),
    area: positive(bar.area, `reinforcement[${index}].area`),
    materialId: String(bar.materialId || spec.steelMaterialId || 'steel'),
    role: 'reinforcement',
  }));
  if (!rows.length) throw mvlemError('MVLEM_FIBERS_REQUIRED', 'MVLEM wall section requires at least one vertical fiber.');
  const ids = new Set();
  const tolerance = 1e-9 * Math.max(1, length);
  for (const row of rows) {
    if (ids.has(row.id)) throw mvlemError('MVLEM_FIBER_ID_DUPLICATE', `Duplicate MVLEM fiber ${row.id}.`);
    ids.add(row.id);
    if (!materials[row.materialId]) throw mvlemError('MVLEM_FIBER_MATERIAL_MISSING', `MVLEM fiber ${row.id} references missing material ${row.materialId}.`);
    if (Math.abs(row.y) > length / 2 + tolerance) {
      throw mvlemError('MVLEM_FIBER_OUTSIDE_WALL', `MVLEM fiber ${row.id} lies outside the wall length.`);
    }
  }
  return rows;
}

function normalizeShear(spec, descriptor, length, thickness) {
  const material = descriptor?.propertySnapshot?.effectiveMaterial || descriptor?.propertySnapshot?.material || {};
  const G = positive(spec.G ?? (Number(material.G) > 0 ? Number(material.G) / STRESS_TO_FORCE : undefined), 'shear.G');
  const area = positive(spec.area ?? (5 / 6) * length * thickness, 'shear.area');
  const hasYield = spec.yieldStress != null || spec.Vy != null;
  const model = spec.model || (hasYield ? 'bilinear' : 'elastic');
  if (model === 'elastic') return { model, G, area, material: null };
  if (model !== 'bilinear') throw mvlemError('MVLEM_SHEAR_MODEL_UNSUPPORTED', 'shear.model must be "elastic" or "bilinear".');
  const yieldStress = positive(spec.yieldStress ?? Number(spec.Vy) / STRESS_TO_FORCE / area, 'shear.yieldStress');
  return {
    model,
    G,
    area,
    yieldStress,
    Vy: yieldStress * area * STRESS_TO_FORCE,
    material: createSteelBilinearMaterial({
      id: spec.materialId || 'mvlem-shear',
      E: G,
      Fy: yieldStress,
      hardeningRatio: spec.hardeningRatio ?? 0.01,
      sourceSnapshot: { role: 'mvlem-horizontal-shear-spring', stress: 'shear', strain: 'shear' },
    }),
  };
}

function normalizeOutOfPlane(spec, descriptor, materials, fibers, shear, length, thickness) {
  const material = descriptor?.propertySnapshot?.effectiveMaterial || descriptor?.propertySnapshot?.material || {};
  const concrete = fibers.find((fiber) => fiber.role === 'concrete') || fibers[0];
  const fallbackE = Number(materials[concrete.materialId]?.parameters?.E) * STRESS_TO_FORCE;
  const E = Number(material.E) > 0 ? Number(material.E) : fallbackE;
  const G = shear.G * STRESS_TO_FORCE;
  const I = length * thickness ** 3 / 12;
  const ratio = Math.min(thickness, length) / Math.max(thickness, length);
  const J = Math.max(thickness, length) * Math.min(thickness, length) ** 3 * (1 / 3 - 0.21 * ratio * (1 - ratio ** 4 / 12));
  return {
    EI: positive(spec.EI ?? E * I, 'outOfPlane.EI'),
    GJ: positive(spec.GJ ?? G * J, 'outOfPlane.GJ'),
  };
}

function elasticOutOfPlaneMatrix(section) {
  const L = section.height;
  const K = zeroMatrix(12);
  const a = section.outOfPlane.EI / L ** 3;
  const t = section.outOfPlane.GJ / L;
  K[3][3] = t; K[9][9] = t; K[3][9] = -t; K[9][3] = -t;
  // Euler-Bernoulli bending in the plane normal to the wall.
  const [u, r, sgn] = section.planeAxis === 'y' ? [2, 4, -1] : [1, 5, 1];
  const entries = [
    [u, u, 12 * a], [u, r, sgn * 6 * a * L], [u, u + 6, -12 * a], [u, r + 6, sgn * 6 * a * L],
    [r, r, 4 * a * L * L], [r, u + 6, -sgn * 6 * a * L], [r, r + 6, 2 * a * L * L],
    [u + 6, u + 6, 12 * a], [u + 6, r + 6, -sgn * 6 * a * L],
    [r + 6, r + 6, 4 * a * L * L],
  ];
  for (const [i, j, value] of entries) {
    K[i][j] = value;
    K[j][i] = value;
  }
  return K;
}

function validateDescriptor(descriptor) {
  if (!descriptor?.id || !Array.isArray(descriptor.fullDofs) || descriptor.fullDofs.length !== 12) {
    throw mvlemError('MVLEM_DESCRIPTOR_INVALID', 'MVLEM requires a two-node, twelve-DOF element descriptor.');
  }
  if ((descriptor.releases?.localDofs || []).length) {
    throw mvlemError('MVLEM_RELEASE_UNSUPPORTED', `MVLEM wall ${descriptor.id} cannot carry member end releases.`);
  }
  const offsets = descriptor.geometry?.offsets || {};
  if (offsets.vector3d === true || ['i', 'j'].some((end) => Math.abs(Number(offsets[end] || 0)) > 1e-12)) {
    throw mvlemError('MVLEM_OFFSET_UNSUPPORTED', `MVLEM wall ${descriptor.id} cannot carry rigid end offsets.`);
  }
  if ((descriptor.nonlinear?.hinges || []).length) {
    throw mvlemError('NONLINEAR_FORMULATION_CONFLICT', `Element ${descriptor.id} cannot combine concentrated hinges and MVLEM.`);
  }
  descriptorAxes(descriptor);
}

function descriptorAxes(descriptor) {
  const axes = descriptor.geometry?.axes;
  const output = {};
  for (const key of ['x', 'y', 'z']) {
    const vector = Array.from(axes?.[key] || [], Number);
    if (vector.length !== 3 || vector.some((value) => !Number.isFinite(value))) {
      throw mvlemError('MVLEM_AXES_INVALID', 'MVLEM requires finite local axes.');
    }
    output[key] = vector;
  }
  return output;
}

function rotateToLocal(axes, global) {
  const R = [axes.x, axes.y, axes.z];
  const local = new Array(12).fill(0);
  for (let block = 0; block < 12; block += 3) {
    for (let i = 0; i < 3; i += 1) {
      local[block + i] = R[i][0] * global[block] + R[i][1] * global[block + 1] + R[i][2] * global[block + 2];
    }
  }
  return local;
}

function rotateToGlobal(axes, local) {
  const R = [axes.x, axes.y, axes.z];
  const global = new Array(12).fill(0);
  for (let block = 0; block < 12; block += 3) {
    for (let j = 0; j < 3; j += 1) {
      global[block + j] = R[0][j] * local[block] + R[1][j] * local[block + 1] + R[2][j] * local[block + 2];
    }
  }
  return global;
}

function rotateMatrixToGlobal(axes, local) {
  const R = [axes.x, axes.y, axes.z];
  const temp = zeroMatrix(12);
  // temp = K_local * T, then output = T^T * temp; T is block diagonal with R.
  for (let i = 0; i < 12; i += 1) {
    for (let block = 0; block < 12; block += 3) {
      for (let j = 0; j < 3; j += 1) {
        temp[i][block + j] = local[i][block] * R[0][j] + local[i][block + 1] * R[1][j] + local[i][block + 2] * R[2][j];
      }
    }
  }
  const output = zeroMatrix(12);
  for (let block = 0; block < 12; block += 3) {
    for (let i = 0; i < 3; i += 1) {
      for (let column = 0; column < 12; column += 1) {
        output[block + i][column] = R[0][i] * temp[block][column] + R[1][i] * temp[block + 1][column] + R[2][i] * temp[block + 2][column];
      }
    }
  }
  return output;
}

function addScaledRow(target, row, factor) {
  for (let index = 0; index < 12; index += 1) if (row[index] !== 0) target[index] += row[index] * factor;
}

function addOuter(target, row, factor) {
  if (factor === 0) return;
  for (let i = 0; i < 12; i += 1) {
    if (row[i] === 0) continue;
    const scaled = factor * row[i];
    target[i][i] += scaled * row[i];
    for (let j = i + 1; j < 12; j += 1) {
      if (row[j] === 0) continue;
      const value = scaled * row[j];
      target[i][j] += value;
      target[j][i] += value;
    }
  }
}

function dotRow(row, vector) {
  let sum = 0;
  for (let index = 0; index < 12; index += 1) if (row[index] !== 0) sum += row[index] * vector[index];
  return sum;
}

function strengthLimitReached(branch) {
  const value = String(branch || '');
  return value.startsWith('plastic-') || value.includes('compression-descending') || value.includes('compression-residual');
}

function zeroEnergy() {
  return {
    recoverable: 0,
    dissipated: 0,
    fiberRecoverable: 0,
    fiberDissipated: 0,
    fiberWork: 0,
    shearRecoverable: 0,
    shearDissipated: 0,
    shearWork: 0,
    elastic: 0,
    dissipatedIncrement: 0,
  };
}

function symmetryError(matrix) {
  let error = 0;
  for (let i = 0; i < matrix.length; i += 1) {
    for (let j = i + 1; j < matrix.length; j += 1) error = Math.max(error, Math.abs(matrix[i][j] - matrix[j][i]));
  }
  return error;
}

function zeroMatrix(size) {
  return Array.from({ length: size }, () => new Array(size).fill(0));
}

function finiteVector(value, size, path) {
  const vector = Array.from(value || [], Number);
  if (vector.length !== size || vector.some((item) => !Number.isFinite(item))) {
    throw mvlemError('MVLEM_VECTOR_INVALID', `${path} must contain ${size} finite values.`);
  }
  return vector;
}

function finite(value, path) {
  const number = Number(value);
  if (value == null || !Number.isFinite(number)) throw mvlemError('MVLEM_VALUE_INVALID', `${path} must be finite.`);
  return number;
}

function positive(value, path) {
  const number = Number(value);
  if (value == null || !Number.isFinite(number) || !(number > 0)) throw mvlemError('MVLEM_VALUE_INVALID', `${path} must be positive.`);
  return number;
}

function bounded(value, path, minimum, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < minimum || number > maximum) {
    throw mvlemError('MVLEM_VALUE_INVALID', `${path} must be in [${minimum}, ${maximum}].`);
  }
  return number;
}

function record(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isEmptyRecord(value) {
  return record(value) && Object.keys(value).length === 0;
}

// Copies through read-only proxies (the batch evaluator may wrap committed state)
// without relying on structuredClone, which rejects Proxy objects.
function plain(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plain);
  const output = {};
  for (const key of Object.keys(value)) output[key] = plain(value[key]);
  return output;
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function mvlemError(code, message) {
  const error = new Error(message);
  error.name = 'MvlemWall3dError';
  error.code = code;
  return error;
}
