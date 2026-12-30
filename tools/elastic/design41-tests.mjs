// Product contracts, independent finite-catalog oracle, and file round trips.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createModel} from '../../src/core/model.js';
import {DESIGN_VERSION as version,runDesign,verifyDesign,evaluateSection} from '../../src/design/engine/index.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {verifyProposal} from '../../src/design/engine/proposedModel.js';
import {designReport} from '../../src/report/danb/designReport.js';
import {printView} from '../../src/ui/design/print.js';
import {scheduleCsv} from './design-project.mjs';

const close=(a,b)=>assert.ok(Math.abs(a-b)<Math.max(1,Math.abs(b))*1e-9,[a,b].join(' vs '));
const beam={id:'B',kind:'beam',length:6,b:350,h:550,fc:30,fy:400,fyt:400,diameter:22,
 top:4,bottom:4,side:0,tie:10,spacing:125,cover:45,tolerance:5,aggregate:20,
 comboIds:['U','V'],demands:[-100,140].map((Mz,i)=>({comboId:i?'V':'U',N:0,Vy:i?40:95,Vz:0,T:0,
   My:0,Mz,x:i?3:0,side:'point'}))};
const catalog={beam:{b:[300,350],h:[500,550],diameter:[19,22],top:[3,4],bottom:[3,4],
 side:[0],tie:[10],spacing:[125],cover:[45]}};
const fixed={version,actionScope:'strength-cuts-mm-m-kN-MPa',schedule:[beam],
 settings:{mode:'both',maxTrials:32,maxIterations:3},catalog};
const prices={concrete:151500,rebar:1105.5,steel:1700};
function exhaustive(){
 const solutions=[];
 for(const b of [300,350])for(const h of [500,550])for(const diameter of [19,22])
 for(const top of [3,4])for(const bottom of [3,4]){
  const spec={...beam,b,h,diameter,top,bottom};
  const test=evaluateSection(spec,spec.demands);
  if(test.status==='OK')solutions.push(test);
 }
 assert.ok(solutions.length>1&&solutions.length<32);
 const basis=evaluateSection(beam,beam.demands);
 const objectives={cost:v=>v.concreteM3*prices.concrete+v.steelKg*prices.rebar,steel:v=>v.steelKg,
   concrete:v=>v.concreteM3,balanced:v=>(v.concreteM3/basis.concreteM3+v.steelKg/basis.steelKg)/2};
 for(const [goal,score] of Object.entries(objectives)){
  const request={...fixed,settings:{...fixed.settings,goal,prices}};
  const input=structuredClone(request),progress=[];
  const r=runDesign(request,{onProgress:p=>progress.push(p.phase)});
  assert.deepEqual(request,input);
  assert.equal(r.truncated,false);
  assert.equal(r.after.summary.ng+r.after.summary.unchecked,0);
  assert.equal(r.status,'NOT_CHECKED');
  assert.ok(r.missing.includes('FRAME_REANALYSIS_REQUIRED'));
  assert.equal(r.solves,0);
  assert.equal(progress.at(-1),'replay');
  assert.equal(alternativeBook(request,r).limit,'FIXED_ACTIONS');
  assert.equal(r.designTransferAllowed,false);
  close(r.after.summary.objective,Math.min(...solutions.map(score)));
  assert.equal(r.proof,runDesign(input).proof);
  const saved=JSON.parse(JSON.stringify(r));
  verifyDesign(saved,request);
  saved.after.rows[0].spec.fy=600;
  assert.throws(()=>designReport(saved),{code:'DESIGN_RESULT_CHANGED'});
  input.schedule[0].fc=35;
  assert.throws(()=>verifyDesign(r,input),{code:'DESIGN_INPUT_CHANGED'});
 }
 const short=runDesign({...fixed,settings:{...fixed.settings,maxTrials:1}});
 assert.equal(short.truncated,true);
 assert.ok(short.history.every(h=>h.search.every(t=>t.exact<=1)));
 return solutions.length;
}

