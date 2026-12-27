// Fixed synthetic J37 only. Run from the repository root. These are two
// different counterexamples. Neither is the supplemental fabrication schedule.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const args=process.argv.slice(2);
assert.ok(args.length>=1&&args.length<=2&&new Set(args).size===args.length&&
 args.every(x=>['--check','--json'].includes(x)),
 'node tools/elastic/rc37-native-difference.mjs --check [--json]');
const src=name=>import(pathToFileURL(resolve('src',name+'.js')));
const {stableHash}=await src('core/stableHash');
const {createProductBook,extractProductModel}=await src('ui/indexNativePersistence');
const {trial37}=await src('design/rc31/rc37Model');
const {frameHash}=await src('design/rc31/analysis');
const {prepareDetailGeometry}=await src('design/rc/preparedDetailGeometry');
const {evaluateProvidedJointHoopDetail}=await src('design/connection/kdsJointHoops');
const {detailCages}=await src('design/rc31/rc34DetailCage');
const {jointDetails37,assertDetail37}=await src('design/rc31/rc37Joints');

const frame='ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69';
const schedule='66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6';
const resetIds=['C301','C311','N201','N211','N301','N311'];
const {abs,min,PI}=Math,mm=x=>1000*x;
const close=(x,y)=>assert.ok(Number.isFinite(x)&&abs(x-y)<1e-6,'unexpected value '+x+' versus '+y);
const round=x=>{assert.ok(Number.isFinite(x));return +x.toFixed(6);};
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;

function native(){
 // Use an actual serialized product Book round trip, not a replacement
 // prepared object or a substituted set of supplemental stations.
 const book=createProductBook(trial37(),{fixtureVersion:'rc34-column-study-v1',
  title:'3층 RC J37 탄성검산 · 상세표 별도 · 설계 전송 금지'});
 const m=extractProductModel(JSON.stringify(book));
 assert.equal(frameHash(m),frame);
 const g=prepareDetailGeometry(m);
 const members=m.designDetails.reinforcement.filter(d=>d.memberId.startsWith('C'));
 const panels=m.designDetails.connections;
 assert.equal(members.length,18);
 assert.equal(panels.length,18);
 const items=[...members,...panels].map(d=>{
  const panel=!!d.nodeId,id=d.nodeId??d.memberId;
  const p=(panel?g.connections:g.reinforcement)[d.id+'@'+d.version];
  const {count,positions}=p.stirrupDistribution;
  const h=p.outerHoop.closureGeometry,checks=h.crossTieAssembly.checks;
  assert.equal(count,panel?12:id[1]==='1'?52:43);
  assert.equal(positions.length,count);
  for(const k of [3,5,7])close(mm(h.path.primitives[k].radius-h.diameter/2),25.4);
  assert.equal(p.crossTies.pieces.length,panel?12:6);
  assert.equal(checks.length,p.crossTies.pieces.length);
  for(const t of p.crossTies.pieces){
   assert.equal(t.hookAngle,135);
   assert.equal(t.path.arcs.length,2);
   for(const arc of t.path.arcs)close((arc.hi-arc.lo)*180/PI,135);
  }
  const gap=field=>round(min(...checks.map(c=>mm(c[field]-c.requiredDistance))));
  const lower=gap('centerlineLowerBound'),upper=gap('centerlineUpperBound');
  assert.ok(lower<=upper);
  const expected=['C301','C311'].includes(id)?'OK':'NG';
  const badMarks=checks.filter(c=>c.status==='NG').map(c=>c.tie).sort();
  const suffix=panel?(resetIds.includes(id)?'-2':'-1'):'';
  assert.deepEqual(badMarks,expected==='OK'?[]:['CT3'+suffix,'CT6'+suffix]);
  assert.equal(h.crossTieAssembly.status,expected);
  assert.equal(h.assemblyStatus,expected);
  assert.equal(h.crossTieAssembly.fabricationApproved,false);
  assert.ok(expected==='OK'?lower>0:upper<0);
  if(panel){
   const q=evaluateProvidedJointHoopDetail(m,d,{preparedJoint:p});
   assert.equal(q.status,'NG');
   assert.equal(q.reason,'JOINT_TRANSVERSE_ASSEMBLY_COLLISION');
   assert.equal(q.incomplete,true);
  }
  return {id,count,outerVsCT:expected,badMarks,gapLowerMm:lower,gapUpperMm:upper,
   stations:positions.map(t=>round(mm(t)))};
 }).sort(byId);
 assert.equal(new Set(items.map(t=>t.id)).size,36);
 assert.equal(frameHash(m),frame);
 return {digest:stableHash(items),panelCollision:items.filter(t=>t.id.startsWith('N')&&t.outerVsCT==='NG').length,
  columnCollision:items.filter(t=>t.id.startsWith('C')&&t.outerVsCT==='NG').length,
  columnWithoutThisCollision:items.filter(t=>t.outerVsCT==='OK').map(t=>t.id),
  ctAnglesDeg:[135,135],bodyInsideRadiusMm:25.4,panelReason:'JOINT_TRANSVERSE_ASSEMBLY_COLLISION',
  rows:items.map(({stations,...item})=>item)};
}

