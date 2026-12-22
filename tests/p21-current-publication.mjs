import assert from 'node:assert/strict';
import {createAnalysisProductService} from '../src/compute/product/analysisProductService.js';
import {createHash} from 'node:crypto';
import {cooperativeStableHash, stableHash, stableStringify} from '../src/core/stableHash.js';
import {createAnalysisRunRecord, createAnalysisRunRecordAsync} from '../src/core/analysisRunRecord.js';
import {createWorkflowInputIdentity} from '../src/core/workflowIdentity.js';
import {publicationProjection,workflowResultProjection} from '../src/core/workflowResultProjection.js';
import {createWorkflowResultStore} from '../src/compute/product/workflowResults.js';
import {PRACTICAL_DESIGN_LIMITS, reviewFitsBudget} from '../src/metadata/practicalDesignLimits.js';
import {createResourceBudget} from '../src/core/resourceBudget.js';
import {recordPhase7AnalysisAttempt,stagePhase7AnalysisAttempt} from '../src/ui/phase7AnalysisRecords.js';
import {reviewPdfLines, reviewPdfPreflight} from '../src/report/phase22/browserReviewPdf.js';
import {p9M1CantileverModel} from './helpers/p9M1Fixture.mjs';

const shared = {label:'한글😀'.repeat(1030), n:1.25, empty:NaN, optional:undefined};
const value = {nested:Array.from({length:97}, (_, i) => [shared, i, -0, undefined]), empty:null, note:'\ud800'};
const expected = createHash('sha256').update(stableStringify(value)).digest('hex');
const bytes = [];
assert.equal(await cooperativeStableHash(value, {onBytes:n=>bytes.push(n)}), expected);
assert.equal(stableHash(value), expected);
assert.equal(bytes.at(-1), Buffer.byteLength(stableStringify(value)));
assert.ok(bytes.length > 64 && bytes.every((n,i) => i === 0 || bytes[i-1] < n));
const controller = new AbortController();
await assert.rejects(cooperativeStableHash(value, {
  signal:controller.signal, onBytes:n=>{ if (n >= 65536) controller.abort(); },
}), {name:'AbortError'});
await assert.rejects(cooperativeStableHash('early',{signal:controller.signal}), {name:'AbortError'});
// The same canonical bytes must survive a deeply nested result tree without
// resuming a chain of generator calls, including abort and iterator cleanup.
const depth = 12000;
let deep = '끝';
for (let i=0; i<depth; i++) deep = {child:[deep]};
const deepExpected = createHash('sha256')
  .update('{"child":['.repeat(depth)).update('"끝"').update(']}'.repeat(depth)).digest('hex');
assert.equal(stableStringify(deep), '{"child":['.repeat(depth)+'"끝"'+']}'.repeat(depth));
assert.equal(stableHash(deep), deepExpected);
assert.equal(await cooperativeStableHash(deep), deepExpected);
let closed = 0;
const special = [];
special[Symbol.iterator] = function* () {
  try { yield 1; yield deep; yield 2n; } finally { closed++; }
};
assert.throws(() => stableHash(special), /BigInt/);
assert.equal(closed, 1);
const abortDeep = new AbortController();
await assert.rejects(cooperativeStableHash(special, {signal:abortDeep.signal,
  onBytes:n=>{ if (n >= 65536) abortDeep.abort(); },
}), {name:'AbortError'});
assert.equal(closed, 2);
const cyclic = {}; cyclic.child=cyclic;
await assert.rejects(cooperativeStableHash(cyclic), /circular/);
await assert.rejects(cooperativeStableHash([1n]), /BigInt/);

const model = p9M1CantileverModel();
const input = {model, analysisCase:{kind:'static',id:'snapshot'}, result:{ok:true,payload:value}};
const syncRecord = createAnalysisRunRecord(input);
const pending = createAnalysisRunRecordAsync(input);
shared.n = 7;
const record = await pending;
assert.deepEqual(record, syncRecord, 'changing the caller object cannot alter the in-flight snapshot');
assert.equal(record.result.payload.nested[0][0].n, 1.25);
const store = createWorkflowResultStore();
await assert.rejects(store.prepareAnalysis(record, {}, {}), /INPUT_IDENTITY_INVALID/);
store.dispose();

