import assert from 'node:assert/strict';
import { createModel } from '../src/core/modelFactory.js';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { createWorkflowInputIdentity } from '../src/core/workflowIdentity.js';
import { createIndexStartupSampleModel } from '../src/examples/indexStartupSample.js';
import { createDesignInputService } from '../src/modeling/designInputService.js';
import { createGeometryPatchService } from '../src/modeling/geometryPatchService.js';
import { planGridStoryModel } from '../src/modeling/gridStory.js';
import { applyModelChangeSet, commitModelTransaction, undoModelTransaction } from '../src/modeling/transaction.js';
import { installIndexNativeModeler } from '../src/ui/indexNativeModeler.js';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';

const good = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.errors || result.details || result.code));
  return result;
};
const blocked = (result, code) => {
  assert.equal(result.ok, false, 'expected ' + code);
  assert.equal(result.changed, false);
  assert.equal(result.code, code);
};
const defaults = { matId: 'steel', secId: 'h300' };
const grid = {
  xGrids: [0, 5, 11.2], yGrids: [0, 4.2], levels: [0, 3.2, 6.2],
  roleDefaults: { column: defaults, beam: defaults },
};
const node = (id, x, z, support = null) => ({ id, x, y: 0, z, support });
const beam = (id, n1, n2) => ({ id, n1, n2, type: 'frame', ...defaults });
const update = (collection, id, patch) => ({ op: 'update', collection, id, patch });
const add = (collection, value) => ({ op: 'add', collection, value });
const remove = (collection, id) => ({ op: 'remove', collection, id });
const move = (x) => update('nodes', 'c', { x });
function fixture() {
  const model = createModel();
  model.nodes = [node('a', 0, 0, 'fixed'), node('b', 0, 3), node('c', 5, 3), node('d', 5, 0, 'fixed')];
  model.members = [beam('e12', 'a', 'b'), beam('e13', 'b', 'c'), beam('e15', 'd', 'c')];
  model.stories = [{ id: 'base', z: 0 }, { id: 'L1', z: 3 }];
  model.loadCases = [{ id: 'D', type: 'dead' }, { id: 'L', type: 'live' }];
  model.loadCombinations = [
    { id: 'ULS', type: 'strength', factors: { D: 1.2, L: 1.6 } },
    { id: 'SLS', type: 'service', factors: { L: 1 } },
  ];
  model.loads = [
    { id: 'U1', type: 'udl', member: 'e13', w: 8, dir: '-z', case: 'D' },
    { id: 'P1', type: 'nodal', node: 'b', P: 3, dir: '-z', case: 'L' },
  ];
  model.analysisCases = [{ id: 'A', name: 'Static', kind: 'static', settings: { comboId: 'ULS' }, status: 'ok', lastRun: { id: 'old' } }];
  return model;
}
const change = (model, requestId, ...changes) => ({ requestId, units: model.units, changes });
const assign = (model, requestId, secId) => ({ requestId, units: model.units, commands: [{ type: 'member-assignment', memberIds: ['e13'], secId }] });
function assertRestored(model, before) {
  for (const key of ['nodes', 'members', 'stories', 'loads', 'loadCases', 'loadCombinations', 'sections', 'materials']) {
    assert.deepEqual(model[key], before[key], 'restore order and values for ' + key);
  }
}

