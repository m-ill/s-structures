import { materialOf } from '../../core/catalogs.js';
import { resolveLoadDirection } from '../../loads/fixedEnd/common.js';
import { buildShellElements } from './shellBatch.js';
import { multiplyVector, recoverMembraneStress } from './shellElementMath.js';

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const zero = () => ({ P: 0, V: 0, M: 0 });
const keys = ['P', 'V', 'M'];
function difference(a, b, length) {
  const norm = v => Math.hypot(v.P, v.V, v.M / length);
  return norm({ P: a.P - b.P, V: a.V - b.V, M: a.M - b.M }) / Math.max(norm(a), norm(b), Number.MIN_VALUE);
}

function componentDifferencesPct(a, b, width) {
  // Suppress round-off in nominally zero components at the section force scale.
  const reference = Math.max(Math.abs(a.P), Math.abs(a.V), Math.abs(a.M) / width,
    Math.abs(b.P), Math.abs(b.V), Math.abs(b.M) / width);
  return Object.fromEntries(keys.map(k => {
    const scale = Math.max(Math.abs(a[k]), Math.abs(b[k]), reference * (k === 'M' ? width : 1) * 1e-8, Number.MIN_VALUE);
    return [k, 100 * Math.abs(a[k] - b[k]) / scale];
  }));
}

function recoverElements(mesh, displacements, elements) {
  const nodes = new Map(mesh.nodes.map(n => [n.id, n]));
  const requests = mesh.shells.map(shell => ({
    formulation: 'shell', input: {
      ...shell,
      nodes: shell.nodeIds.map(id => nodes.get(id)), material: materialOf(mesh.model, shell.matId)
    }
  }));
  const built = buildShellElements(requests);
  return mesh.shells.map((shell, i) => {
    const element = built[i];
    if (!element.ok) throw new Error(element.reason);
    const u = displacements ? shell.nodeIds.flatMap(id => Array.from(displacements[id] ?? []))
      : elements?.[shell.id]?.displacement;
    if (u?.length !== 24 || !Array.from(u).every(Number.isFinite)) throw new Error('WALL_DISPLACEMENTS_REQUIRED');
    return {
      ...shell, nodes: requests[i].input.nodes, membrane: element.membrane,
      local: multiplyVector(element.membrane.transform, u), force: multiplyVector(element.matrix, u)
    };
  });
}

function cutFrame(mesh, horizontal) {
  const n = horizontal ? mesh.zAxis : mesh.xAxis, t = horizontal ? mesh.xAxis : mesh.zAxis;
  return {
    n, t, rotation: cross(n, t), along: horizontal ? 'wallX' : 'wallZ',
    across: horizontal ? 'wallZ' : 'wallX', index: horizontal ? 'j' : 'i',
    grid: horizontal ? mesh.zs : mesh.xs, low: horizontal ? [0, 1] : [0, 3], high: horizontal ? [3, 2] : [1, 2]
  };
}

// Compression positive. M is about n x t, measured at the cut centroid.
function accumulate(out, frame, node, force, sign, centroid, station) {
  const fn = dot(frame.n, force), ft = dot(frame.t, force);
  out.P -= sign * fn;
  out.V += sign * ft;
  out.M += sign * ((node[frame.across] - station) * ft - (node[frame.along] - centroid) * fn
    + dot(frame.rotation, force.slice(3)));
}

function edge(out, e, corners, frame, sign, centroid, station) {
  for (const k of corners) accumulate(out, frame, e.nodes[k], e.force.slice(6 * k, 6 * k + 6), sign, centroid, station);
}