function inputTests(){
 const reject=(mutate,code)=>{
  const request=structuredClone(fixed);
  mutate(request,request.schedule[0]);
  assert.throws(()=>runDesign(request),{code});
 };
 reject(q=>q.project={},'DESIGN_UNKNOWN_FIELD');
 reject(q=>q.settings.crackEnvironment='assume','DESIGN_CRACK_ENVIRONMENT_INVALID');
 reject(q=>q.settings={goal:'cost',prices:{concrete:5}},'DESIGN_PRICE_REQUIRED');
 reject(q=>q.members=[{id:'unknown'}],'DESIGN_UNKNOWN_MEMBER');
 reject(q=>q.settings.maxMovementMm=35,'DESIGN_FIXED_ACTIONS_ONLY');
 reject(q=>q.catalog.beam.diameter=[15],'DESIGN_CATALOG_INVALID');
 reject(q=>q.schedule.push(q.schedule[0]),'DESIGN_MEMBER_ID_INVALID');
 reject((q,b)=>b.comboIds.push('missing'),'DESIGN_COMBO_MISSING');
 reject((q,b)=>delete b.demands[1].T,'DESIGN_DEMAND_INVALID');
 reject((q,b)=>b.demands.push(b.demands[0]),'DESIGN_DEMAND_INVALID');
 reject((q,b)=>b.demands[0].x=6.01,'DESIGN_DEMAND_INVALID');
 reject((q,b)=>b.demands[0].My=NaN,'DESIGN_DEMAND_INVALID');
 reject((q,b)=>b.clearLength=8,'DESIGN_CLEAR_LENGTH');
 reject((q,b)=>{q.schedule.push({...b,id:'C',h:500});
  q.members=['B','C'].map(id=>({id,group:'same',locks:['h']}));},'DESIGN_GROUP_LOCK_CONFLICT');
 reject((q,b)=>{q.schedule.push({...b,id:'C',fy:500});
  q.members=['B','C'].map(id=>({id,group:'same'}));},'DESIGN_GROUP_CONFLICT');
 // Lower clearance bound and upper pitch cap are incompatible even
 // before an actual member width is chosen. Do not generalise beyond the catalog.
 const crowded={...fixed,schedule:[{...beam,fy:600}],settings:{...fixed.settings,crackEnvironment:'other'}};
 const conflict=runDesign(crowded);
 assert.equal(conflict.conflicts.length,1);
 assert.equal(conflict.conflicts[0].pairs,2);
 assert.ok(conflict.conflicts[0].low>conflict.conflicts[0].high);
 assert.equal(conflict.status,'NG');
 assert.equal(runDesign({...crowded,settings:{...crowded.settings,crackEnvironment:'dry'}}).conflicts.length,0);
 const pair={...fixed,schedule:[beam,{...beam,id:'C',b:300}],members:[
   {id:'B',group:'G1',locks:['b']},{id:'C',group:'G1'}]};
 const r=runDesign(pair);
 assert.ok(r.after.rows.every(row=>row.spec.b===350));
 assert.ok(r.before.problems.find(p=>p.id==='group'));
 assert.ok(!r.after.problems.find(p=>p.id==='group'));
 const locked=runDesign({...fixed,members:[{id:'B',locked:true}]});
 assert.deepEqual(locked.changed,[]);
 assert.equal(locked.stop,'LOCKED');
 const name='=<img src=x onerror="window.attack()">';
 const probe=runDesign({...fixed,name,schedule:[{...beam,id:name}]});
 assert.ok(!JSON.stringify(designReport(probe)).includes('<img src=x'));
 assert.ok(scheduleCsv(probe).includes('"\'='));
 assert.ok(designReport(probe).pages.length>3);
}

