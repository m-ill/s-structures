import assert from 'node:assert/strict';
import { resolveRigidDiaphragms } from '../src/core/diaphragmGroups.js';
import {
  applyPhase13DiaphragmAssignment as apply, applyPhase13TableEdit as applyTable,
  previewPhase13DiaphragmAssignment as preview, previewPhase13TableEdit as previewTable,
  previewPhase13StoryGeneration, validatePhase13Diaphragms as check,
} from '../src/modeling/phase13PracticalEditors.js';
import { installIndexPhase13ElasticWorkspace } from '../src/ui/indexPhase13ElasticWorkspace.js';
import { createFakeIndexDocument } from './helpers/fakeIndexDom.mjs';

const model = {
  nodes: ['M', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'P', 'Q'].map((id, i) => ({
    id, x: i, y: 0, z: i < 3 ? 3 : i < 6 ? 6 : i < 8 ? 9 : 12,
  })),
  members: [],
  stories: [{ id: 'L1', elevation: 3, nodeIds: ['M', 'S', 'T'] }, { id: 'L2', topZ: 6, nodeIds: ['U', 'V', 'W'] }],
  diaphragms: [
    { id: 'ByStory', type: 'rigid', storyId: 'L2' },
    { id: 'ByZ', type: 'rigid', z: 9 },
    { id: 'Explicit', type: 'rigid', nodeIds: ['P', 'Q'] },
  ],
};
const before = structuredClone(model);
const assignment = { id: 'D', masterNodeId: 'M', nodeIds: ['S'], storyId: 'L1' };
// Earlier exported books materialized inactive nulls as 0. Those are not
// assertions that the selected members of a floor lie at ground level.
assert.equal(check({ ...model, diaphragms: [
  { id: 'F1', type: 'rigid', nodeIds: ['M','S','T'], z: 0, inPlaneStiffness: 0 },
  { id: 'F2', type: 'rigid', storyId: 'L2', z: 0 },
] }).ok, true);
const ready = preview(model, assignment);
assert.equal(ready.status, 'ready');
const result = apply(model, ready);
assert.equal(result.ok, true);
const assigned = result.model;
assert.deepEqual(resolveRigidDiaphragms(assigned).map(g => g.nodeIds), [['U', 'V', 'W'], ['X', 'Y'], ['P', 'Q'], ['M', 'S']]);
assert.deepEqual(assigned.diaphragms.at(-1).nodeIds, ['S']);
assert.equal(check(assigned).ok, true);
assert.equal(apply(assigned, ready).ok, false);
const otherTarget = structuredClone(ready);
otherTarget.changes[0].collection = 'members';
assert.equal(apply(model, otherTarget).ok, false);
assert.deepEqual(model, before);
assert.equal(Object.isFrozen(model.stories[0].nodeIds), false);

function blocked(candidate, code) {
  assert.equal(candidate.status, 'blocked', code);
  assert.deepEqual(candidate.changes, []);
  assert.ok(candidate.errors.some(issue => issue.code === code), code + ' ' + JSON.stringify(candidate.errors));
}

