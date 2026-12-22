import { matMul, matTrans } from './linear3dElement.js';
import { resolveMemberShearDeformationSetting, TIMOSHENKO_KG_LIMITATION_CODE } from './timoshenko.js';
import { TIMOSHENKO_CONSISTENT_KG } from '../core/shearDeformation.js';

export const GEOMETRIC_STIFFNESS_VERSION = 'p25-geometric-stiffness-coupled-axial-v3';
export { TIMOSHENKO_CONSISTENT_KG };

export function localTangentGeometricStiffness12(axialForceTensionPositive = 0, L = 0, timoshenko = null) {
  return localGeometricBlock(Number(axialForceTensionPositive) || 0, L, timoshenko);
}

export function localCompressionGeometricStiffness12(compressionPositive = 0, L = 0, timoshenko = null) {
  return localGeometricBlock(Math.max(0, Number(compressionPositive) || 0), L, timoshenko);
}

const positive = x => Number.isFinite(x) && x > 0;
const fallbackArea = '0.9A-engineering-fallback';

// The catalog can fill absent areas from the actual section geometry or
// fall back to a generic fraction of A. Only the latter lacks a shape basis.
function hasShearAreas(section, custom = {}) {
  const provenance = section?.shearAreaProvenance;
  const method = section?.propertyProvenance?.shearAreaMethod;
  const explicitY = custom?.Ay ?? custom?.As_y ?? custom?.AsY;
  const explicitZ = custom?.Az ?? custom?.As_z ?? custom?.AsZ;
  return (explicitY != null ? positive(Number(explicitY))
    : provenance?.methodY !== fallbackArea && method !== fallbackArea)
    && (explicitZ != null ? positive(Number(explicitZ))
      : provenance?.methodZ !== fallbackArea && method !== fallbackArea);
}

// Check all requested members BEFORE filtering tension or zero preload. Missing
// input must not change the basis from one combination or load step to another.
export function validateElasticGeometricStiffness(model = {}, assembly = {}) {
  const settings = model.analysisSettings || {};
  if (!Object.hasOwn(settings, 'elasticGeometricStiffness')) return { ok: true, enabled: false };
  if (settings.elasticGeometricStiffness !== TIMOSHENKO_CONSISTENT_KG) {
    return { ok: false, reason: 'ELASTIC_GEOMETRIC_STIFFNESS_UNSUPPORTED' };
  }
  for (const member of model.members || []) {
    const md = assembly.memData?.[member.id];
    const fail = reason => ({ ok: false, reason, memberId: member.id });
    if (!md) return fail('TIMOSHENKO_KG_MEMBER_MISSING');
    if (memberBehavior(member) === 'truss') continue;
    const setting = resolveMemberShearDeformationSetting(model, member);
    const t = md.timoshenko;
    if (!setting.valid || t?.settingValid === false || t?.requested !== setting.requested) {
      return fail('TIMOSHENKO_KG_SETTING_INVALID');
    }
    if (!setting.requested) {
      if (t.enabled) return fail('TIMOSHENKO_KG_SETTING_INVALID');
      continue;
    }
    if (md.taper) return fail('TIMOSHENKO_KG_TAPER_UNSUPPORTED');
    if (md.foundation?.active) return fail('TIMOSHENKO_KG_FOUNDATION_UNSUPPORTED');
    if (!positive(t.shearAreaY) || !positive(t.shearAreaZ) || t.missingShearAreas?.length
      || !hasShearAreas(md.section, member.customProps)) {
      return fail('TIMOSHENKO_KG_SHEAR_AREA_REQUIRED');
    }
    const { E, G } = md.material || {};
    const { Iy, Iz } = md.section || {};
    const L = md.ax?.L;
    if (t.enabled !== true || ![L, E, G, Iy, Iz, t.phiY, t.phiZ].every(positive)
      || !(Math.abs(t.phiY / (12 * E * Iy / (G * t.shearAreaZ * L ** 2)) - 1) <= 1e-12)
      || !(Math.abs(t.phiZ / (12 * E * Iz / (G * t.shearAreaY * L ** 2)) - 1) <= 1e-12)) {
      return fail('TIMOSHENKO_KG_COEFFICIENT_INVALID');
    }
  }
  return { ok: true, enabled: true };
}

