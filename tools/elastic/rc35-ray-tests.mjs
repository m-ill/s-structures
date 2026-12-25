// Run from the repository root with node --no-maglev tools/elastic/rc35-ray-tests.mjs.
// Units: m, MPa, kN, kN m. All loads use the RC section convention.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {evaluateKdsSection,createKdsSectionEvaluator,kdsStressBlock}=
 await import(pathToFileURL('src/design/rc/kdsStrength.js'));
const {sectionCapacityAtAxial,sectionStressBlockResponse}=
 await import(pathToFileURL('src/design/rc/providedSection.js'));
const {abs,cos,sin,PI,hypot,min,max}=Math;
const near=(a,b,tol=2e-4)=>assert.ok(Number.isFinite(a)&&abs(a-b)<=tol,`${a} vs ${b} (tol ${tol})`);
const section={B:.48,H:.60},material={fc:40,fy:400,Es:200000};
const bars=[[-.24,-.18],[-.24,0],[-.24,.18],[0,-.18],[0,.18],[.24,-.18],[.24,.002],[.24,.18]]
 .map(([y,z])=>({y,z,area:.0009566}));
const variants=[
 [section,bars,d=>d],
 [{B:section.H,H:section.B},bars.map(b=>({...b,y:-b.z,z:b.y})),d=>({N:d.N,My:-d.Mz,Mz:d.My})],
 [section,bars.slice().reverse(),d=>d]
];
const demand=(deg,m=10)=>({N:-300,My:m*cos(deg*2*PI/360),Mz:m*sin(deg*2*PI/360)});

// Independent check for these two small angular windows only. The rectangular
// stress block is triangular here. Its two legs and centroid are analytic.
// Check both sides of the crossing at the middle bar on the +z face.
// Solve by nested bisections, without the production polygon or ray solver.
function witnesses(d){
 const sign=d.Mz>0?-1:1,corner=sign<0?2:7,center=sign<0?2.078:1.064;
 function state(t,c,middle){
  const y=cos(t),z=sin(t),a=.8*c/abs(y),b=.8*c/z;
  assert.ok(a>0&&a<section.H&&b>0&&b<section.B);
  let N=-.85*40*1000*a*b/2,My=-N*(section.B/2-b/3),Mz=N*sign*(section.H/2-a/3);
  let et=-Infinity,consistent=true;
  for(let i=0;i<bars.length;i++){
   const bar=bars[i],distance=(sign*section.H/2-bar.y)*y+(section.B/2-bar.z)*z;
   const strain=.0033*(distance/c-1),inBlock=i===corner||(i===4&&middle);
   if((distance<=.8*c)!==inBlock)consistent=false;
   et=max(et,strain);
   const force=(max(-400,min(400,200000*strain))+(inBlock?34:0))*bar.area*1000;
   N+=force;My-=force*bar.z;Mz+=force*bar.y;
  }
  const phi=.65+.2*max(0,min(1,(et-.002)/.003));
  return {N:phi*N,My:phi*My,Mz:phi*Mz,et,consistent};
 }
 function bisect(lo,hi,at,residual){
  let left=residual(at(lo));
  assert.ok(left*residual(at(hi))<0,'root outside fixture bracket');
  for(let j=0;j<40;j++){
   const mid=(lo+hi)/2,r=residual(at(mid));
   if(r===0)return at(mid);
   if(left*r<0)hi=mid;else{lo=mid;left=r;}
  }
  return at((lo+hi)/2);
 }
 return [true,false].map(middle=>{
  const axial=t=>bisect(.23,.26,c=>state(t,c,middle),r=>r.N-d.N);
  const cross=r=>r.My*d.Mz-r.Mz*d.My;
  const r=bisect(center-.025,center+.025,axial,cross);
  assert.ok(r.consistent&&r.My*d.My+r.Mz*d.Mz>0);
  near(r.N,d.N,1e-7);
  const capacity=hypot(r.My,r.Mz);
  near(cross(r)/(capacity*hypot(d.My,d.Mz)),0,1e-9);
  return {capacity,et:r.et};
 }).sort((a,b)=>a.capacity-b.capacity);
}