for (const [patch, code] of [
  [{ id: ' ' }, 'DIAPHRAGM_ID_REQUIRED'],
  [{ masterNodeId: '' }, 'DIAPHRAGM_MASTER_MISSING'],
  [{ masterNodeId: 'missing' }, 'DIAPHRAGM_MASTER_MISSING'],
  [{ nodeIds: [] }, 'DIAPHRAGM_SLAVES_REQUIRED'],
  [{ nodeIds: 'S' }, 'DIAPHRAGM_SLAVES_REQUIRED'],
  [{ nodeIds: ['S', ' S '] }, 'DIAPHRAGM_NODE_DUPLICATE'],
  [{ nodeIds: ['M'] }, 'DIAPHRAGM_MASTER_IS_SLAVE'],
  [{ nodeIds: ['S', ''] }, 'DIAPHRAGM_NODE_MISSING'],
  [{ nodeIds: ['lost'] }, 'DIAPHRAGM_NODE_MISSING'],
  [{ nodeIds: ['W'] }, 'DIAPHRAGM_NONPLANAR'],
  [{ storyId: 'L2' }, 'DIAPHRAGM_STORY_MISMATCH'],
  [{ storyId: 'lost' }, 'DIAPHRAGM_STORY_MISSING'],
  [{ type: 'semi-rigid' }, 'DIAPHRAGM_EDIT_UNSUPPORTED'],
  [{ type: 'semiRigid', inPlaneStiffness: 0 }, 'DIAPHRAGM_STIFFNESS_INVALID'],
  [{ type: 'semiRigid', inPlaneStiffness: 100 }, 'DIAPHRAGM_EDIT_UNSUPPORTED'],
  [{ inPlaneStiffness: -10 }, 'DIAPHRAGM_EDIT_UNSUPPORTED'],
]) {
  const candidate = preview(model, { ...assignment, ...patch });
  blocked(candidate, code);
  assert.equal(apply(model, candidate).model, model);
}
for (const [masterNodeId, slave] of [['M', 'T'], ['S', 'T'], ['T', 'M'], ['T', 'S'], ['U', 'V'], ['Y', 'X'], ['P', 'Q']]) {
  blocked(preview(assigned, { id: 'Other', masterNodeId, nodeIds: [slave] }), 'DIAPHRAGM_NODE_OVERLAP');
}
blocked(preview(assigned, { id: 'Other', masterNodeId: 'S', nodeIds: ['M'] }), 'DIAPHRAGM_ASSIGNMENT_CYCLE');
blocked(preview({ ...assigned, diaphragms: [...assigned.diaphragms, assignment] }, assignment), 'DIAPHRAGM_DUPLICATE_ID');
blocked(preview({ ...model, stories: [...model.stories, { id: 'Other', nodeIds: ['M'] }] }, assignment), 'DIAPHRAGM_STORY_OVERLAP');
const raised = structuredClone(model);
raised.nodes[1].z += 2e-8;
blocked(preview(raised, assignment), 'DIAPHRAGM_NONPLANAR');
raised.nodes[1].z = 3 + 1e-9;
assert.equal(preview(raised, assignment).status, 'ready');
const semi = { ...model, diaphragms: [{ id: 'S1', type: 'semiRigid', nodeIds: ['U', 'V'], inPlaneStiffness: 10 }] };
assert.equal(preview(semi, assignment).status, 'ready');
blocked(preview(semi, { ...assignment, id: 'S1' }), 'DIAPHRAGM_EDIT_UNSUPPORTED');
blocked(previewTable(semi, { collection: 'diaphragms', ids: ['S1'], patch: { type: 'rigid' } }), 'DIAPHRAGM_EDIT_UNSUPPORTED');
for (const inPlaneStiffness of [0, -1, null, '', NaN, Infinity]) {
  assert.equal(check({ ...semi, diaphragms: [{ ...semi.diaphragms[0], inPlaneStiffness }] }).ok, false);
}

const table = patch => previewTable(assigned, { collection: 'diaphragms', ids: ['D'], patch });
const update = table({ nodeIds: ['T'] });
assert.equal(update.status, 'ready');
assert.deepEqual(applyTable(assigned, update).model.diaphragms.at(-1).nodeIds, ['T']);
assert.equal(applyTable(assigned, update, { validate: () => ({ ok: false, errors: ['external'] }) }).ok, false);
blocked(table({ masterNodeId: null }), 'DIAPHRAGM_MASTER_MISSING');
blocked(table({ nodeIds: [] }), 'DIAPHRAGM_SLAVES_REQUIRED');
blocked(table({ nodeIds: null }), 'DIAPHRAGM_INVALID_NODES');
blocked(table({ nodeIds: ['M'] }), 'DIAPHRAGM_MASTER_IS_SLAVE');
blocked(table({ nodeIds: ['S', 'S'] }), 'DIAPHRAGM_NODE_DUPLICATE');
blocked(table({ type: 'semiRigid' }), 'DIAPHRAGM_EDIT_UNSUPPORTED');
blocked(previewTable(assigned, { collection: 'nodes', ids: ['S'], patch: { storyId: 'L2' } }), 'DIAPHRAGM_STORY_MISMATCH');
blocked(previewTable(assigned, { collection: 'stories', ids: ['L1'], patch: { z: 8 } }), 'DIAPHRAGM_STORY_MISMATCH');
blocked(previewPhase13StoryGeneration(assigned, [{ id: 'L2', elevation: 6 }]), 'DIAPHRAGM_STORY_MISSING');
const altered = structuredClone(update);
altered.changes[0].patch.nodeIds = ['M'];
assert.equal(applyTable(assigned, altered, { validate: () => ({ ok: true }) }).ok, false);
const removed = structuredClone(update);
removed.changes[0].op = 'remove';
assert.equal(applyTable(assigned, removed).ok, false);
assert.deepEqual(model, before);

