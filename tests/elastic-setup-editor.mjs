import assert from 'node:assert/strict';
import { createTwoStoryElasticFrameModel } from '../src/index.js';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { buildElasticResultViewModel } from '../src/ui/elasticResultVisualization.js';
import { buildNativeIndexShell, createFakeIndexDocument } from './helpers/fakeIndexDom.mjs';

const document = createFakeIndexDocument();
buildNativeIndexShell(document);
const id = name => document.getElementById(name);
const find = selector => document.querySelector(selector);
const modal = id('lcModal');
for (const key of ['lcBody', 'lcCancel', 'lcSave']) {
  const node = document.createElement(key === 'lcBody' ? 'div' : 'button');
  node.id = key;
  modal.appendChild(node);
}
for (const key of ['lcCancel', 'lcSave', 'mLoadCombos']) {
  id(key).onclick = () => assert.fail('The legacy handler must not edit the live model.');
}

let model = createTwoStoryElasticFrameModel();
model.loadCases.push({ id: 'SN', type: 'snow', family: 'S', name: 'Snow load' });
Object.assign(model.loadCombinations[0], {
  name: '1D + 1L', type: 'strength', origin: 'manual-reviewed',
  approvalStatus: 'project-approved', approvalId: 'old', approvalProvenance: { reviewer: 'fixture' },
});
let result, runs = 0, clears = 0;
const undo = [];
const target = {
  document, model: () => model,
  pushUndo() { undo.push(structuredClone(model)); },
  reanalyze() { runs++; return result = target.analyzeModel(model); },
  activeResult: () => result?.envelope || null,
  draw() {}, location: { search: '' },
  getComputedStyle: element => ({ display: element.style?.display || 'block', visibility: 'visible' }),
};
document.defaultView = target;
installIndexEngineBridge(target);
target.SStructuresNativeRuntime = { clearAnalysisView: () => { clears++; } };
const workflow = target.SStructuresElasticSetupWorkflow;
const bridge = target.SStructuresEngine;
const input = (group, index, key) => [...document.querySelectorAll('[data-' + group + ']')]
  .find(el => el.dataset[group] === String(index) && (el.dataset.f || el.dataset.k) === key);
const open = () => {
  id('mLoadCombos').onclick();
  id('ssEwLegacyCombinationEditor').click();
  assert.equal(modal.classList.contains('show'), true);
};
const error = pattern => {
  assert.match(id('lcDraftStatus').textContent, pattern);
  assert.equal(modal.classList.contains('show'), true);
};

// A restored case with no matching record must never claim a complete run.
const detached = { id: 'A', kind: 'static', status: 'ok' };
const unavailable = (record, status) => {
  const view = buildElasticResultViewModel(model, detached, record);
  assert.equal(view.resultAvailable, false);
  assert.equal(view.status, status);
  assert.equal(view.qualification, null);
  assert.deepEqual(view.metrics, []);
};
unavailable(null, 'not-run');
unavailable({ status: 'ok', caseId: 'B' }, 'stale');
unavailable({ status: 'stale', ok: false }, 'stale');
unavailable({ status: 'ok', payload: { ok: false, status: 'blocked' } }, 'blocked');
unavailable({ status: 'ok', ok: false }, 'failed');

target.reanalyze();
const initial = structuredClone(model);
const baseline = runs;
const initialHash = bridge.getWorkflowInputIdentity().inputHash;
open();
assert.equal(id('lcSave').onclick, null);
assert.equal(id('lcCancel').onclick, null);
input('co', 0, 'D').value = '2.5';
find('[data-dupco="0"]').click();
assert.equal(input('co', 3, 'D').value, '2.5');
id('lcNewId').value = 'TEST';
id('lcAdd').click();
let propagated = true, command = true;
modal.dispatchEvent({ type: 'keydown', key: 'z', ctrlKey: true, stopPropagation() { propagated = false; } });
modal.dispatchEvent({ type: 'keydown', key: 'k', ctrlKey: true, preventDefault() { command = false; } });
assert.equal(propagated, false, 'Undo inside the editor must not undo a background model edit.');
assert.equal(command, false, 'Do not open the command search over the editor.');
id('lcEq').click();
id('lcWind').click();
id('coPreset').click();
find('[data-delco="1"]').click();
assert.deepEqual(model, initial);
id('lcCancel').click();
propagated = true;
modal.dispatchEvent({ type: 'keydown', key: 'z', ctrlKey: true, stopPropagation() { propagated = false; } });
assert.equal(propagated, true);
assert.deepEqual(model, initial);
assert.equal(bridge.getWorkflowInputIdentity().inputHash, initialHash);
assert.equal(undo.length, 0);
assert.equal(runs, baseline);
assert.equal(clears, 0);

open();
assert.equal(input('co', 0, 'D').value, '1');
assert.equal(input('co', 3, 'D'), undefined);
id('lcSave').click();
assert.equal(undo.length, 0, 'no-op apply');
open();
find('[data-dellc="0"]').click();
error(/하중이 연결/);
input('co', 0, 'D').value = 'Infinity';
id('lcSave').click();
error(/계수/);
modal.dispatchEvent({ type: 'keydown', key: 'Escape' });
assert.equal(modal.classList.contains('show'), false);
assert.deepEqual(model, initial);

