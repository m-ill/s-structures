import {prepareElasticAnalysis,solveElasticCombination} from '../../solver/elastic/stages.js';
import {analyzePDeltaCombinations} from '../../solver/pdelta/combinations.js';
import {DEFAULT_RESOURCE_BUDGETS,retainedBytes} from '../../core/resourceBudget.js';
import {directMemoryAdmission} from '../../solver/pdelta/constraintContext.js';
import {checkFrameInput,ensure,frameInventory,resizeFrame} from './frameInput.js';
import {applyFrameWeight,gravityOptions,validateFrameLoads} from './frameLoads.js';
import {frameDemands} from './frameActions.js';
import {servicePaths,serviceSample} from './frameService.js';

export function inspectFrame(model) {
 const warnings=checkFrameInput(model);
 return {...frameInventory(model),weight:gravityOptions(model),warnings};
}

// Preserve the model's selected static method. Direct second-order analysis
// must converge and satisfy the solver's own qualification conditions.
function directRuns(prepared,warnings) {
 if(prepared.pDeltaMethod==='off')return null;
 ensure(prepared.pDeltaMethod==='direct','FRAME_METHOD_UNSUPPORTED');
 const direct=analyzePDeltaCombinations(prepared.model,prepared.combos,{pDeltaMethod:'direct'});
 ensure(direct.ok&&direct.designEligibility?.eligible,'FRAME_DIRECT_BLOCKED',direct.reason);
 for(const code of direct.designEligibility.limitationCodes??[])warnings.add(code);
 return direct.byCombo;
}

function combinationResult(prepared,c,runs,warnings) {
 const run=runs?.[c.id];
 ensure(!runs||run?.converged&&run?.ok&&run.designEligibility?.eligible,'FRAME_DIRECT_BLOCKED',c.id);
 const r=runs?run.result:solveElasticCombination(prepared,c);
 ensure(r?.ok&&r.combo?.id===c.id&&!r.isEnvelope&&!r.failedComponents?.length&&
  !r.unstableMembers?.size&&!r.solver?.suspectedMechanismDofs?.length,'FRAME_SOLVE_FAILED',
  {comboId:c.id,reason:r?.reason??r?.failedComponents?.[0]?.reason});
 for(const item of r.solver?.warnings??[])warnings.add(item.code);
 const s=r.summary;
 ensure(s?.equilibriumOk&&Number.isFinite(s.equilibriumResidual)&&
  Number.isFinite(s.maxDisplacement)&&s.maxDisplacement>=0,'FRAME_EQUILIBRIUM_FAILED',c.id);
 for(const {id} of prepared.model.members){
  const m=r.memberResults[id];
  ensure(m&&!m.loadRecoveryIssues?.length&&m.stationEndClosure?.qualified,
   'FRAME_RECOVERY_INCOMPLETE',{comboId:c.id,id});
 }
 return r;
}

function comboSummary(result,comboId,comboType,run) {
 const s=result.summary;
 return {comboId,comboType,maxDisplacementMm:s.maxDisplacement*1000,
  equilibriumResidual:s.equilibriumResidual,equilibriumLimit:s.equilibriumLimit,
  load:s.totalLoadResultant,reaction:s.totalReactionResultant,constraint:s.totalConstraintResultant,
  ...(run?{iterations:run.convergence.iterationCount,amplificationReviews:[]}:{}),
  maxServiceDeflectionMm:null,deflectionMemberId:null,stationCount:0};
}

function appendMember(row,result,combo,paths,warnings,model) {
 const m=result.memberResults[row.id],{comboId,comboType}=combo;
 const demands=frameDemands(row,m,comboId,comboType,model);
 for(const d of demands)row.demands.push(d);
 combo.stationCount+=demands.length;
 if(comboType==='service'){
  const {mm,x,basis,samples,span,review}=serviceSample(row,result.memberResults,paths);
  row.serviceByCombo.push({comboId,x,maxServiceDeflectionMm:mm,basis,...(span?{span}:{}),...(review?{review}:{} )});
  if(row.maxServiceDeflectionMm===null||row.maxServiceDeflectionMm<mm)
   Object.assign(row,{maxServiceDeflectionMm:mm,serviceComboId:comboId,serviceX:x,serviceBasis:basis,serviceSamples:samples});
  if(combo.maxServiceDeflectionMm===null||combo.maxServiceDeflectionMm<mm){
   combo.maxServiceDeflectionMm=mm;combo.deflectionMemberId=row.id;
  }
 }else if(combo.amplificationReviews&&row.fc){
  const status=result.firstOrderMomentComparison?.members?.[row.id]?.status??'NOT_CHECKED';
  if(status!=='WITHIN_RECOVERY_INTERVALS'){
   combo.amplificationReviews.push({id:row.id,status});
   warnings.add('DIRECT_AMPLIFICATION_REVIEW');
  }
 }
}

