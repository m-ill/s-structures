import {balancesRay,recoverRay} from './sectionRay.js';
import {parabolicConcreteResponse,parabolicStress} from './parabolicConcrete.js';
// Geometry in m, stresses in MPa, resultants kN/kN.m. The stress block law
// is explicit input; this kernel neither chooses a code nor grants approval.
export function sectionStressBlockResponse(section,bars,material,law,theta,c) {
 return responseAt(section,bars,material,law,theta,c,null);
}
function layoutError(section,bars){
 if(!Array.isArray(bars)||!bars.length||bars.length>200)return 'SECTION_REINFORCEMENT_REQUIRED';
 // Footing layouts are bounded at 100 bars on each face. Keep all their
 // coordinates for biaxial equilibrium and retain the 100-bar member limit.
 if(bars.length>100){
  if(section.kind!=='footing')return 'SECTION_REINFORCEMENT_REQUIRED';
  let top=0,bottom=0;
  for(const bar of bars){
   if(bar?.face==='top')top++;
   else if(bar?.face==='bottom')bottom++;
   else return 'SECTION_REINFORCEMENT_REQUIRED';
  }
  if(top>100||bottom>100)return 'SECTION_REINFORCEMENT_REQUIRED';
 }
 return null;
}
function barError(bar,B,H){
 if(!bar||![bar.y,bar.z,bar.area].every(Number.isFinite)||bar.area<=0||Math.abs(bar.y)>H/2||Math.abs(bar.z)>B/2)return 'SECTION_BAR_INVALID';
 const area=bar.physicalArea??bar.area;
 return !Number.isFinite(area)||area<bar.area?'SECTION_PHYSICAL_BAR_AREA_INVALID':null;
}
// The axial cap and pure axial branch do not call the stress block. They
// need the same layout checks as bending, even for a previously seen curve.
export function measureSectionSteel(section,bars){
 if(![section?.B,section?.H].every(x=>Number.isFinite(x)&&x>0))return {reason:'SECTION_LAW_INPUT_INVALID'};
 const reason=layoutError(section,bars);
 if(reason)return {reason};
 let As=0,physicalAs=0;
 for(const bar of bars){
  const invalid=barError(bar,section.B,section.H);
  if(invalid)return {reason:invalid};
  As+=bar.area;
  physicalAs+=bar.physicalArea??bar.area;
 }
 return {As,physicalAs};
}
function responseAt(section,bars,material,law,theta,c,mask) {
 const {B,H}=section,{fc,fy,Es}=material,{alpha,beta,epscu}=law;
 if(![B,H,fc,fy,Es,alpha,beta,epscu,c].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>0)||!Number.isFinite(theta)||alpha>1||beta>1)throw new Error('SECTION_LAW_INPUT_INVALID');
 const invalid=layoutError(section,bars);
 if(invalid)throw new Error(invalid);
 if(law.kind==='parabolic-linear'&&(![law.epsco,law.exponent].every(x=>Number.isFinite(x)&&x>0)||law.epsco>epscu))throw new Error('SECTION_LAW_INPUT_INVALID');
 const [ny,nz]=section.rotation?section.rotation(theta):[Math.cos(theta),Math.sin(theta)];
 const edge=Math.abs(ny)*H/2+Math.abs(nz)*B/2,cut=edge-beta*c;
 const rect=[[-H/2,-B/2],[H/2,-B/2],[H/2,B/2],[-H/2,B/2]];
 const polygon=[];
 for(let i=0;i<4;i++) {
  const a=rect[i],b=rect[(i+1)%4],qa=ny*a[0]+nz*a[1]-cut,qb=ny*b[0]+nz*b[1]-cut;
  if(qa>=0)polygon.push(a);
  if((qa>=0)!==(qb>=0)){const t=qa/(qa-qb);polygon.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}
 }
 let twiceArea=0,cy6=0,cz6=0;
 for(let i=0;i<polygon.length;i++){const a=polygon[i],b=polygon[(i+1)%polygon.length],cross=a[0]*b[1]-b[0]*a[1];twiceArea+=cross;cy6+=(a[0]+b[0])*cross;cz6+=(a[1]+b[1])*cross;}
 const area=Math.abs(twiceArea)/2,cy=area>0?cy6/(3*twiceArea):0,cz=area>0?cz6/(3*twiceArea):0;
 const concrete=law.kind==='parabolic-linear'?parabolicConcreteResponse(section,fc,law,theta,c,ny,nz):null;
 let N=concrete?.N??-alpha*fc*area*1000,My=concrete?.My??-N*cz,Mz=concrete?.Mz??N*cy;
 let totalSteel=0;const steel=[];
 for(const bar of bars) {
  const error=barError(bar,B,H);
  if(error)throw new Error(error);
  totalSteel+=bar.area;
  const q=ny*bar.y+nz*bar.z,compressionStrain=epscu*(1-(edge-q)/c);
  const stress=Math.max(-fy,Math.min(fy,-Es*compressionStrain));
  const physicalArea=bar.physicalArea??bar.area;
  const inside=mask===null?q>=cut:mask[steel.length]==='1';
  const displaced=law.kind==='parabolic-linear'?-parabolicStress(compressionStrain,fc,law):inside?-alpha*fc:0,force=(stress*bar.area-displaced*physicalArea)*1000;
  N+=force;My-=force*bar.z;Mz+=force*bar.y;
  steel.push({y:bar.y,z:bar.z,strain:-compressionStrain,stress});
 }
 if(totalSteel>=B*H)throw new Error('SECTION_STEEL_AREA_INVALID');
 return {N,My,Mz,theta,c,compressionArea:concrete?.compressionArea??area,steel,units:{N:'kN',My:'kN.m',Mz:'kN.m'},law:{...law},qualification:'explicit-law-mechanics'};
}
function axialPoint(section,bars,material,law,N,theta,transform,reuse=false) {
 const response=(angle,depth)=>transform(sectionStressBlockResponse(section,bars,material,law,angle,depth));
 let low=1e-10,high=Math.max(section.B,section.H)*1e9;
 let a=response(theta,low),b=response(theta,high);
 if(N>a.N+1e-6||N<b.N-1e-6)return null;
 let i=0;
 // The opt-in transform has constant factored N in full compression.
 // Preserve bisector arithmetic, tolerances and the iteration budget.
 if(reuse&&N-b.N>1e-7*Math.max(1,Math.abs(N)))
  for(;i<25;i++)high=(low+high)/2;
 for(;i<90;i++) {
  const c=(low+high)/2,r=response(theta,c);
  if(Math.abs(r.N-N)<=1e-7*Math.max(1,Math.abs(N)))return r;
  if(r.N>N)low=c;else high=c;
 }
 const r=response(theta,(low+high)/2);
 return Math.abs(r.N-N)<1e-5*Math.max(1,Math.abs(N))?r:null;
}
function recovery(section,bars,material,law,N,transform) {
 return (start,y,z)=>recoverRay(section,bars,law,N,y,z,start,(t,c,mask)=>
  transform(responseAt(section,bars,material,law,t,c,mask)));
}
export function sectionCapacityAtAxial(section,bars,material,law,N,direction,transform=x=>x) {
 return solveMomentRay(N,direction,theta=>axialPoint(section,bars,material,law,N,theta,transform),
  recovery(section,bars,material,law,N,transform));
}

