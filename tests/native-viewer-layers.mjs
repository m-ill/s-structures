import assert from 'node:assert/strict';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { installNativeLayers } from '../src/viewer/nativeLayers.js';
import { buildNativeLayer, fittedCamera, fitPoints, visibility } from '../src/viewer/nativeLayerScene.js';
import { paintLayers } from '../src/viewer/nativeLayerPaint.js';

const model = {
  nodes: [
    { id: 'I', x: 1, y: 3, z: 5 }, { id: 'J', x: 9, y: 7, z: -3 },
    { id: 'K', x: 8, y: 3, z: -3 }, { id: 'H', x: 1000, y: 1, z: 1, hidden: true },
  ],
  members: [{ id: 'm:1.2', n1: 'I', n2: 'J' }],
  loads: [{ id: 'L', member: 'm:1.2' }],
  walls: [{ id: 'W', nodeIds: ['I', 'J', 'K'] }],
};
const original = structuredClone(model);
const segment = { kind: 'segment', memberId: 'm:1.2', from: 0.25, to: 0.75 };
const arrow = { kind: 'arrow', nodeId: 'I', direction: [0, 0, -25], length: 2, magnitude: 12, unit: 'kN' };
const input = {
  id: 'draft', owner: 'loads', items: [
    segment, arrow, { ...arrow, magnitude: 120 }, { kind: 'text', memberId: 'm:1.2', t: 1, text: 'J단' },
    { kind: 'node', nodeId: 'J' }, { kind: 'polygon', points: [[1, 3, 5], [9, 7, -3], [8, 3, -3]] },
    { kind: 'member', memberId: 'm:1.2' },
  ], legend: [{ label: '보강', color: '#a25236' }],
};
const scene = buildNativeLayer(input, model);
assert.deepEqual(scene.marks[0].a, [3, 4, 3]);
assert.deepEqual(scene.marks[0].b, [7, 6, -1]);
assert.deepEqual(scene.marks[1].a, [1, 3, 7]);
assert.deepEqual(scene.marks[1].b, [1, 3, 5]);
assert.deepEqual(scene.marks[1].a, scene.marks[2].a);
assert.equal(scene.marks[2].text, '120 kN');
assert.deepEqual(scene.marks[3].at, [9, 7, -3]);

const slice = { enabled: true, zMin: 2, zMax: 0 };
const visible = visibility({ slice });
assert.deepEqual(visible.line([1, 3, 5], [9, 7, -3]), [[4, 4.5, 2], [6, 5.5, 0]]);
assert.deepEqual(visible.line([9, 7, -3], [1, 3, 5]), [[6, 5.5, 0], [4, 4.5, 2]]);
assert.equal(visible.line([0, 0, -1], [1, 1, -1]), null);
const polygon = visible.polygon(scene.marks[5].points);
assert.equal(polygon.length, 4);
assert.ok(polygon.every(visible.contains));
assert.equal(visibility({ hiddenMemberIds: ['m:1.2'] }).shown(scene.marks[0]), false);
assert.equal(visibility({ hiddenNodeIds: ['I'] }).shown(scene.marks[0]), false);
assert.deepEqual(fitPoints(model, [{ kind: 'load', id: 'L' }], visible), [[4, 4.5, 2], [6, 5.5, 0]]);
assert.deepEqual(fitPoints(model, [{ kind: 'wall', id: 'W' }], visible), polygon);
assert.ok(fitPoints(model, null, visibility()).every(p => p[0] < 10));

const camera = { target: [0, 0, 0], dist: 50, yaw: 1, pitch: 0.25 };
let width = 500, height = 210, dpr = 1.5;
const basis = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1] };
const view = () => ({ width, height, dpr, basis, camera, focal: 600, project([x,y,z]) {
  const depth = camera.dist - z + camera.target[2];
  if (depth < 0.05) return null;
  return [width / 2 + (x - camera.target[0]) * 600 / depth, height / 2 - (y - camera.target[1]) * 600 / depth, depth];
} });
const calls = [];
const ctx = new Proxy({}, { get: (_, key) => (...args) => calls.push([key, ...args]) });
const canvas = { style: {}, getContext: () => ctx };
function testProjection() {
  calls.length = 0;
  paintLayers(canvas, view(), { slice }, [scene]);
  assert.deepEqual(calls[0], ['setTransform', dpr, 0, 0, dpr, 0, 0]);
  assert.deepEqual(calls.find(c => c[0] === 'moveTo'), ['moveTo', ...view().project([4, 4.5, 2]).slice(0, 2)]);
  assert.deepEqual(calls.find(c => c[0] === 'lineTo'), ['lineTo', ...view().project([6, 5.5, 0]).slice(0, 2)]);
  assert.equal(canvas.width, Math.floor(width * dpr));
  assert.equal(canvas.height, Math.floor(height * dpr));
}
testProjection();
camera.target = [2, 4, 1];
width = 170; height = 450; dpr = 1.25;
testProjection();
const points = fitPoints(model, null, visibility());
Object.assign(camera, fittedCamera(points, view()));
for (const p of points) {
  const [x, y] = view().project(p);
  assert.ok(x >= 0 && y >= 0 && x <= width && y <= height);
}

for (const [w,h] of [[320,294],[568,106],[1024,418]]) {
  const snapshot = { ...view(), width:w, height:h };
  const result = fittedCamera(points, snapshot, { reserveLabels: true });
  assert.ok(result.dist >= fittedCamera(points, snapshot).dist);
  for (const [x,y,z] of points) {
    const k = snapshot.focal / (result.dist - z + result.target[2]);
    assert.ok(w/2 - Math.abs((x - result.target[0])*k) >= Math.min(36,w/4)-1e-8);
    assert.ok(h/2 - Math.abs((y - result.target[1])*k) >= Math.min(47,h/4)-1e-8);
  }
}

