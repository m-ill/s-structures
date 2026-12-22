import assert from 'node:assert/strict';
import { getFloatingBounds } from '../src/ui/floatingPanel.js';
import { installIndexAnalysisCenter } from '../src/ui/indexAnalysisCenter.js';
import { latestDisplayResult, resultCanDisplay } from '../src/ui/resultSelectionProjection.js';
import { elasticMotion } from '../src/ui/elasticMotion.js';
import { displayedCaseSettings, caseFormPatch, parseNumberSeries, parseSpectrumPoints, validateCaseFields } from '../src/ui/analysisCaseForm.js';
import { createFakeIndexDocument, buildNativeIndexShell } from './helpers/fakeIndexDom.mjs';

const box={boundsElement:{getBoundingClientRect:()=>({top:93,left:7,width:380,height:650})},viewportPadding:8};
assert.deepEqual(getFloatingBounds({},{...box,position:'fixed'}),
  {left:15,top:101,width:364,height:634,globalLeft:0,globalTop:0});
assert.deepEqual(getFloatingBounds({},{...box,position:'absolute'}),
  {left:8,top:8,width:364,height:634,globalLeft:7,globalTop:93});

assert.deepEqual(parseSpectrumPoints('0:0.1, .5 : 1e-3\r\n1  .3'),[{period:0,sa:0.1},{period:0.5,sa:0.001},{period:1,sa:0.3}]);
for(const input of ['','0:1','0:0.4, 0:0.5','2:1, 1:0','-.01:1,2:3','0:1,1:-2','0:1,,2:1','0:1,3:Infinity','0:1,4:2:3','0:1,0x3:1']) {
  assert.throws(()=>parseSpectrumPoints(input),{fieldId:'ssRsaPoints'});
}
assert.deepEqual(parseNumberSeries('1, -3 ; 1.2e-3 0'),[1,-3,.0012,0]);
assert.deepEqual(parseNumberSeries('1\r\n0\r\n-.5'),[1,0,-.5]);
for(const input of ['','1','1,,0','1\n\n2','1;2;e','1,2\n3,4','1,0x4','0 1\n.1 -1','1,NaN','1,1e999']) {
  assert.throws(()=>parseNumberSeries(input),{fieldId:'ssLthaAccelerations'});
}
assert.deepEqual(elasticMotion('0\t0\n0.02, 2\n.04 -3','pairs'),{dt:.02,accelerations:[0,2,-3]});
for(const pairs of ['0 1\n.01 3\n.03 4','1 1\n2 3','0 1\n0 3','0 1\n-.01 2','0 1 2\n.02 1 2']) {
  assert.throws(()=>elasticMotion(pairs,'pairs'),{code:'DYNAMIC_HISTORY_TIME_INVALID'});
}
for(const dt of [-1,0,'','abc',Infinity]) assert.throws(()=>elasticMotion('1 2','values',dt));
const validate=field=>validateCaseFields({querySelectorAll:()=>[{type:'number',id:'ssLthaDt',...field}]});
for (const value of ['','-2','0','1e400']) assert.throws(()=>validate({value}),{fieldId:'ssLthaDt'});
assert.throws(()=>validate({id:'ssRsaModeCount',step:'1',value:'2.4'}));
assert.doesNotThrow(()=>validate({value:'0.0002',min:'0.00001',step:'any'}));

const saved={kind:'linearTha',settings:{direction:'x',modeCount:8,record:{dt:0.01,unit:'g',id:'K',accelerations:[0,1,0]}},
  input:{direction:'z'},inputRefs:{massSourceId:'source-A',recordId:'K'}};
const shown=displayedCaseSettings(saved);
assert.equal(shown.massSource.id,'source-A');
assert.equal(shown.modalModeCount,8);
assert.deepEqual([shown.dt,shown.direction,shown.accelerationUnit],[0.01,'z','g']);
const patch=caseFormPatch(saved,{...shown,direction:'y',dt:.02,massSource:{id:'source-B'},recordId:'K2',modalModeCount:4},
  JSON.stringify([['ssLthaDirection','z'],['ssLthaDt','.01'],['ssLthaMassSource','source-A'],['ssLthaRecordId','K'],['ssLthaModeCount','8']]),
  JSON.stringify([['ssLthaDirection','y'],['ssLthaDt','.02'],['ssLthaMassSource','source-B'],['ssLthaRecordId','K2'],['ssLthaModeCount','4']]));
