// Local geometry and conditional shear, ALT3 first-storey beam clear spans.
// No program model, longitudinal reinforcement or analysis load is modified.
import assert from 'node:assert/strict';
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {evaluateJointHookAnchorage} from '../../src/design/connection/jointHookAnchorage.js';
import {stirrupDistribution} from '../../src/design/rc/stirrupDistribution.js';
import {splitRepeatedDistribution} from '../../src/design/rc/splitRepeatedDistribution.js';
import {rectangularTieRequirements} from '../../src/design/rc/rectangularTieRequirements.js';
import {crossTieAssembly} from '../../src/design/rc/crossTieAssembly.js';
import {crossTieContactCoverage} from '../../src/design/rc/crossTieContactCoverage.js';
import {crossTieLongitudinalPaths} from '../../src/design/rc/crossTieLongitudinalPaths.js';
import {spatialHoopLongitudinalPaths} from '../../src/design/rc/spatialHoopLongitudinalPaths.js';
import {spatialHoopCrossTieAssembly} from '../../src/design/rc/spatialHoopCrossTieAssembly.js';
import {spatialHoopSelfAssembly} from '../../src/design/rc/spatialHoopSelfAssembly.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

import {prepareThroughBarLinks} from '../../src/design/rc/throughBarSchedule.js';
import {buildBarFabrication} from '../../src/design/rc/barGeometry.js';
import {closureHookContactCoverage} from '../../src/design/rc/closureHookContactCoverage.js';
import {spatialHoopSupportCoverage} from '../../src/design/rc/spatialHoopSupportCoverage.js';
import {lineBarContactCoverage} from '../../src/design/rc/lineBarContactCoverage.js';
import {evaluateJointCongestion} from '../../src/design/connection/jointCongestion.js';
import {panelPaths36,panelClearance36} from '../../src/design/rc31/rc36TiePanels.js';

import {frameD13,fit36,d13Hash as d13hash,sourceHash as hash,fitHash as movedHash,layer1,insetPanels,fitSchedule} from './rc36-fit-model.mjs';
const ids=['BX10','BX11','BX12','BY100','BY101','BY110','BY111'];
const upperIds=[2,3].flatMap(k=>ids.map(id=>id.slice(0,2)+k+id.slice(3)));
const eq=assert.deepStrictEqual,ok=assert.ok;
const near=(x,y,tol=1e-9)=>ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<=tol,x+' vs '+y);
const total=(rows,fn)=>rows.reduce((a,r)=>a+fn(r),0);
const count=(rows,fn)=>total(rows,r=>Number(fn(r)));
const mm=x=>1000*x;

const {min,max,abs,ceil}=Math;
const eps=1e-9;
const rebar=(m,id)=>m.designDetails.reinforcement.find(d=>d.memberId===id);
// Only the local y ordinate of paired side bars may differ. Restore those
// ordinates in a clone and require the exact D10 or D13 fixed-input hash.
function verify(model){
 const sourceHash=frameHash(model),normalized=structuredClone(model),standard=alternative36('ALT3');
 eq(frameHash(standard),hash);
 let changed=0;
 for(const id of ids){
  const a=rebar(normalized,id),b=rebar(standard,id);
  eq(a.crossTieBarPairs,b.crossTieBarPairs);
  for(const pair of a.crossTieBarPairs){
   const [i,j]=pair.split(':').map(k=>Number(k)-1);
   near(a.bars[i].y,a.bars[j].y,1e-12);
   for(const k of [i,j]){
    const y=a.bars[k].y;
    ok(Number.isFinite(y));
    if(y!==b.bars[k].y)changed++;
    a.bars[k].y=b.bars[k].y;
    b.bars[k].y=y;
   }
  }
 }
 const basisHash=frameHash(normalized);
 ok([hash,d13hash].includes(basisHash),'ALT3 inputs outside beam study');
 // seismicMembers validates D10 columns. Use it only for identical beam
 // records. Actual horizontal/vertical actions are solved on the supplied model.
 const members=seismicMembers(standard),sections=sections35(model);
 for(const id of [...ids,...upperIds]){
  const b=members.get(id),[d]=sections.get(id).details;
  eq(b.bars,d.bars);eq(b.tie,d.stirrups);
  near(sections.get(id).geometry.B,b.B);near(sections.get(id).geometry.H,b.H);
 }
 return {model,sourceHash,basisHash,changed,members,sections,probe:sectionProbe(),
  links:prepareThroughBarLinks(model),create:detailCages(),cache:new Map()};
}