function externalForces(mesh, records, comboId) {
  const applied = new Map(mesh.nodes.map(n => [n.id, Array(6).fill(0)]));
  const combo = mesh.model.loadCombinations.find(c => c.id === comboId);
  if (!combo) throw new Error('UNKNOWN_WALL_COMBINATION');
  for (const l of mesh.model.loads) {
    const direction = resolveLoadDirection(l);
    if (!direction.ok || l.type !== 'nodal') throw new Error('INVALID_WALL_NODAL_LOAD');
    const magnitude = l.P * (combo.factors[l.case] ?? 0);
    direction.global.forEach((v, d) => { applied.get(l.node)[d] += v * magnitude; });
  }
  // At restrained DOFs the net external force includes the support reaction.
  const restrained = new Map(mesh.nodes.filter(n => n.support).map(n => [n.id, Array(6).fill(0)]));
  for (const e of records) e.nodes.forEach((n, k) => {
    const r = restrained.get(n.id);
    if (r) for (let d = 0; d < 6; d++) r[d] += e.force[6 * k + d];
  });
  for (const n of mesh.nodes.filter(n => n.support)) {
    const count = n.support === 'fixed' ? 6 : 3;
    for (let d = 0; d < count; d++) applied.get(n.id)[d] = restrained.get(n.id)[d];
  }
  return applied;
}

// Audit the whole one-sided panel free body, including all regions intersected
// by this line. This avoids treating pier/spandrel interface forces as zero.
function auditEdge(mesh, layer, frame, upperEdge, coordinate, external) {
  const nodal = zero(), expected = zero();
  const centroid = (frame.along === 'wallX' ? mesh.xs : mesh.zs).at(-1) / 2;
  for (const e of layer) edge(nodal, e, upperEdge ? frame.high : frame.low, frame, upperEdge ? 1 : -1, centroid, coordinate);
  for (const n of mesh.nodes) {
    const s = n[frame.across];
    if (upperEdge ? s < coordinate : s > coordinate)
      accumulate(expected, frame, n, external.get(n.id), upperEdge ? -1 : 1, centroid, coordinate);
  }
  return difference(nodal, expected, 2 * centroid);
}

// Isolate the region on one side of a mesh edge. At its lateral interfaces
// the complementary elements exert -K_e u_e on the isolated nodal assembly.
function auditRegion(records, cells, frame, upperEdge, station, centroid, width, external) {
  const cutRow = cells[0][frame.index], regionId = cells[0].regionId;
  const included = e => e.regionId === regionId && (upperEdge ? e[frame.index] <= cutRow : e[frame.index] >= cutRow);
  const forces = new Map();
  for (const e of records.filter(included)) for (const node of e.nodes) {
    if ((upperEdge ? node[frame.across] < station : node[frame.across] > station) && !forces.has(node)) {
      forces.set(node, [...external.get(node.id)]);
    }
  }
  for (const e of records) {
    if (included(e)) continue;
    e.nodes.forEach((node, i) => {
      const load = forces.get(node);
      if (load) for (let k = 0; k < 6; k++) load[k] -= e.force[6 * i + k];
    });
  }
  const expected = zero(), nodal = zero();
  for (const [node, load] of forces) accumulate(expected, frame, node, load, upperEdge ? -1 : 1, centroid, station);
  for (const e of cells) edge(nodal, e, upperEdge ? frame.high : frame.low, frame, upperEdge ? 1 : -1, centroid, station);
  return difference(nodal, expected, width);
}

function integrateStress(out, element, horizontal, r, span, midpoint, centroid, weight) {
  const m = element.membrane;
  for (const q of [-1 / Math.sqrt(3), 1 / Math.sqrt(3)]) {
    const { stress } = recoverMembraneStress(m.frame.projected, element.local, m.material.E, m.material.nu,
      horizontal ? q : r, horizontal ? r : q, m);
    const dA = weight * element.thickness * span / 2;
    const normal = horizontal ? stress.sy : stress.sx;
    out.P -= normal * dA;
    out.V += stress.txy * dA;
    out.M -= normal * dA * (midpoint + q * span / 2 - centroid);
  }
}

