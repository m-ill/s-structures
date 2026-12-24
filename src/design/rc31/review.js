import {stableHash} from '../../core/stableHash.js';
import {checkIncomplete} from '../../metadata/checkCompleteness.js';
import {
 designCombinationCoverage, evaluatePracticalDesign, REQUIRED_RC_CHECKS,
 REQUIRED_JOINT_CHECKS, REQUIRED_FOUNDATION_CHECKS
} from '../evaluation/practicalEvaluation.js';
import {checkApplicability} from '../evaluation/checkApplicability.js';
import {prepareDetailGeometry} from '../rc/preparedDetailGeometry.js';
import {buildFootingReviewRequest} from './footings.js';
import {frameHash} from './analysis.js';
import {stabilityReview} from './stabilityReview.js';

export const rowKey=r=>[r.comboId,r.entityId,r.checkId].join('|');
const aggregate=new Set(['foundation-code-compliance','rc-code-compliance']);
const groundChecks=new Set(['foundation-ground-review','foundation-settlement','foundation-differential-settlement']);
const statuses=['OK','N_A','NG','WARN','FAILED','NOT_CHECKED'];
const finite=v=>Number.isFinite(v)?v:null;
const count=(map,key)=>{map[key]=(map[key]??0)+1;};

function compact(c){
 const row={entityId:c.entityId,comboId:c.comboId,checkId:c.checkId,status:c.status,
  ratio:finite(c.ratio),reason:c.reason||null,incomplete:checkIncomplete(c),
  review:c.methodReviewRequired===true,codeStatus:c.codeBasis?.status??null,
  x:finite(c.x??c.location?.x??c.governing?.x),demand:finite(c.demand),capacity:finite(c.capacity)};
 if(c.specialFrame?.checks)row.specialFrame=c.specialFrame.checks.map(v=>({id:v.id,status:v.status,ratio:finite(v.ratio),reason:v.reason??null,
  provided:finite(v.provided),limit:finite(v.limit),face:v.face??null,unit:v.unit??null}));
 if(c.incompleteReasons?.length)row.incompleteReasons=c.incompleteReasons;
 if(c.missingCheckIds?.length)row.missing=c.missingCheckIds;
 if(c.failedCheckIds?.length)row.failed=c.failedCheckIds;
 if(c.checkId==='rc-stability'&&c.momentComparison?.axes){
  row.moments=Object.entries(c.momentComparison.axes).map(([axis,a])=>({
   axis,control:a.governing,peaks:a.peaks,exceedances:a.exceedanceCount,zeroReference:a.zeroReferenceExceedance,
   diagnostic:a.diagnostic
  }));
 }
 return row;
}

// A tally alone cannot establish coverage. Match every entity, purpose and
// check against the original declarations, including non-governing rows.
export function verifyRows(model,rows){
 const seen=new Set(),requirements=new Map();
 for(const member of model.members)requirements.set(member.id,REQUIRED_RC_CHECKS);
 for(const joint of model.designDetails.connections)
  requirements.set('joint:'+joint.nodeId,REQUIRED_JOINT_CHECKS);
 for(const footing of model.designDetails.foundations){
  const ids=[...REQUIRED_FOUNDATION_CHECKS];
  if(footing.differentialSettlementBasis!==undefined)ids.push('foundation-differential-settlement');
  if(footing.footprintClearance!==undefined||footing.footprintClearanceReference!==undefined)ids.push('foundation-plan-clearance');
  requirements.set('foundation:'+footing.nodeId,ids);
 }
 const combos=new Map(model.loadCombinations.map(c=>[c.id,c.type]));
 if(requirements.size!==63||combos.size!==21)throw Error('RC31_SCOPE_CHANGED');
 for(const row of rows){
  const key=rowKey(row),purpose=combos.get(row.comboId);
  if(!purpose||seen.has(key)||!statuses.includes(row.status)||
     (row.ratio!=null&&!Number.isFinite(row.ratio)))throw Error('RC31_CHECK_INVALID '+key);
  const expected=checkApplicability(row.checkId,purpose);
  if(expected?.status==='N_A'&&(row.status!=='N_A'||expected.reason!==row.reason)||
     row.status==='N_A'&&!row.reason)throw Error('RC31_APPLICABILITY_INVALID '+key);
  seen.add(key);
 }
 for(const comboId of combos.keys())for(const [entityId,ids] of requirements)for(const checkId of ids){
  const key=rowKey({comboId,entityId,checkId});
  if(!seen.delete(key))throw Error('RC31_CHECK_MISSING '+key);
 }
 // Additional rows are retained and counted, including material evidence.
 return {requiredRows:rows.length-seen.size,additionalRows:seen.size,entities:requirements.size,combinations:combos.size};
}