function basis(ctx,id){
 const {sections,links,members}=ctx;
 const s=sections.get(id),[d]=s.details,{geometry:{B,H}}=s;
 const [start,end]=[d.anchorageStartCriticalX,d.anchorageEndCriticalX],length=end-start;
 const bounds=outerHoopClosure(d,{B,H},ctx.rc37?{bodyInsideRadius:3*d.stirrups.diameter}:{}).path.bounds;
 const limit=min(H/8,8*min(...d.bars.map(b=>b.diameter)),24*d.stirrups.diameter,.3);
 const cap=min(d.stirrups.spacing,limit,2*(.05-max(-bounds.min[0],bounds.max[0])));
 const count=ceil(length/cap-1e-10);
 const offsets=d.crossTiePlaneOffsets.map(Number);
 const member=members.get(id);
 near(length,member.clear);near(start,.3375);near(s.length-end,.3375);
 near(length,id[1]==='X'?3.925:2.725);
 // KDS 14 20 80 §4.4.1(2)② uses effective depth. For the RC37
 // comparison bound both bending senses by the farthest bar centre.
 const bound=ctx.rc37?H/2+max(...d.bars.map(t=>abs(t.y))):H;
 ok(bound<=H&&B>=.25&&B/H>=.3&&length>4*bound&&member.fyt===500&&member.fc===40);
 near(d.stirrups.diameter,.00953);eq(d.stirrups.legs,2);near(d.stirrups.area,.00007133);
 eq(d.crossTieBarPairs[1],'7:8');ok(offsets.every(v=>v===(ctx.rc37?-.0215:.024)));
 // The clear-span geometry assumes unbroken straight bars. Verify against
 // the real fabrication paths (including internal Y-beam through bars).
 const through=links.ends.get(d.id+'@'+d.version);
 for(const bar of d.bars){
  const path=buildBarFabrication(d,bar,{length:s.length,H,...through});
  ok(path.cutLength>0&&path.segmentErrors.every(e=>e===0)&&
   path.points[0][0]<=start+eps&&path.points.at(-1)[0]>=end-eps);
  path.points.forEach(([x,y],i)=>{
   near(y,bar.y);ok(!i||x>=path.points[i-1][0]);
  });
 }
 return {id,d,B,H,start,end,length,bounds,limit,cap,count,offsets,nodes:member.nodes,rc37:ctx.rc37};
}

// Compare both force paths using the same demand at each stage. Include
// both support faces, retain the more adverse centreline demand, and
// assume Vc=0 throughout. Only the outer pair receives nominal shear area.
function loads(rows,{model,sections,members}){
 const frame=frame35(model),solver=transferSolver(frame),geometry=effectiveLengths(frame,sections);
 const combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo},8).first;
 const list=studyCases(model,true),seen=new Set(),states=[];
 for(const c of list){
  const {comboId,offset}=c,key=comboId+'|'+offset;
  ok(!seen.has(key));seen.add(key);
  const a=solve35(frame,c,8),st=storyResults(frame,c,geometry,a,dead);
  const transfer=transfer35(frame,solver,a,st);
  for(const [method,state]of [['direct',a.direct],['sway',transfer]])for(const row of rows){
   const {id,start,end,length}=row,m=members.get(id);
   const e=state.end.get(id),L=sections.get(id).length,w=a.loads.udl.get(id);
   near(e[0],0,1e-7);near(e[2],0,1e-7);near(e[8],0,1e-7);
   near(-e[1]+w*L,e[7],1e-7);near(e[3]+e[9],0,1e-7);
   near(w,total(m.loads,l=>l.w*(c.combo.factors[l.case]??0)));
   const i=-e[1]+w*start,j=-e[1]+w*end;
   near(j-i,w*length,1e-7);
   const Vy=max(abs(e[1]),abs(e[7]));
   ok(max(abs(i),abs(j))<=Vy+1e-8);
   states.push({id,method,combo:c.combo,comboId,offset,i,j,w,
    f:{N:0,Vy,Vz:0,Tq:-e[3]}});
  }
 }
 eq([seen.size,states.length],[100,200*rows.length]);
 return states;
}

