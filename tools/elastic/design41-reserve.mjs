// A change cannot move a reserve failure from one combination to another.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {runDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {steelShape} from '../../src/design/engine/steel.js';
import {localRow} from '../../src/design/engine/state.js';
import {rating,compareDesign} from '../../src/design/engine/score.js';

const cut=(comboId,Mz,x=0)=>({comboId,x,side:'point',Mz,My:0,Vy:0,Vz:0,T:0,N:0});
const beam={id:'B1',kind:'beam',length:7,b:400,h:600,fc:30,fy:400,fyt:400,aggregate:20,tolerance:5,
  cover:45,diameter:19,top:5,bottom:3,side:0,tie:10,spacing:120};
const demands=[cut('A',146),cut('B',-135)];
const result=runDesign({version:DESIGN_VERSION,settings:{mode:'reinforcement',target:.8},
  actionScope:'strength-cuts-mm-m-kN-MPa',schedule:[{...beam,comboIds:['A','B'],demands}],
  catalog:{beam:{top:[3],bottom:[4],diameter:[19],side:[0],tie:[10],spacing:[120],cover:[45]}}});
const model=createModel();
model.members=[{id:'S1',n1:'n1',n2:'n2',type:'frame',matId:'steel',secId:'h300'}];
const steel={id:'S1',material:'steel',kind:'beam',materialId:'steel',length:6,density:7.85,shape:'H'};
Object.assign(steel,steelShape(model,steel,'h300'));
const env={model,settings:{target:.8}};
const rate=(spec,cuts)=>{
  const r=localRow(env,{keys:[]},spec,{demands:cuts},{});
  return rating([r],q=>[q.rebarKg+q.steelKg]);
};
function scenario(label,first,last){
  const data=[first,last].map(([spec,cuts])=>{
    const ev=rate(spec,cuts);
    const byCombo=['A','B'].map(id=>{
      const one=rate(spec,cuts.filter(c=>c.comboId===id));
      return [...one.failures.values()].find(p=>p.id==='reserve')?.ratio??0;
    });
    const observed=[...ev.failures.values()].filter(p=>p.id==='reserve').map(p=>p.comboId);
    return {ev,byCombo,observed};
  });
  const [a,b]=data;
  assert(a.byCombo[0]>b.byCombo[1]&&b.byCombo[1]>1&&a.byCombo[1]===0&&b.byCombo[0]===0);
  const decision=compareDesign(a.ev,b.ev);
  assert.equal(decision.problem?.memberId,first[0].id,label);
  return {decision,keys:data.map(x=>x.observed)};
}
const rc={...beam,material:'rc'};
const reports=[
  scenario('RC',[rc,[...demands,cut('A',139,2)]],[{...rc,top:3,bottom:4},demands]),
  scenario('steel',[steel,[cut('A',43),cut('A',40,2),cut('B',25)]],
    [steel,[cut('A',25),cut('B',39),cut('B',38,4)]])
];
{
  assert.deepEqual(result.changed,[]);
  for(const r of reports){
    assert.deepEqual(r.keys,[['A'],['B']]);
    assert.equal(r.decision.accept,false);
    assert.equal(r.decision.reason,'NEW_PROBLEM');
    assert.equal(r.decision.problem.comboId,'B');
  }
  console.log('reserve combination isolation passed');
}
