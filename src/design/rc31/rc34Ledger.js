// One entry for each unresolved *source* row. Calculations supplied here
// do not replace missing geotechnical evidence or approve a design method.
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {rowKey} from './review.js';

const key=(c,id)=>c+'|'+id;
function need(ok,reason){
 if(!ok)throw Error('RC34_EVIDENCE_'+reason);
}
function unique(rows,fn){
 const map=new Map(rows.map(r=>[fn(r),r]));
 need(map.size===rows.length,'DUPLICATE');
 return map;
}

// KDS 14 20 30 4.2.1(1), table 4.2-1. Use the centre distance and
// the simply supported beam lower limit even for a continuous beam.
function serviceDepths(model){
 const panelIds=new Set(model.designDetails.connections.map(j=>j.nodeId));
 return model.members.filter(m=>m.id.startsWith('B')).map(m=>{
  const [a,b]=[m.n1,m.n2].map(id=>model.nodes.find(v=>v.id===id));
  const d=model.designDetails.reinforcement.find(v=>v.memberId===m.id);
  const steel=resolveMaterialRecord(model,d.barMaterialId);
  const H=resolveSectionRecord(model,m.secId).params.H/1000;
  const L=Math.hypot(a.x-b.x,a.y-b.y),required=L/16;
  const applies=a.z===b.z&&panelIds.has(a.id)&&panelIds.has(b.id)&&d.concreteWeight==='normal'&&
   d.memberRole==='flexural-member'&&steel.strength.steel.Fy===400&&d.nonstructuralDamageSensitive===false;
  return {id:m.id,L,H,required,ratio:required/H,applies,met:applies&&H>=required};
 });
}

