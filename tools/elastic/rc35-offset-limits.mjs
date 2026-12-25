// Two independent segment bounds on moving CT3 at the original station
// count. Every source bar/witness is looked up by identity and geometry.
// This is a sensitivity test, not a prescription of site tolerances.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {studyFrame,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {jointTransverseLongitudinalAssembly} from '../../src/design/connection/jointTransverseLongitudinalAssembly.js';
import {evaluateJointCongestion} from '../../src/design/connection/jointCongestion.js';
import {panelWitness} from '../../src/design/rc31/rc34DetailGeometry.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

const [name,...other]=process.argv.slice(2);
assert.ok(name&&other.length===0);
const planes=JSON.parse(readFileSync(name,'utf8'));
const model=studyFrame('R35');
const sourceHash=RC35_FRAMES.R35;
assert.equal(sourceHash,planes.sourceHash);assert.equal(frameHash(model),sourceHash);
assert.equal(planes.selected,false);assert.equal(planes.appliedToAnalysis,false);
const detail=model.designDetails;
const base=[-18,-18,-19,20,20,20];
const rows=detail.connections.map(j=>{
 const d=detail.reinforcement.find(x=>x.memberId===j.columnMemberId);
 const h=j.jointPanelHeight;
 return {j,d,node:j.nodeId,B:j.jointWidth,H:j.jointDepth,length:h,count:Math.round(h/j.reinforcement.spacing)};
});
const getPaths=r=>r.paths??=evaluateJointCongestion(model,r.j);
const create=detailCages();
const grid=(r,off)=>create(r.d,{B:r.B,H:r.H,length:r.length,count:r.count,offsets:off.map(x=>x/1000)});
const mm=x=>Math.round(1e9*x)/1e6;

// Recover the sagitta from the exported chord length. This independently
// checks both bend directions and all bounds used in the envelope.
let maxDiff=0,maxSag=0,segments=0,arcs=0,lines=0;
const checkChords=(v,p,errors,primitives)=>{
 let i=0;
 for(const z of primitives)for(let j=0;j<z.steps;j++,i++){
  const [s,e]=[p[i],p[i+1]],chord=Math.hypot(...s.map((n,idx)=>n-e[idx]));
  assert.ok(chord>0);
  const err=errors[i];
  assert.ok(Number.isFinite(err)&&err>=0);
  if(z.kind==='arc'){
   const r=z.radius;
   assert.ok(Math.abs(z.sweep)>0&&Math.abs(z.sweep)/z.steps<Math.PI&&chord<=2*r);
   const sag=r-Math.sqrt(r*r-chord*chord/4);
   assert.ok(Math.abs(sag-err)<1e-12,v+' error '+(err-sag));
   maxDiff=Math.max(maxDiff,Math.abs(sag-err));maxSag=Math.max(maxSag,sag);arcs++;
  }else{
   assert.equal(z.kind,'line');assert.equal(err,0);lines++;
  }
  segments++;
 }
 assert.equal(i,errors.length);assert.equal(i+1,p.length);
};
for(const r of rows){
 assert.equal(r.count,12);
 const {p}=grid(r,base),h=p.outerHoop.closureGeometry.path;
 checkChords(r.node,h.points,h.segmentErrors,h.primitives);
 for(const t of p.crossTies.pieces)checkChords(r.node+t.mark,t.points,t.segmentErrors,t.path.primitives);
}
assert.deepEqual([segments,arcs,lines],[8532,7776,756]);
const chordReview={segments,arcs,lines,maxDiffM:maxDiff,maxSagMm:maxSag*1000};

