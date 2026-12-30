import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {createIndexStartupSampleModel} from '../../src/examples/indexStartupSample.js';
import {createTwoStoryElasticFrameModel} from '../../src/examples/twoStoryElasticFrame.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {analyzeFrame,inspectFrame} from '../../src/design/engine/frame.js';

const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b)),a+' vs '+b);
const id='보-α',L=5,weight=2.4*9.80665,E=22.7e6;
function beam(simple=false){
 const m=createModel();
 Object.assign(m.analysisSettings,{shearDeformation:false,includeSelfWeight:true});
 m.nodes=[{id:'서쪽',x:0,y:0,z:0,support:simple?'pin':'fixed'},
  {id:'동쪽',x:L,y:0,z:0,...(simple?{support:'custom',fix:[false,true,true,false,false,false]}:{support:null})}];
 m.members=[{id,n1:'서쪽',n2:'동쪽',matId:'concrete',secId:'rc3050',type:'frame'}];
 m.loads=[{id:'고정하중',type:'udl',member:id,w:8,dir:'-z',case:'D'}];
 m.loadCombinations=[{id:'강도',name:'강도',type:'strength',factors:{D:1.25}},
  {id:'사용',name:'사용',type:'service',factors:{D:1}}];
 return m;
}
function responseAndWeight() {
 for(const simple of [true,false])for(const [b,h] of [[300,500],[250,650]]){
  const m=beam(simple),saved=structuredClone(m);
  const {members:[r],summary:s,model}=analyzeFrame(m,[{id,b,h}]);
  assert.deepEqual(m,saved);
  const w=8+weight*b*h/1e6,I=b*h**3/12e12;
  close(r.iz,I);close(s.selfWeight.afterKN,(w-8)*L);
  close(s.combinations[0].reaction[2],1.25*w*L);
  close(s.combinations[1].load[2],-w*L);
  close(r.maxServiceDeflectionMm,w*L**4/(E*I)*(simple?5/384:1/8)*1000);
  close(r.serviceX,simple?L/2:L);
  const d=r.demands.find(d=>d.comboId==='강도'&&d.x===(simple?L/2:0));
  close(d.Mz,1.25*w*L**2*(simple?1/8:-1/2));
  assert.equal(d.signConvention,'solver-native');
  assert.equal(s.designTransferAllowed,false);
  const restored=extractProductModel(JSON.stringify(createProductBook(model)));
  close(analyzeFrame(restored).summary.maxDisplacementMm,s.maxDisplacementMm);
 }
}
function simultaneousCuts(){
 const m=beam();
 m.loads.push({id:'점',type:'point',member:id,P:20,t:.37,dir:'-z',case:'D'},
  {id:'토크',type:'mmoment',member:id,M:18,axis:'x',at:.37,case:'D',unit:'kN.m'});
 for(const method of ['off','direct']){
  m.analysisSettings.pDeltaMethod=method;
  const {members:[r],summary:s}=analyzeFrame(m);
  const pair=r.demands.filter(d=>d.x===L*.37&&d.comboId==='사용');
  assert.deepEqual(pair.map(d=>d.side),['left','right']);
  close(pair[1].Vy-pair[0].Vy,20);close(pair[0].T-pair[1].T,18);close(pair[0].Mz,pair[1].Mz);
  if(method==='direct')assert.ok(s.method==='direct'&&s.combinations.every(c=>c.iterations>0));
 }
 const a=beam(true);
 a.loads[0].shape='asc';
 const r=analyzeFrame(a).members[0];
 const q=.15*weight,R=L*(q/2+8/6),x=L*(Math.sqrt(q*q+16*R/L)-q)/8;
 const cut=r.demands.find(d=>d.comboId==='사용'&&Math.abs(d.Vy)<1e-9);
 close(cut.x,x);close(cut.Mz,R*x-q*x*x/2-8*x**3/(6*L));
}