// Reproduce the grid review on a populated project, then undo in exact order.
{
  const model = fixture(), before = structuredClone(model);
  let modelId = 'project-a';
  const native = installIndexNativeModeler({ model: () => model,
    SStructuresSelection: { session: () => ({ sessionId: 'tab', modelId }), refreshModel() {} } });
  const run = native.executeCommand;
  const append = run('previewGridStory', { input: grid, mode: 'append' });
  blocked(append, 'DUPLICATE_NODE_COORDS');
  assert.ok(append.errors.some((row) => row.nodeIds.includes('a')));
  blocked(run('previewGridStory', { input: grid, mode: 'apend' }), 'INVALID_GRID_MODE');
  blocked(run('applyGridStory', grid), 'GRID_PREVIEW_REQUIRED');
  const preview = good(run('previewGridStory', grid));
  assert.deepEqual(preview.deleted, { nodes: ['a', 'b', 'c', 'd'], members: ['e12', 'e13', 'e15'], stories: ['base', 'L1'], loads: ['U1', 'P1'] });
  const tampered = structuredClone(preview);
  tampered.changeSet.changes.pop();
  blocked(run('applyGridStory', { preview: tampered }), 'PREVIEW_INVALID');
  blocked(run('applyCopyStory', { preview }), 'PREVIEW_INVALID');
  modelId = 'project-b';
  blocked(run('applyGridStory', { preview }), 'PROJECT_CHANGED');
  modelId = 'project-a';
  model.nodes[1].x = 1;
  blocked(run('applyGridStory', { preview }), 'STALE_INPUT');
  model.nodes[1].x = 0;
  assert.deepEqual(model, before);
  const applied = good(run('applyGridStory', { preview: JSON.parse(JSON.stringify(preview)) }));
  assert.equal(model.nodes.length, 18);
  assert.equal(model.members.length, 26);
  assert.equal(model.loads.length, 0);
  assert.deepEqual(model.loadCombinations, before.loadCombinations);
  blocked(run('undoModelChange', { expectedCommand: 'applyCopyStory' }), 'UNDO_TARGET_MISMATCH');
  blocked(run('undoModelChange', { expectedTransactionId: 'other' }), 'UNDO_TARGET_MISMATCH');
  modelId = 'project-c';
  blocked(run('undoModelChange'), 'PROJECT_CHANGED');
  modelId = 'project-a';
  model.nodes[0].z += 0.01;
  blocked(run('undoModelChange'), 'UNDO_STALE');
  model.nodes[0].z = 0;
  good(run('undoModelChange', { expectedCommand: 'applyGridStory', expectedTransactionId: applied.transaction.id }));
  assert.deepEqual(model, before);
  const distant = { ...grid, xGrids: [20, 25, 32], levels: grid.levels.map((elevation, i) => ({ elevation, id: 'B' + i })) };
  const retained = good(run('previewGridStory', { input: distant, mode: 'append' }));
  good(run('applyGridStory', { preview: retained }));
  assert.deepEqual(model.loads, before.loads);
  blocked(run('undoModelChange', { expectedCommand: 'applyGridStory', expectedTransactionId: applied.transaction.id }), 'UNDO_TARGET_MISMATCH');
  good(native.undo());
  assert.deepEqual(model, before);
  console.log('PASS grid removal list, append collision, tamper, project and ordered undo');
}

{
  const model = fixture(), before = structuredClone(model);
  const result = good(applyModelChangeSet(model, {
    changes: [remove('members', 'e13'), remove('members', 'e12'), remove('members', 'e15')],
  }));
  assert.ok(commitModelTransaction(model, result));
  blocked(undoModelTransaction(structuredClone(model), result.transaction), 'PROJECT_CHANGED');
  const inverse = good(undoModelTransaction(model, result.transaction));
  assert.deepEqual(inverse.model.members, before.members);
  result.transaction.inverse[0].value.n1 = 'other';
  blocked(undoModelTransaction(model, result.transaction), 'UNDO_TARGET_MISMATCH');
  const readonly = fixture();
  Object.defineProperty(readonly, 'members', { configurable: false });
  assert.equal(commitModelTransaction(readonly, result), false);
  assert.deepEqual(readonly, before);
  console.log('PASS inverse order, transaction target and readonly commit guards');
}

