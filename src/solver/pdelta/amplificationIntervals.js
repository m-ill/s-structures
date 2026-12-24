import {memberForceFromRecovery} from '../memberForceField.js';

// Diagnostics only. The pointwise test remains authoritative. On each
// continuous sign cell positive margin implies |M2| > |M1|, so the zeroes
// sought are those of (1-rel)*|M2| - limit*|M1| - abs. Both moment zeroes
// and all critical points of that function are already in "points".
export function traceAmplification(points,axis,first,second,limit,abs,rel){
 const L=first.L;
 const section=p=>{
  const a=p.first[axis],b=p.second[axis],excess=Math.abs(b)-limit*Math.abs(a);
  const exceeds=excess>abs+rel*Math.max(Math.abs(a),Math.abs(b));
  return {x:p.x,side:p.side,firstOrder:a,secondOrder:b,excess,exceeds,
   root:p.firstRoots.includes(axis),physicalEnd:p.x===0||p.x===L};
 };
 const cuts=points.map(section);
 const at=x=>section({x,side:'point',firstRoots:[],
  first:memberForceFromRecovery(first,x),second:memberForceFromRecovery(second,x)});
 // Retain both one-sided limits at boundaries. Never interpolate across a
 // discontinuity. A mesh cut is not an end of the physical member.
 const boundary=(a,b)=>{
  let lo=a.x,hi=b.x;
  for(let i=0;i<54;i++){
   const x=lo+(hi-lo)/2;
   if(x===lo||x===hi)break;
   if(at(x).exceeds===a.exceeds)lo=x;else hi=x;
  }
  return lo+(hi-lo)/2;
 };
 const intervals=[];
 let active=null,previous=null;
 for(const p of cuts){
  if(p.exceeds){
   const split=previous&&previous.x===p.x&&['firstOrder','secondOrder'].some(k=>
    Math.abs(p[k]-previous[k])>abs+rel*Math.max(Math.abs(p[k]),Math.abs(previous[k])));
   if(!active||split){
    const start=!previous||previous.x===p.x?p.x:boundary(previous,p);
    active={start,end:p.x,firstZero:false,physicalEnd:false,firstZeroX:null,
     maxExcess:p.excess,x:p.x,side:p.side,firstOrder:p.firstOrder,secondOrder:p.secondOrder};
    intervals.push(active);
   }
   active.end=p.x;
   if(p.root){active.firstZero=true;active.firstZeroX??=p.x;}
   if(p.physicalEnd)active.physicalEnd=true;
   if(p.excess>active.maxExcess)Object.assign(active,{maxExcess:p.excess,x:p.x,side:p.side,
    firstOrder:p.firstOrder,secondOrder:p.secondOrder});
  }else if(active){
   active.end=p.x===previous.x?p.x:boundary(previous,p);
   active=null;
  }
  previous=p;
 }
 // Compare both fields AT the signed extrema of EACH field, even when
 // their maxima migrate. An absent sign contributes no peak.
 const peakExcesses=[];
 for(const key of ['firstOrder','secondOrder'])for(const sign of [1,-1]){
  const value=Math.max(0,...cuts.map(p=>sign*p[key]));
  if(value>0)for(const p of cuts){
   if(sign*p[key]>0&&value-sign*p[key]<=abs+rel*value&&p.exceeds)
    peakExcesses.push({field:key,sign,...p});
  }
 }
 return {length:L,ends:[cuts[0],cuts.at(-1)],intervals,peakExcesses,
  finiteSampleExcess:cuts.some(p=>p.exceeds&&Math.abs(p.firstOrder)>abs)};
}