export function summarizeRows(rows){
 const summary={total:rows.length,counts:Object.fromEntries(statuses.map(k=>[k,0])),
  incomplete:0,independentGround:0,aggregates:0,otherOpen:0,methodReview:0,
  failedEntities:0,failedMembers:0,byReason:{},ngByCheck:{},byCheck:{}};
 const failed=new Set();
 for(const row of rows){
  summary.counts[row.status]++;
  const check=summary.byCheck[row.checkId]??={applicable:0,ng:0,incomplete:0,na:0,max:null};
  if(row.status==='N_A')check.na++;
  else check.applicable++;
  if(row.review)summary.methodReview++;
  if(row.status==='NG'){
   check.ng++;failed.add(row.entityId);count(summary.ngByCheck,row.checkId);
  }
  if(checkIncomplete(row)){
   summary.incomplete++;check.incomplete++;
   count(summary.byReason,row.reason||'UNSPECIFIED');
   if(aggregate.has(row.checkId))summary.aggregates++;
   else if(groundChecks.has(row.checkId)&&/GROUND|SETTLEMENT|SOIL|GEOTECH|DIFFERENTIAL_METHOD/.test(row.reason||''))summary.independentGround++;
   else summary.otherOpen++;
  }
  if(Number.isFinite(row.ratio)&&(!check.max||row.ratio>check.max.ratio))
   check.max={ratio:row.ratio,entityId:row.entityId,comboId:row.comboId,x:row.x};
 }
 summary.failedEntities=failed.size;
 summary.failedMembers=[...failed].filter(id=>!id.includes(':')).length;
 return summary;
}

function response(model,set){
 const displacements=set.disp,levels=[];
 for(let k=1;k<=3;k++){
  const members=model.members.filter(m=>m.id.startsWith('C'+k));
  const points=members.map(({n1,n2})=>{
   const u=displacements[n1],v=displacements[n2];
   const h=model.nodes.find(n=>n.id===n2).z-model.nodes.find(n=>n.id===n1).z;
   if(u?.length!==6||v?.length!==6||!Array.from(u).every(Number.isFinite)||!Array.from(v).every(Number.isFinite)||!(h>0))throw Error('RC31_DRIFT_SOURCE');
   return {node:n2,dx:v[0]-u[0],dy:v[1]-u[1],height:h,ratio:Math.hypot(v[0]-u[0],v[1]-u[1])/h};
  });
  if(points.length!==6)throw Error('RC31_STOREY_COVERAGE');
  levels.push({level:k,...points.reduce((a,b)=>a.ratio>=b.ratio?a:b)});
 }
 const reactions=Object.entries(set.reactions).filter(([node])=>model.nodes.some(n=>n.id===node&&n.support==='fixed'))
  .map(([node,r])=>({node,...Object.fromEntries(['rx','ry','rz','rmx','rmy','rmz'].map(k=>[k,r[k]]))}));
 if(reactions.length!==6||reactions.some(r=>Object.entries(r).some(([k,v])=>k!=='node'&&!Number.isFinite(v))))throw Error('RC31_REACTIONS_INVALID');
 const forces=model.members.map(({id})=>{
  const result=set.memberResults[id];
  if(!result?.refinement?.cutEquilibriumVerified||!result.xs?.length)throw Error('RC31_FORCE_SOURCE '+id);
  const envelope={id};
  for(const k of ['N','Vy','Vz','Tq','My','Mz']){
   if(result[k].length!==result.xs.length||!result[k].every(Number.isFinite))throw Error('RC31_FORCE_VALUES');
   envelope[k]=result[k].reduce((a,b)=>Math.abs(a)>=Math.abs(b)?a:b);
  }
  return envelope;
 });
 return {id:set.combo.id,levels,reactions,forces,iterations:set.secondOrderTrace.iterations,
  mesh:set.stiffnessProvenance.frameRefinement,profileHash:set.stiffnessProvenance.appliedProfileHash,
  maximumDrift:Math.max(...levels.map(l=>l.ratio)),vertical:reactions.reduce((s,r)=>s+r.rz,0)};
}

