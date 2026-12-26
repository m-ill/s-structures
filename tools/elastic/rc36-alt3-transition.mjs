// ALT3 side-bar adjustment and column-to-panel boundary checks.
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {panelPaths36,panelLevels36,panelClearance36} from '../../src/design/rc31/rc36TiePanels.js';
import assert from 'node:assert/strict';
import {detailCages,sectionAmount} from '../../src/design/rc31/rc34DetailCage.js';
import {auditHooks36} from '../../src/design/rc31/rc36TieHooks.js';

import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
assert.deepEqual(process.argv.slice(2),['--check'],'rc36-alt3-transition.mjs --check');
import {frameD13,fit36,sourceHash as originalHash,d13Hash,fitHash,layer1,fitCounts,fitSchedule,insetPanels} from './rc36-fit-model.mjs';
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

import {stableHash} from '../../src/core/stableHash.js';
const model=fit36(alt),frame=frameHash(model);
assert.equal(frame,fitHash);
const panels=model.designDetails.connections.map(j=>{
 const d=steel(model,j.columnMemberId);
 const links=panelPaths36(model,j,d);
 const levels=floor(j)===1?layer1.map(x=>x/1000):panelLevels36('D13',j.jointPanelHeight,links.beams);
 return {j,d,links,levels};
});

// The frame hash does not record this trial's explicit level list,
// starting phase or offsets. Bind those separately and never write
// them into a source frame. Coordinates are metres locally, mm here.
const lengths=[3275,2270,2182.5],baseCounts=[56,38,38];
const mm=x=>x*1000,threshold=80/3,db=12.7,area=126.7;
const hc=675-80-db;
const slope=max(.3*hc*40/500*((675/595)**2-1),.09*hc*40/500);
const outerLimit=2*area/slope;
const grids=['00','01','02','10','11','12'];
const nodeZ=id=>mm(model.nodes.find(n=>n.id===id).z);
const nodeBase=j=>nodeZ(j.nodeId)-mm(j.jointPanelHeight)/2;
const maxOf=(a,k)=>max(...a.map(v=>v[k])),minOf=(a,k)=>min(...a.map(v=>v[k]));
const allSmall=(a,b)=>a.length===b.length&&a.every((x,i)=>abs(x-b[i])<1e-8);
const member=id=>model.members.find(m=>m.id===id);
const diameterMm=b=>mm(b.diameter);

