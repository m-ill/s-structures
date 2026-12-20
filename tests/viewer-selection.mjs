import assert from 'node:assert/strict';
import { createAnalysisProductService } from '../src/compute/product/analysisProductService.js';
import { createNonlinearProductService } from '../src/nonlinear/product/jobManager.js';
import { createM10Model, createM10PushoverCase, syntheticPushoverResult } from './helpers/p8M10Fixture.mjs';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { createIndexStartupSampleModel } from '../src/examples/indexStartupSample.js';
import { buildElasticResultViewModel } from '../src/ui/elasticResultVisualization.js';
import { buildNativeIndexShell, createFakeIndexDocument } from './helpers/fakeIndexDom.mjs';

const model = createIndexStartupSampleModel();
const document = createFakeIndexDocument();
buildNativeIndexShell(document);
const events = [];
let solves = 0, result;
const target = {
  model:() => model, document, location:{search:''}, CustomEvent,
  dispatchEvent(event) { events.push(event.detail); },
  draw() {}, activeResult:() => result?.envelope,
  reanalyze() { solves++; result = target.analyzeModel(model); return result; },
};
const bridge = installIndexEngineBridge(target);
const api = target.SStructuresAgent;
await Promise.resolve();
const [first, second] = model.members;
const original = structuredClone(model);
const start = solves;
const initial = api.getSelection();
for (const manifest of [api.getCapabilities(),bridge.getCapabilities()]) {
  for (const name of ['getSelection','getDisplayedResult','getMemberForces','getLayerState']) {
    assert.ok(manifest.readApis.includes(name) && manifest.executeActions.includes(name),name);
  }
}
const select = id => api.selectByIds({ids:[id], source:'test', requestId:'read-1'});
const frame = m => ({kind:'frame',id:m.id,from:m.n1,to:m.n2});
const selected = select(first.id);
assert.deepEqual(selected.items,[frame(first)]);
assert.equal(selected.requestId,'read-1');
assert.equal(selected.source,'test');
assert.equal(bridge.getResultSelection().selectedEntity.id,first.id);
assert.equal(api.getViewerState().selection.id, first.id);
assert.equal(api.getSnapshot().agent.selection.id, first.id);
assert.equal(document.getElementById('propResult').getAttribute('data-member-id'),first.id);
selected.items.pop();
assert.deepEqual(api.getSelection().items, [frame(first)]);
assert.ok(select(first.id).selectionRevision > selected.selectionRevision);
const beforeInvalid = api.getSelection();
assert.throws(() => api.selectByIds({ids:[second.id,'missing']}), {code:'ENTITY_NOT_FOUND'});
assert.deepEqual(api.getSelection(), beforeInvalid);
assert.throws(() => api.selectByIds({ids:[second.id], inputHash:'old'}), {code:'STALE_INPUT'});
bridge.selectResultEntity('member',second.id);
assert.equal(api.getSelection().items[0].id,second.id);
api.execute('nativeSelectMember',{memberId:first.id});
api.execute('focusEntity',{type:'member',id:second.id});
assert.equal(api.getSelection().items[0].id,second.id);
assert.equal(document.getElementById('propResult').getAttribute('data-member-id'),second.id);
const multi = api.selectByIds({ids:[first.id,second.id,first.id]});
assert.deepEqual(multi.items,[frame(first),frame(second)]);
assert.deepEqual(target.SStructuresNativeModeler.getState().phase7.selection.memberIds,[first.id,second.id]);
assert.equal(bridge.getResultSelection().selectedEntity,null);
assert.equal(api.getSnapshot().nativeResultControls.detail.memberId,null);
target.SStructuresSelection.observe({kind:'node',id:first.n1},null);
assert.equal(api.getSelection().source,'viewer');
assert.deepEqual(api.getSelection().items,[{kind:'node',id:first.n1}]);
api.execute('clearSelection');
assert.equal(api.getViewerState().selection,null);
assert.deepEqual(events.at(-1).items,[]);
assert.equal(solves,start);
assert.deepEqual(model,original);

const member = model.members.find(m => m.id === 'e13') || first;
const oldSection = member.secId;
const nextSection = oldSection === 'h200' ? 'h300' : 'h200';
const request = {requestId:'one-member',units:model.units,commands:[
  {type:'member-assignment',memberIds:[member.id],secId:nextSection},
]};
select(member.id);
assert.equal(api.previewDesignInputChanges({...request,inputHash:'wrong'}).code,'STALE_INPUT');
const preview = api.previewDesignInputChanges({...request,modelId:initial.modelId,sessionId:initial.sessionId,
  inputHash:api.getSelection().inputHash});
