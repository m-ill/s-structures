import {sectionOf} from '../../core/catalogs.js';
import {stableHash} from '../../core/stableHash.js';
import {frameInventory} from '../engine/frameInput.js';
import {frameDemands} from '../engine/frameActions.js';
import {designInput,DESIGN_VERSION} from '../engine/input.js';
import {createLayout} from '../engine/layout.js';
import {reviewRequest} from '../engine/stored.js';
import {evaluateSteel} from '../engine/steel.js';
import {factorHash,requireProject as ensure,select} from './contract.js';

const service=['steel-axial','steel-flexure-z','steel-flexure-y','steel-shear-y','steel-shear-z',
 'steel-interaction','steel-ltb-mcr','steel-slenderness'];
const elastic=['steel-torsion','steel-torsion-combined'];
const tube=['steel-torsion-strength','steel-torsion-strength-combined'];
const open=['steel-torsion-yield','steel-torsion-shear','steel-torsion-buckling'];
const diagnostic=['steel-torsion-boundary','steel-torsion-stability','steel-torsion-fabrication','steel-torsion-interval'];
export const steelCriteria=Object.freeze([...service,...elastic,...tube,...open,...diagnostic]);
const positive=x=>Number.isFinite(x)&&x>0;
const identity=(id,c,checkId)=>({category:'steel',entityId:id,comboId:c.id,checkId,codeStatus:'NOT_ESTABLISHED'});
const absent=(id,c,key,reason,status='NOT_CHECKED')=>({...identity(id,c,key),reason,status,ratio:null,
 incomplete:status==='NOT_CHECKED'});
function purpose(key,c){
 if(!['service','strength'].includes(c.type))return 'COMBINATION_PURPOSE_REQUIRED';
 if(c.type==='strength'&&(service.includes(key)||elastic.includes(key)))return 'CHECK_REQUIRES_SERVICE_COMBINATION';
 if(c.type==='service'&&(tube.includes(key)||open.includes(key)))return 'CHECK_REQUIRES_STRENGTH_COMBINATION';
 return null;
}

// Reuse the engine's checked member and current-section layout. No search,
// new section, weight application, or second set of combinations is involved.
function specification(model,member,seedRequest){
 const single=frameInventory({...model,members:[member]});
 const excluded=single.excluded.find(e=>!e.channel);
 if(excluded)return {reason:excluded.reason};
 const row=single.steelMembers[0];
 if(!row)return {reason:'STEEL_MEMBER_REQUIRED'};
 const current=reviewRequest(model).members??[],explicit=seedRequest?.members??[];
 ensure(Array.isArray(current)&&Array.isArray(explicit),'DESIGN_MEMBERS_REQUIRED');
 const pick=rules=>rules.filter(r=>r?.id===member.id&&('fabrication' in r||'warping' in r))
  .map(r=>select(r,'id fabrication warping'));
 const old=pick(current),requested=pick(explicit);
 ensure(!old.length||!requested.length||stableHash(old)===stableHash(requested),
  'PROJECT_STEEL_BOUNDARY_CONFLICT',member.id);
 const input=designInput({model,version:DESIGN_VERSION,settings:{mode:'evaluate'},
  members:requested.length?requested:old,catalog:{steel:{sectionId:[member.secId]}}});
 const spec=createLayout(model,single,input).specs[0];
 return {row,spec};
}

