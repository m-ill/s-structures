import { buildDiaphragmDofMap } from '../diaphragmDofMap.js';
import { STRUCTURAL_DOF_KEYS } from './supportConstraints.js';

const RANK_TOLERANCE = 1e-11;
const FORCE_ABSOLUTE_TOLERANCE_KN = 1e-12;
const MOMENT_ABSOLUTE_TOLERANCE_KNM = 1e-12;

// A net difference can be tiny after two large terms cancel. Use the gross
// (pre-cancellation) scale only to account for floating point roundoff.
// Scaling the entire engineering tolerance by it could mask a lost load.
function closureRatio(value, net, gross, moment, tolerance) {
  const absolute = moment ? MOMENT_ABSOLUTE_TOLERANCE_KNM : FORCE_ABSOLUTE_TOLERANCE_KN;
  const roundoff = 64 * Number.EPSILON * gross;
  if (![value, net, gross].every(Number.isFinite)) return Infinity;
  return Math.abs(value) / Math.max(net, absolute / tolerance, roundoff / tolerance);
}

// Accumulate the gross magnitude of the terms in K u - F without allocating
// a second stiffness matrix. The assembled spring terms are already in K, F.
export function grossReactionScales(K, displacement, applied) {
  const gross = Float64Array.from(applied, Math.abs);
  if (K.format === 'csc') {
    for (let j = 0; j < K.colCount; j++) {
      if (displacement[j] === 0) continue;
      for (let p = K.colPtr[j]; p < K.colPtr[j + 1]; p++) {
        gross[K.rowIdx[p]] += Math.abs(K.values[p] * displacement[j]);
      }
    }
  } else {
    for (let i = 0; i < K.length; i++) {
      const row = K[i];
      for (let j = 0; j < row.length; j++) gross[i] += Math.abs(row[j] * displacement[j]);
    }
  }
  return gross;
}

