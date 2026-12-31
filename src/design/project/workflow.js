import {runGarage,verifyGarage} from '../garage/workflow.js';
import {stableHash} from '../../core/stableHash.js';
import {feedbackReach} from '../../compute/product/designFeedbackPaths.js';
import {PROJECT_VERSION,projectEngine,checkRequest,modelHash,keyOf,requireProject as ensure,select} from './contract.js';
import {prepareLegacyWeight,rebuildRevisionLoads} from './legacyWeight.js';
import {rebuildProjectLoads} from './loads.js';
import {planProjectWithLocks,applyProjectWithLocks,verifyLegacyLocks} from './legacyLocks.js';
import {evaluateRevision,verifyRevision} from './revision.js';
import {compareChecks} from './scope.js';
import {seedProject} from './seed.js';

export {PROJECT_VERSION};
export function projectRequest(model,options={}){
 return {version:PROJECT_VERSION,model:structuredClone(model),basis:{mode:'external',reference:''},
  strategy:'review',analysis:'model',context:{},...structuredClone(options)};
}

const reactions=c=>stableHash(c.foundations.map(f=>[f.nodeId,f.reaction]).sort(([a],[b])=>a<b?-1:a>b?1:0));

function compare(base,trial,planning=base){
 const comparison=compareChecks(base.rows,trial.rows);
 ensure(!comparison.lost.length,'PROJECT_ROWS_LOST',comparison.lost.slice(0,4));
 ensure(base.traces.length===trial.traces.length,'PROJECT_COMBO_LINK');
 for(const [i,c] of base.traces.entries())ensure(c.factorHash===trial.traces[i].factorHash,'PROJECT_COMBO_LINK',c.id);
 if(planning!==base&&planning!==trial){
  comparison.optimization=compareChecks(planning.rows,trial.rows);
  ensure(!comparison.optimization.lost.length,'PROJECT_ROWS_LOST');
  comparison.originalRegressions=comparison.regressions;
  comparison.regressions=[...new Set([...comparison.regressions,...comparison.optimization.regressions])];
 }
 const reached=trial.model.members.filter((m,i)=>m.secId!==base.model.members[i]?.secId);
 const affected=feedbackReach(reached.length?'section-dimensions':'reinforcement');
 return {...comparison,sections:reached.map(m=>m.id),affected:affected.reaches,
  reactionsChanged:trial.traces.filter((c,i)=>reactions(c)!==reactions(base.traces[i])).map(c=>c.id),
  loadsChanged:stableHash(base.model.loads)!==stableHash(trial.model.loads)||trial.ledger.changed};
}

export function sameLoadBasis(a,b){
 const physical=({reference,externalReference,...actions})=>stableHash(actions);
 return physical(a)===physical(b);
}
function disposition(strategy,comparison,issues,trial){
 if(!trial)return strategy==='review'?'REVIEWED':'NO_CANDIDATE';
 if(comparison.regressions.length||comparison.lost.length)return 'HOLD_REGRESSION';
 // A missing project profile blocks issuance separately, even when the
 // local before/after comparison is usable. Never promote incomplete loads,
 // balance, analysis coverage or a gain due only to a changed load basis.
 if(issues.length||trial.issues.some(i=>i.code!=='PROJECT_PROFILE_REQUIRED'))return 'HOLD_INPUT';
 if(strategy==='review')return 'LOAD_REVIEW';
 if(comparison.deferred.length||comparison.optimization?.deferred.length)return 'HOLD_METHOD';
 if(strategy==='repair'&&!(comparison.optimization??comparison).improved.length)return 'NO_VERIFIED_GAIN';
 const s=trial.summary;
 if(s.counts.NG||s.counts.FAILED)return 'PARTIAL_IMPROVEMENT';
 return s.pending||s.review||trial.issues.length?'REVIEW_WITH_OPEN_ITEMS':'REVIEW_CANDIDATE';
}

