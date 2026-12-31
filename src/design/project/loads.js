import {stableHash,stableStringify} from '../../core/stableHash.js';
import {SOLVER_UNIT_POLICY,validateUnits} from '../../core/units.js';
import {memberAxes} from '../../core/memberAxes.js';
import {materialOf} from '../../core/catalogs.js';
import {inferLoadCaseFamily} from '../../loads/loadCaseMetadata.js';
import {buildLoadAudit} from '../../loads/loadAudit.js';
import {resolveLoadDirection,FIXED_END_AXIS} from '../../loads/fixedEnd/common.js';
import {createSelfWeightLoads,buildEquilibriumSummary} from '../../solver/linear3dPost.js';
import {ensure} from '../engine/frameInput.js';
import {gravityOptions} from '../engine/frameLoads.js';
import {fields,floorGravity,gravity,same} from './loadsGravity.js';
import {floorLateral} from './loadsLateral.js';

function validate(model) {
 ensure(!validateUnits(model.units).length&&Object.entries(SOLVER_UNIT_POLICY).every(
  ([k,v])=>model.unitSystem?.internal?.[k]===v),'FRAME_UNITS_INVALID');
 for(const key of ['nodes','members','loads','loadCases','loadCombinations']){
  const rows=model[key];
  ensure(Array.isArray(rows)&&rows.every(r=>typeof r?.id==='string'&&r.id.trim()===r.id&&r.id&&
   r.id!=='prototype'&&!(r.id in Object.prototype))&&new Set(rows.map(r=>r.id)).size===rows.length,
  'PROJECT_LOAD_ID',key);
 }
 ensure(model.nodes.every(n=>[n.x,n.y,n.z??0].every(Number.isFinite))&&model.members.every(m=>m.enabled!==false),
  'PROJECT_LOAD_GEOMETRY');
 const sw=model.analysisSettings?.includeSelfWeight;
 ensure(typeof sw==='boolean'&&(model.analysisSettings.selfWeight?.enabled??sw)===sw,'FRAME_WEIGHT_CONFLICT');
 const cases=new Map(model.loadCases.filter(c=>c.enabled!==false).map(c=>[c.id,c]));
 for(const c of cases.values()){
  const family=inferLoadCaseFamily({type:c.type});
  ensure(!c.family||family==='OTHER'||inferLoadCaseFamily(c)===family,'PROJECT_LOAD_FAMILY',c.id);
 }
 for(const c of model.loadCombinations.filter(c=>c.enabled!==false)){
  const entries=Object.entries(c.factors??{});
  ensure(entries.some(([,v])=>v)&&entries.every(([k,v])=>Number.isFinite(v)&&(!v||cases.has(k))),
   'FRAME_FACTORS_INVALID',c.id);
 }
 const audit=buildLoadAudit(model);
 const invalid=audit.issues.filter(i=>i.severity==='error'||['load-unit-mismatch','duplicate-generated-key'].includes(i.code));
 ensure(!invalid.length,'FRAME_LOAD_AUDIT',invalid.map(i=>i.code));
 for(const l of model.loads){
  ensure(l.case&&l.enabled!==false,'PROJECT_LOAD_DISABLED',l.id);
  ensure(['P','M','w','w1','w2','pressure','dT','dTtop','dTbot'].every(k=>l[k]==null||Number.isFinite(l[k])),
   'PROJECT_LOAD_VALUE',l.id);
 }
 return cases;
}

function derive(model,basis,cases,issue) {
 fields(basis,['mode','reference','externalReference','deadCase','unitWeight','slab','roofHead','floors','wind','seismic']);
 ensure(basis.mode==='derive'&&!model.analysisSettings.includeSelfWeight,'FRAME_WEIGHT_CONFLICT');
 const plan=new Map();
 const put=(id,load)=>{
  const key=JSON.stringify(id);
  ensure(!plan.has(key)&&Number.isFinite(load.P??load.w),'PROJECT_LOAD_VALUE',id);
  plan.set(key,load);
 };
 const g=floorGravity(model,basis,cases,put);
 const ledger=floorLateral(model,basis,cases,[...plan.values()],g,put,issue);
 if(g.rows.some(r=>r.deadPressure<basis.slab*basis.unitWeight-1e-9))
  issue('SLAB_WEIGHT_REVIEW','슬래브 포함 면하중이 입력 두께와 단위중량의 곱보다 작습니다. 슬래브 자중 산정을 확인하십시오.',basis.deadCase);
 return {plan,ledger};
}