export function assembleGlobalGeometricStiffness(model = {}, assembly = {}, options = {}) {
  const policy = validateElasticGeometricStiffness(model, assembly);
  if (!policy.ok) return policy;
  const ndof = assembly.ndof || assembly.K?.length || 0;
  const KG = Array.from({ length: ndof }, () => new Array(ndof).fill(0));
  const rows = [];
  const memberData = {};
  const mode = options.mode || 'tangent';
  const includeTension = options.includeTension !== false;
  for (const member of model.members || []) {
    const md = assembly.memData?.[member.id];
    if (!md) continue;
    const axialInput = options.axialForces?.[member.id]
      ?? (mode === 'buckling' ? options.referenceAxialForces?.[member.id] : undefined);
    if (policy.enabled && axialInput !== undefined && !Number.isFinite(Number(axialInput))) {
      return {ok:false, reason:'TIMOSHENKO_KG_COEFFICIENT_INVALID', memberId:member.id};
    }
    const axial = resolveAxialForce(member, options, mode);
    if (mode === 'tangent' && axial > 0 && !includeTension) continue;
    if (mode === 'buckling' && !(axial > 0)) continue;
    const behavior = memberBehavior(member);
    const shear = policy.enabled && behavior === 'frame' && md.timoshenko.enabled ? md.timoshenko : null;
    const consistency = shear
      ? { formulation: TIMOSHENKO_CONSISTENT_KG, consistent: true, limitationCode: null }
      : md.timoshenko?.geometricStiffness || null;
    const local = behavior === 'truss'
      ? localTrussGeometricStiffness12(axial, md.ax.L)
      : mode === 'buckling'
        ? localCompressionGeometricStiffness12(axial, md.ax.L, shear)
        : localTangentGeometricStiffness12(axial, md.ax.L, shear);
    const global = matMul(matTrans(md.T), matMul(local, md.T));
    for (let i = 0; i < 12; i += 1) {
      for (let j = 0; j < 12; j += 1) KG[md.dof[i]][md.dof[j]] += global[i][j];
    }
    const partialFixity = md.partialFixity?.enabled ? {
      method: 'uncondensed-prismatic-geometric-stiffness',
      elasticStiffnessCondensed: md.partialFixityApplication?.applied === true,
      geometricStiffnessCondensed: false,
      limitationCode: 'PARTIAL_FIXITY_PRISMATIC_KG_APPROXIMATION',
    } : null;
    rows.push({
      memberId: member.id,
      mode,
      axialForce: axial,
      signConvention: mode === 'buckling' ? 'compression-positive' : 'tension-positive',
      behavior,
      length: md.ax.L,
      applied: true,
      elasticFormulation: md.timoshenko?.formulation || 'euler-bernoulli',
      consistency,
      partialFixity,
      taper: md.taper ? {
        version: md.taper.version,
        profile: md.taper.profile,
        gaussPoints: md.taper.gaussPoints,
        hash: md.taper.hash,
      } : null,
    });
    memberData[member.id] = {
      memberId: member.id,
      axialForce: axial,
      behavior,
      local,
      global,
      dof: md.dof,
      timoshenko: shear ? {
        ...shear, geometricStiffness: consistency,
        limitations: (shear.limitations || []).filter(code => code !== TIMOSHENKO_KG_LIMITATION_CODE),
      } : md.timoshenko || null,
      partialFixity,
      taper: md.taper || null,
    };
  }
  return {
    version: GEOMETRIC_STIFFNESS_VERSION,
    mode,
    signConvention: mode === 'buckling' ? 'compression-positive' : 'tension-positive',
    KG,
    rows,
    memberData,
    summary: {
      ...(policy.enabled ? {
        elasticGeometricStiffness: TIMOSHENKO_CONSISTENT_KG,
        timoshenkoConsistentCount: rows.filter(row => row.consistency?.formulation === TIMOSHENKO_CONSISTENT_KG).length,
      } : {}),
      memberCount: rows.length,
      compressionMemberCount: rows.filter((row) => row.mode === 'buckling' || row.axialForce < 0).length,
      tensionMemberCount: rows.filter((row) => row.mode === 'tangent' && row.axialForce > 0).length,
      maxAbsAxialForce: Math.max(0, ...rows.map((row) => Math.abs(row.axialForce))),
      timoshenkoApproximationCount: rows.filter((row) => row.consistency?.consistent === false).length,
      partialFixityApproximationCount: rows.filter((row) => row.partialFixity != null).length,
      limitationCodes: [...new Set(rows.flatMap((row) => [
        row.consistency?.limitationCode,
        row.partialFixity?.limitationCode,
      ]).filter(Boolean))],
    },
  };
}

