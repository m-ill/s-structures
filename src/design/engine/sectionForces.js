import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {strainScope} from '../rc/kdsStrain.js';
import {kdsMemberShear} from '../rc/kdsShear.js';
import {kdsTorsionThreshold} from '../rc/kdsTorsion.js';
import {kdsFlexuralMinimum} from '../rc/kdsDetailing.js';
import {missing} from './sectionDetail.js';

const id='rc-section-strength',minimum='rc-reinforcement-ratio';
const contexts=new WeakMap();

// A strain or detailing failure can govern when force/capacity is below 1.
// Keep the raw strength and the actually governing limit in separate fields.
function utilization(row,limits){
 const {ratio:forceRatio,demand:forceDemand,capacity:forceCapacity,unit:forceUnit}=row;
 const out={...row,forceRatio,forceDemand,forceCapacity,forceUnit};
 for(const [demand,capacity,unit,reason] of limits){
  if(demand<=capacity)continue;
  const value=capacity>0?demand/capacity:null;
  const ratio=Number.isFinite(value)?value:null;
  // The governing row alone cannot represent concurrent strength,
  // strain, minimum area and pitch failures during optimisation.
  (out.failedLimits??=[]).push({reason,ratio});
  if(ratio===null||out.ratio!==null&&ratio>out.ratio)
   Object.assign(out,{ratio,demand,capacity,unit,reason,status:'NG'});
 }
 return out;
}

// Keep only calculation data, never a governing location or a verdict
// from another candidate. Cache keys include all inputs to the PM kernel.
export function strength(s,g,bars,inset,context,audit){
 const key=context&&typeof context==='object'?context:{};
 if(!contexts.has(key))contexts.set(key,{kernel:createKdsSectionEvaluator({reuseSaturatedCompression:true}),cache:new Map()});
 const {kernel,cache}=contexts.get(key);
 const section={kind:s.kind,B:s.b/1000,H:s.h/1000},material={fc:s.fc,fy:s.fy,Es:200000};
 const {combined,limitKN}=strainScope(section,s.fc,audit);
 const profile=[s.b,s.h,s.fc,s.fy,s.diameter,s.top,s.bottom,s.side,inset,s.kind,combined,limitKN].join('/')+'/';
 // Use the exact sum and unit conversion order of measureSectionSteel
 // and evaluateKdsSection at the pure tensile limit.
 const tension=.85*bars.reduce((area,bar)=>area+bar.area,0)*s.fy*1000;
 return ({N,My,Mz})=>{
  const k=profile+N+'/'+My+'/'+Mz;
  if(cache.has(k))return cache.get(k);
  const r=N>tension?{ratio:N/tension,capacity:tension,status:'NG',phi:.85,reason:'TENSION_AXIAL_CAP_EXCEEDED'}:
   kernel(section,bars,material,{N,My,Mz,signConvention:'solver-native'},audit);
  if(!Number.isFinite(r.ratio)||!Number.isFinite(r.capacity))return missing(id,r.reason??'SECTION_SOLUTION_REQUIRED');
  const moment=Math.hypot(My,Mz),axial=moment<=1e-9||N>tension||r.reason==='TIED_AXIAL_CAP_EXCEEDED';
  const row={id,status:r.status,reason:r.reason??(r.status==='NG'?'SECTION_CAPACITY_EXCEEDED':null),
   ratio:r.ratio,demand:axial?Math.abs(N):moment,capacity:r.capacity,unit:axial?'kN':'kN.m',
   phi:r.phi??null,tensionStrain:r.minimumTensionStrain??null,capacityStrain:r.tensionStrain??null,
   minStrain:r.minStrain??null,ductilityRequired:r.ductilityRequired??false,strainRule:r.strainRule??null,
   axialLimitKN:limitKN,neutralAxis:r.neutralAxis?Object.freeze({...r.neutralAxis}):null,
   strainAxis:r.strainAxis?Object.freeze({...r.strainAxis}):null,strainBoundary:r.strainBoundary??null,
   roots:axial?0:r.rayRecovery?.verified??1,
   nominal:r.nominal?Object.freeze({...r.nominal}):null};
  // At nonzero moment the P-M solver reports Mu / (φMn at Nu).
  // Keep that ratio, and a separate axial reference for reserve targets.
  if(!axial&&N!==0){
   const limit=r.centricCapacityKN??(N<0?r.axialCapKN:tension);
   if(Number.isFinite(limit)&&limit>0){
    row.axialCapacity=limit;
    row.axialRatio=Math.abs(N)/limit;
   }
  }
  if(r.axialEquilibrium)row.axialEquilibrium=Object.freeze({...r.axialEquilibrium});
  if(r.ratio>1&&r.reason==='MINIMUM_TENSION_STRAIN_NOT_SATISFIED')row.reason='SECTION_CAPACITY_EXCEEDED';
  const result=utilization(row,r.reason==='MINIMUM_TENSION_STRAIN_NOT_SATISFIED'?
   [[row.minStrain,row.tensionStrain,'strain',r.reason]]:[]);
  if(cache.size>=8192)cache.delete(cache.keys().next().value);
  cache.set(k,result);
  return result;
 };
}