function shear(input,states,spacing,{members,probe}){
 const {id,B,H,length,d}=input,m=members.get(id),axis=m.axis;
 const sec=probe(m,0)[axis],depth=sec.d;
 const cage={spacing,legs:2};
 const Av=2*d.stirrups.area;
 const minAv=max(.0625*Math.sqrt(m.fc),.35)*B*spacing/m.fyt;
 const Vs=Av*m.fyt*depth/spacing*1000;
 const limit=.2*(1-m.fc/250)*m.fc*B*depth*1000;
 const cap=.75*min(Vs,limit);
 const trigger=Math.sqrt(m.fc)*B*depth*1000/3;
 const shearPitch=min(.6,depth/2)/(min(Vs,limit)>trigger?2:1);
 const seismicPitch=min(depth/4,8*min(...d.bars.map(b=>b.diameter)),24*m.tie.diameter,.3);
 ok(depth>=H/2&&depth<H&&Av>=minAv&&spacing<=min(shearPitch,seismicPitch)+1e-10);
 const probable=sec.sumMpr/length;
 const selected=states.filter(s=>s.id===id);
 function methodRows(method){
  const records=selected.filter(r=>r.method===method).map(({combo,comboId,offset,i,j,w,f})=>{
   const q=jointShearTrial(m,axis,combo,f,sec,cage);
   const gravity=w*length/2;
   near(q.plastic,probable);near(q.gravityReaction,gravity);
   near(q.proposed.capacity,cap);near(q.proposed.spacingLimit,shearPitch);
   near(q.Ve,max(f.Vy,probable+gravity));
   const face=max(abs(i),abs(j),probable+gravity);
   ok(q.Ve>=face-1e-9&&q.ratio!==null&&q.torsion.neglectPermitted);
   return {comboId,offset,i,j,elastic:f.Vy,gravity,face,Ve:q.Ve,
    shear:q.proposed.strengthRatio,torsion:q.torsion.ratio,ratio:q.ratio,zero:q.zeroVcTrigger};
  });
  eq(records.length,100);
  const peak=k=>max(...records.map(v=>v[k]));
  const worst=records.reduce((a,b)=>a.ratio>=b.ratio?a:b);
  return {checks:records.length,over:count(records,r=>r.ratio>1),zeroTriggers:count(records,r=>r.zero),
   peakVe:peak('Ve'),peakFace:peak('face'),peakShear:peak('shear'),peakTorsion:peak('torsion'),worst};
 }
 return {depthMM:mm(depth),seismicPitchMM:mm(seismicPitch),shearPitchMM:mm(shearPitch),
  AvMM2:Av*1e6,minAvMM2:minAv*1e6,Vs,limit,cap,probable,direct:methodRows('direct'),sway:methodRows('sway')};
}

function design(row,layout){
 const isX=row.id[1]==='X',compact=layout==='compact';
 const n=compact&&row.id[2]==='1'?(isX?66:46):row.count;
 const spacing=compact?(row.length-.029-.022)/(n-1):row.length/n;
 const offsets=row.offsets.map((old,i)=>{
  if(compact&&(row.rc37||row.id[2]!=='1'))return -.0215;
  if(compact)return (i+(isX?0:1))%2?-.0215:-.011;
  if(layout==='baseline')return old;
  if(i===1)return -.015;
  return layout==='stagger'&&i===3?-.023:old;
 });
 return {n,spacing,first:compact ? .029:spacing/2,last:compact ? .022:spacing/2,offsets};
}

// Rebuild the explicitly dimensioned end sets in the physical clear span.
// Reuse only the station-independent shape, hook order and section support
// data. Do not impose symmetry on an explicitly asymmetric arrangement.
function compactCage(template,row,plan){
 const {B,H,length,d}=row,{first,last,spacing,n,offsets}=plan;
 const detail={...d,tieFirstStart:first,tieFirstEnd:last,stirrups:{...d.stirrups,spacing},
  crossTiePlaneOffsets:offsets.map(String)};
 const {cover,tieBendInsideRadius:insideRadius,tieHookTail:tail,stirrups:{diameter}}=detail;
 const distribution=stirrupDistribution(detail,length),split=splitRepeatedDistribution(distribution);
 eq([distribution.count,split.status,split.groups.length],[n,'OK',2]);
 const p=structuredClone(template.p);
 p.stirrupDistribution=distribution;
 for(const piece of p.crossTies.pieces)Object.assign(piece,split.groups[piece.sourceIndexOffset]);
 const args={pieces:p.crossTies.pieces,bars:d.bars,distribution,length,
  hoopGeometry:{B,H,cover,diameter,insideRadius}};
 p.crossTies.assembly=crossTieAssembly(args);
 const closure=p.outerHoop.closureGeometry;
 closure.contactCoverage=closureHookContactCoverage(detail,p);
 closure.supportCoverage=spatialHoopSupportCoverage(detail,p);
 const lines=closure.path.primitives.filter(q=>q.kind==='line').slice(1,-1);
 closure.faceContactCoverage=lineBarContactCoverage(detail,p,{lines,diameter});
 const dimension=rectangularTieRequirements({B,H,bars:d.bars,diameter,spacing,firstStart:first,firstEnd:last,
  tail,insideRadius});
 const mix=spatialHoopCrossTieAssembly(detail,p),hooks=crossTieContactCoverage(detail,p);
 const checks={...template.detail.checks,
  dimensions:dimension.status==='OK'&&dimension.checks.every(r=>r.ratio<=1+eps)?'OK':'NG',
  outerSelf:spatialHoopSelfAssembly(closure,distribution).status,
  outerLongitudinal:spatialHoopLongitudinalPaths(detail,p).status,
  outerSupport:closure.supportCoverage.status,
  crossTieAssembly:p.crossTies.assembly.status,
  crossTieLongitudinal:crossTieLongitudinalPaths(detail,p).status,
  crossTieContact:hooks.status,outerCrossTie:mix.status};
 return {p,detail:{...template.detail,checks,
  hoopCrossTieClearanceLowerBound:min(...mix.checks.map(v=>v.centerlineLowerBound-v.requiredDistance)),
  hookContacts:total(hooks.checks,q=>q.coverage?.coveredCount??0)}};
}

