// Separate, unadopted 39-level trial. The two frozen study frames and
// their reported 38-level schedules remain untouched.
import assert from 'node:assert/strict';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {trialOptions36,trialFrame36,RC36_HASH,RC36_D13_HASH} from '../../src/design/rc31/rc36Model.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {layouts36} from '../../src/design/rc31/rc36TieGeometry.js';
import {shear36} from '../../src/design/rc31/rc36TieShear.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

assert.deepEqual(process.argv.slice(2),['--check'],'rc36-tie-odd.mjs --check');
const ODD='8694d04240d349e6e6075676598d1a5fc95f1f77851a2ee270a97e69fa809c41';
const SCHEDULE='5eaae9504388ff80fd07eb0ba13ccc042c341a2b2731a83b5f2a2c97459329ad';
const {min,max,abs,hypot}=Math;
const close=(a,b,tol=1e-7)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<tol,a+' vs '+b);
const detail=(model,id)=>model.designDetails.reinforcement.find(d=>d.memberId===id);

function build(reference){
 const model=createRc31Model({...trialOptions36(),columnHoop:13,closureSeparation:.0152});
 // At 15.2 mm separation three of sixteen D19 centres move slightly.
 // Retain the spatial fit and normalize JS engine roundoff only after
 // checking each coordinate against the separately recorded centres.
 const changed=new Map([
  [4,[-.27060808547393234,.2706080854262868]],
  [5,[.2706080854258615,-.2706080854735071]],
  [9,[.27060657290512635,.2706065729052831]]
 ]);
 let maximum=0;
 for(const d of model.designDetails.reinforcement){
  const prior=detail(reference,d.memberId),column=d.memberId.startsWith('C');
  assert.equal(d.bars.length,prior.bars.length);
  for(const [i,b] of d.bars.entries()){
   const a=prior.bars[i];
   const [y,z]=column&&changed.has(i)?changed.get(i):[a.y,a.z];
   close(b.y,y,1e-10);close(b.z,z,1e-10);
   b.y=y;b.z=z;maximum=max(maximum,hypot(y-a.y,z-a.z)*1000);
  }
 }
 close(maximum,.0001634165);
 assert.equal(frameHash(model),ODD);
 return {model,maximum};
}

function scheduleHash(g){
 // Bind explicit mm coordinates and phase order separately from frameHash.
 const columns=g.columns.map(c=>[c.id,c.count,c.firstPhase,c.lastPhase,c.firstMm,c.pitchMm]);
 const panels=g.panels.map(p=>[p.id,p.firstPhase,p.lastPhase,p.levelsMm]);
 return stableHash({frame:ODD,closureMm:15.2,offsetsMm:g.offsetsMm,firstSides:g.firstSides,
  columns,panels,pairs:g.hooks.phases[0].map(t=>t.ends.map(e=>e.bar))});
}

// Bound the distance of two adjacent outer hoops with a finer mesh.
// A single colliding pair suffices for the upper bound. Check the lower
// bound over every chord pair. These are physical 3-D distances.
function between(model,pitchMm){
 const d=detail(model,'C201');
 const h=outerHoopClosure(d,{B:.675,H:.675});
 assert.equal(h.status,'OK');
 const curve=bentBarPath3d(h.path.primitives,{maxAngle:Math.PI/240});
 assert.equal(curve.status,'OK');
 const {points,segmentErrors}=curve;
 const shifted=points.map(([x,y,z])=>[x+pitchMm/1000,y,z]);
 let low=Infinity,high=Infinity;
 for(let i=1;i<points.length;i++)for(let j=1;j<shifted.length;j++){
  const r=segmentClosest(points[i-1],points[i],shifted[j-1],shifted[j]);
  const err=segmentErrors[i-1]+segmentErrors[j-1];
  low=min(low,r.distance-h.diameter-err);high=min(high,r.distance-h.diameter+err);
 }
 return [1000*low,1000*high];
}

