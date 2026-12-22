import { cscDiagonal, cscMatVec } from '../compute/sparse/matrix.js';
import { directionalMass } from '../core/directionalMass.js';
import { recoverModalMemberForces } from '../results/rsa/memberForces.js';
import { buildFixedDofs } from '../solver/domain/supportConstraints.js';
import { grossReactionScales, recoverConstraintReactions } from '../solver/domain/constraintReactions.js';
import { memberForceAt } from '../solver/memberForceField.js';
import { matMul, matVec } from '../solver/linear3dElement.js';
import { checkCancelled, ensure } from './elasticDynamicInputs.js';
import { assembleDynamicRecovery } from './modal.js';

const MEMBER = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'];
const SUPPORT = ['rx', 'ry', 'rz', 'rmx', 'rmy', 'rmz'];
const NODE = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];
const SPRING = ['kx', 'ky', 'kz', 'krx', 'kry', 'krz'];
const EQUILIBRIUM_TOLERANCE = 1e-7;

export const PACKET_UNITS = Object.freeze({
  length: 'm', displacement: 'm', angle: 'rad', mass: 't', force: 'kN',
  moment: 'kN.m', time: 's', period: 's', acceleration: 'm/s2',
});

export function prepareRecovery(model, options) {
  const context = assembleDynamicRecovery(model, {
    massSource: options.massSource, modalModeCount: options.modalModeCount, signal: options.signal,
    // Unit-amplitude mode shapes can magnify a small eigensolver residual
    // when a diaphragm's resultant is nearly zero. Refine the eigenpairs
    // before recovering reactions, keeping the constraint tolerance intact.
    modalResidualTolerance: 2e-12, modalEigenTolerance: 1e-15,
  });
  const { result, system, constraintDomain } = context;
  checkCancelled(options.signal);
  ensure(result.ok && !result.designBlocked && result.modes?.length,
    result.reason || result.designBlockReason || 'DYNAMIC_MODES_UNAVAILABLE', result.detail);
  ensure(result.mass.massSource?.ignored?.length === 0 || !result.mass.massSource,
    'DYNAMIC_MASS_INPUT_IGNORED', result.mass.massSource?.review?.ignoredReasons);
  ensure(context.mass.every((m) => Number.isFinite(m) && m >= 0), 'DYNAMIC_MASS_VECTOR_INVALID');
  ensure(!Object.values(system.memData).some((md) => md.foundation?.active), 'DYNAMIC_DISTRIBUTED_FOUNDATION_UNSUPPORTED');
  ensure(!Object.values(system.memData).some((md) => md.f0?.some((v) => v !== 0)), 'DYNAMIC_INITIAL_FORCE_UNSUPPORTED');
  ensure(!constraintDomain.massAudit || constraintDomain.massAudit.passed, 'DYNAMIC_MASS_AUDIT_FAILED');
  const nodes = context.model.nodes;
  const fixed = buildFixedDofs(nodes);
  const supportedFloors = (model.diaphragms || []).filter((d) => (d.type || 'rigid') === 'rigid');
  ensure(supportedFloors.length === context.rigidGroups.length, 'DYNAMIC_DIAPHRAGM_NOT_ASSEMBLED');
  const assigned = new Set();
  for (const group of context.rigidGroups) {
    const elevation = nodes[system.idx[group.nodeIds[0]]].z;
    for (const id of group.nodeIds) {
      ensure(!assigned.has(id), 'DYNAMIC_DIAPHRAGM_OVERLAP', id);
      ensure(Math.abs(nodes[system.idx[id]].z - elevation) <= 1e-8, 'DYNAMIC_DIAPHRAGM_NONHORIZONTAL', group.id);
      assigned.add(id);
    }
  }
  const artificial = new Set([...(system.rotationStabilization?.affectedDofs || []),
    ...Array.from(system.fixedDofs).filter((i) => !fixed.has(i))]);
  for (const dof of artificial) ensure(context.mass[dof] === 0,
    'DYNAMIC_MASS_ON_UNSTIFFENED_DOF', {nodeId:nodes[Math.floor(dof/6)]?.id,component:NODE[dof%6]});
  if (constraintDomain.isolatedCoordinates?.length) {
    const diagonal = cscDiagonal(constraintDomain.massMatrix);
    for (const i of constraintDomain.isolatedCoordinates) ensure(diagonal[i] === 0, 'DYNAMIC_MASS_ON_UNSTIFFENED_DOF',
      {coordinate:constraintDomain.map.columnKeys[i]});
  }
  const supports = nodes.map((node, i) => ({ node, start: i * 6 })).filter(({ node }) => node.support);
  const members = new Map(context.model.members.map((m) => [m.id, m]));
  const selected = options.memberIds.map((id) => members.get(id));
  ensure(selected.every((m) => m && system.memData[m.id]), 'DYNAMIC_MEMBER_NOT_ASSEMBLED');
  const recoveryContext = selected.length ? context.memberContext(selected) : null;
  ensure(!recoveryContext?.blockers?.length, recoveryContext?.blockers?.[0]?.code || 'DYNAMIC_MEMBER_RECOVERY_UNAVAILABLE',
    recoveryContext?.blockers?.[0]?.target);
  const channels = buildChannels(system, options);
  const state = {
    ...context, nodes, fixed, supports, channels, options, recoveryContext,
    maxEquilibriumResidual: 0, maxForceResidual: 0, maxMomentResidual: 0, maxReducedResidual: 0,
  };
  state.participation = Object.fromEntries(options.directions.map((direction) => {
    const check = directionalMass(result,direction,{direct:options.integration === 'direct'});
    ensure(!check.reason,check.reason,direction);
    return [direction,check];
  }));
  return state;
}

