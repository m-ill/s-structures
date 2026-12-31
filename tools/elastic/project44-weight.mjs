import assert from 'node:assert/strict';
import {stableHash} from '../../src/core/stableHash.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {createSelfWeightLoads} from '../../src/solver/linear3dPost.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {DESIGN_VERSION} from '../../src/design/engine/input.js';
import {prepareLegacyWeight,rebuildRevisionLoads} from '../../src/design/project/legacyWeight.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {designExample} from '../../src/ui/design/examples.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {readProject,projectBook,acceptReplay} from '../../src/ui/project/files.js';
import {nextDraft,newReview} from '../../src/ui/project/form.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+' vs '+b);
const run=async request=>verifyProject(await runProject(request),request);
function bay(mode){
 const {model}=projectBay({planar:true,coefficient:0});
 model.analysisSettings.includeSelfWeight=mode==='native';
 model.loads=[
  {id:'q',case:'D',type:'udl',member:'G1',dir:'-z',w:mode==='delta'?40:10,unit:'kN/m'},
  {id:'p',case:'L',type:'udl',member:'G1',dir:'-z',w:5,unit:'kN/m'}];
 return readProject({version:DESIGN_VERSION,model,analysis:{selfWeight:mode,...mode==='delta'?
  {unitWeightKNm3:24,beamSlabMm:150,columnWeight:'lumped'}:{}}}).request;
}
function compare(revision,expected){
 for(const c of expected.summary.combinations){
  const trace=revision.traces.find(t=>t.id===c.comboId);
  assert.equal(trace.type,c.comboType);
  near(trace.load[2],c.load[2]);near(trace.reaction[2],c.reaction[2]);
 }
}
function reject(request,edit,code){
 const copy=structuredClone(request);
 edit(copy.model,copy);
 assert.throws(()=>prepareLegacyWeight(copy),{code});
}

const add=bay('add'),native=bay('native'),delta=bay('delta');
assert.deepEqual(prepareLegacyWeight(add).model,native.model);
const {model:original}=add;
reject(native,(m,q)=>{q.seedRequest.analysis.selfWeight='add';},'FRAME_WEIGHT_CONFLICT');
reject(add,(m,q)=>{q.seedRequest.analysis.selfWeight='native';},'FRAME_WEIGHT_CONFLICT');
reject(add,(m,q)=>{q.seedRequest.analysis={};},'FRAME_WEIGHT_REQUIRED');
reject(add,(m,q)=>{q.seedRequest.analysis.deadCaseId='L';},'FRAME_DEAD_CASE_REQUIRED');
reject(add,(m,q)=>{q.basis.mode='derive';},'FRAME_WEIGHT_CONFLICT');
reject(add,(m,q)=>{q.seedRequest.analysis.comboTypes={'D-ONLY':'strength'};},'FRAME_COMBO_TYPE_REQUIRED');
reject(add,m=>{m.loads[0].w=createSelfWeightLoads(m).find(l=>l.member==='G1').w;},'FRAME_WEIGHT_DUPLICATE_CANDIDATE');
reject(delta,m=>{m.loads[0].w=1;},'FRAME_BASE_WEIGHT_INSUFFICIENT');
reject(delta,(m,q)=>{q.seedRequest.analysis.beamSlabMm=2000;},'FRAME_WEIGHT_BASIS');
const raw=projectRequest(native.model);
reject(raw,m=>{m.loadCases=m.loadCases.filter(c=>c.id!=='D');},'FRAME_DEAD_CASE_REQUIRED');
reject(raw,m=>{for(const c of m.loadCombinations)delete c.factors.D;},'FRAME_GRAVITY_COMBO_REQUIRED');
assert.equal(prepareLegacyWeight(projectRequest(original)).model.analysisSettings.includeSelfWeight,false);

