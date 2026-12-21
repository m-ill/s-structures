import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { checkArtifact, formats, reviewSources as selectReviewSources } from './p21/browser-pilot-checks.mjs';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { selectStaticResult } from '../src/ui/resultSelectionProjection.js';
import { extractProductModel } from '../src/ui/indexNativePersistence.js';

const input=process.argv[2],out=process.argv[3];
if(!input||!out)throw new Error('Usage: node tools/run-p21-pilot.mjs input-book.json new-output-directory');
if(fs.existsSync(out))throw new Error('OUTPUT_ALREADY_EXISTS');
fs.mkdirSync(out,{recursive:true});
const write=(name,value)=>fs.writeFileSync(path.join(out,name),typeof value==='string'?value:JSON.stringify(value,null,2));
const bytes=fs.readFileSync(input),book=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,'')),model=extractProductModel(book);
write('input-book.json',bytes.toString('utf8'));
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
globalThis.Worker=Worker;
fs.mkdirSync(path.join(out,'checkpoint'));
const checkpointPath=key=>path.join(out,'checkpoint',digest(key)+'.json');
const storage={put:async(key,value)=>fs.writeFileSync(checkpointPath(key),JSON.stringify(value)),get:async key=>fs.existsSync(checkpointPath(key))?JSON.parse(fs.readFileSync(checkpointPath(key),'utf8')):undefined,delete:async key=>fs.rmSync(checkpointPath(key),{force:true})};
const target={model:()=>model,location:{search:''},SStructuresCheckpointStorage:storage},bridge=installIndexEngineBridge(target);
const initial=bridge.getWorkflowInputIdentity(),rows=[];
const good=r=>{assert.equal(r?.ok,true,r?.code || 'Workflow step failed');return r;};
function checkReview(record) {
  assert.equal(record.executionStatus,'completed');
  assert.equal(record.designTransferAllowed,false);
  assert.equal(record.stale,false);
  const { summary, checks } = record.result;
  assert.ok(checks.length > 0);
  assert.equal(summary.checkCount, checks.length);
  const counts = Object.fromEntries(Object.keys(summary.counts).map(key => [key, 0]));
  for (const check of checks) {
    assert.ok(Object.hasOwn(counts, check.status));
    counts[check.status]++;
  }
  assert.deepEqual(counts, summary.counts);
  return summary;
}
function readArtifact(id, format, report) {
  const manifest = report.artifactManifest[format];
  let text = '', offset = 0;
  do {
    const chunk = good(bridge.getDesignReviewArtifact(id,{format,offset}));
    assert.equal(chunk.offset,offset);
    assert.equal(chunk.stale,false);
    assert.equal(chunk.sha256,manifest.sha256);
    assert.ok(chunk.content.length > 0 && chunk.content.length <= 12000);
    assert.equal(digest(chunk.content),chunk.chunkSha256);
    text += chunk.content;
    offset = chunk.nextOffset;
    assert.ok(offset === null || (offset === text.length && offset < manifest.totalCharacters));
  } while (offset !== null);
  checkArtifact(Buffer.from(text, 'utf8'), manifest, format, report.reportSnapshotHash);
  return text;
}
try {
 for(const analysisCase of model.analysisCases.filter(c=>c.kind==='static')) {
  const start=performance.now();
  const plan=good(bridge.planElasticWorkflow({caseIds:[analysisCase.id]}));
  const run=good(await bridge.runElasticWorkflow({plan,requestId:`pilot-${analysisCase.id}`}));
  const record=bridge.getAnalysisCaseResult(analysisCase.id);
  const selection=selectStaticResult(record.payload,analysisCase.settings.comboId);
  assert.equal(selection.available,true);const selected=selection.result;
  const row={caseId:analysisCase.id,comboId:analysisCase.settings.comboId,method:analysisCase.settings.pDeltaMethod,elapsedMs:performance.now()-start,analysisRunId:run.steps[0].analysisRunId,status:record.status,ok:record.ok,dmax:selected?.dmax,selectionKeys:Object.keys(selected||{}),managed:bridge.getResourceState().totalBytes};
  rows.push(row);
  write(`${analysisCase.id}.json`,record);write('progress.json',rows);console.log(JSON.stringify(row));
 }
 assert.equal(bridge.getWorkflowInputIdentity().inputHash,initial.inputHash);
 // A report has one authoritative demand source per combination. Direct X/Y
 // replace their first-order sources; both original runs remain in evidence.
 const reviewSources=selectReviewSources(rows);
 const review=good(bridge.startDesignReview({plan:good(bridge.planDesignReview({sources:reviewSources})),requestId:'pilot-review'}));
 const reviewSummary = checkReview(review);
 assert.deepEqual([...review.sourceAnalysisRunIds].sort(),reviewSources.map(s=>s.analysisRunId).sort());
 const report=good(bridge.createDesignReviewReport(review.designRunId));
 write('review.json',review);write('artifact-manifest.json',report.artifactManifest);
 for (const format of formats) {
   write('original-report.' + format,readArtifact(review.designRunId,format,report));
 }
 const get=id=>rows.find(r=>r.caseId===id).dmax;
 assert.ok(Math.abs(get('A-ULS-G1')/get('A-D-ONLY')-1.4)<1e-9);
 assert.ok(get('A-DIRECT-X')>get('A-MAX-EX-P'));assert.ok(get('A-DIRECT-Y')>get('A-MAX-EY-P'));
 const projectId=model.projectId||model.meta?.projectId||model.meta?.id;
 const checkpoint=good(await bridge.saveWorkflowCheckpoint({projectId}));
 write('checkpoint-save.json',checkpoint);
 assert.equal(checkpoint.durable,true);
 target.SStructuresResultSelection.reset();
 const released=good(await bridge.releaseCheckpointedResults({projectId}));
 assert.equal(released.checkpointSha256,checkpoint.sha256);
 assert.equal(bridge.getResourceState().totalBytes,0);
 const restored=good(await bridge.restoreWorkflowCheckpoint({projectId}));
 write('checkpoint-restore.json',restored);
 assert.equal(restored.sha256,checkpoint.sha256);
 assert.equal(restored.inputIdentity.inputHash,initial.inputHash);
 assert.deepEqual(restored.interruptedJobs,[]);
 assert.deepEqual(restored.designRunIds,[review.designRunId]);
 for (const row of rows) {
   const saved = good(bridge.getAnalysisCaseResult(row.caseId));
   const selection = selectStaticResult(saved.payload,row.comboId);
   assert.ok(selection.available);
   assert.equal(selection.result.dmax,row.dmax);
 }
 const current = good(bridge.getDesignReview(review.designRunId));
 assert.deepEqual(checkReview(current),reviewSummary);
 assert.deepEqual(current.sourceAnalysisRunIds,review.sourceAnalysisRunIds);
 for (const format of formats) readArtifact(review.designRunId,format,report);
 write('summary.json',{ok:true,scope:'Node real Worker product workflow',inputFileSha256:digest(bytes),
   inputIdentity:initial,rows,reviewSummary,reportSnapshotHash:report.reportSnapshotHash,
   sourceCount:reviewSources.length,restoredRecords:rows.length,checkpointSha256:checkpoint.sha256,
   artifactManifest:report.artifactManifest,resource:bridge.getResourceState(),
   runtime:process.version,maxRSSKiB:process.resourceUsage().maxRSS});
} catch(error) {write('failure.json',{message:error.message,stack:error.stack,rows});throw error;}
finally {await bridge.disposeRuntime();assert.equal(bridge.getResourceState().totalBytes,0);}