// A member may have hundreds of directions at the very same axial force.
// Reuse exact angle evaluations and the same normalized ray at that point.
// Never interpolate between directions or share between axial forces.
export function createAxialCapacityCurve(section,bars,material,law,N,transform,{reuseSaturatedCompression=false}={}) {
 const points=new Map();
 const snapshot={section:{...section},bars:bars.map(b=>({...b})),material:{...material},law:{...law}};
 // For D=max(B,H) the first 25 successive upper midpoints have
 // c >= 1e9 D / 2^25 > 29 D. The projected width is <= sqrt(2) D.
 // Thus the whole rectangle is in the block and all steel is yielded
 // (660*(1-sqrt(2)/29) > 600 MPa). KDS phi is a constant 0.65.
 // Custom transforms that depend on c or strain must not opt in.
 const reuse=reuseSaturatedCompression===true&&!law.kind&&law.beta===.8&&law.epscu===.0033&&
  material.Es===200000&&material.fy<=600&&section.B>=.01&&section.H>=.01;
 const point=theta=>{
  if(points.has(theta))return points.get(theta);
  const row=axialPoint(snapshot.section,snapshot.bars,snapshot.material,snapshot.law,N,theta,transform,reuse);
  if(points.size<1024)points.set(theta,row);
  return row;
 };
 const solve=recovery(snapshot.section,snapshot.bars,snapshot.material,snapshot.law,N,transform);
 const resolved=new WeakMap();
 const repair=(start,y,z)=>{
  const last=resolved.get(start);
  if(last&&last.y===y&&last.z===z)return last.row;
  const row=solve(start,y,z);
  resolved.set(start,{y,z,row});
  return row;
 };
 return direction=>solveMomentRay(N,direction,point,repair);
}

