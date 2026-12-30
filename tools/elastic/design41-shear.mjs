// Changing a spacing failure must not hide a new V > phiVn.
import assert from 'node:assert/strict';
import {runDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {compareDesign} from '../../src/design/engine/score.js';
import {createModel} from '../../src/core/model.js';
import {stagePracticalDesignInput as stage} from '../../src/modeling/practicalDesignInputs.js';
function check(name,result){
 const records=[result.before,result.after].map(snapshot=>{
   const r=snapshot.rows[0], c=r.checks.find(c=>c.id==='rc-shear-y');
   return {b:r.spec.b,h:r.spec.h,V:c.forceDemand,phiVn:c.forceCapacity,forceRatio:c.forceRatio,
       governing:c.ratio,problems:snapshot.problems};
 });
 assert.ok(result.history[0].search[0].refused>0);
 assert(records[0].forceRatio<1);
 assert(records[0].governing>1);
 assert.equal(records[1].b,600,name);
 assert.equal(result.after.rows[0].checks.find(c=>c.id==='rc-shear-y').status,'NG');
 assert(records[1].forceRatio<=1,name);
}
{
const beam={id:'B1',kind:'beam',length:7,b:600,h:500,fc:30,fy:400,fyt:400,aggregate:20,tolerance:5,cover:45,diameter:19,top:3,bottom:3,side:0,tie:10,spacing:275}
const cut=(comboId,Vy)=>({comboId,x:0,side:'point',Mz:0,My:0,Vy,Vz:0,T:0,N:0})
const demand=[cut('A',205)]
const catalog={beam:{h:[500,550],b:[350,600]}}
const q={version:DESIGN_VERSION,settings:{mode:'section'},actionScope:'strength-cuts-mm-m-kN-MPa',schedule:[{...beam,comboIds:['A'],demands:demand}],catalog}
const result=runDesign(q)
check('fixed',result);
}
{
const m=createModel();
Object.assign(m.analysisSettings,{includeSelfWeight:false,shearDeformation:false});
m.nodes=[{id:'A',x:0,y:0,z:0,support:'pin'},{id:'C',x:5,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
stage(m,{type:'section-record',id:'R',name:'RC600x500',version:1,shape:'RECT',B:600,H:500,dimensionUnit:'mm',sourceNote:'Synthetic test'},[])
m.members=[{id:'B',n1:'A',n2:'C',matId:'concrete',secId:'R@1',type:'frame'}];
m.loads=[{id:'L1',type:'point',member:'B',P:115,t:.05,dir:'-z',case:'L'}];
m.loadCombinations=[{id:'U',name:'strength',type:'strength',factors:{D:1.2,L:1.6}},
  {id:'S',name:'service',type:'service',factors:{D:1,L:1}}];
const q={version:DESIGN_VERSION,model:m,settings:{mode:'section'},analysis:{selfWeight:'add'},seed:{spacing:275},catalog:{beam:{b:[350,600],h:[500,550]}}};
const result=runDesign(q)
check('frame',result);
}
// Same governing overload, independent improvement in the other limit.
// This is a partial step, not a resolved member or permission to export.
{
 const rate=(spacing,cost)=>({
  failures:new Map([['shear',{ratio:1.5}]]),
  limits:new Map([['capacity',{ratio:1.5}],...(spacing>1?[['pitch',{ratio:spacing}]]:[])]),cost:[cost]
 });
 for(const spacing of [1.1,1]){
  assert.deepEqual(compareDesign(rate(1.2,100),rate(spacing,101)),{accept:true,reason:'PARTIAL'});
  assert.equal(compareDesign(rate(spacing,101),rate(1.2,100)).accept,false);
 }
 assert.equal(compareDesign(rate(1.2,100),rate(1.2,101)).accept,false);
}
console.log('Shear capacity and detailing are compared separately');