export function integrateWallSectionForces({ mesh, displacements, elements, cuts, comboId = 'W1' }) {
  if (!mesh?.ok) throw new Error('VALID_WALL_MESH_REQUIRED');
  const records = recoverElements(mesh, displacements, elements);
  const byCell = new Map(records.map(e => [[e.i, e.j].join(','), e]));
  const loadedNodes = new Set(mesh.model.loads.filter(l => l.P).map(l => l.node));
  const external = externalForces(mesh, records, comboId);
  const demands = [];
  cuts ??= [
    ...mesh.zs.slice(0, -1).map(zCut => ({ zCut, regionKind: 'Pier' })),
    ...mesh.regions.spandrels.map(r => {
      const e = records.find(s => s.regionId === r.id);
      return { xCut: (mesh.xs[e.i] + mesh.xs[e.i + 1]) / 2, regionId: r.id };
    }),
  ];
  for (const cut of cuts) {
    const horizontal = cut.zCut !== undefined;
    if (horizontal === (cut.xCut !== undefined)) throw new Error('WALL_CUT_AXIS_REQUIRED');
    const station = horizontal ? cut.zCut : cut.xCut, f = cutFrame(mesh, horizontal);
    if (!Number.isFinite(station) || station < 0 || station > f.grid.at(-1)) throw new Error('WALL_CUT_OUTSIDE_PANEL');
    const index = station === f.grid.at(-1) ? f.grid.length - 2 : f.grid.findIndex(v => v > station) - 1;
    const start = f.grid[index], end = f.grid[index + 1], fraction = (station - start) / (end - start);
    const layer = records.filter(e => e[f.index] === index);
    const panelEquilibriumRelativeError = Math.max(
      fraction < 1 ? auditEdge(mesh, layer, f, false, start, external) : 0,
      fraction > 0 ? auditEdge(mesh, layer, f, true, end, external) : 0);
    const selected = layer.filter(e => (!cut.regionId || e.regionId === cut.regionId) && (!cut.regionKind || e.regionKind === cut.regionKind));
    if (cut.regionId && !selected.length) throw new Error('WALL_CUT_MISSES_REGION');
    for (const regionId of new Set(selected.map(e => e.regionId))) {
      const cells = selected.filter(e => e.regionId === regionId);
      const span = e => e.nodes[2][f.along] - e.nodes[0][f.along];
      const mid = e => (e.nodes[2][f.along] + e.nodes[0][f.along]) / 2;
      const width = cells.reduce((v, e) => v + span(e), 0), centroid = cells.reduce((v, e) => v + span(e) * mid(e), 0) / width;
      const regionEquilibriumRelativeError = Math.max(
        fraction < 1 ? auditRegion(records, cells, f, false, start, centroid, width, external) : 0,
        fraction > 0 ? auditRegion(records, cells, f, true, end, centroid, width, external) : 0);
      const stress = zero(), nodal = zero();
      const continuous = fraction === 0 && cells.every(e => f.low.every(k =>
        !e.nodes[k].support && !loadedNodes.has(e.nodeIds[k])));
      for (const e of cells) {
        // Within a layer reconstruct the section by interpolating the two
        // one-sided edge resultants, both transported to the requested station.
        edge(nodal, e, f.low, f, fraction - 1, centroid, station);
        edge(nodal, e, f.high, f, fraction, centroid, station);
        // Average the two FE stress traces on a common unloaded interior edge.
        // Keep the one-sided trace at holes, region boundaries and load jumps.
        const neighbor = continuous && byCell.get((horizontal ? [e.i, e.j - 1] : [e.i - 1, e.j]).join(','));
        const shared = neighbor?.regionId === e.regionId;
        integrateStress(stress, e, horizontal, 2 * fraction - 1, span(e), mid(e), centroid, shared ? .5 : 1);
        if (shared) integrateStress(stress, neighbor, horizontal, 1, span(e), mid(e), centroid, .5);
      }
      const differencesPct = componentDifferencesPct(stress, nodal, width);
      const common = {
        regionId, regionKind: cells[0].regionKind, cutId: cut.id ?? cut.cutId ?? (horizontal ? 'z=' : 'x=') + station,
        comboId, cutAxis: horizontal ? 'z' : 'x', centroid: horizontal ? { x: centroid, z: station } : { x: station, z: centroid }, width, thickness: mesh.thickness,
        equilibriumRelativeError: Math.max(regionEquilibriumRelativeError, panelEquilibriumRelativeError),
        regionEquilibriumRelativeError, panelEquilibriumRelativeError,
        nodalRecovery: fraction === 0 || fraction === 1 ? 'mesh-edge' : 'interpolated-edge-resultants',
        differencesPct, stressVsNodalDiffPct: Math.max(...Object.values(differencesPct)), meshHash: mesh.meshHash
      };
      demands.push({ ...common, ...stress, source: 'stress-integration' }, { ...common, ...nodal, source: 'nodal-equilibrium' });
    }
  }
  return demands;
}
