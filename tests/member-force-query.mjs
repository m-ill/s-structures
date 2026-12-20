import assert from 'node:assert/strict';
import { createIndexStartupSampleModel } from '../src/examples/indexStartupSample.js';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';

const model = createIndexStartupSampleModel();
const member = model.members[0], memberId = 'column.1:floor@2', comboId = 'D.1:ULS@1';
member.id = memberId;
member.localAxis.roll = 25;
member.endOffset = { i: 0.1, j: 0.2 };
model.loadCombinations[0].id = comboId;
const target = { model: () => model, location: { search: '' } };
const bridge = installIndexEngineBridge(target), agent = target.SStructuresAgent;
try {
  const query = { comboId, memberId, limit: 3 };
  assert.equal(agent.getMemberForces(query).code, 'RESULT_REQUIRED');
  for (const method of ['off', 'direct']) {
    agent.addAnalysisCase({ id: method, kind: 'static', settings: { pDeltaMethod: method } });
  }
  const native = bridge.analyzeModel(model);
  const first = agent.execute('getMemberForces', query);
  assert.equal(first.ok, true);
  assert.equal(first.source, 'native');
  assert.equal(first.sessionId,agent.getSelection().sessionId);
  assert.equal(first.modelId,agent.getSelection().modelId);
  assert.equal(first.analysisRunId, null);
  assert.equal(first.inputHash, bridge.getWorkflowInputIdentity().inputHash);
  assert.equal(first.stations[0].Mz, native.byCombo[comboId].memberResults[memberId].Mz[0]);
  assert.equal(first.truncated, true);
  assert.deepEqual(first.flexibleStart, [0, 0, 0.1]);
  assert.deepEqual(first.flexibleEnd, [0, 0, 2.8]);
  assert.deepEqual([first.from, first.to], [member.n1, member.n2]);
  assert.deepEqual(first.units, {length: 'm', force: 'kN', moment: 'kN.m'});
  assert.equal(first.axes, 'member-local');
  assert.equal(first.axialPositive, 'tension');
  assert.equal(first.quantity, 'section-forces');

  for (const [input, code] of [
    [{ comboId: 'ENV' }, 'SINGLE_COMBINATION_REQUIRED'],
    [{ comboId: 'ENVELOPE' }, 'SINGLE_COMBINATION_REQUIRED'],
    [{ comboId: '__proto__' }, 'SINGLE_COMBINATION_REQUIRED'],
    [{ comboId: 'missing' }, 'COMBINATION_NOT_FOUND'],
    [{ memberId: 'constructor' }, 'MEMBER_ID_REQUIRED'],
    [{ memberId: 'missing' }, 'MEMBER_RESULT_NOT_FOUND'],
    [{ limit: 101 }, 'INVALID_LIMIT'],
    [{ offset: -1 }, 'INVALID_OFFSET'],
    [{ offset: first.total }, 'INVALID_OFFSET'],
    [{ analysisRunId: 'absent' }, 'RESULT_REQUIRED'],
    [{ inputHash: 'old' }, 'STALE_INPUT'],
    [{ modelId: 'old' }, 'PROJECT_CHANGED'],
    [{ sessionId: 'other' }, 'PROJECT_CHANGED'],
    [{ resultId: 'other' }, 'RESULT_MISMATCH'],
  ]) {
    const response = agent.getMemberForces({ ...query, ...input });
    assert.equal(response.code, code);
    assert.equal(response.designTransferAllowed, false);
    assert.equal(response.stations, undefined);
  }

  let previous;
  for (const method of ['off', 'direct']) {
    const run = agent.runAnalysisCase(method);
    assert.equal(run.ok, true);
    const source = method === 'direct' ? run.payload.pDelta.byCombo[comboId].result : run.payload.byCombo[comboId];
    const raw = source.memberResults[memberId];
    const input = { ...query, analysisRunId: run.runRecordId, offset: 2, designTransferAllowed: true };
    const force = agent.getMemberForces(input);
    assert.equal(force.ok, true);
    assert.equal(force.method, method);
    assert.equal(force.analysisRunId, run.runRecordId);
    assert.equal(force.resultId, method === 'direct' ? 'PDELTA:' + comboId : comboId);
    assert.equal(force.caseId, method);
    assert.equal(force.inputHash, bridge.getWorkflowInputIdentity({ caseId: method }).inputHash);
    assert.equal(force.modelInputHash, bridge.getWorkflowInputIdentity().inputHash);
    assert.equal(force.sourceDesignTransferAllowed, false);
    assert.equal(force.designTransferAllowed, false, 'a slice cannot authorize design transfer');
    assert.equal(force.referenceOnly, true);
    assert.equal(force.stations.length, 3);
    assert.deepEqual(force.localAxes.y, raw.ax.y);
    for (const row of force.stations) {
      assert.equal(row.x, raw.xs[row.index]);
      assert.equal(row.t, row.x / raw.L);
      for (const component of ['N','Vy','Vz','Tq','My','Mz']) assert.equal(row[component], raw[component][row.index]);
    }
    assert.deepEqual(force, bridge.getMemberForces({ ...query, offset: 2 }));
    const last = agent.getMemberForces({ ...input, offset: force.total - 1 });
    assert.equal(last.stations[0].t, 1);
    assert.equal(last.truncated, false);
    force.localAxes.y[0] = -999;
    force.stations[0].N = -999;
    const again = agent.getMemberForces(input);
    assert.equal(again.stations[0].N, raw.N[2]);
    assert.deepEqual(again.localAxes.y, raw.ax.y);
    if (previous) assert.equal(agent.getMemberForces(previous).method, 'off', 'explicit run ID wins');
    previous = input;
  }
  const selectedCase = model.analysisCases.find(row => row.id === 'direct');
  const status = selectedCase.status;
  selectedCase.status = 'running';
  assert.equal(agent.getMemberForces(query).code, 'RESULT_REQUIRED', 'do not borrow a retained run while the case is pending');
  selectedCase.status = status;
  model.loads[0].w += 1;
  assert.equal(agent.getMemberForces(previous).code, 'STALE_INPUT');
  assert.equal(agent.getMemberForces(query).code, 'STALE_INPUT');
  assert.equal(agent.getMemberForces(previous).stations, undefined);
} finally { await bridge.disposeRuntime(); }
console.log('PASS bounded native and workflow member-force tuples, IDs, axes, source, stale input and transfer guards');