function localTrussGeometricStiffness12(axialCoefficient, L) {
  const length = Number(L) || 0;
  const k = Array.from({ length: 12 }, () => new Array(12).fill(0));
  if (!(length > 0)) return k;
  const coefficient = (Number(axialCoefficient) || 0) / length;
  for (const [i, j] of [[1, 7], [2, 8]]) {
    k[i][i] += coefficient;
    k[i][j] -= coefficient;
    k[j][i] -= coefficient;
    k[j][j] += coefficient;
  }
  return k;
}

function memberBehavior(member = {}) {
  const value = member.behavior || member.type;
  return ['truss', 'tensionOnly', 'compressionOnly'].includes(value) ? 'truss' : 'frame';
}

export function axialForcesFromDisplacements(assembly = {}, displacement = [], options = {}) {
  const rows = {};
  const fixedEndScale = Number.isFinite(Number(options.fixedEndScale))
    ? Number(options.fixedEndScale)
    : 1;
  for (const [memberId, md] of Object.entries(assembly.memData || {})) {
    const global = md.dof.map((dof) => Number(displacement[dof]) || 0);
    const local = matMul(md.T, global.map((value) => [value])).map((row) => row[0]);
    const axialStiffness = Number(md.kl?.[0]?.[0])
      || ((Number(md.material?.E) || 0) * (Number(md.section?.A) || 0)) / Number(md.ax.L || 1);
    // Average work-conjugate end axial forces from the complete local matrix.
    // EA/L times extension omits axial-bending coupling and offset terms.
    const completeRows=md.kl?.[0]?.length===12&&md.kl?.[6]?.length===12;
    const displacementForce = md.ax.L > 0
      ? completeRows
        ? local.reduce((sum,value,j)=>sum+(md.kl[6][j]-md.kl[0][j])*value/2,0)
        : axialStiffness * ((local[6] || 0) - (local[0] || 0))
      : 0;
    const fixedEndForce = options.includeFixedEnd === false
      ? 0
      : fixedEndAxialForce(md.f0) * fixedEndScale;
    rows[memberId] = displacementForce + fixedEndForce;
  }
  return rows;
}

export function fixedEndAxialForce(fixedEndForces = []) {
  const start = Number(fixedEndForces?.[0]) || 0;
  const finish = Number(fixedEndForces?.[6]) || 0;
  return (-start + finish) / 2;
}

export function averageMemberAxialForce(memberResult = {}) {
  const values = (memberResult.N || []).map((value) => Number(value)).filter(Number.isFinite);
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function resolveAxialForce(member, options, mode) {
  const explicit = options.axialForces?.[member.id];
  if (Number.isFinite(Number(explicit))) return Number(explicit);
  if (mode === 'buckling') {
    const compression = options.referenceAxialForces?.[member.id] ?? member.buckling?.referenceCompression;
    if (Number(compression) > 0) return Number(compression);
    const resultValues = options.results?.[member.id]?.N || [];
    if (resultValues.length) return Math.max(0, ...resultValues.map((value) => -Number(value || 0)));
    return 0;
  }
  const result = options.results?.[member.id];
  if (result) return averageMemberAxialForce(result);
  return 0;
}

function localGeometricBlock(axialCoefficient, L, timoshenko) {
  const length = Number(L) || 0;
  const k = Array.from({ length: 12 }, () => new Array(12).fill(0));
  if (!(length > 0)) return k;
  const c = axialCoefficient / (30 * length);
  const shear = timoshenko?.enabled === true ? timoshenko : null;
  addBlock(k, [1, 5, 7, 11], slopeBlock(length, shear ? shear.phiZ : 0, 1), c);
  addBlock(k, [2, 4, 8, 10], slopeBlock(length, shear ? shear.phiY : 0, -1), c);
  return k;
}

// Integral of d(beamShapes)/dx outer products, scaled by 30 L. The
// cross-section rotation shape is NOT the transverse displacement gradient.
// For chord slope d, mean/end half-difference rotations m,h, the gradient
// is d + (m-d)(1-6r+6r²)/(1+phi) + h(2r-1). These terms are orthogonal.
function slopeBlock(L, phi, sign) {
  if (!Number.isFinite(phi) || phi < 0) throw new RangeError('TIMOSHENKO_KG_COEFFICIENT_INVALID');
  const z = (1 / (1 + phi)) ** 2;
  const a = 30 + 6 * z, b = sign * 3 * z * L;
  const c = (5 + 3 * z) / 2 * L ** 2, d = (3 * z - 5) / 2 * L ** 2;
  return [[a,b,-a,b], [b,c,-b,d], [-a,-b,a,-b], [b,d,-b,c]];
}

function addBlock(k, dofs, values, scale) {
  dofs.forEach((r, i) => dofs.forEach((c, j) => {
    k[r][c] += values[i][j] * scale;
  }));
}