// The internal comparison can share unchanged frozen branches, while public
// projections and caller-supplied results must stay fully independent.
{
  const unchanged = {forces:[[1,2,3],{moment:-2}],name:'부재'};
  const timed = {elapsedMs:4,stage:{completedAt:'end',durationMs:52,force:1}};
  const protectedInput = {timed,alias:timed,flags:new Set(['authored'])};
  const diagnostics = Object.assign([],{issues:[{code:'test'}]});
  const ordinary = {unchanged,timed,diagnostics,path:[unchanged,timed],date:new Date(123),flags:new Set(['x'])};
  const candidate = {...input,result:{ok:true,completedAt:'done',payload:{
    ...ordinary, model:protectedInput, input:protectedInput, settings:protectedInput,
    analysisCase:protectedInput, ['__proto__']:timed,
  }}};
  const captured = await createAnalysisRunRecordAsync(candidate,{freezeForPublication:true});
  const source = captured.result;
  const view = publicationProjection(source);
  assert.deepEqual(view,workflowResultProjection(source));
  assert.equal(view.payload.unchanged,source.payload.unchanged);
  assert.deepEqual(view.payload.diagnostics,[]);
  assert.equal(source.payload.diagnostics.issues[0].code,'test');
  assert.ok(Object.isFrozen(source.payload.diagnostics.issues[0]));
  assert.equal(view.payload.path[0],source.payload.unchanged);
  assert.notEqual(view.payload.path,source.payload.path);
  assert.ok(Object.isFrozen(view.payload.path[0].forces[1]));
  assert.equal(view.payload.timed.elapsedMs,undefined);
  assert.equal(view.payload.timed.stage.durationMs,undefined);
  assert.equal(view.payload.model.timed.elapsedMs,4);
  assert.equal(view.payload.model.timed,view.payload.model.alias);
  assert.notEqual(view.payload.input,source.payload.input);
  assert.notEqual(view.payload.input,view.payload.model);
  assert.equal(view.payload['__proto__'].elapsedMs,undefined);
  assert.equal(Object.getPrototypeOf(view.payload),Object.prototype);
  assert.equal(source.completedAt,'done');
  assert.equal(source.payload.timed.stage.durationMs,52);
  assert.notEqual(workflowResultProjection(source).payload.unchanged,source.payload.unchanged);
  assert.notEqual(publicationProjection(Object.freeze({...source})).payload.unchanged,source.payload.unchanged);
  const shallow = Object.freeze({row:{x:1}});
  const external = publicationProjection(shallow);
  shallow.row.x = 9;
  assert.equal(external.row.x,1);
  unchanged.forces[1].moment=0;
  assert.equal(view.payload.unchanged.forces[1].moment,-2);
  for (const array of [Object.assign([,timed],{extra:1}),[1,,2],Object.assign([3],{tag:'extra'})]) {
    const edge = await createAnalysisRunRecordAsync({...input,result:{ok:true,payload:array}},
      {freezeForPublication:true});
    assert.deepEqual(publicationProjection(edge.result),workflowResultProjection(edge.result));
  }
  const identity = createWorkflowInputIdentity(input);
  const staged = createWorkflowResultStore();
  const persist = await staged.prepareAnalysis(Object.freeze(captured),identity);
  assert.equal(staged.getResourceState().analyses,0);
  persist();
  const [entry]=staged.exportState().analyses;
  assert.equal(entry.resultHash,stableHash(source));
  assert.equal(entry.canonicalResultHash,stableHash(workflowResultProjection(source)));
  assert.deepEqual(entry.result,source);
  staged.dispose();
}

