// Nominal geometric alternative only. Do not change Books, stiffness,
// shear capacity, analysis loads or the governing design decision.
import assert from 'node:assert/strict';
import {stableHash} from '../../src/core/stableHash.js';
import {trial37,basis37,basisSame37,sameFrame37,J37,R35_D13} from '../../src/design/rc31/rc37Model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {layouts36} from '../../src/design/rc31/rc36TieGeometry.js';
import {panelPaths36} from '../../src/design/rc31/rc36TiePanels.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {closureHookContactCoverage} from '../../src/design/rc/closureHookContactCoverage.js';
import {spatialHoopSupportCoverage} from '../../src/design/rc/spatialHoopSupportCoverage.js';
import {spatialHoopLongitudinalPaths} from '../../src/design/rc/spatialHoopLongitudinalPaths.js';
import {spatialHoopSelfAssembly} from '../../src/design/rc/spatialHoopSelfAssembly.js';
import {filletBarPath3d} from '../../src/design/rc/filletBarPath3d.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
import {rebarCatalogProduct,getRebarProductCatalog} from '../../src/materials/rebarProductCatalog.js';

const same=process.argv.includes('--same');
assert.deepEqual(process.argv.slice(2),same?['--check','--same']:['--check'],'rc37-cages.mjs --check [--same]');
const {min,max,abs,hypot,PI}=Math,mm=x=>x*1000;
const close=(a,b)=>assert.ok(abs(a-b)<1e-7,a+' vs '+b);
const model=same?sameFrame37():trial37(),frame=frameHash(model);
const base=same?basisSame37():basis37();
assert.equal(frame,same?R35_D13:J37);
const columns=[...seismicMembers(base).values()].filter(r=>r.column);
const {geometry:[g]}=layouts36(base,columns,()=>{},model,true,{bodyFactor:3});
const detail=id=>model.designDetails.reinforcement.find(d=>d.memberId===id);
const d=detail('C100'),D10=rebarCatalogProduct({diameter:9.53}),db=D10.diameterMm;
const Q=13.2,peak=5.6,fall=6.15,tail=75,R=3.5*db;
const mid=mm(d.bars[3].z),depth=mm(d.bars[7].y)+9.55+db/2;
assert.equal(g.levels,1010);assert.equal(g.interfaces.length,30);
assert.deepEqual(g.offsetsMm,[15.6,15.6,15.6,-15.6,-15.6,-15.6]);
assert.deepEqual(g.panels.filter(r=>r.firstPhase===1).map(r=>r.id).sort(),['N201','N211','N301','N311']);
assert.ok(g.columns.filter(c=>c.count===39).map(c=>c.id).sort().join()==='C201,C211');
close(depth,289.565);close(mm(d.stirrups.diameter),12.7);
close(d.stirrups.area*1e6,126.7);close(D10.areaMm2,71.33);