const sameInput=(a,b)=>stableStringify(a)===stableStringify(b);
const target=l=>JSON.stringify([l.case,l.type,l.node,l.member]);
function matches(l,wanted) {
 if(target(l)!==target(wanted)||l.dir!==wanted.dir||
    [l.type==='nodal'?l.w:l.P,l.fz,l.w1,l.w2,l.M].some(v=>v!=null)||
    !same(l.P??l.w,wanted.P??wanted.w))return false;
 const direction=resolveLoadDirection(l);
 return direction.ok&&direction.global.every((v,i)=>same(v,FIXED_END_AXIS[l.dir][i]))&&
  (l.shape??'uniform')==='uniform'&&l.from==null&&l.to==null;
}

// Never replace by case name alone. First replay the declared source, then
// bind each source action once (two column halves can share a node). A
// truly empty set of managed patterns is also a valid initial generation.
function install(model,prior,next) {
 const managed=new Set(next.ledger.generatedCases);
 ensure(prior.ledger.generatedCases.every(id=>managed.has(id)),'PROJECT_LOAD_SCOPE_CHANGED');
 const used=new Set(model.loads.map(l=>l.id)),groups=new Map();
 for(const [key,l] of prior.plan){
  const t=target(l);
  if(!groups.has(t))groups.set(t,[]);
  groups.get(t).push({key,l});
 }
 let serial=0;
 const unassigned=new Map(next.plan),reserved=new Map(),bindings=[];
 const owned=model.loads.filter(l=>managed.has(l.case));
 for(const l of owned){
  const bucket=groups.get(target(l)),index=bucket?.findIndex(r=>matches(l,r.l))??-1;
  ensure(index>=0,'PROJECT_LOAD_SOURCE_MISMATCH',l.id);
  const [{key}]=bucket.splice(index,1);
  const wanted=unassigned.get(key);
  unassigned.delete(key);
  if(wanted&&matches(l,wanted))reserved.set(l.id,l);
  else {
   ensure(!l.userModified&&!l.generatedKey&&!l.generatedBy&&!l.derivation,'PROJECT_LOAD_PROTECTED',l.id);
   if(wanted)reserved.set(l.id,{...l,...wanted,...(l.direction?{direction:[...FIXED_END_AXIS[wanted.dir]]}:{})});
  }
  bindings.push({id:l.id,key,action:!wanted?'removed':reserved.get(l.id)===l?'retained':'updated'});
 }
 ensure(!owned.length||[...groups.values()].every(bucket=>!bucket.length),'PROJECT_LOAD_SOURCE_INCOMPLETE');
 model.loads=model.loads.flatMap(l=>!managed.has(l.case)?[l]:reserved.has(l.id)?[reserved.get(l.id)]:[]);
 for(const [key,l] of unassigned){
  let id;
  do{id='PL-'+(++serial);}while(used.has(id));
  model.loads.push({id,...l});
  bindings.push({id,key,action:'added'});
 }
 return bindings;
}

function auditBase(model,ledger) {
 for(const {caseId,base} of ledger.patterns){
  const loads=model.loads.filter(l=>l.case===caseId);
  const s=buildEquilibriumSummary(model.nodes,model.members,loads,{});
  const actual=s.totalLoadResultant.slice(),z=ledger.baseOrigin.z;
  actual[3]+=z*actual[1];
  actual[4]-=z*actual[0];
  // Native levels cluster nodes within 1 micrometre of the storey plane.
  const tol=2e-6*(Math.abs(actual[0])+Math.abs(actual[1]));
  ensure(!s.equilibriumIssues.length&&actual.every((v,i)=>same(v,base[i])||
   (i===3||i===4)&&Math.abs(v-base[i])<=tol),'PROJECT_BASE_MOMENT',caseId);
 }
}

