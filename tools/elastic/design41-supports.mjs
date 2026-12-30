// Member deflection relative to the connected end or the support chord.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {runDesign,DESIGN_VERSION as version} from '../../src/design/engine/index.js';
import {proposalLimit} from '../../src/design/engine/proposedModel.js';

const E=22.7e6,L=7,EI=E*.3*.5**3/12,q=.2+2.4*9.80665*.3*.5;
const tip=1000*q*L**4/(8*EI);
const guided=tip/3,soft=tip/(1+10*L**3/(3*EI));
const prop=Math.max(...Array.from({length:21},(_,i)=>{
 const x=i*L/20;
 return 1000*(q*x*x*(6*L*L-4*L*x+x*x)/24-(3*q*L/8)*x*x*(3*L-x)/6)/EI;
}));
const custom=(...fix)=>({support:'custom',fix:fix.map(Boolean)});
const cases=[
 ['free',{},tip],['out-of-plane',custom(0,1,0,1,0,1),tip],
 ['Y restraint',custom(0,1,0,0,0,0),tip],['reverse',custom(0,1,0,1,0,1),tip],
 ['Y spring',{support:'spring',spring:{ky:10000}},tip],
 ['Z spring',{support:'spring',spring:{kz:10}},soft],
 ['rotation only',custom(0,0,0,0,1,0),guided,1500],
 ['roller',{support:'roller'},prop],['Z restraint',custom(0,0,1,0,0,0),prop]
];
const horizontal=1000*6*6**3/(3*E*.4**4/12);
for(const axis of ['x','y']){
 cases.push(['column '+axis+' roller',{support:'roller'},horizontal,1000,axis]);
 cases.push(['column '+axis+' transverse',custom(axis==='y',axis==='x',0,0,0,0),horizontal,1000,axis]);
}
const errors=[];
for(const [name,support,expected,deflectionLimit=500,column] of cases){
 const model=createModel(),length=column?6:L;
 Object.assign(model.analysisSettings,{includeSelfWeight:true,shearDeformation:false});
 model.nodes=[{id:'i',x:0,y:0,z:0,support:'fixed'},{id:'j',x:column?0:L,y:0,z:column?6:0,support:null,...support}];
 model.members=[{id:'M',n1:name==='reverse'?'j':'i',n2:name==='reverse'?'i':'j',
  matId:'concrete',type:'frame',secId:column?'rcsq400':'rc3050'}];
 model.loads=[column?{id:'Q',type:'nodal',node:'j',case:'L',dir:'+'+column,P:6}:
  {id:'Q',type:'udl',member:'M',case:'L',dir:'-z',w:.2}];
 model.loadCombinations=[{id:'U',name:'U',type:'strength',factors:{D:1.25,L:1.5}},
  {id:'S',name:'S',type:'service',factors:{D:1,L:1}}];
 const result=runDesign({version,model,settings:{mode:'evaluate',deflectionLimit}});
 const c=result.after.rows[0].checks.find(r=>r.id==='service-chord');
 const status=expected>length*1000/deflectionLimit?'NG':'OK';
 const ok=Math.abs(c.demand-expected)<1e-7&&c.status===status&&
  result.status===status&&(status==='OK'||proposalLimit(result)==='UNRESOLVED_CHECKS');
 console.log(name,expected.toFixed(6),c.demand.toFixed(6),c.at.basis,result.status,ok?'PASS':'FAIL');
 if(!ok)errors.push(name);
}
assert.deepEqual(errors,[]);