const source = { sessionId: 'session1', modelId: 'model1', inputHash: 'hash1', items: [] };
let result = { analysisRunId: 'r1', resultId: 'c1', comboId: 'c1', inputHash: 'case-hash', modelInputHash: 'hash1' };
let identityReads = 0, resultReads = 0;
const budget = createResourceBudget();
const target = {
  SStructuresResourceBudget: budget,
  SStructuresNativeRuntime: { getViewport: view, model: () => model },
  SStructuresAgent: { getSelection() { identityReads++; return source; } },
  SStructuresNativeAgentControls: { getDisplayedResult() { resultReads++; return result; } },
  draw() { this.SStructuresViewerLayers.render(); },
};
const api = installNativeLayers(target, {});
const initial = structuredClone(camera);
assert.equal(api.showLayer(input).ok, true);
assert.equal(api.showLayer({ ...input, owner: 'review', draftId: 'd1' }).ok, true);
assert.deepEqual(initial, camera);
const reject = (item, code) => assert.equal(api.showLayer({ ...input, items: [item] }).code, code);
reject({ ...segment, from: 1.5 }, 'INVALID_MEMBER_STATION');
reject({ ...segment, to: 0 }, 'INVALID_MEMBER_STATION');
reject({ ...segment, memberId: 'absent' }, 'MEMBER_NOT_FOUND');
reject({ ...arrow, direction: [0, 0, 0] }, 'INVALID_ARROW_VECTOR');
reject({ ...arrow, magnitude: NaN }, 'INVALID_ARROW_MAGNITUDE');
reject({ ...arrow, nodeId: 'absent' }, 'NODE_NOT_FOUND');
reject({ ...segment, color: 'url(javascript:foo)' }, 'INVALID_LAYER_COLOR');
reject({ kind: 'text', at: [0, Infinity, 1], text: 'bad' }, 'INVALID_LAYER_POINT');
reject({ kind: 'script' }, 'INVALID_LAYER_KIND');
assert.equal(api.showLayer({ ...input, items: new Array(3) }).code, 'INVALID_LAYER_KIND');
assert.equal(api.showLayer({ ...input, inputHash: 'old' }).code, 'STALE_INPUT');
assert.equal(api.showLayer({ ...input, sessionId: 'other' }).code, 'PROJECT_CHANGED');
assert.equal(api.showLayer({ ...input, comboId: 'c2' }).code, 'STALE_RESULT');
assert.equal(api.showLayer({ ...input, analysisRunId: 'r2' }).code, 'STALE_RESULT');
assert.equal(api.getLayerState().layers[0].itemCount, input.items.length);
assert.equal(api.clearLayer({ owner: 'review', draftId: 'previous' }).cleared, 0);
assert.equal(api.clearLayer({ id: input.id }).code, 'LAYER_OWNER_REQUIRED');
assert.equal(api.clearLayer({ owner: 'review', draftId: 'd1' }).cleared, 1);

assert.equal(api.showLayer({ ...input, owner: 'results', ...result }).ok, true);
const reads = [identityReads, resultReads];
for (let i = 0; i < 15; i++) api.render();
assert.deepEqual([identityReads, resultReads], reads);
result = { ...result, analysisRunId: 'r2' };
assert.deepEqual(api.getLayerState().layers.map(row => row.owner), ['loads']);
result = { ...result, analysisRunId: null, inputHash: 'hash1' };
assert.equal(api.showLayer({ ...input, owner: 'native-results', ...result }).ok, true);
target.__SStructuresResultRevision = 2;
target.draw();
assert.deepEqual(api.getLayerState().layers.map(row => row.owner), ['loads']);
result = null;
assert.equal(api.showLayer({ ...input, comboId: 'c1' }).code, 'RESULT_REQUIRED');
assert.equal(api.fitToSelection().code, 'EMPTY_SELECTION');
source.items = [{ kind: 'node', id: 'I' }];
assert.deepEqual(api.fitToSelection().camera.target, [1, 3, 5]);
assert.deepEqual(api.fitToModel().camera.target, [5, 5, 1]);
assert.equal(camera.yaw, initial.yaw);
assert.equal(camera.pitch, initial.pitch);

const geometry = { nodes: model.nodes.slice(0, 2), members: model.members };
assert.equal(api.showLayer({ owner: 'geometry', id: 'preview', draftId: 'p1', geometry }).ok, true);
assert.equal(api.showLayer({ owner: 'geometry', id: 'preview', draftId: 'p2',
  geometry: { nodes: geometry.nodes.slice(1), members: model.members } }).code, 'NODE_NOT_FOUND');
assert.equal(api.getLayerState().layers.at(-1).draftId, 'p1');
source.modelId = 'model2';
api.syncModel(source);
assert.equal(api.getLayerState().layers.length, 0);
assert.equal(api.showLayer(input).ok, true);
source.inputHash = 'hash2';
api.syncModel(source);
assert.equal(api.getLayerState().layers.length, 0);
assert.deepEqual(model, original);
assert.equal(budget.snapshot().totalBytes, 0);
api.dispose();
assert.equal(target.SStructuresViewerLayers, undefined);
console.log('Native layer geometry, projection, fit, lifecycle and validation passed.');