// residual = structural resisting force - applied load - physical spring reaction.
// A restrained coordinate can carry BOTH a support reaction and an MPC action.
// Do not identify its raw residual with either one.
export function recoverConstraintReactions({
  nodes, residual, fixedDofs, constraint, rigidDiaphragms = [], tolerance = 1e-8, gross = null,
}) {
  if ((!Array.isArray(residual) && !ArrayBuffer.isView(residual)) || residual.length !== nodes.length * 6) {
    return failure('NONFINITE_REACTION_COMPONENT');
  }
  if (gross != null && ((!Array.isArray(gross) && !ArrayBuffer.isView(gross)) || gross.length !== residual.length)) {
    return failure('REACTION_GROSS_SCALE_INVALID');
  }
  for (let i = 0; i < residual.length; i++) {
    if (!Number.isFinite(residual[i])) return failure('NONFINITE_REACTION_COMPONENT');
    if (gross != null && (!Number.isFinite(gross[i]) || gross[i] < 0)) return failure('REACTION_GROSS_SCALE_INVALID');
  }
  if (!(Number.isFinite(tolerance) && tolerance > 0)) return failure('REACTION_TOLERANCE_INVALID');
  if (constraint?.ok === false || (constraint && constraint.fullDofCount !== residual.length)
    || (constraint?.diaphragmCount ?? rigidDiaphragms.length) !== rigidDiaphragms.length) {
    return failure('REACTION_CONSTRAINT_DOMAIN_MISMATCH');
  }
  const equations = constraint ? constraint.generalConstraintEquations : [];
  if (constraint && (!Array.isArray(equations) || equations.length !== constraint.generalConstraintEquationCount
    || (constraint.generalConstraintCount > 0 && !equations.length))) {
    return failure('REACTION_CONSTRAINT_EQUATIONS_MISSING');
  }
  const validDof = dof => Number.isInteger(dof) && dof >= 0 && dof < residual.length;
  if (!(fixedDofs instanceof Set) || ![...fixedDofs].every(validDof)) return failure('REACTION_CONSTRAINT_DOMAIN_MISMATCH');
  const slaves = new Set();
  for (const equation of equations) {
    const dof = equation?.slave?.fullDof;
    if (!validDof(dof) || slaves.has(dof) || !Array.isArray(equation.terms) || equation.terms.includes(undefined)
      || !equation.terms.every(term => validDof(term?.fullDof) && Number.isFinite(term.coefficient))) {
      return failure('REACTION_CONSTRAINT_EQUATIONS_INVALID');
    }
    slaves.add(dof);
  }
  const overrides = new Map();
  for (const dof of fixedDofs) overrides.set(dof, residual[dof]);
  const rows = [];
  const trace = {
    applied: false,
    method: equations.length ? 'dual-support-and-mpc-action-separation'
      : 'reduced-residual-minimum-norm-restraint-allocation',
    recoveredDofCount: 0, ambiguousCoordinateCount: 0, ambiguousDistribution: null,
    componentCount: 0, maximumClosureResidual: 0, maximumRelativeResidual: 0, maximumReactionAmplification: 1,
  };
  if (rigidDiaphragms.length || equations.length) {
    const map = buildDiaphragmDofMap(nodes, rigidDiaphragms);
    const groups = connectedConstraints(nodes, rigidDiaphragms, equations);
    for (const group of groups) {
      const canTransfer = !group.diaphragm && group.equations.every(e => !fixedDofs.has(e.slave.fullDof));
      const recovered = canTransfer
        ? transferToMasters(group, residual, fixedDofs, tolerance, gross)
        : recoverGroup(group, map, residual, fixedDofs, tolerance, gross);
      if (!recovered.ok) return { ...recovered, constraintGroup: group.id };
      for (const [dof, value] of recovered.reactions) overrides.set(dof, value);
      trace.componentCount++;
      trace.recoveredDofCount += recovered.reactions.size;
      trace.maximumClosureResidual = Math.max(trace.maximumClosureResidual, recovered.maximum);
      trace.maximumRelativeResidual = Math.max(trace.maximumRelativeResidual, recovered.relative);
      for (const dof of group.dofs) {
        const coupled = fixedDofs.has(dof);
        const amplification = recovered.gains.get(dof);
        if (coupled) {
          if (!Number.isFinite(amplification)) return failure('NONFINITE_REACTION_SENSITIVITY');
          trace.maximumReactionAmplification = Math.max(trace.maximumReactionAmplification, amplification);
        }
        const action = residual[dof] - (coupled ? overrides.get(dof) : 0);
        if (!Number.isFinite(action)) return failure('NONFINITE_CONSTRAINT_ACTION');
        rows.push({
          nodeId: nodes[Math.floor(dof / 6)].id, dof: STRUCTURAL_DOF_KEYS[dof % 6],
          fullDof: dof, force: action, constraintGroup: group.id,
          supportCoupled: coupled, ...(coupled ? { reactionSeparated: true } : {}),
          // Flag a gain that can consume at least half of the requested digits.
          ...(coupled && amplification >= 1 / Math.sqrt(tolerance)
            ? { reactionAmplification: amplification } : {}),
          selfEquilibrating: group.selfEquilibrating,
        });
      }
    }
    rows.sort((a, b) => a.fullDof - b.fullDof);
    trace.applied = trace.recoveredDofCount > 0;
  }
  const constraintActions = {
    version: 'p25-constraint-actions-v1',
    signConvention: 'force applied by constraint to structural DOF',
    units: { force: 'kN', moment: 'kN.m' },
    rows,
  };
  return { ok: true, overrides, constraintActions, trace };
}

// Build connected components, not first-owner tags. Two constraints sharing a
// DOF are a single force path, independent of declaration and traversal order.
export function connectedConstraints(nodes, diaphragms, equations) {
  const blocks = new Map();
  const owners = new Map();
  function add(id, dofs, equation, preservesRigidMotion) {
    if (!blocks.has(id)) blocks.set(id, { dofs: new Set(), equations: [], selfEquilibrating: true });
    const block = blocks.get(id);
    if (equation) block.equations.push(equation);
    block.selfEquilibrating &&= preservesRigidMotion;
    for (const dof of dofs) {
      block.dofs.add(dof);
      if (!owners.has(dof)) owners.set(dof, new Set());
      owners.get(dof).add(id);
    }
  }
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  for (const group of diaphragms) {
    const ids = group.nodeIds.map(id => index.get(id));
    const level = Number(nodes[ids[0]].z ?? 0);
    add('dia:' + group.id, ids.flatMap(i => [i * 6, i * 6 + 1, i * 6 + 5]), null,
      ids.every(i => Math.abs(Number(nodes[i].z ?? 0) - level) <= 1e-8));
  }
  for (const equation of equations) {
    const terms = equation.terms.filter(term => term.coefficient !== 0);
    add('eq:' + equation.constraintId, [equation.slave.fullDof, ...terms.map(t => t.fullDof)],
      equation, preservesRigidMotion(nodes, equation));
  }
  const groups = [];
  const seen = new Set();
  for (const id of [...blocks.keys()].sort()) {
    if (seen.has(id)) continue;
    const group = { id, dofs: new Set(), equations: [], selfEquilibrating: true, diaphragm: false };
    const queue = [id];
    seen.add(id);
    while (queue.length) {
      const block = blocks.get(queue.pop());
      group.diaphragm ||= !block.equations.length;
      group.selfEquilibrating &&= block.selfEquilibrating;
      group.equations.push(...block.equations);
      for (const dof of block.dofs) {
        if (group.dofs.has(dof)) continue;
        group.dofs.add(dof);
        for (const key of owners.get(dof)) {
          if (seen.has(key)) continue;
          seen.add(key);
          queue.push(key);
        }
      }
    }
    group.equations.sort((a, b) => a.slave.fullDof - b.slave.fullDof);
    group.dofs = [...group.dofs].sort((a, b) => a - b);
    groups.push(group);
  }
  return groups;
}

