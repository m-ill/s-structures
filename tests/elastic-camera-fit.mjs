import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createModel } from '../src/core/model.js';
import { createIndexStartupSampleModel as sample } from '../src/examples/indexStartupSample.js';
import { createIndexAgentApi } from '../src/ui/indexAgentApi.js';
import { createProductBook, installIndexNativePersistence } from '../src/ui/indexNativePersistence.js';
import { installNativeLayers } from '../src/viewer/nativeLayers.js';
import { reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';

const reconstructed = () => reconstructionBook().pages[0].model;
const pan = () => ({ yaw: 0.3, pitch: -0.2, target: [19, 7, 6], dist: 11 });
function fixture(initial = createModel()) {
  const camera = pan();
  const storage = new Map(), fits = [], events = [];
  const target = {
    model: () => initial, draw() {},
    localStorage: {
      setItem(k, v) { storage.set(k, v); },
      getItem(k) { return storage.get(k); },
    },
    reanalyze() { events.push('solve'); return { ok: true }; },
    SStructuresNativeRuntime: {
      model: () => initial,
      getViewport: () => ({ camera, width: 900, height: 650, focal: 850,
        basis: { r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0] } }),
    },
  };
  const agent = target.SStructuresAgent = createIndexAgentApi(target);
  const layers = installNativeLayers(target, {});
  const fit = layers.fitToModel;
  layers.fitToModel = input => {
    fits.push(input);
    events.push('fit');
    return fit(input);
  };
  const files = installIndexNativePersistence(target);
  return { target, agent, files, camera, fits, events };
}

test('first open and actual project changes frame all nodes in the existing direction', () => {
  const { agent, camera, fits, events } = fixture();
  agent.setModel(reconstructed());
  assert.deepEqual(events, ['solve', 'fit']);
  assert.deepEqual(fits, [{ reserveLabels: true }]);
  assert.deepEqual(camera.target, [2.3, 3.4, 4.8]);
  assert.equal(camera.yaw, pan().yaw);
  assert.equal(camera.pitch, pan().pitch);
  const next = agent.getModel();
  next.meta.projectId = 'another';
  for (const n of next.nodes) n.x += 100;
  agent.execute('setModel', { model: next });
  assert.equal(fits.length, 2);
  assert.deepEqual(camera.target, [102.3, 3.4, 4.8]);
  const previous = structuredClone(camera);
  agent.setModel(createModel());
  assert.deepEqual(camera, previous);
  assert.equal(fits.length, 2);
});

test('reanalysis, edits, reordering and assigning an ID to the same drawing preserve pan and zoom', () => {
  const { agent, fits, camera } = fixture(sample());
  const changed = agent.getModel();
  changed.projectName = 'Edited';
  changed.nodes.reverse();
  changed.nodes[0].x += 0.1;
  changed.meta = { projectId: 'same-drawing' };
  agent.setModel(changed);
  agent.setModel(agent.getModel());
  agent.execute('setAnalysisSetting', { key: 'includeSelfWeight', value: true });
  assert.equal(fits.length, 0);
  assert.deepEqual(camera, pan());
  agent.setModel(reconstructed());
  Object.assign(camera, pan());
  const edited = agent.getModel();
  edited.loads[0].P *= 2;
  agent.execute('setModel', { model: edited });
  assert.deepEqual(camera, pan());
  assert.equal(fits.length, 1);
});

test('camera supplied by the agent, host or active Book page prevents automatic fitting', () => {
  const { agent, files, target, camera, fits } = fixture();
  agent.setModel({ ...reconstructed(), viewerState: { camera: pan() } });
  agent.execute('setModel', { model: sample(), camera: pan() });
  const book = reconstructionBook();
  book.pages[0].camera = pan();
  files.importBook(JSON.stringify({ book }));
  target.SStructuresViewerState.camera = structuredClone(camera);
  files.loadExample();
  assert.deepEqual(camera, pan());
  assert.deepEqual(target.SStructuresViewerState.camera, pan());
  assert.equal(fits.length, 0);
  target.SStructuresViewerState.camera = null;
  files.importBook(reconstructionBook());
  assert.equal(fits.length, 1);
});

test('Book and autosave imports fit only successful replacements and never schedule a second fit', async () => {
  const { target, files, fits, camera } = fixture(sample());
  const source = reconstructionBook();
  files.importBook(source);
  files.saveAutosave();
  files.loadExample();
  files.restoreAutosave();
  assert.equal(fits.length, 3);
  Object.assign(camera, pan());
  files.importBook(source);
  const before = structuredClone(target.model());
  const other = createProductBook(sample());
  target.reanalyze = () => ({ ok: false });
  assert.throws(() => files.importBook(other), { code: 'NATIVE_PERSISTENCE_ROLLBACK' });
  other.pages[0].model.nodes[0].x++;
  assert.throws(() => files.importBook(other), { code: 'PRODUCT_MODEL_SIGNATURE_MISMATCH' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(target.model(), before);
  assert.deepEqual(camera, pan());
  assert.equal(fits.length, 3);
});

test('a nested model switch owns its view, and a missing viewer does not prevent loading', () => {
  const { target, agent, camera, fits } = fixture();
  target.reanalyze = () => {
    target.reanalyze = () => ({ ok: true });
    agent.setModel({ ...sample(), camera: pan() });
  };
  agent.setModel(reconstructed());
  assert.equal(agent.getModel().nodes.length, 8);
  assert.equal(fits.length, 0);
  assert.deepEqual(camera, pan());
  target.SStructuresViewerLayers.dispose();
  agent.setModel(reconstructed());
  assert.equal(agent.getModel().nodes.length, 24);
});