// The source book is the original modeller session. Adding weight is an
// analysis option, never a reason to rewrite the source or lose drawings.
for(const request of [add,delta]){
 const options=request.seedRequest.analysis,automatic=options.selfWeight==='add';
 const book=createProductBook(request.model,{strokes:[{color:'blue'}]});
 const source=stableHash(book);
 request.strategy='manual';request.changes=[{memberId:'P1',B:650,H:650}];
 const result=await run(request),{base,trial}=result;
 const expected=analyzeFrame(request.model,[],options);
 const revised=analyzeFrame(request.model,[{id:'P1',b:650,h:650}],options);
 compare(base,expected);compare(trial,revised);
 near(base.ledger.dead,automatic?147.9522572856:216);
 near(trial.ledger.dead,revised.summary.combinations[0].reaction[2]);
 assert.equal(trial.model.analysisSettings.includeSelfWeight,automatic);
 assert.equal(trial.model.loads.length,automatic?2:4);
 assert.ok(result.comparison.loadsChanged);
 if(!automatic){
  near(trial.ledger.legacyWeight.deltaKN,2.754);
  assert.equal(trial.ledger.legacyWeight.addedLoads,2);
  const changed=structuredClone(trial.model);
  changed.loads.at(-1).P+=.1;
  assert.throws(()=>rebuildRevisionLoads(base.model,changed,request.basis,request.basis,request.seedRequest),
   {code:'PROJECT_LOAD_REVISION_CONFLICT'});
 }
 const saved=projectBook(request,result,'trial',{book});
 assert.equal(stableHash(book),source);
 assert.deepEqual(saved.pages[0].strokes,book.pages[0].strokes);
 assert.equal(extractProductModel(saved).analysisSettings.includeSelfWeight,automatic);
 const reopened=readProject(JSON.stringify(saved));
 const replay=await run(reopened.request);
 acceptReplay(reopened.replay,replay);
 const step=nextDraft(reopened,{request:reopened.request,result:replay},'trial');
 const mode=automatic?'native':'delta';
 assert.equal(step.request.seedRequest.analysis.selfWeight,mode);
 assert.equal(newReview(reopened).request.seedRequest.analysis.selfWeight,mode);
 const second=await run(step.request);
 compare(second.base,revised);
 assert.equal(second.base.model.loads.length,trial.model.loads.length);
 projectBook(step.request,second,'base',{book:step.book});
}

// The optimiser has already appended the signed change for a smaller
// column. Recompute it independently and ensure it is applied exactly once.
for(const selfWeight of ['add','delta']){
 const legacy=designExample('column');
 legacy.model.analysisSettings.includeSelfWeight=false;
 legacy.analysis={selfWeight,comboTypes:{U:'strength',S:'service'}};
 for(const c of legacy.model.loadCombinations)c.type='user';
 const {request}=readProject(legacy);request.strategy='seed';
 const {base,trial}=await run(request);
 compare(base,analyzeFrame(request.model,[],legacy.analysis));
 near(base.ledger.dead,selfWeight==='add'?211.2972608:200);
 near(trial.ledger.dead,selfWeight==='add'?206.3547092:195.0574484);
 assert.equal(trial.model.loads.length,selfWeight==='add'?2:3);
 if(selfWeight==='delta'){
  assert.equal(trial.model.loads.at(-1).dir,'+z');
  const old=projectRequest(trial.model);
  delete old.model.meta.sstructuresWeightRevision;
  reject(old,m=>{m.members[0].secId='rcsq400';},'DESIGN_ASSUMPTIONS_CHANGED');
  old.strategy='manual';old.changes=[{memberId:'C1',B:400,H:400}];
  const updated=await run(old);
  near(updated.base.ledger.dead,195.0574484);near(updated.trial.ledger.dead,200);
  const book=readProject(JSON.stringify(projectBook(old,updated,'trial')));
  const next=nextDraft(book,{request:old,result:updated},'trial');
  near((await run(next.request)).base.ledger.dead,200);
  reject(next.request,m=>{m.loads.at(-1).w+=.1;},'DESIGN_ASSUMPTIONS_CHANGED');
 }
 assert.equal(trial.model.analysisSettings.includeSelfWeight,selfWeight==='add');
}
const steel=designExample('torsion');
const {request}=readProject(steel);
const {base}=await run(request);
compare(base,analyzeFrame(request.model,[],steel.analysis));
assert.ok(base.ledger.dead>0);
console.log('Legacy add/native/delta, combo purposes, revisions, seed and book replay verified.');