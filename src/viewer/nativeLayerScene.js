import { vadd, vdot, vlen, vscale, vsub } from '../core/vector.js';
import { normalizeSliceBox } from './sliceControl.js';

// Retain only drawing data, in model coordinates. No analysis or model objects
// are copied into the layer store, and projection happens on every native draw.
const DRAFT = '#007e79';
const REMOVED = '#ba3654';
const LIMIT = 25000;
const xyz = node => [node.x, node.y, node.z ?? 0];
const between = (a, b, t) => vadd(a, vscale(vsub(b, a), t));
const byId = rows => new Map((rows || []).map(row => [row.id, row]));
const hidden = row => row?.hidden === true || row?.visible === false;

export function requireLayer(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}

export function layerString(value, code = 'INVALID_LAYER_LABEL') {
  requireLayer(typeof value === 'string' && value.trim() && value.length <= 256, code);
  return value;
}

function color(value = DRAFT) {
  requireLayer(typeof value === 'string' && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(value), 'INVALID_LAYER_COLOR');
  return value;
}

function point(value) {
  const p = Array.isArray(value) ? value : value && xyz(value);
  requireLayer(p?.length === 3 && [p[0], p[1], p[2]].every(Number.isFinite), 'INVALID_LAYER_POINT');
  return [...p];
}

function ratio(value) {
  requireLayer(Number.isFinite(value) && value >= 0 && value <= 1, 'INVALID_MEMBER_STATION');
  return value;
}

function memberLine(member, nodes) {
  requireLayer(member, 'MEMBER_NOT_FOUND');
  const a = nodes.get(member.n1);
  const b = nodes.get(member.n2);
  requireLayer(a && b, 'NODE_NOT_FOUND');
  return { memberId: member.id, n1: a.id, n2: b.id, a: point(a), b: point(b),
    hidden: hidden(member) || hidden(a) || hidden(b) };
}

function anchor(row, nodes, members) {
  requireLayer([row.at, row.nodeId, row.memberId].filter(x => x != null).length === 1, 'INVALID_LAYER_ANCHOR');
  if (row.nodeId != null) {
    const node = nodes.get(row.nodeId);
    requireLayer(node, 'NODE_NOT_FOUND');
    return { nodeId: node.id, at: point(node), hidden: hidden(node) };
  }
  if (row.memberId != null) {
    const { a, b, ...ref } = memberLine(members.get(row.memberId), nodes);
    return { ...ref, at: between(a, b, ratio(row.t ?? 0.5)) };
  }
  return { at: point(row.at) };
}

