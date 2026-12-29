// Independent millimetre checks of the RC39 station geometry and schedule.
import assert from 'node:assert/strict';
import {cageCheck39,cagePaths39} from '../../src/design/rc39/cage.js';
import {gap} from '../../src/design/rc31/rc38Paths.js';
import {jointBeams39} from '../../src/design/rc39/anchor.js';
import {detail39,dims39} from '../../src/design/rc39/model.js';

const {min,max,abs,cos,sin,atan2,hypot}=Math;
const eq=(x,y,e=1e-7)=>assert(abs(x-y)<e,`${x} vs ${y}`);
const required=80/3;
const proof=cageCheck39({hX:dims39.map(t=>t[1]),hY:dims39.map(t=>t[3])});
const {geometry:g,pitch,stations,phases,confinement:q,clearance:w,panels}=proof;
assert.deepEqual([g.width,g.cover,g.roofHead,g.embedDepth,g.roofCover],
 [detail39.colB,detail39.cover,detail39.roofHead,detail39.embed,detail39.top]);
assert.equal(g.columns.filter(p=>p.designation==='D29').length,4);
eq(g.columns.reduce((v,t)=>v+t.area,0),8650);
assert.equal(stations.length,110);
assert.equal(pitch.totalCount,660);
assert.equal(pitch.totalTies,6600);
assert(pitch.first<=pitch.halfPitch&&pitch.rodOverrun>13);
assert(pitch.worst<=q.pitchLimit&&q.pitchLimit<142&&q.hx<227);
assert(q.arcClear<150&&q.supported<150&&q.independent5>150);
assert(q.need>4*g.area&&q.projectedMinimum>q.need);
assert(g.credit.projectedMinimum<g.credit.projectedFullDepth&&g.credit.projectedFullDepth<4*g.area);
for(let k=1;k<stations.length;k++){
 const s=stations[k].z-stations[k-1].z;
 assert(s-10-2*g.diameter>=required&&s<=140);
 assert.notEqual(stations[k].reverse,stations[k-1].reverse);
}

// Exact distance in plan to a finite segment or a circular arc, with
// endpoint clamping. This audit does not use the cage's contact kernel.
function distance([x,y],p){
 const at=v=>hypot(v[1]-x,v[2]-y);
 if(p.kind==='line'){
  const dx=p.end[1]-p.start[1],dy=p.end[2]-p.start[2];
  const s=max(0,min(1,((x-p.start[1])*dx+(y-p.start[2])*dy)/(dx*dx+dy*dy)));
  return at([0,p.start[1]+s*dx,p.start[2]+s*dy]);
 }
 const dx=x-p.center[1],dy=y-p.center[2];
 const angle=atan2(dx*p.v[1]+dy*p.v[2],dx*p.u[1]+dy*p.u[2]);
 if(angle>=min(p.sweep,0)&&angle<=max(p.sweep,0))return abs(hypot(dx,dy)-p.radius);
 return min(at(p.start),at(p.end));
}
const shortest=(xy,path)=>min(...path.primitives.map(t=>distance(xy,t)));
// A single wired tangent does not certify the return behind it. The
// outside stem is straight and spans the projection of both tail ends.
// Its signed lateral distance to the tail is affine, and the axial
// plane offset is constant. End values then bound the entire return.
function wiredReturn(outer,edge,point){
 const stem=outer.primitives[2],axis=outer.axis==='X'?1:2,k=3-axis;
 const d=g.diameter,z=abs(outer.plane-edge.plane);
 eq(stem.start[k],stem.end[k]);eq(z,d);
 const sign=Math.sign(stem.start[k]);
 const [arc]=edge.primitives.filter(p=>p.kind==='arc'&&p.center[k]*sign>0);
 eq(distance(point,arc),0);eq(distance(point,stem),0);
 eq(sign*arc.center[k]+arc.radius,g.half);
 const angle=abs(arc.sweep)*180/Math.PI;
 const first=arc===edge.primitives[1];
 const tail=edge.primitives[first?0:4];
 const [root,tip]=first?[tail.end,tail.start]:[tail.start,tail.end];
 eq(tail.length,96.4);
 const [lo,hi]=[root,tip].map(p=>{
  assert(p[axis]>min(stem.start[axis],stem.end[axis])&&p[axis]<max(stem.start[axis],stem.end[axis]));
  return sign*(stem.start[k]-p[k]);
 });
 assert(lo>=0&&hi>lo);
 const closest=hypot(z,lo)-d,furthest=hypot(z,hi)-d;
 if(angle<100){
  eq(angle,90);eq(closest,0);eq(furthest,.002664113);
  // A 0.01 mm relative axial approach is within the jig allowance
  // considered alone. Even the far end of this tail would penetrate.
  assert(hypot(z-.01,hi)<d);
  return 90;
 }
 eq(angle,135);eq(closest,13.714287695);eq(furthest,78.393321039);
 const lateral=Math.sqrt((d+required)**2-z*z);
 eq(tail.length*(lateral-lo)/(hi-lo),20.570589615);
 return 135;
}
for(const phase of phases){
 const ties=cagePaths39(phase.reverse);
 let hooks=0;
 for(const [i,t] of ties.entries()){
  assert(t.points.every(p=>abs(p[0]-t.plane)<1e-7));
  const hits=[];
  assert(t.primitives.length===5&&t.checks.every(q=>q.status==='OK'));
  for(const [j,p] of g.columns.entries()){
   const clear=shortest([p.y,p.z],t)-(p.diameter+t.diameter)/2;
   if(abs(clear)<1e-7)hits.push(j);
   else assert(clear-2>=required);
  }
  hooks+=hits.length;
  assert.deepEqual(hits,phase.supports[i].ids.slice().sort((x,y)=>x-y));
 }
 assert.equal(hooks,20);
 assert.equal(phase.knots.length,21);
 const returns={90:0,135:0};
 for(const {pair:[i,j],point} of phase.knots){
  eq(shortest(point,ties[i]),0);
  eq(shortest(point,ties[j]),0);
  eq(abs(ties[i].plane-ties[j].plane),g.diameter);
  const [a,b]=ties[i].role==='hoop'?[ties[i],ties[j]]:[ties[j],ties[i]];
  if(a.role==='hoop'&&b.role==='edge')returns[wiredReturn(a,b,point)]++;
 }
 assert.deepEqual(returns,{90:4,135:4});
}

