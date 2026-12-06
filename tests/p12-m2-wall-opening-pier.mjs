import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWallOpeningMesh } from '../src/solver/shell/wallOpeningMesh.js';
import { integrateWallSectionForces } from '../src/solver/shell/wallSectionCut.js';
import { reviewWallPiersFromSectionDemands } from '../src/design/rc/wallPierAdapter.js';
import { reviewWallPiers, runElasticAnalysis } from '../src/agentHarness/headlessRuntime.js';
import { getShellWasmStatus } from '../src/solver/shell/shellBatch.js';
import { getSyncWasmSparseBackend } from '../src/compute/backends/wasmCpuBackend.js';
import { analyzeAll } from '../src/solver/linear3dFirstOrder.js';
import { analyzeComponent3D } from '../src/solver/linear3dAssembly.js';
import { materialOf } from '../src/core/catalogs.js';

const near = (actual, expected, tol) => assert.ok(Math.abs(actual - expected) <= tol, actual + ' vs ' + expected);
const solid = { id: 'Solid', width: 2, height: 8, maxElementSize: .25, thickness: .2, loads: { axial: 200, lateral: 10 } };
const before = getSyncWasmSparseBackend().factorStats(), evaluations = getShellWasmStatus().evaluations;
const solved = reviewWallPiers({ panelSpec: solid, cuts: [{ zCut: 0 }, { zCut: 4.125 }] });
assert.equal(solved.ok, true, solved.reason);
assert.equal(solved.demands.length, 4);
for (const d of solved.demands) {
  const moment = 10 * (8 - d.centroid.z);
  const tol = d.source === 'stress-integration' ? .02 : 1e-8;
  near(d.P, 200, 200 * tol);
  near(d.V, 10, 10 * tol);
  near(d.M, moment, moment * tol);
  assert.ok(d.equilibriumRelativeError <= 1e-8);
  assert.ok(d.stressVsNodalDiffPct <= 2);
}
assert.equal(solved.piers[0].status, 'OK');
assert.equal(solved.piers[0].governingSection.cutId, 'z=0');
assert.equal(solved.designTransferAllowed, false);
const after = getSyncWasmSparseBackend().factorStats();
assert.ok(after.createdCount > before.createdCount);
assert.equal(after.liveCount, before.liveCount);
assert.ok(getShellWasmStatus().evaluations > evaluations);