function prepare(model,member,set,combo,options){
 const id=member.id,declared=model.loadCombinations.find(c=>c.id===combo.id&&c.enabled!==false);
 const result=set?.memberResults?.[id],host=model.members.find(m=>m.id===id);
 ensure(host&&stableHash(host)===stableHash(member)&&declared&&set?.ok&&!set.isEnvelope&&set.combo&&
  factorHash(declared)===factorHash(combo)&&factorHash(set.combo)===factorHash(combo)&&
  set.summary?.equilibriumOk&&!set.summary.designBlocked&&!set.failedComponents?.length&&
  (set.method!=='direct'||set.designEligibility?.eligible||set.secondOrderTrace?.converged)&&
  !set.unstableMembers?.size&&!set.solver?.suspectedMechanismDofs?.length&&
  result&&!result.loadRecoveryIssues?.length,'PROJECT_STEEL_RESULT_MISMATCH',id);
 if(!result.stationEndClosure?.qualified||!result.forceRecoveryInput?.spanLoads)
  return {reason:'FRAME_RECOVERY_INCOMPLETE'};
 const {row,spec,reason}=specification(model,host,options.seedRequest);
 if(reason)return {reason};
 const solved=result.check?.inputs,section=sectionOf(model,host.secId);
 ensure(['x','y','z'].every(k=>row.localAxes[k].every((v,i)=>Math.abs(v-result.ax[k][i])<1e-9))&&
  ['A','Zy','Zz'].every(k=>solved?.[k]==null||Math.abs(solved[k]-section[k])<=1e-9*section[k]),
  'PROJECT_STEEL_RESULT_MISMATCH',id);
 const cuts=frameDemands(row,result,combo.id,combo.type,model);
 const active=cuts.filter(d=>!(d.x===0&&d.side==='left'||d.x===row.length&&d.side==='right'));
 const torque=active.some(d=>Math.abs(d.T)>1e-8);
 const other=active.some(d=>[d.N,d.My,d.Mz,d.Vy,d.Vz].some(x=>x!==0));
 const evaluation=evaluateSteel(model,spec,combo.type==='service'?cuts:[],null,cuts);
 const checks=new Map(evaluation.checks.map(c=>[c.id,c]));
 const partial=new Set(evaluation.problems.filter(p=>p.status==='NOT_CHECKED').map(p=>p.id));
 return {spec,torque,other,checks,partial,section,compression:active.some(d=>d.N<0),
  bending:active.some(d=>d.My!==0||d.Mz!==0),local:model.designParams?.members?.[id]??{}};
}

// The native screen permits defaults for preliminary work. They do not
// establish restraint, unbraced length or fabrication in a project book.
function limitation(key,{spec,checks,local,compression,bending,partial,section}){
 const lengths=[local.Ky,local.Kz].every(positive);
 const lb=local.Lb??local.LbZ??local.unbracedLength;
 if(key==='steel-slenderness'&&!lengths)return 'STEEL_EFFECTIVE_LENGTH_REQUIRED';
 if(key==='steel-ltb-mcr'&&(![lb,local.C1??local.Cb,local.ltbK,local.ltbKw].every(positive)||
  spec.shape==='H'&&!positive(section.Cw)))
  return 'STEEL_LTB_INPUT_REQUIRED';
 if(service.includes(key)||diagnostic.includes(key))return null;
 if(checks.has('steel-torsion-boundary'))return 'STEEL_TORSION_BOUNDARY_REVIEW';
 if(spec.shape!=='H'&&!['erw','saw'].includes(spec.fabrication))return 'STEEL_TORSION_FABRICATION_REQUIRED';
 if(checks.has('steel-torsion-interval'))return 'STEEL_TORSION_INTERVAL_REVIEW';
 if(key.endsWith('-combined')){
  if(compression&&!lengths)return 'STEEL_EFFECTIVE_LENGTH_REQUIRED';
  const needsLb=spec.shape==='H'||spec.shape==='BOX'&&(bending||compression);
  if(checks.has('steel-torsion-stability')||key===elastic[1]&&needsLb&&!positive(lb))
   return 'STEEL_TORSION_STABILITY_REVIEW';
 }
 return partial.has(key)?'STEEL_PARTIAL_COVERAGE':null;
}