// A runner may retain or mutate the object it handed to the service. All
// post-await decisions must be made from the same isolated snapshot.
{
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const row = {force:42}, raw = {caseId:'A', kind:'static', ok:true, status:'ok',
    summary:{count:1}, message:'original', payload:{first:row, repeat:row}};
  const privateModel = {...model, analysisCases:[{id:'A',kind:'static',settings:{pDeltaMethod:'off'}}]};
  const service = createAnalysisProductService({
    getModel:()=>privateModel, environment:{workerSupported:true},
    captureInputIdentity:()=>({caseId:'A'}), caseRunner:async()=>raw,
    preparePublication:async ({result}) => {entered.resolve(result); await release.promise;},
  });
  try {
    const job = service.start({caseId:'A',computeTarget:'cpu'});
    const pending = service.wait(job.id);
    const isolated = await Promise.race([entered.promise,pending.then(()=>{throw Error('No pending record')})]);
    assert.notEqual(isolated.payload,raw.payload);
    assert.equal(isolated.payload.first,isolated.payload.repeat);
    assert.equal(service.getStatus(job.id).resultAvailable,false);
    assert.equal(service.getResult(job.id),null);
    raw.payload.first.force = 0;
    raw.status = 'failed'; raw.summary.count = 0; raw.message = 'external edit';
    release.resolve();
    const done = await pending;
    assert.equal(done.status,'completed');
    assert.deepEqual(done.resultSummary,{count:1});
    const result = service.getResult(job.id);
    assert.equal(result.status,'ok');
    assert.equal(result.payload.first.force,42);
    assert.equal(result.payload.first,result.payload.repeat);
    result.payload.first.force = -1;
    assert.equal(service.getResult(job.id).payload.first.force,42);
  } finally { release.resolve(); service.dispose(); }
}

// Custom publication hooks can annotate their own result. They must not
// turn a rejected analysis into a success or rewrite the service's result.
for (const prepare of [true, false]) {
  const privateModel = {...model,analysisCases:[{id:'A',kind:'static',settings:{pDeltaMethod:'off'}}]};
  const raw = {caseId:'A',kind:'static',ok:false,status:'failed',message:'solver rejected',
    summary:{count:3},payload:{failures:new Set(['A'])}};
  let preparedResult, publishedResult;
  function annotate(result) {
    result.ok = true; result.status = 'ok'; result.message = 'edited';
    result.summary.count = 0; result.payload.failures.clear();
  }
  const service = createAnalysisProductService({
    getModel:()=>privateModel, environment:{workerSupported:true},
    captureInputIdentity:()=>({caseId:'A'}),caseRunner:async()=>raw,
    preparePublication:prepare ? async ({result})=>{preparedResult=result; annotate(result);} : undefined,
    onPublishResult({result}) {publishedResult=result; annotate(result);},
  });
  try {
    const job = service.start({caseId:'A',computeTarget:'cpu'});
    const done = await service.wait(job.id);
    assert.equal(done.status,'failed');
    assert.equal(done.progressMessage,'solver rejected');
    assert.deepEqual(done.resultSummary,{count:3});
    if (prepare) assert.equal(preparedResult,publishedResult);
    publishedResult.payload.failures.add('B');
    const saved = service.getResult(job.id);
    assert.equal(saved.status,'failed');
    assert.equal(saved.ok,false);
    assert.deepEqual(saved.summary,{count:3});
    assert.deepEqual([...saved.payload.failures],['A']);
    assert.deepEqual([...raw.payload.failures],['A']);
  } finally {service.dispose();}
}

// The built-in path captures before its first yield, including mutable Set
// entries. A late mutation cannot change job state or either catalog.
{
  const original = {force:17}, flags = new Set(['M1']);
  const raw = {caseId:'A',kind:'static',ok:true,status:'ok',qualification:'candidate',
    summary:{count:1},payload:{first:original,repeat:original,flags}};
  const target = {SStructuresWorkflowResults:{
    async prepareAnalysis(record) {
      assert.equal(record.result.payload.first.force,17);
      assert.equal(record.provenance.resultQualification.requestedValue,'candidate');
      return ()=>{};
    },
  }};
  const privateModel = {...model,analysisCases:[{id:'A',kind:'static',settings:{pDeltaMethod:'off'}}]};
  const service = createAnalysisProductService({
    getModel:()=>privateModel, environment:{workerSupported:true},
    captureInputIdentity:()=>({caseId:'A'}), caseRunner:async()=>raw,
    prepareIsolatedPublication:args=>stagePhase7AnalysisAttempt(target,args.model,args.analysisCase,args.result,args),
    onPublishResult:({prepared})=>prepared(),
  });
  let mutated = false;
  service.subscribe((job,event)=>{
    if (event!=='progress' || mutated || job.stage!=='analysis-integrity') return;
    mutated = true;
    original.force = -1; flags.add('M2');
    raw.status = 'failed'; raw.summary.count = 0; raw.qualification = 'verified';
  });
  try {
    const job = service.start({caseId:'A',computeTarget:'cpu'});
    const done = await service.wait(job.id);
    assert.equal(mutated,true);
    assert.equal(done.status,'completed',JSON.stringify(done.error));
    assert.equal(done.resultSummary.count,1);
    const saved = target.__SStructuresAnalysisResults.A;
    assert.equal(saved.payload.first,saved.payload.repeat);
    assert.equal(saved.payload.first.force,17);
    assert.deepEqual([...saved.payload.flags],['M1']);
    assert.equal(saved.analysisProvenance.resultQualification.requestedValue,'candidate');
    const returned = service.getResult(job.id);
    returned.payload.flags.add('M3'); returned.payload.first.force = 11;
    assert.deepEqual([...service.getResult(job.id).payload.flags],['M1']);
    assert.equal(saved.payload.first.force,17);
  } finally { service.dispose(); }
}