// Independently enumerate the actual stations, not only the spacing of
// nominal sets. The segment error bounds include the sagitta of each bend.
function pairs(p){
 const pieces=p.crossTies.pieces,stations=p.stirrupDistribution.positions;
 const positions=t=>stations.filter((x,i)=>i%2===t.sourceIndexOffset).map(x=>x+t.planeOffset);
 const assembly=p.crossTies.assembly.checks.filter(r=>r.kind==='cross-tie-pair');
 eq(assembly.length,pieces.length*(pieces.length-1)/2);
 let failed=0,unresolved=0,minimum=Infinity,witness=null;
 for(const [i,a]of pieces.entries())for(const b of pieces.slice(0,i)){
  const original=assembly.find(r=>r.marks[0]===a.mark&&r.marks[1]===b.mark);
  const distance=positions(a).flatMap(x=>positions(b).map(y=>abs(x-y)));
  const dz=min(...distance),required=(a.diameter+b.diameter)/2;
  near(dz,original.nearestPlaneDistance);
  if(dz-required>max(0,minimum))continue;
  let lower=Infinity,upper=Infinity;
  const A=a.points.map(u=>[0,...u]),B=b.points.map(u=>[0,...u]);
  for(let k=1;k<A.length;k++)for(let l=1;l<B.length;l++){
   const r=segmentClosest(A[k-1],A[k],B[l-1],B[l]).distance;
   const error=a.segmentErrors[k-1]+b.segmentErrors[l-1];
   lower=min(lower,max(0,r-error));upper=min(upper,r+error);
  }
  const lo=Math.hypot(lower,dz)-required,hi=Math.hypot(upper,dz)-required;
  if(lo<minimum){
   minimum=lo;
   witness={marks:[a.mark,b.mark],axialMM:mm(dz),lowerMM:mm(lo),upperMM:mm(hi)};
  }
  const status=lo>=-eps?'OK':hi< -eps?'NG':'NOT_CHECKED';
  eq(status,original.status);
  failed+=count(distance,v=>Math.hypot(upper,v)<required-eps);
  unresolved+=count(distance,v=>Math.hypot(upper,v)>=required-eps&&Math.hypot(lower,v)<required-eps);
 }
 return {failed,unresolved,witness};
}

