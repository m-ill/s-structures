import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {prepareDetailGeometry} from '../../src/design/rc/preparedDetailGeometry.js';
import {evaluateRcJoint} from '../../src/design/connection/rcJoint.js';
import {jointTransverseLongitudinalAssembly} from '../../src/design/connection/jointTransverseLongitudinalAssembly.js';
import {detailCages,sectionAmount} from '../../src/design/rc31/rc34DetailCage.js';
import {panelWitness} from '../../src/design/rc31/rc34DetailGeometry.js';
import {rc34DetailReview} from '../../src/design/rc31/rc34DetailReview.js';
import {studyFrame,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {rectangularTieRequirements} from '../../src/design/rc/rectangularTieRequirements.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

// A geometry-only probe. Keep the frame input and the base schedule immutable.
// Dimensions in millimetres here and in the optional output. Metres in the kernel.
const [cmd,file,...extra]=process.argv.slice(2);
assert.ok(!extra.length&&((cmd==='--check'&&!file)||(cmd==='--csv'&&file?.endsWith('.csv'))));
const levels=[
 [32,102,170,237,304,371,438,505,573,641,709,778],
 [34,104,174,244,314,383,453,523,593,663,732,801],
 [35,105,175,245,315,385,455,525,595,665,735,805]
];
const offsets=[-18,-17,-19,19.5,19.5,19.5].map(v=>v/1000);
const {abs,min,max}=Math;
const eps=1e-10,margin=.002;
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const reference=read(new URL('../../verification/evidence/rc35/detail-R35.json',import.meta.url));
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-10,String(a)+' vs '+b);
const mm=x=>{assert.ok(Number.isFinite(x));return Number((1000*x).toFixed(8));};
const model=studyFrame('R35'),before=stableHash(model),frame=frameHash(model);
assert.equal(frame,RC35_FRAMES.R35);assert.equal(frame,reference.sourceHash);
const prepared=prepareDetailGeometry(model);
const baseline=rc34DetailReview(model,prepared),frozen=baseline.candidate;
assert.equal(baseline.status,'NOT_CHECKED');
assert.equal(frozen.scheduleHash,reference.candidate.scheduleHash);
assert.equal(frozen.status,'OK');assert.equal(frozen.appliedToModel,false);
assert.equal(stableHash([frame,frozen.schedule,frozen.shapes]),frozen.scheduleHash);
assert.equal(frozen.faces.length,42);
assert.ok(frozen.faces.every(f=>f.status==='OK'&&!f.projectionCrosses));
assert.equal(frozen.schedule.length,57);
const details=model.designDetails;
const map=(a,k)=>new Map(a.map(e=>[e[k],e]));
const members=map(model.members,'id'),bars=map(details.reinforcement,'memberId'),nodes=map(details.connections,'nodeId');
const geometries=new Map(),create=detailCages(),paths=new Map();
for(const j of nodes.values()){
 const g=prepared.connections[j.id+'@'+j.version],r=evaluateRcJoint(model,j,null,{preparedJoint:g});
 assert.equal(r['joint-anchorage'].status,'OK');
 assert.equal(r['joint-bar-congestion'].status,'OK');
 paths.set(j.nodeId,r['joint-bar-congestion']);
}
for(const d of details.reinforcement)geometries.set(d.memberId,prepared.reinforcement[d.id+'@'+d.version]);
const checks=Object.keys(frozen.schedule[0].detail.checks).sort();
assert.ok(checks.includes('outerCrossTie')&&checks.includes('crossTieContact')&&checks.includes('lateralSupport'));

