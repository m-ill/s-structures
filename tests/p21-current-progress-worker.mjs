import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { createP21MediumFixture } from './fixtures/p21-medium.js';

// Exercise the native module Worker, including cancellation while verifying an
// existing case's replacement. A cancelled attempt must never displace it.
const prior = globalThis.Worker;
globalThis.Worker = Worker;
const model = createP21MediumFixture();
const bridge = installIndexEngineBridge({ model: () => model, location: { search: '' } });
const service = bridge.getProductAnalysisService();
const first = () => bridge.startAnalysisRun({ caseId: 'M-FIRST', computeTarget: 'cpu' });
try {
  const builtinClone = globalThis.structuredClone;
  let fullClones = 0, initial;
  const reservations = new Map();
  const observe = service.subscribe((job,event) => {
    if (event !== 'progress' || !['analysis-integrity','analysis-result','analysis-projection'].includes(job.stage)) return;
    const {owners} = bridge.getResourceState();
    const charge = Object.entries(owners).find(([name]) => name.startsWith('analysis-jobs:'))?.[1];
    reservations.set(job.stage,charge);
  });
  try {
    globalThis.structuredClone = function(value, options) {
      if (value?.payload?.byCombo?.DW) fullClones++;
      return builtinClone(value,options);
    };
    initial = await service.wait(first().id);
  } finally { observe(); globalThis.structuredClone = builtinClone; }
  assert.equal(initial.status,'completed',JSON.stringify(initial.error));
  assert.deepEqual([...reservations.keys()],['analysis-integrity','analysis-result','analysis-projection']);
  assert.ok(reservations.get('analysis-integrity') > 1024 ** 2,'pending result is charged');
  assert.equal(new Set(reservations.values()).size,1,'no premature release of pending result bytes');
  assert.equal(fullClones,1,'one isolated copy for the service and both catalogs');
  const saved = bridge.getAnalysisCaseResult('M-FIRST');
  assert.ok(saved.ok && saved.payload.ok);
  for (const stage of ['elastic-result-hash', 'analysis-integrity', 'analysis-result', 'analysis-projection']) {
    let before, ack;
    const stop = service.subscribe((row, event) => {
      if (event !== 'progress' || row.stage !== stage || before) return;
      before = row;
      ack = bridge.cancelAnalysisRun(row.id);
    });
    const job = first();
    let terminal;
    try { terminal = await service.wait(job.id); } finally { stop(); }
    assert.equal(before?.status, 'running', 'missed ' + stage);
    assert.equal(before.resultAvailable, false);
    assert.equal(ack?.status, 'cancelled');
    assert.equal(terminal.status, 'cancelled');
    assert.equal(terminal.resultAvailable, false);
    assert.equal(bridge.getAnalysisRunResult(job.id), null);
    assert.equal(bridge.getAnalysisCaseResult('M-FIRST'), saved);
    assert.equal(bridge.getAnalysisCaseResult('M-FIRST', { latestAttempt: true }).runRecordId, saved.runRecordId);
  }
  const recovery = await service.wait(first().id);
  assert.equal(recovery.status, 'completed');
  assert.notEqual(bridge.getAnalysisCaseResult('M-FIRST').runRecordId, saved.runRecordId);
} finally {
  await bridge.disposeRuntime();
  if (prior === undefined) delete globalThis.Worker;
  else globalThis.Worker = prior;
}
assert.equal(bridge.getResourceState().totalBytes, 0);
console.log('PASS native Worker and publication cancellation, retained prior result, same-session follow-up, zero ledger');
