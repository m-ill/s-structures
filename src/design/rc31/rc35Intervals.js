// Roots and extrema in the original element coordinate. Columns have
// piecewise-linear moments; the uniformly loaded beams have parabolas.
import {normalizedQuadraticRoots as roots} from '../../core/normalizedQuadraticRoots.js';
import {endMoment} from './rc34EndMoment.js';
import {physicalEnds} from './rc35Stories.js';
import {columnMoments} from './rc35Frame.js';
import {require35 as need} from './rc35Models.js';

const {abs,max,min}=Math;
const unit=x=>x>0&&x<1;
const point=(a,x)=>a[0]+x*(a[1]+x*a[2]);
const zeros=a=>roots(a[2],a[1],a[0]).filter(unit);
function extrema(p){
 const t=-p[1]/(2*p[2]);
 return unit(t)?[t]:[];
}
export function segment(m0,m1,length,w=0){
 const c=-w*length**2/2;
 return [m0,m1-m0-c,c];
}

export function peakValues(p){
 return [0,...extrema(p),1].map(t=>({t,value:point(p,t)}));
}

// Over-limit iff (1-rel)|M2| - 1.4 |M1| - absTol > 0. At an
// exceedance |M2| is necessarily the larger magnitude.
export function scan35(length,one,two,w=0){
 need(length>0&&Number.isFinite(length)&&one.length===2&&two.length>=2&&
  [w,...one,...two].every(Number.isFinite)&&w>=0&&(two.length===2||!w),'MOMENTS');
 const n=two.length-1,dx=length/n,linear=x=>one[0]+(one[1]-one[0])*x;
 const zones=[];
 let peak1=0,peak2=0;
 for(let i=0;i<n;i++){
  const p=segment(linear(i/n),linear((i+1)/n),dx,w);
  const q=segment(two[i],two[i+1],dx,w);
  const firstZero=zeros(p);
  const cuts=[0,...firstZero,...zeros(q),1].sort((a,b)=>a-b);
  for(const {value}of peakValues(p))peak1=max(peak1,abs(value));
  for(const {value}of peakValues(q))peak2=max(peak2,abs(value));
  for(let j=0;j+1<cuts.length;j++){
   const lo=cuts[j],hi=cuts[j+1],mid=(lo+hi)/2;
   if(hi<=lo)continue;
   const s=Math.sign(point(q,mid)),t=Math.sign(point(p,mid));
   const excess=p.map((v,k)=>s*q[k]-1.4*t*v);
   const adjusted=excess.map((v,k)=>v-1e-9*s*q[k]-(k?0:1e-9));
   const marks=[lo,...zeros(adjusted).filter(u=>lo<u&&u<hi).sort((a,b)=>a-b),hi];
   for(let k=0;k+1<marks.length;k++){
    const a=marks[k],b=marks[k+1];
    if(!(b>a&&point(adjusted,(a+b)/2)>0))continue;
    let at=a;
    for(const x of [b,...extrema(excess)])if(x>=a&&x<=b&&point(excess,x)>point(excess,at))at=x;
    const start=(i+a)*dx,end=(i+b)*dx,x=(i+at)*dx;
    const before=point(p,at),after=point(q,at),amount=abs(after)-1.4*abs(before);
    const zero=firstZero.some(r=>r>=a&&r<=b)||abs(point(p,a))<1e-12||abs(point(p,b))<1e-12;
    let z=zones.at(-1);
    if(!z||start-z.end>1e-12){
     z={start,end,x,amount,zero,before,after};
     zones.push(z);
    }else{
     z.end=end;z.zero||=zero;
     if(amount>z.amount)Object.assign(z,{x,before,after,amount});
    }
   }
  }
 }
 const ends=one.map((v,i)=>endMoment(v,two[i*n],1.4).exceeds);
 return {zones,ends,peak1,peak2};
}

export function trace35(frame,analysis,transfer){
 const members=[];
 for(const e of frame.elements){
  const id=e.m.id,first=analysis.first.end.get(id);
  const second=e.col?columnMoments(e,analysis.direct):null;
  const v=transfer.end.get(id),d=analysis.direct.end.get(id),rows=[];
  for(const axis of ['My','Mz']){
   const w=!e.col&&axis==='Mz'?analysis.loads.udl.get(id):0;
   const p=physicalEnds(first,axis),two=physicalEnds(d,axis),amplified=physicalEnds(v,axis);
   const a=scan35(e.L,p,second?.[axis]??two,w);
   const b=scan35(e.L,p,amplified,w);
   const compact=r=>{
    const worst=r.zones.reduce((z,k)=>z&&z.amount>=k.amount?z:k,null);
    return {intervals:r.zones.length,zeroes:r.zones.filter(x=>x.zero).length,
     peak:r.peak2, before:worst?.before??null,after:worst?.after??null,
     peakExceeds:endMoment(r.peak1,r.peak2,1.4).exceeds,ends:r.ends,
     x:worst?.x??null,excess:worst?.amount??null};
   };
   rows.push({axis,first:p,second:two,amplified,mesh:second?.[axis]??two,udl:w,firstPeak:a.peak1,direct:compact(a),sway:compact(b)});
  }
  members.push({memberId:id,length:e.L,axes:rows});
 }
 return members;
}
