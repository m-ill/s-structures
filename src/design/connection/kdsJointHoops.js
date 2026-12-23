import {rectangularTieRequirements} from '../rc/rectangularTieRequirements.js';
import {prepareJointHoopGeometry} from './jointHoopGeometry.js';
import {jointHoopDistribution} from './jointHoopDistribution.js';
import {kdsRectangularTies} from '../rc/kdsConfinement.js';
import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';
import {kdsJointHoopQuantity} from './kdsJointHoopQuantity.js';
export {kdsJointHoopQuantity};
export function evaluateProvidedJointHoops(model,joint,{transverseCredit}={}){
 const nc=reason=>({status:'NOT_CHECKED',ratio:null,reason});
 if(joint.jointDesignStandard!=='KDS-142080-2021-special-frame'||joint.jointHoopForm!=='closed-rectangular-two-leg'||joint.reinforcement?.legs!==2||joint.concreteWeight!=='normal')return nc('SPECIAL_FRAME_RECTANGULAR_JOINT_HOOP_SCOPE_REQUIRED');
 const column=model.members.find(m=>m.id===joint.columnMemberId&&joint.memberIds.includes(m.id)),section=resolveSectionRecord(model,column?.secId);
 if(!column||!['RECT','SQUARE'].includes(section?.shape))return nc('JOINT_COLUMN_REFERENCE_REQUIRED');
 const latest=new Map();for(const r of model.designDetails?.reinforcement||[])if(!latest.has(r.id)||latest.get(r.id).version<r.version)latest.set(r.id,r);
 const selected=reinforcementRegionsAt([...latest.values()].filter(r=>r.memberId===column.id),column.n1===joint.nodeId?0:1),detail=selected[0];
 if(selected.length!==1||!detail.bars?.length)return nc('JOINT_COLUMN_LONGITUDINAL_REINFORCEMENT_REQUIRED');
 return {...kdsJointHoopQuantity({transverseCredit,B:section.params.B/1000,H:(section.params.H||section.params.B)/1000,cover:joint.jointCover,diameter:joint.reinforcement.diameter,spacing:joint.reinforcement.spacing,area:joint.reinforcement.area,longitudinalDiameter:Math.min(...detail.bars.map(b=>b.diameter)),fck:resolveMaterialRecord(model,joint.jointMaterialId)?.strength?.concrete?.fck,fy:resolveMaterialRecord(model,joint.reinforcement.materialId)?.strength?.steel?.Fy}),columnMemberId:column.id,columnDetailId:detail.id,columnDetailVersion:detail.version};
}