// End distances in member coordinates. A support plane is an internal
// interface, not an exposed concrete surface carrying nominal cover.
function checkShape(ctx,row,layout){
 const plan=design(row,layout),{n,spacing,first,last,offsets}=plan;
 const {d,length,B,H,bounds}=row;
 const template=ctx.create(d,{B,H,length,count:n,offsets});
 const {p,detail}=layout==='compact'?compactCage(template,row,plan):template;
 const closure=p.outerHoop.closureGeometry,r=closure.diameter/2;
 const positions=p.stirrupDistribution.positions,pieces=p.crossTies.pieces;
 eq([positions.length,pieces.length],[n,2*offsets.length]);
 near(positions[0],first);near(length-positions.at(-1),last);
 near(first+(n-1)*spacing+last,length);
 ok(spacing<=min(row.cap,row.limit)+eps&&max(first,last)<=spacing/2+eps);
 eq(closure.hookAngles,[135,135]);
 const checks={...detail.checks,closureHooks:closure.contactCoverage.status,
  straightContacts:closure.faceContactCoverage.status};
 const cover=min(H/2-max(abs(bounds.min[1]),abs(bounds.max[1]))-r,
  B/2-max(abs(bounds.min[2]),abs(bounds.max[2]))-r,...pieces.map(q=>q.clearCover));
 ok(cover>=d.cover-eps);
 if(ctx.rc37){
  const arcs=closure.path.primitives.filter(v=>v.kind==='arc');
  eq(arcs.length,5);
  for(const [i,arc]of arcs.entries())near(arc.radius-r,(i===0||i===4?4:6)*r);
 }
 near(d.tieBendInsideRadius,4*r);ok(d.tieHookTail>=max(.075,12*r)-eps);
 const sets=[];
 for(const [i,x]of positions.entries()){
  near(x,first+i*spacing);
  const phase=pieces.filter(q=>q.sourceIndexOffset===i%2);
  eq(phase.length,offsets.length);
  const slots=phase.map((t,j)=>{
   eq(t.bars,d.crossTieBarPairs[j].split(':').map(Number));
   eq(t.hookAngles,i%2?[90,135]:[135,90]);
   const k=Math.floor(i/2),dist=t.distribution;
   near(t.diameter,2*r);near(t.planeOffset,offsets[j]);near(dist.spacing,spacing*2);
   near(k===dist.count-1?dist.last:dist.first+k*dist.spacing,x);
   near(t.tails[i%2],d.tieHookTail);near(t.tails[1-i%2],12*r);
   if(i)near(x+t.planeOffset-sets[i-1].slots[j],spacing);
   return x+t.planeOffset;
  });
  sets.push({x,slots,lo:min(x+bounds.min[0],...slots)-r,hi:max(x+bounds.max[0],...slots)+r});
 }
 const ct=pairs(p),unsupported=Object.keys(checks).filter(k=>checks[k]!=='OK');
 eq(detail.hookContacts,n*offsets.length*2);
 const clear=min(...sets.slice(1).map((s,i)=>s.lo-sets[i].hi));
 const face=[0,1].map(side=>{
  const s=side?sets.at(-1):sets[0],gap=x=>side?length-x:x;
  const planes=positions.map(gap).sort((a,b)=>a-b),zone=2*H;
  const inZone=planes.filter(x=>x<=zone+eps);
  const furthest=gap(s.x)+(side?-bounds.min[0]:bounds.max[0]);
  const panel=side?length-s.hi:s.lo,extent=side?length-s.lo:s.hi;
  const left=max(...s.slots.map(gap));
  const okZone=zone<=length&&inZone.length>0&&zone-inZone.at(-1)<=row.limit+eps;
  const stationOK=okZone&&panel>=-eps&&furthest<=.05+eps&&spacing<=row.limit+eps;
  return {firstMM:mm(gap(s.x)),furthestHoopCenterMM:mm(furthest),hoopEdgeMM:mm(furthest+r),
   ctCentersMM:s.slots.map(t=>mm(gap(t))),ctMaxMM:mm(left),setEdgeMM:mm(extent),panelGapMM:mm(panel),
   zoneMM:mm(zone),zoneLevels:inZone.length,lastInsideMM:mm(inZone.at(-1)),stationOK,
   completeSetInside50:extent<=.05+eps};
 });
 const local=unsupported.length===0&&!ct.failed&&!ct.unresolved&&clear>0&&
  detail.hoopCrossTieClearanceLowerBound>0&&detail.maxSupportedClear<.15&&face.every(s=>s.stationOK);
 if(layout==='compact')ok(face.every(s=>s.completeSetInside50));
 return {layout,local,face,checks,unsupported,ct,spacingMM:mm(spacing),
  limitMM:mm(row.limit),sets:n,offsetMM:offsets.map(mm),setGapMM:mm(clear),
  ties:n*offsets.length,hookContacts:detail.hookContacts,coverMM:mm(cover),nominalMM:mm(d.cover),
  supportedClearMM:mm(detail.maxSupportedClear),hoopTieGapMM:mm(detail.hoopCrossTieClearanceLowerBound)};
}

