import { createModel } from '../../core/modelFactory.js';
import { validateModel } from '../../core/validation.js';
import { stableHash } from '../../core/stableHash.js';
import { resolveLoadDirection } from '../../loads/fixedEnd/common.js';

const positive = value => Number.isFinite(value) && value > 0;
function requireValue(condition, reason) {
  if (!condition) throw new Error(reason);
}

function vector(input) {
  const v = Array.isArray(input) ? input : [input?.x, input?.y, input?.z];
  requireValue(v.length === 3 && v.every(Number.isFinite), 'INVALID_WALL_VECTOR');
  return v;
}

function unit(input) {
  const v = vector(input);
  const norm = Math.hypot(...v);
  requireValue(positive(norm), 'INVALID_WALL_AXIS');
  return v.map(c => c / norm);
}

function grid(values, size) {
  const breaks = [...new Set(values)].sort((a, b) => a - b);
  const result = [breaks[0]];
  for (let i = 1; i < breaks.length; i++) {
    const span = breaks[i] - breaks[i - 1];
    const count = Math.max(1, Math.ceil(span / size));
    requireValue(result.length + count <= 100001, 'WALL_MESH_TOO_LARGE');
    for (let k = 1; k < count; k++) result.push(breaks[i - 1] + span * k / count);
    result.push(breaks[i]);
  }
  return result;
}

// A region is a connected group of cells of the same kind. Use edge adjacency
// so disconnected lintels/sills never acquire the same section identifier.
function labelRegions(cells) {
  const regions = { piers: [], spandrels: [] };
  for (const shell of cells.values()) {
    if (shell.regionId) continue;
    const pier = shell.regionKind === 'Pier';
    const list = pier ? regions.piers : regions.spandrels;
    const id = (pier ? 'P' : 'SP') + (list.length + 1);
    const region = { id, kind: shell.regionKind, shellIds: [] };
    list.push(region);
    shell.regionId = id;
    const pending = [shell];
    while (pending.length) {
      const s = pending.pop();
      region.shellIds.push(s.id);
      for (const [i, j] of [[s.i - 1, s.j], [s.i + 1, s.j], [s.i, s.j - 1], [s.i, s.j + 1]]) {
        const next = cells.get([i, j].join(','));
        if (next && !next.regionId && next.regionKind === region.kind) {
          next.regionId = id;
          pending.push(next);
        }
      }
    }
  }
  return regions;
}

// Loads accept native directional nodal forces or top-edge totals (kN,
// axial positive in compression and lateral positive along panel x).
function wallLoads(input, nodes, xs, zs, shells, xAxis, zAxis) {
  if (Array.isArray(input)) {
    const ids = new Set(nodes.map(n => n.id));
    return input.map((l, i) => {
      requireValue(l?.type === 'nodal' && ids.has(l.node) && Number.isFinite(l.P)
        && (!l.case || l.case === 'W'), 'INVALID_WALL_NODAL_LOAD');
      const load = { ...l, id: l.id ?? 'L' + i, case: 'W' };
      if (typeof load.dir === 'string' && /^[xyz]$/.test(load.dir)) load.dir = '+' + load.dir;
      requireValue(resolveLoadDirection(load).ok, 'INVALID_WALL_LOAD_DIRECTION');
      return load;
    });
  }
  requireValue(input && typeof input === 'object' && Object.keys(input).every(k => ['axial', 'lateral'].includes(k))
    && Object.values(input).every(Number.isFinite), 'INVALID_WALL_TOP_LOAD');
  const loads = [], tributary = new Map();
  let loadedWidth = 0;
  for (const s of shells.filter(s => s.j === zs.length - 2)) {
    const length = xs[s.i + 1] - xs[s.i];
    loadedWidth += length;
    for (const id of s.nodeIds.slice(2)) tributary.set(id, (tributary.get(id) ?? 0) + length / 2);
  }
  for (const node of nodes.filter(n => tributary.has(n.id))) {
    const weight = tributary.get(node.id) / loadedWidth;
    for (let d = 0; d < 3; d++) {
      const force = weight * ((input.lateral ?? 0) * xAxis[d] - (input.axial ?? 0) * zAxis[d]);
      if (force) loads.push({
        id: 'L' + loads.length, node: node.id, case: 'W', type: 'nodal',
        dir: (force < 0 ? '-' : '+') + 'xyz'[d], P: Math.abs(force)
      });
    }
  }
  return loads;
}

