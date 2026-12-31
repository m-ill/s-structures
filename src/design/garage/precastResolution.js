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
 c.rowIntervalOverlap=c.printed+h>lo&&c.printed-h<hi;
 c.withinResolution=c.rowIntervalOverlap;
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

// A table may print one rounded centroid shared by a group of identical
// bottom strands. Sample strictly inside its input bin, on the mean of N
// printed increments. The grid depends on input precision and count only.
// A witness proves compatibility, not uniqueness or a physical arrangement.
// Absence of a witness on this lattice does not rule out another centroid.
export function commonStrandResolution(item,result,review) {
 const {strands,printed}=item;
 const {comparisons:rows,source}=result;
 if(item.method!=='staged'||item.kind!=='beam'||source?.scope!=='worksheet'||source.duplicateOf||
    !item.inputDigits?.strandCoverMm||!Array.isArray(strands)||strands.length!==1||
    !printed||rows.filter(c=>!c.match).length<2||rows.length!==Object.keys(printed).length||
    new Set(rows.map(c=>c.id)).size!==rows.length||
    rows.some(c=>c.basis!=='worksheet'||!Number.isFinite(c.computed)||!Object.hasOwn(printed,c.id)))return;
 const s=strands[0],m=s.count;
 if(s.face!=='bottom'||s.yMm!=null||!Number.isInteger(m)||m<3||m>200)return;
 const input=roundedInput({item,model:false},'strandCoverMm',item.strandCoverMm,'mm');
 if(!input||input.band[1]>=item.pcDepthMm||input.digits>6)return;
 // Require discrepancies across at least two output groups. This
 // screens isolated rows, not statistical independence of the groups.
 const family=c=>/^v[0-9]+\./.test(c.id)?'shear':
  /^(delta|total)\./.test(c.id)?'deflection':c.unit;
 if(new Set(rows.filter(c=>!c.match).map(family)).size<2)return;
 const step=10**-input.digits/m;
 const matches=[];
 let sample;
 for(let i=1;i*2<m;i++)for(const sign of [-1,1]){
  const trial=input.value+sign*i*step;
  if(!(trial>input.band[0]&&trial<input.band[1]))continue;
  const probe=review({...item,strandCoverMm:trial,inputDigits:undefined});
  // Reject missing or changed rows. Match every printed value at once,
  // including those previously reproduced by the nominal input. Keep
  // the sheet's existing match convention for unchanged values only.
  // A value that moves must land strictly inside its printed interval.
  if(!Number.isFinite(probe.capacity.positiveKNm)||probe.comparisons.length!==rows.length)continue;
  const verified=probe.comparisons.every((v,j)=>{
   const c=rows[j];
   return v.id===c.id&&v.page===c.page&&v.unit===c.unit&&v.basis===c.basis&&
    v.digits===c.digits&&v.printed===c.printed&&Number.isFinite(v.computed)&&
    v.match&&((c.match&&v.computed===c.computed)||
     Math.abs(v.computed-c.printed)<.5*10**-c.digits-1e-12*Math.max(1,Math.abs(c.printed)));
  });
  if(!verified)continue;
  matches.push(trial);
  sample??=probe.comparisons;
 }
 if(!matches.length)return;
 const moved=sample.filter((c,j)=>c.computed!==rows[j].computed).length;
 for(const [j,c] of rows.entries())if(!c.match){
  c.inputResolution=[input];
  c.withinResolution=true;
  c.commonCentroid={mm:matches[0],count:m,verified:rows.length,moved,
   hits:matches.length,low:Math.min(...matches),high:Math.max(...matches),
   computed:sample[j].computed,adopted:false};
 }
}
