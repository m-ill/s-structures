// Local interpolation at a *given* pair of end actions. Separate from the
// frame solve and from the 8-segment same-location test. No second global
// application of P-Delta, no transverse column load, no capacity assertion.
import {require35 as need} from './rc35Models.js';
import {physicalEnds} from './rc35Stories.js';

const {abs,sin,cos,atan2,sqrt,hypot,PI}=Math;
const axes=['My','Mz','resultant'];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
export function columnField(e,end){
 const {E,G,Iy,Iz}=e.properties,{shearAreaY:Ay,shearAreaZ:Az}=e.shear;
 const L=e.L,P=end[0],S=G*Ay,EI=E*Iz;
 need(e.col&&Iy===Iz&&Ay===Az&&P>0&&P<S&&EI>0&&L>0&&
  abs(e.shear.phiY-12*EI/(S*L*L))<1e-11&&abs(e.shear.phiZ-e.shear.phiY)<1e-11,
  'COLUMN_FIELD');
 const wave=L*sqrt(P/(EI*(1-P/S)));
 need(wave>1e-6&&wave<PI/2,'WAVE_RANGE');
 const pair=[physicalEnds(end,'My'),physicalEnds(end,'Mz')];
 const A=pair.map(a=>a[0]),B=pair.map(([i,j])=>(j-i*cos(wave))/sin(wave));
 const at=x=>{
  const t=x/L*wave,My=A[0]*cos(t)+B[0]*sin(t),Mz=A[1]*cos(t)+B[1]*sin(t);
  return {x,My,Mz,resultant:hypot(My,Mz)};
 };
 const angles=[atan2(B[0],A[0]),atan2(B[1],A[1]),atan2(2*dot(A,B),dot(A,A)-dot(B,B))];
 const peaks=angles.map((angle,i)=>{
  const axis=axes[i],a=at(0),b=at(L);
  let best=abs(a[axis])>=abs(b[axis])?a:b;
  const endPeak=abs(best[axis]);
  for(const n of [-1,0,1]){
   const t=(angle+n*PI)/(i===2?2:1);
   if(t>0&&t<wave){
    const inside=at(t*L/wave);
    if(abs(inside[axis])>abs(best[axis]))best=inside;
   }
  }
  const peak=abs(best[axis]);
  return {axis,...best,endPeak,peak,gain:peak-endPeak,interior:peak-endPeak>1e-9*(1+peak)};
 });
 return {wave,peaks,at};
}

export function arrayMoment(values,x,length){
 const n=values.length-1,u=x*n/length,i=Math.min(n-1,Math.floor(u));
 need(n>0&&x>=0&&x<=length+1e-12,'FIELD_POINT');
 return values[i]+(u-i)*(values[i+1]-values[i]);
}
