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

const context=r=>select(r,'entityId category comboId checkId x side axis detailId detailVersion ratio methodReviewRequired status incomplete reason');
export function projectImpacts(r,step='overall'){
 if(!r.trial)return [];
 const isolated=step==='optimization'&&!!r.loadRevision;
 const delta=isolated?r.comparison.optimization:r.comparison;
 const old=new Map((isolated?r.loadRevision:r.base).rows.map(a=>[keyOf(a),a]));
 const now=new Map(r.trial.rows.map((a,i)=>[keyOf(a),[a,i]]));
 const direct=new Set(),linked=new Set();
 for(const c of r.journal){
  if(c.kind==='member')direct.add(c.memberId);
  else if(c.kind==='foundation'||c.kind==='connection'){
   const record=r.trial.rows.find(t=>t.category===c.kind&&t.detailId===c.detailId);
   if(!record)continue;
   if(c.kind==='foundation'&&r.changes.some(t=>t.foundationId===c.detailId))direct.add(record.entityId);
   else linked.add(record.entityId);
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
 for(const k of delta.improved)add(k,'resolved');
 for(const k of delta.deferred)add(k,'method');
 for(const v of delta.worse.slice().sort((a,b)=>b.to-b.from-(a.to-a.from)))add(v.key,'higher');
 return [...entries.values()];
}
