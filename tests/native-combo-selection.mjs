import assert from 'node:assert/strict';
import { createNativeComboControl, resolveNativeVisualContext } from '../src/ui/nativeCombo.js';
import { createNativeCanvasResult } from '../src/ui/nativeCanvasResult.js';
import { createResultSelectionStore } from '../src/ui/resultSelectionStore.js';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { createIndexStartupSampleModel } from '../src/examples/indexStartupSample.js';
import { runAnalysisCase } from '../src/ui/analysisRunners.js';
import { normalizeIndexResult } from '../src/ui/indexResultCompatibility.js';
import { buildIndexResultVisuals } from '../src/ui/indexResultVisuals.js';
import { buildIndexResultViewModel } from '../src/ui/indexResultsPanel.js';

const model = createIndexStartupSampleModel();
let record = runAnalysisCase(model, { id: 'demo', kind: 'static' });
assert.equal(record.ok, true);
record.runRecordId = 'demo:1';
const originalCase = structuredClone(record);
let native = normalizeIndexResult(structuredClone(record.payload));
let drawn = native.byCombo['KDS22-ST-01'];
let changeCount = 0, cancel = false, failOnce = false;
class FrameEvent extends Event {}
const selector = {
  ownerDocument: { defaultView: { Event: FrameEvent } },
  style: {}, options: [], value: drawn.comboId,
  replaceChildren() { this.options = []; },
  appendChild(node) { this.options.push(node); },
  onchange() {
    drawn = this.value === 'ENV' ? native.envelope : native.byCombo[this.value];
    if (failOnce) { failOnce = false; throw new Error('drawing failed'); }
  },
  dispatchEvent(event) {
    assert.ok(event instanceof FrameEvent);
    assert.equal(event.type, 'change');
    changeCount++;
    this.onchange(event);
    return !cancel;
  },
};
const bridge = {
  getWorkflowInputIdentity: () => ({inputHash: 'model-1'}),
  getLastResult: () => native,
  getAnalysisCases: () => [{ id: 'demo', kind: 'static', status: 'ok' }],
  getWorkflowAnalysisMetadata: () => ({
    ok: true, caseId: 'demo', executionStatus: 'completed', kind: 'static',
    analysisRunId: record.runRecordId, identity: { inputHash: 'case-1' }, designTransferAllowed: false,
  }),
};
const runtime = {
  displayedResult: () => drawn,
  clearAnalysisView() { drawn = null; },
  publishAnalysisView(analysis, result, comboId) {
    drawn = result;
    control.renderCombinationOptions(analysis, comboId);
  },
};
const selection = createResultSelectionStore();
const target = {
  document: { getElementById: () => selector, createElement: () => ({}) },
  SStructuresNativeRuntime: runtime, SStructuresEngine: bridge,
  SStructuresResultSelection: selection, __SStructuresAnalysisLatestAttempts: { demo: record },
};
const canvas = createNativeCanvasResult({ runtime, budget: createResourceBudget() });
selection.subscribe(next => canvas.sync(record, next.selectedComboId, true));
const control = createNativeComboControl(target, bridge);
control.renderCombinationOptions({ ...native, hasEnvelope: true }, selector.value);
const set = (id, payload = {}) => control.set(id, payload);

function checkCombo(comboId, expected, resultId = comboId) {
  assert.equal(selector.value, comboId);
  assert.equal(drawn.memberResults.I13.Mzmax, expected.memberResults.I13.Mzmax);
  assert.equal(drawn.reactions.I1.rz, expected.reactions.I1.rz);
  const visual = resolveNativeVisualContext(target, native);
  const visuals = buildIndexResultVisuals(model, visual.analysis, visual.options);
  const summary = buildIndexResultViewModel(model, visual.analysis, visual.options).summary;
  assert.equal(visuals.resultId, resultId);
  assert.equal(summary.resultId, resultId);
  assert.equal(summary.memberForces.find(row => row.memberId === 'I13').mz, expected.memberResults.I13.Mzmax);
  assert.equal(visuals.reactions.find(row => row.nodeId === 'I1').force[2], expected.reactions.I1.rz);
  assert.equal(visuals.members.find(row => row.id === 'I13').maxForces.mz, expected.memberResults.I13.Mzmax);
  assert.equal(control.getDisplayedResult().comboId, comboId);
}

