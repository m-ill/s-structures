import assert from 'node:assert/strict';
import { normalizeDiaphragm } from '../src/core/diaphragmContract.js';
import { diaphragmNodeIds } from '../src/core/diaphragmGroupSource.js';
import { resolveRigidDiaphragms } from '../src/core/diaphragmGroups.js';
import { migrateToCurrent } from '../src/core/migration.js';
import { normalizeStories } from '../src/core/storyModel.js';
import { reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';
import { digest, reconstructionSha256 } from '../tools/p21/browser-pilot-checks.mjs';

const ids = z => [`N${z}a`, `N${z}b`];
const nodes = [0, 3, 6].flatMap(z => ids(z).map((id, i) => ({ id, x: 4*i, y: 0, z })));
const stories = [{ id: 'TOP', elevation: '6', name: 'Roof' }, { id: 'MID', z: 3 }];
const model = { nodes, stories };

function checkSource(input, expected) {
  const row = normalizeDiaphragm(input);
  assert.deepEqual(normalizeDiaphragm(row), row);
  assert.deepEqual(diaphragmNodeIds(input, model), expected);
  assert.deepEqual(diaphragmNodeIds(row, model), expected);
  const migrated = migrateToCurrent({ ...model, diaphragms: [input] });
  assert.deepEqual(migrated.diaphragms[0], row);
  assert.deepEqual(diaphragmNodeIds(row, migrated), expected);
  return row;
}

for (const z of [null, undefined, '', '  ', true, false, 'NaN', 'Infinity', Infinity, NaN, [], {}]) {
  assert.equal(checkSource({ z }, []).z, null);
}
for (const z of [0, ' 0 ']) assert.equal(checkSource({ z }, ids(0)).z, 0);
checkSource({ z: '3' }, ids(3));
checkSource({ storyId: 'TOP', z: 0 }, ids(6));
checkSource({ storyId: 'MID', z: 6 }, ids(3));
for (const storyId of ['STALE', '', ' ', false]) checkSource({ storyId, z: 3 }, []);
checkSource({ nodeIds: ids(6), storyId: 'MID', z: 0 }, ids(6));
checkSource({ nodeIds: [], storyId: 'MID', z: 6 }, []);
checkSource({ nodeIds: [], slaveNodeIds: ids(6), z: 6 }, []);
assert.deepEqual(diaphragmNodeIds({ storyId: 'TOP' }, {
  nodes, stories: [{ id: 'TOP', topZ: 6 }],
}), ids(6));

// Phase 13 keeps the master separate in storage. Only the solver sees the full list.
const masterNodeId = 'N6a';
for (const key of ['nodeIds', 'slaveNodeIds']) {
  const input = { masterNodeId, [key]: ['N6b'], storyId: 'MID', z: 0 };
  const stored = checkSource(input, ids(6));
  assert.equal(stored.masterNodeId, masterNodeId);
  assert.deepEqual(stored.nodeIds, ['N6b']);
  assert.deepEqual(resolveRigidDiaphragms({ ...model, diaphragms: [input] }),
    [{ id: 'DIA1', type: 'rigid', nodeIds: ids(6), center: { x: 2, y: 0 } }]);
}
for (const nodeIds of [undefined, [], ['N6a'], ['N6b', 'N6b'], ['N6b', 'missing']]) {
  const input = { masterNodeId, nodeIds, storyId: 'TOP', z: 6 };
  checkSource(input, [masterNodeId, ...(nodeIds || [])]);
  assert.deepEqual(resolveRigidDiaphragms({ ...model, diaphragms: [input] }), []);
}
const semi = { type: 'semiRigid', nodeIds: ids(3), inPlaneStiffness: 500, masterNodeId };
const normalized = checkSource(semi, ids(3));
assert.equal(normalized.inPlaneStiffness, 500);
assert.equal(normalized.masterNodeId, undefined);
assert.deepEqual(resolveRigidDiaphragms({ ...model, diaphragms: [semi] }), []);
const mixed = { ...model, diaphragms: [semi, { z: 6 }] };
assert.deepEqual(resolveRigidDiaphragms(mixed), resolveRigidDiaphragms(migrateToCurrent(mixed)));

// Explicit levels bind once even when sparse, out of order or named like generated IDs.
for (const property of ['z', 'elevation', 'topZ']) {
  const source = { nodes, stories: [{ id: 'ST1', name: 'Roof', index: 1, [property]: 6 }] };
  const current = normalizeStories(source);
  assert.deepEqual(current.stories[1].nodeIds, ids(6));
  assert.equal(current.stories[1].id, 'ST1');
  assert.equal(current.stories[1].name, 'Roof');
  assert.notEqual(current.stories[0].id, 'ST1');
  assert.deepEqual(normalizeStories(current), current);
}
const stale = normalizeStories({ nodes, stories: [{ id: 'ST1', z: 12 }] });
assert.ok(stale.stories.every(row => row.id !== 'ST1'));
const duplicate = normalizeStories({ nodes, stories: [{ id: 'D', z: 3 }, { id: 'D', z: 6 }] });
assert.ok(duplicate.stories.every(row => row.id !== 'D'));
assert.equal(new Set(duplicate.stories.map(s => s.id)).size, 2);
const original = normalizeStories(model);
const moved = normalizeStories({ ...original, nodes: nodes.map(n => n.z === 6 ? { ...n, z: 7 } : n) });
assert.deepEqual(moved.stories.map(s => [s.id, s.topZ]), [['MID', 3], ['TOP', 7]]);
assert.equal(moved.stories[1].name, 'Roof');
assert.deepEqual(normalizeStories(moved), moved);
const inserted = normalizeStories({ ...original, nodes: [...nodes, { id: 'new', x: 0, y: 0, z: 1.5 }] });
assert.deepEqual(inserted.stories.slice(1).map(s => s.id), ['MID', 'TOP']);
assert.equal(new Set(inserted.stories.map(s => s.id)).size, 3);

const book = reconstructionBook();
assert.equal(digest(book), reconstructionSha256);
assert.deepEqual(resolveRigidDiaphragms(book.pages[0].model).map(g => g.nodeIds.length), [6, 6, 6]);
console.log('PASS rigid diaphragm sources, story identity and reconstructed book', reconstructionSha256);
