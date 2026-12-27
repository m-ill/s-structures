// Fixed public demonstration. Keep scope flags, force provenance and
// separate detailing documents attached to any review or export.
import {stableHash} from '../../core/stableHash.js';
import {J37,R35_D13,require37 as need} from './rc37Model.js';
import {RC35_FRAMES} from './rc35Models.js';
import {blocked37,scopePair37} from './rc37Scope.js';
import {mesh37} from './rc37Mesh.js';
import {jointDetails37} from './rc37Joints.js';
import {strengthChecks37} from './rc37Strength.js';

const methods=['direct','sway'];
const tracks=['original','proposed'];
const pick=(v,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,v[k]]));
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;

export function round37(value){
 return JSON.parse(JSON.stringify(value,(_,v)=>{
  if(typeof v!=='number')return v;
  need(Number.isFinite(v),'NONFINITE');
  return Number(v.toFixed(10));
 }));
}

function briefGroup(group){
 const {basic,all,events,rechecked,ledger}=group;
 need(ledger.length===702&&basic.pairs===702&&all.pairs===3900&&
  all.faces===15600&&all.ends===15600&&all.faceOver===events.length,'OBSERVATIONS');
 const digest=stableHash(ledger.map(r=>[r.member,r.combo,r.offset,r.role,r.clear,r.vector,
  r.zones.map(z=>[z.axis,z.zero,z.overClear,!!z.witness])]));
 return {digest,basic,all,events,rechecked};
}

export function summarizeScope37(pair,mesh){
 need(pair.original.source===RC35_FRAMES.R35&&pair.proposed.source===J37&&
  !pair.designTransferAllowed&&mesh.steps.length===3,'PAIR');
 const result={identity:pair.identity,mesh};
 for(const track of tracks){
  const p=pair[track];
  const {lengths,foundation}=p;
  const {directions,...bracing}=lengths;
  const linkCount=p.roles.filter(v=>v.role==='RESTRAINING_BEAM').length*2;
  const contact=Object.fromEntries(methods.map(k=>[k,pick(foundation[k],'count partial minFull minAreaRatio maxPressure')]));
  need(linkCount===42&&foundation.groundVerified===false&&!lengths.waiverApplied,'LIMITS');
  result[track]={source:p.source,linkCount,bracing,contact,direct:briefGroup(p.direct),sway:briefGroup(p.sway)};
 }
 result.change=Object.fromEntries(methods.map(k=>{
  const {rows,...summary}=pair.change[k];
  return [k,summary];
 }));
 result.cuts=['C100','BX11'].map(member=>{
  const row=pair.proposed.direct.ledger.find(r=>r.member===member&&r.combo==='MAX-EX-N');
  const z=row.zones.find(v=>v.overClear&&v.axis==='Mz'&&v.witness.x>row.lo&&v.witness.x<row.hi);
  const {x,first,second,excess}=z.witness;
  need(Math.abs(first)>1e-6&&Math.abs(second)>1.4*Math.abs(first),'OFF_ZERO');
  return {member,combo:row.combo,axis:z.axis,start:z.start,end:z.end,x,first,second,excess};
 });
 return round37(result);
}

function compactZone(t){
 const data=pick(t,'id floor lengthMm count firstPhase lastPhase minPitchMm pitchMm minParallelMm maxSupportedMm requiredMm2 ratio');
 if(t.inside)return {...data,...pick(t,'beams column beamGapMm barClearMm positionsMm eq3 eq4 contactCount outerOnly calculated')};
 return {...data,firstMm:t.positionsMm[0],internalPitchMm:t.internalPitchMm};
}

export function summarizeJoints37(detail){
 const {source,schedule,summary,proof,limits,changes}=detail;
 const panels=detail.panels.map(compactZone).sort(order),columns=detail.columns.map(compactZone).sort(order);
 need(source===J37&&panels.length===18&&columns.length===18&&!summary.specifiedNg&&
  summary.axes===36&&summary.outerOnlyNg===18&&summary.panelLevels===216&&
  panels.every(p=>p.count===12&&p.outerOnly==='NG'&&p.calculated==='OK')&&
  detail.joins.length===30&&!detail.fabricationApproved&&!detail.creditedShearLegs,'ASSEMBLY');
 const edges=detail.joins.map(t=>[t.lower,t.upper,t.pitchMm,t.parallelMm]);
 return round37({source,schedule,summary,proof,limits,changes,panels,columns,edges});
}

