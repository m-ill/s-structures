import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { withProjectStoreRequestCache } from '../server/store/projectStore.mjs';
import { bootTestApp, registerAndLogin } from './helpers/serverTestApp.mjs';

// Hold each read until the next turn. Independent reads must both start
// before either is released, without relying on a wall-clock threshold.
function readPair() {
  const events = [];
  return {
    async run(name, read) {
      events.push(name);
      await new Promise(resolve => setImmediate(resolve));
      events.push('released');
      return read();
    },
    check(first, second) {
      assert.deepEqual(events.slice(0, 2).sort(), [first, second].sort(), JSON.stringify(events));
    },
  };
}

const app = await bootTestApp();
try {
  const owner = await registerAndLogin(app, 'io-owner@example.com');
  const viewer = await registerAndLogin(app, 'io-viewer@example.com');
  const created = await app.api('POST', '/api/projects', { token: owner.token, body: { name: 'Initial' } });
  assert.equal(created.status, 200);
  const { id } = created.data.data.project;
  const { projectStore, userStore } = app.ctx;
  const role = projectStore.memberRole, find = userStore.findById;
  const membership = readPair();
  try {
    projectStore.memberRole = (...args) => membership.run('role', () => role.apply(projectStore, args));
    userStore.findById = userId => userId === viewer.user.id
      ? membership.run('user', () => find.call(userStore, userId))
      : find.call(userStore, userId);
    const response = await app.api('PUT', `/api/projects/${id}/members/${viewer.user.id}`, {
      token: owner.token, body: { role: 'viewer' },
    });
    assert.equal(response.status, 200);
    membership.check('role', 'user');
  } finally {
    projectStore.memberRole = role;
    userStore.findById = find;
  }
  assert.equal(await projectStore.memberRole(id, viewer.user.id), 'viewer');
  const path = `/api/projects/${id}/revisions`;
  const model = { schemaVersion: 3, nodes: [], members: [] };
  assert.equal((await app.api('POST', path, { token: viewer.token, body: { model } })).status, 403);

  await withProjectStoreRequestCache(async () => {
    // The role check can cache old metadata before the revision lock is held.
    await projectStore.get(id);
    await withProjectStoreRequestCache(() => projectStore.update(id, { name: 'Updated before save' }));
    const directory = join(app.config.dataDir, 'projects', id);
    const files = new Map([
      [join(directory, 'project.json'), 'metadata'],
      [join(directory, 'revisions', 'index.json'), 'index'],
    ]);
    const pair = readPair();
    const read = fs.readFile;
    try {
      // Observe only the two fixture files and restore the ESM bindings even on failure.
      fs.readFile = (file, ...args) => files.has(file)
        ? pair.run(files.get(file), () => read(file, ...args))
        : read(file, ...args);
      syncBuiltinESMExports();
      const first = await projectStore.saveRevision(id, { model, author: owner.user.id, note: 'First' });
      assert.equal(first.entry.rev, 1);
      pair.check('metadata', 'index');
    } finally {
      fs.readFile = read;
      syncBuiltinESMExports();
    }
  });

  // Reads can overlap within one save. Concurrent writers still serialize.
  const writes = await Promise.all(['A', 'B'].map(note => app.api('POST', path, {
    token: owner.token, body: { model: { ...model, note }, parentRev: 1, note },
  })));
  for (const item of writes) assert.equal(item.status, 200);
  const saves = writes.map(item => item.data.data).sort((a, b) => a.revision.rev - b.revision.rev);
  assert.deepEqual(saves.map(item => [item.revision.rev, item.latestRev, item.lineageWarning]), [[2, 1, false], [3, 2, true]]);
  const history = await app.api('GET', path, { token: viewer.token });
  assert.equal(history.status, 200);
  assert.deepEqual(history.data.data.revisions.map(row => row.rev), [1, 2, 3]);
  for (const { revision } of saves) {
    const saved = await app.api('GET', path + '/' + revision.rev, { token: viewer.token });
    assert.equal(saved.data.data.model.note, revision.note);
  }
  const project = await projectStore.get(id);
  assert.equal(project.name, 'Updated before save');
  assert.equal(project.revisionCount, 3);
  console.log(JSON.stringify({ ok: true, version: 'p4-independent-io', revisions: project.revisionCount }, null, 2));
} finally {
  await app.close();
}
