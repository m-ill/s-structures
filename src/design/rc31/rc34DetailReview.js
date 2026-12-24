import {stableHash} from '../../core/stableHash.js';
import {requiresOffsetAwareDesign} from '../../core/memberDesignGeometry.js';
import {resolveSectionRecord} from '../../materials/registry.js';
import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
import {continuousColumnPairs} from '../rc/continuousColumnPairs.js';
import {detailGeometryInputHash,prepareDetailGeometry,requirePreparedDetailGeometry} from '../rc/preparedDetailGeometry.js';
import {evaluateRcJoint} from '../connection/rcJoint.js';
import {jointTransverseLongitudinalAssembly} from '../connection/jointTransverseLongitudinalAssembly.js';
import {locateCage,panelWitness} from './rc34DetailGeometry.js';
import {frameHash} from './analysis.js';
import {detailCages,sectionAmount,statusOf} from './rc34DetailCage.js';

const eps=1e-10;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<eps;
const ref=d=>d.id+'@'+d.version;
const same=(a,b)=>stableHash(a)===stableHash(b);
const limited={designTransferAllowed:false,fabricationApproved:false,methodReviewRequired:true,
 qualifiedSeismicCredit:false};
const assert=(test,code)=>{if(!test)throw Error('RC34_DETAIL_'+code);};
const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);

// Millimetre trial layout for these six ordered bar pairs only. Never
// change a source plane or silently map an unrelated cage by index.
const pairs=['2:7','3:8','4:9','11:12','13:14','15:16'];
const sourcePlanes=[-.019,-.019,-.019,.019,.019,.019];
const trialPlanes=[-.018,-.018,-.019,.020,.020,.020];