export function buildNativeLayer(input, model) {
  const nodes = byId(model.nodes);
  const members = byId(model.members);
  const { items = [], legend = [], geometry } = input;
  requireLayer(Array.isArray(items) && items.length <= LIMIT, 'INVALID_LAYER_ITEMS');
  requireLayer(Array.isArray(legend) && legend.length <= 32, 'INVALID_LAYER_LEGEND');
  const keys = Array.from(legend, row => ({ color: color(row?.color), label: layerString(row?.label) }));
  let count = items.length;
  const marks = Array.from(items, row => {
    const kind = row?.kind;
    const style = { kind, color: color(row?.color) };
    if (kind === 'member' || kind === 'segment') {
      const line = memberLine(members.get(row.memberId), nodes);
      if (kind === 'member') return { ...style, ...line };
      const from = ratio(row.from), to = ratio(row.to);
      requireLayer(from < to, 'INVALID_MEMBER_STATION');
      return { ...style, ...line, a: between(line.a, line.b, from), b: between(line.a, line.b, to) };
    }
    if (kind === 'polygon') {
      requireLayer(Array.isArray(row.points) && row.points.length >= 3 && (count += row.points.length) <= LIMIT, 'INVALID_LAYER_POLYGON');
      return { ...style, points: Array.from(row.points, point) };
    }
    requireLayer(['text', 'node', 'arrow'].includes(kind), 'INVALID_LAYER_KIND');
    const ref = anchor(row, nodes, members);
    if (kind === 'node') {
      requireLayer(row.nodeId != null, 'NODE_NOT_FOUND');
      return { ...style, ...ref };
    }
    if (kind === 'text') return { ...style, ...ref, text: layerString(row.text) };
    const direction = point(row.direction);
    const norm = vlen(direction);
    requireLayer(norm > 0 && Number.isFinite(norm) && Number.isFinite(row.length) && row.length > 0, 'INVALID_ARROW_VECTOR');
    requireLayer(row.magnitude == null || Number.isFinite(row.magnitude), 'INVALID_ARROW_MAGNITUDE');
    // Arrowhead at the supplied anchor. Physical magnitude never scales the arrow.
    const tail = point(vsub(ref.at, vscale(direction, row.length / norm)));
    const unit = row.unit == null ? '' : ' ' + layerString(row.unit);
    const text = row.magnitude == null ? '' : String(row.magnitude) + unit;
    return { ...style, ...ref, a: tail, b: ref.at, text };
  });
  if (geometry != null) {
    requireLayer(Array.isArray(geometry.nodes) && Array.isArray(geometry.members)
      && geometry.nodes.length + geometry.members.length + count <= LIMIT, 'INVALID_DRAFT_GEOMETRY');
    const draftNodes = byId(geometry.nodes);
    const draftMembers = byId(geometry.members);
    requireLayer(draftNodes.size === geometry.nodes.length && draftMembers.size === geometry.members.length, 'DUPLICATE_DRAFT_ID');
    for (const node of draftNodes.values()) {
      layerString(node.id, 'INVALID_DRAFT_ID');
      marks.push({ kind: 'node', nodeId: node.id, at: point(node), hidden: hidden(node), color: DRAFT, draft: true });
    }
    for (const member of draftMembers.values()) {
      layerString(member.id, 'INVALID_DRAFT_ID');
      requireLayer(member.n1 !== member.n2, 'INVALID_DRAFT_GEOMETRY');
      marks.push({ kind: 'draft', ...memberLine(member, draftNodes), color: DRAFT });
    }
    const before = marks.length;
    for (const member of members.values()) {
      if (draftMembers.has(member.id)) continue;
      requireLayer(marks.length < LIMIT, 'INVALID_DRAFT_GEOMETRY');
      marks.push({ kind: 'removed', ...memberLine(member, nodes), color: REMOVED });
    }
    for (const node of nodes.values()) {
      if (draftNodes.has(node.id)) continue;
      requireLayer(marks.length < LIMIT, 'INVALID_DRAFT_GEOMETRY');
      marks.push({ kind: 'node', nodeId: node.id, at: point(node), hidden: hidden(node), color: REMOVED, draft: true });
    }
    keys.push({ color: DRAFT, label: '형상 변경안' });
    if (marks.length > before) keys.push({ color: REMOVED, label: '삭제 예정' });
  }
  requireLayer(marks.length, 'EMPTY_LAYER');
  return { marks, legend: keys };
}

export function visibility(state = {}) {
  const box = normalizeSliceBox(state.slice);
  const index = box.axis === 'x' ? 0 : box.axis === 'y' ? 1 : 2;
  const min = box.enabled ? box.zMin ?? -Infinity : -Infinity;
  const max = box.enabled ? box.zMax ?? Infinity : Infinity;
  const nodes = new Set(state.hiddenNodeIds || []);
  const members = new Set(state.hiddenMemberIds || []);
  const contains = p => p[index] >= min && p[index] <= max;
  function line(a, b) {
    if (contains(a) && contains(b)) return [a, b];
    const d = b[index] - a[index];
    if (!d) return null;
    const from = Math.max(0, ((d > 0 ? min : max) - a[index]) / d);
    const to = Math.min(1, ((d > 0 ? max : min) - a[index]) / d);
    return from < to ? [between(a, b, from), between(a, b, to)] : null;
  }
  function polygon(points) {
    for (const [bound, sign] of [[min, 1], [max, -1]]) {
      if (!Number.isFinite(bound)) continue;
      const output = [];
      let prev = points.at(-1);
      for (const next of points) {
        const inside = sign * (next[index] - bound) >= 0;
        if (inside !== (sign * (prev[index] - bound) >= 0)) {
          output.push(between(prev, next, (bound - prev[index]) / (next[index] - prev[index])));
        }
        if (inside) output.push(next);
        prev = next;
      }
      points = output;
    }
    return points;
  }
  return {
    contains, line, polygon,
    shown: row => !row.hidden && !nodes.has(row.nodeId) && !nodes.has(row.n1)
      && !nodes.has(row.n2) && !members.has(row.memberId),
  };
}

