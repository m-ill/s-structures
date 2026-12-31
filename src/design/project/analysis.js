import {prepareElasticAnalysis,solveElasticCombination} from '../../solver/elastic/stages.js';
import {analyzePDeltaCombinations} from '../../solver/pdelta/combinations.js';
import {runRcServiceIteration} from '../../compute/product/rcServiceIteration.js';
import {directMemoryAdmission} from '../../solver/pdelta/constraintContext.js';
import {DEFAULT_RESOURCE_BUDGETS,retainedBytes} from '../../core/resourceBudget.js';
import {requireProject as ensure,modelHash,factorHash,checkProjectInput,support} from './contract.js';

function admission(model,count){
 const cap=DEFAULT_RESOURCE_BUDGETS.workerAdmissionBytes;
 const dense=directMemoryAdmission(model,{maxWorkingBytes:model.analysisSettings.maxWorkingBytes??cap});
 const samples=Math.max(21,model.analysisSettings.memberStations??21)*model.members.length+4*model.loads.length;
 const estimate=dense.estimatedBytes+6*retainedBytes(model)+samples*count*4096;
 ensure(dense.ok&&Number.isSafeInteger(estimate)&&estimate<=Math.min(cap,dense.maxBytes),
  'PROJECT_ANALYSIS_BUDGET',estimate);
}
export function verifySolution(model,set,combo,method,hash){
 const id=combo.id;
 ensure(set?.ok&&!set.isEnvelope&&set.combo&&factorHash(set.combo)===factorHash(combo)&&
  !set.failedComponents?.length&&!set.unstableMembers?.size&&!set.solver?.suspectedMechanismDofs?.length,
  'PROJECT_SOLVE_FAILED',{id,reason:set?.reason||set?.failedComponents?.[0]?.reason});
 const s=set.summary;
 ensure(s?.equilibriumOk&&!s.designBlocked&&Number.isFinite(s.equilibriumResidual)&&
  Number.isFinite(s.maxDisplacement)&&s.maxDisplacement>=0,'PROJECT_EQUILIBRIUM',id);
 if(method==='direct')ensure(set.method==='direct'&&set.convergence?.converged!==false&&
  set.designEligibility?.eligible,'PROJECT_DIRECT_INCOMPLETE',id);
 if(method==='kds')ensure(set.method==='direct'&&set.secondOrderTrace?.converged&&
  !set.secondOrderTrace.limitationCodes?.length&&set.stiffnessProvenance?.sourceModelHash===hash&&
  set.stiffnessProvenance.frameRefinement?.converged,'PROJECT_STIFFNESS_INCOMPLETE',id);
 for(const m of model.members){
  const r=set.memberResults?.[m.id];
  ensure(r&&!r.loadRecoveryIssues?.length&&(method==='kds'?
   r.refinement?.cutEquilibriumVerified&&set.memberServiceResponses?.[m.id]?.memberId===m.id:
   r.stationEndClosure?.qualified),'PROJECT_END_RECOVERY',{id,member:m.id});
 }
 for(const n of model.nodes){
  const d=set.disp?.[n.id];
  ensure(d?.length===6&&Array.from(d).every(Number.isFinite),'PROJECT_DISPLACEMENT',{id,node:n.id});
  if(support(n))ensure(set.reactions?.[n.id],'PROJECT_REACTION',{id,node:n.id});
 }
}

// Every pass gets its own model, stiffness, factorization and actual combinations.
// No interpolation between revisions and no envelope as a design load.
export async function solveProject(model,analysis,{progress,signal}){
 const combos=checkProjectInput(model),hash=modelHash(model);
 admission(model,combos.length);
 const prepared=prepareElasticAnalysis(model);
 ensure(!prepared.terminal&&prepared.output.ok,'PROJECT_ANALYSIS_INPUT',prepared.validation.errors.slice(0,3));
 ensure(modelHash(prepared.model)===hash,'PROJECT_MODEL_NORMALIZATION');
 const method=analysis==='kds'?'kds':prepared.pDeltaMethod;
 ensure(['off','direct','kds'].includes(method),'PROJECT_ANALYSIS_METHOD',method);
 const byCombo={},issues=[];
 const active=new Set(combos.map(c=>c.id));
 // Preserve per-case declarations on the saved book but prevent a first-order
 // project run from silently replacing an active second-order case.
 for(const c of model.analysisCases??[]){
  if(method!=='off'||c.kind!=='static'||c.enabled===false||c.settings?.pDeltaMethod!=='direct')continue;
  const id=c.settings.comboId;
  if(id&&!active.has(id))continue;
  issues.push({code:'CASE_METHOD_DIFFERS_FROM_STATIC_MODEL',caseId:c.id,...(id?{comboId:id}:{}),
   message:'개별 해석 케이스에 직접 2차가 지정됐습니다. 이 결과는 프로젝트에서 선택한 1차 탄성해석입니다. 해석법을 확인하세요.'});
 }
 for(const code of new Set(prepared.validation.warnings.map(w=>w.code)))if(code)issues.push({code});
 for(const [index,combo] of combos.entries()){
  const id=combo.id;
  signal?.throwIfAborted();
  progress('analysis',index,combos.length,id);
  let set;
  if(method==='kds'){
   const run=await runRcServiceIteration(model,{comboIds:[id],signal,prismaticStudy:true,
    stiffnessMode:'kds-elastic-second-order',tolerance:1e-9,spatialTolerance:.01,maxRefinements:3});
   ensure(run.ok&&run.converged&&run.spatialConverged&&run.sourceModelHash===hash,
    'PROJECT_STIFFNESS_INCOMPLETE',{id,reason:run.reason});
   set=run.analysis?.byCombo?.[id];
  }else if(method==='direct'){
   const result=analyzePDeltaCombinations(prepared.model,[combo],{pDeltaMethod:'direct',signal});
   const run=result.byCombo?.[id];
   ensure(result.ok&&run?.ok&&run.converged&&run.designEligibility?.eligible,
    'PROJECT_DIRECT_INCOMPLETE',{id,reason:run?.reason||result.reason});
   set=run.result;
  }else set=solveElasticCombination(prepared,combo,{signal});
  verifySolution(model,set,combo,method,hash);
  const warnings=[...(set.solver?.warnings??[]).map(v=>v.code),...(set.designEligibility?.limitationCodes??[])];
  for(const code of new Set(warnings))if(code)issues.push({code,comboId:id});
  byCombo[id]=set;
 }
 ensure(modelHash(model)===hash,'PROJECT_MODEL_CHANGED');
 return {ok:true,byCombo,method,hash,pDeltaMethod:method==='off'?'off':'direct',issues};
}
