// Independent millimetre checks of the RC39 station geometry and schedule.
import assert from 'node:assert/strict';
import {cageCheck39,cagePaths39} from '../../src/design/rc39/cage.js';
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
for(const phase of phases){
 const ties=cagePaths39(phase.reverse);
 let hooks=0;
 for(const [i,t] of ties.entries()){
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
 for(const {pair:[i,j],point} of phase.knots){
  eq(shortest(point,ties[i]),0);
  eq(shortest(point,ties[j]),0);
  eq(abs(ties[i].plane-ties[j].plane),g.diameter);
 }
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

let pairs=0;
for(const p of panels){
 const paths=jointBeams39(g.width,g.cover,p.nx,p.ny,p.floor);
 let v=Infinity;
 for(const t of paths)for(const b of g.columns){
  v=min(v,shortest([b.y,b.z],t)-(b.diameter+t.diameter)/2);
  pairs++;
 }
 eq(v,p.nominalAxial);
 assert(p.clear>=required&&p.checks===1200&&!p.unresolved);
 assert.equal(p.independent5Failures>0,p.floor===1);
}
assert.equal(pairs,5760);
assert.equal(panels.reduce((s,p)=>s+p.independent5Failures,0),364);
assert(w.minimum>required&&w.minimum-.2<required);
assert(w.independent4<25&&w.independent5<25&&w.stacked<required);
assert.throws(()=>cageCheck39({hX:[695,745]}),/CAGE_X/);
assert.throws(()=>cageCheck39({hX:[580,745,755]}),/BEAM_LEVEL/);
assert.throws(()=>cagePaths39(1),/PATH_INPUT/);
console.log('RC39 cage',JSON.stringify({panels:panels.length,pairs,sets:pitch.totalCount,
 minimum:w.minimum,required,projected:q.projectedMinimum,need:q.need,asBuilt:proof.statuses.asBuilt}));