workflow.open(0);
id('ssEwProjectId').value = 'Draft value';
workflow.open(1);
workflow.open(0);
assert.equal(id('ssEwProjectId').value, 'Draft value');
target.SStructuresAnalysisCenter.open();
workflow.open(4);
assert.equal(target.SStructuresAnalysisCenter.state.open, false);
await workflow.runFirstOrder();
assert.equal(workflow.state.open, true);
assert.equal(workflow.state.messageKind, 'ok');
assert.equal(target.SStructuresElasticResultPopup.state.open, false);
assert.equal(target.SStructuresAnalysisCenter.state.open, false);
const first = bridge.getAnalysisLatestAttempt('EL-STATIC');
assert.equal(first.status, 'ok');
assert.equal(bridge.getWorkflowAnalysisMetadata(first.runRecordId).stale, false);
target.SStructuresElasticResultPopup.openForCase('EL-STATIC');
workflow.open(0);
assert.equal(target.SStructuresElasticResultPopup.state.open, false);
assert.equal(id('ssEwProjectId').value, 'Draft value');
workflow.reloadDraft();

const preflight = bridge.validateAnalysisRun;
bridge.validateAnalysisRun = () => ({ ok: false, blocking: [{ message: '검토 전 차단' }] });
await workflow.runFirstOrder();
assert.equal(workflow.state.messageKind, 'error');
assert.match(workflow.state.message, /검토 전 차단/);
assert.equal(workflow.getState().steps[4].status, 'required');
assert.equal(target.SStructuresElasticResultPopup.state.open, false);
bridge.validateAnalysisRun = preflight;
const start = bridge.startAnalysisRun;
bridge.startAnalysisRun = () => { throw new Error('Worker start failed'); };
await workflow.runFirstOrder();
assert.equal(workflow.state.messageKind, 'error');
assert.match(workflow.state.message, /Worker start failed/);
assert.equal(workflow.getState().steps[4].status, 'required');
assert.equal(target.SStructuresElasticResultPopup.state.open, false);
bridge.startAnalysisRun = start;
await workflow.runFirstOrder();
assert.equal(workflow.state.messageKind, 'ok');
const ribbon = target.SStructuresElasticAnalysisRibbon;
const run = ribbon.runSelected;
const gate = Promise.withResolvers();
ribbon.runSelected = options => {
  assert.equal(options.openResult, false);
  return gate.promise;
};
const delayed = workflow.runFirstOrder();
workflow.close();
gate.resolve({});
await delayed;
assert.equal(workflow.state.open, false);
assert.equal(target.SStructuresElasticResultPopup.state.open, false);
ribbon.runSelected = run;
open();
const original = structuredClone(model);
const preApplyRuns = runs;
input('co', 0, 'D').value = '2.5';
find('[data-dupco="0"]').click();
find('[data-dupco="0"]').click();
id('lcEq').click();
id('lcWind').click();
id('coPreset').click();
assert.deepEqual(model, original);
id('lcSave').click();
assert.equal(modal.classList.contains('show'), false);
assert.deepEqual(undo, [original]);
assert.equal(clears, 1);
assert.equal(runs, preApplyRuns + 1);
assert.equal(result.ok, true);
assert.equal(result.model.loadCombinations[0].factors.D, 2.5);
assert.equal(model.loadCombinations[0].name, '2.5D + 1L');
assert.equal(model.loadCombinations[3].name, '2.5D + 1L 복제');
assert.equal(model.loadCases.find(row => row.id === 'EX').type, 'seismic');
assert.equal(model.loadCases.find(row => row.id === 'EY').type, 'seismic');
assert.equal(model.loadCases.find(row => row.id === 'SN').type, 'snow');
assert.equal(new Set(model.loadCombinations.map(row => row.id)).size, model.loadCombinations.length);
for (const row of model.loadCombinations.filter(row => row.id.startsWith('EL-DL'))) {
  assert.equal(row.userModified, true);
  assert.equal(row.approvalStatus, undefined);
  assert.equal(row.approvalProvenance, undefined);
  assert.equal(row.approvalId, undefined);
}
assert.equal(model.loadCombinations.find(row => row.id === 'ASD_D_L').type, 'user');
assert.equal(bridge.getWorkflowAnalysisMetadata(first.runRecordId).stale, true);
assert.equal(model.analysisCases.find(row => row.id === 'EL-STATIC').status, 'stale');
assert.equal(workflow.getState().steps[4].status, 'required');
assert.equal(target.SStructuresResultSelection.getState().activeCaseId, null);

model = undo.pop();
target.reanalyze();
assert.deepEqual(model.loadCombinations, original.loadCombinations);
open();
input('co', 0, 'D').value = '9';
model.loadCombinations[0].name = 'Concurrent edit';
id('lcSave').click();
error(/모델이 바뀌었습니다/);
assert.equal(undo.length, 0);
assert.equal(model.loadCombinations[0].name, 'Concurrent edit');
assert.equal(model.loadCombinations[0].factors.D, 1);
id('lcCancel').click();
open();
model = structuredClone(model);
id('lcSave').click();
error(/모델이 바뀌었습니다/);
id('lcCancel').click();
console.log('Manual load combinations respect drafts, undo, approvals and result identity.');
