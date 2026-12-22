import { materialOf, sectionOf } from '../../core/catalogs.js';
import { condenseTangentConnections } from './connectionCondensation.js';
import { applyStabilityCorrections, connectionStabilityCorrections } from './beamColumnStability.js';
import { assembleStiffness3D } from '../linear3dAssembly.js';
import { isUnilateral } from '../elastic/unilateral.js';
import { resolveRigidDiaphragms } from '../../core/diaphragmGroups.js';
import { directDiaphragmIssues } from './constraintContext.js';
import { rigidConstraintHash } from '../../core/rigidDiaphragmValidation.js';
import { buildConstraintSystem, reduceConstraintMatrix } from '../domain/constraintSystem.js';
import {
  GEOMETRIC_STIFFNESS_VERSION,
  assembleGlobalGeometricStiffness,
  averageMemberAxialForce,
} from '../geometricStiffness.js';

export const PDELTA_TANGENT_STIFFNESS_VERSION = 'p6-m5-pdelta-tangent-stiffness-v1';

// FEM stiffness, pressure and section recovery must all participate in the
// same solve. Never use the tiny connectivity members as a shell substitute.
export function directShellIssue(model = {}, assembly) {
  const shells = [...(model.shells || []), ...(model.slabs || []).filter(slab => slab?.type === 'shell')];
  const fem = shells.filter(shell => (shell?.formulation ?? 'equivalent') !== 'equivalent');
  if (fem.length || assembly?.shellData?.length || (model.members || []).some(m => m.source === 'shellFemConnectivity')) {
    return { code: 'DIRECT_PDELTA_SHELL_FEM_UNSUPPORTED',
      message: 'Direct P-Delta requires shell geometric stiffness and pressure recovery for FEM shells.',
      shellIds: fem.map(shell => shell.id) };
  }
  if (shells.length && !shells.every(shell => (model.members || [])
    .some(m => m.source === 'shellFrameAssembly' && m.shellId === shell.id))) {
    return { code: 'DIRECT_PDELTA_SHELL_EXPANSION_REQUIRED',
      message: 'Equivalent shells must be expanded to frame links before assembling a standalone tangent.' };
  }
  return null;
}

function assembleDirectElastic(model, members) {
  return assembleStiffness3D(model.nodes || [], members, {
    model, includePrescribedDofs: true,
    mat: (id) => materialOf(model, id),
    sec: (id) => sectionOf(model, id),
  });
}

// Reassemble on a change of activity, avoiding catastrophic cancellation
// from subtracting a stiff released brace from the full elastic matrix.
// Retain the original reference DOFs for every tangent stability test.
export function activeTrussSystem(model, inactiveMemberIds) {
  if (!inactiveMemberIds.size) return { ok: true, inactiveMemberIds, members: model.members };
  const members = model.members.filter(member => !inactiveMemberIds.has(member.id));
  const active = assembleDirectElastic(model, members);
  if (!active.ok) return { ok: false, reason: active.reason };
  return { ok: true, inactiveMemberIds, members, K: active.K };
}