// Each smaller one-piece loop replaces two adjacent CTs, with 135°
// hooks sharing a main bar. Sloped legs project slightly shorter near
// the closure. Locate the first bend centre for actual contact in 3-D.
function inner(axis){
 const lowFace=axis==='X'?mm(d.bars[2].z):0;
 const half=(mid-lowFace)/2+R;
 let delta=0;
 for(let i=0;i<8;i++){
  const span=2*depth-R+delta;
  delta=R*(1-span/hypot(span,peak));
 }
 const vertices=[[peak,depth-R+delta,half],[0,-depth,half],[0,-depth,-half],[-fall,depth,-half],[-fall,depth,half-R]];
 const body=filletBarPath3d(vertices.map(p=>p.map(x=>x/1000)),R/1000);
 assert.equal(body.status,'OK');
 const first=body.primitives[0],last=body.primitives.at(-1),angle=3*PI/4;
 assert.ok(body.primitives.filter(p=>p.kind==='arc').every(p=>p.sweep<=angle));
 const add=(a,b,f)=>a.map((v,i)=>v+b[i]*f);
 const rot=(a,b,t)=>a.map((x,k)=>x*Math.cos(t)+b[k]*Math.sin(t));
 const front=first.startTangent,end=last.endTangent,u=[0,0,1],v=[0,1,0];
 const A=add(first.start,u,-R/1000),B=add(last.end,v,-R/1000);
 const uf=rot(u,front,-angle),vf=rot(u,front,PI/2-angle);
 const P=add(A,uf,R/1000),T=add(B,rot(v,end,angle),R/1000);
 const p1=[{kind:'line',start:add(P,vf,-tail/1000),end:P},{kind:'arc',center:A,u:uf,v:vf,radius:R/1000,sweep:angle}];
 const p2=[{kind:'arc',center:B,u:v,v:end,radius:R/1000,sweep:angle},{kind:'line',start:T,end:add(T,rot(v,end,angle+PI/2),tail/1000)}];
 function map([x,y,z],point=true){
  const t=point?Q/1000-x:-x,s=z+(point?(mid+lowFace)/2000:0);
  return axis==='X'?[t,y,s]:[-t,s,y];
 }
 const convert=p=>p.kind==='line'?{kind:'line',start:map(p.start),end:map(p.end)}:
  {kind:'arc',center:map(p.center),u:map(p.u,false),v:map(p.v,false),radius:p.radius,sweep:p.sweep};
 const path=bentBarPath3d([...p1,...body.primitives,...p2].map(convert));
 const hooks=[p1,p2].map(set=>bentBarPath3d(set.map(convert)));
 assert.equal(path.status,'OK');
 const h={diameter:db/1000,path,hooks,status:'OK'};
 // Single-layer fixture for straight through-bars. Repetition and
 // transitions are checked separately from the true station lists.
 const dist={status:'OK',explicitEnds:true,count:1,first:.15,last:.15,spacing:.10,positions:[.15]};
 const p={length:.3,outerHoop:{closureGeometry:h},stirrupDistribution:dist,
  bars:d.bars.map(b=>({points:[[0,b.y],[.30,b.y]],segmentErrors:[0],cutLength:.30}))};
 const contact=closureHookContactCoverage(d,p),support=spatialHoopSupportCoverage(d,p);
 const fit=spatialHoopLongitudinalPaths(d,p),self=spatialHoopSelfAssembly(h,dist);
 for(const r of [contact,support,fit,self])assert.equal(r.status,'OK',axis+' '+r.reason);
 assert.deepEqual(contact.commonBarIndices,[axis==='X'?9:16]);
 const bars=support.supportedBarIndices;
 assert.deepEqual(bars,axis==='X'?[9,4,3,8]:[16,15,13,14]);
 for(const part of path.primitives.filter(p=>p.kind==='arc'))close(mm(part.radius)-db/2,3*db);
 for(const [i,k]of [[0,1],[-1,-2]]){
  close(mm(path.primitives.at(i).length),tail);close(path.primitives.at(k).sweep,angle);
 }
 const {min:lo,max:hi}=path.bounds;
 const cover=337.5-max(...lo.slice(1).map(v=>abs(mm(v))),...hi.slice(1).map(mm))-db/2;
 close(cover,43.17);assert.ok(tail>=max(6*db,75));
 return {axis,h,bars,cover,delta,selfGap:mm(self.sameStation.centerlineLowerBound)-db};
}

// Sum chord errors on both paths. Negative lower bounds never establish
// clearance. The upper bound is a witness and cannot replace the lower.
function wire(id,path,size){
 assert.equal(path.status,'OK');
 assert.ok(size>0&&path.segmentErrors.length===path.points.length-1&&path.points.length>=2);
 assert.ok(path.segmentErrors.every(v=>Number.isFinite(v)&&v>=0));
 const a=path.points.map(p=>p.map(mm));
 return {id,size,lines:path.segmentErrors.map((e,i)=>[a[i],a[i+1],mm(e)])};
}
function gap(a,b,x=0,upper=false){
 let low=Infinity;
 for(const [s,t,e]of a.lines)for(const [u,v,f]of b.lines){
  const r=(a.size+b.size)/2+(upper?-1:1)*(e+f);
  if(max(min(s[0],t[0])+x-max(u[0],v[0]),min(u[0],v[0])-x-max(s[0],t[0]))>=low+r)continue;
  const move=p=>x?[p[0]+x,p[1],p[2]]:p;
  low=min(low,segmentClosest(move(s),move(t),u,v).distance-r);
 }
 return low;
}
const rings=['X','Y'].map(inner);
const {p}=detailCages({bodyFactor:3})({...d,crossTieHookSides:g.firstSides},{B:.675,H:.675,length:.81,
 count:12,offsets:g.offsetsMm.map(v=>v/1000)});
