import { sectionOf } from '../../core/catalogs.js';
import { memberAxes } from '../../core/memberAxes.js';
import { FIXED_END_AXIS, resolveLoadDirection } from '../../loads/fixedEnd/common.js';
import { resolveMemberOffsetKinematics } from '../memberOffsets.js';

const finite = value => value != null && value !== '' && Number.isFinite(Number(value));
const memberForces = new Set(['point', 'udl', 'udl-partial', 'trapezoid']);
// These actions have no translational member/nodal load to distribute here.
// In particular, a couple does not become a fictitious horizontal force.
const otherActions = new Set(['mmoment', 'nmoment', 'temperature', 'tgradient', 'pressure', 'shellPressure']);

function geometry(model, member, nodes) {
  const a = nodes.get(member.n1);
  const b = nodes.get(member.n2);
  if (!a || !b) return { reason: 'LOAD_NODE_REFERENCE_INVALID' };
  let ax;
  if (member.endOffset || member.insertionPoint) {
    let section = {};
    if (member.insertionPoint) {
      try {
        section = sectionOf(model, member.secId);
      } catch {
        return { reason: 'MEMBER_INSERTION_POINT_SECTION_DIMENSIONS_REQUIRED' };
      }
    }
    const resolved = resolveMemberOffsetKinematics(member, a, b, section);
    if (!resolved.ok) return { reason: resolved.reason };
    ax = resolved.ax;
  } else {
    ax = memberAxes(a, b, member.localAxis);
  }
  if (!(Number.isFinite(ax.L) && ax.L > 0)) return { reason: 'INVALID_MEMBER_LENGTH' };
  return { a, b, ax };
}

// Story screening uses linear shares along the member, not the cubic
// transverse shape functions of the elastic element. For r = x/L the
// weights are 1-r and r. This preserves both ∫q dx and ∫r q dx even if
// a signed trapezoid has zero resultant and no finite load centroid.
function shares(load, length) {
  if (load.type === 'point') {
    const r = Number(load.t ?? load.at ?? .5);
    if (!finite(load.P)) return { reason: 'NONFINITE_LOAD_COMPONENT' };
    if (!Number.isFinite(r) || r < 0 || r > 1) return { reason: 'INVALID_MEMBER_LOAD_POSITION' };
    return { i: load.P * (1 - r), j: load.P * r };
  }
  const full = load.type === 'udl';
  const trapezoid = load.type === 'trapezoid';
  if (full && !['uniform', 'asc', 'desc'].includes(load.shape ?? 'uniform')) {
    return { reason: 'UNSUPPORTED_MEMBER_LOAD_SHAPE' };
  }
  const a = full ? 0 : Number(load.from);
  const b = full ? 1 : Number(load.to);
  if (!(a >= 0 && b <= 1 && b > a) || (!full && (!finite(load.from) || !finite(load.to)))) {
    return { reason: 'INVALID_MEMBER_LOAD_RANGE' };
  }
  const start = trapezoid ? load.w1 : full && load.shape === 'asc' ? 0 : load.w;
  const end = trapezoid ? load.w2 : full && load.shape === 'desc' ? 0 : load.w;
  if (!finite(start) || !finite(end)) return { reason: 'NONFINITE_LOAD_COMPONENT' };
  const dx = (b - a) * length;
  const qa = (2 * Number(start) + Number(end)) * dx / 6;
  const qb = (Number(start) + 2 * Number(end)) * dx / 6;
  return { i: (1 - a) * qa + (1 - b) * qb, j: a * qa + b * qb };
}

export function forEachFloorForce(model, factors, add, issues) {
  const nodes = new Map((model.nodes || []).map(node => [node.id, node]));
  const members = new Map((model.members || []).map(member => [member.id, member]));
  const cache = new Map();
  function invalid(load, code) {
    const issue = { code, loadId: load.id ?? null, memberId: load.member ?? null };
    if (!issues) throw Object.assign(new Error(code), issue);
    issues.push(issue);
  }
  for (const load of model.loads || []) {
    const scale = Number(factors[load.case || 'LC1'] ?? 0);
    if (scale === 0 || otherActions.has(load.type)) continue;
    if (!Number.isFinite(scale)) { invalid(load, 'NONFINITE_LOAD_FACTOR'); continue; }
    let a, b, ax, i, j;
    if (load.type === 'nodal') {
      a = nodes.get(load.node);
      if (!a) { invalid(load, 'LOAD_NODE_REFERENCE_INVALID'); continue; }
      if (!finite(load.P)) { invalid(load, 'NONFINITE_LOAD_COMPONENT'); continue; }
      i = Number(load.P);
    } else if (memberForces.has(load.type)) {
      const member = members.get(load.member);
      if (!member) { invalid(load, 'LOAD_MEMBER_REFERENCE_INVALID'); continue; }
      if (!cache.has(member)) cache.set(member, geometry(model, member, nodes));
      const line = cache.get(member);
      if (line.reason) { invalid(load, line.reason); continue; }
      ({ a, b, ax } = line);
      const force = shares(load, ax.L);
      if (force.reason) { invalid(load, force.reason); continue; }
      ({ i, j } = force);
    } else {
      invalid(load, 'UNSUPPORTED_LOAD_TYPE');
      continue;
    }
    if (load.direction == null && !Object.hasOwn(FIXED_END_AXIS, load.dir ?? '-z')) {
      invalid(load, 'INVALID_LOAD_DIRECTION');
      continue;
    }
    const direction = resolveLoadDirection(load, ax);
    if (!direction.ok) { invalid(load, direction.reason); continue; }
    if (!Number.isFinite(i * scale) || (b && !Number.isFinite(j * scale))) {
      invalid(load, 'NONFINITE_LOAD_COMPONENT');
      continue;
    }
    // End offsets use the flexible length and axes. Endpoint forces are
    // transferred to joint levels. Rigid-arm moments are not floor shears.
    add(a, direction.global, i * scale);
    if (b) add(b, direction.global, j * scale);
  }
}