// Exact nonuniform flat grid, then explicit sloped members and ridge, no resampling.
{
  const model = createModel(), before = structuredClone(model), events = [];
  const service = createGeometryPatchService({ getModel: () => model, onCommitted: (receipt) => events.push(receipt) });
  const { nodes, members, stories } = good(planGridStoryModel(grid));
  const flat = good(service.preview({ requestId: 'flat', units: model.units, nodes, members, stories }));
  assert.deepEqual(model, before);
  const flatReceipt = good(service.apply(flat));
  assert.equal(flatReceipt.inputIdentity.inputHash, createWorkflowInputIdentity({ model }).inputHash);
  assert.deepEqual(model.nodes, nodes);
  assert.deepEqual(model.members, members);
  const roofChanges = [];
  for (const [index, x] of grid.xGrids.entries()) {
    const ridge = 'ridge@1:' + index + '.0';
    const xId = 'X' + (index + 1);
    roofChanges.push(add('nodes', { id: ridge, x, y: 2.1, z: 7.6 }),
      remove('members', 'BY:L2:' + xId + ':Y1:Y2'),
      add('members', beam('rafter:I:' + index, 'N:L2:' + xId + ':Y1', ridge)),
      add('members', beam('rafter:J:' + index, ridge, 'N:L2:' + xId + ':Y2')));
    if (index) roofChanges.push(add('members', beam('ridge:' + index, 'ridge@1:' + (index - 1) + '.0', ridge)));
  }
  const roof = good(service.preview(change(model, 'gable', ...roofChanges)));
  assert.equal(roof.geometry.nodes.length, 21);
  assert.equal(roof.geometry.members.length, 31);
  assert.equal(roof.impact.deleted.members.length, 3);
  assert.equal(roof.idMap.filter((row) => row.beforeId == null).length, 11);
  assert.deepEqual(model.members, members);
  good(service.apply(JSON.parse(JSON.stringify(roof))));
  assert.equal(model.members.find((row) => row.id === 'rafter:J:2').n1, 'ridge@1:2.0');
  assert.equal(good(service.apply(roof)).replayed, true);
  assert.equal(events.length, 2);
  blocked(service.undo({ expectedRequestId: 'flat' }), 'UNDO_TARGET_MISMATCH');
  blocked(service.undo(), 'UNDO_TARGET_MISMATCH');
  good(service.undo({ expectedRequestId: 'gable', expectedTransactionId: roof.id }));
  assert.deepEqual(model.members, members);
  assert.deepEqual(model.nodes, nodes);
  assert.equal(good(service.apply(roof)).undone, true);
  good(service.undo({ expectedRequestId: 'flat' }));
  assertRestored(model, before);
  assert.equal(model.meta.p19InputRevision, 4);
  console.log('PASS irregular spans and gable, member directions, replay and two undos');
}

