// A bounded geometric question only. In each panel, can a vertical circular
// cylinder fit entirely in one of four squares? This is NOT an equipment
// specification, aggregate waiver, or verification of access outside a panel.
import assert from 'node:assert/strict';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {trial37,J37} from '../../src/design/rc31/rc37Model.js';
import {jointDetails37,assertDetail37} from '../../src/design/rc31/rc37Joints.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {panelPaths36} from '../../src/design/rc31/rc36TiePanels.js';

assert(process.argv.length===3&&['--check','--json'].includes(process.argv[2]),'--check | --json');
const {abs,min,max,sign,sqrt}=Math;
const mm=v=>1000*v, guard=1e-6, half=284.8;
const model=trial37(), report=jointDetails37();
assertDetail37(report);
const {source,schedule,declaration,summary,proof,panels,columns}=report;
assert.equal(source,J37);
assert.equal(source,frameHash(model));
assert.equal(schedule,'66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6');
assert.equal(summary.crossings.screen.panelsBelow,18);
assert.equal(summary.crossings.screen.status,'NG');
assert.equal(summary.crossings.screen.compactionWaiver,false);
assert.equal(report.creditedShearLegs,0);
for(const k of ['fieldFixityVerified','designTransferAllowed','fabricationApproved','appliedToModel'])
 assert.equal(report[k],false);

// Use one reference to define BOTH phases. A new local group 0 built
// from the opposite hook side does not swap the 135 and 90 degree ends.
const rebar=id=>model.designDetails.reinforcement.find(d=>d.memberId===id);
const base=rebar('C100'),cage=detailCages({bodyFactor:3});
assert.deepEqual(base.crossTieHookSides,declaration.firstSides);
const geometry={B:.675,H:.675,length:.81,count:12,offsets:declaration.offsetsMm.map(v=>v/1000)};
const {p,detail}=cage(base,geometry);
assert.equal(detail.status,'OK');
const hoop=p.outerHoop.closureGeometry,ct=p.crossTies.pieces;
assert.equal(ct.length,12);
assert.equal(base.bars.length,16);
assert(abs(mm(geometry.B/2-base.cover-hoop.diameter)-half)<guard);
const strip=pts=>pts.map(q=>q.slice(-2).map(v=>Math.round(v*10000)/10));
assert.deepEqual(strip(hoop.path.points),proof.plan.hoop);
assert.deepEqual(strip(base.bars.map(b=>[b.y,b.z])),proof.plan.bars);
for(const phase of [0,1]){
 const group=ct.filter(t=>t.sourceIndexOffset===phase);
 assert.equal(group.length,6);
 for(const [i,t] of group.entries()){
  const q=proof.phases[phase].paths[i];
  assert.equal(t.sourceMark,q.mark);
  assert.equal(t.hookSide,q.side);
  assert.deepEqual(t.hookAngles,[q.hookAtFirst,q.hookAtSecond]);
  assert.deepEqual(strip(t.points),proof.plan.phases[phase][i]);
  assert(abs(mm(t.planeOffset)-q.offsetMm)<guard);
 }
}
const starts=[...columns,...panels].filter(r=>r.firstPhase===1).map(r=>r.id).sort();
assert.deepEqual(starts,['C301','C311','N201','N211','N301','N311']);
// This is a deliberately broken reconstruction, not an alternative layout.
const reset=cage({...base,crossTieHookSides:proof.phases[1].paths.map(r=>r.side)},geometry);
assert.equal(reset.detail.checks.outerCrossTie,'NG');
assert.equal(reset.detail.status,'NG');
assert.deepEqual(reset.p.crossTies.pieces[0].hookAngles,[135,90]);
assert.deepEqual(ct.find(t=>t.sourceIndexOffset===1).hookAngles,[90,135]);

