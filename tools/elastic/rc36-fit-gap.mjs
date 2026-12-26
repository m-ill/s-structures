// Independent geometric upper bound for the ALT3 FIT36 panel layout.
// The near-limit example is an unadopted nominal clearance sensitivity.
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {panelPaths36,panelLevels36,panelClearance36} from '../../src/design/rc31/rc36TiePanels.js';
import assert from 'node:assert/strict';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {auditHooks36} from '../../src/design/rc31/rc36TieHooks.js';

assert.deepEqual(process.argv.slice(2),['--check'],'rc36-fit-gap.mjs --check');
import {frameD13,fit36,sourceHash as originalHash,d13Hash,fitHash,layer1} from './rc36-fit-model.mjs';
const source=alternative36('ALT3'),alt=frameD13();
const members=seismicMembers(source),steel=(m,id)=>m.designDetails.reinforcement.find(d=>d.memberId===id);
const {abs,min,max,ceil}=Math;
const close=(a,b,tol=1e-7)=>assert.ok(Number.isFinite(a)&&abs(a-b)<tol,a+' vs '+b);
const cols=[...members.values()].filter(m=>m.column);

assert.equal(frameHash(source),originalHash);assert.equal(frameHash(alt),d13Hash);
const create=detailCages();
const sides=['right','right','right','left','left','left'];
const planes=mm=>[1,1,1,-1,-1,-1].map(v=>mm*v/1000);
const floor=j=>Number(j.nodeId[1]);

const model=fit36(alt),frame=frameHash(model);
assert.equal(frame,fitHash);
const panels=model.designDetails.connections.map(j=>{
 const d=steel(model,j.columnMemberId);
 const links=panelPaths36(model,j,d);
 const levels=floor(j)===1?layer1.map(x=>x/1000):panelLevels36('D13',j.jointPanelHeight,links.beams);
 return {j,d,links,levels};
});
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {crossTieGeometry} from '../../src/design/rc/crossTieGeometry.js';
import {rc34DetailHook} from '../../src/design/rc31/rc34DetailHook.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
const mm=x=>1000*x,{hypot,sqrt,PI}=Math;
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

// A CT at a fixed elevation has a straight centre line and two hooks.
// Evaluate both body sides and both 90/135 sequences independently.
// An offset translates this entire shape and leaves its plan unchanged.
const d=steel(model,'C100'),db=mm(d.stirrups.diameter);
close(db,12.7);close(mm(d.cover),40);close(mm(d.tieBendInsideRadius),25.4);
const dimensions={B:.675,H:.675,length:.650,cover:.040};
const groups=[1,4].map(k=>['left','right'].flatMap(side=>{
 const template=crossTieGeometry({...d,crossTieHookSides:Array(6).fill(side),crossTiePlaneOffsets:planes(14).map(String)},dimensions);
 return [0,1].map(phase=>{
  const t=rc34DetailHook(template.pieces[k],phase,dimensions);
  assert.deepEqual(t.bars,k===1?[3,8]:[13,14]);
  assert.deepEqual(t.hookAngles,phase?[90,135]:[135,90]);
  close(t.diameter*1000,db);return t;
 });
}));
for(const a of groups[0])for(const b of groups[1])close(distance(a.path.lines[1],b.path.lines[1]),0);
const corners=['+y+z','+y-z','-y+z','-y-z'];
const flatSides=corners.map(corner=>{
 const W=(.675-db/1000)/2-d.cover,inner=W-d.tieBendInsideRadius-db/2000;
 const sy=corner[0]==='+'?1:-1,sz=corner[2]==='+'?1:-1;
 // The two legs opposite the closure remain at zero axial offset.
 // Body bends terminate at right-angle vertices even when the two
 // legs running toward the closure have a nonzero longitudinal slope.
 const flat=[[[ -sy*W,sz*inner],[-sy*W,-sz*inner]],[[-sy*inner,-sz*W],[sy*inner,-sz*W]]];
 for(const sep of [.0152,.016,.020,.024]){
  const h=outerHoopClosure({...d,tieClosureCorner:corner,tieClosureSeparation:sep},dimensions);
  const ref=h.path.primitives.filter(p=>p.kind==='line'&&p.start[0]===0&&p.end[0]===0);
  assert.equal(ref.length,2);
  for(const [i,t] of ref.entries())for(const [j,p] of [t.start,t.end].entries()){
   close(p[1],flat[i][j][0],1e-12);close(p[2],flat[i][j][1],1e-12);
  }
 }
 for(const t of groups.flat())assert.ok(nearest(t.points.map(p=>[p,p]),flat)<1e-7);
 return flat;
});
const targets=[424,465,521.349638528845];
const critical=panels.filter(v=>floor(v.j)===1).map(({j,d:column,links})=>{
 assert.deepEqual(column.bars,d.bars);assert.deepEqual(column.crossTieBarPairs,d.crossTieBarPairs);
 close(mm(j.jointPanelHeight),650);
 const h=b=>mm(b.segments[0][0][2]+j.jointPanelHeight/2);
 const levels=targets.map(goal=>{
  const pair=links.beams.filter(b=>abs(h(b)-goal)<1e-7);
  assert.equal(pair.length,2);
  for(const b of pair)close(mm(b.diameter),db);
  const lines=pair.flatMap(b=>b.segments.map(s=>s.map(p=>p.slice(0,2))));
  const ct=max(...groups.flat().map(t=>nearest(t.path.lines,lines)));
  const outer=max(...flatSides.map(f=>nearest(f,lines)));
  assert.ok(ct<1e-7&&outer<=6.35+1e-7);
  return {height:h(pair[0]),ids:pair.map(b=>b.id),ct,outer};
 });
 return {node:j.nodeId,levels};
});
assert.equal(critical.length,6);