function external(model,cases,issue) {
 const auto=model.analysisSettings.includeSelfWeight;
 const native=auto?createSelfWeightLoads(model):[];
 const weight=gravityOptions(model);
 if(auto){
  const used=new Set(model.loads.map(l=>l.id));
  ensure(!weight.explicit.length&&native.every(l=>!used.has(l.id)&&cases.has(l.case)),'FRAME_WEIGHT_CONFLICT');
  const byMember=new Map(native.filter(l=>l.member).map(l=>[l.member,l]));
  const nodes=new Map(model.nodes.map(n=>[n.id,n])),members=new Map(model.members.map(m=>[m.id,m]));
  let overlap=buildLoadAudit(model).selfWeightCandidates.length>0;
  for(const l of model.loads){
   const match=byMember.get(l.member),m=members.get(l.member);
   if(!match||!m||match.case!==l.case||l.type!=='udl'||(l.shape??'uniform')!=='uniform')continue;
   const axes=memberAxes(nodes.get(m.n1),nodes.get(m.n2),m.localAxis);
   const d=resolveLoadDirection(l,axes);
   ensure(d.ok,'FRAME_LOAD_DIRECTION',l.id);
   if(!same(d.global[2]*Math.sign(l.w),-1))continue;
   const mat=materialOf(model,m.matId),line=[match.w];
   if(mat.kind==='concrete')line.push(match.w*24/(mat.density*gravity));
   if(!line.some(w=>Math.abs(Math.abs(l.w)-w)<=Math.max(.005,.005*w)))continue;
   ensure(l.variant==='superimposed','FRAME_WEIGHT_DUPLICATE_CANDIDATE',l.id);
   overlap=true;
  }
  if(overlap)
   issue('SELF_WEIGHT_OVERLAP_REVIEW','추가 고정하중과 자동 자중의 중복 여부를 확인하십시오.');
 }
 const names=[...cases.values()].filter(c=>inferLoadCaseFamily(c)==='D').map(c=>c.id);
 const loads=[...model.loads,...native].filter(l=>names.includes(l.case));
 // An external resultant gives no evidence for the tributary areas or
 // seismic weight. Summing multiple alternative dead cases would be unsafe.
 const summary=names.length===1&&loads.length?buildEquilibriumSummary(model.nodes,model.members,loads,{}):null;
 const dead=summary&&!summary.equilibriumIssues.length?-summary.totalLoad[2]:null;
 issue('LOAD_SOURCE_REVIEW','외부 입력을 유지합니다. 부담면적과 질량의 산정 근거를 확인하십시오.');
 return {rows:[],generatedCases:[],bindings:[],dead,fixed:null,above:null,mass:null,ex:null,ey:null,wx:null,wy:null};
}

// These declarations stay on the model for separate dynamic analyses.
function differentMassSource(model,{combos}) {
 return model.analysisSettings.massSource||model.nodes.some(n=>n.mass)||model.massSources?.some(s=>{
  const entries=s.combos?.length?s.combos:s.components??[];
  return s.includeNodeMass||s.includeMemberMass||s.includeSelfWeight||s.includeShellMass||
   !same(s.gravity??gravity,gravity)||entries.length!==combos.length||
   !combos.every(c=>entries.some(v=>(v.case??v.caseId)===c.case&&same(v.factor,c.factor)));
 });
}

function physical(model) {
 return stableHash({sections:model.sections,materials:model.materials,
  members:model.members.map(m=>[m.id,m.n1,m.n2,m.matId,m.secId,m.customProps,m.taper]),
  nodes:model.nodes.map(n=>[n.id,n.x,n.y,n.z,n.mass])});
}

/** kN and m. Source and revision enter with identical original load records.
 * To edit the pressures of an existing plan pass the verified old basis as
 * argument four. Keep the returned model and the new basis together on reopen.
 * Existing load reviews do not acquire a new approval from this function. */
