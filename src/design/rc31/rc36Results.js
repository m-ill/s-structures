// Closed review protocol. The caller chooses only a calculation step.
// No supplied result, section, threshold or acceptance flag is interpreted.
import {RC35_FRAMES} from './rc35Models.js';
import {RC36_HASH,RC36_D13_HASH} from './rc36Model.js';
import {require36 as need} from './rc36Fields.js';
import {ALT36} from './rc36AltModels.js';
import {match36} from './rc36Sweep.js';

export const tasks36=Object.freeze(['position','stability','ties35','ties36','capacity','alternatives']);
const identities=Object.freeze({detail:RC35_FRAMES.detail,R35:RC35_FRAMES.R35,
 R36:RC36_HASH,R36D13:RC36_D13_HASH});
export const flags36=Object.freeze({status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',
 designTransferAllowed:false,appliedToModel:false,fabricationApproved:false,
 groundVerified:false,kAccepted:false,bracingAccepted:false,sourceRowsReclassified:0});
export function request36(step){
 need(tasks36.includes(step),'STEP');
 return {action:'review_rc36',step,...identities,...(step==='alternatives'?ALT36:{})};
}
export function read36(input){
 need(input&&Object.getPrototypeOf(input)===Object.prototype&&typeof input.step==='string','REQUEST');
 const q=request36(input.step);
 need(Reflect.ownKeys(input).length===Object.keys(q).length&&
  Object.keys(q).every(k=>Object.hasOwn(input,k)&&input[k]===q[k]),'REQUEST_IDENTITY');
 return q;
}
function protectedResult(r,hash,schema){
 need(r?.schema===schema&&r.sourceHash===hash&&r.designTransferAllowed===false&&
  r.status==='REVIEW_REQUIRED'&&r.engineeringQualification==='NOT_ESTABLISHED','RESULT');
 for(const k of Object.keys(flags36))if(Object.hasOwn(r,k))need(r[k]===flags36[k],'QUALIFICATION');
}
export function bind36(step,r){
 need(tasks36.includes(step),'STEP');
 if(step==='position'){
  protectedResult(r,r.sourceHash,'rc36-position-v1');
  for(const key of ['detail','R35','R36'])need(r.sourceHash[key]===identities[key],'MODEL_ID');
  need(r.rows.length===702&&new Set(r.rows.map(x=>x.combo+'|'+x.memberId)).size===702&&
   r.summary.direct.detail.cases===692&&r.summary.trial.direct.R36.cases===700,'NOMINAL');
 }else if(step==='stability'){
  protectedResult(r,RC36_HASH,'rc36-stability-v1');
  protectedResult(r.restraint,identities.R35,'rc36-restraint-v1');
  protectedResult(r.trial,RC36_HASH,'rc36-trial-v1');
  need(r.trial.d13Hash===RC36_D13_HASH&&r.offset.sourceHash===RC36_HASH&&
   r.offset.includedInDesignCases===false&&r.offset.designTransferAllowed===false&&
   r.offset.probes.length===400&&r.restraint.axes.length===3600&&r.restraint.stories.length===600&&
   r.restraint.kAccepted===false&&r.restraint.bracingAccepted===false,'SWEEP_DATA');
  for(const v of [r.reference,r.trial]){
   need(v.sweep.combos.length===100&&v.sweep.sourceRowsReclassified===0&&v.sweep.bracingAccepted===false&&
    v.foundation.direct.count===600&&v.foundation.sway.count===600&&v.foundation.groundVerified===false,'LOADS');
  }
 }else if(step==='alternatives'){
  protectedResult(r,identities.R35,'rc36-alternatives-v1');
  need(r.sourceRowsReclassified===0&&r.appliedToModel===false&&r.fabricationApproved===false&&
   Object.keys(r.models).length===Object.keys(ALT36).length,'ALT_SCOPE');
  for(const [k,id]of Object.entries(ALT36)){
   const v=r.models[k];
   need(v?.summary.sourceHash===id&&v.rows.length===7800&&
    new Set(v.rows.map(x=>[x.comboId,x.offset,x.memberId,x.method].join('|'))).size===7800&&
    v.summary.basis.direct.component.from===692&&v.summary.all.direct.component.from===3868&&
    v.intervals.length===v.summary.basis.direct.intervals+v.summary.basis.direct.vectorIntervals,'ALT_DATA');
  }
 }else if(step==='capacity'){
  protectedResult(r,RC36_HASH,'rc36-strength-v1');
  need(r.d13Hash===RC36_D13_HASH&&r.originalPoints.length===1384&&
   r.sections.length===r.summary.direct.intervals.n+r.summary.sway.intervals.n,'CAPACITY_DATA');
 }else{
  const frame=step==='ties35'?'R35':'R36';
  protectedResult(r,identities[frame],'rc36-ties-v1');
  need(r.frame===frame&&r.appliedToModel===false&&r.fabricationApproved===false&&
   r.summary.columnChecks===7200&&r.summary.verifiedShearCrossTies===0&&r.summary.selected===null&&
   r.variants.every(v=>v.checks===7200)&&r.geometry.every(g=>g.appliedToModel===false&&
    g.designTransferAllowed===false&&g.fabricationApproved===false)&&
   (frame==='R35'||r.d13SourceHash===RC36_D13_HASH),'TIE_DATA');
 }
 return r;
}

export function packet36(results){
 const steps=Object.keys(results);
 need(steps.length>0,'EMPTY');
 for(const step of steps)bind36(step,results[step]);
 const {position:p,stability:s,capacity:c,alternatives:a}=results;
 if(p&&a){
  const index=new Map(p.rows.map(r=>[r.combo+'|'+r.memberId,r]));
  for(const m of Object.values(a.models))for(const row of m.rows)if(row.base){
   const src=index.get(row.comboId+'|'+row.memberId);
   need(row.offset===0&&!!src.R35[row.method].worst===row.R35.component&&
    (row.method!=='direct'||!!src.detail.direct.worst===row.R35.component),'ALT_IDENTITY');
  }
 }
 if(p&&s){
  match36(p,s.reference.sweep,'R35');
  match36(p,s.trial.sweep,'R36');
 }
 if(s&&c)for(const method of ['direct','sway']){
  need(c.summary[method].intervals.n===s.trial.sweep.all[method].intervals,'SECTION_COUNTS');
 }
 return {schema:'rc36-results-v1',sourceHash:{...identities},...flags36,
  requests:steps.map(request36),results,complete:steps.length===tasks36.length};
}
