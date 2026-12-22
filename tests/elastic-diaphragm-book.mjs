import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createModel } from '../src/core/model.js';
import { resolveRigidDiaphragms } from '../src/core/diaphragmGroups.js';
import { stableHash } from '../src/core/stableHash.js';
import { validateSectionRecord } from '../src/materials/sectionSchema.js';
import {
  createAutosavePayload, createProductBook, extractProductModel, productModelSignature,
} from '../src/ui/indexNativePersistence.js';
import { reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';

// Pin the complete pre-change Phase 21 Book, including its original v2
// model signature. No browser, solver or downloaded fixture is required.
const bytes = JSON.stringify(reconstructionBook());
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  'd0fb7610030299965c351451a6b52be620b5b020d2d6ac427b2c8d88deedf64a');
const recovered = extractProductModel(bytes);
assert.deepEqual(resolveRigidDiaphragms(recovered).map(group => group.nodeIds.length), [6, 6, 6]);
assert.deepEqual(extractProductModel(createProductBook(recovered)), recovered);

const model = createModel();
model.nodes = ['A', 'B', 'C', 'T', 'U'].map((id, i) => ({ id, x: i, y: 0, z: i < 3 ? 0 : 3 }));
// A typed section also exercises product-book envelope v2.
model.sections.push(validateSectionRecord({
  id: 'typed', version: 1, kind: 'parametric', shape: 'RECT', params: { B: 300, H: 500 },
  dimensionUnit: 'mm', inputContract: 'p24-section-v1',
}).normalized);
const withGroup = fields => ({ ...model, diaphragms: [{ id: 'G', type: 'rigid', ...fields }] });
const book = createProductBook(withGroup({ nodeIds: ['A', 'B'] }));
assert.equal(book.version, 2);
assert.equal(book.signature.version, 2);
const saved = book.pages[0].model;
const earlier = structuredClone(saved);
// Previous exporters wrote nulls to the page but signed the twice-migrated
// copy. Only the two inactive values on this group had become zero.
Object.assign(earlier.diaphragms[0], { z: 0, inPlaneStiffness: 0 });
assert.equal(book.signature.digest, stableHash(earlier));
assert.deepEqual(productModelSignature(earlier), book.signature);
assert.deepEqual(extractProductModel(JSON.stringify(book)), saved);
assert.deepEqual(extractProductModel(createAutosavePayload(saved)), saved);
assert.equal(saved.diaphragms[0].z, null);
assert.equal(saved.diaphragms[0].inPlaneStiffness, null);

function rejectChange(source, change) {
  const altered = structuredClone(source);
  const page = altered.pages[0].model;
  change(page.diaphragms[0], page);
  assert.throws(() => extractProductModel(altered), { code: 'PRODUCT_MODEL_SIGNATURE_MISMATCH' });
}
for (const change of [
  d => { d.masterNodeId = 'C'; },
  d => { d.nodeIds[1] = 'C'; },
  d => { d.nodeIds = null; d.z = 0; },
  d => { d.nodeIds = null; d.storyId = 'ST1'; },
  d => { d.center = { x: 1, y: 2 }; },
  d => { d.inPlaneStiffness = 500; },
  (_d, page) => { page.nodes[0].x += 0.5; },
]) rejectChange(book, change);

// The editor stores slaves only. Changing roles must invalidate the signature
// even if the same two nodes would still move together.
const master = createProductBook(withGroup({ masterNodeId: 'A', nodeIds: ['B'] }));
const opened = extractProductModel(JSON.stringify(master));
assert.equal(master.signature.digest, stableHash(opened));
assert.deepEqual(opened.diaphragms[0].nodeIds, ['B']);
assert.equal(opened.diaphragms[0].masterNodeId, 'A');
assert.deepEqual(resolveRigidDiaphragms(opened)[0].nodeIds, ['A', 'B']);
assert.deepEqual(extractProductModel(createProductBook(opened)), opened);
rejectChange(master, d => { d.masterNodeId = 'C'; });
rejectChange(master, d => { delete d.masterNodeId; d.nodeIds = ['A', 'B']; });
rejectChange(master, d => { d.z = 0; });

const ground = createProductBook(withGroup({ z: 0 }));
assert.equal(ground.signature.digest, stableHash(ground.pages[0].model));
assert.deepEqual(resolveRigidDiaphragms(extractProductModel(ground))[0].nodeIds, ['A', 'B', 'C']);
rejectChange(ground, d => { d.z = 3; });
ground.pages[0].model.diaphragms[0].z = null;
assert.throws(() => extractProductModel(ground), error =>
  ['PRODUCT_MODEL_INVALID', 'PRODUCT_MODEL_SIGNATURE_MISMATCH'].includes(error.code));
const story = createProductBook(withGroup({ storyId: 'ST1' }));
assert.equal(story.signature.digest, stableHash(story.pages[0].model));
rejectChange(story, d => { d.z = 0; });
const semi = createProductBook(withGroup({ type: 'semiRigid', nodeIds: ['A', 'B'], inPlaneStiffness: 500 }));
assert.equal(semi.signature.digest, stableHash(semi.pages[0].model));
rejectChange(semi, d => { d.inPlaneStiffness = 501; });

// Captured from the previous a28ca45a writer with the same five-node
// model and typed section. Legacy inactive fields must remain readable,
// while a round trip binds the exact current representation.
for (const [selection, digest] of [
  [{z:0}, 'e10fbd848e0b1d003375734c4b52ac428ba258442ab57ea94b9ef2d13860b0a6'],
  [{z:3}, 'c5e23d1c0085e13be7e5269f0218b32bd6345b089f82d351146d7238f1de585a'],
  [{storyId:'ST1'}, 'ce1e905e69d1b8a8869ac891e14f12ba341e40f89b53b6e083d56b55cb4f353a'],
  [{type:'semiRigid',nodeIds:['A','B'],inPlaneStiffness:500}, 'e22a08c62923b1df0e9e72b615b9b217be8123f1e08e2a1a015f9df654a9d7d5'],
]) {
  const current = createProductBook(withGroup(selection));
  assert.equal(current.signature.version,3);
  assert.equal(current.signature.digest,stableHash(current.pages[0].model));
  const old = { ...current,signature:{ ...current.signature,version:2,digest } };
  const converted = extractProductModel(JSON.stringify(old));
  assert.deepEqual(converted,current.pages[0].model);
  assert.deepEqual(createProductBook(converted).signature,current.signature);
  if ('z' in selection) rejectChange(old,d => { d.z = 3-selection.z; });
  else if (selection.storyId) rejectChange(old,d => { d.nodeIds = ['A','B']; });
  else rejectChange(old,d => { d.inPlaneStiffness = 100; });
}
assert.equal(master.signature.version,3);
assert.throws(() => extractProductModel({ ...master,signature:{...master.signature,version:2} }),
  { code:'PRODUCT_MODEL_SIGNATURE_MISMATCH' });
console.log('PASS diaphragm Book signature compatibility, master and level selection integrity');