export function detailLedger(model,direct,linear,magnification,details,ties,seismic,joints,base,transfer,serviceReview){
 const sourceHash=direct.sourceHash;
 for(const r of [linear,magnification,details,ties,seismic,joints,base,transfer,serviceReview]){
  need(r.sourceHash===sourceHash&&r.designTransferAllowed===false,'SOURCE');
 }
 const missing=direct.rows.filter(r=>r.incomplete);
 const pair=unique(linear.rows,rowKey);
 const depths=serviceDepths(model);
 const m=unique(magnification.rows,r=>key(r.comboId,r.memberId));
 const t=unique([...transfer.rows,...transfer.columns],r=>key(r.comboId,r.memberId));
 const col=unique(serviceReview.rows,r=>key(r.comboId,r.memberId));
 need(t.size===702&&col.size===54,'AUX_INVENTORY');
 const b=unique(base.rows,r=>key(r.comboId,r.entityId));
 const service=new Set(model.loadCombinations.filter(c=>c.type==='service').map(c=>c.id));
 const index=unique(direct.rows,rowKey),tie=details.candidate;
 const notices=['INDEPENDENT_METHOD_REVIEW','NO_DESIGN_TRANSFER'];
 const memberEvidence=ties.geometryStatus==='OK'&&tie.status==='OK'&&joints.scheduleHash===tie.scheduleHash&&
  joints.summary.status==='OK'&&seismic.summary.above===0;
 const foundation=base.widths.find(w=>w.isInput);
 need(foundation&&base.widths.filter(w=>w.isInput).length===1,'FOOTING_WIDTH');
 const rows=missing.map(r=>{
  const {comboId,entityId,checkId}=r,serviceLoad=service.has(comboId);
  const k=key(comboId,entityId),origin=rowKey(r),other=pair.get(origin);
  need(other&&other.incomplete&&r.status==='NOT_CHECKED','SOURCE_PENDING');
  const out={comboId,entityId,checkId,sourceStatus:r.status,sourceReason:r.reason,missing:r.missing??[]};
  const sourceChecks=names=>[index,pair].every(map=>names.every(id=>{
   const v=map.get(k+'|'+id);
   return v?.status==='OK'&&!v.incomplete&&Number.isFinite(v.ratio)&&v.ratio<=1+1e-10;
  }));
  function entry(group,computed,pending){
   return {...out,group,computed,pending,reviewRequired:true};
  }
  if(checkId.endsWith('-code-compliance')){
   need(r.missing?.length>0&&new Set(r.missing).size===r.missing.length&&
    r.missing.every(id=>index.has(k+'|'+id)),'CAUSES');
  }
  if(checkId==='rc-code-compliance'){
   const detail=sourceChecks(['rc-confinement'])&&tie.schedule.some(v=>v.id===entityId&&v.status==='OK');
   if(!serviceLoad){
    const review=m.get(k);
    need(review&&review.directStatus===index.get(k+'|rc-stability')?.status,'STABILITY_KEY');
    const causes=(r.missing??[]).every(c=>['rc-stability','rc-confinement'].includes(c));
    const forcePath=t.get(k)?.met===true;
    return entry('memberStrength',memberEvidence&&detail&&causes&&review.met&&forcePath,
     review.directStatus==='NG'?'DIRECT_NG_AND_METHOD_REVIEW':'METHOD_AND_DETAIL_REVIEW');
   }
   if(entityId.startsWith('C')){
    const c=col.get(k),sustained=col.get(key('D-ONLY',entityId));
    need(c&&sustained&&sustained.sustained&&c.crackComboId==='D-ONLY','SERVICE_KEY');
    const calculated=detail&&c.computed&&c.reviewRequired&&[sustained.direct,sustained.linear].every(
     v=>Number.isFinite(v.crack?.widthBoundMm))&&[c.direct,c.linear].every(v=>Number.isFinite(v.chord?.boundMm));
    return entry('columnService',calculated&&r.missing.every(id=>
     ['rc-confinement','rc-deflection','rc-serviceability'].includes(id)),'COLUMN_DEFLECTION_AND_CRACK_METHOD');
   }
   const beam=depths.find(v=>v.id===entityId);
   const crack=map=>map.get(key('D-ONLY',entityId)+'|rc-serviceability');
   const d=model.designDetails.reinforcement.find(v=>v.memberId===entityId);
   const ok=d?.serviceSustainedComboId==='D-ONLY'&&[index,pair].every(map=>
    crack(map)?.status==='OK'&&crack(map).codeStatus==='CLAUSE_APPLIED'&&!crack(map).incomplete);
   return entry('beamService',detail&&beam?.met===true&&ok&&sourceChecks(['rc-deflection'])&&
    (r.missing??[]).every(id=>['rc-deflection','rc-confinement'].includes(id)),'SERVICE_SCOPE_AND_DETAIL_REVIEW');
  }
  if(checkId==='foundation-code-compliance'){
   const x=b.get(k);
   need(x&&r.missing.length===x.missing.length&&r.missing.every(id=>x.missing.includes(id)),'BASE_KEY');
   if(serviceLoad)return entry('baseService',false,'GROUND_AND_SERVICE_APPROVAL');
   const available=new Set(base.strengthEvidence.checks.map(v=>v.checkId));
   const verified=base.assembly.fullContactAtOffset&&base.assembly.scenarios[0].negativeMargins.length===0&&
    !x.failed.length&&x.qMin>0&&x.edgeMoment>0&&x.minGapMm>=200&&
    x.punching.ratio<=1&&Number.isFinite(x.punching.interaction)&&x.punching.interaction<=1&&x.transfer.ratio<=1&&
    foundation.steelReserveMm2>=0&&foundation.horizontalReserveMm>=0&&foundation.verticalGapReserveMm>=0&&
    foundation.embedReserveMm>=0&&r.missing.every(id=>available.has(id));
   return entry('baseStrength',verified,'FIELD_AND_FOUNDATION_METHOD_REVIEW');
  }
  need(serviceLoad&&['foundation-ground-review','foundation-settlement','foundation-differential-settlement'].includes(checkId),
   'UNRECOGNIZED_PENDING');
  return entry('externalGround',false,r.reason);
 });
 const groups={};
 for(const row of rows){
  const g=groups[row.group]??={source:0,computed:0,open:0};
  g.source++;
  if(row.computed)g.computed++;else g.open++;
 }
 need(rows.length===direct.summary.incomplete&&rows.length===linear.summary.incomplete&&depths.length===21&&
  groups.externalGround.source===54&&groups.memberStrength.source===702&&groups.beamService.source===63&&
  groups.columnService.source===54&&groups.baseService.source===18&&groups.baseStrength.source===108,'INVENTORY');
 const computed=rows.filter(r=>r.computed).length;
 const directNGIncluded=rows.filter(r=>r.computed&&r.pending==='DIRECT_NG_AND_METHOD_REVIEW').length;
 return {groups,rows,depths,notices,sourceHash,designTransferAllowed:false,summary:{source:rows.length,computed,
  open:rows.length-computed,directNGIncluded,reclassified:0,externalGround:groups.externalGround.source}};
}