// A local optimum can degrade a joint or redistribute loads adversely.
// If that occurs, re-run the search with sections held constant and compare
// both fully solved models. Never replace one unsolved assumption with another.
function newConcerns(revision,delta){
 const current=new Map(revision.rows.map(r=>[keyOf(r),r]));
 const byCheck=new Map();
 for(const key of delta.regressions){
  const row=current.get(key);
  ensure(row,'PROJECT_FEEDBACK_LINK');
  let group=byCheck.get(row.checkId);
  if(!group){
   group={checkId:row.checkId,count:0,example:select(row,'entityId comboId status reason ratio')};
   byCheck.set(row.checkId,group);
  }
  group.count++;
 }
 return [...byCheck.values()].sort((a,b)=>b.count-a.count);
}
function outcome(stage,revision,delta,changes,issues){
 const {counts,pending,review}=revision.summary;
 return {stage,id:revision.id,modelHash:revision.modelHash,counts,pending,review,
  changes,concerns:newConcerns(revision,delta),regressions:delta.regressions.length,improved:(delta.optimization??delta).improved.length,
  issues:issues.length+revision.issues.filter(i=>i.code!=='PROJECT_PROFILE_REQUIRED').length};
}
function safer(a,b){
 const grade=x=>[x.regressions,x.counts.FAILED,x.issues,x.counts.NG,x.pending,x.review,-x.improved];
 const left=grade(a),right=grade(b);
 for(let i=0;i<left.length;i++)if(left[i]!==right[i])return left[i]<right[i];
 return false;
}
export async function runProject(request,{signal,onProgress=()=>{}}={}){
 if(request?.analysis==='garage')return runGarage(request,{signal,onProgress});
 const inputHash=checkRequest(request),source=structuredClone(request);
 const {basis,sourceBasis,strategy,analysis}=source;
 const sourceHash=modelHash(source.model);
 let pass='base';
 const progress=(stage,index=0,total=0,item='')=>{
  signal?.throwIfAborted();
  onProgress({stage,pass,index,total,item});
 };
 progress('loads');
 const {model,seedRequest}=prepareLegacyWeight(source),preparedHash=modelHash(model);
 const edit=sourceBasis?.mode==='derive'&&basis?.mode==='derive'&&!sameLoadBasis(sourceBasis,basis);
 const startBasis=edit?sourceBasis:basis;
 const origin=rebuildProjectLoads(model,model,startBasis);
 const base=await evaluateRevision(origin,analysis,{signal,progress,seedRequest});
 let changes=[],candidate=null,comparison=null,trial=null,search=null,planning=base;
 // Rank changes against the actual proposed loads. Keep a separate receipt
 // when the user edits both floor actions and geometry in one request.
 if(edit&&strategy!=='review'){
  pass='loads';
  const loads=rebuildProjectLoads(base.model,base.model,basis,sourceBasis);
  planning=await evaluateRevision(loads,analysis,{signal,progress,seedRequest});
 }
 let issues=planning!==base?[...planning.ledger.issues]:[];
 if(strategy!=='review'){
  progress('planning');
  if(strategy==='seed')candidate=seedProject(planning,{...source,seedRequest},progress);
  else {
   if(strategy==='manual')changes=source.changes;
   else{
    const plan=planProjectWithLocks(planning.model,{rows:planning.rows},{...source.options,objective:strategy},seedRequest);
    issues.push(...plan.issues);
    search=select(plan,'comparisons objective basis quantityScope excludedLocks');
    changes=plan.changes;
   }
   if(changes.length)candidate=applyProjectWithLocks(planning.model,changes,seedRequest);
  }
  issues.push(...candidate?.issues??[]);
 }
 ensure(base.modelHash===modelHash(base.model)&&planning.modelHash===modelHash(planning.model),'PROJECT_BASE_MODIFIED');
 if(candidate?.model||edit){
   pass='trial';
   progress('loads');
   if(!candidate?.model&&planning!==base)trial=planning;
   else{
    const updated=rebuildRevisionLoads(planning.model,candidate?.model??planning.model,basis,planning===base?startBasis:basis,seedRequest);
    ensure(edit||modelHash(updated.model)!==base.modelHash,'PROJECT_UNCHANGED');
    trial=await evaluateRevision(updated,analysis,{signal,progress,seedRequest});
   }
   comparison=compare(base,trial,planning);
   if(!candidate?.model&&strategy!=='review')issues.push({code:'PROJECT_LOAD_ONLY',
    message:'하중만 변경되었습니다. 단면·배근 보완안은 적용되지 않았습니다.'});
   if(search&&trial!==planning&&comparison.sections.length&&comparison.regressions.length&&
      !source.options?.lockSections&&(source.options?.maxRechecks??1)>0){
    pass='retry';progress('planning');
    const plan=planProjectWithLocks(planning.model,{rows:planning.rows},{...source.options,objective:strategy,lockSections:true},seedRequest);
    if(plan.changes.length){
     const extra=applyProjectWithLocks(planning.model,plan.changes,seedRequest);
     const loads=rebuildRevisionLoads(planning.model,extra.model,basis,planning===base?startBasis:basis,seedRequest);
     const alt=await evaluateRevision(loads,analysis,{signal,progress,seedRequest});
     const delta=compare(base,alt,planning);
     ensure(!delta.sections.length,'PROJECT_UNEXPECTED_SECTION_CHANGE');
     const nextIssues=[...planning!==base?planning.ledger.issues:[],...plan.issues,...extra.issues];
     const first=outcome('initial',trial,comparison,changes,issues);
     const second=outcome('fixed-sections',alt,delta,plan.changes,nextIssues);
     if(safer(second,first)){
      candidate=extra;changes=plan.changes;comparison=delta;trial=alt;issues=nextIssues;
      search=select(plan,'comparisons objective basis quantityScope excludedLocks');
     }
     search.attempts=[first,second].map(x=>({...x,selected:x.id===trial.id}));
    }
   }
 }
 progress('bind');
 ensure(modelHash(model)===preparedHash&&modelHash(source.model)===sourceHash&&stableHash(request)===inputHash,'PROJECT_SOURCE_CHANGED');
 const decision=disposition(strategy,comparison,issues,trial);
 const record={version:PROJECT_VERSION,engine:projectEngine,inputHash,sourceHash,
  ...select(source,'strategy context basis'),analysis,base,trial,changes,journal:candidate?.journal??[],
  sectionComparison:candidate?.comparison??null,issues,comparison,decision,
  projectStatus:'PENDING_REVIEW',designTransferAllowed:false};
 // One digest binds the review record. It is a reproducibility check, not a
 // signature. Imported files are always replayed and never trusted as results.
 if(search)record.search=search;
 if(edit)record.sourceBasis=sourceBasis;
 if(planning!==base&&planning!==trial)record.loadRevision=planning;
 return {...record,digest:stableHash(record)};
}

