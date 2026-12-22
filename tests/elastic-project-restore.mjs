import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApiClient } from '../src/app/apiClient.js';
import { mountModelerHostView } from '../src/app/modelerHost.js';
import { createPersistenceClient } from '../src/app/persistenceClient.js';
import { createTwoStoryElasticFrameModel, SCHEMA_VERSION } from '../src/index.js';
import { createFakeIndexDocument } from './helpers/fakeIndexDom.mjs';
import { createFakeWindow } from './helpers/fakeAppWindow.mjs';
import { bootTestApp, registerAndLogin } from './helpers/serverTestApp.mjs';

async function until(predicate) {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (predicate()) return;
    await delay(10);
  }
  assert.fail('Timed out waiting for modeler state.');
}

const app = await bootTestApp({ host: '127.0.0.1' });
try {
  const { token } = await registerAndLogin(app, 'restore-fixture@example.com');
  const api = createApiClient({ baseUrl: app.baseUrl, token });
  const create = async name => (await api.post('/api/projects', { body: { name } })).project.id;
  const id = await create('Project with history');
  const other = await create('Empty project');
  const revisions = `/api/projects/${id}/revisions`;
  const model = createTwoStoryElasticFrameModel();
  const named = name => ({ ...model, meta: { ...model.meta, name } });
  const client = createPersistenceClient(api);
  await client.saveToServer(id, named('First'));
  await client.saveToServer(id, named('Second'), { parentRev: 1 });
  const document = createFakeIndexDocument();
  const window = createFakeWindow();
  const container = document.createElement('div');
  const storage = new Map();
  window.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  let active = null;
  const session = {
    setCurrentProject(projectId) { active = projectId; },
    getState() { return { currentProjectId: active }; },
  };
  const role = name => container.querySelector(`[data-role="modeler-${name}"]`);
  function open(projectId, options = {}) {
    const state = { model: named('Default'), applied: [], writes: [] };
    const view = mountModelerHostView(container, {
      document, window, session, params: { projectId },
      api: {
        get: options.get ?? api.get,
        post(path, params) {
          state.writes.push(params.body);
          return api.post(path, params);
        },
      },
      modelerBridgeFactory: () => ({
        getModel: () => options.read?.() ?? Promise.resolve(state.model),
        async setModel(model) {
          state.applied.push(model.meta?.name);
          if (!options.ignoreApply) state.model = model;
        },
      }),
    });
    const frame = role('frame');
    const button = role('save');
    assert.equal(button.disabled, true);
    assert.equal(frame.inert, true);
    frame.dispatchEvent({ type: 'load' });
    return { view, state, frame, button };
  }
  async function assertBlocked({ view, frame, button, state }) {
    assert.equal(frame.inert, true);
    assert.equal(button.disabled, true);
    assert.equal(await view.saveProjectRevision(), null);
    assert.equal(view.markUnsaved(), false);
    assert.equal(await view.flushAutosave(), null);
    assert.equal(view.getLastSavedRev(), null);
    window.dispatchEvent({ type: 'keydown', key: 's', ctrlKey: true });
    await delay(0);
    assert.equal(state.writes.length, 0);
    assert.equal(storage.size, 0);
  }

  // Delay the latest payload until a different project is fully mounted.
  const pending = Promise.withResolvers();
  let requested = false;
  const old = open(id, { get: path => {
    if (path !== revisions + '/2') return api.get(path);
    requested = true;
    return pending.promise;
  } });
  await until(() => requested);
  await assertBlocked(old);
  old.view.unmount();
  const fresh = open(other);
  await until(() => !fresh.button.disabled);
  assert.equal(role('host-status').textContent, 'New project');
  assert.equal(fresh.view.getLastSavedRev(), null);
  pending.resolve(await api.get(revisions + '/2'));
  await delay(0);
  assert.deepEqual(old.state.applied, []);
  assert.deepEqual(fresh.state.applied, []);
  assert.equal(fresh.state.model.meta.name, 'Default');
  assert.equal((await client.listRevisions(other)).length, 0);
  fresh.view.unmount();

  // Reject incomplete, substituted and unreadable data before model migration.
  const badReads = [
    [revisions, { revisions: [] }],
    [revisions, { revisions: [{ rev: 1 }, { rev: 1 }] }],
    [revisions + '/2', { model: null }],
    [revisions + '/2', { model: { schemaVersion: 1 } }],
    [revisions + '/2', { model: named('Wrong revision') }],
  ];
  for (const [target, response] of badReads) {
    const failed = open(id, { get: path => path === target ? response : api.get(path) });
    await until(() => !role('retry').hidden);
    await assertBlocked(failed);
    assert.deepEqual(failed.state.applied, []);
    failed.view.unmount();
  }
  const refused = open(id, { ignoreApply: true });
  await until(() => !role('retry').hidden);
  await assertBlocked(refused);
  refused.view.unmount();

  let offline = true;
  const restored = open(id, { get: path => {
    if (offline && path === revisions + '/2') throw new Error('Unavailable');
    return api.get(path);
  } });
  await until(() => !role('retry').hidden);
  await assertBlocked(restored);
  offline = false;
  role('retry').click();
  await until(() => !restored.button.disabled);
  assert.deepEqual(restored.state.applied, ['Second']);
  assert.equal(restored.view.getLastSavedRev(), 2);
  assert.equal(restored.frame.inert, false);
  assert.equal(role('host-status').textContent, 'Loaded rev 2');
  assert.equal(container.querySelector('[data-role="open-local-modeler"]').href, './app.html#/p/' + id + '/modeler');
  restored.state.model = named('Third');
  assert.equal((await restored.view.saveProjectRevision()).rev, 3);
  assert.equal(restored.state.writes[0].parentRev, 2);
  assert.equal((await client.loadFromServer(id, 3)).model.meta.name, 'Third');
  restored.view.unmount();

  const delayedRead = Promise.withResolvers();
  const staleSave = open(other, { read: () => delayedRead.promise });
  await until(() => !staleSave.button.disabled);
  const saving = staleSave.view.saveProjectRevision();
  const autosaving = staleSave.view.flushAutosave();
  staleSave.view.unmount();
  delayedRead.resolve(named('Discard'));
  assert.deepEqual(await Promise.all([saving, autosaving]), [null, null]);
  assert.equal(staleSave.state.writes.length, 0);
  assert.equal(storage.size, 0);

  // v1 is validated against the stored hash before migration, then applied
  // and verified using the normalized model.
  await api.post(`/api/projects/${other}/revisions`, {
    body: { model: { schemaVersion: 1, nodes: model.nodes, members: model.members } },
  });
  const legacy = open(other);
  await until(() => !legacy.button.disabled);
  assert.equal(legacy.state.model.schemaVersion, SCHEMA_VERSION);
  assert.equal(legacy.view.getLastSavedRev(), 1);
  legacy.view.unmount();

  const root = join(app.config.dataDir, 'projects', id);
  const dir = join(root, 'revisions');
  const index = join(dir, 'index.json');
  const metadata = join(root, 'project.json');
  const indexBytes = await readFile(index);
  const projectBytes = await readFile(metadata);
  const originals = await Promise.all([1, 2, 3].map(n => readFile(join(dir, n + '.json'))));
  async function expectHistoryConflict() {
    const result = await app.api('POST', revisions, { token, body: { model: named('Must not replace') } });
    assert.equal(result.status, 409);
    assert.equal(result.data.error.code, 'REVISION_HISTORY_INVALID');
    for (const [i, bytes] of originals.entries()) {
      assert.deepEqual(await readFile(join(dir, (i + 1) + '.json')), bytes);
    }
  }
  await unlink(index);
  await expectHistoryConflict();
  assert.equal((await app.api('GET', revisions, { token })).status, 409);
  await writeFile(index, indexBytes);
  await writeFile(metadata, JSON.stringify({ ...JSON.parse(projectBytes), revisionCount: 0 }));
  await expectHistoryConflict();
  await writeFile(metadata, projectBytes);
  // Simulate a crash between writing 4.json and publishing the new index.
  const orphan = join(dir, '4.json');
  const orphanBytes = JSON.stringify(named('Unindexed'));
  await writeFile(orphan, orphanBytes);
  await expectHistoryConflict();
  assert.equal(await readFile(orphan, 'utf8'), orphanBytes);
  assert.deepEqual(await readFile(index), indexBytes);
  assert.deepEqual(await readFile(metadata), projectBytes);
  console.log('Project restoration, stale responses, save gating and immutable history passed.');
} finally {
  await app.close();
}