{
  const model = fixture(), before = structuredClone(model);
  const service = createGeometryPatchService({ getModel: () => model });
  const request = change(model, 'split', update('nodes', 'a', { support: 'pin' }),
    add('nodes', node('roof', 2.5, 4)), add('members', beam('left', 'b', 'roof')),
    add('members', beam('right', 'roof', 'c')), update('loads', 'U1', { member: 'left' }), remove('members', 'e13'));
  const pending = good(service.preview(request));
  assert.deepEqual(pending.impact.deleted.members, ['e13']);
  assert.ok(pending.impact.loadIds.includes('U1'));
  assert.deepEqual(pending.impact.comboIds, ['ULS', 'SLS']);
  assert.ok(pending.impact.connections.some((row) => row.id === 'left' && row.after.n2 === 'roof'));
  assert.equal(pending.impact.supports.find((row) => row.id === 'a').after.support, 'pin');
  const broken = structuredClone(pending);
  broken.geometry.nodes[0].x = 200;
  blocked(service.apply(broken), 'PREVIEW_INVALID');
  const invalidChanges = [
    [move(6), remove('members', 'absent')],
    [remove('members', 'e13')],
    [remove('nodes', 'd')],
    [move(0.0000001)],
    [move(6), move(7)],
    [update('nodes', 'a', { x: NaN })],
    [update('members', 'e13', { n1: 'c', n2: 'b' })],
    [update('members', 'e13', { n2: 'absent' })],
    [update('sections', 'h300', { A: 99 })],
    [update('nodes', 'a', { workflow: { approved: true } })],
    [add('members', beam('duplicate', 'c', 'b'))],
    [add('nodes', node('constructor', 7, 4))],
    [add('loads', { id: 'wrong-unit', type: 'udl', member: 'e13', dir: '-z', w: 6, unit: 'kN', case: 'D' })],
  ];
  for (const invalid of invalidChanges) {
    assert.equal(service.preview(change(model, 'bad', ...invalid)).ok, false, JSON.stringify(invalid));
    assert.deepEqual(model, before);
  }
  blocked(service.preview({ ...request, units: { ...model.units, length: 'mm' } }), 'UNITS_MISMATCH');
  blocked(service.preview({ ...request, inputHash: 'previous' }), 'STALE_INPUT');
  const receipt = good(service.apply(pending)); // invalid input did not replace the last valid draft
  assert.ok(receipt.affectedMemberIds.includes('e13'));
  assert.equal(model.loads[0].member, 'left');
  assert.equal(model.analysisCases[0].status, 'stale');
  assert.deepEqual(model.sections, before.sections);
  model.analysisCases[0].lastRun = { id: 'newer' };
  model.analysisCases[0].status = 'ok';
  const undone = good(service.undo({ expectedRequestId: 'split' }));
  assert.deepEqual(undone.impact.added.members, ['e13']);
  assert.equal(model.analysisCases[0].lastRun.id, 'newer');
  assert.equal(model.analysisCases[0].status, 'stale');
  assertRestored(model, before);
  console.log('PASS explicit load routing, impact, protected dependencies and failure atomicity');
}

{
  const model = fixture();
  const retired = [];
  let full = false;
  const service = createGeometryPatchService({
    getModel: () => model,
    showPreview: () => full ? { ok:false, code:'VIEWER_FULL' } : { ok:true },
    retireDraft: id => retired.push(id),
  });
  const previous = good(service.preview(change(model, 'old', move(6))));
  full = true;
  blocked(service.preview(change(model, 'new', move(7))), 'VIEWER_FULL');
  assert.equal(service.matchesDraft(previous.id, previous.sourceIdentity.inputHash), true);
  assert.deepEqual(retired, []);
  good(service.apply(previous));
  assert.equal(service.matchesDraft(previous.id, previous.sourceIdentity.inputHash), false);
  full = false;
  const pending = good(service.preview(change(model, 'next', move(8))));
  const replacement = good(service.preview(change(model, 'latest', move(9))));
  good(service.discard(replacement));
  assert.deepEqual(retired,[pending.id,replacement.id]);
  console.log('PASS display admission retains the last valid preview and retires dependent layers');
}

