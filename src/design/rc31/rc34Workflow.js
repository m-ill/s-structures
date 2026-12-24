import {stableHash} from '../../core/stableHash.js';
import {withShortFrameAnalysis} from '../rc/shortFrameProof.js';
import {frameHash,solveRc31Combo} from './analysis.js';
import {createRc31Model} from './model.js';
import {reviewFrame,rowKey,summarizeRows,verifyRows} from './review.js';
import {stabilityReview} from './stabilityReview.js';
import {RC31_REQUEST,RC33_REQUEST,runRc31,solveRc31Frame,auditResultants,RC34_REQUEST} from './workflow.js';
import {runShortFrameStudy,validateFirstOrder,validateLinearRun,requireLiveStudy} from './linearWorkflow.js';
import {linearProfileHash} from './linearSolver.js';
import {auditDirectReferences} from './linearActions.js';
import {reviewMagnification} from './rc34Magnification.js';
import {seismicStudy} from './rc34Seismic.js';
import {rc34DetailReview,rc34DetailCoverage} from './rc34DetailReview.js';
import {rc34SeismicJoint} from './rc34SeismicJoint.js';
import {buildRc34BaseReview} from './rc34Base.js';
import {intervalActions,recoveryFor} from './rc34Cuts.js';
import {energyStudy,restraintRows} from './rc34Energy.js';
import {compareOpenSees} from './rc34Reference.js';
import {redistribution} from './rc34Redistribution.js';
import {buildRc34ServiceReview} from './rc34Service.js';
import {bearingStudy} from './rc34Bearing.js';
import {offsetSummary} from './rc34OffsetStability.js';
import {baseSeismic} from './rc34BaseSeismic.js';
import {baseOptionReview,selectWiderBase} from './rc34BaseOption.js';
import {detailLedger} from './rc34Ledger.js';

export const RC34_VERSION='rc34-kds-candidate-v1';
export const DETAIL_CHANGES=Object.freeze({
 rc34Layout:true,
 beamDepthY:0.68,
 footingWidth:3.178,
 footingThickness:0.585,
 footingCover:0.09,
 footingTopSpacing:142,
 footingBottomSpacing:95,
 footingEmbedment:0.4,
 footingMaterialId:'RC31-FC40@1',
 rc34Plane:0.024,
 rc34CoverX:0.052,
 rc34CoverY:0.042,
 fck:40
});
const issued=new WeakMap();
const same=(a,b)=>stableHash(a)===stableHash(b);
function need(ok,code){
 if(!ok)throw Error('RC34_'+code);
}

function changes(previous,next){
 const old=new Map(previous.rows.map(r=>[rowKey(r),r]));
 const added=[],removed=[],unresolved=[],worse=[];
 const flag=r=>['NG','FAILED','WARN'].includes(r.status);
 for(const r of next.rows){
  const k=rowKey(r),p=old.get(k);
  need(p&&old.delete(k),'CHANGE_KEYS');
  if(!flag(p)&&flag(r))added.push(k);
  if(flag(p)&&!flag(r)&&!r.incomplete&&r.status==='OK')removed.push(k);
  if(r.incomplete&&!p.incomplete)unresolved.push(k);
  if(p.status==='OK'&&r.status!=='OK'||p.status==='N_A'&&p.reason!==r.reason||
     (p.status==='N_A')!==(r.status==='N_A')||r.status==='FAILED'||r.status==='WARN')worse.push(k);
 }
 need(!old.size,'CHANGE_SCOPE');
 return {added,removed,unresolved,worse};
}

function zoneAudit(previous,next){
 const metrics=['memberCases','exceedingAxes','intervals','firstZeroIntervals','totalWidth','maximumWidth','maximumExcess'];
 return Object.fromEntries(metrics.map(key=>[key,{previous:previous.stability[key],current:next.stability[key]}]));
}