// A matched CT interval equals the corresponding hoop interval at every
// adjacent level. Therefore q(next)-q(previous)=0 along that CT series.
// The FIT36 cage keeps each layer within the column's clear region and
// limits each end station to half the smallest local pitch. In a column
// with n levels and length L each end distance is <= L/(2n-1), even
// if the other end is left free. Check a much larger offset range below.
const counts=[56,38,38];
const colLimits=cols.map(c=>mm(c.clear)/(2*counts[Number(c.id[1])-1]-1)-db/2);
const independentMax=26.5,upperPitch=6*mm(d.bars[0].diameter);
assert.equal(colLimits.length,18);
close(max(...colLimits),23.91666667);
assert.ok(max(...colLimits)<independentMax);
close(upperPitch,114.6);
function obstacle(gap){
 // Deliberately undershoot the requested centre distance by 0.0000001
 // mm, larger than the error from a measured 0.0000001 mm lateral gap.
 const reach=db+gap,guard=reach-1e-7,R=2*guard;
 assert.ok(hypot(guard,1e-7)<reach);
 // Both central CTs touch the hoop's flat faces in plan. Each CT
 // needs an absolute offset >=guard. If their signs were the same
 // their crossing would be closer than guard.
 assert.ok(independentMax-guard<guard);
 const rows=critical.map(({node,levels})=>{
  const bands=levels.map(({height,outer})=>{
   // A CT on each side blocks the two outer portions, and the direct
   // hoop-beam clash covers the possible centre hole for all offsets.
   const inner=sqrt(guard*guard-outer*outer);
   assert.ok(inner>independentMax-guard);
   return [height-R,height+R];
  });
  for(let i=1;i<bands.length;i++)assert.ok(bands[i-1][1]>bands[i][0]);
  const lo=bands[0][0],hi=bands.at(-1)[1];
  // Even full-pitch end allowances cannot place every hoop on only
  // one side. Bracketing the band needs at least its entire span.
  assert.ok(hi>upperPitch&&650-lo>upperPitch&&hi-lo>upperPitch);
  return {node,lo,hi,span:hi-lo};
 });
 for(const r of rows)for(const k of ['lo','hi','span'])close(r[k],rows[0][k]);
 return {gap,blocked:rows.length,forbiddenFromMm:rows[0].lo,forbiddenToMm:rows[0].hi,
  spanMm:rows[0].span,overPitchMm:rows[0].span-upperPitch};
}
const target=obstacle(2),upper=obstacle(1.387410);
close(target.spanMm,156.14963813);close(upper.spanMm,153.69927813);

// A near-limit witness is not a fabrication tolerance. Keep all 984
// layers and adjust only four elevations per first-floor panel and
// the common pair of offsets. The 16 mm separation stays unchanged.
const candidate=[28,101.5,200.75,298.25,395.75,493.1748,551.5,622];
const angleLevels=[14,14.0874];
function mesh(mark,parts,sign,offset){
 const path=bentBarPath3d(parts,{maxAngle:PI/480});
 assert.equal(path.status,'OK');
 const pts=path.points.map(([x,y,z])=>[sign*mm(x)+offset,mm(y),mm(z)]);
 return {mark,pts,err:path.segmentErrors.map(mm)};
}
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