{
  const model = fixture();
  let modelId = 'first';
  const options = { getModel: () => model, getSession: () => ({ sessionId: 'tab', modelId }) };
  const geometry = createGeometryPatchService(options), design = createDesignInputService(options);
  const old = good(geometry.preview(change(model, 'move', move(6))));
  const replacement = good(geometry.preview(change(model, 'move', move(7))));
  blocked(geometry.apply(old), 'PREVIEW_INVALID');
  blocked(geometry.discard(old), 'PREVIEW_INVALID');
  good(geometry.discard(replacement));
  blocked(geometry.apply(replacement), 'PREVIEW_INVALID');
  const stale = good(geometry.preview(change(model, 'move', move(6))));
  model.nodes[0].x = -2;
  blocked(geometry.apply(stale), 'STALE_INPUT');
  model.nodes[0].x = 0;
  const original = good(design.preview(assign(model, 'section', 'h200')));
  modelId = 'second';
  blocked(geometry.apply(stale), 'PROJECT_CHANGED');
  blocked(design.apply(original), 'PROJECT_CHANGED');
  good(design.apply(good(design.preview(assign(model, 'section', 'h200')))));
  good(geometry.apply(good(geometry.preview(change(model, 'move', move(6))))));
  blocked(design.undo({ expectedRequestId: 'section' }), 'UNDO_STALE');
  good(geometry.undo({ expectedRequestId: 'move' }));
  assert.deepEqual(good(design.undo({ expectedRequestId: 'section' })).affectedMemberIds, ['e13']);
  assert.deepEqual(good(design.redo({ expectedRequestId: 'section' })).affectedMemberIds, ['e13']);
  good(geometry.apply(good(geometry.preview(change(model, 'move2', move(8))))));
  good(design.apply(good(design.preview(assign(model, 'large', 'h400')))));
  blocked(geometry.undo({ expectedRequestId: 'move2' }), 'UNDO_STALE');
  good(design.undo({ expectedRequestId: 'large' }));
  good(geometry.undo({ expectedRequestId: 'move2' }));
  assert.equal(model.members[1].secId, 'h200');
  assert.equal(model.nodes[2].x, 5);
  model.nodes[1].y = 2;
  good(design.apply(good(design.preview(assign(model, 'next', 'h300')))));
  good(design.undo({ expectedRequestId: 'next' }));
  blocked(design.undo({ expectedRequestId: 'section' }), 'UNDO_STALE');
  assert.equal(model.nodes[1].y, 2, 'noncontiguous edit must survive');
  modelId = 'third';
  assert.equal(design.getContext().undoDepth, 0);
  good(design.apply(good(design.preview(assign(model, 'section', 'h300')))));
  console.log('PASS latest draft, discard, project identity and interleaved editor histories');
}

{
  const model = fixture(), before = structuredClone(model);
  const budget = createResourceBudget({ maxBytes: 8 * 1024 * 1024 });
  const service = createGeometryPatchService({ getModel: () => model, budget, onCommitted() { throw Error('UI unavailable'); } });
  const p = good(service.preview(change(model, 'move', move(9))));
  budget.reserve('pressure', budget.snapshot().maxBytes - budget.snapshot().totalBytes - 1);
  blocked(service.apply(p), 'MANAGED_MEMORY_BUDGET_EXCEEDED');
  assert.deepEqual(model, before);
  budget.release('pressure');
  model.workflow = { locked: true };
  blocked(service.apply(p), 'WORKFLOW_LOCKED');
  delete model.workflow;
  assert.equal(good(service.apply(p)).notificationWarning, 'UI unavailable');
  service.dispose();
  assert.equal(budget.snapshot().totalBytes, 0);
  const frozen = Object.freeze(fixture());
  const readonly = createGeometryPatchService({ getModel: () => frozen });
  blocked(readonly.apply(good(readonly.preview(change(frozen, 'move', move(6))))), 'MODEL_NOT_WRITABLE');
  assert.deepEqual(frozen, before);
  console.log('PASS lock, memory admission, readonly and post-commit notification guards');
}

{
  function createEditor() {
    const model = fixture(), budget = createResourceBudget({ maxBytes: 8 * 1024 * 1024 });
    const service = createDesignInputService({ getModel: () => model, budget });
    const preview = good(service.preview(assign(model, 'budget', 'h200')));
    return { model, budget, service, preview };
  }
  const probe = createEditor();
  good(probe.service.apply(probe.preview));
  const applied = probe.budget.snapshot().totalBytes;
  good(probe.service.undo());
  const undone = probe.budget.snapshot().totalBytes;
  probe.service.dispose();
  const { model, service, preview, budget } = createEditor();
  const original = structuredClone(model);
  // A one-byte shortfall in receipt/history capacity must fail before writing.
  budget.reserve('pressure', budget.snapshot().maxBytes - applied + 1);
  blocked(service.apply(preview), 'MANAGED_MEMORY_BUDGET_EXCEEDED');
  assert.deepEqual(model, original);
  assert.equal(service.getContext().undoDepth, 0);
  budget.release('pressure');
  good(service.apply(preview));
  const after = structuredClone(model);
  budget.reserve('pressure', budget.snapshot().maxBytes - undone + 1);
  blocked(service.undo(), 'MANAGED_MEMORY_BUDGET_EXCEEDED');
  assert.deepEqual(model, after);
  assert.equal(service.getContext().undoDepth, 1);
  budget.release('pressure');
  good(service.undo());
  assertRestored(model, original);
  service.dispose();
  assert.equal(budget.snapshot().totalBytes, 0);
  console.log('PASS design receipt and undo history capacity before commit, retry after release');
}