export function generateWallOpeningMesh(spec = {}) {
  try {
    const { id: panelId = 'Wall', width, height, thickness, openings = [], storyLevels = [],
      maxElementSize = Math.min(width, height) / 4, plane = 'XZ', baseSupport = 'fixed', matId = 'wall-concrete' } = spec;
    requireValue([width, height, thickness, maxElementSize, width * height].every(positive), 'INVALID_WALL_DIMENSIONS');
    requireValue([panelId, matId].every(id => typeof id === 'string' && id.trim() === id && id.length > 0), 'INVALID_WALL_ID');
    requireValue(['XZ', 'YZ'].includes(plane) && ['fixed', 'pinned'].includes(baseSupport), 'INVALID_WALL_FRAME_OR_SUPPORT');
    const origin = vector(spec.origin ?? [0, 0, 0]);
    const xAxis = unit(spec.xAxis ?? (plane === 'XZ' ? [1, 0, 0] : [0, 1, 0]));
    const zAxis = unit(spec.zAxis ?? [0, 0, 1]);
    requireValue(Math.abs(xAxis.reduce((v, c, i) => v + c * zAxis[i], 0)) < 1e-12, 'WALL_AXES_NOT_ORTHOGONAL');
    requireValue(Array.isArray(storyLevels) && storyLevels.every(z => Number.isFinite(z) && z >= 0 && z <= height), 'INVALID_STORY_LEVEL');
    requireValue(Array.isArray(openings), 'INVALID_WALL_OPENINGS');
    for (const [i, o] of openings.entries()) {
      requireValue([o.x0, o.x1, o.z0, o.z1].every(Number.isFinite) && o.x0 > 0 && o.x1 < width && o.x1 > o.x0
        && o.z0 >= 0 && o.z1 <= height && o.z1 > o.z0 && o.z1 - o.z0 < height
        && ['window', 'door'].includes(o.kind), 'INVALID_WALL_OPENING');
      requireValue(!openings.slice(0, i).some(p => o.x0 <= p.x1 && p.x0 <= o.x1 && o.z0 <= p.z1 && p.z0 <= o.z1),
        'WALL_OPENINGS_OVERLAP_OR_TOUCH');
    }
    const xs = grid([0, width, ...openings.flatMap(o => [o.x0, o.x1])], maxElementSize);
    const zs = grid([0, height, ...storyLevels, ...openings.flatMap(o => [o.z0, o.z1])], maxElementSize);
    requireValue((xs.length - 1) * (zs.length - 1) <= 100000, 'WALL_MESH_TOO_LARGE');
    const nodes = [], byIndex = new Map(), cells = new Map();
    function node(i, j) {
      const key = [i, j].join(',');
      if (!byIndex.has(key)) {
        const [x, y, z] = origin.map((v, k) => v + xs[i] * xAxis[k] + zs[j] * zAxis[k]);
        const n = {
          id: panelId + '-N' + i + '-' + j, i, j, wallX: xs[i], wallZ: zs[j], x, y, z,
          support: j === 0 ? (baseSupport === 'fixed' ? 'fixed' : 'pin') : null
        };
        byIndex.set(key, n);
        nodes.push(n);
      }
      return byIndex.get(key).id;
    }
    for (let i = 0; i < xs.length - 1; i++) {
      const projected = openings.filter(o => xs[i] >= o.x0 && xs[i + 1] <= o.x1);
      for (let j = 0; j < zs.length - 1; j++) {
        if (projected.some(o => zs[j] >= o.z0 && zs[j + 1] <= o.z1)) continue;
        cells.set([i, j].join(','), {
          id: panelId + '-S' + i + '-' + j, i, j, thickness, matId, formulation: 'shell',
          nodeIds: [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)], regionKind: projected.length ? 'Spandrel' : 'Pier'
        });
      }
    }
    const regions = labelRegions(cells), shells = [...cells.values()];
    const material = { version: 1, kind: 'concrete', E: 30000, nu: 0.2, fy: 400, density: 0, ...spec.material, id: matId };
    material.fc ??= material.fck ?? 24;
    material.fck ??= material.fc;
    material.G ??= material.E / (2 * (1 + material.nu));
    requireValue([material.E, material.G, material.fc, material.fy].every(positive)
      && Number.isFinite(material.nu) && material.nu >= 0 && material.nu < 0.5
      && Number.isFinite(material.density) && material.density >= 0, 'INVALID_WALL_MATERIAL');
    const model = createModel({
      nodes, shells, materials: [material], loads: wallLoads(spec.loads ?? {}, nodes, xs, zs, shells, xAxis, zAxis),
      loadCases: [{ id: 'W', type: 'live', name: 'Wall loads' }],
      loadCombinations: [{ id: 'W1', type: 'strength', factors: { W: 1 } }],
      analysisSettings: { pDeltaMethod: 'off', responseSpectrum: { enabled: false }, useSparseSolver: true }
    });
    const validation = validateModel(model);
    if (!validation.ok) return { ok: false, reason: validation.errors[0].code };
    const grossArea = width * height, openingArea = openings.reduce((a, o) => a + (o.x1 - o.x0) * (o.z1 - o.z0), 0);
    return {
      ok: true, panelId, meshHash: stableHash({ nodes, shells }), nodes, shells, regions, xs, zs, xAxis, zAxis,
      thickness, grossArea, openingArea, netArea: grossArea - openingArea, model
    };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