// Evaluate G times each rigid translation/rotation about the slave position.
// An arbitrary linear constraint may supply an external force or couple.
function preservesRigidMotion(nodes, equation) {
  const origin = nodes[Math.floor(equation.slave.fullDof / 6)];
  const balance = Array(6).fill(0);
  const scales = Array(6).fill(1);
  const add = (index, value) => { balance[index] += value; scales[index] += Math.abs(value); };
  function include(dof, value) {
    const d = dof % 6;
    add(d, value);
    if (d >= 3) return;
    const node = nodes[Math.floor(dof / 6)];
    const a = (d + 1) % 3, b = (d + 2) % 3;
    const offset = [node.x - origin.x, node.y - origin.y, (node.z ?? 0) - (origin.z ?? 0)];
    add(3 + a, offset[b] * value);
    add(3 + b, -offset[a] * value);
  }
  include(equation.slave.fullDof, 1);
  for (const term of equation.terms) include(term.fullDof, -term.coefficient);
  return balance.every((value, i) => Math.abs(value) <= RANK_TOLERANCE * scales[i]);
}

// For an acyclic slave = C * masters + d, transfer by C' in leaf-to-root
// order. Multiple incoming actions and applied loads at a master all count.
// This avoids building a dense orthogonal basis for long ordinary MPC chains.
function transferToMasters(group, residual, fixedDofs, tolerance, gross) {
  const slave = new Map(group.equations.map(e => [e.slave.fullDof, e]));
  const count = new Map(group.dofs.map(i => [i, 0]));
  const forces = new Map(group.dofs.map(i => [i, residual[i]]));
  const scales = new Map(group.dofs.map(i => [i, Math.abs(residual[i])]));
  const totals = new Map(group.dofs.map(i => [i, gross?.[i] ?? Math.abs(residual[i])]));
  // Bound the change of each support action when each raw nodal residual
  // changes by at most one in its native kN or kN.m component.
  const gains = new Map(group.dofs.map(i => [i, 1]));
  for (const eq of group.equations) {
    for (const { fullDof: i, coefficient: c } of eq.terms) if (c !== 0) count.set(i, count.get(i) + 1);
  }
  const pending = group.dofs.filter(i => count.get(i) === 0);
  const reactions = new Map();
  let maximum = 0, relative = 0, visited = 0;
  while (pending.length) {
    const i = pending.pop();
    const value = forces.get(i);
    if (!Number.isFinite(value)) return failure('NONFINITE_REACTION_COMPONENT');
    visited++;
    if (slave.has(i)) {
      for (const { fullDof: j, coefficient: c } of slave.get(i).terms) {
        if (c === 0) continue;
        forces.set(j, forces.get(j) + c * value);
        scales.set(j, scales.get(j) + Math.abs(c * value));
        totals.set(j, totals.get(j) + Math.abs(c) * totals.get(i));
        gains.set(j, gains.get(j) + Math.abs(c) * gains.get(i));
        count.set(j, count.get(j) - 1);
        if (count.get(j) === 0) pending.push(j);
      }
    } else if (fixedDofs.has(i)) {
      reactions.set(i, value);
    } else {
      maximum = Math.max(maximum, Math.abs(value));
      relative = Math.max(relative, closureRatio(value, scales.get(i), totals.get(i), i % 6 >= 3, tolerance));
    }
  }
  if (visited !== group.dofs.length) return failure('CONSTRAINT_CYCLE');
  if (!Number.isFinite(relative) || relative > tolerance) {
    return { ...failure('REDUCED_REACTION_RECOVERY_RESIDUAL'), value: relative };
  }
  return { ok: true, reactions, maximum, relative, gains };
}