export function verifyProject(result,request){
 if(result?.kind==='garage'||request?.analysis==='garage')return verifyGarage(result,request);
 const {digest,...record}=result;
 ensure(record.version===PROJECT_VERSION&&stableHash(record.engine)===stableHash(projectEngine)&&
  record.projectStatus==='PENDING_REVIEW'&&record.designTransferAllowed===false,'PROJECT_RESULT_VERSION');
 if(request)ensure(record.inputHash===checkRequest(request)&&record.sourceHash===modelHash(request.model),'PROJECT_SOURCE_CHANGED');
 verifyRevision(record.base);
 if(record.trial){
  verifyRevision(record.trial);
  if(request&&record.strategy!=='seed')verifyLegacyLocks(record.base.model,record.trial.model,request.seedRequest);
  if(record.loadRevision)verifyRevision(record.loadRevision);
  const delta=compare(record.base,record.trial,record.loadRevision);
  if(record.search?.attempts){
   const attempts=record.search.attempts;
   const chosen=attempts.find(x=>x.selected);
   ensure(attempts.length===2&&attempts[0].stage==='initial'&&attempts[1].stage==='fixed-sections'&&
    attempts.filter(x=>x.selected).length===1&&attempts.every(a=>a.concerns?.reduce((s,x)=>s+x.count,0)===a.regressions)&&
    stableHash(chosen)===stableHash({...outcome(chosen.stage,record.trial,delta,record.changes,record.issues),selected:true})&&
    attempts[1].selected===safer(attempts[1],attempts[0]),'PROJECT_FEEDBACK_LINK');
  }
  ensure(stableHash(record.comparison)===stableHash(delta),'PROJECT_COMPARISON');
 }else ensure(!record.comparison,'PROJECT_COMPARISON');
 ensure(disposition(record.strategy,record.comparison,record.issues,record.trial)===record.decision&&
  stableHash(record)===digest,'PROJECT_RESULT_CHANGED');
 return result;
}
export function selectedRevision(result,selection){
 ensure(['base','trial'].includes(selection)&&result[selection],'PROJECT_SELECTION');
 return result[selection];
}
export const defaultSelection=r=>r.trial&&['REVIEW_CANDIDATE','REVIEW_WITH_OPEN_ITEMS'].includes(r.decision)?'trial':'base';