function manualGravity(){
 const m=beam();
 m.analysisSettings.includeSelfWeight=false;
 m.loads[0].w=7+.3*(.5-.15)*24;
 const opt={selfWeight:'delta',unitWeightKNm3:24,beamSlabMm:150,columnWeight:'lumped'};
 const s=analyzeFrame(m,[{id,b:280,h:400}],opt).summary;
 close(s.combinations[1].load[2],-(7+.28*(.4-.15)*24)*L);
 close(s.selfWeight.deltaKN,-4.2);
 m.nodes[1].x=0;m.nodes[1].z=4;
 m.loads=[{id:'축력',type:'nodal',node:'동쪽',P:200,dir:'-z',case:'D'}];
 const {members:[r],summary:t}=analyzeFrame(m,[{id,b:400,h:500}],opt);
 assert.equal(r.kind,'column');assert.equal(t.selfWeight.addedLoads,2);
 close(t.combinations[1].reaction[2],200+.05*4*24);
 close(r.demands.find(d=>d.comboId==='사용').N,-200-.05*2*24);
}

function gravityGuards(){
 const m=beam(),manual={selfWeight:'delta'},explicit=.15*weight;
 m.loads[0].w=explicit;
 assert.throws(()=>analyzeFrame(m),{code:'FRAME_WEIGHT_DUPLICATE_CANDIDATE'});
 m.loads[0].variant='superimposed';
 const both=analyzeFrame(m).summary;
 close(both.combinations[1].load[2],-2*explicit*L);
 assert.ok(both.warnings.includes('COINCIDENT_SUPERIMPOSED_WEIGHT_REVIEW'));
 delete m.loads[0].variant;
 m.loads[0].case='L';m.loadCombinations[1].factors.L=1;
 close(analyzeFrame(m).summary.combinations[0].load[2],-1.25*explicit*L);
 m.loads[0].case='D';m.analysisSettings.includeSelfWeight=false;
 const enlarged=analyzeFrame(m,[{id,b:350,h:550}],manual);
 const expected=.35*.55*weight*L;
 close(enlarged.summary.combinations[1].reaction[2],expected);
 const restored=extractProductModel(JSON.stringify(createProductBook(enlarged.model)));
 close(analyzeFrame(restored,[],manual).summary.combinations[1].reaction[2],expected);
 assert.throws(()=>analyzeFrame(restored,[],{selfWeight:'add'}),{code:'FRAME_WEIGHT_CONFLICT'});
 m.loads[0].w=1;
 assert.throws(()=>analyzeFrame(m,[],manual),{code:'FRAME_BASE_WEIGHT_INSUFFICIENT'});
 m.loads[0].coordinate='local';
 assert.throws(()=>analyzeFrame(m,[],manual),{code:'FRAME_BASE_WEIGHT_REQUIRED'});
}

function secondOrder(){
 const m=beam();
 m.nodes[1].x=0;m.nodes[1].z=4;
 m.loads=[{id:'축',type:'nodal',node:'동쪽',P:720,dir:'-z',case:'D'},
  {id:'바람',type:'nodal',node:'동쪽',P:18,dir:'+x',case:'L'}];
 for(const c of m.loadCombinations)c.factors.L=1;
 const first=analyzeFrame(m);
 m.analysisSettings.pDeltaMethod='direct';
 const direct=analyzeFrame(m);
 assert.ok(direct.summary.maxDisplacementMm>first.summary.maxDisplacementMm);
 const d=direct.members[0].demands[0];
 close(d.N,-1.25*(720+.15*weight*4));close(d.Vy,18);assert.ok(d.Mz>18*4);
}

function sharedSections(){
 const m=createIndexStartupSampleModel(),opt={selfWeight:'add'};
 for(const col of m.members.filter(x=>x.design.role==='column'))
  Object.assign(col,{matId:'concrete',secId:'rcsq400'});
 m.sections.push({...m.sections.find(s=>s.id==='h250'),id:'Office H - 강재'});
 const before=analyzeFrame(m,[],opt),snapshot=structuredClone(m);
 const trial=analyzeFrame(m,[{id:'I9',b:350,h:550},{id:'I13',sectionId:'Office H - 강재'}],opt);
 assert.deepEqual(m,snapshot);assert.equal(trial.members.length,4);assert.equal(trial.steelMembers.length,4);
 assert.equal(trial.members[1].sectionId,'rcsq400');assert.equal(trial.steelMembers[1].sectionId,'h400');
 assert.notDeepEqual(before.members[1].demands,trial.members[1].demands);
 assert.ok(trial.summary.equilibriumResidual<1e-8);
 const {steelMembers,summary}=analyzeFrame(createTwoStoryElasticFrameModel(),[],opt);
 assert.equal(steelMembers.length,42);assert.equal(summary.combinations.length,3);
 assert.ok(steelMembers.every(r=>r.demands.some(d=>d.comboId==='EL-WY')));
 for(const r of steelMembers){
  assert.deepEqual(r.serviceByCombo.map(s=>s.comboId),summary.comboIds);
  close(r.maxServiceDeflectionMm,Math.max(...r.serviceByCombo.map(s=>s.maxServiceDeflectionMm)));
 }
}