// Plane coordinates are local y,z. A projected chord is within the 3-D
// sagitta of the true centreline. The upper proof uses only exact lines.
function edge(name,a,b,diameter,e=0,dh=0){
 const [y,z]=a.map(mm),[dy,dz]=[mm(b[0])-y,mm(b[1])-z];
 const r=mm(diameter)/2;
 assert([y,z,dy,dz,r,e,dh].every(Number.isFinite)&&e>=0&&e<.1&&r>0);
 const len2=dy*dy+dz*dz,L=sqrt(len2);
 const pad=L>0?r*abs(dh)/sqrt(len2+dh*dh):0;
 return {name,y,z,dy,dz,r,e,len2,L,pad};
}
function chords(name,{points,segmentErrors},db){
 assert.equal(points.length-1,segmentErrors.length);
 return segmentErrors.map((e,i)=>{
  const a=points[i],b=points[i+1];
  assert([2,3].includes(a.length)&&a.length===b.length);
  return edge(name,a.slice(-2),b.slice(-2),db,mm(e),a.length===3?mm(b[0]-a[0]):0);
 });
}
const common=[
 ...base.bars.map((b,i)=>edge('B'+(i+1),[b.y,b.z],[b.y,b.z],b.diameter)),
 ...chords('H',hoop.path,hoop.diameter),
 ...ct.flatMap(t=>chords(t.mark,t,t.diameter))
];
assert(common.some(s=>s.e>0));
function distance2(s,y,z){
 const u=y-s.y,v=z-s.z,t=s.len2?max(0,min(1,(u*s.dy+v*s.dz)/s.len2)):0;
 return (u-s.dy*t)**2+(v-s.dz*t)**2;
}
// Flat-cut alternative. A straight circular cylinder projects onto a
// rectangle swept along its projected axis, with elliptical ends. The
// rectangle itself lies inside. Extending it by r*|dh|/length3D at both
// ends encloses the projection. A vertical bar projects onto a disk.
function rect2(s,y,z,pad){
 const u=y-s.y,v=z-s.z;
 const t=(u*s.dy+v*s.dz)/s.L,n=abs(u*s.dz-v*s.dy)/s.L;
 return max(0,-t-pad,t-s.L-pad)**2+max(0,n-s.r)**2;
}
function validRadius(edges,y,z,flat=false){
 let radius=min(abs(y),abs(z),half-abs(y),half-abs(z)),nearest='boundary';
 for(const s of edges){
  let gap=sqrt(distance2(s,y,z))-s.r-s.e;
  if(flat&&s.e===0&&s.L>0)gap=max(gap,sqrt(rect2(s,y,z,s.pad)));
  if(gap<radius){radius=gap;nearest=s.name;}
 }
 return {radius:radius-guard,nearest};
}

// Every possible centre for radius R must be in the square inset by R.
// Both the rounded tube and the inscribed rectangle are convex after
// dilation by R. All four corners must be covered by the SAME obstacle.
// The depth limit or a missed cell never counts as exclusion.
function inside(s,y,z,R,flat){
 if(flat&&s.L>0)return rect2(s,y,z,0)<(R-guard)**2;
 return distance2(s,y,z)<(s.r+R-guard)**2;
}
function excluded(edges,Y,Z,R,flat=false){
 const exact=edges.filter(s=>s.e===0);
 assert(R>0&&R<half/2&&abs(Y)===1&&abs(Z)===1);
 let boxes=0,depth=0;
 function blocked(y,z,h,k){
  boxes++;depth=max(depth,k);
  assert(boxes<100000);
  for(const s of exact){
   if(inside(s,y-h,z-h,R,flat)&&inside(s,y-h,z+h,R,flat)&&
      inside(s,y+h,z-h,R,flat)&&inside(s,y+h,z+h,R,flat))return true;
  }
  if(k===20)return false;
  const a=h/2;
  return [-a,a].every(u=>[-a,a].every(v=>blocked(y+u,z+v,a,k+1)));
 }
 return {blocked:blocked(Y*half/2,Z*half/2,half/2-R+guard,0),boxes,depth};
}