function phases(g){
 const ids=rows=>rows.filter(r=>r.firstPhase===1).map(r=>r.id).sort();
 assert.deepEqual(ids(g.columns),['C301','C311']);
 assert.deepEqual(ids(g.panels),['N201','N211','N301','N311']);
 assert.equal(g.interfaces.length,30);
 const count=[];
 for(const grid of ['00','01','02','10','11','12']){
  let level=0;
  for(const floor of [1,2,3]){
   const col=g.columns.find(c=>c.id==='C'+floor+grid),panel=g.panels.find(p=>p.id==='N'+floor+grid);
   const odd=['C201','C211'].includes(col.id);
   assert.equal(col.count,odd?39:floor===1?56:38);assert.equal(panel.count,12);
   for(const row of [col,panel]){
    assert.equal(row.firstPhase,level%2);
    assert.equal(row.lastPhase,(level+row.count-1)%2);
    assert.equal(row.hookContacts,12*row.count);
    assert.ok(row.layerGapMm>0&&row.interLevelMm>0&&row.endClearMm>0);
    level+=row.count;
   }
   const links=g.interfaces.filter(l=>l.node===panel.id);
   assert.equal(links.length,floor===3?1:2);
   for(const l of links){
    assert.ok(l.alternating&&l.gapMm>0&&l.lowPhase+l.highPhase===1);
    const other=g.columns.find(c=>c.id===l.member);
    assert.equal(l.lowPhase,l.below?other.lastPhase:panel.lastPhase);
    assert.equal(l.highPhase,l.below?panel.firstPhase:other.firstPhase);
    assert.ok(l.parallelLowerMm>80/3);
   }
  }
  count.push(level);
 }
 assert.deepEqual(count,[168,169,168,168,169,168]);
 assert.equal(g.panelConfinement.secondPlaneBlocked,18);
 assert.deepEqual(g.panelConfinement.scenarios.map(t=>t.panelNG),[18,0,0]);
 assert.ok(g.panels.every(p=>p.pairs===1848&&p.witness.lowerMm>0&&p.anchorage==='OK'));
 assert.ok(g.panels.filter(p=>p.firstPhase===1).every(p=>p.independentPlane));
}

const input=trialFrame36(),reference=trialFrame36(13),{model,maximum}=build(reference);
const members=[...seismicMembers(input).values()].filter(m=>m.column);
const {geometry,sections13}=layouts36(input,members,()=>{},model,true);
const [g]=geometry;
assert.equal(geometry.length,1);phases(g);
assert.equal(scheduleHash(g),SCHEDULE);
assert.deepEqual([g.geometryStatus,g.appliedToModel,g.designTransferAllowed,g.fabricationApproved],
 ['OK',false,false,false]);
assert.deepEqual([g.levels,g.hookContacts],[1010,12120]);
close(g.minGapMm,2.80170768);close(g.aggregate.allParallelLowerMm,27.04908563);
close(g.hooks.outerHookGapMm,2.80228295);close(g.massKg,7338.3794143,.0001);
const c=g.columns.find(c=>c.id==='C201');
close(c.pitchMm,55.96153846);close(c.shearPitchMm,55.98076923);
const originalGap=between(reference,c.pitchMm),newGap=between(model,c.pitchMm);
assert.ok(originalGap[1]<80/3&&newGap[0]>80/3);
const {variants,columns}=shear36(input,members,sections13,geometry,()=>{});
const probe=sectionProbe();
const cases=variants.map((v,i)=>{
 const step=[0,2,5][i];
 assert.deepEqual([v.id,v.checks,v.legs,v.shearNG,v.reserveNG],[step?'D13+'+step:'D13',7200,2,0,0]);
 close(v.maxShear,[.8904379705,.9222502511,.9699686721][i]);
 close(v.maxReserve,[.8973824517,.9294428347,.9775334093][i]);
 const rows=columns.filter(m=>m.variant===v.id);
 assert.equal(rows.length,72);
 for(const row of rows){
  const col=g.columns.find(c=>c.id===row.member);
  assert.equal(row.checks,100);close(row.governing.pitchMm,col.shearPitchMm+step);
  assert.equal(row.governing.creditedCtVsKN,null);
  if(i===2&&['C201','C211'].includes(row.member)){
   const w=row.governing,m=sections13.find(m=>m.id===row.member);
   const sec=probe(m,-w.puKN)[row.axis];
   close(w.dMm,1000*sec.d);close(w.veKN,sec.sumMpr/m.clear);
  }
 }
 const closedConfinementNG=g.columns.filter(col=>col.shearPitchMm+step>g.panelConfinement.closedLimitMm).length;
 assert.equal(closedConfinementNG,step===5?18:0);
 return {addMm:step,checks:v.checks,shearNG:v.shearNG,reserveNG:v.reserveNG,
  peakShear:v.maxShear,peakReserve:v.maxReserve,closedConfinementNG};
});
assert.deepEqual([frameHash(input),frameHash(reference),frameHash(model)],[RC36_HASH,RC36_D13_HASH,ODD]);
console.log(JSON.stringify({schema:'rc36-tie-odd-v1',status:'REVIEW_REQUIRED',appliedToModel:false,
 designTransferAllowed:false,fabricationApproved:false,frameHash:ODD,scheduleHash:SCHEDULE,
 levels:g.levels,contacts:g.hookContacts,closureMm:15.2,mainShiftMm:maximum,originalGap,newGap,
 minGapMm:g.minGapMm,minParallelMm:g.aggregate.allParallelLowerMm,massKg:g.massKg,cases,
 panelNG:[18,0,0],pitchSensitivityOnly:true},null,2));