function panels(ctx,rows){
 const selected=new Set(rows.flatMap(r=>r.nodes));
 eq(selected.size,rows.length/7*6);
 const joints=ctx.model.designDetails.connections.filter(q=>selected.has(q.nodeId));
 eq(joints.length,selected.size);
 const results=joints.map(j=>{
  const heights=ctx.rc37?[0,.81,.835,.84]:[0,.65,.81,.825];
  near(j.jointWidth,.675);near(j.jointDepth,.675);near(j.jointPanelHeight,heights[Number(j.nodeId[1])]);
  const a=evaluateJointHookAnchorage(ctx.model,j),g=evaluateJointCongestion(ctx.model,j);
  return {node:j.nodeId,anchorage:a.status,checks:a.checks?.length??0,
   congestion:g.status,spacingMM:g.minimum?mm(g.minimum.clearance):null,
   straight:a.checks?.filter(q=>q.anchoragePath==='straight').length??0};
 });
 return {joints:results,ok:results.every(r=>r.anchorage==='OK'&&r.congestion==='OK'&&r.checks===22)};
}

function member(ctx,row,layout,states){
 const {id,d,length,start,end,limit,cap}=row;
 const key=JSON.stringify([layout,row.B,row.H,length,limit,cap,d.bars,d.tieClosureCorner,
  d.cover,d.tieHookTail,d.tieBendInsideRadius,d.tieClosureSeparation,d.crossTieBarPairs,
  d.crossTiePlaneOffsets,d.crossTieHookSides,d.stirrups]);
 if(!ctx.cache.has(key))ctx.cache.set(key,checkShape(ctx,row,layout));
 const detail=ctx.cache.get(key);
 const faces=detail.face.map((f,i)=>({id,node:row.nodes[i],end:i?'j':'i',
  local:detail.local&&f.stationOK,supportFaceMM:mm(i?end:start),
  hoopPlaneMM:mm(i?end:start)+(i?-1:1)*f.firstMM,...f}));
 const {face,...shape}=detail;
 const force=states?shear(row,states,detail.spacingMM/1000,ctx):null;
 return {id,clearMM:mm(length),faces,...shape,force};
}

function assess(ctx,rows,layout,states,joints){
 const members=rows.map(row=>member(ctx,row,layout,states));
 const faces=members.flatMap(m=>m.faces);
 const methods=states?['direct','sway'].map(method=>{
  const forces=members.map(m=>m.force[method]);
  return {method,checks:total(forces,q=>q.checks),over:total(forces,q=>q.over),
   zeroTriggers:total(forces,q=>q.zeroTriggers),peakVe:max(...forces.map(q=>q.peakVe)),
   peakShear:max(...forces.map(q=>q.peakShear)),peakRatio:max(...forces.map(q=>q.worst.ratio)),
   peakTorsion:max(...forces.map(q=>q.peakTorsion))};
 }):null;
 const summary={layout,cages:members.length,faces:faces.length,
  failedCages:count(members,m=>!m.local),failedFaces:count(faces,f=>!f.local),
  failedStations:count(faces,f=>!f.stationOK),completeInside50:count(faces,f=>f.completeSetInside50),
  hoopPlanes:total(members,m=>m.sets),crossTies:total(members,m=>m.ties),
  contacts:total(members,m=>m.hookContacts),ctClashes:total(members,m=>m.ct.failed),
  unresolved:total(members,m=>m.ct.unresolved),ctGapMM:min(...members.map(m=>m.ct.witness.lowerMM)),
  panelGapMM:min(...faces.map(f=>f.panelGapMM)),maxSetExtentMM:max(...faces.map(f=>f.setEdgeMM)),
  maxHoopCenterMM:max(...faces.map(f=>f.furthestHoopCenterMM)),maxHoopEdgeMM:max(...faces.map(f=>f.hoopEdgeMM)),
  minHoopTieMM:min(...members.map(m=>m.hoopTieGapMM)),minSetGapMM:min(...members.map(m=>m.setGapMM)),
  maxSupportedClearMM:max(...members.map(m=>m.supportedClearMM)),methods};
 const localNumeric=!!methods&&methods.every(m=>m.checks===rows.length*100&&!m.over)&&
  joints.ok&&!summary.failedFaces&&!summary.failedCages&&!summary.unresolved;
 eq(frameHash(ctx.model),ctx.sourceHash);
 return {schema:'rc36-beam-stagger-v1',sourceHash:ctx.sourceHash,basisHash:ctx.basisHash,
  shiftedBars:ctx.changed,summary,localNumeric,joints,members,
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',appliedToModel:false,
  sourceRowsReclassified:0,designTransferAllowed:false,fabricationApproved:false,
  ctShearCredit:false,qualifiedSeismicCredit:false,jointApproved:false,slabRestraintVerified:false};
}

