import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cooperativeStableHash, stableHash, stableStringify} from '../src/core/stableHash.js';
import {createAnalysisRunRecord, createAnalysisRunRecordAsync} from '../src/core/analysisRunRecord.js';
import {createWorkflowResultStore} from '../src/compute/product/workflowResults.js';
import {PRACTICAL_DESIGN_LIMITS, reviewFitsBudget} from '../src/metadata/practicalDesignLimits.js';
import {createResourceBudget} from '../src/core/resourceBudget.js';
import {recordPhase7AnalysisAttempt} from '../src/ui/phase7AnalysisRecords.js';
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