// Independent closed area and perimeter from a dense first-octant
// polygon bounded by one outer limb and the diagonal.
const {primitives:pieces}=cagePaths39()[4];
const {center:[,x,y],radius:r}=pieces[3];
const arc=atan2(g.corner-x,g.corner-y);
let px=x,py=g.half,area=x*g.half,perimeter=x;
for(let i=1;i<=4096;i++){
 const a=arc*i/4096,nx=x+r*sin(a),ny=y+r*cos(a);
 area+=py*nx-px*ny;
 perimeter+=hypot(nx-px,ny-py);
 px=nx;py=ny;
}
eq(px,g.corner);eq(py,g.corner);
eq(4*area,g.Aoh,.002);eq(8*perimeter,g.ph,.0001);

// Independently test every pair of constant-height planes. Each tie
// station has five pieces at each of two elevations. Beam and station
// can each move 5 mm, but the step from one station to the next still
// has its own acceptance limit. A free pitch increase of 10 fails.
assert.equal(proof.tolerance.firstPanel,5);
assert.equal(proof.tolerance.panelPitch,3);
eq(pitch.shaft,99.73611111111);
eq(pitch.halfPitch,39.86805555556);
const first=stations.filter(t=>t.floor===1&&t.zone==='panel');
const oldZ=[-335,-201,-67,67,201,335];
const oldBeams={X:[-271.85,-141.95,-7.95,141.95,271.85],Y:[-259.15,-126.05,7.95,126.05,259.15]};
const oldTie=[cagePaths39(),cagePaths39(true)];
assert.equal(first.length,6);
first.forEach((t,i)=>eq(t.z-3600,(i-2.5)*137.4));
for(const s of [137.4,138]){
 assert(s+proof.tolerance.panelPitch<=q.pitchLimit);
 assert(s+2*proof.tolerance.final>q.pitchLimit);
}
let pairs=0,planes=0,oldShort=0;
for(const p of panels){
 const paths=jointBeams39(g.width,g.cover,p.nx,p.ny,p.floor);
 let v=Infinity;
 for(const t of paths)for(const b of g.columns){
  v=min(v,shortest([b.y,b.z],t)-(b.diameter+t.diameter)/2);
  pairs++;
 }
 eq(v,p.nominalAxial);
 assert(p.clear>=required&&p.checks===1200&&!p.unresolved);
 assert.equal(p.independent5Failures,0);
 eq(p.tieError,5);
 const center=[3600,6600,9600][p.floor-1];
 const local=stations.filter(t=>t.zone==='panel'&&t.floor===p.floor);
 let planeMin=Infinity;
 for(const path of paths){
  const z=path.points[0][0],r=(path.diameter+g.diameter)/2;
  assert(path.points.every(q=>abs(q[0]-z)<1e-8));
  for(const [i,t] of local.entries())for(const tie of oldTie[Number(t.reverse)]){
   const bound=abs(t.z-center+tie.plane-z)-r-10;
   assert(bound>=required);planes++;
   planeMin=min(planeMin,bound);
   if(p.floor!==1)continue;
   // Pre-revision witness, same D13/D16 paths, X half-width 60.
   const prior=oldBeams[path.axis][Math.floor(path.index/2)];
   if(abs(oldZ[i]+tie.plane-prior)-r>=required+10)continue;
   const shift=path.axis==='X'?Math.sign(path.points[0][2])*1.5:0;
   const beam={...path,points:path.points.map(([,x,y])=>[prior,x,y+shift])};
   const dist=gap(tie,beam,oldZ[i]);
   assert(dist.high<required+10||dist.low>=required+10);
   if(dist.high<required+10)oldShort++;
  }
 }
 eq(planeMin,p.floor===1?26.9:27.2);
 eq(p.nominalTies,planeMin+10);
}
assert.equal(pairs,5760);
assert.equal(planes,21600);
assert.equal(oldShort,364);
assert.equal(panels.reduce((s,p)=>s+p.independent5Failures,0),0);
assert(w.minimum>required&&w.minimum-.2<required);
assert(w.independent4<25&&w.independent5<25&&w.stacked<required);
assert.throws(()=>cageCheck39({hX:[695,745]}),/CAGE_X/);
assert.throws(()=>cageCheck39({hX:[580,745,755]}),/BEAM_LEVEL/);
assert.throws(()=>cagePaths39(1),/PATH_INPUT/);
console.log('RC39 cage',JSON.stringify({panels:panels.length,pairs,planes,oldShort,sets:pitch.totalCount,
 minimum:w.minimum,required,projected:q.projectedMinimum,need:q.need,
 wiredReturnPerSet:{90:4,135:4},asBuilt:proof.statuses.asBuilt}));