function buildChannels(system, options) {
  const channels = [];
  const add = (entityType, entityId, keys, positions, getter) => {
    for (let component = 0; component < keys.length; component++) {
      const force = component < 3;
      const unit = entityType === 'node' ? (force ? 'm' : 'rad') : (force ? 'kN' : 'kN.m');
      channels.push({
        entityType, entityId, component: keys[component], unit, positions, getter,
        axis: entityType === 'member' || entityType === 'link' ? 'local' : 'global',
      });
    }
  };
  for (const id of options.memberIds) {
    const md = system.memData[id];
    const length = md.ax.L;
    const positions = options.stationRatio == null ? [0, length] : [length * options.stationRatio];
    // Lumped mass only: the dynamic member has no loads between nodes. Each
    // component is affine in x. Its absolute peak, or a positive-semidefinite
    // modal norm of it, occurs at an end unless a station was requested.
    const transform = matMul(md.klA, md.T);
    add('member', id, MEMBER, positions, (u, _r, modalRows) => {
      const end = modalRows ? modalRows[id].endForces : matVec(transform, md.dof.map((dof) => u[dof]));
      return positions.map((x) => memberForceAt(end, [], length, x));
    });
  }
  const links = new Map(system.linkData.map((item) => [item.id,item]));
  for (const id of options.linkIds) {
    const link = links.get(id);
    ensure(link?.built?.ok, 'DYNAMIC_LINK_NOT_ASSEMBLED', id);
    // TwoNodeLink basic forces are conjugate to B*u, including the two
    // shear-distance levers. Reuse B from assembly instead of assuming that
    // the link is aligned with the global axes or making a section diagram.
    const { basicOperator, stiffness } = link.built;
    add('link', id, MEMBER, [null], (u) => {
      const deformation = matVec(basicOperator, link.dof.map((dof) => u[dof]));
      return [Object.fromEntries(MEMBER.map((key,i) => [key,stiffness[i] * deformation[i]]))];
    });
  }
  for (const id of options.supportIds) {
    const start = 6 * system.idx[id];
    add('support', id, SUPPORT, [null], (_u, r) => [Object.fromEntries(SUPPORT.map((k,i) => [k, r[start + i]]))]);
  }
  for (const id of options.nodeIds) {
    const start = 6 * system.idx[id];
    add('node', id, NODE, [null], (u) => [Object.fromEntries(NODE.map((k,i) => [k, u[start + i]]))]);
  }
  return channels;
}