const cached=createKdsSectionEvaluator();
function run(d,status,repeat=false){
 const results=variants.map(([s,b,map])=>{
  const w=map(d),r=cached(s,b,material,w);
  if(repeat){
   assert.deepEqual(r,evaluateKdsSection(s,b,material,w));
   assert.deepEqual(r,cached(s,b,material,w));
  }
  assert.equal(r.status,status,JSON.stringify({w,status:r.status,reason:r.reason}));
  assert.equal(r.designTransferAllowed,false);
  if(status==='NOT_CHECKED'){
   assert.equal(r.ratio,null);
   assert.equal(r.reason,'SECTION_EQUILIBRIUM_FAILED');
   return r;
  }
  const {N,My,Mz}=r.equilibrium,m=hypot(My,Mz),load=hypot(w.My,w.Mz);
  near(N,w.N,1e-7*max(1,abs(w.N)));
  near((My*w.Mz-Mz*w.My)/(m*load),0,1e-7);
  assert.ok(My*w.My+Mz*w.Mz>0);
  near(r.capacity,m,1e-9);near(r.ratio,load/m,1e-10);
  return r;
 });
 if(status!=='NOT_CHECKED')for(const r of results)near(r.capacity,results[0].capacity);
 return results;
}

// At f0dc5bda each demand was marked OK. The third had a very small
// directional residual but picked the larger of two equilibria.
for(const [deg,load,lower,upper] of [
 [43,599,598.5648687362,599.5710024264],
 [317,599.7,599.2579446946,600.2618807765],
 [43.19,599.3,598.7971542333,599.8003637939]
]){
 for(const r of run(demand(deg,load),'NG',true)){
  assert.ok(r.ratio>1&&lower<load&&load<upper);
  near(r.capacity,lower,1e-6);near(r.rayRecovery.capacityMax,upper,1e-6);
 }
}
const edges=new Map();
for(const center of [43,317])for(let j=-25;j<=25;j++){
 const angle=center+j/100,roots=witnesses(demand(angle));
 assert.ok(roots[1].capacity>roots[0].capacity+.1);
 edges.set(angle,roots);
}
assert.equal(edges.size,102);
const angles=new Set([...Array(360).keys(),...edges.keys()]);
assert.equal(angles.size,460);
for(const angle of angles){
 const rows=run(demand(angle),'OK');
 if(!edges.has(angle))continue;
 const [lo,hi]=edges.get(angle);
 for(const r of rows){
  const q=r.rayRecovery;
  assert.equal(q?.verified,2,'two equilibria expected at '+angle);
  near(q.capacityMin,lo.capacity,1e-6);near(q.capacityMax,hi.capacity,1e-6);
  near(r.capacity,lo.capacity,1e-6);near(q.minTensionStrain,min(lo.et,hi.et),1e-9);
 }
}

// At theta=0 and c=.075 three bar centres share the cut. The exact contact
// uses the inclusive side. The minimum ray capacity comes from the other side.
const law=kdsStressBlock(40),cut=c=>sectionStressBlockResponse(section,bars,material,law,0,c);
const hit=cut(.075);
near(hit.N-cut(.075-1e-12).N,3*34*bars[0].area*1000,1e-6);
const contact={N:.85*hit.N,My:.85*hit.My,Mz:.85*hit.Mz};
near(contact.N,554.84566,1e-8);
for(const r of run(contact,'NG',true))near(r.capacity,516.23871477);

// Full steel tension has My=-.650488. A 1 kN deficit can shift My by
// at most .24 kN m. Only the negative My ray can reach equilibrium.
const nMax=.85*400*bars.length*bars[0].area*1000;
near(nMax,2601.952,1e-8);
assert.ok(-nMax*.002/bars.length+section.B/2<0);
run({N:2600.952,My:1,Mz:0},'NOT_CHECKED',true);
run({N:2600.952,My:-1,Mz:0},'NG',true);

// Inject a discontinuous transform solely to exercise the failure path.
// Its transverse moment changes sign but never vanishes.
const failed=sectionCapacityAtAxial(section,bars,material,law,-300,{My:1,Mz:0},
 r=>({...r,My:1,Mz:sin(r.theta-.2)>=0?1:-1}));
