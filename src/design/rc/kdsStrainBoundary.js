import {sectionStressBlockResponse} from './providedSection.js';
import {balancesRay} from './sectionRay.js';

// A converged force residual of 1e-7 relative to Pu can still put a
// nominal strain just on the wrong side of an inclusive code limit.
// 1e-7 strain is a trigger for more work, never a pass tolerance.
const trigger=1e-7;
const {abs,cos,sin,hypot,max}=Math;

function refine(section,bars,material,law,demand,transform,seed){
 const D=max(section.B,section.H),m=hypot(demand.My,demand.Mz);
 const y=demand.My/m,z=demand.Mz/m;
 const scale=1000*(section.B*section.H*material.fc+bars.reduce((a,b)=>a+b.area*material.fy,0));
 const mask=(t,c)=>{
  if(law.kind==='parabolic-linear')return '';
  const u=cos(t),v=sin(t),cut=(abs(u)*section.H+abs(v)*section.B)/2-law.beta*c;
  return bars.map(b=>u*b.y+v*b.z>=cut?'1':'0').join('');
 };
 const expected=mask(seed.theta,seed.c);
 // Work with theta and relative neutral-axis depth. Scale the transverse
 // moment residual to kN. Always re-evaluate the free displacement law.
 const at=(t,h)=>{
  const c=h*D;
  if(!(Number.isFinite(t)&&Number.isFinite(c)&&c>0)||abs(t-seed.theta)>1e-3||
     abs(c-seed.c)>1e-3*D||mask(t,c)!==expected)return null;
  const r=transform(sectionStressBlockResponse(section,bars,material,law,t,c));
  const p=r.N-demand.N,q=(r.My*z-r.Mz*y)/D;
  return {t,h,p,q,r,error:hypot(p,q)};
 };
 let s=at(seed.theta,seed.c/D);
 if(!s)return null;
 function derivative(u,v){
  for(const dx of [1e-7,-1e-7,1e-9,-1e-9]){
   const n=at(s.t+dx*u,s.h+dx*v);
   if(n)return [(n.p-s.p)/dx,(n.q-s.q)/dx];
  }
  return [NaN,NaN];
 }
 for(let i=0;i<10&&s.error>Number.EPSILON*scale;i++){
  const [a,b]=derivative(1,0),[c,d]=derivative(0,1),det=a*d-b*c;
  if(!Number.isFinite(det)||!det)break;
  const dt=(s.q*c-s.p*d)/det,dh=(s.p*b-s.q*a)/det;
  let next=null;
  for(let f=1;f>=1/16;f/=2){
   const v=at(s.t+f*dt,s.h+f*dh);
   if(v&&v.error<s.error){next=v;break;}
  }
  if(!next)break;
  s=next;
 }
 if(!balancesRay(s.r,demand.N,y,z)||s.error>32*Number.EPSILON*scale)return null;
 return {theta:s.r.theta||0,c:s.r.c,et:s.r.et,relativeResidual:s.error/scale};
}

export function resolveStrainBoundary(section,bars,material,law,demand,transform,capacity,limit){
 const before=capacity.rayRecovery?.minTensionStrain??capacity.et;
 if(abs(before-limit)>trigger)return null;
 const roots=capacity.strainPoints??[capacity];
 let low=null,count=0;
 for(const r of roots){
  if(abs(r.et-limit)>trigger)continue;
  const point=refine(section,bars,material,law,demand,transform,r);
  if(!point)return {resolved:false,before};
  if(!low||point.et<low.et)low=point;
  count++;
 }
 if(!low)return {resolved:false,before};
 // Only machine-level differences after the high-precision solve are
 // treated as equality. Keep the computed value and the exact comparison.
 const equal=abs(low.et-limit)<=256*Number.EPSILON*limit;
 return Object.freeze({resolved:true,before,count,...low,equal,comparison:equal?limit:low.et});
}
