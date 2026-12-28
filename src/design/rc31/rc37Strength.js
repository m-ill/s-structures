// Recalculate strength at co-located (N, My, Mz, T), with the corresponding
// direct or transferred force vector. A low capacity ratio does not resolve
// a §4.4.2 exceedance. These are selected sections, not a continuous proof.
import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {evaluateJointCongestion} from '../connection/jointCongestion.js';
import {evaluateJointHookAnchorage} from '../connection/jointHookAnchorage.js';
import {frameHash} from './analysis.js';
import {seismicMembers,sectionProbe} from './rc34SeismicJointSection.js';
import {jointShearTrial} from './rc34SeismicJointShear.js';
import {rc34JointBounds} from './rc34SeismicJoint.js';
import {nominalTie36} from './rc36TieShear.js';
import {segment,peakValues} from './rc35Intervals.js';
import {studyCases} from './rc35Models.js';
import {J37,basis37,trial37,require37 as need} from './rc37Model.js';
import {blocked37,moment37} from './rc37Scope.js';
import {assertDetail37} from './rc37Joints.js';

const {min,max,abs}=Math;
const close=(a,b)=>need(Number.isFinite(a)&&abs(a-b)<1e-7,'CAPACITY_CROSS_CHECK');
const stats=()=>({count:0,over:0,ratio:0,at:null});
function record(v,ratio,at){
 need(Number.isFinite(ratio)&&ratio>=0,'RATIO');
 v.count++;
 if(ratio>1)v.over++;
 if(ratio>v.ratio){v.ratio=ratio;v.at=at;}
}
// Ductility can govern even if the demand/capacity ratio is below one.
// Keep actual section failures distinct from exceeded sufficient bounds.
export function sectionSample37(v){
 need(['OK','NG'].includes(v.status)&&Number.isFinite(v.ratio)&&v.ratio>=0&&
  (v.status==='NG'||v.ratio<=1),'SECTION');
 return {status:v.status,ratio:v.ratio,reason:v.reason??null};
}
function sample(group,v,at){
 record(group,v.ratio,at);
 group.failures??=0;
 if(v.status==='NG'){
  group.failures++;
  group.firstFailure??={...at,...v};
 }
}
function totals(){
 return {sections:stats(),columns:stats(),beams:stats(),atFaces:stats(),critical:stats(),nonzero:stats(),
  columnShear:stats(),beamShear:stats(),sensitivity:stats(),torsion:stats(),panel:stats(),hierarchy:stats(),
  axialTrigger:0,atBasicCritical:stats()};
}

function barDevelopment(model){
 const joints=model.designDetails.connections.map(j=>{
  const g=evaluateJointCongestion(model,j),a=evaluateJointHookAnchorage(model,j);
  need(g.status==='OK'&&g.pairCount===703&&g.barPaths.length===38&&a.status==='OK'&&
   a.checks.length===22&&a.checks.every(t=>t.status==='OK'),'LONGITUDINAL');
  const straight=a.checks.filter(t=>t.anchoragePath==='straight'),through=a.checks.filter(t=>t.anchoragePath==='through');
  for(const r of straight){
   need(r.contained&&r.farFaceReached&&r.required>0,'ANCHOR');
   close(r.ratio,r.required/r.available);
  }
  for(const r of through)close(r.ratio,r.requiredDepth/r.columnDepth);
  const high=rows=>max(0,...rows.map(t=>t.ratio));
  return {node:j.nodeId,straight:straight.length,through:through.length,straightRatio:high(straight),
   throughRatio:high(through),pairs:g.pairCount,gapMm:g.minimum.clearance*1000};
 });
 const sum=k=>joints.reduce((s,j)=>s+j[k],0);
 need(sum('straight')===336&&sum('through')===60&&sum('pairs')===12654,'HOOK_COUNT');
 return {joints,straight:sum('straight'),through:sum('through'),pairs:sum('pairs'),
  straightRatio:max(...joints.map(t=>t.straightRatio)),throughRatio:max(...joints.map(t=>t.throughRatio)),
  clearMm:min(...joints.map(t=>t.gapMm))};
}