// Let T be the rigid-diaphragm map, G the MPC equations, and E the support
// selectors. Solve T' r = (G T)' lambda + (E T)' R with a rank-revealing
// orthogonal basis. Internal multipliers may be redundant. A dependent support
// column makes R nonunique and must never be passed to a footing as a number.
function recoverGroup(group, { rows: map, columnKeys }, residual, fixedDofs, tolerance, gross) {
  const projected = new Map();
  const scale = new Map();
  const totals = new Map(), bounds = new Map(), gains = new Map();
  const supports = [];
  for (const dof of group.dofs) {
    addScaled(projected, map[dof], residual[dof]);
    for (const [i, c] of map[dof]) {
      scale.set(i, (scale.get(i) || 0) + Math.abs(c * residual[dof]));
      totals.set(i, (totals.get(i) || 0) + Math.abs(c) * (gross?.[dof] ?? Math.abs(residual[dof])));
      bounds.set(i, (bounds.get(i) || 0) + Math.abs(c));
    }
    if (fixedDofs.has(dof)) supports.push(dof);
  }
  const basis = [];
  for (const equation of group.equations) {
    const column = new Map(map[equation.slave.fullDof]);
    for (const term of equation.terms) addScaled(column, map[term.fullDof], -term.coefficient);
    const independent = orthogonalize(column, basis);
    if (independent) basis.push(independent);
  }
  const pivotCount = basis.length;
  for (const dof of supports) {
    const independent = orthogonalize(new Map(map[dof]), basis);
    if (!independent) return { ...failure('SUPPORT_REACTION_NOT_UNIQUE'), fullDof: dof };
    basis.push(independent);
  }
  const reactions = new Map();
  for (let j = basis.length - 1; j >= pivotCount; j--) {
    const { unit, diagonal } = basis[j];
    const value = dot(unit, projected) / diagonal;
    if (!Number.isFinite(value)) return failure('NONFINITE_REACTION_COMPONENT');
    const dof = supports[j - pivotCount];
    reactions.set(dof, value);
    // Back substitute a component-wise perturbation bound alongside R.
    // A nearly dependent support column can amplify noise at zero closure.
    let gain = 0;
    for (const [i, c] of unit) gain += Math.abs(c) * (bounds.get(i) || 0);
    gain /= diagonal;
    gains.set(dof, gain);
    for (const [i, c] of map[dof]) {
      bounds.set(i, (bounds.get(i) || 0) + Math.abs(c) * gain);
      totals.set(i, (totals.get(i) || 0) + Math.abs(c * value));
    }
    addScaled(projected, map[dof], -value);
  }
  // Verify the remaining action performs zero work under EVERY virtual motion
  // compatible with the internal constraints, including released supports.
  for (let j = 0; j < pivotCount; j++) {
    const { unit } = basis[j];
    addScaled(projected, unit, -dot(unit, projected));
  }
  let maximum = 0, relative = 0;
  for (const [i, value] of projected) {
    maximum = Math.max(maximum, Math.abs(value));
    const moment = /:(?:[345]|rz)$/.test(columnKeys[i]);
    relative = Math.max(relative, closureRatio(value, scale.get(i) || 0, totals.get(i) || 0, moment, tolerance));
  }
  if (!Number.isFinite(relative) || relative > tolerance) {
    return { ...failure('REDUCED_REACTION_RECOVERY_RESIDUAL'), value: relative };
  }
  return { ok: true, reactions, maximum, relative, gains };
}

function orthogonalize(column, basis) {
  const scale = Math.sqrt(dot(column, column));
  for (let pass = 0; pass < 2; pass++) {
    for (const { unit } of basis) addScaled(column, unit, -dot(unit, column));
  }
  const diagonal = Math.sqrt(dot(column, column));
  if (!(diagonal > RANK_TOLERANCE * scale)) return null;
  for (const [index, value] of column) column.set(index, value / diagonal);
  return { unit: column, diagonal };
}

function dot(a, b) {
  if (a.size > b.size) return dot(b, a);
  let value = 0;
  for (const [index, coefficient] of a) value += coefficient * (b.get(index) ?? 0);
  return value;
}

function addScaled(target, entries, factor) {
  if (factor === 0) return;
  for (const [index, coefficient] of entries) {
    const updated = (target.get(index) ?? 0) + factor * coefficient;
    if (updated === 0) target.delete(index);
    else target.set(index, updated);
  }
}

function failure(reason) {
  return { ok: false, reason, message: 'Could not separate physical support reactions and constraint actions.' };
}