const panelSpec = {
  id: 'Open', width: 7, height: 3, thickness: .2, maxElementSize: .5, origin: [2, 3, 1], plane: 'YZ',
  storyLevels: [1.5], loads: { axial: 200, lateral: 10 }, openings: [
    { id: 'D', kind: 'door', x0: 1, x1: 2, z0: 0, z1: 2 },
    { id: 'A', kind: 'window', x0: 3, x1: 4, z0: .5, z1: 2 },
    { id: 'B', kind: 'window', x0: 5, x1: 6, z0: .5, z1: 2 }]
};
const mesh = generateWallOpeningMesh(panelSpec);
assert.equal(mesh.ok, true, mesh.reason);
assert.equal(mesh.netArea, 16);
assert.equal(mesh.grossArea, 21);
assert.equal(mesh.openingArea, 5);
assert.equal(mesh.regions.piers.length, 4);
assert.equal(mesh.regions.spandrels.length, 5);
const nodes = new Map(mesh.nodes.map(n => [n.id, n]));
assert.equal(new Set(mesh.nodes.map(n => [n.x, n.y, n.z].join(','))).size, nodes.size);
let area = 0;
const edges = new Map();
for (const s of mesh.shells) {
  const corners = s.nodeIds.map(id => nodes.get(id));
  const a = corners[0], b = corners[2];
  area += (b.wallX - a.wallX) * (b.wallZ - a.wallZ);
  const x = (a.wallX + b.wallX) / 2, z = (a.wallZ + b.wallZ) / 2;
  assert.ok(!panelSpec.openings.some(o => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1));
  assert.equal(s.regionKind, panelSpec.openings.some(o => x > o.x0 && x < o.x1) ? 'Spandrel' : 'Pier');
  for (let i = 0; i < 4; i++) {
    const key = [s.nodeIds[i], s.nodeIds[(i + 1) % 4]].sort().join('/');
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
}
assert.equal(area, mesh.netArea);
for (const [key, count] of edges) {
  const [a, b] = key.split('/').map(id => nodes.get(id));
  const x = (a.wallX + b.wallX) / 2, z = (a.wallZ + b.wallZ) / 2;
  const boundary = x === 0 || x === 7 || z === 0 || z === 3 || panelSpec.openings.some(o =>
    ((x === o.x0 || x === o.x1) && z >= o.z0 && z <= o.z1) || ((z === o.z0 || z === o.z1) && x >= o.x0 && x <= o.x1));
  assert.equal(count, boundary ? 1 : 2, key);
}
assert.equal(runElasticAnalysis(mesh.model).ok, true);
const rotated = generateWallOpeningMesh({ ...solid, width: 2, height: 2, maxElementSize: .5,
  xAxis: [1, 1, 0], zAxis: [-1, 1, 2], origin: [5, -2, 3] });
const component = analyzeComponent3D(rotated.nodes, [], rotated.model.loads, {
  shells: rotated.shells, mat: id => materialOf(rotated.model, id)
});
assert.equal(component.ok, true, component.reason);
for (const d of integrateWallSectionForces({mesh:rotated,displacements:component.disp,cuts:[{zCut:.25}]})) {
  near(d.P,200,.001);
  near(d.V,10,.001);
  near(d.M,17.5,.001);
}
const pinned = generateWallOpeningMesh({...panelSpec, baseSupport:'pinned'});
assert.ok(pinned.ok && pinned.nodes.every(n=>n.support===(n.wallZ===0?'pin':null)));
for (const extra of [{ x0: 1.2, x1: 2.4 }, { x0: -1, x1: 1 }, { x0: 0, x1: 7 }, { x0: 1, x1: 1 }]) {
  const bad = generateWallOpeningMesh({
    ...panelSpec, openings: [...panelSpec.openings,
    { id: 'bad', kind: 'window', z0: .5, z1: 1, ...extra }]
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.reason);
}

const request = { panelSpec, cuts: [{ zCut: 1 }, { xCut: 3.25 }, { xCut: 3.5 }] };
const result = analyzeAll(mesh.model, { W: 1 });
assert.equal(result.ok, true);
const demands = integrateWallSectionForces({ mesh, displacements: result.disp, cuts: request.cuts });
const piers = demands.filter(d => d.regionKind === 'Pier' && d.source === 'nodal-equilibrium');
const shear = piers.reduce((sum, d) => sum + d.V, 0);
near(shear, 10, 1e-8);
assert.equal(piers.length, 4);
assert.ok(demands.some(d => d.regionKind === 'Spandrel' && d.cutAxis === 'x'));
assert.ok(demands.filter(d => d.cutId === 'x=3.25').every(d => d.stressVsNodalDiffPct < .001));
assert.ok(demands.every(d => d.equilibriumRelativeError <= 1e-8));
const perturbed = structuredClone(result.disp);
perturbed[mesh.nodes.find(n => n.wallZ === 1.5 && n.wallX === .5).id][1] += .001;
assert.ok(integrateWallSectionForces({ mesh, displacements: perturbed, cuts: [{ zCut: 1 }] })
  .some(d => d.equilibriumRelativeError > 1e-4));
const review = reviewWallPiersFromSectionDemands({ demands, material: mesh.model.materials[0] });
assert.equal(review.piers.length, 4);
assert.ok(review.piers.every(p => p.status === 'OK'));
assert.ok(piers.every(d => d.stressVsNodalDiffPct < .001));
const disputed = reviewWallPiersFromSectionDemands({
  demands: [{ ...piers[0], stressVsNodalDiffPct: 10 }], material: mesh.model.materials[0]
});
assert.equal(disputed.piers[0].status, 'NOT_CHECKED');
const overloaded = reviewWallPiersFromSectionDemands({ demands: [{ ...piers[0], M: 1e9 }], material: mesh.model.materials[0] });
assert.equal(overloaded.piers[0].status, 'NG');

const toolPath = name => fileURLToPath(new URL('../tools/' + name + '.mjs', import.meta.url));
const names = ['sstructures_mesh_wall_panels', 'sstructures_review_wall_piers'];
const rpc = names.map((name, i) => JSON.stringify({
  jsonrpc: '2.0', method: 'tools/call', id: i,
  params: { name, arguments: i ? request : { panelSpec } }
})).join('\n') + '\n';
function execute(script, args, input) {
  const result = spawnSync(process.execPath, [toolPath(script), ...args], { input, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 60000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout.slice(0, 1000));
  return result.stdout.trim();
}
const replies = execute('sstructures-mcp', [], rpc).split('\n').map(line => JSON.parse(line).result);
for (const reply of replies) {
  assert.equal(reply.isError, false, reply.structuredContent.reason);
  assert.equal(reply.structuredContent.meshHash, mesh.meshHash);
}
assert.equal(replies[0].structuredContent.model.shells.length, mesh.shells.length);
assert.deepEqual(replies[1].structuredContent.summary, review.summary);
const dir = mkdtempSync(join(tmpdir(), 'wall-cli-'));
try {
  const input = join(dir, 'wall.json');
  writeFileSync(input, JSON.stringify(request));
  for (const command of ['mesh-wall', 'review-wall']) {
    const v = JSON.parse(execute('sstructures-agent', [command, '--input', input]));
    assert.deepEqual(v, replies[command === 'mesh-wall' ? 0 : 1].structuredContent);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('PASS p12-m2-wall-opening-pier', JSON.stringify({
  solidMaxEquilibrium: Math.max(...solved.demands.map(d => d.equilibriumRelativeError)),
  solidMaxDifferencePct: Math.max(...solved.demands.map(d => d.stressVsNodalDiffPct)),
  openMaxEquilibrium: Math.max(...demands.map(d => d.equilibriumRelativeError)),
  openPierShear: shear, openPierMaxDifferencePct: Math.max(...piers.map(d => d.stressVsNodalDiffPct)),
  openMaxDifferencePct: Math.max(...demands.map(d => d.stressVsNodalDiffPct))
}));