// Picking, highlighting and fitting must use the same clipped boundary.
// Dropping just a hidden corner would create an artificial diagonal.
export function visiblePanelPoints(panel, nodes, visible) {
  if (!panel || hidden(panel)) return [];
  const refs = panel.nodeIds || panel.nodes || panel.corners || [panel.n1, panel.n2, panel.n3, panel.n4];
  if (!Array.isArray(refs) || refs.length < 3) return [];
  const points = [];
  for (const ref of refs) {
    const node = nodes.get(ref) || ref;
    if (!node || hidden(node) || !visible.shown({ nodeId: node.id })) return [];
    const p = Array.isArray(node) ? node : xyz(node);
    if (p.length !== 3 || !p.every(Number.isFinite)) return [];
    points.push(p);
  }
  return visible.polygon(points);
}

export function fitPoints(model, selection, visible) {
  const nodes = byId(model.nodes);
  const members = byId(model.members);
  const points = [];
  function addNode(node) {
    if (node && !hidden(node) && visible.shown({ nodeId: node.id }) && visible.contains(xyz(node))) points.push(xyz(node));
  }
  function addMember(member) {
    if (!member || !nodes.has(member.n1) || !nodes.has(member.n2)) return;
    const row = memberLine(member, nodes);
    if (visible.shown(row)) points.push(...(visible.line(row.a, row.b) || []));
  }
  if (!selection) {
    nodes.forEach(addNode);
    members.forEach(addMember);
  } else {
    const panels = { wall: model.walls, slab: model.slabs, plate: model.plates, shell: model.shells, panel: model.slabPanels };
    for (const { kind, id } of selection) {
      if (kind === 'node') addNode(nodes.get(id));
      else if (kind === 'frame' || kind === 'member') addMember(members.get(id));
      else if (kind === 'load') {
        const load = model.loads?.find(r => r.id === id);
        if (load?.node) addNode(nodes.get(load.node));
        else addMember(members.get(load?.member));
      } else {
        const panel = panels[kind]?.find(r => r.id === id);
        points.push(...visiblePanelPoints(panel, nodes, visible));
      }
    }
  }
  return points;
}

// Fit in the existing viewing direction. Solve the native perspective bounds
// along both screen axes, accounting for depth and non-square viewports.
export function fittedCamera(points, { width, height, focal, basis }, { reserveLabels = false } = {}) {
  requireLayer(width > 0 && height > 0 && focal > 0 && basis, 'VIEWPORT_UNAVAILABLE');
  const lo = [...points[0]], hi = [...points[0]];
  for (const p of points) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], p[i]);
    hi[i] = Math.max(hi[i], p[i]);
  }
  const target = between(lo, hi, 0.5);
  // The touch fit button leaves room for end values and load arrows in CSS
  // pixels. Cap the inset at a quarter of either axis in very small panes.
  const halfSpan = (extent, inset) => reserveLabels
    ? Math.max(extent * 0.25, Math.min(extent * 0.42, extent * 0.5 - inset))
    : extent * 0.42;
  const halfW = halfSpan(width, 36), halfH = halfSpan(height, 47);
  let dist = 2;
  for (const p of points) {
    const d = vsub(p, target);
    dist = Math.max(dist, Math.max(0.1, Math.abs(vdot(d, basis.r)) * focal / halfW,
      Math.abs(vdot(d, basis.u)) * focal / halfH) - vdot(d, basis.f));
  }
  requireLayer(Number.isFinite(dist), 'INVALID_VIEW_BOUNDS');
  return { target, dist };
}