function prepareRun(model,types) {
 const settings=model.analysisSettings;
 const stations=Math.max(21,settings.memberStations??21);
 const cap=DEFAULT_RESOURCE_BUDGETS.workerAdmissionBytes;
 const dense=directMemoryAdmission(model,{maxWorkingBytes:settings.maxWorkingBytes??cap});
 // Keep the native dense admission bound and also reserve for input copies,
 // load discontinuities and concurrent force tuples retained across cases.
 const samples=stations*model.members.length+4*model.loads.length;
 const estimate=dense.estimatedBytes+6*retainedBytes(model)+samples*types.size*(settings.pDeltaMethod==='direct'?4096:1024);
 ensure(dense.ok&&Number.isSafeInteger(estimate)&&estimate<=Math.min(cap,dense.maxBytes),
  'FRAME_ANALYSIS_BUDGET',estimate);
 const prepared=prepareElasticAnalysis({...model,analysisSettings:{...settings,validateBeforeSolve:true}});
 ensure(!prepared.terminal&&prepared.output.ok,'FRAME_PREPARATION_FAILED',prepared.validation.errors.slice(0,5));
 // Migration must not invent a new load case or rewrite a selected factor.
 ensure(prepared.combos.length===model.loadCombinations.length&&prepared.combos.every((c,i)=>{
  const source=model.loadCombinations[i];
  return c.id===source.id&&Object.keys(c.factors).length===Object.keys(source.factors).length&&
   Object.keys(c.factors).every(k=>c.factors[k]===source.factors[k]);
 }),'FRAME_COMBINATIONS_CHANGED');
 prepared.combos=prepared.combos.filter(c=>types.has(c.id));
 return prepared;
}

/** Independent full-frame solve for one candidate. Supply the original model
 * each time, including for manual self-weight deltas. No force is rescaled
 * from an earlier trial. Public units are mm, m, MPa, kN, kN·m. */
export function analyzeFrame(input,specs=[],options={}) {
 const base=inspectFrame(input),model=structuredClone(input),warnings=new Set(base.warnings);
 ensure(options&&typeof options==='object'&&!Array.isArray(options),'FRAME_OPTIONS_INVALID');
 for(const member of model.members)member.type??='frame';
 ensure(base.members.length+base.steelMembers.length,'FRAME_NO_DESIGN_MEMBERS',base.excluded);
 const loads=validateFrameLoads(model,base,options,warnings),{types}=loads;
 const {next,changed}=resizeFrame(model,base,specs);
 const selfWeight=applyFrameWeight(model,base,next,loads,options,warnings);
 const prepared=prepareRun(model,types);
 const runs=directRuns(prepared,warnings),combinations=[];
 const rows=[...next.members,...next.steelMembers],paths=servicePaths(model,rows);
 for(const row of rows)Object.assign(row,{demands:[],serviceByCombo:[],maxServiceDeflectionMm:null,
  serviceComboId:null,serviceX:null,serviceBasis:null});
 for(const c of prepared.combos){
  const result=combinationResult(prepared,c,runs,warnings);
  const combo=comboSummary(result,c.id,types.get(c.id),runs?.[c.id]);
  for(const row of rows)appendMember(row,result,combo,paths,warnings,prepared.model);
  combinations.push(combo);
 }
 const active=d=>[d.N,d.Vy,d.Vz,d.T,d.My,d.Mz].some(v=>v!==0);
 ensure(rows.some(row=>row.demands.some(active)),'FRAME_NO_RESPONSE');
 if(next.members.length)ensure(next.members.some(row=>row.demands.some(d=>d.comboType==='strength'&&active(d))),
  'FRAME_NO_STRENGTH_RESPONSE');
 if(rows.some(row=>!row.demands.some(d=>d.comboType===(row.fc?'strength':'service')&&active(d))))
  warnings.add('MEMBER_WITHOUT_DESIGN_RESPONSE');
 const service=combinations.filter(c=>c.comboType==='service');
 if(!service.length)warnings.add('SERVICE_COMBINATION_MISSING');
 if(next.excluded.length)warnings.add('NON_DESIGN_MEMBERS_RETAINED');
 if(model.massSources.length||model.loadCases.some(c=>c.type==='seismic'||c.family==='E'))
  warnings.add('MASS_DEPENDENT_ACTIONS_FIXED');
 if(model.analysisCases.some(c=>c.kind==='static'&&c.settings?.pDeltaMethod&&
  c.settings.pDeltaMethod!==prepared.pDeltaMethod))warnings.add('CASE_METHOD_DIFFERS_FROM_STATIC_MODEL');
 for(const w of prepared.validation.warnings)warnings.add(w.code);
 const affectedDetails=rows.filter(r=>r.detailChannels.length&&changed.includes(r.id)).map(
  r=>({id:r.id,channels:r.detailChannels}));
 if(affectedDetails.length)warnings.add('LINKED_DETAIL_REVIEW');
 const max=(key,list=combinations)=>list.length?list.reduce((n,r)=>Math.max(n,r[key]),0):null;
 return {model,...next,summary:{method:runs?'direct':'linear',stiffness:'gross',comboIds:[...types.keys()],
  skippedComboIds:model.loadCombinations.filter(c=>!types.has(c.id)).map(c=>c.id),
  combinations,maxDisplacementMm:max('maxDisplacementMm'),maxServiceDisplacementMm:max('maxDisplacementMm',service),
  maxServiceDeflectionMm:max('maxServiceDeflectionMm',service),equilibriumResidual:max('equilibriumResidual'),
  stationCount:combinations.reduce((s,c)=>s+c.stationCount,0),changed,affectedDetails,
  selfWeight,warnings:[...warnings],designTransferAllowed:false}};
}
