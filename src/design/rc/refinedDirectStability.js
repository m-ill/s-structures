import {RC_SERVICE_ITERATION_VERSION,KDS_SECOND_ORDER_STIFFNESS_VERSION} from '../../metadata/rcServicePolicy.js';
import {DIRECT_MOMENT_COMPARISON_VERSION} from '../../metadata/directMomentComparisonPolicy.js';
import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
import {stableHash} from '../../core/stableHash.js';
import {workflowModelInput} from '../../core/workflowIdentity.js';
import {prepareKdsSecondOrderProfiles} from './kdsSecondOrderStiffness.js';
import {FLEXURAL_ANALYSIS_PROFILE_VERSION} from '../../compute/product/flexuralAnalysisProfile.js';
import {DIRECT_FRAME_REFINEMENT_VERSION} from '../../solver/pdelta/refineFrameModel.js';
import {memberForceFromRecovery} from '../../solver/memberForceField.js';

// Match the actual applied profile, including the member order used for the
// analysis hash. A well-formed digest by itself says nothing about the model.
function currentStiffness(model,proof){
 if(proof?.rcPolicyVersion!==RC_SERVICE_ITERATION_VERSION||proof.stiffnessMode!=='kds-elastic-second-order'||
    proof.kdsSecondOrderPolicy!==KDS_SECOND_ORDER_STIFFNESS_VERSION||proof.localMagnifierApplied!==false||
    proof.basis!=='explicit-applied-profile'||proof.coupledAxialBendingIncluded!==false||proof.originalShearTorsionAndMass!==true||
    proof.globalMethodQualified!==false||!Array.isArray(proof.memberFactors))return false;
 try{
  const sourceModelHash=stableHash(workflowModelInput(model));
  if(proof.sourceModelHash!==sourceModelHash)return false;
  const {members,profiles}=prepareKdsSecondOrderProfiles(model);
  if(proof.profileCount!==profiles.length||proof.segmentCount!==profiles.length||
     members.length!==proof.memberFactors.length||stableHash(members)!==stableHash(proof.memberFactors))return false;
  profiles.sort((a,b)=>String(a.memberId).localeCompare(String(b.memberId)));
  return proof.appliedProfileHash===stableHash({version:FLEXURAL_ANALYSIS_PROFILE_VERSION,sourceModelHash,profiles});
 }catch{return false;}
}

function currentRefinement(mesh,recovery){
 const input=recovery?.forceRecoveryInput;
 return mesh?.converged===true&&Number.isInteger(mesh.divisions)&&mesh.divisions>=2&&mesh.divisions<=8&&
  (mesh.forceNorm===undefined||mesh.forceNorm==='member-component-infinity')&&
  Number.isFinite(mesh.maximumNormalizedChange)&&mesh.maximumNormalizedChange>=0&&mesh.maximumNormalizedChange<=1&&
  Number.isFinite(mesh.tolerance)&&mesh.tolerance>0&&mesh.tolerance<=.02&&Number.isSafeInteger(mesh.comparisons)&&mesh.comparisons>0&&
  recovery?.refinement?.version===DIRECT_FRAME_REFINEMENT_VERSION&&recovery.refinement.cutEquilibriumVerified===true&&
  recovery.refinement.divisions===mesh.divisions&&input?.version==='member-force-recovery-v3-piecewise'&&
  Number.isFinite(input.L)&&input.L>0&&input.L===recovery.ax?.L&&(recovery.L===undefined||input.L===recovery.L)&&
  Array.isArray(input.pieces)&&input.pieces.length===mesh.divisions&&Array.isArray(recovery.loadRecoveryIssues)&&!recovery.loadRecoveryIssues.length;
}