function byMember(model,detail){
 const members=seismicMembers(basis37());
 const bars=new Map(model.designDetails.reinforcement.map(d=>[d.memberId,d]));
 const beams=[];
 for(const m of members.values()){
  const d=bars.get(m.id),column=detail.columns.find(t=>t.id===m.id);
  need(m.column===Boolean(column)&&d.stirrups.legs===2&&d.barProductGrade==='SD400S'&&
   d.stirrupProductGrade==='SD500S'&&m.fc===40&&m.fy===400&&m.fyt===500,'MATERIAL');
  m.bars=d.bars;
  let s;
  if(m.column){
   s=column.pitchMm/1000;
   m.firstHoop=max(column.positionsMm[0],column.lengthMm-column.positionsMm.at(-1))/1000;
  }else{
   const x=m.id[1]==='X',first=m.id[2]==='1';
   const n=x?(first?66:60):(first?46:42);
   s=(m.clear-.029-.022)/(n-1);m.firstHoop=.029;
   const depthBound=m.H/2+max(...m.bars.map(b=>abs(b.y)));
   need(m.clear>=4*depthBound&&m.B>=.25&&m.B/m.H>=.3&&s<=m.H/8&&
    m.firstHoop<=s/2&&d.crossTiePlaneOffsets.every(v=>Number(v)===-.0215),'BEAM_ENDS');
   beams.push({member:m.id,n,pitchMm:1000*s,firstMm:29,lastMm:22,depthBoundMm:1000*depthBound,
    clearMm:1000*m.clear,Bmm:1000*m.B,Hmm:1000*m.H,offsetMm:-21.5});
  }
  m.tie={...d.stirrups,spacing:s};
 }
 return {members,beams};
}

// Also used by the C38 comparison, at the same physical sections and
// nonzero first-order witnesses. The surrounding inventory checks remain
// specific to each frozen book.
export {totals as sectionTotals,record as recordRatio,sectionsAt};
function sectionsAt(row,section,check,totals,where,base){
 const N=-row.P,T=row.T,col=row.role==='COMPRESSION',L=row.length;
 const cache=new Map();
 const inspect=(x,...groups)=>{
  const My=moment37(row,'My',x).two,Mz=moment37(row,'Mz',x).two;
  if(!cache.has(x)){
   const v=check(section.geometry,section.bars,section.mat,{N,T,My,Mz,signConvention:'solver-native'});
   const sampleAtCut=sectionSample37(v);
   cache.set(x,sampleAtCut);
   sample(totals.sections,sampleAtCut,{...where,x,N,My,Mz,T});
   sample(col?totals.columns:totals.beams,sampleAtCut,{...where,x,N,My,Mz,T});
  }
  for(const g of groups)sample(g,cache.get(x),{...where,x,N,My,Mz,T});
  return cache.get(x);
 };
 // Every column mesh cut; both ends and the stationary point of a beam.
 if(col){
  const n=row.fields.My.total.length-1;
  for(let i=0;i<=n;i++)inspect(L*i/n);
 }else{
  const {total,w}=row.fields.Mz;
  for(const {t}of peakValues(segment(total[0],total[1],L,w)))inspect(t*L);
 }
 for(const x of [row.lo,row.hi])inspect(x,totals.atFaces);
 for(const z of row.zones){
  const assign=(place,value)=>{
   place.capacityRatio=value.ratio;
   place.sectionStatus=value.status;
   place.sectionReason=value.reason;
  };
  assign(z,inspect(z.x,totals.critical,...(base?[totals.atBasicCritical]:[])));
  if(z.witness)assign(z.witness,inspect(z.witness.x,totals.nonzero));
 }
}

