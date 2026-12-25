import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {prepareDetailGeometry} from '../../src/design/rc/preparedDetailGeometry.js';
import {evaluateRcJoint} from '../../src/design/connection/rcJoint.js';
import {jointTransverseLongitudinalAssembly} from '../../src/design/connection/jointTransverseLongitudinalAssembly.js';
import {detailCages,sectionAmount} from '../../src/design/rc31/rc34DetailCage.js';
import {locateCage,panelWitness} from '../../src/design/rc31/rc34DetailGeometry.js';
import {rc34DetailReview} from '../../src/design/rc31/rc34DetailReview.js';
import {studyFrame,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';

// Laboratory comparison on a frozen input. No modification of RC34/35
// source, no propagation into the frame, capacity checks or shop drawings.
const [command,file,...extra]=process.argv.slice(2);
assert.ok(['run','check'].includes(command)&&file?.endsWith('.json')&&!extra.length);
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const reference=read(new URL('../../verification/evidence/rc35/detail-R35.json',import.meta.url));
const planes={
 base:[-18,-18,-19,20,20,20],
 whole:[-18,-17,-19,20,20,20],
 whole2:[-18,-17,-18,20,20,20],
 half:[-18,-16.5,-18.5,20,20,20],
 tenth:[-18,-16.5,-18.4,19.9,19.9,19.9],
 edge:[-18,-16.5,-18.43065,19.9,19.9,19.9]
};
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
function validate(r) {
 assert.ok(r.detail.status==='OK'&&r.status==='OK');
 assert.deepEqual(Object.keys(r.detail.checks).sort(),checks);
 assert.ok(checks.every(k=>r.detail.checks[k]==='OK'));
 assert.ok(Math.min(r.clearStart,r.clearEnd)>=0&&r.detail.hoopCrossTieClearanceLowerBound>0);
 assert.ok(r.detail.maxSupportedClear>0&&r.detail.maxSupportedClear<=.15);
}
function replay(name,planesMm){
 const schedule=structuredClone(frozen.schedule),shapes=[],panels=[],rows=new Map();
 const groups={column:[],joint:[],beam:[]};
 const offsets=planesMm.map(n=>n/1000);
 let links=0;
 for(const row of schedule){
  const joint=row.kind==='joint',j=joint?nodes.get(row.id):null;
  const m=members.get(joint?j.columnMemberId:row.id),d=bars.get(m.id);
  const {B,H}=geometries.get(m.id),length=row.end-row.start;
  const changed=row.kind!=='beam';
  if(joint){close(B,j.jointWidth);close(H,j.jointDepth);close(length,j.jointPanelHeight);}
  if(changed){
   assert.deepEqual(row.offsets,planes.base.map(n=>n/1000));
   assert.deepEqual(row.pairs,d.crossTieBarPairs);
   assert.equal(row.count%2,0);
   row.offsets=[...offsets];
  }
  const {p,detail}=create(d,{B,H,length,count:row.count,offsets:row.offsets});
  const t=p.stirrupDistribution,outer=p.outerHoop.closureGeometry;
  close(t.spacing,row.spacing);close(row.start+t.first,row.first);close(row.start+t.last,row.last);
  const radius=d.stirrups.diameter/2;
  row.clearStart=t.first+Math.min(outer.path.bounds.min[0],...row.offsets)-radius;
  row.clearEnd=length-t.last-Math.max(outer.path.bounds.max[0],...row.offsets)-radius;
  let total=t.positions.length*outer.geometricCutLength,ties=0;
  for(const s of p.crossTies.pieces){
   const n=s.distribution.count;ties+=n;total+=s.geometricLength*n;
  }
  assert.equal(ties,row.proposed.ties);close(total,row.proposed.length);
  row.detail=detail;validate(row);
  locateCage(model,m,d,row,p,shapes);
  groups[row.kind].push(row);
  if(!changed)continue;
  const amount=sectionAmount(model,m,d,p);
  assert.equal(amount.nominalStatus,'OK');
  assert.equal(amount.qualifiedSeismicCredit,false);
  rows.set(row.id,{row,amount});
  if(!joint)continue;
  const assembly=jointTransverseLongitudinalAssembly(p,paths.get(row.id));
  assert.equal(assembly.status,'OK');
  assert.ok(assembly.checks.length>0);
  const w=panelWitness(row.id,assembly);
  assert.ok(w&&w.lowerBound>0&&w.upperBound>=w.lowerBound-1e-12);
  panels.push({node:row.id,bar:w.bar,mark:w.mark,stationIndex:w.level,hoopMm:mm(w.station),
   minMm:mm(w.lowerBound),upperMm:mm(w.upperBound)});
  for(const id of j.memberIds.filter(k=>k.startsWith('C'))){
   const other=rows.get(id),below=id===m.id,col=other.row;
   assert.equal(col.kind,'column');
   const sep=below?col.clearEnd+row.clearStart:row.clearEnd+col.clearStart;
   assert.ok(sep>0&&(col.spacing+row.spacing)/2<=Math.min(other.amount.maxPitch,amount.maxPitch)+1e-10);
   for(const key of ['pairs','offsets','firstHookSides'])assert.deepEqual(col[key],row[key]);
   links++;
  }
 }
 const scheduleHash=stableHash([frame,schedule,shapes]);
 if(name==='base')assert.equal(scheduleHash,frozen.scheduleHash);
 assert.deepEqual(Object.values(groups).map(v=>v.length),[18,18,21]);
 assert.equal(links,30);assert.equal(panels.length,18);
 const summary=Object.fromEntries(Object.entries(groups).map(([key,values])=>[key,{
  count:values.length,minHoopTieMm:mm(Math.min(...values.map(r=>r.detail.hoopCrossTieClearanceLowerBound))),
  minEndMm:mm(Math.min(...values.flatMap(r=>[r.clearStart,r.clearEnd]))),
  maxSupportedClearMm:mm(Math.max(...values.map(r=>r.detail.maxSupportedClear)))
 }]));
 const floors=[1,2,3].map(i=>{
  const a=panels.filter(t=>t.node.startsWith('N'+i));
  assert.equal(a.length,6);return Math.min(...a.map(t=>t.minMm));
 });
 const minMm=Math.min(...floors,...Object.values(summary).map(r=>r.minHoopTieMm));
 return {name,planesMm,scheduleHash,summary,links,floors,minMm,panels};
}
const results=Object.entries(planes).map(([name,offsets])=>{
 const z=replay(name,offsets);
 console.log('Checked 57 geometry rows',name,z.minMm);
 return z;
});
assert.equal(stableHash(model),before);
assert.equal(stableHash([frame,frozen.schedule,frozen.shapes]),frozen.scheduleHash);
const result={schema:'rc35-plane-sensitivity-v1',trial:'R35',sourceHash:frame,modelDetailHash:baseline.modelDetailHash,
 status:'REVIEW_REQUIRED',designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED',
 fabricationApproved:false,qualifiedSeismicCredit:false,sourceRowsReclassified:0,appliedToModel:false,
 selected:false,appliedToAnalysis:false,geometryOnly:true,methodReviewRequired:true,
 pairs:frozen.placement.columnAndPanel.pairs,faces:frozen.faces.length,results};
assert.deepEqual(results.map(r=>r.minMm),[.53297872,1.30948562,1.4493557,1.80948562,1.84825758,1.87882645]);
for(const mutate of [r=>r.detail.checks.outerCrossTie='NG',r=>r.detail.maxSupportedClear=.1501,
 r=>r.clearStart=-.001,r=>r.detail.hoopCrossTieClearanceLowerBound=0,r=>delete r.detail.checks.lateralSupport]){
 const r=structuredClone(frozen.schedule[0]);
 mutate(r);assert.throws(()=>validate(r));
}
if(command==='run')writeFileSync(file,JSON.stringify(result)+'\n',{flag:'wx'});
else assert.deepEqual(read(file),result);
console.log('R35 geometry',command,'complete. No transfer.');