function currentDirect(model,set,trace,mesh){
 const unlimited=r=>Array.isArray(r?.limitationCodes)&&!r.limitationCodes.length;
 const combo=model.loadCombinations?.find(c=>c.id===set?.combo?.id&&c.enabled!==false),factors=set?.combo?.factors;
 if(!combo?.factors||combo.type!==set?.combo?.type||!factors||Object.keys(factors).length!==Object.keys(combo.factors).length||
    Object.entries(combo.factors).some(([id,v])=>!Number.isFinite(v)||factors[id]!==v))return false;
 // A practical-design snapshot retains the trace and elides the raw solver
 // records together. In a full result the two accounts must agree.
 const compact=['convergence','stability','designEligibility','pDelta','provenance'].every(k=>set?.[k]===undefined);
 const raw=set?.provenance,delta=set?.pDelta;
 return set?.ok===true&&set.method==='direct'&&set.solverMethod==='geometric-stiffness-second-order-direct'&&
  trace?.converged===true&&trace.method===set.solverMethod&&trace.frameDivisions===mesh?.divisions&&trace.stability==='stable'&&
  typeof trace.solverVersion==='string'&&!!trace.solverVersion&&typeof trace.productVersion==='string'&&!!trace.productVersion&&
  Number.isInteger(trace.iterations)&&trace.iterations>0&&unlimited(trace)&&
  (compact||raw?.solverVersion===trace.solverVersion&&raw.productVersion===trace.productVersion&&raw.solverMethod===trace.method&&unlimited(raw)&&
   set.convergence?.iterationCount===trace.iterations&&set.convergence.converged===true&&
   set.stability?.status==='stable'&&set.designEligibility?.eligible===true&&unlimited(set.designEligibility)&&
   delta?.enabled===true&&delta.method==='direct'&&delta.solverMethod===trace.method&&delta.convergence?.iterationCount===trace.iterations&&
   delta.convergence.converged===true&&delta.stability?.status==='stable'&&unlimited(delta));
}

export function refinedDirectSourceProof(model,member,details,set){
 const proof=set?.stiffnessProvenance,mesh=proof?.frameRefinement,trace=set?.secondOrderTrace;
 const blockers=[],factor=Array.isArray(proof?.memberFactors)?proof.memberFactors.find(r=>r?.memberId===member.id):null;
 if(!Array.isArray(details)||!details.length||details.some(d=>d?.memberId!==member.id||d.stabilityStandard!=='KDS-142020-2022'))blockers.push('STABILITY_STANDARD_SELECTION_REQUIRED');
 if(!factor||!currentStiffness(model,proof))blockers.push('KDS_APPLIED_STIFFNESS_PROOF_REQUIRED');
 if(!currentRefinement(mesh,set?.memberResults?.[member.id]))blockers.push('DIRECT_FRAME_REFINEMENT_PROOF_REQUIRED');
 if(!currentDirect(model,set,trace,mesh))blockers.push('DIRECT_FORMULATION_LIMITATIONS_REMAIN');
 return {blockers,mesh,trace,factor};
}

// Re-evaluate retained second-order cuts against the member recovery input.
// The first-order field is not retained in this API, so a source digest is
// required but does not constitute an independent replay of the first solve.
function cut(point,axis,input){
 const {x,side,firstOrder,secondOrder}=point??{};
 if(![x,firstOrder,secondOrder].every(Number.isFinite)||x<0||x>input.L||
    !['left','right','point'].includes(side)||x===0&&side!=='right'||x===input.L&&side!=='left'||
    memberForceFromRecovery(input,x,side)[axis]!==secondOrder)return null;
 const ref=Math.abs(firstOrder),value=Math.abs(secondOrder),excess=value-1.4*ref,tolerance=1e-9+1e-9*Math.max(ref,value);
 const ratio=ref>1e-9?value/(1.4*ref):value<=1e-9?0:null;
 return {excess,tolerance,ratio,exceeds:excess>tolerance,physicalEnd:x===0||x===input.L};
}