// A same-phase cross section translates rigidly. The original periodic
// template is only used for its two shapes, material, contacts and lengths.
// It cannot determine the first/last, joint distances or inter-level pitch.
function spacing(zone,positions,d,p,m){
 const {id,kind,count}=zone,h=p.length,first=positions[0],last=positions.at(-1);
 const pitch=positions.slice(1).map((v,i)=>v-positions[i]);
 const small=min(...pitch),large=max(...pitch),ends=[first,h-last];
 assert.equal(positions.length,count);assert.ok(small>0&&count%2===0);
 assert.ok(ends.every(v=>v>=0&&2*v<=small+eps),'half pitch at '+id);
 assert.ok(large<=.070+eps,'comparison pitch at '+id);
 const {B,H}=p,{diameter}=d.stirrups;close(diameter,.00953);
 const dims=rectangularTieRequirements({B,H,bars:d.bars,diameter,spacing:large,
  firstStart:first,firstEnd:h-last,tail:d.tieHookTail,insideRadius:d.tieBendInsideRadius});
 assert.equal(dims.status,'OK');assert.ok(dims.checks.every(v=>v.ratio<=1+eps));
 // sectionAmount uses only spacing, count and the transverse topology.
 // Evaluate the largest actual gap, not the template's average pitch.
 const quantity=sectionAmount(model,m,d,{...p,stirrupDistribution:{spacing:large,count}});
 assert.ok(!quantity.qualifiedSeismicCredit&&quantity.nominalStatus==='OK'&&large<=quantity.maxPitch+eps);
 const outer=p.outerHoop.closureGeometry;
 close(outer.diameter,diameter);
 const bounds=outer.path.bounds;
 const delta=max(...outer.path.segmentErrors);
 assert.ok(bounds.min[0]-delta>=min(...offsets)&&bounds.max[0]+delta<=max(...offsets));
 assert.ok(quantity.directions.length===2&&quantity.directions.every(z=>z.legs===5));
 const low=min(bounds.min[0],...offsets)-diameter/2,high=max(bounds.max[0],...offsets)+diameter/2;
 const clear=[first+low,h-last-high],between=small+low-high;
 assert.ok(min(...clear)>margin&&between>margin,'overlap of level envelopes at '+id);
 // Same local cross-tie offsets for both hook phases and all 36 zones.
 let ties=0,total=count*outer.geometricCutLength;
 for(const phase of [0,1]){
  const pieces=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===phase);
  assert.equal(pieces.length,6);
  const seen=new Set();
  for(const t of pieces){
   const index=Number(t.sourceMark.slice(2))-1;
   assert.equal(t.sourceMark,'CT'+(index+1));seen.add(index);
   close(t.planeOffset,offsets[index]);close(t.diameter,diameter);
   assert.equal(t.distribution.count,count/2);
   assert.deepEqual(t.hookAngles,phase?[90,135]:[135,90]);
   ties+=count/2;total+=t.geometricLength*count/2;
  }
  assert.equal(seen.size,6);
 }
 assert.equal(ties,zone.proposed.ties);close(total,zone.proposed.length);
 assert.equal(p.crossTies.assembly.status,'OK');
 const pairs=p.crossTies.assembly.checks.filter(x=>x.kind==='cross-tie-pair'&&x.marks[0].at(-1)===x.marks[1].at(-1));
 assert.equal(pairs.length,30);
 const pair=min(...pairs.map(v=>v.centerlineLowerBound-v.requiredDistance));
 assert.ok(pair>margin);
 return {id,kind,positions,ends,clear,large,small,between,pair,pitchLimit:quantity.maxPitch,
  ratio:max(...quantity.directions.map(x=>x.ratio)),shape:zone.axes,firstSides:zone.firstHookSides,
  pairs:zone.pairs,origin:zone.origin,height:h,start:zone.start,end:zone.end};
}

function singleton(p,index,position) {
 const distribution={status:'OK',explicitEnds:true,count:1,first:position,last:position,
  positions:[position],spacing:p.stirrupDistribution.spacing};
 const pieces=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===index%2)
  .map(t=>({...t,sourceIndexOffset:index,distribution}));
 assert.equal(pieces.length,6);
 return {...p,stirrupDistribution:distribution,crossTies:{pieces}};
}


// Use only one real elevation at a time. A nonuniform row cannot be passed
// to a kernel that assumes equal pitch with an optional shortened last bay.