{
  const model = fixture(), before = structuredClone(model);
  const service = createGeometryPatchService({ getModel: () => model });
  const proposed = good(service.preview(change(model, 'new-node-load',
    add('loads', { id: 'L@2', type: 'nodal', node: 'new', case: 'D', P: 12, unit: 'kN', dir: '-z' }),
    add('nodes', node('new', 8, 3)), add('members', beam('extra', 'c', 'new')))));
  good(service.apply(proposed));
  assert.equal(model.loads.at(-1).node, 'new');
  assert.equal(model.loads.at(-1).userModified, true);
  good(service.undo({ expectedRequestId: 'new-node-load' }));
  assertRestored(model, before);
  const bad = service.preview(change(model, 'missing-story', add('stories', { id: 'L2', z: 6, nodeIds: ['missing'] })));
  blocked(bad, 'MODEL_VALIDATION_FAILED');
  model.plates = [{ id: 'PL', nodeIds: ['a', 'b', 'c', 'd'] }];
  const orphan = service.preview(change(model, 'dangling', remove('members', 'e15'), remove('nodes', 'd')));
  assert.ok(orphan.details.errors.some((row) => row.code === 'NODE_IN_USE' && row.target === 'PL'));
  console.log('PASS forward references in a batch, units, stories and plate dependencies');
}

{
  const model = createIndexStartupSampleModel(), before = structuredClone(model), events = [];
  let solves = 0;
  const target = {
    model: () => model, location: { search: '' }, CustomEvent,
    dispatchEvent: (event) => events.push(event.detail),
    reanalyze() { solves++; return target.analyzeModel(model); },
  };
  const bridge = installIndexEngineBridge(target), agent = target.SStructuresAgent;
  try {
    agent.runAnalysis();
    const initial = solves, selected = agent.selectByIds({ ids: ['I14'] });
    const pending = good(agent.execute('previewGeometryPatch', {
      ...change(model, 'remove-selection', remove('members', 'I14')), inputHash: selected.inputHash,
      modelId: selected.modelId, sessionId: selected.sessionId,
    }));
    assert.deepEqual(agent.getSelection().items, selected.items);
    assert.deepEqual(model.members, before.members);
    const receipt = good(agent.applyGeometryPatch(pending));
    assert.equal(receipt.notificationWarning, undefined);
    assert.equal(events.at(-1).type, 'modelChanged');
    assert.equal(events.at(-1).source, 'geometry');
    assert.deepEqual(events.at(-1).affectedMemberIds, ['I14']);
    assert.equal(events.at(-1).inputHash, receipt.inputIdentity.inputHash);
    assert.deepEqual(agent.getSelection().items, []);
    assert.throws(() => agent.getResults(), { code: 'RESULT_REQUIRED' });
    assert.equal(solves, initial, 'preview and apply cannot trigger a solve');
    agent.runAnalysis();
    assert.ok(agent.getResults().ok);
    good(agent.execute('undoGeometryPatch', { expectedRequestId: 'remove-selection' }));
    assertRestored(model, before);
    assert.throws(() => agent.getResults(), { code: 'RESULT_REQUIRED' });
    const stale = good(agent.previewGeometryPatch(change(model, 'switch', remove('members', 'I14'))));
    agent.setModel(agent.getModel());
    const migrated = structuredClone(model);
    blocked(agent.applyGeometryPatch(stale), 'PROJECT_CHANGED');
    assert.deepEqual(model, migrated);
  } finally { await bridge.disposeRuntime(); }
  console.log('PASS public Agent, modelChanged, selection invalidation, solve and same-object project replacement');
}
