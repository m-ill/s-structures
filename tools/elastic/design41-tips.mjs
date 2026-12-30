// Distinguish vertical restraint from horizontal support at a single beam tip.
import assert from 'node:assert/strict';
import {runDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {createModel} from '../../src/core/model.js';
function tip(tip,mode='evaluate'){
 const m=createModel();
 Object.assign(m.analysisSettings,{includeSelfWeight:false,shearDeformation:false});
 m.nodes=[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'C',x:5,y:0,z:0,...tip}];
 m.members=[{id:'B',n1:'A',n2:'C',matId:'concrete',secId:'rc3050',type:'frame'}];
 m.loads=[{id:'d',type:'udl',member:'B',w:6.3,dir:'-z',case:'D'}];
 m.loadCombinations=[{id:'U',name:'strength',type:'strength',factors:{D:1.3}},
  {id:'S',name:'service',type:'service',factors:{D:1}}];
 const analysis={selfWeight:'delta',deadCaseId:'D',unitWeightKNm3:24};
 const settings={mode,deflectionLimit:625,beamEndSpacing:true,crackEnvironment:'dry'};
 const request={version:DESIGN_VERSION,model:m,settings,analysis,seed:{spacing:75},catalog:{beam:{b:[300],h:[450,500]}}};
 return runDesign(request)
}
const cases=[
 ['free',{},false],
 ['all-released',{support:'custom',fix:[false,false,false,false,false,false]},false],
 ['y-only',{support:'custom',fix:[false,true,false,false,false,false]},false],
 ['ky-only',{support:'spring',spring:{ky:5000}},false],
 ['z-only',{support:'custom',fix:[false,false,true,false,false,false]},true],
 ['roller',{support:'roller'},true],
 ['prescribed-z',{prescribed:{uz:0}},true]
];
const results=cases.map(([name,end,z])=>{
 const r=tip(end,'section');
 const check=r.after.rows[0].checks.find(c=>c.id==='service-chord');
 const {basis}=check.at,memberMm=check.demand,tipMm=r.after.analysis.maxServiceDisplacementMm;
 const selectedH=r.after.rows[0].spec.h;
 const attempt=r.history[0].attempts[0];
 const out={name,z,basis,memberMm,tipMm,selectedH,status:r.status,reason:attempt?.reason};
 return out;
});
{
 for(const r of results){
  assert.equal(r.status,'OK');
  assert.equal(r.selectedH,r.z?450:500,r.name);
  assert.equal(r.basis,r.z?'gravity-chord':'gravity-support',r.name);
  if(!r.z){
   assert(r.tipMm<=8);
   assert(Math.abs(r.memberMm-results[0].memberMm)<1e-8);
   assert.equal(r.reason,'NEW_PROBLEM');
  }
 }
 console.log('beam tip restraint isolation passed');
}