function consistentDiagnostics(a,axis,input){
 const d=a.diagnostic,g=a.governing;
 if(d?.length!==input.L||!Array.isArray(d.ends)||d.ends.length!==2||d.ends[0]?.x!==0||d.ends[1]?.x!==input.L||
    !Array.isArray(d.intervals)||!!d.intervals.length!==!!a.exceedanceCount||d.intervals.length>a.exceedanceCount||
    !Array.isArray(d.peakExcesses)||d.peakExcesses.length>4*a.exceedanceCount||
    typeof d.finiteSampleExcess!=='boolean'||(d.finiteSampleExcess||a.zeroReferenceExceedance)!==!!a.exceedanceCount||
    a.exceedanceCount&&g.ratio!==null&&!d.finiteSampleExcess||
    !Array.isArray(a.peaks)||a.peaks.length!==2)return false;
 for(const [i,p] of a.peaks.entries()){
  if(p?.sign!==(i?-1:1))return false;
  for(const field of ['first','second']){
   const peak=p[field];
   if(!Number.isFinite(peak?.value)||peak.value<0)return false;
   if(peak.value===0){if(peak.x!==null||peak.side!==null)return false;continue;}
   if(!Number.isFinite(peak.x)||peak.x<0||peak.x>input.L||!['left','right','point'].includes(peak.side))return false;
   if(field==='second'&&p.sign*memberForceFromRecovery(input,peak.x,peak.side)[axis]!==peak.value)return false;
  }
 }
 for(const p of [...d.ends,...d.peakExcesses]){
  const c=cut(p,axis,input);
  if(!c||p.excess!==c.excess||p.exceeds!==c.exceeds||p.physicalEnd!==c.physicalEnd||c.ratio>a.maximumFiniteRatio||
     c.exceeds&&(!a.exceedanceCount||!(c.ratio===null?a.zeroReferenceExceedance:d.finiteSampleExcess)))return false;
 }
 if(d.peakExcesses.some(p=>!p.exceeds))return false;
 let previous=0,covered=false;
 for(const interval of d.intervals){
  const c=cut(interval,axis,input);
  if(!c?.exceeds||interval.maxExcess!==c.excess||c.ratio>a.maximumFiniteRatio||![interval.start,interval.end].every(Number.isFinite)||
     interval.start<previous||interval.start>interval.x||interval.x>interval.end||interval.end>input.L)return false;
  if(g.x>=interval.start&&g.x<=interval.end&&interval.maxExcess>=g.excess)covered=true;
  previous=interval.end;
 }
 return !a.exceedanceCount||covered;
}

function consistentAxis(a,axis,input,n,diagnostics){
 const g=a?.governing,c=cut(g,axis,input);
 if(!c||!Number.isInteger(a.exceedanceCount)||a.exceedanceCount<0||a.exceedanceCount>n||
    !Number.isFinite(a.maximumFiniteRatio)||a.maximumFiniteRatio<0||typeof a.zeroReferenceExceedance!=='boolean'||
    g.excess!==c.excess||g.tolerance!==c.tolerance||g.ratio!==c.ratio||c.ratio>a.maximumFiniteRatio||
    c.exceeds!==!!a.exceedanceCount||a.zeroReferenceExceedance&&!c.exceeds||
    c.exceeds&&c.ratio===null&&!a.zeroReferenceExceedance||
    a.exceedanceCount===1&&a.zeroReferenceExceedance&&c.ratio!==null)return false;
 // Finite ratios use |M1| > 1e-9. Near that floor a ratio above one
 // can still pass, bounded by the absolute and relative tolerances.
 if(!c.exceeds&&a.maximumFiniteRatio>(1+1/1.4)/(1-1e-9))return false;
 return !diagnostics&&a.diagnostic===undefined&&a.peaks===undefined||consistentDiagnostics(a,axis,input);
}

function currentStations(recovery){
 const {xs,stationSides,My,Mz,forceRecoveryInput:input}=recovery;
 if(!Array.isArray(xs)||xs.length<2||xs.length>600||xs[0]!==0||xs.at(-1)!==input.L||
    ![My,Mz,stationSides].every(a=>a?.length===xs.length))return false;
 for(let i=0;i<xs.length;i++){
  if(i&&xs[i]<xs[i-1]||!['left','right','point'].includes(stationSides[i]))return false;
  const force=memberForceFromRecovery(input,xs[i],stationSides[i]);
  if(!Number.isFinite(My[i])||!Number.isFinite(Mz[i])||force.My!==My[i]||force.Mz!==Mz[i])return false;
 }
 return true;
}

