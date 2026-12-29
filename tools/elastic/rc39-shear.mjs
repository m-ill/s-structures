import {trial39,C39} from '../../src/design/rc39/model.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {sectionMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {matVec} from '../../src/solver/linear3dElement.js';
import assert from 'node:assert/strict';
const [directory,...args]=process.argv.slice(2);
assert.ok(directory&&!args.length,'Use a new scratch directory');
mkdirSync(directory);
const model=trial39(),frame=frame35(model),solver=transferSolver(frame);
const members=sectionMembers(model,'D16'),probe=sectionProbe(),cases=studyCases(model,true);
const beams=[...members.values()].filter(m=>!m.column).map(m=>({
 id:m.id,nodes:m.nodes,L:m.clear,axis:m.axis,B:m.B,H:m.H,sec:probe(m,0)[m.axis]}));
const columns=[...members.values()].filter(m=>m.column).map(m=>({id:m.id,nodes:m.nodes,L:m.clear,B:m.B,cover:m.cover,tie:m.tie}));
assert.equal(C39,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
const sections=sections35(model),geometry=effectiveLengths(frame,sections);
const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')},8).first;
const rows=[],beamActions=[];
// Explicit offset of the entire cage toward and away from the tension face.
// The shifted cases supplement, rather than replace, the full nominal solve.
function shifted(m,Pu,shift){
 const D=m.bars.map(b=>[450+1000*b.y+shift,b.area*1e6]);
 let lo=50,hi=210,P=0,M=0,x=0,n=0;
 for(let i=0;i<55;i++){
  const c=(lo+hi)/2,a=.8*c;
  P=34*900*a;M=P*(450-a/2);x=0;n=0;
  for(const [t,A] of D){
   const fs=Math.min(500,Math.max(-400,660*(t/c-1)));
   const F=A*(fs+(t<=a?34:0));
   P-=F;M+=F*(t-450);
   if(t>c){x+=t*A;n+=A}
  }
  if(P/1000<Pu)lo=c;else hi=c;
 }
 assert.ok(Math.abs(P/1000-Pu)<1e-7&&n>0);
 return {M:M/1e6,d:x/n};
}
for(const [i,c] of cases.entries()){
 const a=solve35(frame,c,8),transfer=transfer35(frame,solver,a,storyResults(frame,c,geometry,a,dead));
 for(const [route,state] of [['direct',a.direct],['sway',transfer]]){
  for(const {id,L} of beams){
   const m=members.get(id),v=state.end.get(id),w=m.loads.reduce((s,r)=>s+r.w*(c.combo.factors[r.case]??0),0);
   const T=Math.abs(v[3]),Vu=Math.max(Math.abs(v[1]),Math.abs(v[7]));
   assert([T,Vu,w].every(Number.isFinite)&&w>=0&&Math.abs(v[3]+v[9])<1e-7);
   assert(Math.abs(w*(L+.9)-v[1]-v[7])<1e-7);
   beamActions.push({i,id,route,w,T,Vu});
  }
  for(const {id} of columns){
   const m=members.get(id),v=state.end.get(id),Pu=v[0],f={N:-Pu,Vy:Math.max(Math.abs(v[1]),Math.abs(v[7])),Vz:-v[2],Tq:-v[3]};
   const u=route==='direct'?matVec(frame.columns.find(e=>e.m.id===id).B,a.direct.u):null;
   const sec=probe(m,-Pu),up=shifted(m,Pu,5),down=shifted(m,Pu,-5),ref=shifted(m,Pu,0);
   for(const axis of m.axes){
    const p=sec[axis],t=jointShearTrial(m,axis,c.combo,f,p,{legs:4,spacing:.1});
    const {T,ratio}=t.torsion;
    assert(Math.abs(ref.M-p.positive.probable)<1e-3&&Math.abs(ref.d-p.d*1000)<1e-6);
    rows.push({i,id,axis,route,combo:c.comboId,e:c.offset,Basic:(!c.offset&&model.loadCombinations.some(x=>x.id===c.comboId&&x.type==='strength')),
      delta:u?(axis==='Y'?u[8]-u[2]:u[7]-u[1]):0,
      signedV:axis==='Y'?v[2]:v[1],endMom:axis==='Y'?[v[4],-v[10]]:[-v[5],v[11]],
      Pu,Vu:t.analysis,T,Ve:t.Ve,L:m.clear,Mn:p.negative.probable,Mp:p.positive.probable,
      d:p.d*1000,threshold:ratio,lowD:up.d,lowMpr:up.M,shiftMinus:down.M,shiftD:down.d,
      steel:t.proposed.ratio,earthquake:t.earthquake,trigger:t.zeroVcTrigger});
   }
  }
 }
 if(!i||i%20===19)console.log(i,new Date().toISOString());
}
assert(rows.length===7200&&beamActions.length===4200);
writeFileSync(join(directory,'raw.json'),JSON.stringify({schema:'C39',source:C39,columns,beams,rows,beamActions}),{flag:'wx'});
