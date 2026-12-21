// Deterministic contracts only. This test cannot issue browser evidence.
import assert from 'node:assert/strict';
import { assess, classify } from '../tools/p21/browser-pilot.mjs';
import { RECONSTRUCTION, reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';
import { verifyBrowserSummary, verifyPhysicalRecord } from '../tools/p21/browser-pilot-verify.mjs';
import { appliedLoads, checkArtifact, checkBook, checkProjection, checkReadout, checkSave, checkSolves,
  comparable, digest, reconstructionSha256, reviewSources, sha256 } from '../tools/p21/browser-pilot-checks.mjs';
import { readNativeArtifact } from '../tools/p21/browser-pilot-native.mjs';

const bytes = Buffer.from(JSON.stringify(reconstructionBook()));
assert.equal(sha256(bytes), reconstructionSha256);
const {model} = classify(bytes, true);
assert.throws(() => classify(bytes,false), /unapproved/);
assert.throws(() => classify(Buffer.concat([bytes,Buffer.from(' ')]),true), /unapproved/);
const cases = checkBook(model), loads = appliedLoads(model);
assert.equal(model.nodes.filter(n => n.support === 'fixed').length, 6);
assert.equal(model.members.filter(m => m.secId === 'rc3050').length, 21);
assert.equal(model.members.filter(m => m.secId === 'rcsq400').length, 18);
assert.equal(model.members.filter(m => m.matId === 'concrete').length, 39);
assert.equal(model.loads.filter(r => r.type === 'udl').length,30);
assert.equal(model.loads.filter(r => r.type === 'nodal').length,108);
assert.deepEqual(model.diaphragms.map(d => d.nodeIds.length),[6,6,6]);
for (const [name,expected] of Object.entries({
  'D-ONLY':[0,0,-1220.328], 'ULS-G1':[0,0,-1708.4592], 'ULS-G2':[0,0,-1770.3936],
  'SLS-G':[0,0,-1436.328], 'MAX-EX-P':[176.8284,0,-1644.3936], 'MIN-EY-N':[0,-176.8284,-1098.2952],
  'MAX-WY-P':[0,48,-1662.3936], 'MIN-WX-N':[-69.12,0,-1098.2952],
})) expected.forEach((v,i) => assert.ok(Math.abs(loads[name][i]-v) < 1e-9));

// Fixture values isolate the validator from the product solver. They are never
// written to the pilot's evidence or treated as results from a browser.
const rows = cases.map(({id,settings:{comboId,pDeltaMethod:method}}) => ({
  caseId:id,analysisRunId:id + '-run',inputHash:digest(id),comboId,method,
  status:'ok',executionStatus:'completed',qualification:'candidate',designTransferAllowed:false,
  executedTarget:'cpu',stale:false,converged:method === 'direct',
  dmax:method === 'direct' ? 0.002 : (id === 'A-ULS-G1' ? 0.0014 : 0.001),
  rigidTranslationError:0,rigidRotationError:0,reactions:loads[comboId].map(x => -x),
  hashes:{disp:digest([id,1]),memberResults:digest([id,2]),reactions:digest([id,3])},
}));
assert.equal(checkSolves(model,rows),1.4);
assert.equal(reviewSources(rows).length,20);
assert.equal(reviewSources([...rows].reverse()).find(s => s.comboId === 'MAX-EX-P').analysisRunId,'A-DIRECT-X-run');
for (const change of [{executionStatus:'failed'},{stale:true},{dmax:0},{inputHash:''},{comboId:'other'},
  {designTransferAllowed:true},{rigidTranslationError:2e-9},{rigidRotationError:2e-10},
  {qualification:'approved'},{hashes:{}},{reactions:[1,0,0]}]) {
  assert.throws(() => checkSolves(model,[{...rows[0],...change},...rows.slice(1)]));
}
assert.throws(() => checkSolves(model,rows.slice(0,-1)));
assert.throws(() => checkSolves(model,[...rows.slice(0,-1),{...rows.at(-1),converged:false}]));
const view = {result:rows[0],selectedCombo:rows[0].comboId,value:1};
checkReadout(rows[0],view);
assert.throws(() => checkReadout(rows[0],{...view,value:1.0006}));
assert.throws(() => checkReadout(rows[0],{...view,selectedCombo:'other'}));
const original = {rows,review:{checks:digest('checks'),designTransferAllowed:false}};
const before = comparable(original);
assert.equal(checkProjection(model,before.rows),1.4);
assert.throws(() => checkSolves(model,before.rows));
assert.throws(() => checkProjection(model,[...before.rows.slice(1),before.rows.at(-1)]));
assert.deepEqual(before,comparable({...original,rows:rows.map(r => ({...r,analysisRunId:'new-' + r.caseId}))}));
assert.notDeepEqual(before,comparable({...original,rows:rows.map(r => ({...r,dmax:r.dmax * 1.01}))}));
assert.notDeepEqual(before,comparable({...original,review:{...original.review,designTransferAllowed:true}}));
const physical = {caseId:rows[0].caseId,analysisRunId:rows[0].analysisRunId,comboId:rows[0].comboId,
  disp:Object.fromEntries(model.nodes.map(n => [n.id,[0,0,0,0,0,0]])),
  reactions:Object.fromEntries(model.nodes.filter(n => n.support === 'fixed').map(n => [n.id,{rx:0,ry:0,rz:1}])),
  memberResults:Object.fromEntries(model.members.map(m => [m.id,{xs:[0,1],dmaxM:0.001}]))};
const hashes = Object.fromEntries(['disp','memberResults','reactions'].map(key => [key,digest(physical[key])]));
const measure = {...rows[0],reactions:[0,0,6],hashes};
verifyPhysicalRecord(model,measure,physical);
assert.throws(() => verifyPhysicalRecord(model,{...measure,dmax:0.0011},physical));
assert.throws(() => verifyPhysicalRecord(model,{...measure,reactions:[0,0,7]},physical));

const saved = {ok:true,durable:true,projectId:'test',sha256:digest('checkpoint'),byteLength:500,
  interruptedJobs:[],designRunIds:['design']};
const restored = {...saved,inputIdentity:{inputHash:digest('book')}};
checkSave(saved,saved,restored,digest('book'),'design');
assert.throws(() => checkSave(saved,saved,restored,digest('changed'),'design'));
assert.throws(() => checkSave(saved,{...saved,byteLength:499},restored,digest('book'),'design'));
assert.throws(() => checkSave(saved,saved,{...restored,sha256:digest('bad')},digest('book'),'design'));

const text = '보고서😀: 1.4D', file = Buffer.from(text);
const manifest = {reportSnapshotHash:digest('snapshot'),format:'json',encoding:'UTF-8',completeness:'complete',
  byteLength:file.length,totalCharacters:text.length,sha256:sha256(file)};
checkArtifact(file,manifest,'json',manifest.reportSnapshotHash);
assert.throws(() => checkArtifact(file.subarray(1),manifest,'json',manifest.reportSnapshotHash));
const chunk = offset => {
  const content = text.slice(offset,offset+4);
  return {...manifest,offset,content,stale:false,chunkSha256:sha256(content),
    nextOffset:offset+4 < text.length ? offset+4 : null};
};
const read = change => readNativeArtifact(async (_,args) => ({...chunk(args.offset),...change}),'test','json',manifest);
assert.deepEqual(await read({}),file);
for (const change of [{nextOffset:null},{nextOffset:0},{chunkSha256:digest('bad')},{stale:true},{content:''}]) {
  await assert.rejects(read(change));
}
const pair = new Map([['chrome-ui',{route:'ui'}],['chrome-native',{route:'native'}]]);
assert.ok(assess(pair,true).blockers.includes('INCOMPLETE_BROWSER_EVIDENCE'));
assert.ok(assess(new Map(),true).blockers.includes('INCOMPLETE_BROWSER_PAIR'));
assert.ok(assess(pair,false).blockers.includes('EXPLORATORY_OR_CHANGED_CANDIDATE'));
pair.get('chrome-native').failure = 'restore';
assert.equal(assess(pair,true).checks['native-browser-pilot-save-restore'],'FAIL');
function session(route) {
  const native = route === 'native';
  return {route, environment:{channel:'chrome',route,version:'contract-test',
    host:native ? 'Chromium CDP WebMCP' : 'Playwright Chromium',webMCPFlag:native ? 'WebMCP' : null},
    inputHash:digest('book'),paritySha256:digest('projection'),checkpointSha256:digest('checkpoint'),
    counts:{analyses:22,combinations:20,physicalGroups:66,reviewChecks:8,reportFormats:3},
    byteLength:500,captures:19,productPdf:{status:'blocked',code:'PDF_PAGE_LIMIT'},
    toolCalls:native ? {list_sstructures_tools:2,describe_sstructures_tool:1,read_sstructures_tool:1,execute_sstructures_tool:4,
      start_workflow_checkpoint:4,get_workflow_checkpoint_job:2} : {},
    digests:Object.fromEntries(['checks','html','json','csv','captures','restored','physical','report','evidence'].map(k => [k,digest(k)]))};
}
pair.set('chrome-ui',session('ui'));
pair.set('chrome-native',session('native'));
assert.deepEqual(Object.values(assess(pair,true).checks),['PASS','PASS']);
assert.deepEqual(Object.values(assess(pair,false).checks),['BLOCKED','BLOCKED']);
const metadata = {schema:'p21-browser-pilot-v2',candidate:'1'.repeat(40),
  verifiedGitObjects:Object.fromEntries(['src','server','index.html','package.json'].map(k => [k,'2'.repeat(40)])),
  inputHash:digest('book'),inputKind:RECONSTRUCTION,inputFileSha256:reconstructionSha256,
  counts:{sessions:2,completed:2,captures:38},codexInternalBrowser:'NOT_RUN',paritySha256:digest('projection'),
  environments:[...pair.values()].map(s => s.environment),digests:Object.fromEntries(pair),...assess(pair,true)};
verifyBrowserSummary(metadata);
assert.throws(() => verifyBrowserSummary(metadata,{requiredChannels:['chrome','msedge']}));
assert.throws(() => verifyBrowserSummary(metadata,{requireFullChunks:true}));
for (const field of ['start_workflow_checkpoint', 'get_workflow_checkpoint_job']) {
  const skipped = structuredClone(metadata);
  skipped.digests['chrome-native'].toolCalls[field]--;
  assert.throws(() => verifyBrowserSummary(skipped));
}
assert.throws(() => verifyBrowserSummary({...metadata,inputFileSha256:digest('wrong file')}));
assert.throws(() => verifyBrowserSummary({...metadata,paritySha256:digest('wrong digest')}));
pair.get('chrome-ui').paritySha256 = digest('wrong projection');
assert.equal(assess(pair,true).checks['normal-browser-parity'],'FAIL');
pair.get('chrome-native').toolCalls = {};
assert.ok(assess(pair,true).blockers.includes('INCOMPLETE_BROWSER_EVIDENCE'));
console.log('Phase 21 pilot input and validation contracts passed. Browser execution is separate.');