// An independent lower bound for every beam-bar / panel-transverse path
// pair. The closest horizontal and vertical projections may occur at
// different points. Their Euclidean combination can only understate the
// true chord distance. Deduct both chord errors and nominal radii.
function projectedGap(a,b,c,d){
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const point=(p,a,b)=>{
  const x=b[0]-a[0],y=b[1]-a[1],u=p[0]-a[0],v=p[1]-a[1];
  const t=x||y?min(1,max(0,(x*u+y*v)/(x*x+y*y))):0;
  return Math.hypot(u-x*t,v-y*t);
 };
 // Collinear segments may be disjoint. In that case zero is still a
 // conservative bound, but the endpoint projections give a tighter one.
 const x=cross(a,b,c),y=cross(a,b,d),s=cross(c,d,a),t=cross(c,d,b);
 if((x||y)&&(s||t)&&x*y<=0&&s*t<=0)return 0;
 return min(point(a,c,d),point(b,c,d),point(c,a,b),point(d,a,b));
}

function independent(p,g,idx,height){
 const h=p.outerHoop.closureGeometry;
 const shapes=[{...h.path,diameter:h.diameter},...p.crossTies.pieces.map(q=>({
  diameter:q.diameter,segmentErrors:q.segmentErrors,points:q.points.map(pt=>[q.planeOffset,...pt])}))];
 assert.equal(shapes.length,7);
 let lower=Infinity,n=0;
 for(const bar of g.barPaths.filter(q=>q.id.startsWith('B')))for(const path of shapes){
  n++;
  const radius=(bar.diameter+path.diameter)/2;
  assert.equal(path.points.length,path.segmentErrors.length+1);
  for(let i=1;i<path.points.length;i++){
   const a=path.points[i-1],b=path.points[i],err=path.segmentErrors[i-1];
   assert.ok(Number.isFinite(err)&&err>=0);
   const lo=height+min(a[0],b[0]),hi=height+max(a[0],b[0]);
   for(const [j,[c,d]]of bar.segments.entries()){
    const z=c[2]+p.length/2;
    const dz=max(0,z-hi,lo-z),cost=radius+err+bar.segmentErrors[j];
    if(dz-cost>lower)continue;
    const r=projectedGap(a.slice(1),b.slice(1),c,d);
    lower=min(lower,Math.hypot(dz,r)-cost);
   }
  }
 }
 assert.equal(n,154);assert.ok(Number.isFinite(lower)&&lower>margin,'projected clearance '+idx+' '+mm(lower));
 return lower;
}

function inspect(one,node,t,group){
 const run=jointTransverseLongitudinalAssembly(one,group);
 assert.equal(run.status,'OK');assert.equal(run.incomplete,false);
 assert.equal(run.checks.length,group.barPaths.length);
 const w=panelWitness(node,run);
 assert.ok(w&&w.lowerBound>margin&&w.upperBound>=w.lowerBound-eps,JSON.stringify(w));
 close(w.station,t);
 // Independently project the two straight segments of each floor's
 // controlling pair. The distance of parallel horizontal planes is exact
 // when the projected lines cross within the finite segments.
 const bar=group.barPaths.find(b=>b.id===w.bar);
 const piece=one.crossTies.pieces.find(q=>q.mark===w.mark);
 const plane=bar.segments[0][0][2]+one.length/2;
 if(piece&&piece.segmentErrors[w.segment]===0){
  const [c,d]=piece.points.slice(w.segment,w.segment+2);
  const crosses=bar.segments.some(([a,b])=>segmentClosest(a.slice(0,2),b.slice(0,2),c,d).distance<1e-12);
  if(crosses){
   const gap=abs(t+piece.planeOffset-plane)-(piece.diameter+bar.diameter)/2;
   close(gap,w.lowerBound);close(gap,w.upperBound);
   return {w,plane,offset:piece.planeOffset,radius:(piece.diameter+bar.diameter)/2};
  }
 }
 return {w};
}
function validateGroup(g){
 assert.equal(g.status,'OK');
 assert.equal(g.pathCoordinates,'column-local-y,z,x; metres from joint node');
 assert.equal(g.barPaths.length,38);assert.equal(g.barPaths.filter(t=>t.id.startsWith('B')).length,22);
 assert.equal(new Set(g.barPaths.map(b=>b.id)).size,g.barPaths.length);
 for(const b of g.barPaths){
  const count=b.segments.length;
  assert.ok(count===1||count===2&&b.continuationIds?.length===2);
  assert.deepEqual(b.segmentErrors,Array(count).fill(0));
  if(b.id.startsWith('B')){
   for(const segment of b.segments)for(const q of segment)close(q[2],b.segments[0][0][2]);
  }else assert.ok(b.id.startsWith('C')&&count===1);
 }
}

