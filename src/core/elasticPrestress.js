import { resolveCriterion } from './analysisCriteria.js';
import { elasticGeometricSettings, resolveMemberShearDeformationSetting, TIMOSHENKO_CONSISTENT_KG } from './shearDeformation.js';
import { stableHash } from './stableHash.js';

export const GRAVITY_TANGENT_VERSION = 'elastic-gravity-tangent-v1';
export const PRESTRESS_RSA_BLOCKER = 'PRESTRESS_RSA_MEMBER_RECOVERY_UNVERIFIED';
const approximation = 'TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED';
const policy = 'elasticGeometricStiffness';
const present = (obj, key) => obj != null && Object.hasOwn(obj, key);

// A selected policy can have zero participating shear-flexible elements.
// Never label an excluded tensile member or a truss as a Timoshenko row.
export function geometricBasis(model, geometric, active) {
  const settings = elasticGeometricSettings(model);
  const selected = present(settings,policy);
  const count = geometric?.timoshenkoConsistentCount;
  const codes = geometric?.limitationCodes;
  if (!Array.isArray(codes) || !Number.isSafeInteger(geometric.timoshenkoApproximationCount)
    || geometric.timoshenkoApproximationCount < 0 || geometric.timoshenkoApproximationCount > active.size
    || codes.includes(approximation) !== (geometric.timoshenkoApproximationCount > 0)
    || present(geometric,policy) !== selected || present(geometric,'timoshenkoConsistentCount') !== selected) return null;
  if (selected) {
    if (settings[policy] !== TIMOSHENKO_CONSISTENT_KG || geometric[policy] !== settings[policy]
      || geometric.timoshenkoApproximationCount || !Number.isSafeInteger(count)) return null;
    let expected = 0, known = 0;
    for (const member of model.members) {
      if (!active.has(member.id)) continue;
      known++;
      if (['truss','tensionOnly','compressionOnly'].includes(member.behavior || member.type)) continue;
      const shear = resolveMemberShearDeformationSetting(model,member);
      if (!shear.valid) return null;
      if (shear.requested) expected++;
    }
    // Expanded solver members can be absent from the unexpanded project.
    if (count < expected || count > expected + active.size - known) return null;
  }
  return {
    ...settings,
    ...(selected ? {timoshenkoConsistentCount:count} : {}),
    geometricStiffnessFormulation:count > 0 ? TIMOSHENKO_CONSISTENT_KG : 'euler-bernoulli-small-displacement',
    geometricMemberCount:active.size,
    timoshenkoApproximationCount:geometric.timoshenkoApproximationCount,
  };
}

// Check a retained Direct success before using it for a result, envelope or
// new gravity tangent. Excluding a tensile member removes its geometric term
// only. Its axial force remains part of the equilibrium solution.
function forceActivity(direct, includeTension) {
  const ids = direct?.analysisDomain?.elementIds;
  const forces = direct?.result?.axialForces;
  const inactive = direct?.result?.unilateral?.inactiveMemberIds ?? [];
  if (!Array.isArray(ids) || !Array.isArray(inactive) || !forces
    || Object.keys(forces).length !== ids.length || new Set(ids).size !== ids.length) return null;
  const excluded = new Set(inactive);
  if (excluded.size !== inactive.length || inactive.some(id => !present(forces,id) || forces[id] !== 0)) return null;
  const active = new Set();
  let compression = 0, tension = 0, maximum = 0;
  for (const id of ids) {
    const axial = forces[id];
    if (!present(forces,id) || !Number.isFinite(axial)) return null;
    if (excluded.has(id) || (axial > 0 && !includeTension)) continue;
    active.add(id);
    if (axial < 0) compression++;
    if (axial > 0) tension++;
    maximum = Math.max(maximum,Math.abs(axial));
  }
  return { active, compression, tension, maximum };
}

function matchingIteration(row, tangent) {
  return row && row[policy] === tangent[policy]
    && row.geometricMemberCount === tangent.geometricMemberCount
    && row.compressionMemberCount === tangent.compressionMemberCount
    && row.maxAbsAxialForce === tangent.maxAbsAxialForce
    && Array.isArray(row.limitationCodes) && Array.isArray(tangent.limitationCodes)
    && row.limitationCodes.length === tangent.limitationCodes.length
    && row.limitationCodes.every((code,i)=>code === tangent.limitationCodes[i]);
}