// Check the two principal directions actually in tension at each station.
// Minimum purely flexural strength is evaluated at N=0. Combined N/My/Mz
// is always checked independently at the simultaneous signed forces.
export function flexuralMinimum(s,pm){
 const cache=new Map();
 return (axis,sign)=>{
  const k=axis+sign;
  if(cache.has(k))return cache.get(k);
  const p=pm({N:0,My:0,Mz:0,[axis]:sign});
  if(p.status==='NOT_CHECKED')return missing(minimum,p.reason);
  const Mz=axis==='Mz',m=kdsFlexuralMinimum({B:(Mz?s.b:s.h)/1000,H:(Mz?s.h:s.b)/1000,
   fck:s.fc,lambda:1,designMomentCapacity:p.forceCapacity});
  const failed=m.status==='NG'||m.ratio>1;
  const row={id:minimum,status:failed?'NG':m.status,ratio:m.ratio,demand:m.requiredCapacity,capacity:p.forceCapacity,
   reason:m.reason??(failed?'MINIMUM_FLEXURAL_STRENGTH':null),unit:'kN.m',axis,sign,Mcr:m.Mcr};
  cache.set(k,row);
  return row;
 };
}

export function torsion(s,{N,T}){
 const result=kdsTorsionThreshold({B:s.b/1000,H:s.h/1000,fck:s.fc,lambda:1,N,T});
 if(result.ratio===null&&T===0)return {id:'rc-torsion',status:'OK',ratio:0,demand:0,capacity:null,
  reason:'ZERO_TORQUE',unit:'kN.m'};
 return {id:'rc-torsion',status:result.status,ratio:result.ratio,demand:Math.abs(T),
  capacity:result.threshold??null,unit:'kN.m',reason:result.status==='OK'?null:result.reason};
}

export function shear(s,g,d,axis,spacing,row,interaction){
 const y=axis==='y',id='rc-shear-'+axis,h=y?s.h:s.b,bw=y?s.b:s.h;
 // Section dispatches short members to the complete per-combination
 // truss pass in deepShear. A single ordinary cut is insufficient.
 if((s.clearLength??s.length)*1000<=4*h)return missing(id,'DEEP_CUTS_REQUIRED');
 const legs=y?s.legs??2:2;
 const args={fck:s.fc,fy:s.fyt,bw,h,d,Ag:s.b*s.h,Av:legs*g.tie.areaMm2,
  s:spacing,N:row.N,V:Math.abs(y?row.Vy:row.Vz)};
 let r=kdsMemberShear(args);
 if(r.status==='NOT_CHECKED')return missing(id,r.reason);
 const upperPitchRatio=r.ratio;
 // Provided Vs can switch to the stricter pitch limit between the two
 // placement bounds. Check a witness inside the resulting open interval.
 if(!r.usedConcreteOnly&&spacing>s.spacing&&r.status==='OK'){
  const cut=3*args.Av*s.fyt/(Math.min(Math.sqrt(s.fc),8.4)*bw);
  const low=Math.max(s.spacing-2*s.tolerance,Math.min(d/4,300)),high=Math.min(spacing,cut);
  if(low<high){
   const p=(low+high)/2,test=kdsMemberShear({...args,s:p});
   if(test.status==='NG'){spacing=p;r=test;}
  }
 }
 const blocked=interaction&&r.status==='OK';
 return utilization({id,status:blocked?'NOT_CHECKED':r.status,ratio:r.ratio,demand:r.demand,capacity:r.capacity,
  unit:'kN',reason:blocked?'TORSION_SHEAR_INTERACTION_REQUIRED':r.ratio>1?'SHEAR_CAPACITY_EXCEEDED':r.reason,
  effectiveDepth:d,legs,spacing,upperPitchRatio,phi:r.phi,phiVc:r.phi*r.Vc,phiVs:r.phi*r.Vs,phiVn:r.capacity,
  phiVnProvided:r.phi*(r.Vc+r.Vs),usedConcreteOnly:r.usedConcreteOnly,Av:args.Av,minAv:r.minAv,maxSpacing:r.maxSpacing},
  r.usedConcreteOnly?[]:[[r.minAv,args.Av,'mm2','MINIMUM_SHEAR_REINFORCEMENT_NOT_SATISFIED'],
   [spacing,r.maxSpacing,'mm','SHEAR_REINFORCEMENT_SPACING_EXCEEDED']]);
}