// A constructive obstruction for a proposed 68 mm nominal pitch cap.
// The first CT3 must fit in the panel. By the first half-pitch rule the
// second elevation is at least 3 times this end distance, and at most
// 1.5 times the pitch cap. One fixed point pair on two straight pieces
// gives an upper bound on the minimum separation throughout each interval.
// Distances to these fixed points vary convexly with the level elevation.
function checkPitchObstruction(p,group){
 const rod=group.barPaths.find(b=>b.id==='BX30:B2');
 const [a,b]=rod.segments[0];
 const z=a[2]+p.length/2;
 close(z,.07160207571928018);
 assert.equal(rod.segmentErrors[0],0);close(a[2],b[2]);
 const tie=id=>p.crossTies.pieces.find(t=>t.mark===id);
 const minFirst=-tie('CT3-1').planeOffset+tie('CT3-1').diameter/2;
 close(minFirst,.023765);
 const upper=.068*1.5;
 close(upper,.102);
 const flat=p.outerHoop.closureGeometry,ct=tie('CT1-2');
 const bind=(shape,diameter,target,dist,lo,hi)=>{
  const {points,segmentErrors}=shape;
  const radius=(rod.diameter+diameter)/2;
  close(radius,.011115);
  for(let i=1;i<points.length;i++){
   const c=points[i-1],d=points[i];
   if(segmentErrors[i-1]!==0||abs(c[0]-target)>eps||abs(d[0]-target)>eps)continue;
   const bound=segmentClosest(c.slice(1),d.slice(1),a.slice(0,2),b.slice(0,2));
   if(!Number.isFinite(bound.distance)||abs(bound.distance-dist)>eps)continue;
   const at=c[0]+bound.s*(d[0]-c[0]);
   const gap=v=>Math.hypot(v+at-z,bound.distance)-radius;
   assert.ok(gap(lo)<margin&&gap(hi)<margin);
   return;
  }
  assert.fail('missing straight pair for N300');
 };
 bind(flat.path,flat.diameter,0,.004765,3*minFirst,.080);
 bind({points:ct.points.map(v=>[ct.planeOffset,...v]),segmentErrors:ct.segmentErrors},
  ct.diameter,-.018,.002539540922117681,.080,upper);
}

const zones=new Map(),links=[],panels=[],records=[],bounds=[];
function connect(col,panel,below){
 assert.equal(col.kind,'column');assert.equal(panel.kind,'joint');
 for(const key of ['pairs','firstSides','shape'])assert.deepEqual(col[key],panel[key]);
 assert.deepEqual(col.shape.x,[0,0,1]);
 const [a,b]=below?[col,panel]:[panel,col];
 for(let i=0;i<2;i++)close(a.origin[i],b.origin[i]);
 close(a.origin[2]+a.end,b.origin[2]+b.start);
 const separation=a.clear[1]+b.clear[0],pitch=a.ends[1]+b.ends[0];
 assert.ok(separation>margin&&pitch<=min(.07,a.pitchLimit,b.pitchLimit)+eps);
 return {node:panel.id,column:col.id,below,pitch,separation,ratio:max(a.ratio*pitch/a.large,b.ratio*pitch/b.large)};
}