function manualWeight(){
 const m=createModel();
 Object.assign(m.analysisSettings,{includeSelfWeight:false,shearDeformation:false});
 m.nodes=[{id:'A',x:0,y:0,z:0,support:'pin'},
  {id:'C',x:5,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
 m.members=[{id:'B',n1:'A',n2:'C',matId:'concrete',secId:'rc3050',type:'frame'}];
 m.loads=[{id:'d',type:'udl',member:'B',w:9,dir:'-z',case:'D'}];
 m.loadCombinations=[{id:'U',name:'strength',type:'user',factors:{D:1.3}},
  {id:'S',name:'service',type:'service',factors:{D:1}}];
 const analysis={selfWeight:'delta',deadCaseId:'D',unitWeightKNm3:24,beamSlabMm:150,
  columnWeight:'lumped',comboTypes:{U:'strength'}};
 const settings={mode:'evaluate',deflectionLimit:300,beamEndSpacing:true,maxMovementMm:30,crackEnvironment:'dry'};
 const request={version,model:m,settings,analysis,seed:{spacing:85},members:[{id:'B',clearLength:4.6}]};
 const result=runDesign(request);
 assert.equal(result.status,'OK',JSON.stringify(result.after.problems));
 assert.equal(result.after.rows[0].checks.find(c=>c.id==='rc-crack').status,'OK');
 const {book}=alternativeBook(request,result);
 const reopened=importRequest(JSON.parse(JSON.stringify(book)));
 assert.deepEqual(reopened.analysis,analysis);
 assert.deepEqual(reopened.settings,result.settings);
 verifyProposal(reopened.model,request,result);
 const restored=runDesign(reopened);
 close(restored.after.rows[0].spec.clearLength,4.6);
 assert.equal(restored.after.rows[0].actionHash,result.after.rows[0].actionHash);
 const edited=analyzeFrame(reopened.model,[{id:'B',b:400,h:500}],reopened.analysis);
 close(edited.summary.selfWeight.deltaKN,5*24*.1*.35);
 const moved=structuredClone(reopened);
 moved.model.nodes[1].x=6;
 assert.throws(()=>runDesign(moved),{code:'DESIGN_ASSUMPTIONS_CHANGED'});
 reopened.model.meta.sstructuresDesignAssumptions.review.analysis.beamSlabMm=5;
 assert.throws(()=>verifyProposal(reopened.model,request,result),{code:'DESIGN_COPY_INPUT'});
 const add={selfWeight:'add',comboTypes:{U:'strength'}};
 const duplicate=structuredClone(m);
 duplicate.loads[0].w=3.6;
 assert.throws(()=>analyzeFrame(duplicate,[],add),{code:'FRAME_WEIGHT_DUPLICATE_CANDIDATE'});
 duplicate.loads[0].variant='superimposed';
 assert.ok(analyzeFrame(duplicate,[],add).summary.warnings.includes('COINCIDENT_SUPERIMPOSED_WEIGHT_REVIEW'));
 const extra=structuredClone(m);
 extra.loadCases.push({id:'D-SW',type:'dead',name:'manual',enabled:false});
 extra.loads.push({...m.loads[0],id:'sw',case:'D-SW',w:3.6});
 assert.equal(analyzeFrame(extra,[],add).summary.selfWeight.mode,'add');
 extra.loadCases.at(-1).enabled=true;
 extra.loadCombinations[0].factors['D-SW']=1;
 assert.throws(()=>analyzeFrame(extra,[],analysis),{code:'FRAME_WEIGHT_CASE_MISMATCH'});
}
// The server's CSP permits only same-origin fonts in srcdoc. A saved file
// must keep working offline with its own font bytes and licence.
async function previewContract(result,standalone){
 let fail=true,srcdoc='',called=0;
 const pages=designReport(result).pages.map(()=>({
  children:[],getBoundingClientRect:()=>({height:1122}),
  querySelector:()=>({getBoundingClientRect:()=>({top:1050})})
 }));
 const frame={style:{},removeAttribute(){srcdoc='';},
  set srcdoc(value){srcdoc=value;queueMicrotask(()=>this.onload?.());},
  contentDocument:{querySelectorAll:()=>pages,fonts:{ready:Promise.resolve(),
   load:async face=>{called++;assert.match(face,/^(400|700|800) 12px "Nanum Gothic"$/);return fail?[]:[{status:'loaded'}];}}}};
 const paper=printView({ResizeObserver:class{observe(){}disconnect(){}}},
  ()=>({querySelector:()=>frame,clientWidth:780,clientHeight:900}));
 await assert.rejects(paper.open(result),/글꼴/);
 fail=false;
 const ready=await paper.open(result);
 assert.equal(ready.count,pages.length);
 assert.ok(srcdoc.includes("font-src 'self'")&&!srcdoc.includes("data:font/"));
 for(const file of ['regular','bold','extra-bold'])assert.ok(srcdoc.includes('/assets/fonts/danb/'+file+'.woff2'));
 assert.equal(await ready.asHtml(),standalone);
 assert.ok(standalone.includes('SIL OPEN FONT LICENSE')&&standalone.includes('font-src data:'));
 assert.equal(await paper.open(result),ready);
 assert.equal(called,6);
 paper.clear();
 const stale=paper.open(result);
 paper.clear();
 assert.equal(await stale,null);
 assert.equal(srcdoc,'');
 paper.dispose();
}
async function cli(dir){
 const json=f=>JSON.parse(readFileSync(join(dir,f+'.json'),'utf8'));
 const {request,result}=json('review');
 verifyDesign(result,json('input'));
 const summary=json('summary');
 assert.equal(summary.proof,result.proof);
 assert.equal(summary.status,'OK');
 assert.equal(summary.designTransferAllowed,false);
 const html=readFileSync(join(dir,'danb.html'),'utf8');
 assert.ok(html.includes('data:font/')&&html.includes('단면·배근 검토 계산서'));
 await previewContract(result,html);
 assert.equal(summary.reportPages,designReport(result).pages.length);
 assert.equal(readFileSync(join(dir,'members.csv'),'utf8'),scheduleCsv(result));
 const proposal=importRequest(json('review.book'));
 verifyProposal(proposal.model,request,result);
 const check=runDesign(proposal);
 assert.equal(check.status,result.status);
 assert.equal(check.after.rows.length,result.after.rows.length);
 for(const [i,row] of check.after.rows.entries()){
  const tested=result.after.rows[i];
  assert.equal(row.actionHash,tested.actionHash);
  assert.equal(row.serviceHash,tested.serviceHash);
  assert.deepEqual(row.bars,tested.bars);
 }
}
const feasible=exhaustive();
inputTests();
manualWeight();
if(process.argv[2])await cli(process.argv[2]);
console.log(JSON.stringify({ok:true,feasible,catalog:32,objectives:4,fileRoundTrip:!!process.argv[2]}));
