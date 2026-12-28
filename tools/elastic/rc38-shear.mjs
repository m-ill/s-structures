import {trial38,C38} from '../../src/design/rc31/rc38Model.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {sectionMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const [directory,...args]=process.argv.slice(2);
assert.ok(directory&&!args.length,'Use a new scratch directory');
mkdirSync(directory);
const model=trial38(),frame=frame35(model),solver=transferSolver(frame);
const members=sectionMembers(model,'D22'),probe=sectionProbe(),cases=studyCases(model,true);
const beams=[...members.values()].filter(m=>!m.column).map(m=>({
 id:m.id,nodes:m.nodes,L:m.clear,axis:m.axis,B:m.B,H:m.H,sec:probe(m,0)[m.axis]}));
const columns=[...members.values()].filter(m=>m.column).map(m=>({id:m.id,nodes:m.nodes,L:m.clear,B:m.B,cover:m.cover,tie:m.tie}));
assert.equal(C38,'99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83');
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
const sections=sections35(model),geometry=effectiveLengths(frame,sections);
const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')},8).first;
const rows=[],beamActions=[];
for(const [i,c] of cases.entries()){
 const a=solve35(frame,c,8),transfer=transfer35(frame,solver,a,storyResults(frame,c,geometry,a,dead));
 for(const [route,state] of [['direct',a.direct],['sway',transfer]]){
  for(const {id,L} of beams){
   const m=members.get(id),v=state.end.get(id),w=m.loads.reduce((s,r)=>s+r.w*(c.combo.factors[r.case]??0),0);
   const T=Math.abs(v[3]),Vu=Math.max(Math.abs(v[1]),Math.abs(v[7]));
   assert([T,Vu,w].every(Number.isFinite)&&w>=0&&Math.abs(v[3]+v[9])<1e-7);
   assert(Math.abs(w*(L+.8)-v[1]-v[7])<1e-7);
   beamActions.push({i,id,route,w,T,Vu});
  }
  for(const {id} of columns){
   const m=members.get(id),v=state.end.get(id),Pu=v[0],f={N:-Pu,Vy:Math.max(Math.abs(v[1]),Math.abs(v[7])),Vz:-v[2],Tq:-v[3]};
   const sec=probe(m,-Pu);
   for(const axis of m.axes){
    const p=sec[axis],t=jointShearTrial(m,axis,c.combo,f,p,{legs:2,spacing:.104});
    const {T,combined,transverse,reserveRatio,residual,ratio}=t.torsion;
    rows.push({i,id,axis,route,combo:c.comboId,e:c.offset,Basic:(!c.offset&&model.loadCombinations.some(x=>x.id===c.comboId&&x.type==='strength')),
      Pu,Vu:t.analysis,T,Ve:t.Ve,L:m.clear,Mn:p.negative.probable,Mp:p.positive.probable,
      d:p.d*1000,threshold:ratio,combined,transverse,reserveRatio,residual,
      ratio:t.ratio,steel:t.proposed.ratio,earthquake:t.earthquake,trigger:t.zeroVcTrigger});
   }
  }
 }
 if(!i||i%20===19)console.log(i,new Date().toISOString());
}
assert(rows.length===7200&&beamActions.length===4200);
writeFileSync(join(directory,'raw.json'),JSON.stringify({schema:'C38',source:C38,columns,beams,rows,beamActions}),{flag:'wx'});
