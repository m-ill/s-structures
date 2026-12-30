import {sectionStressBlockResponse} from './providedSection.js';

// Simultaneous yielding can be used for a centroidal axial load only if
// the active steel, and in compression the displaced concrete, are centred.
function centred(bars,key,span,compression){
 let first=0,total=0,voidFirst=0,voidTotal=0;
 for(const bar of bars){
  const a=bar.area,v=bar.physicalArea??a;
  first+=a*bar[key];total+=a;
  voidFirst+=v*bar[key];voidTotal+=v;
 }
 const eps=4*bars.length*Number.EPSILON*span;
 return Math.abs(first)<=eps*total&&(!compression||Math.abs(voidFirst)<=eps*voidTotal);
}

// Every layer must balance about the cross axis for arbitrary layer stress.
function principal(section,bars){
 for(const [axis,cross,depth,width] of [['y','z',section.H,section.B],['z','y',section.B,section.H]]){
  const layers=new Map();
  for(const b of bars){
   if(!layers.has(b[axis]))layers.set(b[axis],[]);
   layers.get(b[axis]).push(b);
  }
  if([...layers.values()].every(row=>centred(row,cross,width,true)))return {axis,depth};
 }
 return null;
}

// On a smooth branch, x times the projected moment is cubic, x = c/D.
// Split at the derivative roots. No bisection may cross a displaced-bar jump.
function roots(a,b,c,d,lo,hi){
 const evalAt=x=>((a*x+b)*x+c)*x+d;
 if(a===0&&b===0){
  const x=-d/c;
  return x>=lo&&x<=hi&&Number.isFinite(x)?[x]:[];
 }
 const det=b*b-3*a*c;
 const splits=det>0?[(-b-Math.sqrt(det))/(3*a),(-b+Math.sqrt(det))/(3*a)]:[];
 const edges=[lo,...splits.filter(x=>x>lo&&x<hi),hi],found=[];
 for(let i=1;i<edges.length;i++){
  let l=edges[i-1],r=edges[i],p=evalAt(l),q=evalAt(r);
  if(p===0)found.push(l);
  if(q===0)found.push(r);
  if(!(p*q<0))continue;
  for(let j=0;j<64;j++){
   const m=(l+r)/2,f=evalAt(m);
   if(f===0||l===m||r===m){l=r=m;break;}
   if(p*f<0)r=m;else {l=m;p=f;}
  }
  found.push((l+r)/2);
 }
 return found;
}

function principalDepths(section,bars,{fc,fy,Es},{alpha,beta,epscu},axis,depth,sign){
 const s=alpha*fc,k=Es*epscu,block=s*section.B*section.H/2;
 const marks=new Set([0,1/beta,Infinity]);
 const rows=bars.map(bar=>{
  const q=sign*bar[axis]/depth,t=.5-q;
  marks.add(t/beta);marks.add(t/(1+fy/k));
  if(k>fy)marks.add(t/(1-fy/k));
  return {q,t,A:bar.area,V:bar.physicalArea??bar.area};
 });
 const edges=[...marks].sort((a,b)=>a-b),values=new Set();
 for(let i=1;i<edges.length;i++){
  const lo=edges[i-1],hi=edges[i],x=hi===Infinity?2*lo:(lo+hi)/2;
  // Concrete moment in units of D times MN. The whole block has zero moment.
  const a=x<1/beta?block*beta*beta:0,b=x<1/beta?-block*beta:0;
  let c=0,d=0;
  for(const {q,t,A,V} of rows){
   const stress=k*(t/x-1);
   if(stress>=fy)c+=q*A*fy;
   else if(stress<=-fy)c-=q*A*fy;
   else {c-=q*A*k;d+=q*A*k*t;}
   if(t<=beta*x)c+=q*s*V;
  }
  for(const v of roots(a,b,c,d,lo,hi))if(v>0)values.add(v*depth);
 }
 return values;
}

// Return the smallest verified on-axis intercept. All candidates must
// satisfy BOTH moment equations on the original, unrestricted stress law.
function intercept(section,bars,material,law,compression,transform){
 const principalAxis=principal(section,bars);
 if(!principalAxis||law.kind)return null;
 const {depth,axis}=principalAxis;
 let best=null,count=0;
 for(const sign of [1,-1]){
  const theta=axis==='y'?(sign>0?0:Math.PI):sign*Math.PI/2;
  for(const c of principalDepths(section,bars,material,law,axis,depth,sign)){
   const r=transform(sectionStressBlockResponse(section,bars,material,law,theta,c));
   const residual=Math.hypot(r.My,r.Mz),load=compression?-r.N:r.N;
   if(!(load>0&&Number.isFinite(load)&&residual<=1e-10*Math.max(1,load*depth)))continue;
   count++;
   if(!best||load<best.load)best={load,N:r.N,My:r.My,Mz:r.Mz,phi:r.phi,c,theta,residual};
  }
 }
 return best?{...best,count}:null;
}

const contexts=new WeakMap();
export function axialEquilibrium(section,bars,material,law,compression,transform,context){
 if(centred(bars,'y',section.H,compression)&&centred(bars,'z',section.B,compression))
  return {centred:true};
 const calc=()=>({centred:false,intercept:intercept(section,bars,material,law,compression,transform)});
 if(!context)return calc();
 if(!contexts.has(context))contexts.set(context,new Map());
 const cache=contexts.get(context);
 const key=JSON.stringify([section.B,section.H,material.fc,material.fy,material.Es,compression,
  bars.map(b=>[b.y,b.z,b.area,b.physicalArea??b.area])]);
 if(!cache.has(key)){
  if(cache.size>=32)cache.delete(cache.keys().next().value);
  cache.set(key,calc());
 }
 return cache.get(key);
}

// At full tensile yield the moment is fixed. A deficit dT can change My
// by at most dT*B/2 and Mz by dT*H/2, since all the missing tensile forces
// and the concrete compression act within the section. Require the displaced
// concrete term at a compressed bar to be bounded by its full tensile force.
export function outsideTensileBound({B,H},bars,{fc,fy},law,{N,My,Mz}){
 if(N<=0||law.kind)return false;
 let max=0,y=0,z=0;
 for(const b of bars){
  if(law.alpha*fc*(b.physicalArea??b.area)>fy*b.area)return false;
  const T=.85*fy*b.area*1000;
  max+=T;y-=T*b.z;z+=T*b.y;
 }
 return Math.max(2*Math.abs(My-y)/B,2*Math.abs(Mz-z)/H)>max-N+1e-7*Math.max(1,max);
}