assert.equal(set('SLS1').inputHash, 'model-1');
checkCombo('SLS1', native.byCombo.SLS1);
assert.throws(() => set('missing'), { code: 'COMBINATION_NOT_FOUND' });
assert.throws(() => set('ENV', { inputHash: 'old' }), { code: 'STALE_INPUT' });
assert.equal(changeCount, 1, 'bad requests must not change the selector');
failOnce = true;
assert.throws(() => set('KDS22-ST-02'), /drawing failed/);
checkCombo('SLS1', native.byCombo.SLS1);
cancel = true;
assert.throws(() => set('ENV'), { code: 'COMBINATION_CHANGE_CANCELLED' });
checkCombo('SLS1', native.byCombo.SLS1);
cancel = false;
assert.equal(set('ENVELOPE').comboId, 'ENV');
checkCombo('ENV', native.envelope, 'ENVELOPE');
selector.value = 'KDS22-ST-02';
selector.dispatchEvent(new FrameEvent('change'));
checkCombo('KDS22-ST-02', native.byCombo['KDS22-ST-02']);
assert.throws(() => buildIndexResultVisuals(model, native, { resultId: 'missing' }),
  { code: 'COMBINATION_RESULT_UNAVAILABLE' });
native = null;
assert.equal(control.getDisplayedResult(), null);
assert.throws(() => set('SLS1'), { code: 'RESULT_REQUIRED' });

selection.set({ activeCaseId: 'demo', activeResultId: 'demo:1' });
assert.deepEqual(selector.options.map(row => row.value), ['KDS22-ST-01', 'KDS22-ST-02', 'SLS1', 'ENV']);
const published = set('SLS1');
assert.equal(published.inputHash, 'case-1');
assert.equal(published.analysisRunId, 'demo:1');
assert.equal(published.referenceOnly, true);
assert.equal(selection.getState().selectedComboId, 'SLS1');
checkCombo('SLS1', record.payload.byCombo.SLS1);
cancel = true;
assert.throws(() => set('ENV'), { code: 'COMBINATION_CHANGE_CANCELLED' });
assert.equal(selection.getState().selectedComboId, 'SLS1');
checkCombo('SLS1', record.payload.byCombo.SLS1);
cancel = false;
set('ENV');
assert.equal(selection.getState().selectedComboId, 'ENVELOPE');
checkCombo('ENV', record.payload.envelope, 'ENVELOPE');
selection.set({ selectedComboId: 'KDS22-ST-01' }, 'elastic-result-popup');
checkCombo('KDS22-ST-01', record.payload.byCombo['KDS22-ST-01']);
assert.deepEqual(structuredClone(record), originalCase, 'rendering does not normalize or edit the stored result');
record = runAnalysisCase(model, { id: 'demo', kind: 'static', settings: { pDeltaMethod: 'direct' } });
record.runRecordId = 'demo:2';
record.payload.pDelta.envelope.comboId = 'PDELTA_ENV';
target.__SStructuresAnalysisLatestAttempts.demo = record;
selection.set({ activeResultId: record.runRecordId, selectedComboId: 'ENVELOPE' });
checkCombo('ENV', record.payload.pDelta.envelope, 'PDELTA_ENVELOPE');
set('SLS1');
checkCombo('SLS1', record.payload.pDelta.byCombo.SLS1.result, 'PDELTA:SLS1');
set('ENVELOPE');
checkCombo('ENV', record.payload.pDelta.envelope, 'PDELTA_ENVELOPE');
bridge.getWorkflowAnalysisMetadata = () => ({ ok: true, stale: true });
assert.equal(control.getDisplayedResult(), null);
assert.throws(() => set('SLS1'), { code: 'RESULT_REQUIRED' });
assert.equal(resolveNativeVisualContext(target, null).analysis, null);
canvas.dispose();
console.log('PASS native and workflow combination rendering, event realm, rollback and stale checks');
