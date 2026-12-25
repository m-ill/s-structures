// Test-only reference for the 40 MPa RC35 rectangles. Integrate strips in
// a compressed corner. Enumerate the bar sets over a full turn. Only after
// solving do we evaluate the unmodified app response.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sectionStressBlockResponse,sectionCapacityAtAxial,createAxialCapacityCurve} from '../../src/design/rc/providedSection.js';
import {evaluateKdsSection,kdsStrengthPhi,kdsStressBlock} from '../../src/design/rc/kdsStrength.js';
const {abs,cos,sin,atan2,hypot,PI,min,max}=Math;
const maskCache=new Map(),law={alpha:.85,beta:.8,epscu:.0033};
const near=(x,y,t)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<t,
 'Expected '+x+' within '+t+' of '+y);

// The only possible occupied sets are prefixes in the projected bar order.
// Order changes at pairwise equal projections. Both neighbouring orders
// include the entire tied group as a prefix when a cut meets a group.
function allMasks(bars) {
 const events=[0,2*PI];
 for(let i=0;i<bars.length;i++)for(let j=i+1;j<bars.length;j++){
  const t=atan2(bars[i].y-bars[j].y,bars[j].z-bars[i].z);
  const a=t>=0?t:t+PI;events.push(a,a+PI);
 }
 events.sort((a,b)=>a-b);
 const masks=new Set([0]);
 for(let i=1;i<events.length;i++){
  const a=(events[i]+events[i-1])/2;
  const order=bars.map(({y,z},i)=>[i,y*cos(a)+z*sin(a)]).sort((a,b)=>b[1]-a[1]);
  let mask=0;
  for(const [n]of order)masks.add(mask|=1<<n);
 }
 return [...masks];
}