export function summarizeStrength37(strength){
 const {routes,planes,source,schedule,beams,development}=strength;
 need(source===J37&&!strength.ctShearKN&&!strength.concreteMemberShearKN&&
  planes.length===36&&!strength.slabIncluded&&beams.length===21,'MATERIAL');
 const bounds=planes.map(p=>{
  const {node,axis,shear,hierarchy}=p;
  need(shear.count===200&&hierarchy.count===200&&!shear.over&&!hierarchy.over,'JOINT_BOUND');
  return {node,axis,demand:shear.at.demand,capacity:shear.at.capacity,shear:shear.ratio,hierarchy:hierarchy.ratio};
 });
 for(const k of methods){
  const t=routes[k];
  need(!t.sections.failures&&t.sections.count===t.columns.count+t.beams.count&&
   t.atFaces.count===7800&&t.critical.count===t.nonzero.count&&
   !t.columnShear.over&&!t.beamShear.over&&!t.torsion.over&&!t.sensitivity.over,'SECTION_FAILURE');
 }
 const dev=pick(development,'straight through pairs straightRatio throughRatio clearMm');
 return round37({routes,source,schedule,beams,bounds,development:dev});
}

// Beam cages and third-party runs are independent CLI checks. In the
// browser they remain labelled records, never a claimed new solver run.
export function pack37({q,mesh,r,detail,same},beam,external){
 const scope=summarizeScope37(q,mesh),joints=summarizeJoints37(detail),strength=summarizeStrength37(r);
 need(beam.sourceHash===J37&&!beam.summary.failedCages&&!beam.summary.unresolved&&
  same.source===R35_D13&&same.originalFrame&&joints.schedule===strength.schedule&&
  external.source===J37&&external.reference===RC35_FRAMES.R35,'FOREIGN_RECORD');
 const b=beam.summary;
 for(const m of r.beams){
  const row=beam.members.find(t=>t.id===m.member);
  need(row?.sets===m.n&&Math.abs(m.pitchMm-row.spacingMM)<1e-7&&row.local,'BEAM_CAGE');
 }
 const sameFrame={source:same.source,schedule:same.schedule,summary:same.summary};
 const cages=pick(b,'cages faces hoopPlanes crossTies contacts ctClashes unresolved ctGapMM panelGapMM maxSetExtentMM minSetGapMM maxSupportedClearMM completeInside50');
 const data=round37({schema:'rc37-review-v1',scope,joints,strength,sameFrame,cages,external,
  ...blocked37,status:'REVIEW_REQUIRED',ctShearKN:0,fieldFixityVerified:false,groundVerified:false});
 return {data,digest:stableHash(data)};
}

export function validate37(packet){
 const {data,digest}=packet;
 need(data.schema==='rc37-review-v1'&&data.status==='REVIEW_REQUIRED'&&
  data.scope.original.source===RC35_FRAMES.R35&&data.scope.proposed.source===J37&&
  data.external.source===J37&&data.strength.source===J37&&data.joints.source===J37&&
  data.joints.schedule===data.strength.schedule&&data.ctShearKN===0&&
  Object.entries(blocked37).every(([k,v])=>data[k]===v)&&stableHash(data)===digest,'REFERENCE');
 return data;
}

// Tied extrema can have opposite offsets or symmetry-related member IDs
// across engines. Check magnitudes/counts plus the full, keyed ledger
// signature. Do not loosen identity, tolerances or categorical results.
export function match37(actual,reference){
 const visit=(a,b,key)=>{
  const path=key.split('.').at(-1);
  if(typeof b==='number'){
   need(Number.isFinite(a)&&Math.abs(a-b)<=(Number.isInteger(b)?1e-8:1e-7*(1+Math.abs(b))),'DIFF_'+key);
  }else if(b&&typeof b==='object'){
   need(a&&typeof a==='object'&&Array.isArray(a)===Array.isArray(b)&&
    Object.keys(a).length===Object.keys(b).length,'SHAPE_'+key);
   if(path==='at')return; // governing ratio is checked on the parent
   if(path==='largest'){visit(a.excess,b.excess,key+'.excess');return;}
   if(path==='highestFace'){visit(a.ratio,b.ratio,key+'.ratio');return;}
   for(const k of Object.keys(b))visit(a[k],b[k],key+'.'+k);
  }else need(a===b,'DIFF_'+key);
 };
 visit(actual,reference,'result');
}

export function execute37(task,packet,notify=()=>{}){
 need(['scope','joints','full'].includes(task),'TASK');
 const reference=validate37(packet);
 let detail,cap;
 if(task!=='scope'){
  notify({stage:'joints',i:0,n:1});
  detail=jointDetails37(false,(...v)=>notify({stage:'joints',message:String(v[0])}));
  match37(summarizeJoints37(detail),reference.joints);
  if(task==='joints')return {detail};
  cap=strengthChecks37(detail);
 }
 const q=scopePair37((i,n,combo)=>notify({stage:'scope',i,n,combo}),cap?.observe);
 notify({stage:'mesh',i:0,n:1});
 const mesh=mesh37(q);
 match37(summarizeScope37(q,mesh),reference.scope);
 if(task==='scope')return {q,mesh};
 const r=cap.finish();
 match37(summarizeStrength37(r),reference.strength);
 return {q,mesh,r,detail};
}
