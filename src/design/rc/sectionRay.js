// A sign change of the transverse moment need not be a root. A point bar
// crossing a rectangular compression block changes the displaced concrete
// force by a finite amount. Keep that membership fixed only while solving
// a smooth branch. A result must also balance on the original, free law.
const {abs,cos,sin,hypot,max,atan2,PI}=Math;
const finite=Number.isFinite;
const radius=PI/24;
export function balancesRay(r,N,y,z) {
 const m=hypot(r.My,r.Mz);
 return m>0&&finite(m)&&abs(r.N-N)<=1e-7*max(1,abs(N))&&
  r.My*y+r.Mz*z>0&&abs(r.My*z-r.Mz*y)<=1e-7*m;
}

// For each neutral-axis angle the bars in the block form a prefix in
// descending normal projection. Its order changes only at pair crossings.
// Enumerate the local angular cells on both sides of the stalled result.
// Deduplicate prefixes before converting them to ordered string masks.
// Large footings can have up to 200 independent bar centres.
function memberships(bars,center) {
 const events=new Set([center-radius,center+radius]);
 for(let i=0;i<bars.length;i++)for(let j=0;j<i;j++){
  const dy=bars[i].y-bars[j].y,dz=bars[i].z-bars[j].z;
  if(!dy&&!dz)continue;
  const base=atan2(dy,-dz),t=base+PI*Math.round((center-base)/PI);
  if(abs(t-center)<radius)events.add(t);
 }
 const angles=[...events].sort((a,b)=>a-b);
 const marks=bars.map((_,i)=>1n<<BigInt(bars.length-i-1)),out=new Set([0n]);
 for(let j=1;j<angles.length;j++){
  const t=(angles[j-1]+angles[j])/2,ny=cos(t),nz=sin(t);
  const rows=bars.map(({y,z},i)=>({i,q:y*ny+z*nz})).sort((a,b)=>b.q-a.q);
  let mask=0n;
  for(const row of rows)out.add(mask|=marks[row.i]);
 }
 return Array.from(out,value=>value.toString(2).padStart(bars.length,'0'));
}

function solveBranch(start,depth,N,y,z,response,mask,damped=true){
 let t=start.theta,c=start.c;
 const g=(t,c)=>{
  const r=response(t,c,mask);
  return [r.N-N,r.My*z-r.Mz*y];
 };
 // Work with dimensional residuals (kN and kN m). Normalize the moment
 // for line search only. Do not depend on the magnitude of the load ray.
 const error=([a,b])=>hypot(a,b/depth);
 let current=g(t,c);
 for(let j=0;j<18;j++){
  const [p,q]=current;
  if(abs(p)<=1e-10*max(1,abs(N))&&abs(q)<=1e-10*max(1,hypot(start.My,start.Mz)))return {t,c};
  const dt=1e-7,dc=1e-7*max(c,.1*depth);
  const [p1,q1]=g(t+dt,c),[p2,q2]=g(t,c+dc);
  const a=(p1-p)/dt,b=(p2-p)/dc,d=(q1-q)/dt,e=(q2-q)/dc,det=a*e-b*d;
  if(!finite(det)||det===0)break;
  const angle=(b*q-e*p)/det,h=(d*p-a*q)/det;
  let improved=false;
  for(let scale=1;scale>=1/64;scale/=2){
   const u=t+scale*angle,v=c+scale*h;
   if(!(v>0&&finite(v)&&abs(u-start.theta)<=radius))continue;
   const next=g(u,v);
   if(damped&&!(error(next)<error(current)))continue;
   t=u;c=v;current=next;improved=true;break;
  }
  if(!improved)break;
 }
 // A small update may hit floating-point resolution before the tighter
 // iteration target. The caller must still check the actual block and ray.
 return {t,c,stalled:true};
}

function active(section,bars,law,t,c){
 const ny=cos(t),nz=sin(t),cut=abs(ny)*section.H/2+abs(nz)*section.B/2-law.beta*c;
 return bars.map(b=>ny*b.y+nz*b.z>=cut?'1':'0').join('');
}

export function recoverRay(section,bars,law,N,y,z,start,response) {
 const balanced=balancesRay(start,N,y,z),smooth=law.kind==='parabolic-linear';
 if(balanced&&smooth)return start;
 if(!finite(start.theta)||!(start.c>0&&finite(start.c)))return balanced?start:null;
 const {H,B}=section;
 const masks=smooth?[null]:memberships(bars,start.theta);
 const current=balanced?active(section,bars,law,start.theta,start.c):null;
 const roots=[];
 let original=null,stalled=0;
 for(const mask of masks){
  let solution=solveBranch(start,max(H,B),N,y,z,response,mask);
  if(solution.stalled){
   stalled++;
   // The projected corner changes at a principal axis. Requiring strict
   // descent on every step can trap the iteration right at that kink.
   // Retry from the same seed, still bounded in angle and positive depth.
   // The free response and the residual checks below remain mandatory.
   const retry=solveBranch(start,max(H,B),N,y,z,response,mask,false);
   if(!retry.stalled)solution=retry;
  }
  const {t,c}=solution;
  if(mask!==null&&active(section,bars,law,t,c)!==mask)continue;
  const r=response(t,c,null);
  if(!balancesRay(r,N,y,z))continue;
  if(balanced&&mask===current)original=r;
  else roots.push(r);
 }
 if(!roots.length)return balanced?start:null;
 if(balanced)roots.push(original??start);
 const m=r=>hypot(r.My,r.Mz);
 const best=roots.reduce((a,b)=>m(a)<=m(b)?a:b);
 const strainPoints=roots.every(r=>finite(r.et))?roots.map(({theta,c,et})=>({theta,c,et})):null;
 const low=strainPoints?.reduce((a,b)=>a.et<=b.et?a:b);
 // Keep the verified points available for a strain-boundary refinement.
 // The root of lowest capacity need not have the lowest tensile strain.
 return {...best,...(low?{strainPoints}:{}),rayRecovery:Object.freeze({method:'local-section-equilibrium',initiallyBalanced:balanced,
  attempted:masks.length,stalled,verified:roots.length,initialCapacity:m(start),capacityMin:m(best),capacityMax:max(...roots.map(m)),
  ...(low?{minTensionStrain:low.et,minStrainPoint:Object.freeze({theta:low.theta,c:low.c})}:{}),
  axialError:abs(best.N-N),directionError:abs(best.My*z-best.Mz*y)/m(best)})};
}