export function kdsJointHoopDetail(input){
 const references=getKcscRuleSources(['142001','142080']).map(r=>({...r,clause:r.id==='142001'?'1.4':'4.5.4, 4.6.2'}));
 if(input.closure!=='seismic-135'||!Number.isFinite(input.panelHeight)||input.panelHeight<=0)return {status:'NOT_CHECKED',ratio:null,reason:'JOINT_SEISMIC_HOOK_AND_PANEL_GEOMETRY_REQUIRED',codeReferences:references};
 const distribution=jointHoopDistribution({jointPanelHeight:input.panelHeight,jointFirstStart:input.firstStart,jointFirstEnd:input.firstEnd,reinforcement:{spacing:input.spacing}});
 if(distribution.status!=='OK')return {...distribution,ratio:null,codeReferences:references};
 const r=kdsRectangularTies({...input,closure:'standard-135',anchorBolts:false,system:'ordinary-tied-column'});
 if(r.status==='NOT_CHECKED'){
  const dimensions=rectangularTieRequirements(input),requiredSeismicTail=Math.max(6*input.diameter,.075);
  if(dimensions.status!=='OK')return {...r,distribution,...(Number.isFinite(requiredSeismicTail)?{requiredSeismicTail}:{})};
  const ratio=Math.max(requiredSeismicTail/input.tail,...dimensions.checks.map(c=>c.ratio));
  return {...r,status:ratio>1+1e-10?'NG':'NOT_CHECKED',ratio:ratio>1+1e-10?ratio:null,incomplete:true,incompleteReasons:[r.reason],checks:dimensions.checks,requiredSeismicTail,distribution,panelHeight:input.panelHeight,codeReferences:[...(r.codeReferences||[]),...references],scope:'independent tie dimensions; longitudinal support geometry remains unreviewed'};
 }
 const requiredTail=Math.max(6*input.diameter,.075),tailRatio=requiredTail/input.tail,panelRatio=(input.firstStart+input.firstEnd)/input.panelHeight;
 const ratio=Math.max(r.ratio??0,tailRatio,panelRatio);
 return {...r,status:r.status==='NG'||ratio>1+1e-10?'NG':'OK',ratio,requiredSeismicTail:requiredTail,distribution,panelHeight:input.panelHeight,codeReferences:[...(r.codeReferences||[]),...references],scope:'four-corner nominal hoop support, seismic hooks and end offsets; beam-bar congestion separate'};
}
export function evaluateProvidedJointHoopDetail(model,joint,{preparedJoint}={}){
 const quantity=evaluateProvidedJointHoops(model,joint);
 if(!quantity.columnDetailId)return {status:'NOT_CHECKED',ratio:null,reason:'JOINT_COLUMN_BAR_GEOMETRY_REQUIRED'};
 const detail=model.designDetails.reinforcement.find(d=>d.id===quantity.columnDetailId&&d.version===quantity.columnDetailVersion),column=model.members.find(m=>m.id===quantity.columnMemberId),section=resolveSectionRecord(model,column.secId);
 const result=kdsJointHoopDetail({B:section.params.B/1000,H:(section.params.H||section.params.B)/1000,cover:joint.jointCover,bars:detail.bars,diameter:joint.reinforcement.diameter,spacing:joint.reinforcement.spacing,firstStart:joint.jointFirstStart,firstEnd:joint.jointFirstEnd,closure:joint.jointTieClosure,tail:joint.jointHookTail,insideRadius:joint.jointBendInsideRadius,panelHeight:joint.jointPanelHeight});
 if(joint.jointClosureCorner===undefined&&joint.jointClosureSeparation===undefined&&!['jointCrossTieBarPairs','jointCrossTieHookSides','jointCrossTiePlaneOffsets','jointCrossTiePattern'].some(k=>joint[k]!==undefined))return result;
 const prepared=preparedJoint||prepareJointHoopGeometry(model,joint),closure=prepared.outerHoop?.closureGeometry;
 const shape={status:closure?.status||'NOT_CHECKED',reason:closure?.reason||prepared.nominalQuantity?.reason,assemblyStatus:closure?.assemblyStatus,assemblyReason:closure?.assemblyReason,selfAssembly:closure?.selfAssembly,crossTieAssembly:closure?.crossTieAssembly,coverStatus:closure?.coverStatus,hookPair:closure?.hookPair,geometricLength:closure?.path?.centerlineLength,codeReferences:closure?.codeReferences||[]};
 const crossTies=prepared.crossTies?{status:prepared.crossTies.status,assemblyStatus:prepared.crossTies.assemblyStatus,reason:prepared.crossTies.reason||prepared.crossTies.assemblyReason,pieceCount:prepared.crossTies.pieces?.length,pieceChecks:(prepared.crossTies.pieces||[]).map(p=>({mark:p.mark,status:p.status,failedChecks:p.checks.filter(c=>c.status==='NG').map(c=>c.kind)})),codeReferences:prepared.crossTies.codeReferences||[],columnDetailId:prepared.columnDetailId,columnDetailVersion:prepared.columnDetailVersion}:undefined;
 const knownFailure=result.status==='NG'||shape.status==='NG'||shape.assemblyStatus==='NG'||crossTies?.status==='NG',reason=result.status==='NG'?result.reason:shape.status==='NG'?shape.reason:shape.assemblyStatus==='NG'?shape.assemblyReason:crossTies?.status==='NG'?'JOINT_CROSS_TIE_GEOMETRY_OR_ASSEMBLY_FAILED':'JOINT_HOOP_CAGE_ASSEMBLY_REQUIRED';
 return {...result,status:knownFailure?'NG':'NOT_CHECKED',reason,incomplete:true,incompleteReasons:[...new Set([...(result.incompleteReasons||[]),'JOINT_HOOP_CAGE_ASSEMBLY_REQUIRED'])],spatialClosure:shape,...(crossTies?{crossTies}:{})};
}