// Direct integration of a full strip and a trapezoid from the compressed
// corner. Integrate perpendicular to the larger component of the normal.
function block(H,B,ny,nz,a){
 const swap=abs(ny)>abs(nz),u=abs(swap?nz:ny),v=abs(swap?ny:nz);
 const w=swap?B:H,h=swap?H:B;
 const full=clamp(u?(a-v*h)/u:a>=v*h?w:0,0,w);
 const end=clamp(u?a/u:w,0,w),L=end-full;
 const A=clamp((a-u*full)/v,0,h),C=clamp((a-u*end)/v,0,h);
 const part=L*(A+C)/2,area=h*full+part;
 const Qx=h*full*full/2+full*part+L*L*(A+2*C)/6;
 const Qy=h*h*full/2+L*(A*A+A*C+C*C)/6;
 const Y=Math.sign(ny)*(H*area/2-(swap?Qy:Qx));
 const Z=Math.sign(nz)*(B*area/2-(swap?Qx:Qy));
 return [-34000*area,34000*Z,-34000*Y];
}
function clamp(x,lo,hi){return max(lo,min(hi,x));}
export function independent({N,My,Mz},{geometry:g,bars,mat},wide=false){
 const {H,B}=g;
 const M=hypot(My,Mz),seed=atan2(My,-Mz);
 assert.ok(M>1e-9&&[10,12,16].includes(bars.length)&&mat.fc===40&&mat.fy===400&&mat.Es===200000);
 function evaluate(t,c,mask){
  const y=cos(t),z=sin(t),edge=(abs(y)*H+abs(z)*B)/2,cut=edge-.8*c;
  let [P,U,V]=block(H,B,y,z,.8*c),actual=0,gap=Infinity,et=-Infinity;
  for(let i=0;i<bars.length;i++){
   const b=bars[i],q=y*b.y+z*b.z,eps=.0033*((edge-q)/c-1);
   if(q>=cut)actual|=1<<i;
   et=max(et,eps);gap=min(gap,abs(q-cut));
   const stress=clamp(200000*eps,-400,400);
   const force=1000*(stress*b.area+((mask>>i)&1)*34*(b.physicalArea??b.area));
   P+=force;U-=force*b.z;V+=force*b.y;
  }
  const phi=et>=.005?.85:et<=.002?.65:.65+.2*(et-.002)/.003;
  return {t,c,actual,gap,et,p:P*phi-N,f:(U*Mz-V*My)*phi/M,dot:(U*My+V*Mz)*phi/M};
 }
 function newton(mask,t,c){
  for(let j=0;j<20;j++){
   const r=evaluate(t,c,mask);
   if(abs(r.p)<1e-9&&abs(r.f)<1e-10)return r;
   const dt=1e-7,dc=1e-8,u=evaluate(t+dt,c,mask),v=evaluate(t,c+dc,mask);
   const x=(u.p-r.p)/dt,y=(u.f-r.f)/dt,h=(v.p-r.p)/dc,k=(v.f-r.f)/dc;
   const det=x*k-h*y;
   if(!Number.isFinite(det)||abs(det)<1e-8)return null;
   t-=(k*r.p-h*r.f)/det;c-=(x*r.f-y*r.p)/det;
   if(!Number.isFinite(c)||c<.003||c>1)return null;
  }
  return null;
 }
 const roots=[],key=JSON.stringify(bars.map(({y,z})=>[y,z]));
 if(!maskCache.has(key))maskCache.set(key,allMasks(bars));
 const masks=maskCache.get(key);
 if(bars.length===16)assert.equal(masks.length,234);

 // Initial depths come from the continuous case without concrete
 // displacement. No historical capacity, response or bar mask is a seed.
 const starts=[seed,seed-.12,seed+.12];
 if(wide)for(let i=0;i<24;i++)starts.push(i*PI/12);
 for(const theta of starts){
  let lo=.003,hi=1;
  for(let j=0;j<40;j++){
   const c=(lo+hi)/2;
   if(evaluate(theta,c,0).p>0)lo=c;else hi=c;
  }
  const start=(lo+hi)/2;
  for(const mask of masks){
   const r=newton(mask,theta,start);
   if(!r||r.dot<=0||r.actual!==mask)continue;
   if(roots.some(v=>v.mask===mask&&abs(atan2(sin(v.t-r.t),cos(v.t-r.t)))<1e-8&&abs(v.c-r.c)<1e-8))continue;
   // No fixed mask on the application side. Require identical branches,
   // tensile strain range and force vector at the recovered physical point.
   const raw=sectionStressBlockResponse(g,bars,mat,law,r.t,r.c);
   assert.ok(max(...raw.steel.map(b=>b.strain))>=.005&&r.et>=.005&&r.gap>1e-11);
   const p=raw.N*.85-N,dot=(raw.My*My+raw.Mz*Mz)*.85/M,f=(raw.My*Mz-raw.Mz*My)*.85/M;
   near(dot,r.dot,1e-8);near(p,0,1e-8);near(f,0,1e-8);
   roots.push({mask,t:r.t,c:r.c,capacity:r.dot,axial:abs(p),sine:abs(f/dot),gap:r.gap});
  }
 }
 return roots.sort((a,b)=>a.capacity-b.capacity);
}
export function auditPaths(row,model,section,minimum,stats,wide=true){
 const {N,My,Mz,memberId}=row,{geometry:g,bars,mat}=section;
 const demand={N,My,Mz,signConvention:'rc-section'},dir={My,Mz},M=hypot(My,Mz);
 assert.deepEqual(kdsStressBlock(mat.fc),law);
 const transform=r=>{
  const et=max(...r.steel.map(b=>b.strain)),phi=kdsStrengthPhi(et,mat.fy,mat.Es);
  return {...r,N:r.N*phi,My:r.My*phi,Mz:r.Mz*phi,phi,et};
 };
 const id=memberId+'|'+N;
 if(!model.curves.has(id))model.curves.set(id,createAxialCapacityCurve(g,bars,mat,law,N,transform));
 const paths={
  createAxialCapacityCurve:model.curves.get(id)(dir),
  createKdsSectionEvaluator:model.evaluate(g,bars,mat,demand)};
 if(wide){
  paths.sectionCapacityAtAxial=sectionCapacityAtAxial(g,bars,mat,law,N,dir,transform);
  paths.evaluateKdsSection=evaluateKdsSection(g,bars,mat,demand);
 }
 for(const [name,r]of Object.entries(paths)){
  assert.equal(r.designTransferAllowed,false,name);
  assert.ok(r.ok===true||r.status==='OK',name+' '+r.reason);
  const q=r.equilibrium??r,norm=hypot(q.My,q.Mz),diff=abs(r.capacity-minimum);
  const sine=abs(q.My*Mz-q.Mz*My)/(M*norm),axial=abs(q.N-N)/max(1,abs(N));
  assert.ok(q.My*My+q.Mz*Mz>0&&sine<1e-7&&axial<=1e-7,name+' equilibrium');
  assert.ok(diff<1e-6,name+' missed the verified minimum');
  assert.equal(r.rayRecovery?.verified??1,row.rootCount??1,name+' equilibrium count');
  near(r.capacity,norm,1e-8);near(r.ratio,M/r.capacity,1e-12);near(r.phi,.85,1e-12);
  stats.comparisons++;
  if('maxRatio' in stats)stats.maxRatio=max(stats.maxRatio,r.ratio);
  stats.maxCapacityDifference=max(stats.maxCapacityDifference,diff);
  stats.maxSin=max(stats.maxSin,sine);
  stats.maxRelativeAxial=max(stats.maxRelativeAxial,axial);
 }
 return paths.createKdsSectionEvaluator;
}

// This parser accepts only the unquoted numeric/string format emitted by
// rc35-interval-audit.mjs trace. Its first 12 fields are in section signs.
const header='trial,method,comboId,offset,memberId,axis,interval,x_m,station,N_kN,My_section_kNm,Mz_section_kNm,initiallyBalanced,verified,initial_kNm,selected_kNm,largest_kNm,ratio,normalizedAxialError,absoluteSine';
export function readTrace(path){
 const raw=readFileSync(path,'utf8').replace(/^\ufeff/,'');
 assert.ok(path.endsWith('.csv'));
 const [head,...lines]=raw.trimEnd().split(/\r?\n/);
 assert.equal(head,header,'RC35 trace fields');
 const rows=[],observed=[];
 for(const line of lines){
  const data=line.split(',');
  assert.equal(data.length,20);
  for(const i of [3,6,7,9,10,11,13,14,15,16,17,18,19]){
   const v=Number(data[i]);
   assert.ok(Number.isFinite(v)&&String(v)===data[i],'noncanonical numeric field');
   data[i]=v;
  }
  assert.ok(['true','false'].includes(data[12]));
  data[12]=data[12]==='true';
  rows.push(data.slice(0,12));observed.push(data.slice(12));
 }
 return {rows,observed};
}