function solveMomentRay(N,direction,point,repair) {
 const magnitude=Math.hypot(direction.My,direction.Mz);
 if(!Number.isFinite(N)||!(magnitude>0))return {ok:false,reason:'NONZERO_MOMENT_DIRECTION_REQUIRED'};
 const cross=r=>r.My*direction.Mz-r.Mz*direction.My,dot=r=>r.My*direction.My+r.Mz*direction.Mz;
 let prior=point(0),best=null;
 if(!prior)return {ok:false,reason:'AXIAL_CAPACITY_EXCEEDED'};
 // A converged axial solution may already lie on the requested moment ray.
 // Do not bisect an endpoint root using the sign of floating-point roundoff.
 const aligned=r=>Math.abs(cross(r))<=1e-10*magnitude*Math.max(1,Math.hypot(r.My,r.Mz));
 const y=direction.My/magnitude,z=direction.Mz/magnitude;
 let unresolved=false;
 const accept=r=>{
  if(dot(r)<=0)return;
  r=repair(r,y,z);
  if(!r||!balancesRay(r,N,y,z)){unresolved=true;return;}
  const capacity=Math.hypot(r.My,r.Mz);
  if(!best||capacity<best.capacity)best={...r,capacity};
 };
 if(aligned(prior))accept(prior);
 for(let i=1;i<=48;i++) {
  let lo=(i-1)*Math.PI/24,hi=i*Math.PI/24,next=point(hi);
  if(!next)return {ok:false,reason:'SECTION_EQUILIBRIUM_FAILED'};
  if(aligned(next))accept(next);
  if(!aligned(prior)&&!aligned(next)&&cross(prior)*cross(next)<=0) {
   let left=prior,right=next,mid=next;
   for(let j=0;j<32;j++){
    const theta=(lo+hi)/2;
    mid=point(theta);
    if(!mid)return {ok:false,reason:'SECTION_EQUILIBRIUM_FAILED'};
    if(cross(left)*cross(mid)<=0){hi=theta;right=mid;}
    else {lo=theta;left=mid;}
   }
   // A jump may reverse the projection as well as the cross product.
   // An opposite last iterate must not hide the positive bracket side.
   accept(dot(mid)>0?mid:dot(left)>0?left:right);
  }
  prior=next;
 }
 if(unresolved)return {ok:false,reason:'SECTION_MOMENT_EQUILIBRIUM_FAILED'};
 return best?{ok:true,...best,ratio:magnitude/best.capacity,designTransferAllowed:false}:{ok:false,reason:'SECTION_EQUILIBRIUM_FAILED'};
}