function refusals(){
 const fails=(code,fn)=>assert.throws(fn,e=>e.code===code);
 const sample=createIndexStartupSampleModel();
 sample.members[0].customProps={A:175};
 assert.equal(inspectFrame(sample).excluded[0].id,sample.members[0].id);
 fails('FRAME_WEIGHT_REQUIRED',()=>analyzeFrame(sample));
 const trial={id,b:350,h:600};
 fails('FRAME_SPEC_TARGET',()=>analyzeFrame(beam(),[trial,trial]));
 fails('FRAME_SPEC_TARGET',()=>analyzeFrame(beam(),[{...trial,id:'?'}]));
 fails('FRAME_DIMENSIONS_INVALID',()=>analyzeFrame(beam(),[{...trial,b:NaN}]));
 fails('FRAME_WEIGHT_CONFLICT',()=>analyzeFrame(beam(),[],{selfWeight:'delta'}));
 fails('FRAME_COMBO_TYPE_REQUIRED',()=>analyzeFrame(beam(),[],{comboTypes:{missing:'strength'}}));
 const user=beam();user.loadCombinations[0].type='user';
 const assigned=analyzeFrame(user,[],{comboTypes:{'강도':'strength'}});
 assert.equal(assigned.members[0].demands[0].comboType,'strength');
 const active=beam();
 active.loadCombinations.push({id:'disabled',type:'strength',enabled:false,factors:{D:100}});
 const run=analyzeFrame(active);
 assert.deepEqual(run.summary.skippedComboIds,['disabled']);
 assert.equal(run.model.loadCombinations.length,3);
 assert.ok(run.members[0].demands.every(d=>d.comboId!=='disabled'));
 close(run.summary.maxDisplacementMm,assigned.summary.maxDisplacementMm);
 for(const [code,mutate] of [
  ['FRAME_UNITS_INVALID',m=>m.unitSystem.internal.force='N'],
  ['FRAME_ID_INVALID',m=>m.members[0].id='__proto__'],
  ['FRAME_COORDINATES_INVALID',m=>m.nodes[1].z=NaN],
  ['FRAME_ANALYSIS_BUDGET',m=>m.analysisSettings.maxWorkingBytes=128],
  ['FRAME_STATIONS_INVALID',m=>m.analysisSettings.memberStations=-2],
  ['FRAME_LOAD_DIRECTION',m=>m.loads[0].direction=[0,0,0]],
  ['FRAME_DISABLED_CASE',m=>{m.loadCases[1].enabled=false;m.loadCombinations[0].factors.L=1;}],
  ['FRAME_DISABLED_MEMBER',m=>m.members[0].enabled=false],
  ['FRAME_FACTORS_INVALID',m=>m.loadCombinations[0].factors={D:0}],
  ['FRAME_LOAD_REQUIRED',m=>m.loads=[]],
  ['FRAME_LOAD_AUDIT',m=>m.loads[0].unit='N/m'],
  ['FRAME_LOAD_AUDIT',m=>m.loads[0].source='self-weight'],
  ['FRAME_LOAD_AUDIT',m=>m.loads[0].case='?'],
  ['FRAME_EMPTY_COMBINATION',m=>m.loadCombinations[1].factors={L:1}],
  ['FRAME_STRENGTH_REQUIRED',m=>m.loadCombinations.shift()],
  ['FRAME_COMBO_TYPE_REQUIRED',m=>m.loadCombinations[0].type='user'],
  ['FRAME_SOLVE_FAILED',m=>m.nodes[0].support='pin'],
  ['FRAME_METHOD_UNSUPPORTED',m=>m.analysisSettings.pDeltaMethod='legacy']
 ]){
  const m=beam();mutate(m);fails(code,()=>analyzeFrame(m));
 }
}
responseAndWeight();simultaneousCuts();manualGravity();gravityGuards();secondOrder();sharedSections();refusals();
console.log('Frame design checks passed');