// Reuse the same physical station and shear checks on the two D13 RC37
// fixtures. The independent D10 template supplies gross dimensions only.
// No swapped reinforcement, unverified bar edits or supplied results.
export function checkTrialBeams37(model,reference){
 const sourceHash=frameHash(model),basisHash=frameHash(reference);
 const expected={
  'ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69':'6668b646110c4f9f453b2f70462b5b1ae3df5a28d36976a9a176d9075bb4e523',
  '3171c4125e680bfb962ca6980c2db192cfe7d530ffa0b6c9b966328b7035e195':'2416103170e1163c2299a32212f14408d31553dac511a7965d86c2c44c4f185d'
 };
 eq(expected[sourceHash],basisHash);
 const members=seismicMembers(reference),sections=sections35(model);
 const ctx={model,sourceHash,basisHash,changed:0,members,sections,probe:sectionProbe(),rc37:true,
  links:prepareThroughBarLinks(model),create:detailCages({bodyFactor:3}),cache:new Map()};
 const rows=[...ids,...upperIds].map(id=>{
  const d=rebar(model,id),b=members.get(id);
  eq(d.bars,b.bars);eq(d.stirrups,b.tie);
  near(sections.get(id).geometry.B,b.B);near(sections.get(id).geometry.H,b.H);
  return basis(ctx,id);
 });
 const result=assess(ctx,rows,'compact',loads(rows,ctx),panels(ctx,rows));
 return {...result,schema:'rc37-beam-cages-v1'};
}

// Import without running the CLI. No section edits or force results are
// inferred from a caller's advertised model hash.
export function beamPilot36(model,options={}){
 const {layout='stagger',shear=true}=options;
 ok(Object.keys(options).every(k=>['layout','shear'].includes(k))&&typeof shear==='boolean');
 ok(['baseline','shift','stagger','compact'].includes(layout));
 const ctx=verify(model),rows=ids.map(id=>basis(ctx,id)),joints=panels(ctx,rows);
 return assess(ctx,rows,layout,shear?loads(rows,ctx):null,joints);
}

// The upper floors keep their original clear-span proposal.
export function upperPilot36(model,options={}){
 const {layout='baseline'}=options;
 ok(Object.keys(options).every(k=>k==='layout')&&['baseline','compact'].includes(layout));
 const ctx=verify(model),rows=upperIds.map(id=>basis(ctx,id));
 return assess(ctx,rows,layout,loads(rows,ctx),panels(ctx,rows));
}

// Fixed, nonperiodic panel levels. The eight-level template supplies only
// the phase shapes. Verify the distances at the actual elevations.
export function pilotPanelBoundary36(model,denser=false){
 eq(frameHash(model),movedHash);
 const base=layer1.map(x=>x/1000),levels=denser?insetPanels(base,.65):base;
 const sides=['right','right','right','left','left','left'],offsets=sides.map(x=>x==='right' ? .014:-.014);
 const create=detailCages(),rows=[];
 for(const j of model.designDetails.connections.filter(j=>j.nodeId.startsWith('N1'))){
  const d={...rebar(model,j.columnMemberId),crossTieHookSides:sides};
  const {p}=create(d,{B:.675,H:.675,length:j.jointPanelHeight,count:8,offsets});
  const links=panelPaths36(model,j,d);
  const hoop=p.outerHoop.closureGeometry,bounds=hoop.path.bounds;
  const cover=min(...p.crossTies.pieces.map(t=>t.clearCover),...([1,2].map(i=>
    .3375-max(abs(bounds.min[i]),abs(bounds.max[i]))-hoop.diameter/2)));
  const half=hoop.diameter/2,lo=min(bounds.min[0],...offsets)-half,hi=max(bounds.max[0],...offsets)+half;
  const gap=min(...levels.slice(1).map((v,i)=>v-levels[i]+lo-hi));
  const edge=min(levels[0]+lo,j.jointPanelHeight-levels.at(-1)-hi);
  ok(cover>=d.cover-eps&&edge>0&&gap>0);
  const proof=panelClearance36(links,p,j.nodeId,levels,j.nodeId==='N100',0);
  eq(proof.pairs,1232);near(proof.witness.lowerMm,1.3,1e-6);
  rows.push({node:j.nodeId,coverMM:mm(cover),edgeMM:mm(edge),gapMM:mm(gap),
   pairs:proof.pairs,proof:proof.witness});
 }
 eq(rows.length,6);
 return {levelsMM:levels.map(mm),offsetsMM:offsets.map(mm),jointApproved:false,rows};
}