// Witness y,z, certified lower radius, proposed strict upper radius, nearest bar.
// Rounded inwards. These coordinates test the mathematical model only.
const limits=[
 [199.815,199.815,26.41,26.42,'H'],
 [257.008,-230.880,27.78,27.80,'B6'],
 [-257.008,230.880,27.78,27.80,'B5'],
 [-224.210,-224.210,50.80,50.82,'B1']
];
const flatLimits=[[199.970,199.970,26.56,26.59],...limits.slice(1)];
const checks=panels.map(row=>{
 const j=model.designDetails.connections.find(j=>j.nodeId===row.id),d=rebar(row.column);
 assert.deepEqual(d.bars.map(b=>[b.y,b.z,b.diameter]),base.bars.map(b=>[b.y,b.z,b.diameter]));
 assert.equal(row.locations.length,12);
 const phases=row.locations.map((v,i)=>{
  assert.equal(v.phase,(row.firstPhase+i)%2);
  const edgeHeight=min(v.zMm,row.lengthMm-v.zMm);
  assert(ct.every(t=>edgeHeight>mm(abs(t.planeOffset)+t.diameter/2)));
  assert(hoop.path.points.every(q=>edgeHeight>mm(abs(q[0])+hoop.diameter/2)+.1));
  return v.phase;
 });
 assert.deepEqual(j.jointCrossTieHookSides,proof.phases[phases[0]].paths.map(r=>r.side));
 assert.equal(phases.filter(t=>t===1).length,6);
 const {beams}=panelPaths36(model,j,d);
 assert.equal(beams.length,22);
 const lines=beams.flatMap(b=>b.segments.map(([a,c])=>{
  assert([a,c].every(t=>mm(abs(t[2])+b.diameter/2)<row.lengthMm/2));
  assert.equal(a[2],c[2]);
  return edge(b.id,a,c,b.diameter);
 }));
 const edges=[...common,...lines];
 const bounds=(rows,flat)=>rows.map(([y,z,lower,upper,nearest])=>{
  const actual=validRadius(edges,y,z,flat);
  if(nearest)assert.equal(actual.nearest,nearest);
  assert(actual.radius>=lower&&actual.radius<upper);
  const test=excluded(edges,sign(y),sign(z),upper,flat);
  assert(test.blocked,'Resolution or geometry changed at '+row.id);
  return {y,z,nearest:actual.nearest,lower,upper,witnessRadius:actual.radius,boxes:test.boxes,depth:test.depth};
 });
 const sectors=bounds(limits,false),flatSectors=bounds(flatLimits,true);
 // This small shift intersects a real CT straight body even with flat ends.
 const t=edges.find(t=>t.name==='CT3-2'&&t.e===0&&t.L>450);
 assert(t&&inside(t,199.815,198.395,25,true));
 assert(abs(sqrt(rect2(t,199.815,198.395,0))-25+.0088212409)<guard);
 return {id:row.id,height:row.lengthMm,phases,sectors,flatSectors};
});
assert.equal(checks.length,18);
assert.equal(new Set(checks.map(c=>c.id)).size,18);
assert.equal(checks.flatMap(c=>c.sectors).length,72);
// Removing the beams opens a larger passage. The flat-cut model must
// not reject the radius that was excluded only under rounded ends.
assert(!excluded(common,1,1,26.42).blocked);
assert(!excluded(common,-1,-1,50.80).blocked);
assert(!excluded(common,-1,-1,50.80,true).blocked);
const sample=edge('tail',[.02,.05],[.08,.05],.020);
assert(inside(sample,95,50,10,false)&&!inside(sample,95,50,10,true));
assert(!inside(sample,50,70,10,true)&&!inside(sample,50,70,10,false));
const arc=edge('test',[.021,.002],[.021,.010],.0127,.05);
assert(abs(validRadius([arc],50,50).radius-(sqrt(29**2+40**2)-6.4-guard))<guard);
assert(validRadius(common,0,0).radius<0);
assert(checks.every(t=>t.sectors[0].upper<26.5&&t.flatSectors[0].lower>26.5));
assertDetail37(report);
assert.equal(frameHash(model),source);
const result={schema:'rc37-vertical-space-v1',source,schedule,unit:'mm',axes:['local y','local z'],
 squareHalfWidth:half,startsSecond:starts,nominalGeometryOnly:true,verifiedPlacement:false,
 engineeringQualification:'NOT_ESTABLISHED',designTransferAllowed:false,fabricationApproved:false,
 spacingFailures:18,compactionWaiver:false,checks};
if(process.argv[2]==='--json')console.log(JSON.stringify(result,null,2));
else console.log('RC37 vertical space: 18 panels, 72 sectors, both end models. Spacing screen NG 18, no waiver.');