assert.equal(patch.input.direction,'y');
assert.equal(patch.settings.direction,'x');
assert.equal(patch.settings.record.dt,.02);
assert.equal(patch.settings.modeCount,4);
assert.equal(patch.inputRefs.recordId,'K2');
assert.equal(patch.settings.record.id,'K2');
assert.equal(patch.inputRefs.massSourceId,'source-B');
assert.equal(saved.settings.record.dt,.01);
assert.deepEqual(patch.settings.record.accelerations,saved.settings.record.accelerations);

const model={nodes:[],members:[],loadCombinations:[{id:'D'},{id:'P'}],analysisCases:[
  {id:'A',kind:'static',status:'ok',settings:{comboId:'P',pDeltaMethod:'off'},input:{comboId:'D'}},
  {id:'B',kind:'static',status:'ok',settings:{comboId:'P',pDeltaMethod:'direct'}},
]};
const document=createFakeIndexDocument();
buildNativeIndexShell(document);
const target={document,model:()=>model,localStorage:{getItem:()=>null,setItem(){}}};
document.defaultView=target;
const jobs=[], successful={caseId:'A',kind:'static',runRecordId:'previous',status:'ok',ok:true,payload:{}};
target.__SStructuresAnalysisResults={A:successful};
target.__SStructuresAnalysisLatestAttempts={A:successful};
let mode='throw', rejectPending;
const bridge=target.SStructuresEngine={
  getCurrentModel:()=>model,getAnalysisCases:()=>model.analysisCases,validateAnalysisRun:()=>({ok:true}),
  updateAnalysisCase:(id,patch)=>Object.assign(model.analysisCases.find(c=>c.id===id),patch),
  startAnalysisRun:({analysisCase})=>{
    if (mode==='throw') throw new Error('start failed');
    if (mode==='missing') return null;
    const job={id:'job-'+jobs.length,caseId:analysisCase.id,status:'running',inputs:displayedCaseSettings(analysisCase)};
    jobs.push(job);
    return job;
  },
  getProductAnalysisService:()=>({wait:async()=>{
    if (mode==='timeout') throw new Error('timeout');
    if (mode==='deferred') return new Promise((_,reject)=>{rejectPending=reject;});
  }}),
  getAnalysisRunStatus:()=>({...jobs.at(-1),status:mode}),
  getAnalysisRunResult:()=>mode==='completed'?{ok:true,status:'ok',caseId:jobs.at(-1).caseId,runRecordId:jobs.at(-1).id}:null,
};
const center=installIndexAnalysisCenter(target,{bridge});
center.open();
assert.equal(document.getElementById('ssStaticCombo').value,'D');
bridge.validateAnalysisRun=()=>({ok:false,blocking:[{message:'choose another source'}]});
await center.run('A');
assert.equal(model.analysisCases[0].status,'blocked');
assert.equal(resultCanDisplay(latestDisplayResult(target,'A')),false);
assert.equal(jobs.length,0);
bridge.validateAnalysisRun=()=>({ok:true});
for (mode of ['throw','missing','timeout','failed','cancelled','blocked']) {
  await center.run('A');
  assert.ok(['failed','cancelled','blocked'].includes(model.analysisCases[0].status),mode);
  assert.equal(resultCanDisplay(latestDisplayResult(target,'A')),false,mode);
  assert.equal(center.getState().resultSelection.activeResultId,null);
  assert.equal(center.state.pending,false);
  assert.equal(document.getElementById('ssAcRunAll').disabled,false);
}
mode='completed';
await center.retry();
assert.equal(model.analysisCases[0].status,'ok');
const original=structuredClone(model.analysisCases);
await center.runAll();
assert.deepEqual(jobs.slice(-2).map(j=>[j.inputs.comboId,j.inputs.pDeltaMethod]),[['D','off'],['P','direct']]);
assert.deepEqual(model.analysisCases,original);
mode='deferred';
const waiting=center.runAll();
const count=jobs.length;
await center.run('B');
assert.equal(jobs.length,count);
model.analysisCases=structuredClone(original);
center.resetProject();
rejectPending(new Error('old job has retired'));
await waiting;
assert.equal(jobs.length,count);
assert.equal(center.getState().currentJob,null);
assert.deepEqual(model.analysisCases,original);
console.log('PASS analysis inputs, panel bounds, case isolation, retry, stale job and project switch');