function currentComparison(collection,comparison,recovery,mesh){
 const input=recovery?.forceRecoveryInput;
 const n=comparison?.stationCount,count=comparison?.intervalCount;
 if(collection?.version!==DIRECT_MOMENT_COMPARISON_VERSION||collection.limit!==1.4||
    collection.absoluteTolerance!==1e-9||collection.relativeTolerance!==1e-9||
    collection.units?.moment!=='kN.m'||collection.units?.position!=='m'||
    collection.fullMemberQualified!==false||collection.designTransferAllowed!==false||
    comparison?.intervalCoverageVerified!==true||comparison.continuousComparisonReason!==null||comparison.fullMemberQualified!==false||
    !Number.isInteger(count)||count<1||count<input?.pieces?.length||count>201||!Number.isInteger(n)||n<2*count||n>1200||
    typeof comparison.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(comparison.sourceHash)||
    Object.keys(comparison.axes??{}).length!==2)return false;
 try{
  const axes=['My','Mz'];
  if(!currentStations(recovery)||!axes.every(k=>consistentAxis(comparison.axes[k],k,input,n,mesh?.forceNorm==='member-component-infinity')))return false;
  const exceeds=axes.some(k=>comparison.axes[k].exceedanceCount>0);
  return comparison.status===(exceeds?'EXCEEDS_IN_RECOVERY_INTERVALS':'WITHIN_RECOVERY_INTERVALS');
 }catch{return false;}
}

export function evaluateRefinedDirectStability(model,member,details,set){
 const {blockers,mesh,trace,factor}=refinedDirectSourceProof(model,member,details,set);
 const collection=set?.firstOrderMomentComparison,comparison=collection?.members?.[member.id];
 if(!currentComparison(collection,comparison,set?.memberResults?.[member.id],mesh))
  blockers.push('FULL_MEMBER_MOMENT_COMPARISON_REQUIRED');
 // A status label from a superseded comparison is not a current numerical failure.
 const comparisonVerified=!blockers.includes('FULL_MEMBER_MOMENT_COMPARISON_REQUIRED');
 const excess=comparisonVerified&&comparison?.status==='EXCEEDS_IN_RECOVERY_INTERVALS',axes=Object.values(comparison?.axes||{});
 const ratio=axes.length===2&&axes.every(a=>Number.isFinite(a?.maximumFiniteRatio))&&!axes.some(a=>a.zeroReferenceExceedance)?Math.max(...axes.map(a=>a.maximumFiniteRatio)):null;
 return {status:excess?'NG':blockers.length?'NOT_CHECKED':'OK',ratio:excess||!blockers.length?ratio:null,reason:excess?'DIRECT_MOMENT_AMPLIFICATION_LIMIT_EXCEEDED':blockers[0]??null,
  incomplete:blockers.length>0,incompleteReasons:blockers,methodReviewRequired:true,qualification:'clause-scoped-not-whole-design',globalStabilityQualified:false,designTransferAllowed:false,
  codeReferences:getKcscRuleSources(['142020']).map(r=>({...r,clause:'4.4.2(2),(3),(4); 4.4.4',applicationScope:'specified-inertia elastic second-order path and retained full-member moment comparison'})),
  method:'refined-direct-elastic-second-order',momentComparison:comparison??null,frameRefinement:mesh??null,appliedMemberStiffness:factor??null,solverLimitations:trace?.limitationCodes??null,
  localMagnifierApplied:false,strengthDemandBasis:'converged refined Direct force fields unchanged',minimumEccentricityBasis:'no 4.4.6 magnifier added to the 4.4.4 elastic second-order path; model imperfections and method qualification remain separate',
  scope:'calculated refined Direct member response and 1.4 moment limit; not independent method certification'};
}
