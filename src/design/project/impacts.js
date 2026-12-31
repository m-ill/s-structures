import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {keyOf,select} from './contract.js';
import {resolveSectionRecord,resolveMaterialRecord} from '../../materials/registry.js';

// Changes in nominal section rigidity are distinct from the stiffness used
// by each load-dependent second-order iteration.
function uncracked(model,m){
 const p=resolveSectionRecord(model,m.secId)?.properties;
 const E=resolveMaterialRecord(model,m.matId)?.elastic?.E;
 const stiffness=inertia=>Number.isFinite(E)&&Number.isFinite(inertia)?E*1000*inertia:null;
 return {sectionId:m.secId,EIy:stiffness(p?.Iy),EIz:stiffness(p?.Iz)};
}
export function stiffnessChanges(r){
 if(!r.trial)return [];
 const old=r.base.model,next=r.trial.model;
 const byId=new Map(old.members.map(m=>[m.id,m]));
 const changed=new Set(r.comparison.sections);
 return next.members.filter(m=>changed.has(m.id)).map(m=>({
  memberId:m.id,before:uncracked(old,byId.get(m.id)),after:uncracked(next,m)
 }));
}

// The scalar stability ratio is undefined when M1 approaches zero. A row
// can stay NG while another axis starts to exceed or more points are flagged.
// Compare only the axis summaries, never equate different station locations.
export function momentConcerns(a,b){
 if(a?.checkId!=='rc-stability'||a.status!=='NG'||b?.status!=='NG')return [];
 const snapshot=m=>({count:m?.exceedanceCount??0,zero:!!m?.zeroReferenceExceedance,
  finite:Number.isFinite(m?.maximumFiniteRatio)?m.maximumFiniteRatio:null});
 const axes=[];
 for(const axis of b.moments??[]){
  const before=snapshot(a.moments?.find(m=>m.axis===axis.axis)),after=snapshot(axis);
  const addedZero=after.zero&&!before.zero,morePoints=after.count>before.count;
  const finiteRise=after.finite>1&&(!(before.finite>1)||after.finite>before.finite*(1+1e-8));
  if(addedZero||morePoints||finiteRise)axes.push({axis:axis.axis,before,after,addedZero,morePoints,finiteRise});
 }
 return axes;
}
export function momentChanges(base,trial){
 if(!trial)return [];
 const before=new Map(base.rows.filter(t=>t.checkId==='rc-stability').map(t=>[keyOf(t),t]));
 const changes=[];
 for(const b of trial.rows)if(b.checkId==='rc-stability'){
  const axes=momentConcerns(before.get(keyOf(b)),b);
  if(axes.length)changes.push({key:keyOf(b),entityId:b.entityId,comboId:b.comboId,axes});
 }
 return changes;
}

const context=r=>select(r,'entityId category comboId checkId x side axis detailId detailVersion ratio methodReviewRequired status incomplete reason');
export function projectImpacts(r,step='overall'){
 if(!r.trial)return [];
 const isolated=step==='optimization'&&!!r.loadRevision;
 const delta=isolated?r.comparison.optimization:r.comparison;
 const base=isolated?r.loadRevision:r.base;
 const old=new Map(base.rows.map(a=>[keyOf(a),a]));
 const now=new Map(r.trial.rows.map((a,i)=>[keyOf(a),[a,i]]));
 const direct=new Set(),linked=new Set();
 const records=new Map(['connection','foundation'].map(kind=>[kind,
  new Map(latestDetails(r.trial.model,kind+'s').map(t=>[t.id,t]))]));
 for(const c of r.journal){
  if(c.kind==='member')direct.add(c.memberId);
  else if(c.kind==='foundation'||c.kind==='connection'){
   const record=records.get(c.kind).get(c.detailId);
   if(!record||record.version!==c.after?.version)continue;
   const id=(c.kind==='connection'?'joint:':'foundation:')+record.nodeId;
   if(c.kind==='foundation'&&r.changes.some(t=>t.foundationId===c.detailId))direct.add(id);
   else linked.add(id);
  }else linked.add(c.memberId);
 }
 const entries=new Map();
 function add(key,change){
  if(entries.has(key))return;
  const [b,index]=now.get(key),a=old.get(key);
  const action=direct.has(b.entityId)?'direct':linked.has(b.entityId)?'linked':'other';
  entries.set(key,{change,action,index,
   entityId:b.entityId,comboId:b.comboId,checkId:b.checkId,before:a?context(a):null,after:context(b)});
 }
 for(const k of delta.regressions)add(k,'review');
 for(const {key,axes} of momentChanges(base,r.trial)){
  add(key,'stability');
  entries.get(key).axes=axes;
 }
 for(const k of delta.improved)add(k,'resolved');
 for(const k of delta.deferred)add(k,'method');
 for(const v of delta.worse.slice().sort((a,b)=>b.to-b.from-(a.to-a.from)))add(v.key,'higher');
 return [...entries.values()];
}