assert.equal(failed.ok,false);
assert.equal(failed.reason,'SECTION_MOMENT_EQUILIBRIUM_FAILED');
// Both signs of the projection are present across a jump. The order in
// which a bisection stops must not make it a valid zero or hide the jump.
for(const sign of [1,-1]){
 const failure=sectionCapacityAtAxial(section,bars,material,law,-300,{My:1,Mz:0},
  r=>({...r,My:sin(r.theta-.2)>=0?-sign:sign,Mz:sin(r.theta-.2)>=0?1:-1}));
 assert.equal(failure.ok,false);
 assert.equal(failure.reason,'SECTION_MOMENT_EQUILIBRIUM_FAILED');
}

// Only a footing with at most 100 bars on each face may exceed 100 bars
// total. The same coordinates with a different layout must be validated
// even when a curve has already been evaluated for that axial load.
for(const count of [51,100]){
 const footing={kind:'footing',B:5.7,H:.59},d={N:0,My:0,Mz:175};
 const layout=Array.from({length:2*count},(_,i)=>({
  face:i<count?'bottom':'top',area:.0001986,y:i<count?-.215:.215,z:-2.74+(i%count)*5.48/(count-1)
 }));
 const known=cached(footing,layout,material,d);
 assert.equal(known.status,'OK');
 assert.deepEqual(known,evaluateKdsSection(footing,layout,material,d));
 assert.equal(cached(footing,layout,material,{...d,Mz:350}).capacity,known.capacity);
 const invalid=[
  [{B:footing.B,H:footing.H},layout],
  [footing,layout.map((b,i)=>i?b:{...b,face:'wing'})],
  [footing,layout.map((b,i)=>i<101?{...b,face:'bottom'}:b)],
  [footing,layout.map((b,i)=>i<101?{...b,face:'top'}:b)]
 ];
 for(const [s,b]of invalid)for(const evaluate of [cached,evaluateKdsSection])for(const load of [d,
   {N:-10,My:0,Mz:0},{N:10,My:0,Mz:0},{N:-1e7,My:0,Mz:5}]){
  const result=evaluate(s,b,material,load);
  assert.equal(result.status,'NOT_CHECKED');
  assert.equal(result.reason,'SECTION_REINFORCEMENT_REQUIRED');
  assert.equal(result.ratio,null);
  assert.equal(result.designTransferAllowed,false);
 }
 assert.deepEqual(cached(footing,layout,material,d),known);
}
for(const evaluate of [cached,evaluateKdsSection])for(const load of [
 {N:-10,My:0,Mz:0},{N:10,My:0,Mz:0},{N:-1e7,My:0,Mz:1},demand(45)]){
 for(const [s,b,reason] of [
  [{B:-1,H:-1},bars,'SECTION_LAW_INPUT_INVALID'],
  [section,bars.map((b,i)=>i?b:{...b,y:1}),'SECTION_BAR_INVALID'],
  [section,bars.map((b,i)=>i?b:{...b,z:NaN}),'SECTION_BAR_INVALID'],
  [section,bars.map((b,i)=>i?b:{...b,physicalArea:b.area/2}),'SECTION_PHYSICAL_BAR_AREA_INVALID'],
  [section,bars.map((b,i)=>i===0?{...b,physicalArea:0}:i===1?{...b,physicalArea:2*b.area}:b),
   'SECTION_PHYSICAL_BAR_AREA_INVALID'],
  [section,[],'SECTION_REINFORCEMENT_REQUIRED'],
  [section,Array(201).fill(bars[0]),'SECTION_REINFORCEMENT_REQUIRED']
 ]){
  const r=evaluate(s,b,material,load);
  assert.equal(r.status,'NOT_CHECKED');
  assert.equal(r.reason,reason);
  assert.equal(r.ratio,null);
  assert.equal(r.designTransferAllowed,false);
 }
}
console.log('PASS RC35 section equilibrium: 460 directions x 3, 102 paired roots, 3 NG reversals, contact, failed rays, 102/200-bar cache and axial layout validation');
