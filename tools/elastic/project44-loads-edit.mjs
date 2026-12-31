import assert from 'node:assert/strict';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameInventory,resizeFrame} from '../../src/design/engine/frameInput.js';
import {rebuildProjectLoads as run} from '../../src/design/project/loads.js';
import {solveProject} from '../../src/design/project/analysis.js';
import {rc31LoadBasis} from './project44-loads-example.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b)),a+' vs '+b);
const pair=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
const source=createRc31Model(),previous=rc31LoadBasis(),baseZ=-10;
source.analysisSettings.pDeltaMethod='off';
for(const n of source.nodes)n.z+=baseZ;
for(const r of source.stories){r.baseZ+=baseZ;r.topZ+=baseZ;}
for(const f of previous.floors)f.z+=baseZ;

// A direct, slab-inclusive total is never overwritten silently. Changing the
// overlap thickness without updating that total requires explicit review.
const onlyOverlap=structuredClone(previous);
onlyOverlap.slab=.18;
assert.ok(run(source,source,onlyOverlap,previous).ledger.issues.some(i=>i.code==='SLAB_PRESSURE_REVIEW'));
onlyOverlap.floors[0].superimposed=4.4;
assert.throws(()=>run(source,source,onlyOverlap,previous),{code:'PROJECT_DEAD_PRESSURE_BASIS'});

const current=structuredClone(previous);
for(const f of current.floors){
 f.superimposed=f.dead-24*.15;
 delete f.dead;
}
current.slab=.18;
current.seismic={x:.18,y:.09};
current.wind.x=1.1;
current.wind.y=.95;
current.floors[0].strips.forEach((r,i)=>r.area=[6,15,15][i]);
const trial=structuredClone(source);
resizeFrame(trial,frameInventory(trial),[{id:'C100',b:680,h:650},{id:'BX12',b:310,h:860}]);
const {model,ledger}=run(extractProductModel(source),extractProductModel(trial),current,previous);
assert.equal(ledger.changed,true);
assert.equal(ledger.basisChanged,true);
assert.equal(ledger.geometryChanged,true);
assert.deepEqual(ledger.basis,current);
assert.deepEqual(ledger.issues,[]);
assert.deepEqual(ledger.baseOrigin,{x:0,y:0,z:baseZ});
const r=ledger.rows[0];
near(r.superimposed,4.4);
near(r.slabPressure,4.32);
near(r.deadPressure,8.72);

// Compute the weight and first moments independently at the three elevations.
// The enlarged corner column is on (0,0), the changed beam is at y=6.8 m.
const extraColumn=(.68*.65-.625**2)*24*3.6/2;
const extraBeam=(.31*(.86-.18)-.26*(.84-.18))*24*4.6;
const beams=24*.26*(3*4.6*(.84-.18)+4*3.4*(.70-.18));
const weight=[3.3,3,1.56].map((h,i)=>36*(i===2?6.72:8.72)+beams+
 6*.625**2*24*h+(i===0?extraColumn+extraBeam:0));
const x1=2.3*(weight[0]-extraColumn)/weight[0];
const y1=3.4*(weight[0]-extraColumn+extraBeam+9*8.72)/weight[0];
near(r.massCenter.x,x1);
near(r.massCenter.y,y1);
const z=[3.6,6.6,9.6],h=[3.6,3,3],W=weight.reduce((s,w)=>s+w,0);
const H=weight.reduce((s,w,i)=>s+w*z[i],0);
near(ledger.above,W);
near(ledger.weightedHeight,H);
pair(ledger.rows.map(r=>r.effectiveWeight),weight);
const {byCombo}=await solveProject(model,'model',{progress:()=>{}});
assert.equal(Object.keys(byCombo).length,21);
for(const {family,axis,sign,caseId,base} of ledger.patterns){
 const x=axis==='x',e=family==='E';
 const q=e?(x ? .18 : .09):(x ? 1.1*7.2 : .95*5);
 const force=z.map((v,i)=>sign*q*(e?W*weight[i]*v/H:h[i]));
 const overturning=force.reduce((m,f,i)=>m+(x?1:-1)*z[i]*f,0);
 const shear=force.reduce((v,f)=>v+f,0);
 const torsion=force.reduce((m,f,i)=>m+f*(x?-(e&&!i?y1:3.4):(e&&!i?x1:2.3)),0);
 const expected=x?[shear,0,0,0,overturning,torsion]:[0,shear,0,overturning,0,torsion];
 pair(base,expected);
 for(const [i,row] of ledger.rows.entries()){
  const cut=row.lateral.find(a=>a.caseId===caseId);
  near(cut.force,force[i]);
  near(cut.shear,force.slice(i).reduce((v,f)=>v+f,0));
  near(cut.moment,force.slice(i).reduce((m,f,k)=>m+(x?1:-1)*f*(z[i+k]-z[i]+h[i]),0));
  assert.equal(cut.method,e?'rigid-centroid':'uniform');
 }
 // Same static solve, same origin. Isolate each actual signed pattern by
 // subtracting the gravity part of the declared 0.9D + W/E combination.
 const mx='MIN-'+family+axis.toUpperCase()+'-'+(sign>0?'P':'N');
 const d=byCombo['D-ONLY'].summary.totalReactionResultant;
 const reaction=byCombo[mx].summary.totalReactionResultant.map((v,i)=>v-.9*d[i]);
 reaction[3]+=baseZ*reaction[1];
 reaction[4]-=baseZ*reaction[0];
 pair(reaction,expected.map(v=>-v));
}

// Flexible floors get mass-proportional forces, preserving the same net
// shear, overturning and torsion but using different nodal actions.
const flexible=structuredClone(trial);
flexible.loads=[];
flexible.diaphragms=[];
const next=run(flexible,flexible,current);
for(const [i,pattern] of next.ledger.patterns.entries()){
 pair(pattern.base,ledger.patterns[i].base);
 if(pattern.family!=='E')continue;
 for(const row of next.ledger.rows){
  const cut=row.lateral.find(r=>r.caseId===pattern.caseId);
  assert.equal(cut.method,'nodal-mass');
  for(const n of row.nodes){
   const load=next.model.loads.find(l=>l.case===cut.caseId&&l.node===n.id);
   near(load.P,Math.abs(cut.force)*n.mass/row.mass);
  }
 }
}
console.log('Combined floor/section edits, mass shifts, signed lateral forces and base moments passed.');
