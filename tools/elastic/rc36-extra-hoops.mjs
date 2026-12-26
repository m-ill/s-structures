// Add a D13 closed rectangular hoop between unchanged 39-trial levels.
// A nominal geometry study only. Extra hoops have no seismic credit.
// Separate, unadopted 39-level trial. The two frozen study frames and
// their reported 38-level schedules remain untouched.
import assert from 'node:assert/strict';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {trialOptions36,trialFrame36,RC36_HASH,RC36_D13_HASH} from '../../src/design/rc31/rc36Model.js';
import {seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {layouts36} from '../../src/design/rc31/rc36TieGeometry.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

import {panelPaths36} from '../../src/design/rc31/rc36TiePanels.js';
import {rc34DetailHook} from '../../src/design/rc31/rc34DetailHook.js';
import {crossTieGeometry} from '../../src/design/rc/crossTieGeometry.js';
import {kdsJointHoopQuantity} from '../../src/design/connection/kdsJointHoopQuantity.js';
assert.deepEqual(process.argv.slice(2),['--check'],'rc36-extra-hoops.mjs --check');
const {sqrt,sin,cos,PI}=Math;
const mm=x=>x*1000,round=x=>Number(x.toFixed(6));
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
const {geometry}=layouts36(input,members,()=>{},model,true);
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

const member=id=>detail(model,id);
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


import {closureHookContactCoverage} from '../../src/design/rc/closureHookContactCoverage.js';
import {spatialHoopSupportCoverage} from '../../src/design/rc/spatialHoopSupportCoverage.js';
import {spatialHoopLongitudinalPaths} from '../../src/design/rc/spatialHoopLongitudinalPaths.js';
import {stirrupDistribution} from '../../src/design/rc/stirrupDistribution.js';

const corners=['+y+z','+y-z','-y+z','-y-z'];
// Each of the 16 D19 bars traverses the panel as a straight line. The
// through-bar comparison is independent of the station and X reversal.
function longitudinal(corner){
 const length=.84,spacing=length/12;
 const bar={...d,tieClosureCorner:corner,stirrups:{...d.stirrups,spacing},tieFirstStart:spacing/2,tieFirstEnd:spacing/2};
 const closure=outerHoopClosure(bar,dimensions);
 assert.equal(closure.status,'OK');
 const p={...dimensions,hoops:{height:length},stirrupDistribution:stirrupDistribution(bar,length),
  outerHoop:{closureGeometry:closure},
  bars:bar.bars.map(b=>({points:[[0,b.y],[length,b.y]],segmentErrors:[0],cutLength:length}))};
 const contacts=closureHookContactCoverage(bar,p);
 closure.contactCoverage=contacts;
 const support=spatialHoopSupportCoverage(bar,p);
 const fit=spatialHoopLongitudinalPaths(bar,p);
 const row=fit.checks.filter(r=>r.status==='NG').map(r=>[r.bar,mm(r.centerlineUpperBound-r.requiredDistance)]);
 return {corner,contacts:contacts.status,common:contacts.commonBarIndices,support:support.status,fit:fit.status,collisions:row};
}
const fits=corners.map(longitudinal);
const layout={...d,crossTieHookSides:g.firstSides,crossTiePlaneOffsets:g.offsetsMm.map(x=>String(x/1000))};
const ties=[0,1].map(phase=>{
 const sides=g.firstSides.map(s=>phase?(s==='left'?'right':'left'):s);
 const template=crossTieGeometry({...layout,crossTieHookSides:sides},dimensions);
 assert.equal(template.pieces.length,6);
 return template.pieces.map((t,k)=>{
  close(t.planeOffset*1000,g.offsetsMm[k]);
  assert.equal(t.hookSide,sides[k]);
  const v=rc34DetailHook(t,phase,{...dimensions,cover:.04});
  assert.deepEqual(v.hookAngles,phase?[90,135]:[135,90]);
  return v;
 });
});
const orientations=corners.flatMap(corner=>[1,-1].map(sign=>{
 const h=outerHoopClosure({...d,tieClosureCorner:corner},dimensions);
 const flat=h.path.primitives.filter(p=>p.kind==='line'&&p.start[0]===0&&p.end[0]===0)
  .map(p=>[p.start.slice(1),p.end.slice(1)]);
 assert.equal(flat.length,2);
 for(const t of ties.flat())close(nearest(t.points.map(p=>[p,p]),flat),0);
 return {id:corner+(sign===1?'':'*'),corner,h,flat,sign};
}));

// Every witness is a pair of true, finite, three-dimensional points.
// Arc samples are only used to establish collisions. A seemingly clear
// slot is independently certified using 3-D chords and their sagitta.
function segments(mark,path,sign=1,offset=0){
 const rows=[],v=p=>[offset+sign*mm(p[0]),mm(p[1]),mm(p[2])];
 function add(a,b,primitive){
  rows.push({mark,primitive,a,b,ay:min(a[1],b[1]),by:max(a[1],b[1]),az:min(a[2],b[2]),bz:max(a[2],b[2])});
 }
 for(const [i,q] of path.primitives.entries()){
  if(q.kind==='line'){
   const a=v(q.start),b=v(q.end);
   add(a,b,i);add(a,a,i);add(b,b,i);
  }else{
   const n=Math.ceil(abs(q.sweep)/(PI/60));
   for(let k=0;k<=n;k++){
    const u=q.sweep*k/n;
    const p=v(q.center.map((x,j)=>x+q.radius*(q.u[j]*cos(u)+q.v[j]*sin(u))));
    add(p,p,i);
   }
  }
 }
 return rows;
}
function straightBar(b,h){
 const line=p=>[p[2]+h/2,p[0],p[1]];
 return segments(b.id,{primitives:b.segments.map(([a,c])=>({kind:'line',start:line(a),end:line(c)}))});
}
function mix(l,t){return l.a.map((x,i)=>x+(l.b[i]-x)*t);}
function bands(existing,added,R=db-.001){
 const out=[];
 for(const l of existing)for(const m of added){
  if(l.ay-m.by>=R||m.ay-l.by>=R||l.az-m.bz>=R||m.az-l.bz>=R)continue;
  const {s,t,distance}=segmentClosest(l.a.slice(1),l.b.slice(1),m.a.slice(1),m.b.slice(1));
  if(distance>=R)continue;
  assert.ok(s>=0&&s<=1&&t>=0&&t<=1);
  const a=mix(l,s),b=mix(m,t),centre=a[0]-b[0],xy=hypot(a[1]-b[1],a[2]-b[2]);
  close(xy,distance);
  const radius=sqrt(R*R-xy*xy);
  if(!Number.isFinite(radius))continue;
  out.push({x:centre-radius,y:centre+radius,mark:l.mark,xy,centre,a,b,oldPart:l.primitive,extraPart:m.primitive});
 }
 return out;
}
const outerSegments=segments('exterior',hoop.path);
const layers=ties.map(list=>outerSegments.concat(list.flatMap(t=>segments(t.mark,t.path,1,mm(t.planeOffset)))));
function anchor(forbidden){
 // Connected chain of actual overlaps containing the existing centre.
 // Keep witnesses bounding either end and confirm continuity separately.
 const near=forbidden.filter(s=>s.x<=0&&s.y>=0);
 assert.ok(near.length>0);
 let l=near[0],u=l;
 for(;;){
  let left=l,right=u;
  for(const t of forbidden)if(t.x<=u.y&&t.y>=l.x){
   if(t.x<left.x)left=t;if(t.y>right.y)right=t;
  }
  if(l===left&&u===right)break;
  l=left;u=right;
 }
 return {x:l.x,y:u.y,l,u};
}
for(const o of orientations){
 o.segments=segments(o.id,o.h.path,o.sign);
 o.anchors=layers.map(w=>anchor(bands(w,o.segments)));
 for(const a of o.anchors)assert.ok(a.x< -28.29&&a.y>28.29);
}
function options(j,i,pair,o){
 const p=g.panels.find(t=>t.id===j.nodeId),phase=(p.firstPhase+i)%2;
 const low=o.anchors[phase],high=o.anchors[1-phase],a=p.levelsMm[i],b=p.levelsMm[i+1];
 const beam=anchorAt(pair[0].segments[0][0][2]*1000+500*j.jointPanelHeight,pair,o,j);
 const l=a+low.y,u=b+high.x;
 const remaining=[[l,min(u,beam.x)],[max(l,beam.y),u]].filter(([x,y])=>y>x);
 return {a,b,pitch:b-a,phase,low,high,beam,l,u,remaining};
}
function anchorAt(y,pair,o,j){
 const band=bands(pair.flatMap(b=>straightBar(b,j.jointPanelHeight)),o.segments);
 const a=anchor(band.map(t=>({...t,x:t.x-y,y:t.y-y})));
 return {x:a.x+y,y:a.y+y,l:a.l,u:a.u};
}
const rows=[];
for(const j of model.designDetails.connections){
 const panel=g.panels.find(t=>t.id===j.nodeId);
 const {beams}=panelPaths36(model,j,member(j.columnMemberId));
 assert.equal(beams.length,22);
 const z=b=>mm(b.segments[0][0][2]+j.jointPanelHeight/2),levels=[...new Set(beams.map(z))].sort((a,b)=>a-b);
 assert.equal(levels.length,11);
 for(const [i,elevation] of levels.entries()){
  const pair=beams.filter(b=>z(b)===elevation);
  assert.equal(pair.length,2);
  for(const b of pair)close(mm(b.diameter),db);
  const placements=orientations.map(o=>options(j,i,pair,o));
  rows.push({j,panel,beams,i,elevation,pair,placements});
 }
}


// Main-layer windows apply even if the retained 12 full levels move.
// Both transverse tie families block every beam plane at horizontal
// crossing points. The central residual width is covered by a flat side.
const spare=15.6+radius;
close(spare,28.25);
for(const r of rows){
 const lines=r.pair.flatMap(b=>b.segments.map(s=>s.map(p=>p.slice(0,2))));
 for(const group of ties)for(const k of [1,4])close(nearest(group[k].path.lines,lines),0);
 const lateral=nearest(flat,lines);
 assert.ok(sqrt(radius**2-lateral**2)>15.6-radius);
}

function floating(node,indices,revPhase=false,agg=false){
 const panelRows=rows.filter(r=>r.j.nodeId===node),z=panelRows.map(r=>r.elevation),h=mm(panelRows[0].j.jointPanelHeight);
 const windows=Array.from({length:12},(_,k)=>[k?z[k-1]+28.25:21.95,k===11?h-21.95:z[k]-28.25]);
 assert.ok(windows.every(([l,u])=>l<=u&&u-l<pitchFloor));
 let reachable=[windows[0]], added=[],records=[];
 for(const [i,r] of panelRows.entries()){
  const [L,U]=windows[i+1],start=reachable,passed=start.map(([l,u])=>[L,min(U,u+cap)]).filter(([a,b])=>a<=b);
  const loose=[];
  for(const [l,u]of start)for(const k of indices){
   const a=r.placements[k],o=orientations[k],phase=revPhase?1-a.phase:a.phase;
   const from=max(o.anchors[phase].y,agg?12.7+80/3:0);
   const until=max(-o.anchors[1-phase].x,agg?12.7+80/3:0);
   let first=l+from;
   if(first>a.beam.x&&first<a.beam.y)first=a.beam.y;
   const lower=max(L,first+until);
   if(lower<=U)loose.push([lower,U]);
  }
  if(loose.length)added.push(i+1);
  const all=[...passed,...loose].sort((a,b)=>a[0]-b[0]);
  reachable=[];
  for(const pair of all){
   if(!reachable.length||pair[0]>reachable.at(-1)[1])reachable.push(pair.slice());
   else reachable.at(-1)[1]=max(reachable.at(-1)[1],pair[1]);
  }
  records.push({i:i+1,w:windows[i+1].map(round),from:start.map(u=>u.map(round)),into:reachable.map(u=>u.map(round)),extra:!!loose.length});
  if(!reachable.length)return {failed:i+1,added,records};
 }
 return {failed:null,added,records};
}

// Independent lower and upper limits at one candidate station. The
// nearest exact arcs lie within the sum of the two chord sagittae.
function mesh(mark,parts,sign,offset){
 const path=bentBarPath3d(parts,{maxAngle:PI/120});
 assert.equal(path.status,'OK');
 const pts=path.points.map(([x,y,z])=>[sign*mm(x)+offset,mm(y),mm(z)]);
 return {mark,pts,err:path.segmentErrors.map(mm)};
}
const cage=ties.map(group=>[mesh('outer',hoop.path.primitives,1,0),
 ...group.map(t=>mesh(t.mark,t.path.primitives,1,mm(t.planeOffset)))]);
function bounds(target,source,delta,prior=Infinity){
 let lower=prior,upper=Infinity;
 const pts=source.pts.map(([x,y,z])=>[x+delta,y,z]);
 for(let k=0;k<source.err.length;k++){
  const a=pts[k],b=pts[k+1],sz=source.err[k];
  for(let j=0;j<target.err.length;j++){
   const u=target.pts[j],v=target.pts[j+1],err=sz+target.err[j];
   const bound=min(upper,lower)+db+err;
   const separate=i=>max(min(a[i],b[i])-max(u[i],v[i]),min(u[i],v[i])-max(a[i],b[i]));
   if(separate(0)>bound||separate(1)>bound||separate(2)>bound)continue;
   const gap=segmentClosest(a,b,u,v).distance-db;
   lower=min(lower,gap-err);upper=min(upper,gap+err);
  }
 }
 return {lower,upper};
}
function certify(r,k){
 const o=orientations[k],t=r.placements[k];
 assert.equal(t.remaining.length,1);
 const [L,U]=t.remaining[0],station=(L+U)/2;
 const h=r.j.jointPanelHeight;
 const target=mesh(o.id,o.h.path.primitives,o.sign,0);
 const candidates=[];
 for(const [i,level] of r.panel.levelsMm.entries())for(const other of cage[(i+r.panel.firstPhase)%2]){
  if(i===r.i||i===r.i+1)candidates.push({target:other.mark+'-'+(i+1),...bounds(target,other,level-station)});
  else assert.ok(abs(level-station)-15.6-8.1-db>26.67);
 }
 for(const b of r.beams){
  const x=mm(b.segments[0][0][2]+h/2);
  for(const seg of b.segments){
   const wire={pts:seg.map(([y,z,v])=>[mm(v+h/2),mm(y),mm(z)]),err:[0]};
   candidates.push({target:b.id,...bounds(target,wire,-station)});
  }
 }
 const sorted=candidates.sort((a,b)=>a.lower-b.lower);
 return {node:r.j.nodeId,i:r.i+1,x:station,window:U-L,critical:sorted.slice(0,2),
  parallelClearMm:min(t.b-station,station-t.a)-db};
}
const samples=rows.filter(r=>r.placements[1].remaining.length).map(r=>certify(r,1));

assert.deepEqual(fits.map(v=>v.fit),['OK','NG','NG','NG']);
assert.deepEqual(fits[0].common,[10]);
assert.ok(fits.slice(1).every(v=>v.contacts!=='OK'&&v.support!=='OK'));
assert.equal(rows.length,198);
assert.ok(g.interfaces.every(r=>r.alternating&&r.pitchMm<cap));
assert.ok(rows.every(r=>r.placements[0].pitch>cap&&r.placements[0].pitch<2*cap));
const fixed=rows.map(r=>r.placements[0]),available=(r,k)=>r.placements[k].remaining.length>0;
const missing=rows.filter(r=>!available(r,0));
const anchorOnly=fixed.filter(t=>t.l>=t.u);
assert.equal(anchorOnly.length,96);
assert.equal(missing.length,198);
const collisionSummary=orientations.map((o,k)=>{
 const candidates=rows.filter(r=>available(r,k));
 return {corner:o.id,blocked:rows.length-candidates.length,slotsNotExcluded:candidates.length};
});
assert.deepEqual(collisionSummary.map(s=>s.slotsNotExcluded),[0,9,0,7,0,2,0,9]);
const all8=rows.filter(r=>r.placements.every(t=>!t.remaining.length));
assert.equal(all8.length,180);
assert.equal(samples.length,9);
for(const t of samples){
 assert.ok(t.i===11&&t.critical[0].lower>0&&t.parallelClearMm<80/3&&t.window<.37);
}
const aggregate=rows.filter(r=>r.placements[0].pitch<2*(db+80/3));
assert.equal(aggregate.length,192);
// Every physically possible +y+z inverted station is too close
// to the last level even at its most generous lower boundary.
const edgeMax=max(...rows.flatMap(r=>r.placements[1].remaining.map(([l])=>r.placements[1].b-l-db)));
assert.ok(edgeMax<80/3);
const grossAdditional=g.panels.reduce((n,p)=>n+p.minimumClosedLevels-p.count,0);
assert.equal(grossAdditional,36);
const faces=[[1,5],[6,10],[1,6],[5,10]].map(([i,j])=>{
 const a=d.bars[i-1],b=d.bars[j-1];
 return mm(hypot(a.y-b.y,a.z-b.z))-19.1;
});
assert.ok(min(...faces)>520);
const floatSummary=([name,list,aggregate])=>{
 const check=g.panels.map(p=>[false,true].map(reverse=>floating(p.id,list,reverse,aggregate).failed));
 return {scenario:name,blocked:[0,1].map(k=>check.filter(pair=>pair[k]).length),
  bothPhases:g.panels.filter((p,i)=>check[i].every(n=>n!==null)).map(p=>p.id)};
};
const sets=[['same',[0],false],['plus-inversion',[0,1],false],
 ['expanded-sensitivity',orientations.map((t,k)=>k),false],['same-flat-clearance',[0,1],true]];
const moved=sets.map(floatSummary);
assert.deepEqual(moved.map(m=>m.blocked),[[18,18],[14,15],[6,10],[18,18]]);
const example=(node,i,k)=>{
 const r=rows.find(r=>r.j.nodeId===node&&r.i===i-1),a=r.placements[k];
 return {node,i,corner:orientations[k].id,beamLevel:r.elevation,
  existing:[a.a,a.b],limits:[a.l,a.u],beamBlock:[a.beam.x,a.beam.y],remaining:a.remaining,
  lowerMark:a.low.u.mark,upperMark:a.high.l.mark,beamWitness:[a.beam.l.mark,a.beam.u.mark]};
};
assert.equal(frameHash(model),ODD);
console.log(JSON.stringify({
 schema:'rc36-outer-only-infill-pilot-v1',frameHash:ODD,scheduleHash:SCHEDULE,baseLevels:g.levels,baseHooks:g.hookContacts,
 jointAssembly:'NG',status:'REVIEW_REQUIRED',fabricationApproved:false,designTransferAllowed:false,appliedToModel:false,
 crossTieShearCredit:0,crossTieConfinementCredit:0,areaPerAxis:2*area,slope,cap,halfCap:cap/2,
 grossAdditional,fixedAdditional:rows.length,fixedExtraLengthM:rows.length*hoop.geometricCutLength,
 fixedExtraMassKg:rows.length*hoop.geometricCutLength*d.stirrups.unitMassKgPerM,
 minPitch:min(...fixed.map(t=>t.pitch)),maxPitch:max(...fixed.map(t=>t.pitch)),
 fixedAnchorOnly:anchorOnly.length,fixedWithBeam:missing.length-anchorOnly.length,
 fixedAnchorRanges:orientations[0].anchors.map(t=>[t.x,t.y]),
 maxPermittedParallelGapOfFlipped:edgeMax,straightFail:aggregate.length,minCornerUnsupportedMm:min(...faces),
 fourCornerFit:fits,failAcrossEight:all8.length,collisionSummary,
 extraSlotsCounterexamples:[example('N100',1,0),example('N101',6,0),example('N100',11,1)],
 flippedChecks:samples,moved,relaxedExample:floating('N101',sets[2][1]).records,
 panelCounts:g.panels.map(p=>({id:p.id,firstPhase:p.firstPhase,remaining:rows.filter(r=>r.j.nodeId===p.id&&available(r,1)).length})),
 ruleReview:'ADDITIONAL_HOOPS_WITHOUT_MATCHING_CT_PITCH_UNQUALIFIED'
},null,2));