// R35, two non-contact witnesses. All input coordinates are generated
// from the unmodified model. Only plane offsets vary, in millimetres.
const precise=x=>Math.round(x*1e9)/1e9;
const near=(v,w)=>assert.ok(Math.abs(v-w)<1e-8,JSON.stringify([v,w]));
function beamIntersection(r,barId,mark,level,index){
 const {p}=grid(r,base);
 const bar=getPaths(r).barPaths.find(b=>b.id===barId),piece=p.crossTies.pieces.find(b=>b.mark===mark);
 assert.equal(bar.segments.length,1);assert.equal(piece.segmentErrors[index],0);
 assert.equal(level%2,piece.sourceIndexOffset);
 const [a,b]=bar.segments[0],station=(level+.5)*r.length/r.count;
 const [c,d]=piece.points.slice(index,index+2);
 near(a[2],b[2]);near(segmentClosest(a.slice(0,2),b.slice(0,2),c,d).distance,0);
 const barHeight=a[2]+r.length/2,tieHeight=station+piece.planeOffset;
 const required=(piece.diameter+bar.diameter)/2,gap=tieHeight-barHeight-required;
 assert.ok(gap>0);
 const raw=jointTransverseLongitudinalAssembly(p,getPaths(r)),check=raw.checks.find(x=>x.barId===barId);
 near(check.clearanceLowerBound,gap);near(check.clearanceUpperBound,gap);
 return {node:r.node,barId,mark,level,index,barHeight:mm(barHeight),station:mm(station),
  tieHeight:mm(tieHeight),required:mm(required),gap:precise(gap*1000)};
}
const N1=rows.find(r=>r.node==='N100'),N2=rows.find(r=>r.node==='N200');
const b1=beamIntersection(N1,'BX10:B1','CT2-2',1,32);
const b2=beamIntersection(N2,'BY200:B3','CT3-1',10,19);
const {p,detail:geometry}=grid(N2,base),w=geometry.hoopCrossTieWitness;
assert.ok(w.mark==='CT3-2'&&w.indices[0]===w.indices[1]);
const hoop=p.outerHoop.closureGeometry,piece=p.crossTies.pieces.find(t=>t.mark===w.mark);
const hs=hoop.path.points.slice(w.hoopSegment,w.hoopSegment+2);
const ts=piece.points.slice(w.tieSegment,w.tieSegment+2);
const error=hoop.path.segmentErrors[w.hoopSegment]+piece.segmentErrors[w.tieSegment];
const required=(hoop.diameter+piece.diameter)/2;
// One particular CT3-2/hoop segment pair supplies an upper bound on the
// complete review's reported clearance lower bound. The positive sagitta
// variant instead bounds the distance to the actual curves from above.
function limit(delta,sign=-1){
 const translated=ts.map(t=>[piece.planeOffset+delta/1000,...t]);
 const d=segmentClosest(...hs,...translated).distance;
 return (d+sign*error-required)*1000;
}
near(limit(0,1)/1000,w.upperBound);
near(limit(0,-1)/1000,geometry.hoopCrossTieClearanceLowerBound);
const changes=[-1,-.5,0,.5,1];
const points=changes.map(delta=>{
 const offsets=[-18,-16.5,base[2]+delta,20,20,20];
 const trial=grid(N2,offsets);
 const lower=trial.detail.hoopCrossTieClearanceLowerBound*1000;
 assert.ok(lower<=limit(delta)+1e-7);
 return {delta,beamUpper:precise(b2.gap+delta),hoopBound:precise(limit(delta)),
  reviewCeiling:precise(Math.min(b2.gap+delta,limit(delta)))};
});
assert.ok(hs.every(v=>v[0]>piece.planeOffset+.001));
// The selected hoop chord stays strictly above the shifted tie in this
// interval. Thus its minimum distance is nonincreasing in delta.
function crossing(sign){
 let a=-1,b=1;
 assert.ok(limit(a,sign)>b2.gap+a&&limit(b,sign)<b2.gap+b);
 for(let i=0;i<60;i++){
  const t=(a+b)/2;
  if(limit(t,sign)>b2.gap+t)a=t;else b=t;
 }
 return {delta:precise(b),ceiling:precise(b2.gap+b)};
}
// Isolate only the outer hoop. A strictly negative upper bound here
// survives any change to cross-tie offsets at these same stations.
const countChanges=[];
for(const r of rows){
 assert.equal(r.count,12);
 for(const count of [14,16]){
  const {p}=grid({...r,count},base);
  const isolated=jointTransverseLongitudinalAssembly({...p,crossTies:{pieces:[]}},getPaths(r));
  const h=panelWitness(r.node,isolated);
  assert.ok(isolated.status==='NG'&&h?.mark==='outer-hoop'&&h.upperBound<0,r.node+' '+count);
  countChanges.push({count,node:r.node,bar:h.bar,gapUpperMm:mm(h.upperBound)});
 }
}
assert.equal(countChanges.length,36);
// A common vertical position of CT3 at all joints must also work at
// these three. Restricting the pair set gives an upper bound. Chord
// deviations increase it, so curved portions cannot give a false rejection.
function commonPosition(){
 const hoop=[],bars=[],caps=[];
 for(const r of [N1,N2,rows.find(q=>q.node==='N300')]){
  const {p}=grid(r,base),pitch=r.length/r.count,h=p.outerHoop.closureGeometry;
  const paths=getPaths(r).barPaths.filter(q=>q.id.startsWith('B'));
  assert.ok(paths.length&&paths.every(q=>q.sagitta===0&&q.segments.length===1));
  caps.push(1000*(pitch-r.d.stirrups.diameter)/2);
  const ties=p.crossTies.pieces.filter(t=>/^CT3-[12]$/.test(t.mark));
  assert.deepEqual(ties.map(t=>t.sourceIndexOffset).sort(),[0,1]);
  for(const t of ties)for(const [i,err]of t.segmentErrors.entries()){
   const [a,b]=t.points.slice(i,i+2);
   if(r===N1)for(const [j,he]of h.path.segmentErrors.entries()){
    const [c,d]=h.path.points.slice(j,j+2);
    const radii=(h.diameter+t.diameter)/2;
    if(segmentClosest(a,b,c.slice(1),d.slice(1)).distance>radii+.007)continue;
    hoop.push(z=>segmentClosest([z,...a],[z,...b],c,d).distance+err+he-radii);
   }
   for(const q of paths){
    const [c,d]=q.segments[0],radii=(q.diameter+t.diameter)/2;
    near(c[2],d[2]);
    const gap=segmentClosest(a,b,c.slice(0,2),d.slice(0,2)).distance;
    if(gap>radii+.007)continue;
    for(let k=t.sourceIndexOffset;k<r.count;k+=2){
     const dz=(k+.5)*pitch-r.length/2-c[2];
     if(Math.abs(dz)>radii+.038)continue;
     bars.push(z=>Math.hypot(gap,dz+z)+err-radii);
    }
   }
  }
 }
 const domain=Math.min(...caps);near(domain,28.985);
 assert.ok(hoop.length>0&&bars.length>0);
 const pairs=[...hoop,...bars],step=.05;
 let gridMax=-Infinity;
 for(let i=-580;i<=580;i++){
  const z=i*step/1000;
  gridMax=Math.max(gridMax,1000*Math.min(...pairs.map(f=>f(z))));
 }
 // Distance between a set translated in one direction and a fixed set
 // changes by at most the shift. Taking the minimum preserves this bound.
 const ceiling=gridMax+step/2;
 near(gridMax,1.909485617);assert.ok(ceiling<1.93449&&580*step>domain);
 return {domain,step,gridMax,ceiling,gridPoints:1161,selectedPairs:pairs.length};
}
const uniformCT3=commonPosition();
const before=grid(N1,[-18,-19,-19,20,20,20]);
const bad=jointTransverseLongitudinalAssembly(before.p,getPaths(N1));
assert.equal(bad.status,'NG');
const counter=panelWitness(N1.node,bad);
near(counter.lowerBound*1000,b1.gap-1);
const out={trial:'R35',unit:'mm',sourceHash,beam1:b1,beam2:b2,
 hoopWitness:{mark:w.mark,indices:w.indices,hoopSegment:w.hoopSegment,tieSegment:w.tieSegment,
  sagitta:precise(error*1000),required:mm(required)},points,
 sameGeometryCT3DeltaRange:[-1,1],reviewBound:crossing(-1),curveBound:crossing(1),
 counterExample:{ct2:-19,gap:mm(counter.lowerBound),status:bad.status},
 status:'NOT_CHECKED',appliedToModel:false,designTransferAllowed:false,fabricationApproved:false};