// Independent check of the two straight tails. Their closest points must
// lie strictly inside the segments. The witness needs no rounded chords,
// no assumption of uniform pitch, and no hemispherical cut-end model.
function tailGap(hoop,t){
 const h=hoop.path.primitives[t.sourceMark==='CT3'?0:10];
 const line=t.path.primitives[4];
 assert.equal(h.kind,'line');
 assert.equal(line.kind,'line');
 const sub=(a,b)=>a.map((x,k)=>x-b[k]);
 const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
 const p=h.start.slice(),q=line.start.slice();
 q[0]+=t.planeOffset;
 const u=sub(h.end,h.start),v=sub(line.end,line.start),w=sub(p,q);
 const a=dot(u,u),b=dot(u,v),c=dot(v,v),d=dot(u,w),e=dot(v,w);
 const den=a*c-b*b;
 assert.ok(den>0);
 const s=(b*e-c*d)/den,r=(a*e-b*d)/den;
 assert.ok(s>0&&s<1&&r>0&&r<1);
 const v1=p.map((x,i)=>x+u[i]*s),v2=q.map((x,i)=>x+v[i]*r);
 const gap=mm(Math.hypot(...sub(v1,v2))-(hoop.diameter+t.diameter)/2);
 close(gap,-4.463702587393852);
 return round(gap);
}