export function rebuildProjectLoads(sourceModel,revisionModel,basis,sourceBasis=basis) {
 basis??={mode:'external'};
 const {mode,reference='',externalReference=''}=basis;
 ensure(typeof reference==='string'&&typeof externalReference==='string','PROJECT_LOAD_REFERENCE');
 const model=structuredClone(revisionModel);
 const cases=validate(model);
 if(sourceModel!==revisionModel)validate(sourceModel);
 for(const k of ['loads','loadCases','loadCombinations','massSources'])
  ensure(sameInput(sourceModel[k],model[k]),'PROJECT_LOAD_REVISION_CONFLICT',k);
 ensure(sourceModel.analysisSettings?.includeSelfWeight===model.analysisSettings.includeSelfWeight,'FRAME_WEIGHT_CONFLICT');
 const issues=[];
 const issue=(code,message,caseId)=>issues.push({code,message,...(caseId?{caseId}:{})});
 if(!reference.trim())issue('LOAD_REFERENCE_REQUIRED','하중 산정 근거를 입력하십시오.');
 let ledger;
 if(mode==='derive'){
  const next=derive(model,basis,cases,issue);
  const prior=revisionModel===sourceModel&&basis===sourceBasis?next:derive(sourceModel,sourceBasis,cases,()=>{});
  ledger=next.ledger;
  ledger.bindings=install(model,prior,next);
  auditBase(model,ledger);
  if(!same(sourceBasis.slab*sourceBasis.unitWeight,basis.slab*basis.unitWeight)&&
     ledger.rows.some((r,i)=>r.superimposed===null&&same(prior.ledger.rows[i]?.deadPressure,r.deadPressure)))
   issue('SLAB_PRESSURE_REVIEW','슬래브 단위면적당 자중이 바뀌었습니다. 기존 총 고정면하중을 유지한 층을 확인하십시오.',basis.deadCase);
  const sourceGravity=gravityOptions(model);
  ensure(!sourceGravity.explicitCases.some(id=>!ledger.generatedCases.includes(id)),'FRAME_WEIGHT_CONFLICT');
  if(differentMassSource(model,ledger.massSource))
   issue('SEISMIC_MASS_SOURCE_REVIEW','등가 정적하중용 질량과 별도의 동적해석 질량원을 대조하십시오.');
 }else{
  fields(basis,['mode','reference','externalReference']);
  ensure(mode==='external','PROJECT_LOAD_MODE');
  ledger=external(model,cases,issue);
 }
 if(mode==='derive'&&!model.loadCombinations.some(c=>c.enabled!==false&&c.type==='strength'&&c.factors[basis.deadCase]>0))
  issue('PROJECT_GRAVITY_COMBO_REQUIRED','고정하중을 양의 계수로 포함한 강도조합이 없습니다.',basis.deadCase);
 const geometryChanged=physical(sourceModel)!==physical(model);
 const changed=!sameInput(sourceModel.loads,model.loads)||geometryChanged&&model.analysisSettings.includeSelfWeight;
 const externalCases=[...cases.keys()].filter(id=>!ledger.generatedCases.includes(id));
 if(mode==='derive'&&externalCases.length&&!externalReference.trim())
  issue('EXTERNAL_LOAD_REFERENCE_REQUIRED','유지한 외부하중의 사용 근거를 확인하십시오.');
 if(mode==='external'&&geometryChanged&&!model.analysisSettings.includeSelfWeight)
  issue('SELF_WEIGHT_REVIEW_REQUIRED','단면 변경 후 외부 고정하중에 반영된 자중을 다시 산정하십시오.');
 for(const id of externalCases){
  const family=inferLoadCaseFamily(cases.get(id));
  if(mode==='derive'&&['D','L','Lr','S','R','F','EQUIPMENT','CONSTRUCTION','OTHER'].includes(family))
   issue('EXTERNAL_MASS_REVIEW','이 외부 패턴은 산정 고정하중 합계 및 지진중량에서 제외되었습니다. 자중 중복과 질량 참여를 확인하십시오.',id);
  if(family==='E')
   issue('EXTERNAL_SEISMIC_REVIEW_REQUIRED','외부 지진력의 질량·분포·조합을 다시 확인하십시오.',id);
 }
 for(const id of cases.keys()){
  if(!model.loadCombinations.some(c=>c.enabled!==false&&c.factors[id]))issue('UNUSED_LOAD_CASE','하중조합에 사용되지 않은 패턴입니다.',id);
  if(!model.loads.some(l=>l.case===id&&(l.P??l.w??1)!==0)&&!(model.analysisSettings.includeSelfWeight&&gravityOptions(model).caseId===id))
   issue('EMPTY_LOAD_CASE','활성 하중이 없는 패턴입니다.',id);
 }
 const basisHash=stableHash(basis),sourceBasisHash=stableHash(sourceBasis??basis);
 return {model,ledger:{mode,reference,externalReference,issues,externalCases,changed,geometryChanged,
  basis:structuredClone(basis),basisHash,sourceBasisHash,basisChanged:basisHash!==sourceBasisHash,
  nativeSelfWeight:model.analysisSettings.includeSelfWeight,...ledger}};
}