export function buildPDeltaTangentStiffness(model = {}, options = {}) {
  const diaphragmIssues = directDiaphragmIssues(model);
  if (diaphragmIssues.length) {
    const reason = diaphragmIssues[0].code;
    return {
      version: PDELTA_TANGENT_STIFFNESS_VERSION, ok: false, reason, diaphragmIssues,
      method: 'geometric-stiffness-second-order-direct',
      designEligibility: { eligible: false, status: 'blocked', reason },
    };
  }
  const { activeSet } = options;
  if (!activeSet && (model.members || []).some(isUnilateral)) return {
    version: PDELTA_TANGENT_STIFFNESS_VERSION, ok: false, reason: 'DIRECT_PDELTA_ACTIVE_SET_REQUIRED',
    method: 'geometric-stiffness-second-order-direct',
    designEligibility: { eligible: false, status: 'blocked', reason: 'DIRECT_PDELTA_ACTIVE_SET_REQUIRED' },
  };
  const shellIssue = directShellIssue(model, options.assembly);
  if (shellIssue) return {
    version: PDELTA_TANGENT_STIFFNESS_VERSION, ok: false, reason: shellIssue.code,
    method: 'geometric-stiffness-second-order-direct', ...shellIssue,
    designEligibility: { eligible: false, status: 'blocked', reason: shellIssue.code },
  };
  const assembly = options.assembly || assembleDirectElastic(model, model.members || []);
  if (!assembly.ok) {
    return {
      version: PDELTA_TANGENT_STIFFNESS_VERSION,
      ok: false,
      reason: assembly.reason || 'ASSEMBLY_FAILED',
      method: 'geometric-stiffness-second-order-direct',
      assembly,
    };
  }
  const releaseMemberIds = Object.entries(assembly.memData || {})
    .filter(([, data]) => data.rel?.length)
    .map(([memberId]) => memberId);
  const partialFixityRows = Object.entries(assembly.memData || {})
    .filter(([, data]) => data.partialFixity?.enabled)
    .map(([memberId, data]) => ({ memberId, entries: data.partialFixity.entries || [] }));
  const releaseLimitMemberIds = partialFixityRows
    .filter((row) => row.entries.some((entry) => Number(entry.stiffness) === 0))
    .map((row) => row.memberId);
  const axialForces = options.axialForces || axialForcesFromResults(options.results || {});
  const geometricModel = activeSet ? { ...model, members: activeSet.members } : model;
  const geometric = assembleGlobalGeometricStiffness(geometricModel, assembly, {
    mode: 'tangent',
    axialForces,
    includeTension: options.includeTensionKg !== false,
  });
  if (geometric.ok === false) return {
    version: PDELTA_TANGENT_STIFFNESS_VERSION, ...geometric,
    method: 'geometric-stiffness-second-order-direct',
    designEligibility: { eligible: false, status: 'blocked', reason: geometric.reason },
  };
  const connectionIds = [...new Set([...releaseMemberIds, ...partialFixityRows.map(row => row.memberId)])];
  const connections = connectionIds.length
    ? condenseTangentConnections(assembly, geometric, connectionIds, options.stabilityTolerance)
    : null;
  // A fixed-fixed segment has no released face DOF, but can still buckle
  // between its nodes. Use the continuous stability check on that path too.
  const stability = connections?.stability || (!connections && geometric.summary.timoshenkoConsistentCount > 0
    ? connectionStabilityCorrections(assembly, geometric, Object.create(null), null, options.stabilityTolerance)
    : null);
  const failure = connections?.ok === false ? connections : stability?.ok === false ? stability : null;
  if (failure) return {
    version: PDELTA_TANGENT_STIFFNESS_VERSION,
    ...failure, assembly, reason: failure.reason, releaseMemberIds, releaseLimitMemberIds,
    method: 'geometric-stiffness-second-order-direct',
    designEligibility: { eligible: false, status: 'blocked', reason: failure.reason },
  };
  const Kt = addMatrices(activeSet?.K || assembly.K, geometric.KG);
  const groups = resolveRigidDiaphragms(model, model.nodes || []);
  const constraint = options.constraint || ((model.constraints || []).length || groups.length
    ? buildConstraintSystem(model.nodes || [], groups, { constraints: model.constraints })
    : null);
  if (constraint && !constraint.ok) {
    return { version: PDELTA_TANGENT_STIFFNESS_VERSION, ok: false, reason: constraint.reason, assembly, constraint };
  }
  if (options.constraint && (groups.length || constraint.diaphragmCount) &&
      constraint.rigidConstraintHash !== rigidConstraintHash(model.nodes, groups)) {
    const reason = 'DIRECT_DIAPHRAGM_DOMAIN_MISMATCH';
    return { version: PDELTA_TANGENT_STIFFNESS_VERSION, ok: false, reason,
      designEligibility: { eligible: false, status: 'blocked', reason } };
  }
  const constrainedKt = constraint ? reduceConstraintMatrix(constraint, Kt) : null;
  const checked = applyStabilityCorrections(Kt, stability);
  const stabilityKt = constraint && checked ? reduceConstraintMatrix(constraint, checked) : checked;
  const limitationCodes = Array.from(new Set(geometric.summary.limitationCodes || []));
  if (activeSet) limitationCodes.push('UNILATERAL_ACTIVE_SET_LOAD_DEPENDENT');
  if (assembly.linkData?.length) limitationCodes.push('ELASTIC_LINK_LINEAR_STIFFNESS_ONLY');
  if (stability?.approximatedMemberIds.length) limitationCodes.push('CONNECTION_STABILITY_MESH_REFINEMENT_REQUIRED');
  return {
    version: PDELTA_TANGENT_STIFFNESS_VERSION,
    ok: true,
    method: 'geometric-stiffness-second-order-direct',
    signConvention: 'tension-positive; compression axial force is negative and reduces tangent stiffness',
    geometricVersion: GEOMETRIC_STIFFNESS_VERSION,
    assembly,
    axialForces,
    ...(activeSet ? { inactiveMemberIds: [...activeSet.inactiveMemberIds].sort() } : {}),
    ...(connections ? { connections, releaseMemberIds, releaseLimitMemberIds } : {}),
    Kt,
    constrainedKt,
    ...(stabilityKt ? { stabilityKt } : {}),
    constraint,
    constrainedFreeDofs: constraint ? Array.from({ length: constraint.reducedDofCount }, (_row, index) => index) : null,
    geometric,
    summary: {
      dofCount: Kt.length,
      constrainedDofCount: constraint?.reducedDofCount || Kt.length,
      freeDofCount: assembly.free?.length || 0,
      geometricMemberCount: geometric.summary.memberCount,
      compressionMemberCount: geometric.summary.compressionMemberCount,
      tensionMemberCount: geometric.summary.tensionMemberCount,
      maxAbsAxialForce: geometric.summary.maxAbsAxialForce,
      timoshenkoApproximationCount: geometric.summary.timoshenkoApproximationCount,
      ...(geometric.summary.elasticGeometricStiffness ? {
        elasticGeometricStiffness: geometric.summary.elasticGeometricStiffness,
        timoshenkoConsistentCount: geometric.summary.timoshenkoConsistentCount,
      } : {}),
      ...(connections ? { connectionCondensation: connections.version, condensedMemberIds: connectionIds } : {}),
      ...(stability ? { stabilityBasis: stability.basis,
        approximateStabilityMemberIds: stability.approximatedMemberIds } : {}),
      partialFixityApproximationCount: geometric.summary.partialFixityApproximationCount,
      partialFixityMemberIds: partialFixityRows.map((row) => row.memberId),
      limitationCodes,
    },
    designEligibility: {
      eligible: true,
      status: limitationCodes.length ? 'qualified-with-limitation' : 'qualified',
      limitationCodes,
    },
  };
}

function axialForcesFromResults(results = {}) {
  return Object.fromEntries(Object.entries(results).map(([memberId, row]) => [memberId, averageMemberAxialForce(row)]));
}

function addMatrices(a = [], b = []) {
  return a.map((row, i) => row.map((value, j) => value + (Number(b[i]?.[j]) || 0)));
}
