import assert from 'node:assert/strict';
import {createElasticReviewService} from '../src/compute/product/elasticReviewService.js';
import {createModel} from '../src/core/model.js';
import {createResourceBudget} from '../src/core/resourceBudget.js';
import {stableHash} from '../src/core/stableHash.js';
import {createWorkflowInputIdentity} from '../src/core/workflowIdentity.js';
import {PRACTICAL_DESIGN_LIMITS, MAX_REVIEW_SOURCES} from '../src/metadata/practicalDesignLimits.js';

const MiB = 1024 * 1024;
const sources = Array.from({length:21}, (_,i)=>({analysisRunId:'R'+i,comboId:'C'+i}));
const small = sources.slice(0,20);
const tooLarge = 'FOCUSED_DESIGN_SIZE_LIMIT';
assert.equal(MAX_REVIEW_SOURCES,20);
assert.equal(PRACTICAL_DESIGN_LIMITS.maxSources,8);

// Model only one large result estimate at a time. The fixture avoids allocating
// twenty large records while still observing reservation order at the read boundary.
function fixture() {
  const budget = createResourceBudget({maxBytes:20*MiB});
  const model = createModel();
  model.members = [];
  model.nodes = [];
  model.loadCombinations = small.map(({comboId})=>({id:comboId,type:'strength',factors:{}}));
  const identity = createWorkflowInputIdentity({model});
  const state = {estimate:4*MiB,reads:[],stations:0,records:0,method:'off',designReads:0,stale:false};
  const metadata = id => ({ok:true,kind:'static',executionStatus:'completed',identity,
    caseId:id,resultHash:'result-'+id,retainedSizeEstimateBytes:state.estimate});
  const bridge = {
    getCurrentModel:()=>model,
    getWorkflowInputIdentity:()=>identity,
    getWorkflowAnalysisMetadata:metadata,
    getWorkflowAnalysisResult(id) {
      const reserved = Object.entries(budget.snapshot().owners).find(([name])=>name.startsWith('design-review-transient:'));
      assert.ok(reserved && reserved[1]>=state.estimate,'reserve before cloning a source');
      state.reads.push(id);
      const comboId = 'C'+id.slice(1);
      const set = {ok:true,anyOk:true,combo:{id:comboId},disp:{},memberResults:{}};
      const count = typeof state.stations==='function' ? state.stations(id) : state.stations;
      if (count) set.memberResults.M = {xs:new Array(count).fill(0)};
      const pDeltaMethod = state.method;
      const payload = {pDeltaMethod,byCombo:{[comboId]:set}};
      if (pDeltaMethod==='direct') {
        payload.byCombo[comboId] = {...set,memberResults:{}};
        payload.pDelta = {ok:true,method:'direct',byCombo:{[comboId]:{ok:true,converged:true,result:set}}};
      }
      return {...metadata(id),qualification:'preliminary',result:{payload},
        legacyRecord:{provenance:{analysisCase:{settings:{pDeltaMethod}}}}};
    },
  };
  let design;
  const store = {
    planDesign:({sources,demandContract})=>({ok:true,planHash:'p',sources:structuredClone(sources),demandContract}),
    recordDesign({result,plan}) {
      design = {ok:true,identity,designRunId:'design-'+(++state.records),resultHash:stableHash(result),result,
        sourceAnalysisRunIds:plan.sources.map(source=>source.analysisRunId)};
      return structuredClone(design);
    },
    getDesign() { state.designReads++; return {...structuredClone(design),stale:state.stale}; },
    getDesignMetadata:()=>({ok:true,stale:state.stale,resultHash:design.resultHash}),
  };
  const service = createElasticReviewService({bridge,store,budget});
  function released() {
    assert.equal(service.getReviewExecution().active,false);
    assert.ok(!Object.keys(budget.snapshot().owners).some(k=>k.startsWith('design-review-transient:')));
  }
  function close() {
    released();
    service.dispose();
    assert.equal(budget.snapshot().totalBytes,0);
  }
  return {service,budget,state,model,released,close};
}

