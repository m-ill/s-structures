import { multiplyVector, recoverMitc4PlateResult } from './shellElementMath.js';
import { recoverWallMembraneQm6 } from './wallMembraneQm6.js';

const UNITS = Object.freeze({ N: 'kN/m', M: 'kN.m/m', Q: 'kN/m' });
const EMPTY = Object.freeze({ Nx: null, Ny: null, Nxy: null, Mx: null, My: null, Mxy: null, Qx: null, Qy: null });
const FORMULATIONS = { membrane: 'QM6-EAS', plate: 'MITC4', shell: 'QM6-EAS+MITC4' };

// Retain at most one signed local force vector per element and combination.
// No element stiffness, displacement operator or full integration grid is
// exposed to reports, workers or AI clients.
export function recoverElasticShellResult(element, displacement) {
  const kind = element?.formulation;
  const fail = reason => unavailable(element, reason);
  if (!element?.ok) return fail(element?.reason || 'SHELL_ELEMENT_NOT_BUILT');
  if (!Object.hasOwn(FORMULATIONS, kind) || element.elementFormulation !== FORMULATIONS[kind]) {
    return fail('SHELL_SECTION_FORMULATION_UNSUPPORTED');
  }
  if (!finiteRow(displacement, 24)) return fail('SHELL_DISPLACEMENT_VECTOR_INVALID');
  const frame = element.frame;
  if (![frame?.origin, frame?.e1, frame?.e2, frame?.normal].every(row => finiteRow(row, 3))) {
    return fail('SHELL_SECTION_AXES_INVALID');
  }
  const membrane = kind === 'shell' ? element.membrane : element;
  const plate = kind === 'shell' ? element.plate : element;
  const section = {
    status: 'AVAILABLE', reason: null, location: 'center', xi: 0, eta: 0,
    center: [...frame.origin], axes: { x: [...frame.e1], y: [...frame.e2], z: [...frame.normal] },
    units: UNITS, ...EMPTY, unavailableReasons: {},
    qualification: element.qualification?.status || 'unknown',
    qualificationReason: element.qualification?.reason || null, designTransferAllowed: false,
  };
  let membraneResult;
  if (kind !== 'plate') {
    if (!validPart(membrane, 'membrane', 8) || !finiteMatrix(membrane.internalDisplacementOperator, 4, 8)) {
      return fail('SHELL_MEMBRANE_RECOVERY_DATA_INVALID');
    }
    membraneResult = recoverWallMembraneQm6(membrane, displacement);
    if (!membraneResult.ok) return fail(membraneResult.reason);
    Object.assign(section, membraneResult.resultants);
  } else {
    section.unavailableReasons.N = 'MITC4_PLATE_NO_MEMBRANE_ACTION';
  }
  if (kind !== 'membrane') {
    if (!validPart(plate, 'plate', 12) || !Number.isFinite(plate.shearFactor)
      || !(plate.shearFactor > 0 && plate.shearFactor <= 1)) {
      return fail('SHELL_PLATE_RECOVERY_DATA_INVALID');
    }
    // Use the assembled local ordering [w, rx, ry] and the same MITC4 tying
    // points, Poisson ratio, thickness and shear factor as the element matrix.
    const local = multiplyVector(plate.transform, displacement);
    const recovered = recoverMitc4PlateResult(plate.frame.projected, local,
      plate.material.E, plate.material.nu, plate.thickness, 0, 0, plate.shearFactor);
    if (!recovered.ok) return fail(recovered.reason);
    Object.assign(section, recovered.moment, recovered.shear);
  } else {
    section.unavailableReasons.M = 'QM6_MEMBRANE_NO_BENDING';
    section.unavailableReasons.Q = 'QM6_MEMBRANE_NO_TRANSVERSE_SHEAR';
  }
  for (const key of Object.keys(EMPTY)) {
    if (!section.unavailableReasons[key[0]] && !Number.isFinite(section[key])) return fail('SHELL_RECOVERY_NONFINITE');
  }
  if (kind === 'membrane') return { ...membraneResult, elasticSection: section };
  return {
    ok: true, formulation: kind, elementFormulation: element.elementFormulation,
    displacement, pressureLoadSupported: true,
    qualification: element.qualification || null,
    designEligibility: element.designEligibility || { allowed: false, reasonCodes: ['SHELL_NUMERICAL_QUALIFICATION_REQUIRED'] },
    limitations: element.limitations || [], elasticSection: section,
  };
}

function validPart(element, kind, dofs) {
  const material = element?.material;
  return element?.ok && element.elementFormulation === FORMULATIONS[kind]
    && Number.isFinite(material?.E) && material.E > 0
    && Number.isFinite(material.nu) && material.nu >= 0 && material.nu < 0.5
    && Number.isFinite(element.thickness) && element.thickness > 0
    && Array.isArray(element.frame?.projected) && element.frame.projected.length === 4
    && !element.frame.projected.includes(undefined)
    && element.frame.projected.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    && finiteMatrix(element.transform, dofs, 24);
}

function finiteRow(row, n) {
  if ((!Array.isArray(row) && !ArrayBuffer.isView(row)) || row.length !== n) return false;
  for (let i = 0; i < n; i++) if (!Number.isFinite(row[i])) return false;
  return true;
}

function finiteMatrix(matrix, nr, nc) {
  if (!Array.isArray(matrix) || matrix.length !== nr) return false;
  for (let i = 0; i < nr; i++) if (!finiteRow(matrix[i], nc)) return false;
  return true;
}

function unavailable(element, reason) {
  const codes = new Set([...(element?.designEligibility?.reasonCodes || []), reason]);
  return {
    ok: false, reason, formulation: element?.formulation, elementFormulation: element?.elementFormulation,
    qualification: { ...element?.qualification, status: 'blocked', reason, designTransferAllowed: false },
    designEligibility: { allowed: false, reasonCodes: [...codes] },
    limitations: element?.limitations || [],
    elasticSection: {
      status: 'NOT_AVAILABLE', reason, location: 'center', axes: null, units: UNITS, ...EMPTY,
      designTransferAllowed: false,
    },
  };
}
