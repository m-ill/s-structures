import * as numeric from './numeric.js';
import {sectionStressBlockResponse} from '../rc/providedSection.js';
import {kdsStressBlock} from '../rc/kdsStrength.js';

// Optional reconstruction of a *plotted* rectangular-column interaction
// diagram. A measured grid is a hypothesis about the worksheet, never an
// input to the KDS equilibrium solver, the member checks or the optimizer.
// The original report may list M at the axial cap even for a shorter ray.
export function plottedCurve(settings,section,bars,material,P,mx,my,cap){
 if(!settings||!(P>0&&cap>0))return;
 const {sectors,intervals,power,transition,governing=false}=settings;
 if(!Number.isInteger(sectors)||sectors%4||sectors<4||sectors>96||
  !Number.isInteger(intervals)||intervals<2||intervals>48||
  !Number.isFinite(power)||power<1||power>4||
  !Number.isFinite(transition)||transition<=1||transition>4||typeof governing!=='boolean')return;
 const {fc,fy,Es}=material,law=kdsStressBlock(fc);
 if(!law||law.kind==='parabolic-linear')return;
 const {B,H}=section,{epscu,beta}=law,ey=fy/Es,M=Math.hypot(mx,my);
 const data={sectors,intervals,power,transition,governing,settingsConfirmed:false};
 if(!M)return {...data,p:cap,m:0,ratio:0,axialRatio:P/cap};
 const count=sectors/4,samples=[];
 const mix=(a,b,f)=>a+(b-a)*f;
 const grid=k=>{
  if(samples[k])return samples[k];
  const t=2*Math.PI*k/sectors,y=numeric.cos(t),z=numeric.sin(t),h=H*y+B*z;
  // Doubly symmetric bars. Depth from the compression corner.
  const d=h/2+Math.max(...bars.map(b=>y*b.y+z*b.z));
  const cb=d*epscu/(epscu+ey);
  const points=[{p:cap/.8,x:0,y:0}];
  for(let i=intervals-1;i>-intervals;i--){
   const c=mix(cb,i>0?h/beta:0,(Math.abs(i)/intervals)**power);
   const q=sectionStressBlockResponse(section,bars,material,law,t,c);
   const et=Math.max(...q.steel.map(s=>s.strain));
   const phi=.65+.2*Math.min(1,Math.max(0,(et-ey)/(ey*(transition-1))));
   points.push({p:-q.N*phi,x:-q.Mz*phi,y:q.My*phi});
  }
  points.push({p:-.85*fy*1000*bars.reduce((s,b)=>s+b.area,0),x:0,y:0});
  return samples[k]=points;
 };
 // Interpolate both moment components before taking the resultant.
 function intersect(k){
  const j=Math.min(count-1,Math.floor(k)),l=grid(j),u=grid(j+1);
  let a;
  for(let i=0;i<l.length;i++){
   const get=key=>mix(l[i][key],u[i][key],k-j);
   const x=get('x'),y=get('y'),p=get('p'),m=Math.hypot(x,y),r=p*M-m*P;
   if(a&&p<=cap&&r<=0){
    const f=a.r/(a.r-r);
    const w=a.r<0||mix(a.p,p,f)>cap?(a.p-cap)/(a.p-p):f;
    if(!(w>=0&&w<=1))return;
    const axial=mix(a.p,p,w),moment=mix(a.m,m,w);
    const off=mix(a.y,y,w)*Math.abs(mx)-mix(a.x,x,w)*Math.abs(my);
    if(!(axial>0&&moment>0))return;
    return {off,axial,moment};
   }
   a={x,y,p,m,r};
  }
 }
 let lo=0,hi=count;
 if(!my)hi=0;
 if(!mx)lo=count;
 for(let i=0;i<38&&lo<hi;i++){
  const k=(lo+hi)/2,s=intersect(k);
  if(!s)return;
  if(s.off<0)lo=k;else hi=k;
 }
 const k=(lo+hi)/2,v=intersect(k);
 if(!v||Math.abs(v.off)>1e-7*M*v.moment)return;
 const {axial:p,moment:m}=v;
 return {...data,p,m,ratio:M/m,axialRatio:P/p,angleDeg:360*k/sectors};
}

export function attachWorksheetCurve(comparisons,curve){
 if(!curve)return;
 const {p,m,ratio,axialRatio,governing}=curve;
 const values={pStrength:p,mStrength:m,pmRatio:governing?Math.max(ratio,axialRatio):ratio,axialRatio};
 for(const v of comparisons){
  const value=values[v.id];
  if(!Number.isFinite(value))continue;
  const delta=value-v.printed;
  v.worksheet={value,delta,match:Math.abs(delta)<=.5*10**-v.digits+1e-9,method:'worksheet-curve',settingsConfirmed:false};
 }
}