{
  const {service,model,state,close} = fixture();
  assert.equal(service.planReview({sources}).code,tooLarge);
  model.members = Array.from({length:121},(_,i)=>({id:'M'+i}));
  assert.equal(service.planReview({sources:small}).code,tooLarge);
  assert.equal(state.reads.length,0);
  model.members.length = 120;
  state.stations = 2520;
  assert.equal(service.planReview({sources:small}).ok,true,'allow exactly 2,400 member-combinations and 50,400 stations');
  model.members.length = 39;
  state.stations = 39*21;
  assert.equal(service.planReview({sources:small}).ok,true,'allow the 20-source small pilot');
  close();
}

// Simulate a larger model or result between plan and start while retaining a
// valid issued identity. Both public starts must independently recheck admission.
for (const path of ['planReview','startReview','startReviewAsync']) {
  const {service,budget,model,state,released,close} = fixture();
  const plan = service.planReview({sources:small});
  assert.equal(plan.ok,true,plan.code);
  const run = () => service[path](path==='planReview'?{sources:small}:{plan,requestId:'retry'});
  async function denied(code,reads) {
    state.reads.length = 0;
    const before = budget.snapshot().totalBytes;
    const result = await run();
    assert.equal(result.code,code,path+' / '+JSON.stringify(result.details));
    assert.equal(state.reads.length,reads,path+' must stop at the first rejected source');
    assert.equal(state.records,0);
    assert.equal(budget.snapshot().totalBytes,before);
    released();
  }
  model.members = Array.from({length:121},(_,i)=>({id:'M'+i}));
  await denied(tooLarge,0);
  model.members = [];
  state.estimate = undefined;
  await denied('SOURCE_MEMORY_ESTIMATE_REQUIRED',0);
  state.estimate = 21*MiB;
  await denied('MANAGED_MEMORY_BUDGET_EXCEEDED',0);
  state.estimate = 4*MiB;
  state.method = 'direct';
  state.stations = 6301;
  await denied(tooLarge,1);
  state.method = 'off';
  state.stations = id=>id==='R8'?1:6300;
  await denied(tooLarge,9);
  state.stations = 0;
  state.reads.length = 0;
  const accepted = await run();
  assert.equal(accepted.ok,true,path+' / '+accepted.code);
  assert.equal(state.reads.length,20);
  assert.equal((accepted.result||accepted).sources.length,20);
  assert.equal(state.records,path==='planReview'?0:1);
  close();
}
{
  const {service,budget,state,close} = fixture();
  const plan = service.planReview({sources:small.slice(0,1)});
  const review = service.startReview({plan,requestId:'report'});
  assert.equal(review.ok,true,review.code);
  const id = review.designRunId;
  const before = budget.snapshot().totalBytes;
  budget.reserve('occupied',budget.snapshot().maxBytes-before);
  assert.equal(service.createReport(id).code,'MANAGED_MEMORY_BUDGET_EXCEEDED');
  assert.equal(service.getReport(id).code,'RESULT_REQUIRED','a refused report is not cached');
  budget.release('occupied');
  assert.equal(budget.snapshot().totalBytes,before);
  const first = service.createReport(id);
  assert.equal(first.ok,true,first.code);
  const reads = state.designReads;
  const after = budget.snapshot().totalBytes;
  assert.ok(after>before,'the reports store owns the cached result');
  first.snapshot.designReview.checks.length = 0;
  assert.ok(service.createReport(id).snapshot.designReview.checks.length>0);
  state.stale = true;
  assert.equal(service.createReport(id).code,'STALE_INPUT');
  assert.equal(service.getReport(id).stale,true);
  assert.equal(state.designReads,reads,'cache hits only need metadata, including stale reports');
  assert.equal(budget.snapshot().totalBytes,after,'cache reads do not retain response copies');
  close();
}
console.log('PASS review plan/sync/Worker admission, Direct and aggregate stations, source release and report cache ownership');