function compact(id,combo,c,info){
 const {id:key,at:d}=c;
 ensure(d?.comboId===combo.id&&d.comboType===combo.type,'PROJECT_STEEL_RESULT_MISMATCH',id);
 const gap=limitation(key,info),failure=c.status==='NG',pending=c.status==='NOT_CHECKED'||!!gap;
 const status=failure?'NG':pending?'NOT_CHECKED':'OK';
 const reason=c.reason??gap??(failure?'CHECK_CRITERION_NOT_SATISFIED':null);
 const out={...identity(id,combo,key),status,reason,incomplete:pending,
  ratio:status!=='NOT_CHECKED'&&Number.isFinite(c.ratio)?c.ratio:null,
  method:service.includes(key)?'allowable-stress-preliminary':'steel-torsion-'+combo.type,
  x:d.x,side:d.side,concurrentDemand:{memberId:id,...d},unit:c.unit};
 if(status!=='NOT_CHECKED'){
  ensure([c.ratio,c.demand,c.capacity].every(Number.isFinite),'PROJECT_STEEL_RESULT_INVALID',id);
  Object.assign(out,{demand:c.demand,capacity:c.capacity});
 }else if(Number.isFinite(c.ratio))out.referenceRatio=c.ratio;
 if(gap&&gap!==reason)out.incompleteReasons=[gap];
 if(c.failedLimits)out.failedLimits=structuredClone(c.failedLimits);
 if(c.torsion)out.torsion=select(c.torsion,'shape scope method branch fabrication warping designThickness intervalStart intervalEnd upperBound');
 return out;
}

export function steelChecks(model,member,set,combo,options={}){
 const id=member.id;
 let info;
 try{
  if(['strength','service'].includes(combo.type))info=prepare(model,member,set,combo,options);
 }catch(e){
  if(!e.code||['PROJECT_STEEL_RESULT_MISMATCH','FRAME_FORCE_MISMATCH'].includes(e.code))throw e;
  info={reason:e.code};
 }
 return steelCriteria.map(key=>{
  const skip=reason=>absent(id,combo,key,reason,'N_A');
  const required=purpose(key,combo);
  if(required)return required==='COMBINATION_PURPOSE_REQUIRED'?absent(id,combo,key,required):skip(required);
  if(info.reason)return absent(id,combo,key,info.reason);
  const {checks,spec}=info,c=checks.get(key);
  if(c)return compact(id,combo,c,info);
  if(service.includes(key))return absent(id,combo,key,'STEEL_CAPACITY_REQUIRED');
  if(!info.torque)return skip('STEEL_NO_TORSION_DEMAND');
  // Some engine branches put a limitation on the principal check only.
  // A named limitation must not read as inapplicable on its review row.
  if(key===diagnostic[2]&&spec.shape!=='H'&&!['saw','erw'].includes(spec.fabrication))
   return absent(id,combo,key,'STEEL_TORSION_FABRICATION_REQUIRED');
  if(key===diagnostic[0]&&spec.shape==='H'&&spec.warping==='unknown')
   return absent(id,combo,key,'STEEL_TORSION_WARPING_REQUIRED');
  if(key===diagnostic[1]){
   const combined=combo.type==='strength'?tube[1]:elastic[1];
   const reason=checks.has(combined)&&limitation(combined,info);
   if(['STEEL_EFFECTIVE_LENGTH_REQUIRED','STEEL_TORSION_STABILITY_REVIEW'].includes(reason))
    return absent(id,combo,key,reason);
  }
  if(diagnostic.includes(key))return skip('STEEL_TORSION_REVIEW_NOT_TRIGGERED');
  if(open.includes(key)&&spec.shape!=='H'||tube.includes(key)&&spec.shape==='H')
   return skip('STEEL_TORSION_OTHER_SECTION');
  if(key===tube[1]&&!info.other)return skip('STEEL_PURE_TORQUE');
  const missing=[...checks.values()].find(v=>v.id.startsWith('steel-torsion')&&v.status==='NOT_CHECKED');
  return absent(id,combo,key,missing?.reason??'STEEL_TORSION_INPUT_REQUIRED');
 });
}