function zone(id,offset,counts){
 const level=Number(id[1]),index=level-1,isPanel=id[0]==='N';
 const column='C'+id.slice(1),parent=member(column);
 const region=panels.find(v=>v.j.nodeId==='N'+id.slice(1));
 const {j,d,links}=region;
 assert.equal(j.columnMemberId,column);
 assert.equal(parent.n2,j.nodeId);
 assert.ok(j.memberIds.includes(column));
 const clear=cols.find(c=>c.id===column).clear;
 close(mm(clear),lengths[index]);
 const length=isPanel?j.jointPanelHeight:clear;
 const count=isPanel?region.levels.length:counts[index];
 const origin=nodeBase(j)-(isPanel?0:mm(clear));
 const bar={...d,crossTieHookSides:sides};
 const {p,detail}=create(bar,{B:.675,H:.675,length,count,offsets:planes(offset)});
 assert.equal(detail.status,'OK');assert.equal(detail.hookContacts,12*count);
 assert.ok(Object.values(detail.checks).every(x=>x==='OK')&&detail.maxSupportedClear<.15);
 assert.ok(d.bars.length===16&&d.bars.every(b=>abs(diameterMm(b)-19.1)<1e-7));
 close(diameterMm(d.stirrups),db);close(d.stirrups.area*1e6,area);
 close(d.aggregateMaxSize,.020);close(d.tieClosureSeparation,.016);
 const hooks=auditHooks36(bar,p);
 assert.ok(hooks.phases.every(group=>group.length===6&&group.every(t=>t.creditedShearLegs===0)));
 const cross=p.crossTies.assembly.checks.filter(r=>r.kind==='cross-tie-pair'&&r.marks[0].at(-1)===r.marks[1].at(-1));
 assert.equal(cross.length,30);
 const within=min(mm(detail.hoopCrossTieClearanceLowerBound),hooks.outerHookGapMm,
  ...cross.map(r=>mm(r.centerlineLowerBound-r.requiredDistance)));
 // When clear spans are made denser, keep an extra half millimetre
 // from each panel edge and check both adjacent regions together.
 const tightened=counts!==baseCounts;
 const stations=isPanel?(tightened?insetPanels(region.levels,length):region.levels):p.stirrupDistribution.positions;
 const local=stations.map(mm),pitches=local.slice(1).map((z,i)=>z-local[i]),s=max(...pitches);
 const first=local[0],last=mm(length)-local.at(-1);
 assert.ok(count===stations.length&&count%2===0&&max(first,last)<=min(...pitches)/2+1e-8);
 assert.ok(min(first,last)-offset-db/2>0&&within>0);
 const closure=p.outerHoop.closureGeometry.path,err=mm(max(...closure.segmentErrors));
 const hi=mm(closure.bounds.max[0])+err,lo=mm(closure.bounds.min[0])-err;
 assert.ok(hi<offset&&lo> -offset);
 const q=sectionAmount(model,parent,bar,{...p,stirrupDistribution:{...p.stirrupDistribution,spacing:s/1000}});
 assert.ok(q.hx<=.35&&q.directions.length===2&&q.nominalStatus==='OK'&&!q.qualifiedSeismicCredit);
 const required=slope*s,extra=max(0,ceil(required/area-1e-10)-2);
 for(const r of q.directions){close(r.required*1e6,required);assert.equal(r.legs,5);}
 const clearance=isPanel?panelClearance36(links,p,id,stations,id.endsWith('00'),0):null;
 if(clearance)assert.ok(clearance.pairs===count*154&&clearance.witness.lowerMm>0);
 return {id,offset,isPanel,level,origin,end:origin+mm(length),count,local,first,last,within,hi,lo,
  minPitchMm:min(...pitches),pitchMm:s,extraCtPerAxis:extra,requiredMm2:required,hxMm:mm(q.hx),
  pairs:clearance?.pairs??0,beamGapMm:clearance?.witness.lowerMm??null,hooks:hooks.phases,d};
}

