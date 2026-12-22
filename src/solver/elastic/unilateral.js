import { materialOf, sectionOf } from '../../core/catalogs.js';
import { memberRotationalSpringEntries } from '../../core/memberReleaseContract.js';
import { memberKinematics, resolveMemberElasticStiffness } from '../linear3dAssembly.js';
import { memberReleaseDofs } from '../linear3dElement.js';
import { effectiveSectionMaterial } from '../linear3dPost.js';

export const isUnilateral = member => ['tensionOnly', 'compressionOnly'].includes(member.behavior || member.type);

export function unilateralConfig(model) {
  const settings = model.analysisSettings || {};
  const members = (model.members || []).filter(isUnilateral);
  if (!members.length) return null;
  return {
    members,
    memberIds: (model.members || []).filter(m => !m.generated).map(m => m.id),
    tolerance: settings.unilateralTolerance ?? 1e-7,
    maxIterations: settings.unilateralMaxIterations ?? 10,
  };
}

export function unilateralIssue(config, domain) {
  if (!config) return null;
  if (!Number.isFinite(config.tolerance) || config.tolerance < 0
    || !Number.isSafeInteger(config.maxIterations) || config.maxIterations < 1) {
    return { code: 'UNILATERAL_SETTINGS_INVALID', message: 'A finite nonnegative force tolerance and positive integer iteration limit are required.' };
  }
  const unilateralIds = new Set(config.members.map(m => m.id));
  const memberLoads = domain.loads.filter(load => unilateralIds.has(load.member));
  if (memberLoads.length) return {
    code: 'UNILATERAL_MEMBER_LOAD_UNSUPPORTED', loadIds: memberLoads.map(load => load.id),
    memberIds: [...new Set(memberLoads.map(load => load.member))],
    message: 'Apply nodal loads to unilateral trusses. A member load cannot disappear when a truss becomes slack.',
  };
  const connections = config.members.filter(m => memberReleaseDofs(m).length || memberRotationalSpringEntries(m).length);
  if (connections.length) return {
    code: 'UNILATERAL_ROTATIONAL_CONNECTION_UNSUPPORTED', memberIds: connections.map(m => m.id),
    message: 'Unilateral trusses have axial stiffness only. Remove their rotational end assignments.',
  };
  return null;
}

// A slack member contributes no force. Its virtual elastic force still
// determines whether it must return to the system on the next iteration.
export function buildUnilateralTrials(config, domain) {
  const model = domain.solverModel;
  const nodes = new Map(domain.nodes.map(node => [node.id, node]));
  const rows = [];
  for (const member of config.members) {
    const { section, material } = effectiveSectionMaterial(
      id => sectionOf(model, id), id => materialOf(model, id), member);
    const kin = memberKinematics(member, nodes.get(member.n1), nodes.get(member.n2), section);
    if (!kin.ok) return kin;
    const elastic = resolveMemberElasticStiffness(model, member, section, material, kin.ax.L, {}, 'truss');
    if (!elastic.ok) return elastic;
    const coefficients = kin.T[6].map((value, j) => elastic.kl[0][0] * (value - kin.T[0][j]));
    rows.push({ member, coefficients });
  }
  return { ok: true, rows };
}

export function unilateralTrialForces(rows, disp) {
  return Object.fromEntries(rows.map(({ member, coefficients }) => {
    const d = [...(disp?.[member.n1] || []), ...(disp?.[member.n2] || [])];
    return [member.id, coefficients.reduce((sum, c, i) => sum + c * d[i], 0)];
  }));
}

export function nextUnilateralState(config, inactive, axialForces) {
  const next = new Set(inactive);
  const newlyInactive = [], newlyActive = [], trials = [];
  for (const member of config.members) {
    const memberId = member.id;
    const behavior = member.behavior || member.type;
    const axial = axialForces[memberId];
    if (!Number.isFinite(axial)) return { ok: false, reason: 'UNILATERAL_TRIAL_FORCE_INVALID', memberId };
    const admissible = behavior === 'tensionOnly' ? axial : -axial;
    if (!inactive.has(memberId) && admissible < -config.tolerance) {
      next.add(memberId);
      newlyInactive.push({ memberId, axial,
        reason: behavior === 'tensionOnly' ? 'compression-in-tension-only' : 'tension-in-compression-only' });
    } else if (inactive.has(memberId) && admissible > config.tolerance) {
      next.delete(memberId);
      newlyActive.push({ memberId, axial,
        reason: behavior === 'tensionOnly' ? 'tension-restored' : 'compression-restored' });
    }
    trials.push({ memberId, behavior, trialAxial: axial, active: !next.has(memberId) });
  }
  return {
    ok: true, next, changed: newlyInactive.length + newlyActive.length > 0,
    trace: { ...unilateralIds(config, next), newlyInactive, newlyActive, trials },
  };
}

export function unilateralIds(config, inactive) {
  return {
    activeMemberIds: config.memberIds.filter(id => !inactive.has(id)).sort(),
    inactiveMemberIds: [...inactive].sort(),
  };
}

export function unilateralTrace(config, inactive, iterations, converged) {
  return {
    version: 'p3-m11-unilateral-member-iteration',
    method: 'reversible-axial-active-set', enabled: true, converged,
    maxIterations: config.maxIterations, tolerance: config.tolerance, toleranceUnit: 'kN',
    iterationCount: iterations.length, ...unilateralIds(config, inactive), iterations,
    warning: converged ? null : 'UNILATERAL_NOT_CONVERGED',
  };
}