export function needsGeometricReanalysis(model, entry) {
  const settings = elasticGeometricSettings(model);
  const selected = present(settings,policy);
  const row = entry?.result, control = row?.pDelta, tangent = entry?.tangent;
  const includeTension = resolveCriterion(model ?? {}, 'pdelta.includeTensionKg', true) !== false;
  const criteria = [entry?.criteria,entry?.convergence?.criteria,row?.convergence?.criteria,control?.convergence?.criteria];
  const traces = [entry?.stability?.critical,row?.stability?.critical,control?.stability?.critical];
  if (includeTension) {
    // Older default calculations did not record an explicit marker.
    if (criteria.some(item => item?.includeTensionKg === false)
      || traces.some(trace => trace?.includeTensionKg === false)) return true;
  } else {
    if (criteria.some(item => item?.includeTensionKg !== false)) return true;
    if (!row?.unilateral?.enabled) {
      // Older stability searches retained tension even when it had been
      // excluded from the actual tangent. This changes mixed-force brackets.
      for (const trace of traces) {
        const reference = Object.values(trace?.referenceAxialForces || {});
        if (!reference.length || reference.some(force => !Number.isFinite(force))) return true;
        if (reference.some(force => force > 0) && reference.some(force => force < 0)
          && trace?.includeTensionKg !== false) return true;
      }
    }
  }
  const latest = list => Array.isArray(list) ? list.at(-1) : null;
  const lastStep = latest(latest(entry?.steps)?.iterations);
  const iterations = [lastStep?.tangent,latest(entry?.iterations)?.tangent];
  if (!selected) {
    return [control,tangent,...iterations].some(item => present(item,policy))
      || present(tangent,'timoshenkoConsistentCount');
  }
  const activity = forceActivity(entry,includeTension);
  if (!activity || !Array.isArray(model?.members) || !tangent || !control) return true;
  const { active, compression, tension, maximum } = activity;
  return settings[policy] !== TIMOSHENKO_CONSISTENT_KG || control[policy] !== settings[policy]
    || criteria.some(item => item?.includeTensionKg !== includeTension)
    || lastStep?.lambda !== 1 || lastStep?.status !== 'converged'
    || !iterations.every(item => matchingIteration(item,tangent))
    || tangent.geometricMemberCount !== active.size || tangent.compressionMemberCount !== compression
    || tangent.tensionMemberCount !== tension || tangent.maxAbsAxialForce !== maximum
    || !geometricBasis(model,tangent,active) || !Array.isArray(control.limitationCodes)
    || control.limitationCodes.includes(approximation);
}

// Check the solved (tension-positive) force map, not just its extrema.
// Both paths use the same model criterion and the same last Direct iteration.
export function gravityTangentBasis(model, gravityCombinationId, loadHash, direct, tangent) {
  const ids = direct?.analysisDomain?.elementIds;
  const forces = direct?.result?.axialForces;
  const includeTensionKg = resolveCriterion(model,'pdelta.includeTensionKg',true) !== false;
  const pd = direct?.result?.pDelta;
  const c = direct?.convergence;
  const final = direct?.steps?.at(-1)?.iterations?.at(-1);
  const last = final?.tangent;
  if (direct.unilateral || direct.result?.unilateral || direct.compatibility?.unilateralMemberIds?.length
    || !tangent || !last || final.lambda !== 1 || final.status !== 'converged'
    || !Array.isArray(direct.compatibility?.limitationCodes) || !Array.isArray(tangent.limitationCodes)
    || [direct.criteria,c?.criteria,pd?.convergence?.criteria,direct.result.convergence?.criteria]
      .some(criteria => criteria?.includeTensionKg !== includeTensionKg)) return null;
  const activity = forceActivity(direct,includeTensionKg);
  if (!activity) return null;
  const { active, compression, tension, maximum } = activity;
  const geometry = geometricBasis(model,tangent,active);
  // Older critical-load searches included tension even when Direct excluded
  // it. That can change the stability bracket for a mixed-force frame.
  if (!includeTensionKg && compression && active.size < ids.length &&
    [direct.stability,direct.result.stability,pd?.stability].some(state => state?.critical?.includeTensionKg !== false)) return null;
  if (!geometry || compression !== tangent.compressionMemberCount || tension !== tangent.tensionMemberCount
    || maximum !== tangent.maxAbsAxialForce || active.size !== tangent.geometricMemberCount
    || ![last,direct.iterations?.at(-1)?.tangent].every(row => matchingIteration(row,tangent))
    || [last,direct.iterations?.at(-1)?.tangent,pd,direct.tangent].some(row =>
      present(row,policy) !== present(geometry,policy) || row?.[policy] !== geometry[policy])
    || (present(geometry,policy) && stableHash(direct.tangent) !== stableHash(tangent))) return null;
  const limitationCodes = [...new Set([...direct.compatibility.limitationCodes,...tangent.limitationCodes])];
  if (geometry[policy] && limitationCodes.includes(approximation)) return null;
  return {
    version:GRAVITY_TANGENT_VERSION, gravityCombinationId, loadHash, axialForceHash:stableHash(forces),
    includeTensionKg, excludedTensionMemberCount:ids.length-active.size,
    compressionMemberCount:compression, tensionMemberCount:tension, ...geometry, limitationCodes,
  };
}