function scope(model){
 const {reinforcement:rows,connections,profiles,splices}=model.designDetails;
 const details=new Map(rows.map(d=>[d.memberId,d])),panels=new Map(connections.map(j=>[j.nodeId,j]));
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const members=new Map(model.members.map(m=>[m.id,m]));
 assert(profiles?.length===1&&profiles[0].structuralSystem==='special-rc-frame'&&!splices?.length&&
  members.size===39&&model.members.length===39&&details.size===39&&rows.length===39&&nodes.size===24&&
  panels.size===18&&connections.length===18&&new Set(rows.map(ref)).size===39&&
  new Set(connections.map(ref)).size===18,'FRAME_SCOPE');
 const continuous=new Map(continuousColumnPairs(model).map(q=>[q.nodeId,q.pairs]));
 assert(continuous.size===12,'COLUMN_PATHS');
 for(const member of members.values()){
  const d=details.get(member.id),a=nodes.get(member.n1),b=nodes.get(member.n2);
  const vertical=member.id.startsWith('C');
  const aligned=vertical?a.x===b.x&&a.y===b.y&&a.z<b.z:
   a.z===b.z&&(a.x===b.x&&a.y<b.y||a.y===b.y&&a.x<b.x);
  assert(aligned&&!member.taper&&!requiresOffsetAwareDesign(member)&&
   !member.localAxis?.refVector&&!member.localAxis?.roll&&member.type==='frame'&&
   resolveSectionRecord(model,member.secId)?.shape==='RECT','ORTHOGONAL_FRAME');
  const tie=d?.stirrups;
  assert(d?.start===0&&d.end===1&&d.barCoating==='uncoated'&&d.lapRequired===false&&
   d.startFabricationShape==='straight'&&d.endFabricationShape==='straight'&&
   d.memberRole===(vertical?'compression-member':'flexural-member')&&d.concreteWeight==='normal'&&
   d.tieClosure==='standard-135'&&d.stirrupForm==='closed-rectangular-two-leg'&&
   close(tie?.diameter,.00953)&&close(tie.area,.00007133)&&close(tie.unitMassKgPerM,.56)&&
   tie.legs===2&&Number.isFinite(tie.spacing)&&tie.spacing>0&&d.crossTieBarPairs?.length>0&&
   d.crossTieHookSides?.length===d.crossTieBarPairs.length&&d.crossTieHookSides.every(s=>s==='left')&&
   d.crossTiePlaneOffsets?.length===d.crossTieBarPairs.length&&
   d.crossTiePlaneOffsets.every(x=>Number.isFinite(+x)&&+x!==0),'STRAIGHT_D10_CAGE');
  if(vertical)assert(same(d.crossTieBarPairs,pairs)&&
   same(d.crossTiePlaneOffsets.map(Number),sourcePlanes),'COLUMN_PLANES');
 }
 const section=m=>resolveSectionRecord(model,m.secId).properties;
 for(const j of connections){
  const arms=model.members.filter(m=>[m.n1,m.n2].includes(j.nodeId));
  const beams=arms.filter(m=>m.id.startsWith('B')),lower=members.get(j.columnMemberId);
  const upper=arms.find(m=>m.id.startsWith('C')&&m.n1===j.nodeId);
  const d=details.get(lower?.id);
  assert(lower?.n2===j.nodeId&&lower.id.startsWith('C')&&[2,3].includes(beams.length)&&
   same(arms.map(m=>m.id).sort(),[...j.memberIds].sort())&&
   j.jointDesignStandard==='KDS-142080-2021-special-frame'&&j.jointTieClosure==='seismic-135'&&
   j.jointCrossTiePattern==='alternating-hook-side'&&j.jointMaterialId===lower.matId&&
   close(j.jointWidth,j.jointDepth)&&close(j.jointWidth,section(lower).B)&&
   close(j.jointDepth,section(lower).H)&&close(j.jointPanelHeight,Math.max(...beams.map(b=>section(b).H)))&&
   beams.every(b=>section(b).B<j.jointWidth)&&
   (!upper||upper.secId===lower.secId&&upper.matId===lower.matId&&
    continuous.get(j.nodeId)?.length===d.bars.length&&continuous.get(j.nodeId).every(pair=>pair.a.barIndex===pair.b.barIndex)),
   'JOINT_CONTINUITY');
  const t=j.reinforcement;
  assert(t?.materialId===d.stirrupMaterialId&&close(t.diameter,d.stirrups.diameter)&&
   close(t.area,d.stirrups.area)&&close(t.unitMassKgPerM,d.stirrups.unitMassKgPerM)&&
   close(j.jointCover,d.cover)&&close(j.jointHookTail,d.tieHookTail)&&
   close(j.jointBendInsideRadius,d.tieBendInsideRadius)&&j.jointClosureCorner===d.tieClosureCorner&&
   close(j.jointClosureSeparation,d.tieClosureSeparation)&&
   same(j.jointCrossTieBarPairs,d.crossTieBarPairs)&&same(j.jointCrossTieHookSides,d.crossTieHookSides)&&
   same(j.jointCrossTiePlaneOffsets?.map(Number)??[],d.crossTiePlaneOffsets.map(Number)),
   'JOINT_CAGE_MATCH');
 }
 return {details,panels,members};
}

// A negative signed distance means the full steel projection straddles
// the support plane. A station wholly inside a panel is counted separately.
function face(p,member,node,side,start,end,limit){
 const {positions}=p.stirrupDistribution;
 const c=p.outerHoop.closureGeometry,{min,max}=c.path.bounds,r=c.diameter/2;
 const edge=x=>side===0?x-start:end-x;
 const gaps=positions.map(edge).filter(v=>v>=-eps&&v<=end-start+eps).sort((a,b)=>a-b);
 assert(gaps.length>1,'BEAM_SPAN');
 const hoop=Math.min(...positions.map(x=>{
  const a=edge(x+min[0]),b=edge(x+max[0]);
  return Math.max(Math.min(a,b),-Math.max(a,b));
 }))-r;
 const crossTie=Math.min(...p.crossTies.pieces.map(t=>Math.min(...positions.map(x=>Math.abs(edge(x+t.planeOffset))))-t.diameter/2));
 const first=gaps[0],farthest=first+(side===0?max[0]:-min[0]);
 const zone=2*p.H,zoneLevels=gaps.filter(g=>g<=zone+eps).length;
 const maxSpacing=Math.max(...gaps.slice(1).map((g,i)=>g-gaps[i]));
 const ok=first<=.05+eps&&farthest<=.05+eps&&maxSpacing<=limit+eps&&zoneLevels>0&&
  zone<=end-start+eps&&zone-gaps[zoneLevels-1]<=limit+eps;
 return {member,node,first,farthest,zone,zoneLevels,maxSpacing,spacingLimit:limit,hoop,crossTie,
  projectionCrosses:Math.min(hoop,crossTie)<-eps,levelsInPanel:positions.filter(x=>edge(x)<-eps).length,
  stationStatus:ok?'OK':'NG'};
}