function stack(grid,mixed,counts){
 const zs=[],levels=[],intervals=[];
 for(const floor of [1,2,3])for(const prefix of ['C','N']){
  const panel=prefix==='N',id=prefix+floor+grid,offset=mixed&&!(panel&&floor===1)?15.6:14;
  const z=zone(id,offset,counts),prev=zs.at(-1);
  close(z.origin,prev?.end??0);
  assert.equal(levels.length%2,0);
  if(prev){
   const cid=panel?prev.id:z.id,pid=panel?z.id:prev.id;
   const j=panels.find(v=>v.j.nodeId===pid).j;
   assert.ok(j.memberIds.includes(cid));
   assert.equal(panel?member(cid).n2:member(cid).n1,pid);
   assert.deepEqual(z.d.crossTieBarPairs,prev.d.crossTieBarPairs);
   for(const [k,b] of z.d.bars.entries()){
    close(b.y,prev.d.bars[k].y);close(b.z,prev.d.bars[k].z);
   }
  }
  zs.push(z);
  for(const local of z.local)levels.push({z,at:z.origin+local,phase:levels.length%2});
 }
 assert.equal(levels.length,counts.reduce((a,n)=>a+n,32));
 for(let i=1;i<levels.length;i++){
  const a=levels[i-1],b=levels[i],s=b.at-a.at,join=a.z!==b.z;
  assert.equal(a.phase+b.phase,1);
  const ct=b.z.hooks[b.phase].map((v,k)=>{
   const u=a.z.hooks[a.phase][k];
   assert.ok(u.side!==v.side&&u.ends.every((t,j)=>t.angle!==v.ends[j].angle&&t.bar===v.ends[j].bar));
   const t=s+v.offsetMm-u.offsetMm;
   assert.ok(t>0);
   return t;
  });
  const same=ct.every(t=>abs(t-s)<1e-8);
  const envelope=s-a.z.offset-b.z.offset-db;
  const parallel=s-a.z.hi+b.z.lo-db;
  assert.ok(envelope>0&&parallel>threshold,JSON.stringify([a.z.id,b.z.id,envelope,parallel]));
  if(join){
   close(s,a.z.last+b.z.first);
   assert.ok(a.phase===1&&b.phase===0&&max(s,...ct)<=outerLimit);
  }else assert.ok(same);
  intervals.push({lower:a.z.id,upper:b.z.id,join,pitchMm:s,ctPitchMm:[ct[0],ct[3]],
   samePitch:same,parallelMm:parallel,envelopeMm:envelope});
 }
 return {zs,levels,intervals};
}
function review(mixed,counts=baseCounts){
 const groups=grids.map(grid=>stack(grid,mixed,counts));
 const all=groups.flatMap(g=>g.intervals),zones=groups.flatMap(g=>g.zs);
 const joins=all.filter(r=>r.join),pj=zones.filter(z=>z.isPanel);
 const bad=joins.filter(r=>!r.samePitch);
 assert.deepEqual([zones.length,all.length,joins.length,bad.length],[36,6*counts.reduce((a,n)=>a+n,31),30,mixed?12:0]);
 const schedule=zones.map(z=>({id:z.id,firstPhase:0,stationsMm:z.local,offsetsMm:planes(z.offset).map(mm)}));
 const scheduleHash=stableHash({frame,closureMm:16,sides,schedule});
 const byStory=[1,2,3].map(i=>{
  const rows=pj.filter(z=>z.level===i),col=zones.filter(z=>z.level===i&&!z.isPanel);
  assert.ok(rows.every(z=>allSmall(z.local,rows[0].local)&&z.extraCtPerAxis===[2,1,1][i-1]));
  const interfaces=joins.filter(t=>t.lower===rows[0].id||t.upper===rows[0].id);
  return {level:i,panels:rows.length,levelsMm:rows[0].local,columnPitchMm:maxOf(col,'pitchMm'),
   pitchMm:maxOf(rows,'pitchMm'),minPitchMm:minOf(rows,'minPitchMm'),
   minBeamGapMm:minOf(rows,'beamGapMm'),requiredMm2:maxOf(rows,'requiredMm2'),
   extraCtPerAxis:maxOf(rows,'extraCtPerAxis'),interfaces};
 });
 const minGapMm=min(minOf(zones,'within'),minOf(pj,'beamGapMm'),minOf(all,'envelopeMm'));
 return {counts,mode:mixed?'MIXED':'UNIFORM_14',scheduleHash,byStory,minGapMm,
  levels:all.length+6,hookContacts:(all.length+6)*12,panelBeamPairs:pj.reduce((s,z)=>s+z.pairs,0),
  geometryOnly:'OK',interfaces:joins.length,alternating:joins.length,mismatches:bad.length,
  maxInterfacePitchMm:maxOf(joins,'pitchMm'),maxInterfaceCtPitchMm:max(...joins.flatMap(t=>t.ctPitchMm)),
  minInterfaceEnvelopeMm:minOf(joins,'envelopeMm'),minInterfaceParallelMm:minOf(joins,'parallelMm'),
  allParallelMm:minOf(all,'parallelMm'),marginAtOneMmEachMm:minGapMm-2,
  maxHxMm:maxOf(zones,'hxMm'),outerOnlyPanelNg:pj.filter(z=>z.extraCtPerAxis>0).length};
}

