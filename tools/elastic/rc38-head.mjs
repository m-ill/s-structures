// Optional geometric study only. Dimensions are in mm, axes [longitudinal,y,z].
// No credit for product qualification, fabrication, or structural design.
const {max,min,PI,abs,hypot}=Math;
const need=x=>{if(!x)throw Error('RC38_HEAD_GEOMETRY')};

import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
const core=337.8;
const add=(p,q,k=1)=>p.map((v,i)=>v+k*q[i]),sc=(p,k)=>p.map(v=>k*v);
function flex(start,t,n,span,dx){
 const R=(span*span+dx*dx)/(4*dx),th=2*Math.atan(dx/span),C=Math.cos(th),S=Math.sin(th);
 need(R>3.5*22.2);
 const end=add(add(start,t,span),n,dx);
 return [{kind:'arc',center:add(start,n,R),u:sc(n,-1),v:t,sweep:th,radius:R},
  {kind:'arc',center:add(end,n,-R),u:add(sc(n,C),t,-S),v:add(sc(t,C),n,S),sweep:th,radius:R}];
}
export function headShift38(floor){need([1,2,3].includes(floor));const edge=[0,.5,4,4.75][floor];return {moveX:[-10.25,-5.125,0,0,5.125,10.25],moveY:[edge,10.25,0,0,-10.25,-edge]}}
export function headHoop38(f,k,floor,span=60,edge=142){
 need((span===60||span===80)&&edge===142||span===76&&edge===124);
 need(f?.diameter===22.2&&f.primitives?.length===15&&Number.isInteger(k)&&k>=0&&k<6);
 const {moveX,moveY}=headShift38(floor);
 const body=[];
 for(const [i,t]of f.primitives.entries()){
  if(![4,6,8,10].includes(i)){body.push(t);continue;}
  need(t.kind==='line'&&abs(t.start[0])+abs(t.end[0])<1e-9);
  const dir=t.startTangent,u=Math.abs(dir[1])>.99?1:2;
  need(min(abs(t.start[u]),abs(t.end[u]))>=edge&&t.start[u]*t.end[u]<0);
  const dx=(u===1?moveY:moveX)[k];
  if(!dx){body.push(t);continue;}
  const delta=abs(dx),n=[Math.sign(dx),0,0];
  const start=add(t.start,dir,abs(t.start[u])-edge),a=add(add(start,dir,span),n,delta);
  const end=add(t.end,dir,edge-abs(t.end[u])),b=add(add(end,dir,-span),n,delta);
  body.push({kind:'line',start:t.start,end:start},...flex(start,dir,n,span,delta),
   {kind:'line',start:a,end:b},...flex(b,dir,sc(n,-1),span,delta),{kind:'line',start:end,end:t.end});
 }
 const path=bentBarPath3d(body,{maxAngle:PI/36});
 need(path.status==='OK');
 const units={length:'mm'};
 return {...path,units,reportSummary:{...path.reportSummary,units},diameter:22.2};
}

export function headColumn38(floor,lengthMm){
 const [n,start,end]=[[32,35,35],[22,35,30.25],[22,30.25,29.25]][floor-1]??[];
 const s=(lengthMm-start-end)/(n-1);
 need(Number.isFinite(s)&&s>=99.6&&s<=104);
 return {n,s,start,end,levels:Array.from({length:n},(_,i)=>start+i*s)};
}

const norm=(a,b)=>hypot(...a.map((v,i)=>v-b[i]));

export function headSolid38(bar,key){
 need([key.width,key.height,key.length].every(v=>Number.isFinite(v)&&v>0)&&(!key.cyl||key.height===key.width));
 need(/^B[XY]/.test(bar.id)&&abs(bar.path.diameter-15.9)<1e-6&&bar.seg.length===2);
 const axis=bar.id.startsWith('BX')?1:2,other=3-axis;
 const q=bar.seg.find(p=>abs(abs(p[axis])-core)<1e-6);
 need(q);
 const sign=Math.sign(q[axis]),center=q.slice(),front=key.back===true?core-key.length:core;
 center[axis]=sign*(front+key.length/2);
 const half=[key.height/2,key.width/2,key.width/2];half[axis]=key.length/2;
 const lo=add(center,half,-1),hi=add(center,half);
 const point=p=>{
  const d=max(0,abs(p[axis]-center[axis])-key.length/2);
  const r=abs(p[0]-center[0]),z=abs(p[other]-center[other]);
  return key.cyl?hypot(d,max(0,hypot(r,z)-key.height/2)):hypot(d,max(0,r-key.height/2),max(0,z-key.width/2));
 };
 return {lo,hi,front,point,center,id:bar.id,axis,sign};
}
export function headBoxGap38(a,b){return hypot(...a.lo.map((v,i)=>max(0,v-b.hi[i],b.lo[i]-a.hi[i])))}
// A signed AABB gap screens distant chords. Distance to the finite solid
// is convex on each remaining segment. The final search bracket length
// and the full sagitta are both subtracted. Units never leave mm.
export function headGap38(c,p,x=0,ceiling=Infinity){
 need(c&&typeof c.point==='function'&&p?.points?.length>=2&&p.segmentErrors.length===p.points.length-1&&p.diameter>0);
 need(Number.isFinite(x)&&(ceiling===Infinity||Number.isFinite(ceiling)));
 need(p.points.every(q=>q.length===3&&q.every(Number.isFinite))&&p.segmentErrors.every(e=>Number.isFinite(e)&&e>=0));
 let best={low:ceiling};
 for(let i=0;i<p.points.length-1;i++){
  const a=p.points[i],b=p.points[i+1],er=p.segmentErrors[i],rad=p.diameter/2;
  if(max(c.lo[0]-x-max(a[0],b[0]),min(a[0],b[0])+x-c.hi[0])>best.low+rad+er)continue;
  if(hypot(...a.map((v,k)=>{const w=k?0:x;return max(0,c.lo[k]-max(v,b[k])-w,min(v,b[k])+w-c.hi[k])}))>best.low+rad+er)continue;
  const at=t=>c.point([a[0]+x+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]);
  let l=0,r=1;
  for(let j=0;j<43;j++){
   const m=(2*l+r)/3,n=(l+2*r)/3;
   if(at(m)<=at(n))r=n;else l=m;
  }
  const d=at((l+r)/2),low=d-(r-l)*norm(a,b)/2-er-rad;
  if(low<best.low)best={low,high:d+er-rad,chord:i,primitive:p.primitiveIndices[i]};
 }
 return best;
}
export const headProducts38=Object.freeze([
 {id:'HRC555',cyl:true,width:36.1,height:36.1,length:7.87},
 {id:'EL16D16',cyl:true,width:38,height:38,length:24},
 {id:'HRC555-BACK',cyl:true,width:36.1,height:36.1,length:7.87,back:true},
 {id:'RECT',cyl:false,width:64,height:16.4,length:16}
].map(Object.freeze));