function quantities(p,start,end){
 const levels=p.stirrupDistribution.positions,outer=p.outerHoop.closureGeometry;
 let ties=0,length=levels.length*outer.geometricCutLength;
 for(const t of p.crossTies.pieces){
  const n=t.distribution?.count??levels.length;
  ties+=n;length+=n*(t.geometricLength??t.cutLength);
 }
 assert(Number.isFinite(length)&&length>0,'STEEL_LENGTH');
 return {levels:levels.length,ties,length,mass:length*.56,
  levelsInPanels:levels.filter(x=>x<start-eps||x>end+eps).length};
}

function measureColumn(p,start,end){
 const levels=p.stirrupDistribution.positions.filter(x=>x>=start-eps&&x<=end+eps);
 const clear=end-start,zone=Math.max(p.B,p.H,clear/6,.45);
 assert(levels.length>1&&clear>zone,'COLUMN_SPAN');
 const first=levels[0]-start,last=end-levels.at(-1);
 const counts=[levels.filter(x=>x<=start+zone+eps).length,levels.filter(x=>x>=end-zone-eps).length];
 return {clear,zone,counts,first,last,zoneStatus:counts.every(n=>n>0)&&
  Math.max(first,last)<=p.stirrupDistribution.spacing/2+eps?'OK':'NOT_CHECKED'};
}

// Only use bar path fragments that physically cover the complete clear span.
function covers(d,p,start,end){
 return p.bars.length===d.bars.length&&d.bars.every((b,i)=>{
  const path=p.bars[i],points=path.points;
  return path.cutLength>0&&points?.length>=2&&points[0][0]<=start+eps&&points.at(-1)[0]>=end-eps&&
   path.segmentErrors?.length===points.length-1&&path.segmentErrors.every(e=>e===0)&&
   points.every(([x,y],j)=>Number.isFinite(x)&&close(y,b.y)&&(!j||x>=points[j-1][0]));
 });
}

// Each physical column path in the panel must cover its entire height
// before the translation-invariant contact proof can be reused there.
function fullPanelBars(paths,m,d,length){
 return d.bars.every((b,i)=>{
  const id=m.id+':B'+(i+1);
  const pieces=paths.barPaths?.filter(p=>p.id===id||p.continuationIds?.includes(id));
  if(pieces?.length!==1)return false;
  const p=pieces[0],line=p.segments?.[0];
  return p.sagitta===0&&p.segments.length===1&&line?.length===2&&
   close(p.diameter,b.diameter)&&line.every(([y,z])=>close(y,b.y)&&close(z,b.z))&&
   close(line[0][2],-length/2)&&close(line[1][2],length/2);
 });
}

function schedule(kind,id,d,start,end,cage,offsets,original){
 const {p,detail}=cage,t=p.stirrupDistribution;
 const bound=p.outerHoop.closureGeometry.path.bounds,r=d.stirrups.diameter/2;
 const a=t.first+Math.min(bound.min[0],...offsets)-r;
 const b=end-start-t.last-Math.max(bound.max[0],...offsets)-r;
 const source=quantities(original,start,end);
 return {kind,id,detailId:ref(d),start,end,count:t.count,spacing:t.spacing,
  first:start+t.first,last:start+t.last,clearStart:a,clearEnd:b,offsets,
  pairs:d.crossTieBarPairs.slice(),tail90:6*d.stirrups.diameter,tail135:d.tieHookTail,
  firstHookSides:d.crossTieHookSides.slice(),firstHookAngles:[135,90],
  original:source,proposed:quantities(p,0,end-start),detail,
  status:statusOf([detail.status,Math.min(a,b)<-eps?'NG':'OK'])};
}