const outer=p.outerHoop.closureGeometry;
const fixed=[wire('D13',outer.path,12.7),...rings.map(r=>wire(r.axis,r.h.path,db))];
const groups=[0,1].map(phase=>{
 const ties=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===phase&&['CT1','CT4'].includes(t.sourceMark));
 const contacts=[1,5,6,10,...rings.flatMap(r=>r.bars),...ties.flatMap(t=>t.bars)];
 assert.deepEqual(contacts.sort((a,b)=>a-b),Array.from({length:16},(_,i)=>i+1));
 return [...fixed,...ties.map(t=>{
  assert.deepEqual(t.hookAngles,phase?[90,135]:[135,90]);
  return wire(t.sourceMark,{status:'OK',points:t.points.map(p=>[t.planeOffset,...p]),
   segmentErrors:t.segmentErrors},mm(t.diameter));
 })];
});
const hookGap=min(...rings.map(r=>gap(...r.h.hooks.map(h=>wire('hook',h,db)))));
const sameLayer=min(...groups.flatMap(row=>row.flatMap((a,i)=>row.slice(i+1).map(b=>gap(a,b)))));
const extent=max(...rings.flatMap(({h})=>[mm(h.path.bounds.max[0]),-mm(h.path.bounds.min[0])]));
close(extent,19.35);
const edge=extent+db/2;
assert.ok(edge>15.6+12.7/2);
// Standalone positions, including both end stations. A planar shift
// moves the entire tier. Retain the original frame and column schedule.
const panels=g.panels.map(r=>{
 const levelsMm=r.levelsMm.slice();
 levelsMm[0]-=.5;levelsMm[10]-=.2;levelsMm[11]+=.5;

 const gaps=levelsMm.slice(1).map((x,i)=>x-levelsMm[i]);
 const firstMm=r.firstMm-.5,lastEdgeMm=r.lastEdgeMm-.5;
 return {...r,levelsMm,firstMm,lastEdgeMm,pitchMm:max(...gaps),minPitchMm:min(...gaps)};
});
const boundary=min(...g.interfaces.map(r=>{
 const row=g.panels.find(t=>t.id===r.node),col=g.columns.find(t=>t.id===r.member);
 assert.ok(r.alternating&&r.lowPhase+r.highPhase===1);
 assert.equal(r.lowPhase,r.below?col.lastPhase:row.lastPhase);
 assert.equal(r.highPhase,r.below?row.firstPhase:col.firstPhase);
 assert.ok((r.pitchMm-.5)*.09*582.3*40/500<253.4);
 return r.pitchMm-.5-edge-col.extentMm/2;
}));
// The outer line and D19 positions are unchanged. Each of the sixteen
// restraints was matched again above, including the two retained ties.
const supportAlongOuter=max(...g.panels.map(r=>r.supportedClearMm));
const hx=max(337.5-40-12.7/2-R,mid+R*2-mm(d.bars[2].z));
assert.ok(supportAlongOuter<150&&hx<350);
const core=675-80,hc=core-12.7;
const coeff=max(.3*hc*40/500*((675/core)**2-1),.09*hc*40/500);
const outerMm2=2*126.7,withInner=outerMm2+2*D10.areaMm2,limit=withInner/coeff;
const pitchLimitMm=min(675/4,6*19.1,min(150,max(100,100+(350-hx)/3)));
const pairs=[],barSets=new Map();
const rows=panels.flatMap(r=>{
 const j=model.designDetails.connections.find(j=>j.nodeId===r.id);
 const h=j.jointPanelHeight,c=detail(j.columnMemberId);
 close(r.levelsMm[0],r.firstMm);close(mm(h)-r.levelsMm.at(-1),r.lastEdgeMm);
 assert.equal(j.barProductGrade,'SD500S');
 for(const i of [0,3]){
  assert.equal(j.jointCrossTieHookSides[i],g.firstSides[r.firstPhase?3-i:i]);
  close(Number(j.jointCrossTiePlaneOffsets[i])*1000,g.offsetsMm[i]);
 }
 assert.deepEqual(c.bars,d.bars);assert.deepEqual(c.crossTieBarPairs,d.crossTieBarPairs);
 assert.ok(c.barProductGrade==='SD400S'&&c.stirrupProductGrade==='SD500S');
 assert.ok(!r.reductionApplied&&r.count===12&&r.beamCount<4&&r.minPitchMm>2*edge);
 const {beams}=panelPaths36(model,j,c);
 const arms=beams.map(b=>({id:b.id,size:mm(b.diameter),lines:b.segments.map(s=>
   [...s.map(([y,z,x])=>[mm(x+h/2),mm(y),mm(z)]),0])}));
 barSets.set(r.id,arms);
 let nearest=Infinity,witness;
 for(const [k,x]of r.levelsMm.entries())for(const a of groups[(k+r.firstPhase)%2])for(const b of arms){
  const clear=gap(a,b,x);
  if(clear<nearest){nearest=clear;witness=[k+1,a.id,b.id];}
 }
 const endPitch=2*(max(r.firstMm,r.lastEdgeMm)+extent);
 const pitch=max(endPitch,r.pitchMm);
 const demand=r.pitchMm*coeff;
 assert.ok(outerMm2<demand&&pitch<min(pitchLimitMm,limit)&&min(r.firstMm,r.lastEdgeMm)>edge);
 pairs.push({node:r.id,beamGapMm:nearest,witness});
 return rings.map(t=>({node:r.id,axis:t.axis,phase:r.firstPhase,pitchMm:r.pitchMm,
  endPitchScreenMm:endPitch,requiredMm2:demand,providedMm2:withInner,ratio:demand/withInner,
  qualified:false,beamGapMm:nearest,status:'REVIEW_REQUIRED'}));
});
const beamGap=min(...pairs.map(r=>r.beamGapMm));
const columnGap=min(...g.columns.flatMap(c=>[c.interLevelMm,c.layerGapMm]));
const panelGap=min(...panels.map(r=>r.minPitchMm-2*edge));
const clearance=min(sameLayer,hookGap,beamGap,boundary,columnGap,panelGap,...rings.map(r=>r.selfGap));
assert.ok(rows.length===36&&clearance>2);

