import * as numeric from './numeric.js';
// Diagnostics on the original sheet only. Precision must be provided by
// transcription, since 1, 1.0 and 1.000 have the same Number value.
export function roundedInput(r,id,value,unit){
 if(r.model!==false||!Number.isFinite(value))return;
 const spec=r.item.inputDigits?.[id];
 if(!Array.isArray(spec))return;
 const [digits,page]=spec;
 if(!Number.isInteger(page)||page<1||!Number.isInteger(digits)||digits<0||digits>10||
  Math.abs(Number(value.toFixed(digits))-value)>1e-9)return;
 const h=.5*10**-digits;
 if(!(value>h))return;
 return {id,unit,value,digits,page,band:[value-h,value+h]};
}

// Only the output interval overlaps the printed cell. It does not identify
// the missing input or alter a computed value, member check or match.
export function resolution(r,key,inputs,values){
 const c=r.result.comparisons.find(v=>v.id===key);
 if(r.model!==false||!c||c.match||c.worksheet?.match||c.basis!=='worksheet'||
  !Number.isFinite(c.computed)||!values.length||!values.every(Number.isFinite))return;
 const lo=Math.min(...values),hi=Math.max(...values),h=.5*10**-c.digits;
 if(lo>c.computed+1e-9||hi<c.computed-1e-9||hi<=lo)return;
 c.inputResolution=inputs;
 c.inputBand=[lo,hi];
 c.withinResolution=c.printed+h>=lo&&c.printed-h<=hi;
}

export function serviceBands(r,md,ml,delta,mcr,ig,ic,share,lambda){
 const D=roundedInput(r,'MDL',md,'kN·m'),L=roundedInput(r,'MLL',ml,'kN·m');
 if(!D||!L||D.band[0]<=mcr||!(ic>0&&ic<ig)||!(lambda>=1/3))return;
 // In the cracked branch, delta'(m) after normalization is
 // (1+4q)/(1+q)^2, q=(Ig/Icr-1)(Mcr/m)^3. It peaks at q=1/2.
 // Bound each component's derivative before using corner extrema.
 const [a,b]=D.band,[u,v]=L.band;
 const turn=mcr*numeric.cbrt(2*(ig/ic-1));
 const slope=m=>{
  const q=(ig/ic-1)*(mcr/m)**3;
  return (1+4*q)/(1+q)**2;
 };
 if(a<turn&&(b>turn||Math.min(slope(a+u),slope(b+v))<slope(b)))return;
 // Live deflection increases in L, and is monotone in D by the
 // preceding test. Beyond the turn, 1 <= slope <= 4/3, so the
 // sustained increment keeps long-term deflection increasing in D.
 const live=[],long=[];
 for(const d of D.band)for(const l of L.band){
  const i=delta(d+l)-delta(d);
  live.push(i);
  long.push(i+lambda*delta(d+share*l));
 }
 resolution(r,'deflection.live',[D,L],live);
 resolution(r,'deflection.long',[D,L],long);
}
