import {resolveMaterialRecord} from '../../materials/registry.js';
import {latestDetails,REQUIRED_RC_CHECKS,REQUIRED_JOINT_CHECKS,REQUIRED_FOUNDATION_CHECKS} from '../evaluation/practicalEvaluation.js';
import {deepCriteria} from './deepChecks.js';
import {steelCriteria} from './steelChecks.js';
import {hasFootprintLimits} from '../../metadata/footprintLimits.js';
import {checkIncomplete} from '../../metadata/checkCompleteness.js';
import {checkApplicability} from '../evaluation/checkApplicability.js';
import {combinations,keyOf,requireProject as ensure,support} from './contract.js';

export const statuses=['OK','NG','WARN','FAILED','NOT_CHECKED','N_A'];
export const rollup=r=>r.checkId==='rc-code-compliance'||r.checkId==='foundation-code-compliance';
const severity=r=>r.status==='FAILED'?6:r.status==='NG'?5:r.incomplete||r.status==='NOT_CHECKED'?4:
 r.status==='WARN'?3:r.methodReviewRequired?2:r.status==='OK'?1:0;
export function governing(rows){
 let best;
 for(const r of rows)if(!best||severity(r)>severity(best)||
  severity(r)===severity(best)&&(r.ratio??-1)>(best.ratio??-1))best=r;
 return best;
}

// Derive required targets independently of the evaluator. Include real joints
// and supports even when their associated input records are entirely absent.
export function otherJoints(model){
 const nodes=new Map(model.nodes.map(n=>[n.id,[]]));
 for(const m of model.members){
  const kind=resolveMaterialRecord(model,m.matId)?.kind;
  nodes.get(m.n1).push(kind);nodes.get(m.n2).push(kind);
 }
 return [...nodes].filter(([,types])=>types.length>1&&types.some(t=>t!=='concrete'))
  .map(([id])=>({category:'connection',entityId:'joint:'+id,checks:['joint-other-materials']}));
}
export function projectScope(model,deep=new Set()){
 const items=[],degree=new Map(),feet=latestDetails(model,'foundations');
 for(const m of model.members){
  const kind=resolveMaterialRecord(model,m.matId)?.kind;
  if(kind==='concrete'){
   items.push({category:'concrete',entityId:m.id,checks:deep.has(m.id)?[...REQUIRED_RC_CHECKS,...deepCriteria]:REQUIRED_RC_CHECKS});
   for(const id of [m.n1,m.n2])degree.set(id,(degree.get(id)||0)+1);
  }else if(kind==='steel')items.push({category:'steel',entityId:m.id,checks:['steel-detail-review',...steelCriteria]});
  else items.push({category:'concrete',entityId:m.id,checks:['material-design']});
 }
 for(const n of model.nodes){
  if(degree.get(n.id)>1)items.push({category:'connection',entityId:'joint:'+n.id,checks:REQUIRED_JOINT_CHECKS});
  if(!support(n))continue;
  const records=feet.filter(f=>f.nodeId===n.id),f=records.length===1?records[0]:null;
  const checks=[...REQUIRED_FOUNDATION_CHECKS];
  if(hasFootprintLimits(f))checks.push('foundation-footprint-fit');
  if(f?.differentialSettlementBasis!==undefined)checks.push('foundation-differential-settlement');
  if(f?.footprintClearance!==undefined||f?.footprintClearanceReference!==undefined)checks.push('foundation-plan-clearance');
  items.push({category:'foundation',entityId:'foundation:'+n.id,checks});
 }
 return [...items,...otherJoints(model)];
}
export function verifyScope(model,rows,deep){
 const combos=combinations(model),purposes=new Map(combos.map(c=>[c.id,c.type]));
 const required=projectScope(model,deep),seen=new Set();
 ensure(required.length&&combos.length&&purposes.size===combos.length,'PROJECT_EMPTY_SCOPE');
 for(const row of rows){
  const key=keyOf(row);
  ensure(purposes.has(row.comboId)&&!seen.has(key)&&statuses.includes(row.status)&&
   (row.ratio===null||Number.isFinite(row.ratio)),'PROJECT_CHECK_INVALID',key);
  ensure(checkIncomplete(row)===row.incomplete,'PROJECT_COMPLETENESS',key);
  const applicability=checkApplicability(row.checkId,purposes.get(row.comboId));
  ensure((!applicability||row.status===applicability.status&&row.reason===applicability.reason)&&
   (row.status!=='N_A'||row.reason),'PROJECT_APPLICABILITY',key);
  seen.add(key);
 }
 for(const {id:comboId} of combos)for(const {category,entityId,checks} of required)for(const checkId of checks){
  const key=keyOf({comboId,category,entityId,checkId});
  ensure(seen.delete(key),'PROJECT_CHECK_MISSING',key);
 }
 return {entities:new Set(required.map(r=>JSON.stringify([r.category,r.entityId]))).size,combos:combos.length,required:rows.length-seen.size,extra:seen.size};
}
export function summarizeRows(rows){
 const counts=Object.fromEntries(statuses.map(k=>[k,0])),byEntity=new Map(),reasons=new Map();
 let pending=0,aggregates=0,review=0;
 for(const r of rows){
  counts[r.status]++;
  const key=JSON.stringify([r.category,r.entityId]);
  if(!byEntity.has(key))byEntity.set(key,[]);
  byEntity.get(key).push(r);
  if(checkIncomplete(r)){
   pending++;
   if(rollup(r))aggregates++;
   else reasons.set(r.reason,(reasons.get(r.reason)||0)+1);
  }
  if(r.methodReviewRequired)review++;
 }
 const entities=[...byEntity.values()].map(group=>{
  const {category,entityId}=group[0],checks=group.filter(r=>!rollup(r));
  const worst=governing(checks);
  return {category,entityId,total:group.length,ng:group.filter(r=>r.status==='NG').length,
   incomplete:group.filter(checkIncomplete).length,review:group.filter(r=>r.methodReviewRequired).length,
   key:worst?keyOf(worst):null};
 });
 const unresolved=entities.filter(t=>t.ng||t.incomplete||t.review).length;
 return {total:rows.length,counts,entities,pending,aggregates,review,unresolved,
  reasons:[...reasons].map(([reason,count])=>({reason,count})).sort((a,b)=>b.count-a.count)};
}

