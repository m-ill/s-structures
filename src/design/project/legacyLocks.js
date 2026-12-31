// design-v1 locks are request data, distinct from locks stored on individual
// detail versions. Keep them off the original model and the resulting book.
import {stableStringify} from '../../core/stableHash.js';
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {DESIGN_VERSION,designInput} from '../engine/input.js';
import {variableKeys} from '../engine/layout.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {requireProject as ensure} from './contract.js';
import {faceLayout,projectChangeTargets} from './changesInput.js';
import {applyProjectChanges} from './changesTrial.js';
import {planProjectChanges} from './changesPlan.js';
import {connections} from './changesLinks.js';

const same=(a,b)=>stableStringify(a)===stableStringify(b);
const protect=(ok,memberId,field)=>ensure(ok,'PROJECT_MEMBER_LOCKED',{memberId,field});

function rulesFor(model,input,grouped=true){
 const members=input?.members??[],locks=new Map();
 ensure(Array.isArray(members),'DESIGN_MEMBERS_REQUIRED');
 if(!members.some(r=>r?.locked!==undefined||r?.locks!==undefined))return locks;
 const {rules}=designInput({version:DESIGN_VERSION,model,members});
 const hosts=new Map(model.members.map(m=>[m.id,m])),groups=new Map();
 for(const r of rules.values())if(grouped&&r.group){
  if(!groups.has(r.group))groups.set(r.group,[]);
  groups.get(r.group).push(r.id);
 }
 for(const r of rules.values()){
  if(!r.locked&&!r.locks?.length)continue;
  // Explicit v1 groups share the fixed fields. Never infer a group merely
  // because two members happen to use the same section or product.
  for(const id of groups.get(r.group)??[r.id]){
   const m=hosts.get(id),kind=m&&resolveMaterialRecord(model,m.matId)?.kind;
   ensure(kind==='steel'||kind==='concrete','DESIGN_UNKNOWN_MEMBER',id);
   const keys=variableKeys({material:kind==='steel'?'steel':'rc'});
   ensure((r.locks??[]).every(k=>keys.includes(k)),'DESIGN_LOCK_INVALID',id);
   if(!locks.has(id))locks.set(id,new Set());
   const fields=locks.get(id);
   if(r.locked)fields.add('locked');
   for(const key of r.locked?keys:r.locks)fields.add(key);
  }
 }
 return locks;
}

export function verifySeedLocks(run,inputs){
 const locks=rulesFor(inputs.model,inputs,false);
 if(!locks.size)return;
 const specs=snapshot=>new Map(snapshot.rows.map(r=>[r.id,r.spec]));
 const before=specs(run.before),after=specs(run.after);
 for(const [id,fields] of locks)for(const k of fields)if(k!=='locked')
  protect(before.get(id)?.[k]!==undefined&&before.get(id)[k]===after.get(id)?.[k],id,k);
}

function state(model,locks){
 const out=new Map();
 for(const m of model.members)if(locks.has(m.id)){
  const section=resolveSectionRecord(model,m.secId),p=section?.params;
  const B=p?.B??p?.D;
  out.set(m.id,{sectionId:m.secId,B,H:p?.H??B,section,rows:[]});
 }
 for(const r of latestDetails(model,'reinforcement'))out.get(r.memberId)?.rows.push(r);
 return out;
}

function detailValue(d,k,t){
 if(k==='cover')return d.cover;
 if(k==='tie')return d.stirrups?.diameter;
 if(k==='spacing')return d.stirrups?.spacing;
 const g=faceLayout(d,d.memberRole==='compression-member'?'column':'beam',t);
 if(k==='side')return [g.left.length,g.right.length];
 if(k==='diameter'){
  const sizes=bars=>[...new Set(bars.map(b=>stableStringify([b.designation,b.diameter,b.area])))].sort();
  const all=sizes(d.bars);
  return all.length===1?all:Object.values(g).map(ids=>sizes(ids.map(i=>d.bars[i-1])));
 }
 return g[k].length;
}

function compare(model,revision,locks){
 if(!locks.size)return;
 const old=state(model,locks),next=state(revision,locks);
 for(const [id,fields] of locks){
  const a=old.get(id),b=next.get(id);
  protect(a&&b,id,'member');
  if(fields.has('locked'))protect(same(a,b),id,'locked');
  if(fields.has('sectionId'))protect(a.sectionId===b.sectionId&&same(a.section,b.section),id,'sectionId');
  if(fields.has('b'))protect(a.B===b.B,id,'b');
  if(fields.has('h'))protect(a.H===b.H,id,'h');
  if(same(a.rows,b.rows))continue;
  for(const k of fields)if(!['b','h','sectionId','locked'].includes(k)){
   const read=t=>t.rows.map(r=>[r.id,detailValue(r,k,t)]);
   protect(same(read(a),read(b)),id,k);
  }
 }
}

export function verifyLegacyLocks(model,revision,seedRequest){
 compare(model,revision,rulesFor(model,seedRequest));
}

// Mark a planning-only view so continuous groups, adjacent detail changes,
// existing target filters and independent footing searches use normal guards.
export function planProjectWithLocks(model,evidence,options,seedRequest){
 const locks=rulesFor(model,seedRequest);
 if(!locks.size)return planProjectChanges(model,evidence,options);
 const d=model.designDetails;
 // Do not rewrite superseded records with an archived section binding.
 const current=new Set(latestDetails(model,'reinforcement'));
 const reinforcement=(d?.reinforcement??[]).map(r=>current.has(r)&&locks.has(r.memberId)?{...r,locked:true}:r);
 const view={...model,designDetails:{...d,reinforcement}};
 const plan=planProjectChanges(view,evidence,options);
 for(const c of plan.changes)protect(!locks.has(c.memberId),c.memberId,'locked');
 const direct=e=>e.code==='DETAIL_LOCKED'&&locks.has(e.memberId)&&!e.detailId;
 if(plan.issues.some(direct)){
  const targets=new Map(projectChangeTargets(model).map(t=>[t.memberId,t]));
  const links=connections(model,targets);
  plan.excludedLocks=plan.issues.filter(direct).map(e=>e.memberId);
  plan.issues=plan.issues.filter(e=>{
   if(!direct(e))return true;
   // Skipping an isolated locked member does not invalidate a separately
   // solved candidate. Keep actual continuous-group and detail conflicts.
   if(plan.changes.length&&links.group(e.memberId).length===1)return false;
   e.code='PROJECT_MEMBER_LOCKED';
   e.message='기존 설계에서 잠근 부재를 자동 변경 대상에서 제외했습니다.';
   return true;
  });
 }
 return plan;
}

const byField={B:['b'],H:['h'],barSize:['diameter'],sideBarSize:['diameter'],
 topCount:['top'],bottomCount:['bottom'],yCount:['top','bottom'],zCount:['side']};

export function applyProjectWithLocks(model,changes,seedRequest){
 const locks=rulesFor(model,seedRequest);
 if(!locks.size)return applyProjectChanges(model,changes);
 const targets=new Map(projectChangeTargets(model).map(t=>[t.memberId,t]));
 for(const c of changes){
  const id=c?.memberId,fields=locks.get(id);
  if(!fields)continue;
  protect(!fields.has('locked'),id,'locked');
  const t=targets.get(id);
  for(const [key,names] of Object.entries(byField)){
   if(!Object.hasOwn(c,key)||c[key]===(key==='barSize'?t?.barSize??t?.mainBarSize:t?.[key]))continue;
   for(const k of names)protect(!fields.has(k),id,k);
  }
 }
 const result=applyProjectChanges(model,changes);
 compare(model,result.model,locks);
 return result;
}