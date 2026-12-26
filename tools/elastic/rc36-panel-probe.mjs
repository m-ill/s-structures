// Independent obstruction proof for the unadopted 39-level trial.
// No optimizer, station grid, assumed CT contribution or model edit.
import assert from 'node:assert/strict';
import {trialOptions36} from '../../src/design/rc31/rc36Model.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {panelPaths36} from '../../src/design/rc31/rc36TiePanels.js';
import {rc34DetailHook} from '../../src/design/rc31/rc34DetailHook.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
import {crossTieGeometry} from '../../src/design/rc/crossTieGeometry.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {kdsJointHoopQuantity} from '../../src/design/connection/kdsJointHoopQuantity.js';

assert.deepEqual(process.argv.slice(2),['--check'],'rc36-panel-probe.mjs --check');
const ODD='8694d04240d349e6e6075676598d1a5fc95f1f77851a2ee270a97e69fa809c41';
const model=createRc31Model({...trialOptions36(),columnHoop:13,closureSeparation:.0152});
assert.equal(frameHash(model),ODD);
const {min,max,abs,hypot,sqrt,cos,sin,PI}=Math;
const close=(x,y,tol=1e-8)=>assert.ok(Number.isFinite(x)&&abs(x-y)<tol,x+' vs '+y);
const mm=x=>x*1000,round=x=>Number(x.toFixed(6));
const member=id=>model.designDetails.reinforcement.find(b=>b.memberId===id);
const d=member('C201'),db=mm(d.stirrups.diameter),area=d.stirrups.area*1e6;
close(db,12.7);close(area,126.7);close(d.cover,.04);close(d.tieClosureSeparation,.0152);
assert.deepEqual(d.crossTieBarPairs,['2:7','3:8','4:9','11:12','13:14','15:16']);
const dimensions={B:.675,H:.675,length:.84};
const hoop=outerHoopClosure(d,dimensions);
assert.equal(hoop.status,'OK');
assert.equal(hoop.corner,'+y+z');
const flat=hoop.path.primitives.filter(p=>p.kind==='line'&&p.start[0]===0&&p.end[0]===0)
 .map(p=>[p.start.slice(1),p.end.slice(1)]);
assert.equal(flat.length,2);

// KDS 14 20 80 §4.5.4(1)②. No reduction for four-sided framing.
// This is a necessary area limit. Other requirements can only restrict it.
const hc=675-2*40-db;
const slope=max(.3*hc*40/500*((675/595)**2-1),.09*hc*40/500);
const cap=2*area/slope;
close(cap,60.44039918);
for(const delta of [-.001,.001]){
 const q=kdsJointHoopQuantity({B:.675,H:.675,cover:.04,diameter:.0127,spacing:(cap+delta)/1000,
  area:.0001267,longitudinalDiameter:.0191,fck:40,fy:500});
 assert.equal(q.directions.length,2);assert.equal(q.reductionApplied,false);
 for(const x of q.directions){
  close(x.requiredArea*1e6,slope*(cap+delta));close(x.providedArea*1e6,2*area);
  assert.equal(x.status,delta<0?'OK':'NG');
 }
}

// A witness pair of points on the finite segments gives an upper bound
// on the minimum separation. Re-evaluate the actual points from the
// returned parameters, so this proof never relies on an optimistic gap.
function distance([a,b],[c,d]){
 const {s,t}=segmentClosest(a,b,c,d);
 assert.ok(s>=0&&s<=1&&t>=0&&t<=1);
 return mm(hypot(...a.map((x,k)=>x+s*(b[k]-x)-c[k]-t*(d[k]-c[k]))));
}
function nearest(lines,targets){
 return min(...lines.flatMap(l=>targets.map(t=>distance(l,t))));
}

// Adjacent identical outer hoops collide either at a common straight
// body point or at the two analytic hook points below. This proof allows
// interleaving and does not require disjoint axial bounding boxes.
function point(arc,theta){
 assert.equal(arc.kind,'arc');assert.ok(theta>=0&&theta<=arc.sweep);
 return arc.center.map((v,k)=>v+arc.radius*(arc.u[k]*cos(theta)+arc.v[k]*sin(theta)));
}
const first=point(hoop.path.primitives[1],PI/2),last=point(hoop.path.primitives.at(-2),PI/4);
const shift=mm(first[0]-last[0]),xy=mm(hypot(first[1]-last[1],first[2]-last[2]));
// Shrink collision intervals by 0.05 mm in radius. No clearance rule
// or fabrication tolerance is relaxed by this strict overlap witness.
const radius=db-.05,reach=sqrt(radius**2-xy**2),pitchFloor=shift+reach;
assert.ok(shift-reach<radius&&pitchFloor>28.46);
close(shift,15.81977518);close(xy,.00302472);

// Keep all six CTs. CT2 and CT5 alone suffice for the contradiction.
// Test each central tie with both hook sides and both 135/90 phases.
// Their straight transverse bodies intersect. They also touch a flat
// outer side in projection at a true sampled point on the finite hook.
const templates=['left','right'].map(side=>crossTieGeometry({...d,
 crossTieHookSides:Array(6).fill(side),crossTiePlaneOffsets:[.0156,.0156,.0156,-.0156,-.0156,-.0156].map(String)},
 dimensions).pieces);
