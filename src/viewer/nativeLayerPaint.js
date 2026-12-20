import { visibility } from './nativeLayerScene.js';

function stroke(ctx, a, b, color, width, dash = [], alpha = 1) {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

function label(ctx, text, p, color) {
  ctx.font = '600 12px "Segoe UI","Malgun Gothic",sans-serif';
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 3;
  ctx.strokeText(text, p[0] + 7, p[1] - 7);
  ctx.fillStyle = color;
  ctx.fillText(text, p[0] + 7, p[1] - 7);
}

function arrow(ctx, a, b, row) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const length = Math.min(9, 0.42 * Math.hypot(b[0] - a[0], b[1] - a[1]));
  stroke(ctx, a, b, row.color, 2);
  ctx.beginPath();
  ctx.moveTo(b[0], b[1]);
  for (const k of [-0.44, 0.44]) {
    ctx.lineTo(b[0] - length * Math.cos(angle + k), b[1] - length * Math.sin(angle + k));
  }
  ctx.fillStyle = row.color;
  ctx.fill();
  if (row.text) label(ctx, row.text, a, row.color);
}

function paintMark(ctx, row, viewport, visible) {
  if (!visible.shown(row)) return;
  const { kind, color } = row;
  const { project } = viewport;
  if (kind === 'polygon') {
    const outline = visible.polygon(row.points).map(p => project(p));
    if (outline.length < 3 || outline.includes(null)) return;
    ctx.beginPath();
    ctx.moveTo(outline[0][0], outline[0][1]);
    for (const p of outline.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.globalAlpha = 0.15;
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  if (row.at && !visible.contains(row.at)) return;
  if (kind === 'node' || kind === 'text') {
    const p = project(row.at);
    if (!p) return;
    if (kind === 'text') return label(ctx, row.text, p, color);
    ctx.beginPath();
    ctx.arc(p[0], p[1], row.draft ? 4 : 8, 0, 2 * Math.PI);
    ctx.lineWidth = row.draft ? 1.5 : 2.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    return;
  }
  const line = visible.line(row.a, row.b);
  if (!line) return;
  const a = project(line[0]), b = project(line[1]);
  if (!a || !b) return; // Native members with either endpoint behind the camera are also skipped.
  if (kind === 'arrow') return arrow(ctx, a, b, row);
  if (kind === 'draft' || kind === 'removed') return stroke(ctx, a, b, color, 2, [6, 4]);
  // A transparent band leaves native results and the gold selection readable.
  stroke(ctx, a, b, color, kind === 'segment' ? 11 : 8, [], 0.42);
  stroke(ctx, a, b, color, 1.8, kind === 'segment' ? [5, 4] : []);
}

// The legacy canvas has no story clipping. For a clipped read-only view, draw
// just the visible part of the wireframe and use those same segments for picks.
function clippedWireframe(ctx, model, viewport, visible, selected) {
  const hits = [];
  const nodeIds = new Set(selected.filter(row => row.kind === 'node').map(row => row.id));
  const memberIds = new Set(selected.filter(row => row.kind === 'frame').map(row => row.id));
  const positions = new Map();
  for (const node of model.nodes || []) {
    if (!node.hidden && node.visible !== false && visible.shown({ nodeId: node.id })) {
      positions.set(node.id, [node.x, node.y, node.z ?? 0]);
    }
  }
  ctx.fillStyle = '#f6f9fc';
  ctx.fillRect(0, 0, viewport.width, viewport.height);
  for (const member of model.members || []) {
    if (!positions.has(member.n1) || !positions.has(member.n2) || member.hidden || member.visible === false
      || !visible.shown({ memberId: member.id })) continue;
    const line = visible.line(positions.get(member.n1), positions.get(member.n2));
    if (!line) continue;
    const a = viewport.project(line[0]), b = viewport.project(line[1]);
    if (!a || !b) continue;
    const active = memberIds.has(member.id);
    stroke(ctx, a, b, active ? '#e8a11c' : '#00467f', active ? 5 : 3.5);
    hits.push({ kind: 'frame', id: member.id, a, b });
  }
  for (const [id, point] of positions) {
    if (!visible.contains(point)) continue;
    const a = viewport.project(point);
    if (!a) continue;
    ctx.beginPath();
    ctx.arc(a[0], a[1], nodeIds.has(id) ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.strokeStyle = nodeIds.has(id) ? '#e8a11c' : '#00467f';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    hits.push({ kind: 'node', id, a, b: a });
  }
  return hits;
}

export function paintLayers(canvas, view, state, layers, clipped) {
  const { width, height, dpr = 1 } = view;
  const pixelWidth = Math.floor(width * dpr), pixelHeight = Math.floor(height * dpr);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = ctx.lineJoin = 'round';
  const visible = visibility(state);
  let hits = null;
  if (clipped) {
    hits = clippedWireframe(ctx, clipped.model, view, visible, clipped.selected);
    ctx.save();
    clipped.drawExtras?.(ctx, visible);
    ctx.restore();
  }
  for (const layer of layers) for (const row of layer.marks) paintMark(ctx, row, view, visible);
  return hits;
}