export function physicalResponse(model,set){
 const vector=(v,n)=>{
  need(v?.length===n&&Array.from(v).every(Number.isFinite),'PHYSICAL_VECTOR');
  return Array.from(v);
 };
 const disp=Object.fromEntries(model.nodes.map(({id})=>[id,vector(set.disp[id],6)]));
 const reactions=Object.fromEntries(model.nodes.filter(n=>n.support==='fixed').map(({id})=>{
  const r=set.reactions[id],names=['rx','ry','rz','rmx','rmy','rmz'];
  vector(names.map(k=>r[k]),6);
  return [id,Object.fromEntries(names.map(k=>[k,r[k]]))];
 }));
 const memberResults=Object.fromEntries(model.members.map(({id})=>[id,{end:vector(set.memberResults[id].structuralEnd,12)}]));
 return {combo:set.combo,method:set.method,disp,reactions,memberResults};
}

function checkDirect(model,direct){
 const hash=frameHash(model),profile=linearProfileHash(model);
 need(hash===direct.sourceHash&&direct.globalMethodQualified===false&&direct.designTransferAllowed===false&&
  same(direct.comboIds,model.loadCombinations.map(c=>c.id))&&
  same(direct.responses.map(r=>r.id),direct.comboIds)&&same(direct.summary,summarizeRows(direct.rows))&&
  same(direct.coverage,verifyRows(model,direct.rows))&&same(direct.stability,stabilityReview(model,direct.rows))&&
  direct.responses.every(r=>r.profileHash===profile&&r.mesh.converged&&r.mesh.maximumNormalizedChange<=1&&
   r.forces.length===39&&r.reactions.length===6),'DIRECT_MISMATCH');
}

// Numerical checks are reusable for local reproduction, without the
// in-process receipt necessary for a new DANB calculation sheet.
export async function reviewRc34Candidate(packet,study,model,direct,linear,options={}){
 const {signal,onProgress=()=>{}}=options;
 const tick=(stage,done=0,total=1)=>{
  if(signal?.aborted)throw Error('CANCELLED');
  onProgress({pass:'detail',stage,done,total});
 };
 const sourceHash=frameHash(model);
 tick('magnification');
 checkDirect(model,direct);
 validateLinearRun(model,direct,linear);
 const previous=createRc31Model(packet.proposed);
 const original=reviewMagnification(previous,packet.trial,study.trial);
 const magnification=reviewMagnification(model,direct,linear);
 tick('stability');
 const energy=energyStudy(model,direct,linear),restraint=restraintRows(direct,linear);
 tick('column-service');
 const service=buildRc34ServiceReview(model,direct,linear,options.physical);
 const seismic=await seismicStudy(model,linear,options);
 tick('physical-detail');
 const details=rc34DetailReview(model);
 const ties=rc34DetailCoverage(model,details,direct);
 const linearTies=rc34DetailCoverage(model,details,linear);
 tick('joint-probable');
 const joints=rc34SeismicJoint(model,direct,details);
 const linearJoints=rc34SeismicJoint(model,linear,details);
 tick('redistribution');
 const transfer=redistribution(model,linear,magnification,direct,joints);
 tick('cuts');
 const cuts={trial:intervalActions(previous,packet.trial,options.trialRecovery),
  detail:intervalActions(model,direct,options.detailRecovery,joints)};
 const external=compareOpenSees(previous,packet.trial,model,direct,cuts,seismic);
 tick('footing');
 const base=buildRc34BaseReview(model,direct),linearBase=buildRc34BaseReview(model,linear);
 tick('contact');
 const pressure=bearingStudy(model,linear,seismic);
 const factored=await baseSeismic(model,options);
 const eccentric=offsetSummary(model,factored);
 const option=baseOptionReview(model,direct,linear,pressure,factored,options);
 const ledger=detailLedger(model,direct,linear,magnification,details,ties,seismic,joints,base,transfer,service);
 const comparison={direct:changes(packet.trial,direct),linear:changes(study.trial,linear),
  zones:zoneAudit(packet.trial,direct),primarySourceHash:packet.trial.sourceHash,
  originalLedger:original.rows.map(r=>({comboId:r.comboId,memberId:r.memberId,role:r.role,
   directStatus:r.directStatus,met:r.met,zones:r.zones,clearSpanScreen:r.clearSpanScreen??null})),
  original:original.summary};
 const newProblems=[comparison.direct,comparison.linear].some(t=>t.added.length||t.unresolved.length||t.worse.length);
 const protectedChecks={noNewFailures:!newProblems,zeroEndExcess:!direct.stability.ends.length,
  eccentricEndLimit:!eccentric.endExcess,eccentricPeakLimit:!eccentric.peakExcess,
  magnifiedColumns:magnification.summary.columns.boundsMet===324,
  restraintSensitivity:magnification.summary.beams.boundsMet===378,
  redistributedActions:transfer.summary.met===378&&transfer.summary.columnMet===324&&transfer.summary.torsionExceeded===0,
  stationChecks:cuts.detail.summary.met===cuts.detail.summary.stations,
  storyPatterns:restraint.summary.patternLimitMet,energy:energy.summary.stable,reference:external.matched,
  serviceCalculated:service.summary.computed===54&&service.summary.sustained===18,
  detailProposal:[ties,linearTies].every(t=>t.geometryStatus==='OK'),
  jointBounds:[joints,linearJoints].every(r=>r.summary.status==='OK'),
  footingBounds:[base,linearBase].every(v=>!v.summary.sourceFailures&&v.summary.strengthBoundsMet===108&&
   v.assembly.fullContactAtOffset&&v.assembly.scenarios[0].negativeMargins.length===0),
  optionalBase:option.status==='REVIEW_REQUIRED'&&option.summary.directEccentric===96&&
   option.summary.linearEccentric===96&&option.summary.direct===108&&option.summary.linear===108&&option.summary.partial===0&&
   option.summary.placementMarginMm>=0&&pressure.summary.total.rows===1560,
  seismicBounds:seismic.summary.above===0&&seismic.summary.driftAbove===0&&!seismic.summary.torsionReview};
 const summary={direct:direct.summary.counts,linear:linear.summary.counts,
  previous:original.summary,magnification:magnification.summary,seismic:seismic.summary,
  detailing:details.candidate.summary,reinforcement:ties.total,joints:joints.summary,foundation:base.summary,
  cuts:{trial:cuts.trial.summary,detail:cuts.detail.summary},energy:energy.summary,restraint:restraint.summary,matchedOpenSees:external.matched,
  pressure:pressure.summary,option:option.summary,eccentric,
  redistribution:transfer.summary,service:service.summary,pending:ledger.summary,protectedChecks,
  candidateBoundsMet:Object.values(protectedChecks).every(Boolean)};
 tick('detail-finished',1);
 need(frameHash(model)===sourceHash,'MODEL_CHANGED');
 return {sourceHash,direct,linear,comparison,summary,magnification,cuts,external,energy,restraint,transfer,service,seismic,details,ties,linearTies,
  joints,linearJoints,base,linearBase,pressure,option,baseSeismic:factored,ledger,equilibrium:auditResultants(model,direct)};
}