function totals(schedule,key){
 const rows=schedule.map(r=>r[key]);
 return Object.fromEntries(['levels','ties','mass','length','levelsInPanels'].map(k=>[k,sum(rows,k)]));
}

function summary(faces,columns,joints,quantity){
 const directions=columns.flatMap(c=>c.amount.directions);
 return {quantity,faceCount:faces.length,projectionCrossings:faces.filter(f=>f.projectionCrosses).length,
  minimumFaceClearance:Math.min(...faces.map(f=>Math.min(f.hoop,f.crossTie))),
  maxFirstHoop:Math.max(...faces.map(f=>f.first)),maxHoopExtent:Math.max(...faces.map(f=>f.farthest)),
  verifiedFaces:faces.filter(f=>f.status==='OK').length,
  columnCount:columns.length,verifiedColumns:columns.filter(c=>c.status==='OK').length,
  columnDirections:directions.length,outerOnlyShortfalls:directions.filter(r=>r.outerInsufficient).length,
  maxColumnNominalRatio:Math.max(...directions.map(r=>r.ratio)),
  jointCount:joints.length,verifiedJoints:joints.filter(j=>j.status==='OK').length};
}

// Independent, geometry-only proposal. It is never substituted into the
// member or joint design checks and cannot change a model or its verdict.
export function rc34DetailReview(model,preparedDetails){
 const {details,panels,members}=scope(model),sourceHash=frameHash(model);
 const prepared=preparedDetails?requirePreparedDetailGeometry(model,preparedDetails):prepareDetailGeometry(model);
 const source={faces:[],columns:[],joints:[]},candidate={faces:[],columns:[],joints:[],schedule:[],shapes:[]};
 const create=detailCages(),byId=new Map(),chords=new Map();
 for(const m of members.values()){
  const d=details.get(m.id),q=prepared.reinforcement[ref(d)],column=m.id.startsWith('C');
  const lo=panels.get(m.n1),hi=panels.get(m.n2);
  const start=column?(lo?.jointPanelHeight??0)/2:lo.jointWidth/2;
  const end=q.length-(column?hi.jointPanelHeight:hi.jointWidth)/2;
  const {B,H}=q,length=end-start,spacing=d.stirrups.spacing;
  assert(length>0&&q.stirrupDistribution?.positions&&q.outerHoop?.closureGeometry?.path?.status==='OK'&&
   covers(d,q,start,end),'LONGITUDINAL_COVERAGE');
  const offsets=column?trialPlanes.slice():d.crossTiePlaneOffsets.map(Number);
  const bounds=q.outerHoop.closureGeometry.path.bounds;
  // d >= H/2 for the provided opposite half-sections. H/8 is a
  // conservative spacing cap for d/4, not a replacement code equation.
  const limit=Math.min(H/8,8*Math.min(...d.bars.map(b=>b.diameter)),24*d.stirrups.diameter,.3);
  const cap=column?spacing:Math.min(spacing,limit,2*(.05-Math.max(-bounds.min[0],bounds.max[0])));
  let count=Math.ceil(length/cap-eps);
  if(column&&count%2)count++;
  assert(count>=2&&count<=200,'CAGE_COUNT');
  const trial=create(d,{B,H,length,count,offsets});
  const row=schedule(column?'column':'beam',m.id,d,start,end,trial,offsets,q);
  chords.set(row.id,locateCage(model,m,d,row,trial.p,candidate.shapes));
  candidate.schedule.push(row);byId.set(m.id,row);
  if(column){
   const measure=measureColumn(q,start,end),proposal=measureColumn(trial.p,0,length);
   source.columns.push({member:m.id,...measure,amount:sectionAmount(model,m,d,q),
    status:'NOT_CHECKED',reason:'FIXED_DOUBLE_135_CROSS_TIES'});
   const amount=sectionAmount(model,m,d,trial.p);
   candidate.columns.push({member:m.id,...proposal,amount,detail:row.detail,
    status:statusOf([row.status,proposal.zoneStatus,amount.nominalStatus])});
  }else{
   assert(close(start,d.anchorageStartCriticalX)&&close(end,d.anchorageEndCriticalX)&&
    d.bars.some(b=>b.y>0)&&d.bars.some(b=>b.y<0),'BEAM_FACE');
   for(const [side,node] of [m.n1,m.n2].entries()){
    const a=face(q,m.id,node,side,start,end,limit),b=face(trial.p,m.id,node,side,0,length,limit);
    source.faces.push({...a,status:'NOT_CHECKED',reason:'MEMBER_HOOPS_ENTER_PANEL'});
    candidate.faces.push({...b,status:statusOf([b.stationStatus,row.status,b.projectionCrosses?'NG':'OK'])});
   }
  }
 }
 for(const j of panels.values()){
  const m=members.get(j.columnMemberId),d=details.get(m.id),q=prepared.connections[ref(j)];
  const {B,H}=q,length=j.jointPanelHeight,count=q.stirrupDistribution.count;
  assert(count%2===0&&count>=2&&count<=200&&close(length/count,j.reinforcement.spacing)&&
   close(j.jointFirstStart,length/count/2)&&close(j.jointFirstEnd,length/count/2),'UNIFORM_EVEN_PANEL');
  const offsets=trialPlanes.slice();
  const trial=create(d,{B,H,length,count,offsets});
  const row=schedule('joint',j.nodeId,d,0,length,trial,offsets,q);
  row.connectionId=ref(j);
  chords.set(row.id,locateCage(model,m,d,row,trial.p,candidate.shapes));
  candidate.schedule.push(row);
  const checks=evaluateRcJoint(model,j,null,{preparedJoint:q}),paths=checks['joint-bar-congestion'];
  const assembly=jointTransverseLongitudinalAssembly(trial.p,paths);
  const amount=sectionAmount(model,m,d,trial.p);
  const faces=candidate.faces.filter(f=>f.node===j.nodeId);
  const links=candidate.columns.filter(c=>j.memberIds.includes(c.member)).map(c=>{
   const r=byId.get(c.member),below=c.member===m.id;
   const separation=below?r.clearEnd+row.clearStart:row.clearEnd+r.clearStart;
   const pitch=(r.spacing+row.spacing)/2;
   const match=same(r.pairs,row.pairs)&&same(r.offsets,row.offsets)&&same(r.firstHookSides,row.firstHookSides)&&
    r.count%2===0&&row.count%2===0;
   return {member:r.id,below,separation,pitch,alternationContinuous:match,
    status:statusOf([c.status,match?'OK':'NOT_CHECKED',
     separation>=-eps&&pitch<=Math.min(c.amount.maxPitch,amount.maxPitch)+eps?'OK':'NG'])};
  });
  assert(links.length+faces.length===j.memberIds.length&&faces.length>=2&&links.length>=1,'PANEL_LINKS');
  const current=Object.fromEntries(['joint-confinement','joint-hoop-detail','joint-anchorage','joint-bar-congestion']
   .map(k=>[k,checks[k]?.status??'NOT_CHECKED']));
  source.joints.push({node:j.nodeId,current,amount:sectionAmount(model,m,d,q),
   status:'NOT_CHECKED',reason:'DOUBLE_135_HOOK_SIDE_REVERSAL_ONLY'});
  const clearances=assembly.checks.filter(c=>c.barId?.startsWith('B')).map(c=>c.clearanceLowerBound);
  candidate.joints.push({node:j.nodeId,links,beams:faces.map(f=>f.member),amount,
   beamClearanceLowerBound:clearances.length&&clearances.every(Number.isFinite)?Math.min(...clearances):null,
   witness:panelWitness(j.nodeId,assembly),assembly:assembly.status,pathCount:assembly.checks.length,
   status:statusOf([row.status,amount.nominalStatus,paths.status,current['joint-anchorage'],
    assembly.status,fullPanelBars(paths,m,d,length)?'OK':'NOT_CHECKED',...links.map(l=>l.status),...faces.map(f=>f.status)])});
 }
 const {schedule:rows,faces,columns,joints}=candidate;
 assert(rows.length===57&&faces.length===42&&columns.length===18&&joints.length===18&&
  sourceHash===frameHash(model),'COVERAGE');
 source.summary=summary(source.faces,source.columns,source.joints,totals(rows,'original'));
 candidate.summary=summary(faces,columns,joints,totals(rows,'proposed'));
 const gaps=rows.map(r=>r.detail.maxSupportedClear);
 const clearances=[...rows.map(r=>r.hoopCrossTie),...joints.map(j=>j.witness)]
  .filter(c=>Number.isFinite(c?.lowerBound)).sort((a,b)=>a.lowerBound-b.lowerBound);
 Object.assign(candidate.summary,{
  criticalClearance:clearances[0]??null,
  maxSupportedClear:gaps.every(Number.isFinite)?Math.max(...gaps):null,
  hookContacts:rows.reduce((n,r)=>n+r.detail.hookContacts,0),
  massChange:candidate.summary.quantity.mass-source.summary.quantity.mass,
  panelInterfaces:sum(joints.map(j=>({n:j.links.length})),'n'),
  maxColumnPanelPitch:Math.max(...joints.flatMap(j=>j.links.map(l=>l.pitch)))});
 const status=statusOf([...faces,...columns,...joints,...rows].map(r=>r.status));
 candidate.placement={
  geometryInputHash:prepared.inputHash,appliedToModel:false,appliedToAnalysis:false,
  longitudinalBars:'source member bar centres and diameters, unchanged',
  hoop:'source D10 hoop, cover, bend and closure, redistributed at half pitch from clear faces',
  beamPlanes:'source crossTiePlaneOffsets',
  columnAndPanel:{pairs:pairs.slice(),sourceOffsets:sourcePlanes.slice(),proposedOffsets:trialPlanes.slice(),
   basis:'trial clearance study, signed local x from each hoop station, m'},
  criticalChord:chords.get(clearances.find(r=>r.kind==='hoop-cross-tie')?.id)??null};
 const scheduleHash=stableHash([sourceHash,rows,candidate.shapes]);
 const modelDetailHash=stableHash(model.members.map(m=>[m,resolveSectionRecord(model,m.secId),details.get(m.id)]));
 return {...source,...limited,sourceHash,modelDetailHash,status:'NOT_CHECKED',units:{length:'m',area:'m2',mass:'kg'},
  references:getKcscRuleSources(['142001','142050','142080']),
  candidate:{...candidate,...limited,status,sourceHash,scheduleHash,modelDetailHash,appliedToModel:false,
   scope:'physical clear spans and joint panels with alternating 135/90 ends, zero-based first level 135/90, next 90/135',
   outstanding:['independent detailing method review','seismic material certificates and capacity design',
    'construction tolerances and installation','transfer to fabrication and reanalysis']}};
}
// Preserve the criterion multiset, including both faces and repeated
// criteria. A duplicate must never stand in for a missing dimension.
const commonIds=['seismic-hook-tail','tie-yield-strength','concrete-strength'];
const columnIds=[...commonIds,'column-dimension','column-aspect','column-minimum-ratio',
 'column-maximum-ratio','column-unconfined-cover','column-horizontal-support-spacing',
 'column-hoop-spacing','column-nominal-hoop-area','column-nominal-hoop-area'].sort();