const families=[1,4].map(k=>templates.flatMap(list=>[0,1].map(phase=>{
 const t=rc34DetailHook(list[k],phase,{...dimensions,cover:.04});
 assert.deepEqual(t.bars,k===1?[3,8]:[13,14]);
 assert.deepEqual(t.hookAngles,phase?[90,135]:[135,90]);close(t.diameter,.0127);
 close(nearest(t.points.map(p=>[p,p]),flat),0);
 return t;
})));
for(const a of families[0])for(const b of families[1])close(distance(a.path.lines[1],b.path.lines[1]),0);

// All elevations are measured in the panel from its lower face. At
// each beam plane use only straight path pairs. Each pair of beam bars
// intersects a straight portion of both CTs in every hook orientation.
function beamPlanes(j){
 const detail=member(j.columnMemberId);
 assert.deepEqual(detail.bars,d.bars);assert.deepEqual(detail.crossTieBarPairs,d.crossTieBarPairs);
 close(detail.stirrups.diameter,d.stirrups.diameter);close(detail.cover,d.cover);
 assert.equal(detail.tieClosureCorner,d.tieClosureCorner);close(detail.tieClosureSeparation,.0152);
 const count=j.memberIds.filter(id=>id.startsWith('B')).length;
 assert.ok(count===2||count===3);
 close(j.jointWidth,.675);close(j.jointDepth,.675);
 const {beams}=panelPaths36(model,j,detail),z=b=>b.segments[0][0][2];
 const levels=[...new Set(beams.map(z))].sort((a,b)=>a-b);
 assert.equal(levels.length,11);
 return levels.map(h=>{
  const group=beams.filter(b=>z(b)===h);
  assert.equal(group.length,2);
  for(const b of group)close(mm(b.diameter),db);
  const lines=group.flatMap(b=>b.segments.map(s=>s.map(v=>v.slice(0,2))));
  for(const t of families.flat())close(nearest(t.path.lines,lines),0);
  const horizontal=nearest(flat,lines);
  assert.ok(horizontal<=6.35+1e-8);
  return {z:mm(h+j.jointPanelHeight/2),horizontal};
 });
}

function bound(j,planes,lo,hi){
 // If both CTs used the same sign, their crossing would collide.
 // The wider interval contains every independent pair of shifts with
 // magnitude <=23.5 mm that can clear the two flat outer faces.
 assert.ok(hi-lo<radius);
 const outer=min(...planes.map(p=>sqrt(radius**2-p.horizontal**2)));
 const ctInner=hi-radius,band=lo+radius;
 assert.ok(outer>ctInner);
 const [start,end]=[planes[0].z,planes.at(-1).z];
 const windows=planes.slice(1).map((p,k)=>p.z-planes[k].z-2*band);
 // One outer hoop at most between each adjacent forbidden band.
 assert.ok(min(...windows)>0&&max(...windows)<pitchFloor);
 const span=end-start+2*band,lower=span/planes.length;
 const h=mm(j.jointPanelHeight);
 // Even allowing an entire pitch to either face, a schedule whose
 // maximum spacing was smaller than lower would need a station before
 // the first band and another after the last. Ten internal windows
 // allow at most eleven gaps between those two bounding stations.
 assert.ok(start+band>lower&&h-end+band>lower&&lower>cap);
 return {node:j.nodeId,lower,maxWindow:max(...windows),band,
  minAreaDeficit:slope*lower-2*area};
}

const checks=model.designDetails.connections.map(j=>{
 const planes=beamPlanes(j);
 return [bound(j,planes,15.6,15.6),bound(j,planes,12.69,23.5)];
});
assert.equal(checks.length,18);assert.equal(new Set(checks.map(r=>r[0].node)).size,18);
assert.equal(frameHash(model),ODD);
function summary(i){
 const rows=checks.map(r=>r[i]);
 return {bandRadiusMm:round(rows[0].band),largestWindowMm:round(max(...rows.map(r=>r.maxWindow))),
  minDeficitMm2:round(min(...rows.map(r=>r.minAreaDeficit))),
  blocked:rows.filter(r=>r.lower>cap).length,
  pitchLowerBoundsMm:Object.fromEntries(rows.map(r=>[r.node,round(r.lower)]))};
}
const fixedOffset=summary(0),widened=summary(1);
assert.deepEqual([fixedOffset.blocked,widened.blocked],[18,18]);
close(fixedOffset.largestWindowMm,18.839733,1e-5);
close(widened.largestWindowMm,24.659733,1e-5);
close(fixedOffset.pitchLowerBoundsMm.N102,66.071136,1e-5);
close(widened.pitchLowerBoundsMm.N102,65.542046,1e-5);
console.log(JSON.stringify({schema:'rc36-panel-probe-v1',frameHash:ODD,
 status:'REVIEW_REQUIRED',designTransferAllowed:false,appliedToModel:false,fabricationApproved:false,
 beamPlanes:checks.length*11,closedAreaCapMm:round(cap),adjacentPitchFloorMm:round(pitchFloor),
 fixedOffset,independentOffsetsUpTo23_5:widened},null,2));