// Exercise actual workbench events with the repository's lightweight fake DOM.
const document = createFakeIndexDocument();
const live = structuredClone(model);
const stale = [];
const session = { sessionId: 'original', modelId: 'floor' };
const target = { document, SStructuresSelection: { session: () => session } };
document.defaultView = target;
const workspace = installIndexPhase13ElasticWorkspace(target, { bridge: {
  getCurrentModel: () => live, markAnalysisCasesStale: reason => stale.push(reason),
} });
workspace.open();
workspace.setWorkspace('model');
workspace.setModelSurface('practical-editors');
const control = id => document.getElementById(id);
const button = id => document.querySelector('[data-testid="p13-' + id + '"]');
const editor = () => workspace.getState().practicalEditors;
control('p13DiaphragmId').value = '';
button('diaphragm-preview').click();
assert.equal(control('p13DiaphragmId').value, '');
assert.equal(button('editor-apply').disabled, true);
assert.match(editor().message.text, /다이어프램 ID/);
control('p13DiaphragmId').value = 'D';
control('p13DiaphragmSlaves').value = 'S,,T';
button('diaphragm-preview').click();
assert.equal(editor().preview.status, 'blocked');
assert.match(editor().message.text, /절점/);
control('p13DiaphragmSlaves').value = 'S';
button('diaphragm-preview').click();
const oldApply = button('editor-apply');
assert.equal(oldApply.disabled, false);
control('p13DiaphragmMaster').dispatchEvent({ type: 'input' });
assert.equal(button('editor-apply'), null);
assert.equal(editor().preview, null);
button('diaphragm-preview').click();
oldApply.click();
assert.deepEqual(live, before);
session.sessionId = 'other';
workspace.applyEditorPreview();
assert.equal(editor().preview, null);
assert.deepEqual(live, before);
workspace.previewDiaphragmEditor(assignment);
live.nodes[1].z = 4;
workspace.refresh();
assert.equal(button('editor-apply'), null);
assert.equal(stale.length, 0);
live.nodes[1].z = 3;
workspace.previewDiaphragmEditor(assignment);
button('editor-apply').click();
assert.deepEqual(live, assigned);
assert.equal(editor().preview, null);
control('p13EditorCollection').value = 'diaphragms';
control('p13EditorCollection').dispatchEvent({ type: 'change' });
control('p13EditorIds').value = 'D';
control('p13EditorValue').value = 'M';
button('editor-batch-preview').click();
assert.equal(button('editor-apply').disabled, true);
assert.match(editor().message.text, /주 절점/);
control('p13EditorValue').value = 'T';
button('editor-batch-preview').click();
assert.equal(button('editor-apply').disabled, false);
control('p13EditorValue').dispatchEvent({ type: 'change' });
assert.equal(button('editor-apply'), null);
button('editor-batch-preview').click();
button('editor-apply').click();
assert.deepEqual(live.diaphragms.at(-1).nodeIds, ['T']);
workspace.undoEditorChange();
assert.deepEqual(live, assigned);
assert.deepEqual(stale, ['p13-practical-editor-change', 'p13-practical-editor-change', 'p13-practical-editor-undo']);
console.log('elastic-diaphragm-editor PASS');