assert.equal(frameHash(model),sourceHash);

near(out.reviewBound.ceiling,1.878831027);
near(out.curveBound.ceiling,1.929909902);
const row=id=>planes.results.find(r=>r.name===id);
near(row('whole2').minMm,Math.max(...points.filter(p=>Number.isInteger(p.delta)).map(p=>p.reviewCeiling)));
near(row('half').minMm,Math.max(...points.map(p=>p.reviewCeiling)));
const opposed=[];
for(const r of planes.results){
 const positions=r.planesMm;
 assert.equal(positions.length,6);
 const delta=positions[2]-base[2];
 assert.ok(Math.abs(delta)<=1);
 assert.ok(r.minMm<=Math.min(limit(delta),b2.gap+delta)+1e-7);
 const contacts=[b1,b2].map((b,i)=>{
  const shift=positions[i+1]-base[i+1],original=b.gap+shift;
  const changed=b.tieHeight+shift-1-(b.barHeight+1);
  assert.ok(changed>0&&Math.abs(original-2-changed+b.required)<2e-6);
  return {bar:b.barId,tie:b.mark,gap:precise(original-2)};
 });
 const worst=contacts.reduce((a,b)=>a.gap<=b.gap?a:b);
 assert.ok(worst.gap<0);
 opposed.push({name:r.name,...worst});
}
assert.equal(opposed.length,6);
console.log(JSON.stringify({...out,uniformCT3,chordReview,countChanges,opposed,hypothetical:{beamMm:1,tieMm:-1,codeTolerance:false}}));