// Counterexamples. No count of transverse area can waive a physical
// space limit. One pair of parallel sides already fails the aggregate
// screen, irrespective of smaller separations at the hook ends.
const available=337.5-mm(d.cover)-mm(d.bars[7].y+d.bars[7].diameter/2);
close(available,12.7);
function parallelGap(k){
 const axis=k+1;
 return mm(segmentClosest(...[outer,rings[k].h].flatMap(h=>{
 const side=h.path.primitives.find(r=>r.kind==='line'&&abs(r.start[axis]-h.path.bounds.min[axis])<1e-10&&
  abs(r.end[axis]-r.start[axis])<1e-10&&abs(r.start[0]-r.end[0])<1e-10);
 return [side.start,side.end];
})).distance)-(12.7+db)/2;
}
const parallel=parallelGap(0);close(parallelGap(1),parallel);
close(parallel,hypot(Q,291.15-depth)-(12.7+db)/2);
const aggregate=4*mm(d.aggregateMaxSize)/3;
const slots=panels.flatMap(r=>r.levelsMm.slice(1).map((x,i)=>x-r.levelsMm[i]));
const extraD13Blocked=slots.filter(s=>s<2*(12.7+aggregate)).length;
const slotWidth=2*Math.sqrt((aggregate+(12.7+db)/2)**2-(291.15-depth)**2);
const innerBlocked=slots.filter(s=>s<slotWidth).length;
assert.ok(slots.length===198&&slots.every(v=>v*coeff>outerMm2));
assert.equal(extraD13Blocked,180);assert.equal(innerBlocked,same?174:180);
// Test a translated cage in each interval still wide enough for one
// pair of parallel faces. A strict negative upper bound at the centre
// plus half the usable width covers the whole interval by translation.
function blocked(a,width,shift){
 const trials=[];
 for(const r of panels)for(const [i,hi]of r.levelsMm.slice(1).entries()){
  const lo=r.levelsMm[i],halfWidth=(hi-lo-width)/2;
  if(halfWidth<0)continue;
  const x=(lo+hi)/2-shift;
  const witness=barSets.get(r.id).map(b=>({bar:b.id,upperMm:gap(a,b,x,true)+halfWidth}))
   .sort((a,b)=>a.upperMm-b.upperMm)[0];
  trials.push({node:r.id,after:i+1,...witness});
 }
 const collisions=trials.filter(t=>t.upperMm<0);
 return {axis:a.id,trials:trials.length,collisions:collisions.length,leastOverlap:collisions.sort((a,b)=>b.upperMm-a.upperMm)[0]??null};
}
const moves=[blocked(fixed[0],2*(12.7+aggregate),0),blocked(fixed[1],slotWidth,Q),blocked(fixed[2],slotWidth,-Q)];
for(const [i,r]of moves.entries()){
 assert.equal(r.collisions,r.trials);
 assert.equal((i?innerBlocked:extraD13Blocked)+r.collisions,198);
 assert.ok(r.leastOverlap.upperMm< -2);
}
assert.ok(parallel>2&&parallel<aggregate&&clearance<3);
const worstEnd=max(...rows.map(r=>r.endPitchScreenMm));
const missing=rows.filter(r=>r.requiredMm2>outerMm2).length;
assert.equal(missing,36);
const ringKg=rings.reduce((s,t)=>s+t.h.path.centerlineLength*D10.unitMassKgPerM,0);
const removedKg=p.crossTies.pieces.filter(t=>!['CT1','CT4'].includes(t.sourceMark))
 .reduce((s,t)=>s+t.geometricLength*d.stirrups.unitMassKgPerM,0)/2;
