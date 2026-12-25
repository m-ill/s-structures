import assert from 'node:assert/strict';
import {createModel} from '../src/core/model.js';
import {installIndexEngineBridge} from '../src/ui/indexBridge.js';

const projectId = 'P21-RESTORE-RACE';
const records = new Map();
const storage = {
  async get(key) { return structuredClone(records.get(key)); },
  async put(key,value) { records.set(key,structuredClone(value)); },
  async delete(key) { records.delete(key); },
};
function fixture(label, disk = storage) {
  let model = createModel();
  model.meta = {projectId,label};
  model.nodes = [{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'B',x:0,y:0,z:3}];
  model.members = [{id:'AB',type:'frame',n1:'A',n2:'B',matId:'concrete',secId:'rc3060'}];
  model.loadCases = [{id:'D',type:'dead',name:'D'}];
  model.loads = [{id:'F',type:'nodal',node:'B',P:10,dir:'-z',case:'D'}];
  model.loadCombinations = [{id:'U',type:'strength',name:'U',factors:{D:1.4}}];
  model.analysisCases = [{id:'E',name:'E',kind:'static',status:'not-run',settings:{comboId:'U',pDeltaMethod:'off'}}];
  const target = {model:()=>model,location:{search:''},SStructuresCheckpointStorage:disk};
  const bridge = installIndexEngineBridge(target);
  return {bridge,target,model,swap:()=>{ model = structuredClone(model); }};
}
const writer = fixture('saved');
try { assert.equal((await writer.bridge.saveWorkflowCheckpoint({projectId})).durable,true); }
finally { await writer.bridge.disposeRuntime(); }

function released(bridge) {
  assert.ok(!Object.keys(bridge.getResourceState().owners).some(key=>key.startsWith('checkpoint-')),
    'all checkpoint reservations must be released');
}

// Pause a real segment read, with the checkpoint I/O and read owners allocated.
async function duringRead(change, code, {failRead=false,retry=false}={}) {
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  let held = false, valid = true;
  const ctx = fixture('live',{...storage, async get(key) {
    const value = await storage.get(key);
    if (key!==projectId && !held) {
      held = true;
      entered.resolve();
      await resume.promise;
      if (failRead) throw Object.assign(new Error('TEST_READ_FAILED'),{code:'TEST_READ_FAILED'});
    }
    return value;
  }});
  const {bridge,model} = ctx;
  const pending = bridge.restoreWorkflowCheckpoint({projectId},{isCurrent:()=>valid});
  try {
    await Promise.race([entered.promise,pending.then(()=>assert.fail('checkpoint did not pause'))]);
    await assert.rejects(bridge.restoreWorkflowCheckpoint({projectId}),{code:'CHECKPOINT_BUSY'});
    await assert.rejects(bridge.saveWorkflowCheckpoint({projectId}),{code:'CHECKPOINT_BUSY'});
    await assert.rejects(bridge.releaseCheckpointedResults({projectId}),{code:'CHECKPOINT_BUSY'});
    const verify = await change({...ctx,invalidate:()=>{valid=false;}});
    const before = structuredClone(model), nodes = model.nodes;
    resume.resolve();
    await assert.rejects(pending,{code});
    assert.deepEqual(model,before,'pending read must not overwrite a later edit');
    assert.equal(model.nodes,nodes,'no replacement, including rollback, before apply');
    released(bridge);
    await verify?.();
    if (retry) {
      const restored = await bridge.restoreWorkflowCheckpoint({projectId});
      assert.equal(restored.ok,true);
      assert.equal(model.meta.label,'saved');
      released(bridge);
    }
  } finally {
    resume.resolve();
    await pending.catch(()=>{});
    await bridge.disposeRuntime();
  }
}