// Reverting only the first panel to the 15.6 mm offset cannot remove
// the interface mismatch without introducing an actual collision.
function reversal(){
 const {j,d,links,levels}=panels.find(v=>v.j.nodeId==='N100');
 const {p}=create({...d,crossTieHookSides:sides},{B:.675,H:.675,length:j.jointPanelHeight,
  count:levels.length,offsets:planes(15.6)});
 const t=p.crossTies.pieces.find(v=>v.mark==='CT4-2'),line=links.beams.find(b=>b.id==='BX10:B11');
 assert.equal(t.sourceIndexOffset,1);close(mm(t.planeOffset),-15.6);
 const station=levels[5],at=station+t.planeOffset;
 const distances=t.path.lines.flatMap(ab=>line.segments.map(seg=>{
  const [a,b]=ab.map(yz=>[at,...yz]);
  const [c,d]=seg.map(([y,z,x])=>[x+j.jointPanelHeight/2,y,z]);
  return mm(segmentClosest(a,b,c,d).distance-(t.diameter+line.diameter)/2);
 }));
 const gapMm=min(...distances);
 close(gapMm,-.3);
 return {panel:j.nodeId,level:6,mark:t.mark,beam:line.id,stationMm:mm(station),offsetMm:mm(t.planeOffset),
  beamMm:mm(line.segments[0][0][2]+j.jointPanelHeight/2),gapMm};
}

const tightened=[review(false,fitCounts),review(false,[58,40,38])];
const mixed=review(true),uniform=review(false),counterexample=reversal();
assert.equal(tightened[0].scheduleHash,fitSchedule);
assert.equal(tightened[1].scheduleHash,'05e824d18b8fb139600442376e0159f8224bb23ef6b880f89bfd7b2220ee1fc7');
for(const [i,v]of tightened.entries()){
 const count=996+12*i;
 assert.deepEqual([v.levels,v.hookContacts,v.panelBeamPairs,v.interfaces,v.alternating,v.mismatches,
  v.outerOnlyPanelNg],[count,12*count,29568,30,30,0,18]);
 assert.ok(allSmall(v.byStory.map(s=>s.pitchMm),[99.5,77,75.5]));
 assert.ok(allSmall(v.byStory.map(s=>s.minBeamGapMm),[1.3,6.19834691,5.69795061]));
 close(v.allParallelMm,i?26.706942616:26.991425375);close(v.minGapMm,1.23202081);
 assert.ok(v.byStory.every(s=>s.columnPitchMm<outerLimit&&s.columnPitchMm+5>outerLimit));
}
assert.equal(mixed.scheduleHash,'31862fd188d3cd87877ad3eeaf92a83204156522205185a639ea6a0b350a361f');
assert.equal(uniform.scheduleHash,'bc1147e391755c5c99775a5584f5113fbda93fcf9653749d2bd7c3f800112947');
for(const v of [mixed,uniform]){
 assert.deepEqual([v.levels,v.hookContacts,v.panelBeamPairs,v.interfaces,v.alternating,v.outerOnlyPanelNg],
  [984,11808,29568,30,30,18]);
 close(v.maxInterfacePitchMm,57.86842105);close(v.minGapMm,1.23202081);
 close(v.allParallelMm,26.95853064);assert.ok(v.marginAtOneMmEachMm<0);
 assert.ok(allSmall(v.byStory.map(s=>s.pitchMm),[99.5,77.5,76]));
}
close(mixed.maxInterfaceCtPitchMm,59.46842105);close(uniform.maxInterfaceCtPitchMm,57.86842105);
close(mixed.minInterfaceEnvelopeMm,12.81710526);close(uniform.minInterfaceEnvelopeMm,16.01710526);
assert.ok(allSmall(uniform.byStory.map(s=>s.minBeamGapMm),[1.3,6.19834691,5.69795061]));
assert.equal(frameHash(model),frame);assert.equal(frameHash(source),originalHash);assert.equal(frameHash(alt),d13Hash);
console.log(JSON.stringify({schema:'rc36-alt3-transition-v1',frame,base:d13Hash,status:'REVIEW_REQUIRED',
 appliedToModel:false,designTransferAllowed:false,fabricationApproved:false,qualifiedCtShearLegs:0,
 qualifiedCtConfinementLegs:0,outerLimitMm:outerLimit,sideBarsChanged:48,
 closureMm:16,uniformOffsetMm:14,mixed,counterexample,uniform,tightened},null,2));