assert.ok(preview.ok,JSON.stringify(preview));
const receipt = api.applyDesignInputChanges(preview);
assert.ok(receipt.ok && !receipt.notificationWarning,JSON.stringify(receipt));
assert.equal(events.at(-1).type,'modelChanged');
assert.deepEqual(events.at(-1).affectedMemberIds,[member.id]);
assert.equal(events.at(-1).inputHash,api.getWorkflowInputIdentity().inputHash);
assert.deepEqual(api.getSelection().items,[frame(member)]);
assert.equal(model.members.find(m => m.id === member.id).secId,nextSection);
assert.deepEqual(model.sections,original.sections);
assert.deepEqual(model.members.filter(m => m.id !== member.id),original.members.filter(m => m.id !== member.id));
api.getSnapshot();
assert.throws(() => api.getResults(),{code:'RESULT_REQUIRED'});
assert.equal(solves,start,'selection and snapshot must not reanalyze stale inputs');
api.runAnalysis();
assert.ok(api.getResults().ok);
const undo = api.undoDesignInputChanges({expectedRequestId:request.requestId});
assert.ok(undo.ok && !undo.notificationWarning,JSON.stringify(undo));
assert.deepEqual(events.at(-1).affectedMemberIds,[member.id]);
assert.equal(model.members.find(m => m.id === member.id).secId,oldSection);
assert.throws(() => api.getResults(),{code:'RESULT_REQUIRED'});
api.runAnalysis();
const oldPreview = api.previewDesignInputChanges({...request,requestId:'other'});
const old = api.getSelection();
api.setModel(api.getModel());
assert.equal(api.getSelection().sessionId,initial.sessionId);
assert.notEqual(api.getSelection().modelId,old.modelId);
assert.deepEqual(api.getSelection().items,[]);
assert.equal(api.applyDesignInputChanges(oldPreview).ok,false);
assert.equal(api.previewDesignInputChanges({...request,modelId:old.modelId}).code,'PROJECT_CHANGED');
assert.throws(() => api.execute('setNativeCombo',{comboId:'SLS1',modelId:old.modelId}), {code:'PROJECT_CHANGED'});
assert.throws(() => api.selectByIds({...old,items:[frame(first)]}),{code:'PROJECT_CHANGED'});
select(first.id);
api.execute('deleteMember',{id:first.id});
assert.deepEqual(api.getSelection().items,[]);
assert.equal(api.getSnapshot().agent.selection.exists,false);

// Case mutations go through the same input invalidation path from UI and API.
for (const changeCase of [
  () => api.addAnalysisCase({id:'new-case',kind:'static'}),
  () => bridge.updateAnalysisCase('new-case',{settings:{comboId:'SLS1'}}),
  () => api.deleteAnalysisCase('new-case'),
]) {
  api.runAnalysis();
  const previous = api.getSelection();
  changeCase();
  assert.equal(events.at(-1).source,'analysis-case');
  assert.notEqual(api.getSelection().inputHash,previous.inputHash);
  assert.equal(bridge.getLastResult(),null);
  assert.equal(target.activeResult(),null);
  assert.equal(api.getDisplayedResult(),null);
}

// Identical IDs in different collections must remain distinguishable.
const kinds = ['node','load','wall','plate','slab','shell','panel'];
for (const collection of ['nodes','loads','walls','plates','slabs','shells','slabPanels']) {
  (model[collection] ||= []).push({id:'same-id'});
}
const mixed = kinds.map(kind => ({kind,id:'same-id'}));
assert.deepEqual(api.selectByIds({items:mixed}).items,mixed);
assert.equal(bridge.getResultSelection().selectedEntity,null);
assert.deepEqual(api.clearSelection().items,[]);

const analysisCase = {id:'case',kind:'static'};
const record = {kind:'static',status:'ok',ok:true,payload:{byCombo:{U:{memberResults:{M1:{Mz:[1,2]}}}}}};
const view = options => buildElasticResultViewModel({},analysisCase,record,{view:'forces',...options});
assert.equal(view({}).displayedMemberId,'M1');
for (const state of [{selectedMemberId:'gone'}, {memberSelectionExplicit:true}]) {
  assert.equal(view(state).displayedMemberId,null);
  assert.equal(view(state).charts.length,0);
  assert.equal(view(state).controls.find(c => c.id === 'member').value,'');
}
// Simulate a worker ignoring abort, returning after a new document reused its ID.
for (const nonlinear of [false, true]) {
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  const fixture = nonlinear ? createM10Model() : structuredClone(original);
  const fixtureCase = nonlinear ? createM10PushoverCase(fixture) : analysisCase;
  fixture.analysisCases = [fixtureCase];
  const publications = [], completed = [];
  let calls = 0;
  const run = async ({signal,onProgress}) => {
    if (++calls === 1) {
      started.resolve(signal);
      await finish.promise;
      onProgress({type:'progress',value:0.9});
    }
    return nonlinear ? syntheticPushoverResult() : record;
  };
  const options = {getModel:() => fixture, onPublishResult:({job}) => publications.push(job.id)};
  const service = nonlinear
    ? createNonlinearProductService({...options,runner:run})
    : createAnalysisProductService({...options,caseRunner:(_model,_case,params) => run(params)});
  service.subscribe((job,event) => { if (event === 'completed') completed.push(job.id); });
  const startJob = () => service.start({jobId:'reused',analysisCase:fixtureCase});
  assert.equal(startJob().status,'queued');
  const signal = await started.promise;
  const pending = service.wait('reused');
  service.resetProject();
  assert.ok(signal.aborted);
  assert.equal(service.listJobs().length,0);
  assert.equal(startJob().status,'queued');
  finish.resolve();
  if (nonlinear) await pending;
  else await assert.rejects(pending, {code:'PRODUCT_ANALYSIS_JOB_NOT_FOUND'});
  assert.equal((await service.wait('reused')).status,'completed');
  assert.deepEqual(publications,['reused']);
  assert.deepEqual(completed,['reused']);
  service.dispose();
}
console.log('PASS selection, model identity, assignment/undo, missing graphs and project changes during analysis');