await duringRead(({model})=>{model.loads[0].P = 25;},'STALE_INPUT',{retry:true});
await duringRead(({model})=>{model.loads[0].P = 30;},'TEST_READ_FAILED',{failRead:true,retry:true});
await duringRead(({swap})=>{swap();},'CHECKPOINT_SESSION_CHANGED');
await duringRead(({target})=>{target.SStructuresSelection.replaceModel({restored:true});},'CHECKPOINT_SESSION_CHANGED');
await duringRead(({bridge})=>{bridge.resetModelDisplay();},'CHECKPOINT_SESSION_CHANGED');
await duringRead(({invalidate})=>{invalidate();},'CHECKPOINT_SESSION_CHANGED',{retry:true});
await duringRead(({target})=>{target.location.search='?project=different';},'CHECKPOINT_PROJECT_MISMATCH');
await duringRead(async({bridge})=>{
  await bridge.disposeRuntime();
  return ()=>assert.equal(bridge.getResourceState().totalBytes,0);
},'RUNTIME_DISPOSED');
function preview(bridge,model) {
  const plan = bridge.previewDesignInputChanges({requestId:'pending-input',units:model.units,commands:[{
    type:'section-record',id:'NEW-SECTION',name:'test',version:1,shape:'RECT',dimensionUnit:'mm',B:300,H:500,sourceNote:'test',
  }]});
  assert.equal(plan.ok,true,JSON.stringify(plan.details||plan.code));
  return plan;
}
await duringRead(({bridge,model})=>{
  const plan = preview(bridge,model);
  return ()=>assert.equal(bridge.applyDesignInputChanges(plan).ok,true,'preserve a new preview');
},'CHECKPOINT_RESTORE_REQUIRES_EMPTY_RUNTIME');
await duringRead(({bridge,model})=>{
  assert.equal(bridge.applyDesignInputChanges(preview(bridge,model)).ok,true);
  return ()=>{
    assert.equal(bridge.getDesignInputContext().undoDepth,1);
    assert.equal(bridge.undoDesignInputChanges({expectedRequestId:'pending-input'}).ok,true);
  };
},'TEST_READ_FAILED',{failRead:true});
await duringRead(({bridge,model})=>{
  bridge.analyzeModel(model);
  return ()=>assert.ok(bridge.getLastResult(),'preserve compatibility analysis');
},'CHECKPOINT_RESTORE_REQUIRES_EMPTY_RUNTIME');
await duringRead(async({bridge})=>{
  const job = bridge.startAnalysisRun({caseId:'E'});
  const done = await bridge.getProductAnalysisService().wait(job.id);
  assert.equal(done.status,'completed');
  const id = bridge.getAnalysisCaseResult('E').runRecordId;
  return ()=>{
    assert.equal(bridge.getAnalysisCaseResult('E').runRecordId,id);
    assert.equal(bridge.getWorkflowAnalysisResult(id).ok,true);
  };
},'CHECKPOINT_RESTORE_REQUIRES_EMPTY_RUNTIME');
{
  const originalWorker = globalThis.Worker;
  const started = Promise.withResolvers();
  globalThis.Worker = class extends EventTarget {
    postMessage(message) { if (message.type==='START') started.resolve(); }
    terminate() {}
  };
  try {
    await duringRead(async({bridge})=>{
      const job = bridge.startAnalysisRun({caseId:'E'});
      await started.promise;
      return ()=>assert.equal(bridge.getAnalysisRunStatus(job.id).status,'running');
    },'CHECKPOINT_RESTORE_REQUIRES_EMPTY_RUNTIME');
  } finally {
    if (originalWorker===undefined) delete globalThis.Worker;
    else globalThis.Worker = originalWorker;
  }
}
{
  const {bridge,model} = fixture('live');
  try {
    model.uncloneable = ()=>{};
    await assert.rejects(bridge.restoreWorkflowCheckpoint({projectId}));
    delete model.uncloneable;
    released(bridge);
    assert.equal((await bridge.restoreWorkflowCheckpoint({projectId})).ok,true,'preflight throw must release busy');
  } finally { await bridge.disposeRuntime(); }
}
{
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  let pause = false;
  const {bridge} = fixture('release',{...storage,async get(key){
    if (pause) {pause=false;entered.resolve();await resume.promise;}
    return storage.get(key);
  }});
  try {
    await bridge.saveWorkflowCheckpoint({projectId});
    pause = true;
    const releasing = bridge.releaseCheckpointedResults({projectId});
    await Promise.race([entered.promise,releasing.then(()=>assert.fail('release did not pause'))]);
    await assert.rejects(bridge.restoreWorkflowCheckpoint({projectId}),{code:'CHECKPOINT_BUSY'});
    const job = bridge.startAnalysisRun({caseId:'E'});
    assert.equal((await bridge.getProductAnalysisService().wait(job.id)).status,'completed');
    const id = bridge.getAnalysisCaseResult('E').runRecordId;
    resume.resolve();
    await assert.rejects(releasing,{code:'UNSAVED_RESULTS'});
    assert.equal(bridge.getWorkflowAnalysisResult(id).ok,true,'a newer analysis must not be released');
    released(bridge);
  } finally { resume.resolve();await bridge.disposeRuntime(); }
}
// A compatibility solve is allowed before restore. A late rendering error
// must return it to the caller with its reservation, not just its data.
{
  const {bridge,model,target} = fixture('live');
  try {
    bridge.analyzeModel(model);
    const existing = bridge.getLastResult();
    const held = bridge.getResourceState().owners['native-last-analysis'];
    assert.ok(existing && held > 0);
    const center = target.SStructuresAnalysisCenter;
    target.SStructuresAnalysisCenter = {refresh() { throw new Error('render failed after restore'); }};
    await assert.rejects(bridge.restoreWorkflowCheckpoint({projectId}), /render failed after restore/);
    assert.equal(model.meta.label,'live');
    assert.deepEqual(bridge.getLastResult(),existing);
    assert.equal(bridge.getResourceState().owners['native-last-analysis'],held);
    released(bridge);
    target.SStructuresAnalysisCenter = center;
    assert.equal((await bridge.restoreWorkflowCheckpoint({projectId})).ok,true);
    assert.equal(bridge.getLastResult(),null);
    assert.equal(bridge.getResourceState().owners['native-last-analysis'],undefined);
    released(bridge);
  } finally { await bridge.disposeRuntime(); }
}
console.log('PASS checkpoint restore and release guards for edited input, live results, session changes, disposal and failed reads');