export function strengthChecks37(detail){
 assertDetail37(detail);
 const model=trial37();
 need(detail.source===J37&&!detail.originalFrame&&detail.schedule==='66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6','SCHEDULE');
 const {members,beams}=byMember(model,detail),probe=sectionProbe(),check=createKdsSectionEvaluator();
 const routes={direct:totals(),sway:totals()},planes=new Map();
 const pending=new Map();
 for(const c of studyCases(model,true)){
  const base=!c.offset&&model.loadCombinations.some(t=>t.type==='strength'&&t.id===c.comboId);
  for(const method of ['direct','sway'])pending.set([method,c.comboId,c.offset].join('/'),base);
 }
 need(pending.size===200,'EXPECTED_FORCES');
 const development=barDevelopment(model);
 function observe({source,divisions,extended,c,method,rows,a,state,sections,isBase}){
  need(source===J37&&divisions===8&&extended===true,'FORCE_SOURCE');
  const r=routes[method],lookup=new Map(),{comboId:combo,offset}=c;
  const k=[method,combo,offset].join('/');
  need(pending.has(k)&&isBase===pending.get(k)&&new Set(rows.map(t=>t.member)).size===39&&
   rows.length===39&&rows.every(t=>members.has(t.member)&&t.combo===combo&&t.offset===offset&&t.method===method),'FORCE_SET');
  pending.delete(k);
  for(const row of rows){
   const id=row.member,m=members.get(id),s=sections.get(id),v=state.end.get(id);
   const where={member:id,combo,offset};
   const N=-v[0],T=-v[3],w=m.column?0:a.loads.udl.get(id);
   close(w*row.length-v[1],v[7]);close(-v[2],v[8]);close(T,v[9]);close(row.P,v[0]);close(T,row.T);
   const f={N,Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:T};
   const sec=probe(m,m.column?N:0),spacing=m.tie.spacing;
   for(const axis of m.axes){
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing});
    need(t.torsion.neglectPermitted&&t.ratio!==null,'TORSION');
    const mark={...where,axis,pitchMm:1000*spacing,dMm:1000*sec[axis].d,Ve:t.Ve,Pu:-N,T};
    record(m.column?r.columnShear:r.beamShear,t.ratio,mark);
    record(r.torsion,t.torsion.ratio,mark);
    if(m.column){
     const input={diameterMm:12.7,legs:2,pitchMm:mark.pitchMm,dMm:mark.dMm,veKN:t.Ve,puKN:-N,tKNm:T};
     const normal=nominalTie36(input);
     close(normal.reserve,t.ratio);close(normal.vsKN,t.proposed.Vs);
     need(normal.creditedCtVsKN===null,'CT_SHEAR');
     const changed=nominalTie36({...input,pitchMm:input.pitchMm+5,dMm:input.dMm-5});
     record(r.sensitivity,changed.reserve,{...mark,pitchMm:input.pitchMm+5,dMm:input.dMm-5});
    }
    lookup.set(id+'|'+axis,{cases:[t]});
   }
   sectionsAt(row,s,check,r,where,isBase);
  }

  need(lookup.size===57,'DIRECTION_COUNT');
  const joints=rc34JointBounds(model,members,lookup);
  need(joints.length===36,'PANEL_COUNT');
  for(const j of joints){
   const {node,axis,panel,relation}=j,tag=node+'/'+axis;
   need(j.status==='OK'&&j.ratio<=1,'PANEL_BOUND_REQUIRES_REVIEW');
   if(!planes.has(tag))planes.set(tag,{node,axis,shear:stats(),hierarchy:stats()});
   const set=planes.get(tag),mark={node,axis,combo,offset,method};
   const shear={...mark,demand:panel.envelope,capacity:panel.capacity,allBars:panel.allForce,
    adjacent:panel.adjacent,area:panel.area,phi:panel.phi,coefficient:panel.coefficient};
   const moment={...mark,column:relation.column,beam:relation.beam};
   close(panel.ratio,panel.envelope/panel.capacity);
   close(panel.envelope,panel.allForce+panel.adjacent);
   close(panel.capacity,.75*Math.sqrt(40)*.675**2*1000);
   record(set.shear,panel.ratio,shear);record(set.hierarchy,relation.ratio,moment);
   record(r.panel,panel.ratio,shear);record(r.hierarchy,relation.ratio,moment);
   r.axialTrigger+=j.axialThresholdCases;
  }
 }
 function finish(){
  assertDetail37(detail);
  need(!pending.size&&planes.size===36&&frameHash(model)===J37,'COMPLETE');
  for(const r of Object.values(routes)){
   need(r.columnShear.count===3600&&r.beamShear.count===2100&&r.panel.count===3600&&
    r.hierarchy.count===3600&&r.sensitivity.count===3600&&r.atFaces.count===7800,'COVERAGE');
  }
  return {schema:'rc37-strength-v1',source:J37,schedule:detail.schedule,routes,beams,development,
   planes:[...planes.values()],concreteMemberShearKN:0,ctShearKN:0,slabIncluded:false,...blocked37};
 }
 return {observe,finish};
}