export function validateRc34(packet,study,value,{live=false}={}){
 if(live){
  requireLiveStudy(study);
  need(issued.get(value)===value?.digest&&!!value?.digest,'LIVE_STUDY_REQUIRED');
 }
 const {digest,...content}=value;
 const patch={...packet.proposed,...DETAIL_CHANGES};
 need(content.version===RC34_VERSION&&same(content.request,RC34_REQUEST)&&
  packet.selected==='trial'&&content.baselineHash===packet.trial.sourceHash&&study.digest===content.firstOrderDigest&&
  same(content.proposed,patch)&&content.sourceHash===frameHash(createRc31Model(patch))&&
  content.selected===false&&content.designTransferAllowed===false&&content.engineeringQualification==='NOT_ESTABLISHED'&&
  content.disposition==='REVIEW_REQUIRED'&&digest===stableHash(content),'RESULT_IDENTITY');
 const {direct,linear,summary,transfer,magnification,details,service,restraint,seismic,
  energy,ledger,cuts,joints,ties,base,external,pressure,option}=content;
 const model=createRc31Model(patch);
 need([direct,linear,transfer,magnification,service,seismic,energy,ledger,joints,ties,base,cuts.detail,pressure,option,content.baseSeismic].every(
  x=>x.sourceHash===value.sourceHash&&x.designTransferAllowed===false)&&cuts.trial.sourceHash===content.baselineHash&&
  same(direct.summary.counts,summary.direct)&&same(linear.summary.counts,summary.linear)&&
  same(ledger.summary,summary.pending)&&same(cuts.detail.summary,summary.cuts.detail)&&
  same(magnification.summary,summary.magnification)&&same(transfer.summary,summary.redistribution)&&
  same(seismic.summary,summary.seismic)&&same(joints.summary,summary.joints)&&same(base.summary,summary.foundation)&&
  same(summary.pressure,pressure.summary)&&same(summary.option,option.summary)&&
  same(summary.eccentric,offsetSummary(model,content.baseSeismic))&&
  summary.protectedChecks.eccentricEndLimit===!summary.eccentric.endExcess&&
  summary.protectedChecks.eccentricPeakLimit===!summary.eccentric.peakExcess&&
  pressure.soilApproved===false&&pressure.serviceReclassified===0&&option.soilApproved===false&&
  option.appliedToModel===false&&option.optionHash===stableHash(option.proposal.foundations)&&
  same(service.summary,summary.service)&&same(restraint.summary,summary.restraint)&&same(energy.summary,summary.energy)&&
  same(details.candidate.summary,summary.detailing)&&details.candidate.fabricationApproved===false&&
  details.candidate.appliedToModel===false&&summary.candidateBoundsMet===Object.values(summary.protectedChecks).every(Boolean)&&
  external.matched===summary.matchedOpenSees&&external.designTransferAllowed===false,'SUMMARY');
 need(same(ledger,detailLedger(model,direct,linear,magnification,details,ties,seismic,joints,base,transfer,service))&&
  same(external,compareOpenSees(createRc31Model(packet.proposed),packet.trial,model,direct,cuts,seismic))&&
  same(pressure,bearingStudy(model,linear,seismic))&&same(option.proposal,selectWiderBase(model,pressure))&&
  same(content.equilibrium,auditResultants(model,direct))&&ledger.summary.reclassified===0,
  'RECONCILIATION');
 return value;
}

