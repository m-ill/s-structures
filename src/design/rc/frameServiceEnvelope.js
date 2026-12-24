import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
import {resolveSectionRecord,resolveMaterialRecord} from '../../materials/registry.js';
import {refinedDirectSourceProof} from './refinedDirectStability.js';
import {shortFrameProof} from './shortFrameProof.js';
import {subtractRcMemberServiceResponses,prepareRcMemberServiceResponses} from './frameServiceResponse.js';

// The KDS minimum depth route and the supplementary frame-displacement limit
// are separate. A trial field using prescribed 2nd-order inertias does not
// implement the KDS 14 20 30 Eq. 4.2-1 effective inertia calculation.
export function evaluateFrameServiceEnvelope(model,member,details,set,allSets) {
  const d=details[0], column=d?.memberRole==='compression-member';
  const base={methodReviewRequired:true,designTransferAllowed:false,
    qualification:'prescriptive-beam-depth-and-supplementary-chord-displacement',
    codeReferences:getKcscRuleSources(['142030']).map(r=>({...r,clause:'4.2.1(1); Table 4.2-1; Table 4.2-2',
      relationship:column?'beam criteria as project benchmarks only, no column-specific KDS limit':
        'minimum simply supported beam depth, supplemental frame check against the floor limit'}))};
  const nc=reason=>({...base,status:'NOT_CHECKED',reason,ratio:null});
  if(details.length!==1||d.start!==0||d.end!==1||member.taper||d.serviceBoundary!=='chord'||
    d.concreteWeight!=='normal'||d.serviceDeflectionLimit!=='live-floor'||
    d.serviceDeflectionAxis!=='v'||(!column&&d.memberRole!=='flexural-member'))
    return nc('FULL_REGION_RECTANGULAR_FRAME_SERVICE_REQUIRED');
  if(d.nonstructuralDamageSensitive!==false)return nc('POST_ATTACHMENT_LONG_TERM_CHECK_REQUIRED');
  const [a,b]=[member.n1,member.n2].map(id=>model.nodes.find(n=>n.id===id));
  const section=resolveSectionRecord(model,member.secId);
  const steel=resolveMaterialRecord(model,d.barMaterialId);
  const length=a&&b?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):0;
  const normal=column?a?.x===b?.x&&a?.y===b?.y:a?.z===b?.z;
  if(!normal||!(length>0)||section?.shape!=='RECT'||steel?.strength?.steel?.Fy!==400||
    ![a,b].every(node=>model.members.some(m=>m.id!==member.id&&(m.n1===node.id||m.n2===node.id))||node.support==='fixed'))
    return nc('SUPPORTED_NORMAL_WEIGHT_SD400_FRAME_REQUIRED');
  const baselineId=d.serviceBaselineComboId,totalId=d.serviceCrackingComboId,id=set?.combo?.id;
  if(!id||!baselineId||!totalId||totalId===baselineId)return nc('SERVICE_TOTAL_AND_BASELINE_REQUIRED');
  const active=(model.loadCases||[]).filter(c=>c.enabled!==false);
  const field=new Map(), combinations=model.loadCombinations||[];
  for(const key of new Set([baselineId,totalId,id])){
    const combo=combinations.find(c=>c.id===key&&c.enabled!==false);
    const allowed=key===baselineId?['dead']:key===totalId?['dead','live']:['dead','live','snow'];
    const factors=combo?.factors||{};
    if(combo?.type!=='service'||allowed.some(type=>!active.some(c=>c.type===type))||
      active.some(c=>allowed.includes(c.type)&&factors[c.id]!==1)||
      Object.entries(factors).some(([caseId,v])=>v!==0&&(v!==1||!active.some(c=>c.id===caseId&&allowed.includes(c.type)))))
      return nc('UNFACTORED_DEAD_LIVE_OR_SNOW_SERVICE_REQUIRED');
    const source=key===id?set:allSets?.[key];
    const linear=shortFrameProof(model,source);
    if(!source?.ok||source.combo?.id!==key||linear?.screen!==shortFrameProof(model,set)?.screen||
       !linear&&source.stiffnessProvenance?.stiffnessMode!=='kds-elastic-second-order')
      return nc('MATCHING_FRAME_SERVICE_SOURCES_REQUIRED');
    // Prove provenance and displacement convergence for this service field.
    // Full moment amplification is independently mandatory under rc-stability.
    const proof=linear||refinedDirectSourceProof(model,member,details,source);
    if(!linear&&proof.blockers.length)return {...nc('REFINED_FRAME_SERVICE_PROOF_REQUIRED'),blockingReasons:proof.blockers};
    const response=source.memberServiceResponses?.[member.id];
    if(response?.memberId!==member.id||!Array.isArray(response.segments)||response.segments.length!==proof.mesh.divisions||
      response.segments.some(r=>r.memberId!==member.id))return nc('FULL_MEMBER_SERVICE_STATIONS_REQUIRED');
    try{
      const rebuilt=prepareRcMemberServiceResponses(response.segments)[member.id];
      if(!Number.isFinite(rebuilt?.length)||Math.abs(rebuilt.length-length)>1e-8)return nc('FULL_MEMBER_SERVICE_STATIONS_REQUIRED');
      field.set(key,rebuilt);
    }catch{return nc('FRAME_SERVICE_RESPONSE_INCONSISTENT');}
  }
  const checks=[];
  try{
    for(const [key,response] of field){
      if(key===baselineId)continue;
      const relative=subtractRcMemberServiceResponses(response,field.get(baselineId));
      const v=relative.chord.v.maxAbs,w=relative.chord.w.maxAbs;
      const demand=Math.hypot(v,w),capacity=length/360;
      if(!Number.isFinite(demand))return nc('FRAME_SERVICE_RESPONSE_INCONSISTENT');
      checks.push({comboId:key,baselineId,axisMaxima:{v,w},demand,capacity,ratio:demand/capacity});
    }
  }catch{return nc('FRAME_SERVICE_RESPONSE_INCONSISTENT');}
  const worst=checks.reduce((a,b)=>a.ratio>=b.ratio?a:b);
  const depth=section.params.H/1000, minimumDepth=length/16;
  if(!column&&!(depth>=minimumDepth))return {...nc('KDS_EFFECTIVE_INERTIA_DEFLECTION_REQUIRED'),depth,minimumDepth,checks};
  return {...base,status:worst.ratio>1?'NG':'OK',reason:worst.ratio>1?'FRAME_CHORD_ENVELOPE_LIMIT_EXCEEDED':null,
    demand:worst.demand,capacity:worst.capacity,ratio:worst.ratio,governing:worst,checks,
    ...(column?{}:{beamDepth:{provided:depth,required:minimumDepth,basis:'SD400 normal weight, conservative simply-supported span / 16'}}),
    units:{length:'m'},frameDisplacementEvaluated:true,loadParticularSolutionIncluded:false,
    scope:'instantaneous difference from dead baseline, both chord axes, L/360 supplemental project limit. No post-attachment, creep, shrinkage or drift qualification.'};
}