export function verifySet(model,set,combo,hash=frameHash(model)){
 if(!set?.ok||set.method!=='direct'||set.combo?.id!==combo.id||stableHash(combo)!==stableHash(set.combo)||
    set.stiffnessProvenance?.sourceModelHash!==hash||!set.secondOrderTrace?.converged||
    !set.stiffnessProvenance?.frameRefinement?.converged||set.secondOrderTrace.limitationCodes?.length!==0||
    Object.keys(set.memberResults??{}).length!==model.members.length||
    Object.keys(set.memberServiceResponses??{}).length!==model.members.length||
    model.members.some(({id})=>!set.memberResults[id]?.refinement?.cutEquilibriumVerified||set.memberServiceResponses[id]?.memberId!==id)||
    model.nodes.some(({id})=>set.disp?.[id]?.length!==6||!Array.from(set.disp[id]).every(Number.isFinite)))
  throw Error('RC31_STALE_OR_PARTIAL_SET '+combo.id);
}

export async function reviewFrame(model,byCombo,{onProgress=()=>{},signal}={}){
 const sourceHash=frameHash(model),analysis={ok:true,byCombo,pDeltaMethod:'direct'};
 const rows=[],footingRows=[],responses=[],comboIds=model.loadCombinations.map(c=>c.id);
 const coverage=designCombinationCoverage(model,byCombo);
 if(Object.keys(byCombo).length!==comboIds.length||coverage.missingIds.length||coverage.missingPurposes.length||
   coverage.projectProfile.status!=='OK')throw Error('RC31_COMBINATION_COVERAGE');
 for(const combo of model.loadCombinations)verifySet(model,byCombo[combo.id],combo,sourceHash);
 onProgress({stage:'geometry',done:0,total:comboIds.length});
 const preparedDetails=prepareDetailGeometry(model);
 for(const comboId of comboIds){
  if(signal?.aborted)throw Error('CANCELLED');
  const set=byCombo[comboId];
  const evaluation=evaluatePracticalDesign(model,analysis,{resultSet:set,analysisMethod:'direct',preparedDetails});
  for(const check of evaluation.checks){
   if(check.comboId!==comboId)throw Error('RC31_CHECK_SCOPE');
   if(check.category==='foundation')footingRows.push(check);
   rows.push(compact(check));
  }
  responses.push(response(model,set));
  onProgress({stage:'checks',done:responses.length,total:comboIds.length,comboId});
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 if(sourceHash!==frameHash(model))throw Error('RC31_MODEL_CHANGED');
 const footingReview=buildFootingReviewRequest(model,analysis,{checks:footingRows});
 if(footingReview.rows.length!==comboIds.length*6||footingReview.summary.scopeCount!==model.loadCombinations.filter(c=>c.type==='service').length*6)throw Error('RC31_FOOTING_SCOPE');
 return {sourceHash,comboIds,responses,rows,coverage:verifyRows(model,rows),summary:summarizeRows(rows),stability:stabilityReview(model,rows),
  footingReview,globalMethodQualified:false,designTransferAllowed:false};
}
