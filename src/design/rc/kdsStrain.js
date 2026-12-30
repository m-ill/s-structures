// KDS 14 20 20:2022 4.1.2(3)-(5). Dimensions in mm here, kN, MPa.
// Pu is compression-positive. Input N retains the frame convention.
export const axialLimitKN=({fc,b,h})=>fc*b*h/10000;
// A program guard using the P-M kernel's 1e-7 relative equilibrium scale
// at the low-compression limit. Do not change N in the equilibrium solve.
export const axialNoiseKN=limitKN=>1e-7*Math.max(1,limitKN);
export const flexuralStrainLimit=(fy,Es)=>fy<=400?.004:2*fy/Es;
export const tensionControlLimit=(fy,Es)=>fy<=400?.005:2.5*(fy/Es);
const scopes=new WeakMap();

function maxCompression(demands){
 let value=0,witness=null;
 for(const d of demands){
  if(!d||d.comboType!==undefined&&d.comboType!=='strength'||!Number.isFinite(d.N)||-d.N<=value)continue;
  value=-d.N;witness=d;
 }
 return {value,witness};
}

// This is an additional application guard for an explicitly requested
// column P-M calculation. It is NOT a KDS definition of a flexural member.
export function columnStrainQualified(spec,demands){
 if(spec?.kind!=='column'||!Array.isArray(demands)||![spec.fc,spec.b,spec.h].every(v=>Number.isFinite(v)&&v>0))
  return false;
 const limit=axialLimitKN(spec);
 return limit>0&&maxCompression(demands).value>=limit;
}

export function memberStrainAudit(spec,demands,options){
 const {value,witness}=maxCompression(demands),limitKN=axialLimitKN(spec);
 const qualified=spec.kind==='column'&&value>=limitKN;
 const policy=options.columnStrain==='combined'?'combined':'conservative';
 // The current section alone cannot establish an original-section witness.
 // Explicit false always blocks the path when a copied candidate is rechecked.
 const flags=[spec.initialColumnQualified,options.initialColumnQualified].filter(v=>v!==undefined);
 const initialQualified=flags.length>0&&flags.every(v=>v===true);
 const combined=policy==='combined'&&qualified&&initialQualified;
 const {fy}=spec,Es=200000;
 const audit={policy,qualified,initialQualified,combined,limitKN,axialNoiseKN:axialNoiseKN(limitKN),maxPuKN:value,
  maxPuAt:witness?{comboId:witness.comboId,x:witness.x,side:witness.side??'point'}:null,
  fy,Es,yieldStrain:fy/Es,minStrain:flexuralStrainLimit(fy,Es),tensionControl:tensionControlLimit(fy,Es),
  checked:0,axial:0,unresolved:0,required:0,failed:0,reference:0,referenceBelow:0,formerFailures:0,formerCombinations:0,
  governing:null,governingReference:null,governingFormer:null};
 scopes.set(audit,{former:new Set(),combined,limitKN,kind:spec.kind,B:spec.b/1000,H:spec.h/1000,fc:spec.fc});
 return audit;
}

// A plain section object or a copied report cannot enable the column path.
// Keep the original millimetre dimensions for exact comparisons at equality.
export function strainScope(section,fc,audit){
 const scope=scopes.get(audit);
 if(scope&&scope.kind===section.kind&&scope.B===section.B&&scope.H===section.H&&scope.fc===fc)return scope;
 const mm=x=>Math.round(x*1000)/1000===x?Math.round(x*1000):x*1000;
 return {combined:false,limitKN:axialLimitKN({fc,b:mm(section.B),h:mm(section.H)})};
}

// The low-compression permission to ignore axial load is never used to
// drop Pu in the solver. The conservative route imposes the strain floor
// in addition to the simultaneous factored actions. The optional column
// route still requires that floor at zero Pu and in tension.
export function strainRule(N,limitKN,combined){
 if(-N>=limitKN)return {required:false,rule:'AT_OR_ABOVE_COMPRESSION_LIMIT'};
 // Keep numerical noise in a nominally zero axial force on the stricter path.
 if(combined&&-N>axialNoiseKN(limitKN))return {required:false,rule:'COMBINED_COLUMN_PM'};
 return {required:true,rule:N===0?'PURE_FLEXURE':N>0?'TENSION_WITH_BENDING':'LOW_COMPRESSION_GUARD'};
}

// Keep one extreme per category, independently of the capacity-governing
// check. Both placement states count. Never count the auxiliary Mcr probes.
export function captureStrain(a,r,at){
 if(!Number.isFinite(r.tensionStrain)){
  if(Math.hypot(at.My,at.Mz)<=1e-9&&Number.isFinite(r.forceRatio))a.axial++;
  else a.unresolved++;
  return;
 }
 const {tensionStrain,minStrain,phi,capacityStrain,forceRatio,ductilityRequired:required}=r;
 const below=tensionStrain<minStrain,former=below&&r.strainRule==='COMBINED_COLUMN_PM';
 a.checked++;
 if(required){a.required++;if(below)a.failed++;}
 else {a.reference++;if(below)a.referenceBelow++;if(former)a.formerFailures++;}
 if(former)a.formerCombinations=scopes.get(a).former.add(at.comboId).size;
 const key=required?'governing':'governingReference';
 const lower=k=>!a[k]||tensionStrain<a[k].tensionStrain;
 if(!lower(key)&&!(former&&lower('governingFormer')))return;
 const sample={at,puKN:-at.N||0,tensionStrain,minStrain,phi,capacityStrain,forceRatio,
  reason:r.strainRule,required,below,nominal:r.nominal,neutralAxis:r.neutralAxis,
  strainAxis:r.strainAxis,strainBoundary:r.strainBoundary,roots:r.roots,forceCapacity:r.forceCapacity};
 if(lower(key))a[key]=sample;
 if(former&&lower('governingFormer'))a.governingFormer=sample;
}