export function unitModalResponses(state) {
  return state.result.modes.map((mode) => {
    checkCancelled(state.options.signal);
    ensure(mode.residualRecovery.passed && mode.normalization.massNormalizationResidual <= 1e-8, 'DYNAMIC_EIGENPAIR_INVALID', mode.id);
    const inertia = state.mass.map((m, i) => m * mode.vector[i] * mode.eigenvalue);
    return sampleRecovery(state, mode.vector, inertia, mode);
  });
}

export function sampleRecovery(state, displacement, equivalent, mode = null) {
  const { nodes, system, channels, supports, constraintDomain, fixed } = state;
  ensure(displacement.length === system.ndof && displacement.every(Number.isFinite)
    && equivalent.length === system.ndof && equivalent.every(Number.isFinite), 'DYNAMIC_STATE_INVALID');
  const internal = cscMatVec(system.K, displacement);
  const residual = internal.map((v, i) => v - equivalent[i]);
  // Unit modes have an arbitrary amplitude, sometimes generating enormous
  // nominal high-mode forces for a response with negligible participation.
  // Solve the homogeneous constraint equations at unit reference load, then
  // restore the amplitude. The checks below use the unscaled physical vectors.
  const amplitude = mode ? equivalent.reduce((norm, v) => Math.max(norm, Math.abs(v)), 1) : 1;
  const gross = grossReactionScales(system.K, displacement, equivalent);
  const support = recoverConstraintReactions({
    nodes, residual: amplitude === 1 ? residual : residual.map((v) => v / amplitude),
    gross: amplitude === 1 ? gross : gross.map((v) => v / amplitude),
    fixedDofs: fixed, constraint: constraintDomain.constraintContract, rigidDiaphragms: state.rigidGroups,
  });
  ensure(support.ok, support.reason || 'DYNAMIC_REACTION_RECOVERY_FAILED',
    {modeId:mode?.id ?? null, residual:support.value ?? null});
  const reactions = new Float64Array(system.ndof);
  for (const {node, start} of supports) {
    for (let k = 0; k < 6; k++) {
      const dof = start + k;
      if (node.support === 'spring') reactions[dof] = -(node.spring?.[SPRING[k]] ?? 0) * displacement[dof];
      else if (fixed.has(dof)) reactions[dof] = support.overrides.get(dof) * amplitude;
    }
  }
  ensure(reactions.every(Number.isFinite), 'DYNAMIC_REACTION_NONFINITE');
  checkEquilibrium(state, internal, equivalent, residual, reactions, mode?.id);
  let modalRows = null;
  if (mode && state.recoveryContext) {
    const full = recoverModalMemberForces({
      mode, displacementVector: displacement, recoveryContext: state.recoveryContext,
      direction: 'unit-mode', provenance: { source: 'mass-normalized-elastic-unit-mode' }, units: PACKET_UNITS,
    });
    ensure(full.qualified, full.blockers[0]?.code || 'DYNAMIC_MEMBER_RECOVERY_UNQUALIFIED', full.blockers[0]?.target);
    modalRows = full.byMember;
  }

  const values = new Float64Array(channels.length * 2);
  for (let i = 0; i < channels.length; i += 6) {
    const data = channels[i].getter(displacement, reactions, modalRows);
    for (let k = 0; k < 6; k++) {
      const key = channels[i + k].component;
      values[2 * (i + k)] = data[0][key];
      if (data.length > 1) values[2 * (i + k) + 1] = data[1][key];
    }
  }
  ensure(values.every(Number.isFinite), 'DYNAMIC_RESULT_NONFINITE');
  const total = [0,0,0];
  for (const {start} of supports) for (let k = 0; k < 3; k++) total[k] += reactions[start + k];
  let transfer = null;
  if (mode && state.options.integration === 'modal' && state.options.dampingType === 'rayleigh' && constraintDomain.applied) {
    // C = a*M + b*K. The b*K term on free physical DOFs includes the
    // forces transferred to restraints through rigid floors or MPCs.
    // Separate these from the unprojected residual at each fixed DOF.
    const byDof = new Float64Array(system.ndof);
    const sum = [0,0,0];
    for (const dof of fixed) {
      byDof[dof] = reactions[dof] - residual[dof];
      if (dof%6 < 3) sum[dof%6] += byDof[dof];
    }
    const entries = [];
    channels.forEach((channel,j) => {
      if (channel.entityType !== 'support') return;
      const dof = 6 * system.idx[channel.entityId] + (j%6);
      if (byDof[dof] !== 0) entries.push([2*j,byDof[dof]]);
    });
    transfer = {sum,entries};
  }
  return { values, total, transfer };
}