function check(){
 const ref=alternative36('ALT3'),alt=frameD13(),moved=fit36(alt);
 eq(frameHash(moved),movedHash);
 const mutation=structuredClone(moved);
 rebar(mutation,'BX10').bars[5].z+=.0001;
 assert.throws(()=>verify(mutation));
 const unpaired=structuredClone(moved);
 rebar(unpaired,'BX10').bars[5].y+=.0001;
 assert.throws(()=>verify(unpaired));
 const boundary=pilotPanelBoundary36(moved);
 const denser=pilotPanelBoundary36(moved,true);
 for(const v of denser.rows){near(v.edgeMM,8.15);near(v.gapMM,17.8);}
 const cases=[
  ['base10',ref,'baseline',704,14,false],
  ['shift10',ref,'shift',0,0,true],
  ['stagger13',alt,'stagger',0,0,true],
  ['baseMoved',moved,'baseline',884,14,false],
  ['shiftMoved',moved,'shift',180,6,false],
  ['staggerMoved',moved,'stagger',0,0,true],
  ['compactMoved',moved,'compact',0,0,true]
 ];
 const runs={};
 for(const [tag,model,layout,clashes,failed,shouldPass]of cases){
  const result=beamPilot36(model,{layout,shear:shouldPass});
  const {summary:s}=result;
  eq([s.cages,s.faces,s.failedFaces,s.ctClashes,s.unresolved,s.failedStations],[7,14,failed,clashes,0,0]);
  eq(result.localNumeric,shouldPass);
  ok(s.panelGapMM>0&&s.minSetGapMM>0&&s.maxHoopCenterMM<50);
  if(shouldPass){
   ok(s.minHoopTieMM>0&&s.ctGapMM>0&&s.maxSupportedClearMM<150);
   for(const q of s.methods){
    eq([q.checks,q.over,q.zeroTriggers],[700,0,420]);
    near(q.peakVe,215.52721838,1e-6);
    near(q.peakRatio,layout==='compact' ? .786463855 : model===moved ? .838741109 : .835630562,1e-6);
   }
   if(model===moved){
    s.panelTransverseSeparationLowerMM=s.panelGapMM+min(...boundary.rows.map(p=>p.coverMM));
    ok(s.panelTransverseSeparationLowerMM>42);
   }
  }
  if(layout==='compact'){
   eq([s.completeInside50,s.hoopPlanes,s.crossTies,s.contacts],[14,382,1344,2688]);
   near(s.maxSetExtentMM,48.265,1e-6);
  }else eq([s.hoopPlanes,s.crossTies,s.contacts],[352,1236,2472]);
  runs[tag]=result;
 }
 for(const layout of ['baseline','compact']){
  const upper=upperPilot36(moved,{layout}),s=upper.summary;
  eq([upper.localNumeric,s.cages,s.faces,s.failedFaces,s.failedCages,s.ctClashes,s.unresolved],
   [true,14,28,0,0,0,0]);
  eq([s.hoopPlanes,s.crossTies,s.contacts],[696,2448,4896]);
  eq(s.completeInside50,layout==='compact'?28:0);
  ok(s.minSetGapMM>0&&s.panelGapMM>0&&s.maxHoopCenterMM<50);
  for(const q of s.methods){
   eq([q.checks,q.over,q.zeroTriggers],[1400,0,840]);
   near(q.peakVe,249.6491467,1e-6);
   near(q.peakRatio,layout==='compact' ? .662169738 : .658732361,1e-6);
  }
  runs[layout==='compact'?'upperCompact':'upperBaseline']=upper;
 }
 const compact=[runs.compactMoved,runs.upperCompact];
 const combined={layout:'compact',model:movedHash,localNumeric:compact.every(r=>r.localNumeric),
  status:'REVIEW_REQUIRED',jointApproved:false,designTransferAllowed:false,fabricationApproved:false,
  sourceRowsReclassified:0,ctShearCredit:false,slabRestraintVerified:false};
 for(const key of ['cages','faces','failedCages','failedFaces','completeInside50','hoopPlanes',
  'crossTies','contacts','ctClashes','unresolved'])combined[key]=total(compact,r=>r.summary[key]);
 eq([combined.cages,combined.faces,combined.completeInside50,combined.contacts],[21,42,42,7584]);
 return {runs,boundary,combined,denser};
}

if(import.meta.main){
 eq(process.argv.slice(2),['--check']);
 const {runs,boundary,combined,denser}=check();
 console.log(JSON.stringify({schema:'rc36-beam-stagger-check-v1',status:'REVIEW_REQUIRED',
  engineeringQualification:'NOT_ESTABLISHED',designTransferAllowed:false,
  sourceRowsReclassified:0,boundary,combined,fitSchedule,denser,runs}));
}