for(const row of frozen.schedule){
 if(row.kind==='beam'){
  assert.ok(row.detail.status==='OK'&&row.clearStart>margin&&row.clearEnd>margin);
  continue;
 }
 const joint=row.kind==='joint',j=joint?nodes.get(row.id):null;
 const m=members.get(joint?j.columnMemberId:row.id),d=bars.get(m.id);
 const {B,H}=geometries.get(m.id),length=row.end-row.start;
 assert.deepEqual(row.pairs,d.crossTieBarPairs);
 assert.deepEqual(row.firstHookSides,d.crossTieHookSides);
 assert.deepEqual(row.offsets,[-.018,-.018,-.019,.020,.020,.020]);
 const {p,detail}=create(d,{B,H,length,count:row.count,offsets});
 assert.deepEqual(Object.keys(detail.checks).sort(),checks);
 assert.ok(checks.every(k=>detail.checks[k]==='OK')&&detail.status==='OK');
 assert.ok(detail.maxSupportedClear>0&&detail.maxSupportedClear<=.15);
 assert.ok(detail.hoopCrossTieClearanceLowerBound>margin);
 const positions=joint?levels[Number(row.id[1])-1].map(x=>x/1000):p.stirrupDistribution.positions;
 const zone=spacing(row,positions,d,p,m);
 zone.mixed=detail.hoopCrossTieClearanceLowerBound;
 assert.ok(!zones.has(row.id));zones.set(row.id,zone);
 if(!joint){
  close(row.first,row.start+positions[0]);close(row.last,row.start+positions.at(-1));
  continue;
 }
 close(B,j.jointWidth);close(H,j.jointDepth);close(length,j.jointPanelHeight);
 assert.equal(row.count,12);
 close(length,[.810,.835,.840][Number(row.id[1])-1]);
 const group=paths.get(row.id);
 validateGroup(group);
 const support=group.barPaths.filter(b=>b.id.startsWith('C'));
 assert.equal(support.length,d.bars.length);
 for(const s of support){
  assert.equal(s.segments.length,1);
  const [a,b]=s.segments[0];
  close(a[0],b[0]);close(a[1],b[1]);
  close(min(a[2],b[2]),-length/2);close(max(a[2],b[2]),length/2);
 }
 for(const id of j.memberIds.filter(k=>k.startsWith('C')))links.push(connect(zones.get(id),zone,id===m.id));
 for(const [i,level]of positions.entries()){
  const here=singleton(p,i,level);
  const {w,plane,offset,radius}=inspect(here,row.id,level,group);
  const alt=independent(here,group,row.id+'/'+(i+1),level);
  close(alt,w.lowerBound);bounds.push(alt);
  records.push({node:row.id,level:i+1,station:mm(level),mark:w.mark,bar:w.bar,lower:mm(w.lowerBound),upper:mm(w.upperBound),
   ...(plane===undefined?{}:{plane:mm(plane),offset:mm(offset),radius:mm(radius)})});
 }
 if(j.nodeId==='N300')checkPitchObstruction(p,group);
 if(j.nodeId==='N200'){
  // The first exploration started the 2nd-floor cage at 33 mm.
  // A 71 mm gap can pass an area check but exceeds the shear model's 70 mm envelope.
  const altered=positions.slice();altered[0]=.033;
  assert.throws(()=>spacing(row,altered,d,p,m),/comparison pitch/);
  const bad=positions.slice();bad[0]=.036;
  assert.throws(()=>spacing(row,bad,d,p,m),/half pitch/);
 }
 if(j.nodeId==='N100'){
  // Dropping level 11 by 3 mm makes BY100:B3 clash with a cross tie.
  const bad=jointTransverseLongitudinalAssembly(singleton(p,10,.706),group);
  assert.equal(bad.status,'NG');
  assert.ok(bad.checks.some(v=>v.barId==='BY100:B3'&&v.clearanceUpperBound<0));
 }
 panels.push(zone);
}
assert.equal(stableHash(model),before);
assert.equal(stableHash([frame,frozen.schedule,frozen.shapes]),frozen.scheduleHash);
assert.equal(zones.size,36);assert.equal(panels.length,18);assert.equal(records.length,216);
assert.equal(new Set(links.map(v=>v.node+'/'+v.column)).size,30);
assert.equal(links.length,30);assert.equal(links.filter(v=>v.below).length,18);
assert.ok(links.every(v=>v.ratio<=1+eps));
const values=[...zones.values()];
const ext=(list,key)=>[mm(min(...list.map(x=>x[key]))),mm(max(...list.map(x=>x[key])))];
const mins=levels.map((s,i)=>min(...records.filter(r=>r.node.startsWith('N'+(i+1))).map(r=>r.lower)));
assert.equal(bounds.length,216);
assert.equal(links.filter(v=>!v.below).length,12);
assert.deepEqual(mins,[2.22007982,2.68448562,3.1898628]);
assert.equal(mm(min(...bounds)),min(...mins));
assert.equal(records.filter((r,i)=>mm(bounds[i])===r.lower).length,216);
assert.equal(records.filter(x=>x.plane!==undefined).length,204);
assert.deepEqual(ext(links,'pitch'),[65.28125,68.7890625]);
assert.deepEqual(ext(links,'separation'),[17.25125,20.7590625]);
assert.deepEqual(ext(values,'mixed'),[2.15290374,2.15290374]);
assert.deepEqual(ext(values,'pair'),[26.97,26.97]);
assert.deepEqual(ext(values,'between'),[18.5325,21.97]);
const worst=max(...[...values,...links].map(v=>v.ratio));
close(worst,.8273570166830233);
const crit=records.find(r=>r.node==='N100'&&r.level===11);
assert.equal(crit.bar,'BY100:B3');assert.equal(crit.mark,'CT3-1');
close(crit.station+crit.offset-crit.plane-crit.radius,crit.lower);
assert.ok(crit.upper-2*1.2<0); // Larger opposite shifts can still overlap.
assert.deepEqual(levels.map(s=>min(...s.slice(1).map((v,i)=>v-s[i]))),[67,69,70]);
for(const [i,s] of levels.entries()){
 const list=panels.filter(q=>q.id.startsWith('N'+(i+1)));
 assert.equal(list.length,6);
 assert.ok(list.every(r=>mm(r.large)===70));
 const subset=records.filter(x=>x.node.startsWith('N'+(i+1)));
 assert.equal(subset.filter(x=>x.lower===mins[i]&&x.level===11&&x.mark==='CT3-1').length,6);
 assert.ok(list.every(r=>r.positions.every((v,k)=>mm(v)===s[k])));
}