// Use signed quantities, before any absolute-value envelope or CQC/SRSS.
// Audit every physical support, even when the request only returns one member.
function checkEquilibrium(state, internal, equivalent, residual, reactions, modeId) {
  const { nodes, constraintDomain } = state;
  let forceScale = 1, momentScale = 1;
  const wrench = [0,0,0,0,0,0];
  const origin = nodes[0];
  for (let i = 0; i < nodes.length; i++) {
    const base = i * 6;
    const x = nodes[i].x - origin.x, y = nodes[i].y - origin.y, z = nodes[i].z - origin.z;
    for (const a of [equivalent, reactions]) {
      const fx = a[base], fy = a[base + 1], fz = a[base + 2];
      const mx = a[base + 3] + y * fz - z * fy;
      const my = a[base + 4] + z * fx - x * fz;
      const mz = a[base + 5] + x * fy - y * fx;
      wrench[0] += fx; wrench[1] += fy; wrench[2] += fz;
      wrench[3] += mx; wrench[4] += my; wrench[5] += mz;
      forceScale += Math.max(Math.abs(fx), Math.abs(fy), Math.abs(fz));
      momentScale += Math.max(Math.abs(mx), Math.abs(my), Math.abs(mz));
    }
  }
  const reduced = constraintDomain.applied ? new Float64Array(constraintDomain.system.ndof) : residual;
  if (constraintDomain.applied) {
    for (let i = 0; i < residual.length; i++) {
      for (const [j, c] of constraintDomain.map.rows[i]) reduced[j] += c * residual[i];
    }
  }
  let reducedMax = 0;
  for (const i of constraintDomain.system.free) reducedMax = Math.max(reducedMax, Math.abs(reduced[i]));
  const magnitude = internal.reduce((max, x, i) => Math.max(max, Math.abs(x), Math.abs(equivalent[i])), 1);
  const reducedNorm = reducedMax / magnitude;
  const forceNorm = Math.max(...wrench.slice(0, 3).map(Math.abs)) / forceScale;
  const momentNorm = Math.max(...wrench.slice(3).map(Math.abs)) / momentScale;
  const error = Math.max(reducedNorm, forceNorm, momentNorm);
  ensure(error <= EQUILIBRIUM_TOLERANCE, 'DYNAMIC_EQUILIBRIUM_FAILED', { modeId, forceNorm, momentNorm, reducedNorm });
  state.maxEquilibriumResidual = Math.max(state.maxEquilibriumResidual, error);
  state.maxForceResidual = Math.max(state.maxForceResidual, forceNorm);
  state.maxMomentResidual = Math.max(state.maxMomentResidual, momentNorm);
  state.maxReducedResidual = Math.max(state.maxReducedResidual, reducedNorm);
}

export function responseRow(channel, direction, index, value, other) {
  ensure(Number.isFinite(value), 'DYNAMIC_RESULT_NONFINITE');
  return {
    direction, entityType: channel.entityType, entityId: channel.entityId, component: channel.component,
    value, unit: channel.unit, axis: channel.axis, position: channel.positions[index],
    step: null, time: null, ...other,
  };
}
