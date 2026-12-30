import {tubeGeometry} from './steelTube.js';

const positive=v=>Number.isFinite(v)&&v>0;

// Without an explicit physical-member map, coincident collinear frame ends
// may be mesh nodes. A support restraining six DOFs does not establish a
// warping boundary. Do not shorten the buckling length at such a joint.
export function possibleContinuation(model,id) {
 const member=model.members.find(m=>m.id===id);
 if(!member||model.members.length<2)return [];
 const nodes=new Map(model.nodes.map(n=>[n.id,[n.x,n.y,n.z??0]]));
 const direction=(m,key)=>{
  const tail=nodes.get(key),tip=nodes.get(m.n1===key?m.n2:m.n1);
  if(!tip||!tail)return null;
  const d=tip.map((v,i)=>v-tail[i]),L=Math.hypot(...d);
  return L>0?d.map(v=>v/L):null;
 };
 const out=[];
 for(const key of [member.n1,member.n2]){
  const x=direction(member,key);
  if(!x)continue;
  for(const m of model.members){
   if(m.id===id||(m.type??'frame')!=='frame'||m.n1!==key&&m.n2!==key)continue;
   const y=direction(m,key);
   if(y&&Math.hypot(...y.map((v,k)=>v+x[k]))<=1e-7)out.push({node:key,member:m.id});
  }
 }
 return out;
}

// Supplemental stability limits for the project's elastic section screen.
// KDS 14 30 10:2024 4.4.3 and 4.6.2. Use the weaker axis Fe' and Cm=1
// as a project upper bound for the bending stress magnification. This is
// not a second-order frame solve or a general ASD code qualification.
function compression(p,section,spec,t,{ky,kz},fy,E) {
 if(![ky,kz].every(positive)){p.stabilityReview.push('effective-length');return;}
 const g=spec.shape==='H'?null:tubeGeometry(t);
 const ry=Math.min(1000*Math.sqrt(section.Iy/section.A),g?Math.sqrt(g.y.I/g.A):Infinity);
 const rz=Math.min(1000*Math.sqrt(section.Iz/section.A),g?Math.sqrt(g.z.I/g.A):Infinity);
 const klr=spec.length*1000*Math.max(ky/ry,kz/rz);
 const Cc=Math.PI*Math.sqrt(2*E/fy),s=klr/Cc;
 const FePrime=12*Math.PI**2*E/(23*klr**2);
 const Fc=s<=1?(1-s*s/2)*fy/(5/3+3*s/8-s**3/8):FePrime;
 if(![klr,Fc,FePrime].every(positive)){p.stabilityReview.push('compression');return;}
 const amplified=t.sigmaN<FePrime?1/(1-t.sigmaN/FePrime):null;
 // At/above Fe' the amplification is undefined. Retain the finite axial
 // failure and require a separate stability solution instead of clipping.
 if(amplified===null)p.stabilityReview.push('euler-limit');
 Object.assign(p,{ky,kz,klr,Cc,Fc,FePrime,amplified,Fa:Math.min(p.Fa,Fc,.60*fy)});
}

// For an H section use the lower stress limit for both bending components
// and the flange warping stress. 4.5.2.1, conservative Cb=1. Lb is in m.
function hLimits(p,{h,b,tw,tf},t,fy,Lb) {
 if(!positive(Lb)){p.stabilityReview.push('unbraced-length');return;}
 const root=Math.sqrt(fy),Af=b*tf,w=(h-2*tf)/tw,f=b/(2*tf);
 const Lc=Math.min(200*b/root,138000*Af/(h*fy))/1000;
 const kc=w>70?4.05/Math.sqrt(w):1;
 if(f>Math.min(p.compression?200:250,250*Math.sqrt(kc))/root||w>(p.compression?620:2550)/root)
  p.stabilityReview.push('plate-slenderness');
 if(f>171/root||w>1630/root)p.Fb=Math.min(p.Fb,.60*fy);
 Object.assign(p,{Lb,Lc});
 if(Lb>=Lc){
  const webArea=tw*(h-2*tf)/6;
  const rT=Math.sqrt((Af*b**2+webArea*tw**2)/(12*(Af+webArea)));
  const sl2=(Lb*1000/rT)**2;
  const f89=sl2<3510000/fy?(2/3-fy*sl2/10530000)*fy:1170000/sl2;
  const f10=83000*Af/(Lb*1000*h);
  const FbLTB=Math.min(.60*fy,Math.max(f89,f10));
  Object.assign(p,{rT,Cb:1,FbLTB,Fb:Math.min(p.Fb,FbLTB)});
 }
 if(t.sigmaW>1e-8&&(p.compression||Lb>=Lc))p.stabilityReview.push('warping-stability');
}

export function serviceLimits(spec,section,material,keys,t,N) {
 const fy=material.Fy/1000,E=material.E/1000;
 const p={Fa:material.fa/1000,Fb:material.fb/1000,Fv:material.fs/1000,
  compression:N<0,amplified:1,stabilityReview:[]};
 if(![fy,E,p.Fa,p.Fb,p.Fv].every(positive))return null;
 if(p.compression)compression(p,section,spec,t,keys,fy,E);
 if(spec.shape==='H')hLimits(p,spec,t,fy,keys.Lb);
 else if(p.compression||t.sigmaM>0){
  const {b,h,designThickness:wall,shape,fabrication}=t;
  const slender=shape==='PIPE'?h/wall>23000/fy:
   Math.max(h,b)/wall-(fabrication==='built-up'?2:3)>620/Math.sqrt(fy);
  if(slender)p.stabilityReview.push('plate-slenderness');
  if(shape==='BOX') {
   const compact=Math.max(h,b)/wall-(fabrication==='built-up'?2:3)<=500/Math.sqrt(fy);
   if(!positive(keys.Lb))p.stabilityReview.push('unbraced-length');
   if(!compact||keys.continues||Math.max(h/b,b/h)>6||keys.Lb*1000>8300*Math.min(h,b)/fy)
    p.Fb=Math.min(p.Fb,.60*fy);
  }
 }
 return [p.Fa,p.Fb,p.Fv].every(positive)?p:null;
}
