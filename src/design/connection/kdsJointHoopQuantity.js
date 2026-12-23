import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
export function kdsJointHoopQuantity({B,H,cover,diameter,spacing,longitudinalDiameter,fck,fy,area,transverseCredit}){
 const base={codeReferences:getKcscRuleSources(['142080']).map(r=>({...r,clause:'4.1.4; 4.1.5; 4.5.4; Eq.4.5-3; Eq.4.5-4; Eq.4.5-5; 4.6.2'})),qualification:'clause-scoped-not-whole-design',scope:'full rectangular hoop amount and spacing; no four-face reduction; physical detailing separate',designTransferAllowed:false};
 if(![B,H,cover,diameter,spacing,longitudinalDiameter,fck,fy].every(x=>Number.isFinite(x)&&x>0)||fck>90)return {...base,status:'NOT_CHECKED',ratio:null,reason:'JOINT_HOOP_INPUT_REQUIRED'};
 const coreB=B-2*cover,coreH=H-2*cover,hcB=coreB-diameter,hcH=coreH-diameter;
 if(Math.min(hcB,hcH)<=0)return {...base,status:'NG',ratio:null,reason:'JOINT_HOOP_CORE_GEOMETRY_INVALID'};
 const credit=transverseCredit?.status==='OK'?transverseCredit:null;
 if(credit&&(!Number.isFinite(credit.diameter)||!Number.isFinite(credit.spacing)||!Number.isFinite(credit.hx)||credit.hx<=0||credit.hx>Math.max(hcB,hcH)+1e-10||Math.abs(credit.diameter-diameter)>1e-10||Math.abs(credit.spacing-spacing)>1e-10||!Array.isArray(credit.directions)||credit.directions.length!==2||new Set(credit.directions.map(d=>d.steelDirection)).size!==2||credit.directions.some(d=>!['B','H'].includes(d.steelDirection)||!Number.isFinite(d.additionalArea)||d.additionalArea<0)))return {...base,status:'NOT_CHECKED',ratio:null,reason:'JOINT_TRANSVERSE_CREDIT_INVALID'};
 const Ag=B*H,Ach=coreB*coreH,hx=credit?.hx??Math.max(hcB,hcH),sx=Math.min(.15,Math.max(.1,.1+(.35-hx)/3));
 const spacingLimit=Math.min(B/4,H/4,6*longitudinalDiameter,sx),outerProvidedArea=2*(area??Math.PI*diameter**2/4);
 if(!(Number.isFinite(outerProvidedArea)&&outerProvidedArea>0))return {...base,status:'NOT_CHECKED',ratio:null,reason:'JOINT_HOOP_AREA_REQUIRED'};
 // KDS 14 20 80 symbol Ash: transverse steel perpendicular to dimension hc.
 // Each outer hoop contributes two legs in each direction; additional ties need
 // the current support/anchorage eligibility proof before their area is credited.
 const directions=[['B','H',hcH],['H','B',hcB]].map(([steelDirection,coreDimension,hc])=>{
  const additionalAreaCredited=credit?.directions.find(d=>d.steelDirection===steelDirection).additionalArea??0,providedArea=outerProvidedArea+additionalAreaCredited;
  const equations=[{id:'4.5-3',requiredArea:.3*spacing*hc*fck/fy*(Ag/Ach-1)},{id:'4.5-4',requiredArea:.09*spacing*hc*fck/fy}];
  const governing=equations.reduce((a,b)=>b.requiredArea>a.requiredArea?b:a),requiredArea=governing.requiredArea,ratio=requiredArea/providedArea;
  return {steelDirection,coreDimension,hc,providedArea,requiredArea,ratio,status:ratio<=1+1e-10?'OK':'NG',equations,governingEquation:governing.id,additionalAreaCredited,spacingRepairLimit:spacing/ratio};
 });
 const areaGoverning=directions.reduce((a,b)=>b.ratio>a.ratio?b:a),requiredArea=areaGoverning.requiredArea,providedArea=areaGoverning.providedArea;
 const criteria=[
  {id:'hoop-area',provided:providedArea,limit:requiredArea,relation:'minimum',ratio:requiredArea/providedArea,unit:'m2',clause:'4.5.4(1)②',repairKind:'spacing-or-area',reason:'JOINT_HOOP_AREA_INSUFFICIENT'},
  {id:'vertical-spacing',provided:spacing,limit:spacingLimit,relation:'maximum',ratio:spacing/spacingLimit,unit:'m',clause:'4.5.4(2)',repairKind:'spacing',reason:'JOINT_HOOP_VERTICAL_SPACING_EXCEEDED'},
  {id:'horizontal-spacing',provided:hx,limit:.35,relation:'maximum',ratio:hx/.35,unit:'m',clause:'4.5.4(3)',repairKind:'hoop-topology',reason:'JOINT_TRANSVERSE_HORIZONTAL_SPACING_EXCEEDED'},
  {id:'unconfined-cover',provided:cover,limit:.1,relation:'maximum',ratio:cover/.1,unit:'m',clause:'4.5.4(1)⑤',repairKind:'additional-confinement',reason:'JOINT_UNCONFINED_COVER_EXCEEDED'},
  {id:'concrete-strength-scope',provided:fck,limit:21,relation:'minimum',ratio:21/fck,unit:'MPa',clause:'4.1.4',repairKind:'material-scope',reason:'JOINT_CONCRETE_STRENGTH_SCOPE'},
  {id:'steel-strength-scope',provided:fy,limit:500,relation:'maximum',ratio:fy/500,unit:'MPa',clause:'4.1.5',repairKind:'material-scope',reason:'JOINT_HOOP_STEEL_STRENGTH_SCOPE'},
 ].map(c=>({...c,status:c.ratio<=1+1e-10?'OK':'NG'}));
 const governing=criteria.reduce((a,b)=>b.ratio>a.ratio?b:a),ratio=governing.ratio;
 return {...base,status:ratio<=1+1e-10?'OK':'NG',reason:ratio<=1+1e-10?null:governing.reason,ratio,criteria,governingCriterion:governing.id,failedCriteria:criteria.filter(c=>c.status==='NG').map(c=>c.id),directions,areaGoverningDirection:areaGoverning.steelDirection,...(transverseCredit?{transverseCredit}:{}),hxBasis:credit?'qualified-cross-tie-phase-spacing':'single-closed-hoop-centerline-spacing',requiredArea,providedArea,spacing,spacingLimit,spacingRepairLimit:Math.min(spacingLimit,...directions.map(d=>d.spacingRepairLimit)),hx,Ag,Ach,hcB,hcH,fck,fy,reductionApplied:false,units:{area:'m2',length:'m',strength:'MPa'}};
}