const beamIds=[...commonIds,'beam-axial-load','beam-width','beam-width-to-depth','beam-width-at-support',
 ...['bottom','top'].flatMap(face=>['beam-continuous-face-bars','beam-minimum-face-steel',
  'beam-maximum-face-ratio'].map(id=>id+'@'+face)),
 'beam-reversal-capacity','beam-continuous-capacity','beam-clear-span',
 'beam-hoop-spacing','beam-first-hoop','beam-first-hoop'].sort();

// Bind a per-member, load-independent geometry check to actual strength
// results. Keep the source method flag on each row, including numeric passes.
export function rc34DetailCoverage(model,review,run){
 const hash=frameHash(model),{details}=scope(model),c=review.candidate;
 const p=c.placement,g=p?.columnAndPanel;
 assert(p?.appliedToModel===false&&p.appliedToAnalysis===false&&p.geometryInputHash===detailGeometryInputHash(model)&&
  g&&same(g.pairs,pairs)&&same(g.sourceOffsets,sourcePlanes)&&same(g.proposedOffsets,trialPlanes)&&
  c.schedule.every(r=>r.kind==='beam'?same(r.offsets,details.get(r.id).crossTiePlaneOffsets.map(Number)):
   same(r.pairs,pairs)&&same(r.offsets,trialPlanes)),'COVERAGE_PLANES');
 const detailHash=stableHash(model.members.map(m=>[m,resolveSectionRecord(model,m.secId),details.get(m.id)]));
 assert(run?.sourceHash===hash&&review.sourceHash===hash&&c.sourceHash===hash&&
  review.modelDetailHash===detailHash&&c.modelDetailHash===detailHash&&
  c.scheduleHash===stableHash([hash,c.schedule,c.shapes])&&c.appliedToModel===false&&
  c.designTransferAllowed===false&&c.qualifiedSeismicCredit===false,'COVERAGE_SOURCE');
 const ids=new Set(model.loadCombinations.filter(v=>v.type==='strength').map(v=>v.id));
 const selected=run.rows.filter(r=>r.checkId==='rc-confinement'&&ids.has(r.comboId));
 const byKey=new Map(selected.map(r=>[r.comboId+'|'+r.entityId,r]));
 assert(ids.size===18&&selected.length===702&&byKey.size===702,'STRENGTH_ROWS');
 const counters=()=>({rows:0,numericPass:0,geometryCovered:0,methodReview:0});
 const roles={column:counters(),beam:counters()};
 for(const [member,d] of details){
  const column=d.memberRole==='compression-member';
  const totals=column?roles.column:roles.beam;
  const schedule=c.schedule.find(r=>r.id===member);
  const ties=column?c.columns.filter(v=>v.member===member):c.faces.filter(v=>v.member===member);
  const joints=c.joints.filter(j=>j.beams.includes(member)||j.links.some(r=>r.member===member));
  assert(schedule?.detailId===ref(d)&&ties.length===(column?1:2)&&
   joints.length===(column&&member[1]==='1'?1:2),'MEMBER_SCOPE');
  const covered=schedule.status==='OK'&&[...ties,...joints].every(r=>r.status==='OK');
  for(const id of ids){
   const row=byKey.get(id+'|'+member),checks=row?.specialFrame;
   const expected=column?columnIds:beamIds;
   assert(row&&Array.isArray(checks)&&checks.length===expected.length&&
    checks.map(q=>q.id+(q.face==null?'':'@'+q.face)).sort().every((id,i)=>id===expected[i]),'SPECIAL_FRAME_ROWS');
   const pitch=checks.find(q=>q.id===(column?'column-hoop-spacing':'beam-hoop-spacing'));
   const pair=checks.filter(q=>q.id===(column?'column-nominal-hoop-area':'beam-first-hoop'));
   const original=column?review.columns.find(v=>v.member===member).amount.directions:review.faces.filter(v=>v.member===member);
   assert(close(pitch?.provided,d.stirrups.spacing)&&pair.length===2&&pair.every((q,i)=>column?
    close(q.provided,original[i].nominal*1e6)&&close(q.limit,original[i].required*1e6):
    close(q.provided,original[i].first)&&close(q.limit,.05)),'NUMERIC_SOURCE');
   totals.rows++;
   if(row.review)totals.methodReview++;
   if(row.status==='OK'&&!row.incomplete&&Number.isFinite(row.ratio)&&row.ratio<=1+eps&&
    checks.every(q=>q.status==='OK'&&Number.isFinite(q.ratio)&&q.ratio<=1+eps)){
    totals.numericPass++;
    if(covered)totals.geometryCovered++;
   }
  }
 }
 const total=Object.fromEntries(Object.keys(roles.beam).map(k=>[k,roles.beam[k]+roles.column[k]]));
 return {...limited,sourceHash:hash,modelDetailHash:detailHash,scheduleHash:c.scheduleHash,roles,total,
  geometryStatus:total.geometryCovered===702&&c.status==='OK'?'OK':'NOT_CHECKED',
  sourceRowsReclassified:0,scope:'numeric strength checks and separate geometry proposal, no qualification transfer'};
}
