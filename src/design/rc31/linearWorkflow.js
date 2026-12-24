import {stableHash} from '../../core/stableHash.js';
import {frameHash} from './analysis.js';
import {createRc31Model} from './model.js';
import {withShortFrameAnalysis} from '../rc/shortFrameProof.js';
import {screenFirstOrder} from './shortFrameScreen.js';
import {reviewFrame,rowKey,summarizeRows,verifyRows} from './review.js';
import {auditResultants,finishRc31,RC33_REQUEST} from './workflow.js';
import {auditDirectReferences} from './linearActions.js';

export const STUDY_VERSION='rc33-first-order-study-v1';
const same=(a,b)=>stableHash(a)===stableHash(b);

export function validateLinearRun(model,direct,run){
 if(!run||run.sourceHash!==frameHash(model)||run.sourceHash!==direct.sourceHash||
    run.designTransferAllowed!==false||run.globalMethodQualified!==false||
    !same(run.comboIds,direct.comboIds)||!same(run.coverage,verifyRows(model,run.rows))||
    !same(run.summary,summarizeRows(run.rows))||
    !same(run.screen,screenFirstOrder(model,run))||
    !same(run.referenceAudit,auditDirectReferences(direct,run))||
    !same(run.equilibrium,auditResultants(model,run))||
    run.responses.some((r,i)=>r.profileHash!==direct.responses[i].profileHash)||
    run.footingReview?.rows?.length!==126||run.footingReview.summary.scopeCount!==18)
  throw Error('RC33_STUDY_INCONSISTENT');
 const index=new Map(direct.rows.map(r=>[rowKey(r),r]));
 if(index.size!==run.rows.length)throw Error('RC33_SCOPE_CHANGED');
 const footingRows=new Map(run.footingReview.rows.map(r=>[r.comboId+'|'+r.entityId,r]));
 for(const set of run.responses)for(const {node,...reaction} of set.reactions){
  const r=footingRows.get(set.id+'|foundation:'+node);
  if(!r||!Object.entries(reaction).every(([k,v])=>r.reaction?.[k]===v))
   throw Error('RC33_FOOTING_SOURCE');
 }
 for(const r of run.rows){
  const original=index.get(rowKey(r));
  if(!original)throw Error('RC33_SCOPE_CHANGED');
  if(r.checkId!=='rc-stability')continue;
  if(original.status==='N_A'){
   if(r.status!=='N_A'||r.reason!==original.reason)throw Error('RC33_SERVICE_SCOPE');
   continue;
  }
  const beam=r.entityId.startsWith('B');
  if(!run.screen.eligible){
   if(r.status!=='NOT_CHECKED'||r.reason!=='RC33_FIRST_ORDER_ELIGIBILITY_REQUIRED')throw Error('RC33_ELIGIBILITY_BLOCKED');
  }else if(beam){
   if(r.status!=='N_A'||r.reason!=='RC33_DIAPHRAGM_BEAM_AXIAL_COMPATIBILITY')throw Error('RC33_BEAM_SCOPE');
  }else{
   const rows=run.screen.columns.filter(c=>c.memberId===r.entityId);
   if(rows.length!==2||!r.review||r.status!=='OK'||r.reason!=='RC33_SHORT_COLUMN_SCREEN_SATISFIED'||
      r.demand!==Math.max(...rows.map(c=>c.slenderness))||r.capacity!==22||r.ratio!==r.demand/r.capacity)
    throw Error('RC33_COLUMN_SCOPE');
  }
 }
}

export function compareFirstOrder(before,trial){
 const index=new Map(before.rows.map(r=>[rowKey(r),r])),resolved=[],regressions=[],remaining=[];
 const unresolved=r=>r.incomplete||['WARN','FAILED','NOT_CHECKED'].includes(r.status);
 if(index.size!==before.rows.length)throw Error('RC33_SCOPE_CHANGED');
 for(const next of trial.rows){
  const key=rowKey(next),prev=index.get(key);
  if(!prev||!index.delete(key))throw Error('RC33_SCOPE_CHANGED');
  if(prev.status==='NG'&&next.status==='OK'&&!unresolved(next))resolved.push(key);
  if(next.status==='NG'||next.status==='FAILED')remaining.push(key);
  const worseNG=next.status==='NG'&&(prev.status!=='NG'||Number.isFinite(prev.ratio)&&
    (!Number.isFinite(next.ratio)||next.ratio>prev.ratio+1e-9));
  if(worseNG||unresolved(next)&&!unresolved(prev)||next.status==='FAILED'||
     (next.status==='N_A')!==(prev.status==='N_A')||next.status==='N_A'&&prev.reason!==next.reason||
     prev.status==='NG'&&next.status!=='NG'&&unresolved(next))regressions.push(key);
 }
 if(index.size)throw Error('RC33_SCOPE_CHANGED');
 return {resolved,regressions,remaining};
}

export function validateFirstOrder(packet,study){
 const direct=finishRc31(packet.before,packet.trial);
 if(!direct.trial||study?.version!==STUDY_VERSION||study.designTransferAllowed!==false||
    study.disposition!=='REVIEW_REQUIRED'||study.directSelected!==direct.selected)
  throw Error('RC33_PAIRED_STUDY_REQUIRED');
 for(const stage of ['before','trial']){
  const model=createRc31Model(stage==='before'?direct.initial:direct.proposed);
  validateLinearRun(model,direct[stage],study[stage]);
 }
 if(!same(study.comparison,compareFirstOrder(study.before,study.trial))||!same(study.request,RC33_REQUEST)||
    study.diaphragmCollectorTransfer!=='NOT_CHECKED')throw Error('RC33_COMPARISON_CHANGED');
 const {digest,...result}=study;
 if(stableHash(result)!==digest)throw Error('RC33_STALE_RESULT');
 return study;
}

// The issuer retains the live receipt. The digest on a downloaded study
// detects changes but never authorizes issuance of a new calculation sheet.
const liveStudies=new WeakMap();
export function requireLiveStudy(study){
 if(!study?.digest||liveStudies.get(study)!==study.digest)throw Error('RC33_FRESH_STUDY_REQUIRED');
}

export async function runShortFrameStudy(packet,{signal,onProgress=()=>{}}={}){
 const direct=finishRc31(packet.before,packet.trial);
 if(!direct.trial)throw Error('RC33_TRIAL_REQUIRED');
 const check=()=>{if(signal?.aborted)throw Error('CANCELLED');};
 async function execute(pass,options){
  check();
  const model=createRc31Model(options),profileHash=direct[pass].responses[0].profileHash;
  const run=await withShortFrameAnalysis(model,{pass,profileHash,signal,onProgress},byCombo=>
   reviewFrame(model,byCombo,{signal,onProgress:p=>onProgress({...p,pass,stage:'linear-'+p.stage})}));
  return {...run,equilibrium:auditResultants(model,run),referenceAudit:auditDirectReferences(direct[pass],run)};
 }
 const before=await execute('before',direct.initial),trial=await execute('trial',direct.proposed);
 check();
 const study={version:STUDY_VERSION,request:RC33_REQUEST,directSelected:direct.selected,before,trial,
  diaphragmCollectorTransfer:'NOT_CHECKED',comparison:compareFirstOrder(before,trial),
  disposition:'REVIEW_REQUIRED',designTransferAllowed:false};
 const result=validateFirstOrder(direct,{...study,digest:stableHash(study)});
 liveStudies.set(result,result.digest);
 return result;
}