export function compareChecks(before,after){
 const old=new Map(before.map(r=>[keyOf(r),r])),next=new Map(after.map(r=>[keyOf(r),r]));
 const improved=[],deferred=[],regressions=[],worse=[],introduced=[],lost=[];
 ensure(old.size&&old.size===before.length&&next.size===after.length,'PROJECT_CHECK_DUPLICATE');
 for(const [key,a] of old){
  const b=next.get(key);
  if(!b){lost.push(key);continue;}
  if(a.status==='NG'&&b.status==='OK'&&!checkIncomplete(b)&&!b.methodReviewRequired)improved.push(key);
  // A numerical improvement under the same unconfirmed method is neither
  // a verified resolution nor a newly introduced defect. Keep it on hold.
  const pendingMethod=a.status==='NG'&&b.status==='OK'&&a.methodReviewRequired&&b.methodReviewRequired&&
   !checkIncomplete(b)&&Number.isFinite(a.ratio)&&Number.isFinite(b.ratio)&&b.ratio<a.ratio;
  if(pendingMethod)deferred.push(key);
  const lostScope=a.status!=='N_A'&&b.status==='N_A';
  const largerFailure=a.status==='NG'&&b.status==='NG'&&Number.isFinite(a.ratio)&&
   (!Number.isFinite(b.ratio)||b.ratio>a.ratio+1e-8*Math.max(1,Math.abs(a.ratio)));
  if(lostScope||largerFailure||!checkIncomplete(a)&&checkIncomplete(b)||!a.methodReviewRequired&&b.methodReviewRequired||
    a.status!=='NG'&&b.status==='NG'||a.status!=='FAILED'&&b.status==='FAILED'||
    a.status==='NG'&&b.status!=='NG'&&!pendingMethod&&(checkIncomplete(b)||b.methodReviewRequired))regressions.push(key);
  if(Number.isFinite(a.ratio)&&Number.isFinite(b.ratio)&&b.ratio>a.ratio+1e-8*Math.max(1,a.ratio))
   worse.push({key,from:a.ratio,to:b.ratio});
 }
 for(const [key,b] of next)if(!old.has(key)){
  introduced.push(key);
  if(b.status==='NG'||checkIncomplete(b)||b.methodReviewRequired)regressions.push(key);
 }
 return {original:before.length,revised:after.length,improved,deferred,regressions,worse,lost,introduced};
}