// Either catalog can refuse admission. Neither failure publishes a partial run.
for (const tiny of [false, true]) {
  const budget = createResourceBudget({maxBytes:tiny ? 1 : 1024**2});
  if (!tiny) budget.reserve('legacy-run-catalog', 25);
  const before = budget.snapshot();
  let attempts = 0;
  const target = {SStructuresResourceBudget:budget, SStructuresEngine:{getWorkflowInputIdentity:()=>({})},
    SStructuresWorkflowResults:{recordAnalysis(){ attempts++; throw new Error('CATALOG_REFUSED'); }}};
  assert.throws(() => recordPhase7AnalysisAttempt(target, model, input.analysisCase, {ok:true,caseId:'snapshot'}),
    tiny ? /MANAGED_MEMORY_BUDGET_EXCEEDED/ : /CATALOG_REFUSED/);
  assert.equal(attempts, tiny ? 0 : 1);
  assert.deepEqual(budget.snapshot().owners, before.owners);
  assert.deepEqual(target.__SStructuresAnalysisRunStore.attempts, {});
  assert.equal(target.__SStructuresResultRevision, undefined);
  assert.deepEqual(target.__SStructuresAnalysisResults, {});
}

// Focused design remains capped at eight sources. A preliminary report may
// combine 20 existing sources only within the same aggregate work envelope.
assert.equal(PRACTICAL_DESIGN_LIMITS.maxSources, 8);
assert.equal(reviewFitsBudget(39, 20, Array(20).fill(819)), true);
assert.equal(reviewFitsBudget(300, 8, Array(8).fill(6300)), true);
assert.equal(reviewFitsBudget(120, 20, Array(20).fill(2520)), true);
assert.equal(reviewFitsBudget(121, 20), false);
assert.equal(reviewFitsBudget(1, 21), false);
assert.equal(reviewFitsBudget(301, 1), false);
assert.equal(reviewFitsBudget(39, 20, Array(20).fill(2521)), false);
assert.equal(reviewFitsBudget(39, 20, [6301, ...Array(19).fill(1)]), false);
assert.equal(reviewFitsBudget(39, 20, [1]), false);
assert.equal(reviewFitsBudget(39, 1, [-1]), false);
const report = n => ({snapshot:{designReview:{checks:new Array(n)}}});
assert.equal(reviewPdfPreflight(report(1)).ready, true);
assert.equal(reviewPdfPreflight(report(4796)).ready, true);
assert.equal(reviewPdfPreflight(report(4797)).code, 'PDF_PAGE_LIMIT');
assert.equal(reviewPdfPreflight(report(4801)).code, 'PDF_PAGE_LIMIT');
const nearLimit = report(4796);
Object.assign(nearLimit.snapshot, {project:{id:'example'},analysis:{}});
Object.assign(nearLimit.snapshot.designReview, {summary:{practical:{}}, inputIdentity:{},
  sourceAnalysisRunIds:['S'], messages:[{code:'I'}], limitations:['L'], ruleSources:[{}]});
const headings = structuredClone(nearLimit);
headings.snapshot.designReview.checks = [];
assert.equal([...reviewPdfLines(headings)].length, 18);
assert.equal(reviewPdfPreflight(nearLimit).minimumPages, 401);
assert.equal(reviewPdfPreflight(nearLimit).ready, false);
assert.deepEqual(reviewPdfPreflight(report(15984)), {ready:false, minimumPages:1333, maxPages:400, code:'PDF_PAGE_LIMIT'});
console.log('PASS publication integrity, abort, catalog rollback, 20-source bounds and oversized PDF preflight');