let hoopShape,ctShape;
function check(q){
 const {p,detail}=create({...d,crossTieHookSides:sides},{...dimensions,count:8,offsets:planes(q)});
 assert.equal(detail.status,'OK');
 const c=p.outerHoop.closureGeometry;
 hoopShape=c.path.primitives;ctShape=p.crossTies.pieces;
 const other=mesh('outer',c.path.primitives,1,0);
 const refined=p.crossTies.pieces.map(t=>{
  const target=mesh(t.mark,t.path.primitives,1,mm(t.planeOffset));
  return {mark:t.mark,...bounds(other,target,0)};
 });
 return {coarse:mm(detail.hoopCrossTieClearanceLowerBound),refined:refined.sort((a,b)=>a.lower-b.lower).slice(0,2)};
}
const grids=['00','01','02','10','11','12'];
function verify(q){
 const first=q===14?layer1:candidate;
 const sameLayer=check(q);
 const levels=[],checks=[];
 for(const grid of grids){
  let phase=0;
  for(const k of [1,2,3]){
   const bar=steel(model,'C'+k+grid);
   const {j,links,levels:reference}=panels.find(r=>r.j.nodeId==='N'+k+grid);
   assert.deepEqual(bar.bars,d.bars);assert.deepEqual(bar.crossTieBarPairs,d.crossTieBarPairs);
   assert.equal(bar.tieClosureCorner,'+y+z');close(mm(bar.tieClosureSeparation),16);
   const c=cols.find(t=>t.id===bar.memberId);
   for(const panel of [false,true]){
    const length=panel?j.jointPanelHeight:c.clear,count=panel?reference.length:counts[k-1];
    const {p,detail}=create({...bar,crossTieHookSides:sides},{...dimensions,length,count,offsets:planes(q)});
    assert.equal(phase,0);assert.equal(count%2,0);assert.equal(detail.status,'OK');
    const h=auditHooks36({...bar,crossTieHookSides:sides},p);
    assert.equal(detail.hookContacts,12*count);
    assert.ok(h.phases.flat().every(t=>t.creditedShearLegs===0));
    const closure=p.outerHoop.closureGeometry;
    assert.deepEqual(closure.path.primitives,hoopShape);
    for(const t of p.crossTies.pieces){
     const baseline=ctShape.find(z=>z.mark===t.mark);
     assert.deepEqual(t.path.primitives,baseline.path.primitives);
     close(mm(t.planeOffset),mm(baseline.planeOffset));
    }
    const contacts=p.crossTies.assembly.checks.filter(t=>t.kind==='cross-tie-pair'&&t.marks[0].at(-1)===t.marks[1].at(-1));
    assert.equal(contacts.length,30);
    assert.ok(min(h.outerHookGapMm,...contacts.map(t=>mm(t.centerlineLowerBound-t.requiredDistance)))>2);
    const local=panel?(k===1?first:reference.map(mm)):p.stirrupDistribution.positions.map(mm);
    const gaps=local.slice(1).map((v,i)=>v-local[i]);
    const a=local[0],b=mm(length)-local.at(-1);
    assert.ok(min(a,b)>q+db/2&&max(a,b)<=min(...gaps)/2+1e-8);
    assert.ok(local.length===count&&max(...gaps)<upperPitch);
    if(panel)checks.push(panelClearance36(links,p,j.nodeId,local.map(x=>x/1000),j.nodeId.endsWith('00'),phase));
    const before=levels.at(-1);
    if(before?.grid===grid)gaps.push(a+before.b);
    levels.push({grid,b,count,smallest:min(...gaps),largest:max(...gaps)});
    phase=(phase+count)%2;
   }
  }
 }
 const count=levels.reduce((s,r)=>s+r.count,0);
 const pairs=checks.reduce((s,v)=>s+v.pairs,0);
 assert.deepEqual([count,pairs],[984,29568]);
 const minPitch=min(...levels.map(r=>r.smallest)),largest=max(...levels.map(r=>r.largest));
 const adjacent=minPitch-2*q-db,beam=min(...checks.map(v=>v.witness.lowerMm));
 assert.ok(adjacent>2&&beam>1.29);
 const refined=min(...sameLayer.refined.map(r=>r.lower),beam);
 return {q,first,levels:count,comparisons:pairs,minPitch,largest,adjacent,beam,
  coarseMm:sameLayer.coarse,refinedLowerMm:refined,axialUpperMm:q-db};
}

const [base,trial]=angleLevels.map(verify);
close(base.coarseMm,1.23202081);close(base.refinedLowerMm,1.29982999);
close(trial.coarseMm,1.31942081);close(trial.refinedLowerMm,1.38722999);
assert.ok(trial.refinedLowerMm<upper.gap&&upper.gap-trial.refinedLowerMm<.0002);
assert.equal(frameHash(model),frame);assert.equal(frameHash(alt),d13Hash);
console.log(JSON.stringify({schema:'rc36-fit-gap-v1',frame,status:'REVIEW_REQUIRED',
 applied:false,fabricationApproved:false,designTransferAllowed:false,creditedCtShearLegs:0,
 creditedCtConfinementLegs:0,independentMaxMm:independentMax,matchedLimitMm:max(...colLimits),
 ceilingMm:upperPitch,firstFloorClusters:critical,target,upper,base,trial},null,2));