function phaseReset(){
 // Start afresh. Use a fully reconstructed schedule, never inferred from
 // Book spacing. In this deliberate error the side is changed while the
 // end carrying the 135 degree hook is reset to local phase zero.
 const m=trial37(),detail=jointDetails37();
 assertDetail37(detail);
 assert.equal(frameHash(m),frame);
 assert.equal(detail.source,frame);
 assert.equal(detail.schedule,schedule);
 assert.equal(detail.status,'REVIEW_REQUIRED');
 for(const key of ['appliedToModel','fabricationApproved','designTransferAllowed'])
  assert.equal(detail[key],false);
 const zones=[...detail.columns,...detail.panels].sort(byId);
 const alternates=zones.filter(v=>v.firstPhase===1);
 assert.deepEqual(alternates.map(v=>v.id),resetIds);
 assert.equal(zones.length,36);
 const create=detailCages({bodyFactor:3});
 const expected=['right','right','right','left','left','left'];
 assert.deepEqual(detail.declaration.firstSides,expected);
 const items=alternates.map(zone=>{
  const id=zone.id;
  const j=zone.inside?m.designDetails.connections.find(t=>t.nodeId===id):null;
  const d=m.designDetails.reinforcement.find(t=>t.memberId===(j?.columnMemberId??id));
  const rawSides=j?.jointCrossTieHookSides??d.crossTieHookSides;
  assert.deepEqual(rawSides,detail.proof.phases[1].paths.map(t=>t.side));
  const offsets=(j?.jointCrossTiePlaneOffsets??d.crossTiePlaneOffsets).map(Number);
  const args={length:zone.lengthMm/1000,count:zone.count,offsets,B:.675,H:.675};
  const scheduled=create({...d,crossTieHookSides:expected},args);
  const reset=create({...d,crossTieHookSides:rawSides},args);
  assert.equal(scheduled.detail.status,'OK');
  assert.ok(scheduled.detail.hoopCrossTieClearanceLowerBound>0);
  assert.equal(reset.detail.checks.outerCrossTie,'NG');
  const hoop=reset.p.outerHoop.closureGeometry;
  for(const i of [3,5,7])close(mm(hoop.path.primitives[i].radius-hoop.diameter/2),38.1);
  const ties=reset.p.crossTies.pieces;
  assert.equal(ties.length,12);
  assert.equal(scheduled.p.crossTies.pieces.length,12);
  // Compare the same physical side at the same local station. The main
  // straight body stays put but BOTH end angles are interchanged.
  for(const t of ties){
   const phase=1-t.sourceIndexOffset;
   const actual=scheduled.p.crossTies.pieces.find(x=>
    x.sourceMark===t.sourceMark&&x.sourceIndexOffset===phase);
   assert.equal(t.hookSide,actual.hookSide);
   assert.deepEqual(t.bars,actual.bars);
   assert.deepEqual(t.path.primitives[2],actual.path.primitives[2]);
   close(t.planeOffset,actual.planeOffset);
   assert.deepEqual(actual.hookAngles,phase?[90,135]:[135,90]);
   assert.deepEqual(t.hookAngles,actual.hookAngles.toReversed());
  }
  const cuts=ties.filter(t=>t.sourceIndexOffset===1&&['CT3','CT6'].includes(t.sourceMark));
  assert.deepEqual(cuts.map(t=>t.sourceMark),['CT3','CT6']);
  const clashMm=cuts.map(t=>tailGap(hoop,t));
  close(mm(reset.detail.hoopCrossTieWitness.upperBound),clashMm[0]);
  const stations=zone.locations.filter(t=>t.level%2===0);
  assert.ok(stations.length===zone.count/2&&stations.every(s=>s.phase===0));
  const first=stations[0];
  return {id,levels:zone.count,affectedLevels:stations.length,firstLevel:first.level,
   firstHoopMm:round(first.zMm),ct3Mm:round(first.zMm+mm(cuts[0].planeOffset)),
   ct6Mm:round(first.zMm+mm(cuts[1].planeOffset)),clashMm};
 });
 assert.equal(frameHash(m),frame);
 assertDetail37(detail);
 const affectedLevels=items.reduce((s,v)=>s+v.affectedLevels,0);
 assert.equal(affectedLevels,62);
 return {digest:stableHash(items),affectedLevels,tailWitnesses:2*affectedLevels,
  correctFirstHooksDeg:[90,135],resetFirstHooksDeg:[135,90],
  correctFirstPhase:1,wrongFirstPhase:0,bodyInsideRadiusMm:38.1,rows:items};
}

const a=native(),b=phaseReset();
// Native digest includes each uniform station as well as its zone result.
// The other digest includes the two analytically checked witnesses per
// affected zone. Only the recorded millimetres are rounded to 1e-6 mm.
assert.equal(a.digest,'9a1324086688b3c31e34413a2432a99c6b149ea2d8de1b81be241755d65c40dd');
assert.equal(b.digest,'07b35138580f98cb6fee12212ab2b01560192f0217fc812c52cccf264e019734');
assert.equal(a.panelCollision,18);
assert.equal(a.columnCollision,16);
assert.deepEqual(a.columnWithoutThisCollision,['C301','C311']);
const result={schema:'rc37-native-difference-v1',frame,schedule,
 status:'REVIEW_REQUIRED',appliedToModel:false,fabricationApproved:false,
 designTransferAllowed:false,scheduleInBook:false,creditedShearLegs:0,
 native:a,counterfactualPhaseReset:b};
if(args.includes('--json')){
 console.log(JSON.stringify(result,null,2));
}else{
 console.log('Verified two separate J37 counterexamples. REVIEW_REQUIRED');
 console.log('Native Book collisions in 18/18 panels and 16/18 columns.',a.digest);
 console.log('Phase reset in 6 zones at 62 levels with 124 tail clashes.',b.digest);
}