const cols=['절점','후프순번','패널하단기준_mm','직전간격_mm','보주근','횡철근','보주근_이격하한_mm',
 '보주근_가상이동후하한_mm','후프_CT_공통하한_mm','후프_CT_가상이동후하한_mm','설계적용'];
const mixed=min(...values.map(x=>x.mixed));
// Round down for exported lower bounds. Compare full precision above.
const cut=v=>Math.floor(v*1e9)/1e6;
const rows=records.map((r,i)=>{
 const prev=r.level===1?'':r.station-records[i-1].station;
 assert.match(r.node,/^N[1-3][01][0-2]$/);
 assert.match(r.bar,/^B[XY]\d+:B\d+$/);
 assert.match(r.mark,/^(CT[1-6]-[12]|outer-hoop)$/);
 const lower=bounds[i];
 return [r.node,r.level,r.station,prev,r.bar,r.mark,cut(lower),cut(lower-margin),cut(mixed),cut(mixed-margin),'미채택'];
});
const csv=[cols,...rows].map(r=>r.join(',')).join('\n');
assert.equal(new Set(rows.map(r=>r[0]+'/'+r[1])).size,216);
if(cmd==='--csv')writeFileSync(file,'\ufeff'+csv.replaceAll('\n','\r\n')+'\r\n',{flag:'wx'});
else {
 const page=readFileSync(new URL('../../reports/rc35/index.html',import.meta.url),'utf8').replaceAll('\r\n','\n');
 const body=page.split('const data=')[1].split(';\nconst db=')[0];
 assert.equal(JSON.parse(body).levels,csv);
}
console.log('R35 nonuniform levels checked:',records.length,'beam / transverse pairs:',bounds.length*154,
 'interfaces:',links.length,'straight crossings:',records.filter(x=>x.plane!==undefined).length);
console.log(JSON.stringify({sourceHash:frame,beamMinMm:mins,hoopTieMinMm:mm(mixed),minLinkMm:ext(links,'separation')[0],
 worstNominalAreaRatio:worst,projectionMatches:records.filter((r,i)=>mm(bounds[i])===r.lower).length,
 designTransferAllowed:false,appliedToModel:false,fabricationApproved:false,engineeringQualification:'NOT_ESTABLISHED'}));