export async function runRc34Study(packet,study,options={}){
 requireLiveStudy(study);
 validateFirstOrder(packet,study);
 need(packet.selected==='trial'&&packet.trial.stability.memberCases&&packet.trial.summary.aggregates,'BASELINE');
 const proposed={...packet.proposed,...DETAIL_CHANGES};
 const model=createRc31Model(proposed),pass='detail';
 const physical={},detailRecovery={};
 const solve=async(m,id,ctx)=>{
  const set=await (options.solve??solveRc31Combo)(m,id,ctx);
  physical[id]=physicalResponse(m,set);
  detailRecovery[id]=recoveryFor(m,set);
  return set;
 };
 const direct=await solveRc31Frame(pass,proposed,{...options,solve});
 const {signal,onProgress=()=>{}}=options;
 const linear=await withShortFrameAnalysis(model,{pass,profileHash:direct.responses[0].profileHash,signal,onProgress},
  byCombo=>reviewFrame(model,byCombo,{signal,onProgress:p=>onProgress({...p,pass,stage:'linear-'+p.stage})}));
 linear.equilibrium=auditResultants(model,linear);
 linear.referenceAudit=auditDirectReferences(direct,linear);
 const ordered=Object.fromEntries(model.loadCombinations.map(c=>[c.id,physical[c.id]]));
 const data=await reviewRc34Candidate(packet,study,model,direct,linear,{...options,physical:ordered,detailRecovery});
 const content={version:RC34_VERSION,request:RC34_REQUEST,proposed,baselineHash:packet.trial.sourceHash,
  firstOrderDigest:study.digest,physical:ordered,...data,selected:false,designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED',
  disposition:'REVIEW_REQUIRED'};
 const value={...content,digest:stableHash(content)};
 issued.set(value,value.digest);
 return value;
}

// Collect recovery inputs only for the duration of this request. V1 and
// V2 keep the original command, result objects and file sets.
export async function runRcPilot(input,options={}){
 need([RC31_REQUEST,RC33_REQUEST,RC34_REQUEST].some(r=>same(input,r)),'REQUEST');
 const trialRecovery={};
 const solve=async(m,id,ctx)=>{
  const result=await (options.solve??solveRc31Combo)(m,id,ctx);
  if(input.detailStudy&&ctx.pass==='trial')trialRecovery[id]=recoveryFor(m,result);
  return result;
 };
 const packet=await runRc31({...options,solve});
 const study=input.firstOrderStudy?await runShortFrameStudy(packet,options):null;
 const detail=input.detailStudy?await runRc34Study(packet,study,{...options,trialRecovery}):null;
 return {packet,study,detail};
}