const catalog=getRebarProductCatalog();
assert.ok(catalog.grades[d.stirrupProductGrade]===500&&catalog.grades[d.barProductGrade]===400);
const hash=stableHash({frame,Q,peak,fall,R,db,tail,offsets:g.offsetsMm,
 columns:g.columns.map(r=>[r.id,r.count,r.firstPhase,Number(r.pitchMm.toFixed(6))]),
 panels:panels.map(r=>[r.id,r.firstPhase,r.levelsMm]),contacts:rings.map(r=>r.bars),kept:['CT1','CT4']});

assert.equal(hash,same?'595366e556e29f26cd308969df7129278323dfea47c4b88893121ca6bf971913':
 'bab488cdcc84b8de8912666cbfdf42b115702ca6ff37706c01eea0247a5200ca');
close(clearance,2.03285272634);close(beamGap,same?2.14216026388:2.11914050725);
close(max(...rows.map(t=>t.requiredMm2)),same?343.78992:337.50108);
assert.equal(frameHash(model),frame);
console.log(JSON.stringify({
 schema:'rc37-cages-v2',frame,hash,status:'REVIEW_REQUIRED',fabricationApproved:false,
 appliedToModel:false,designTransferAllowed:false,qualifiedCtShearLegs:0,qualifiedCtConfinementLegs:0,
 additionalShearCreditKN:0,nominalAreaOnly:{axes:rows.length,baseShort:missing,withInnerShort:0,
  outerMm2,withInner,coeff,limit,pitchLimitMm,worstEnd,edgeRatio:worstEnd/limit},
 nominalGeometry:{levels:g.levels,panels:rows.length/2,interfaces:g.interfaces.length,
  stationsMm:[1,2,3].map(floor=>panels.find(r=>r.floor===floor).levelsMm),
  phaseOne:g.panels.filter(t=>t.firstPhase===1).map(t=>t.id),rings:rings.map(({axis,bars,cover,selfGap,delta})=>
   ({axis,bars,cover,selfGap,delta})),supportAlongOuter,hx,clearance,beamGap,hookGap,sameLayer,boundary,
  panelGap,columnGap,atOneMmEach:clearance-2,critical:pairs.sort((a,b)=>a.beamGapMm-b.beamGapMm)[0],
  panelMassChangeKg:216*(ringKg-removedKg)},
 aggregate:{screen:'NG',parallel,required:aggregate,extraD13Blocked,slotWidth,innerBlocked,moves,d16ShortMm:15.9-available},
 procurement:{longitudinal:d.barProductGrade,transverse:d.stirrupProductGrade,millTests:'NOT_CHECKED'},
 applicability:{mixedHoops:'NOT_CHECKED',seismicFixity:'NOT_CHECKED',placementException:'NOT_APPLIED'},
 holds:['PLACEMENT_AND_AGGREGATE','MIXED_DIAMETERS_AND_STAGGER','SEISMIC_ANCHORAGE','FIELD_TOLERANCE','WEIGHT_AND_REANALYSIS'],
 rows},null,2));
