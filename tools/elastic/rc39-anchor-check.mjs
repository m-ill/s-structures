// Stand-alone geometry regression. Optionally test a real C39 Book and its
// native linear/direct/sway comparator from the same run. No file writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {selfGap39} from '../../src/design/rc39/self.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {contacts38} from '../../src/design/rc31/rc38Contacts.js';
import {filletBarPath3d} from '../../src/design/rc/filletBarPath3d.js';
import {bars39,beamPaths39,beamAudit39,checkEnd39,jointBeams39,jointAudit39} from '../../src/design/rc39/anchor.js';
import {anchorAudit39,beamDemands39} from '../../src/design/rc39/anchorAudit.js';

import {detail39 as opt,dims39 as sizes} from '../../src/design/rc39/model.js';
const [dir,...extra]=process.argv.slice(2);
assert(!extra.length);
const g=80/3;
// Independent projection. Close the last corner after 90° of its
// 135° bend, omitting the redundant return, both tails and closure lap.
// The signed sector correction works in any orientation of an arc.
const eq=(a,b,tol=1e-7)=>assert(Math.abs(a-b)<=tol,a+' versus '+b);
const det=(a,b)=>a[1]*b[2]-a[2]*b[1];
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
function projection(h,limits,rolled,extension){
 const p=h.primitives;
 let area=0,perimeterBound=0;
 for(let i=1;i<p.length;i++){
  eq(dist(p[i-1].end,p[i].start),0);
  eq(dist(p[i-1].endTangent,p[i].startTangent),0);
 }
 eq(p[0].length,extension);eq(p.at(-1).length,extension);
 eq(dist(p[1].center,p.at(-2).center),11);
 for(const c of p.slice(2,-1)){
  if(c.kind==='line'){
   area+=det(c.start,c.end);
   perimeterBound+=dist(c.start.slice(1),c.end.slice(1));
   continue;
  }
  const {start,center,radius:r,u,v}=c;
  const t=c===p.at(-2)?Math.PI/2:c.sweep;
  const end=center.map((x,i)=>x+r*(u[i]*Math.cos(t)+v[i]*Math.sin(t)));
  if(c===p.at(-2))eq(dist(end.slice(1),p[2].start.slice(1)),0);
  else eq(dist(end,c.end),0);
  area+=det(start,end)+r*r*det(u,v)*(t-Math.sin(t));
  if(Math.abs(u[2])+Math.abs(v[2])<1e-9){
   // A conventional closure rolls only axially, monotone in y.
   assert(c.startTangent[1]>0&&c.endTangent[1]>0&&Math.abs(t)<Math.PI/2);
   perimeterBound+=Math.abs(start[1]-end[1]);
  }else perimeterBound+=r*Math.abs(t);
 }
 area=Math.abs(area)/2;
 if(rolled){
  assert.equal(p.length,17);
  const theta=Math.acos(1-3.2/(40+33.355)),beta=Math.acos(1-Math.hypot(3.2,11)/80);
  for(const k of [3,7,9]){eq(p[k].radius,33.355);eq(p[k].sweep,Math.PI/2+theta)}
  for(const k of [4,6,10]){eq(p[k].radius,40);eq(p[k].sweep,theta)}
  for(const k of [12,13]){eq(p[k].radius,40);eq(p[k].sweep,beta)}
  eq(p[14].length,10);eq(area,84416.64872658);eq(perimeterBound,1433.45290386);
  eq(limits.Aoh,83792.0003383);eq(limits.ph,1467.01216777);
  assert(area>=limits.Aoh&&perimeterBound<=limits.ph);
 }else{eq(area,limits.Aoh);eq(perimeterBound,limits.ph)}
}

// Every 90° CT tail bears on its side leg for the entire straight.
// Test the neighbouring R40 arc independently of a CT-to-CT comparison.
function tailBearing(h,ct,off,rolled,cut){
 const legs=h.primitives.filter(p=>p.kind==='line'&&Math.abs(p.start[1]-p.end[1])>100);
 const tail=ct.primitives[1].sweep**2<4?ct.primitives[0]:ct.primitives.at(-1);
 eq(tail.length,57.7+cut*.3);assert(tail.length>=6*9.53);
 const leg=legs.find(p=>Math.sign(p.start[2])===Math.sign(tail.start[2]));
 for(const point of [tail.start,tail.end]){
  eq(Math.abs(point[0]+off-leg.start[0]),9.53);eq(point[2],leg.start[2]);
  assert((point[1]-leg.start[1])*(point[1]-leg.end[1])<0);
 }
 if(rolled){
  const end=Math.max(Math.abs(tail.start[1]),Math.abs(tail.end[1]));
  const rise=Math.abs(leg.start[1])-end;
  eq(rise+tail.length,97.3694314442);
  const gap=travel=>Math.hypot(9.53,rise-2*travel)-9.53;
  assert(gap(2)>g&&gap(4)<g);
  if(cut===1)eq(gap(5),21.3469234762);
 }
}


// Independent centreline self-distance, with no production chord mesh.
// Compare intervals on the actual lines and circular arcs. The tangent
// projection of any chord of length along the bar Δ <= πR is at least
// 2R sin(Δ/(2R)) for curvature <= 1/R (project on the midpoint tangent).
// Below Δ=12 two normal disks of radius 5.265 cannot meet: the centre
// separation along the first tangent is >= Δ cos(12/R), while transverse
// motion of the second disk projects at most 5.265 Δ/R onto that axis.
function selfDistance(parts,hoop=true){
 const {abs,ceil,cos,sin,PI,max,min}=Math,R=23.825,eps=.0001;
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const mix=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
 const at=(p,t)=>p.kind==='line'?mix(p.start,p.end,t):p.center.map((v,k)=>
  v+p.radius*(p.u[k]*cos(t*p.sweep)+p.v[k]*sin(t*p.sweep)));
 const intervals=[];
 const section=(p,i,start,lo,hi)=>{
  const A=at(p,lo),B=at(p,hi),L=p.length*(hi-lo);
  const e=p.kind==='line'?0:p.radius*(1-cos(p.sweep*(hi-lo)/2));
  return {p,i,start,lo,hi,A,B,L,e,m:mix(A,B,.5)};
 };
 let sum=0;
 for(const [i,p]of parts.entries()){
  if(i)eq(dist(parts[i-1].endTangent,p.startTangent),0);
  if(p.kind==='line')eq(dist(p.start,p.end),p.length);
  else{
   assert(p.radius>=R-1e-9&&abs(p.sweep)<=PI);
   eq(dot(p.u,p.u),1);eq(dot(p.v,p.v),1);eq(dot(p.u,p.v),0);
   eq(p.length,p.radius*abs(p.sweep));eq(dist(at(p,0),p.start),0);eq(dist(at(p,1),p.end),0);
  }
  // A circular arc <= π is inside the ball on its chord as diameter.
  const n=ceil(p.length/20);
  for(let j=0;j<n;j++)intervals.push(section(p,i,sum,j/n,(j+1)/n));
  sum+=p.length;
 }
 assert(parts[0].length>=12);
 let upper=hoop?dist(at(parts[1],1/3),at(parts.at(-2),0)):12,pair;
 function check(a,b){
  const r=dist(a.m,b.m);
  if(r-(a.L+b.L)/2>=upper-eps)return;
  const trial=min(dist(a.A,b.A),dist(a.A,b.B),dist(a.B,b.A),dist(a.B,b.B));
  if(trial<upper){upper=trial;pair=[a.i,b.i]}
  // Bound projected distances with the full sagitta of both arcs.
  // Exact parallel-plane separation also covers the closure overlap.
  if(a.A[0]===a.B[0]&&b.A[0]===b.B[0]&&
    [a,b].every(s=>s.p.kind==='line'||s.p.u[0]===0&&s.p.v[0]===0)&&
    abs(a.A[0]-b.A[0])>=upper-eps)return;
  if(r>0){
   const u=a.m.map((x,i)=>(x-b.m[i])/r);
   if(min(dot(a.A,u),dot(a.B,u))-max(dot(b.A,u),dot(b.B,u))-a.e-b.e>=upper-eps)return;
  }
  if(a.L<b.L){check(b,a);return}
  const {p,i,start,lo,hi}=a,mid=(lo+hi)/2;
  check(section(p,i,start,lo,mid),b);check(section(p,i,start,mid,hi),b);
 }
 assert(cos(12/R)>5.265/R&&2*R*sin(6/R)>11);
 for(const [i,a]of intervals.entries())for(const b of intervals.slice(i+1)){
  const span=b.start+b.hi*b.p.length-a.start-a.lo*a.p.length;
  if(span<=PI*R)continue;
  assert(span-a.L-b.L>12);
  check(a,b);
 }
 assert(Number.isFinite(upper));
 return {lower:min(upper-eps,2*R*sin(6/R))-1e-8,upper:upper+1e-8,pair};
}

// Keep all other dimensions fixed and restore the original approach of
// the second hook. These fail despite passing the two-end-only check.
function oldReturn(hoop,rolled){
 const p=structuredClone(hoop.primitives);
 const line=(start,end)=>({kind:'line',start,end});
 if(rolled){
  const {center:[,y,z],radius}=p[1],r=55,q=Math.hypot(11,3.2),t=Math.acos(1-q/(2*r));
  const s=Math.sin(t),c=Math.cos(t),x=11/q,w=3.2/q,last=z+radius;
  const low=y-2*r*s;
  p.splice(11,4,line(p[11].start,[0,low,last-3.2]),
   {kind:'arc',center:[x*r,low,last-3.2+w*r],radius:r,u:[-x,0,-w],v:[0,1,0],sweep:t},
   {kind:'arc',center:[11-x*r,y,last-w*r],radius:r,u:[x*c,-s,w*c],v:[x*s,c,w*s],sweep:t});
 }else{
  const up=([x,y,z])=>[x,y+10,z];
  for(const j of [9,11])p[j].center=up(p[j].center);
  p[8].end=up(p[8].end);
  p[10]=line(up(p[10].start),up(p[10].end));
  p[12].start=up(p[12].start);
 }
 const q=bentBarPath3d(p);
 assert.equal(q.status,'OK');
 return {...q,diameter:9.53};
}

function rejectOld(hoop,bars,rolled){
 const old=oldReturn(hoop,rolled),interval=selfDistance(old.primitives);
 const physical=selfGap39(old);
 assert(contacts38(old,bars,{faces:true}).closure>1);
 assert(physical.upper<0&&interval.upper<9.53);
 assert(physical.low+9.53<=interval.lower&&physical.upper+9.53>=interval.upper);
 assert.deepEqual(interval.pair.sort((a,b)=>a-b),[1,rolled?13:10]);
 eq(interval.upper,rolled?8.60258224:8.614438,2e-6);
}

const lengths=[0,0,0];
let joints=0,hooks=0,through=0,straight=0;
for(const [i,[wx,hx,wy,hy]]of sizes.entries()){
 const floor=i+1;
 for(const [axis,B,H]of [['X',wx,hx],['Y',wy,hy]]){
  const a=beamAudit39(axis,opt.colB,B,H,floor);
  assert.equal(a.n,axis==='X'?62:42);
  assert(a.coverAt5>=40&&a.adjacent>=g&&a.internal-2*a.jig>=g&&a.supportAt2<150);
  assert(a.firstMax<=50&&a.local<81&&a.adjacent7<g);
  assert(a.unbound5<g&&a.closure>a.inspection.closureRelative);
  assert.equal(a.inspection.status,'NOT_CHECKED');
  eq(a.inspection.closureRelative,1);eq(a.inspection.closureOffset,11);
  const rolled=i===0&&axis==='X';
  if(rolled){
   eq(a.coverAt5,40.23086954);eq(a.internal-2*a.jig,26.92763951);
   eq(a.supportAt2,141.4);eq(a.cut[0],1698.24072682);eq(a.cut[1],326.04055621);
   assert(a.internal-8<g);
  }
  assert.equal(a.contacts,7*a.n);
  assert.equal(a.crossTies,3*a.n);
  for(const cut of [-1,0,1]){
   const {bars,hoops,ties}=beamPaths39(axis,opt.colB,B,H,floor,11,undefined,cut);
   const straight=80+cut*5;
   if(!cut)rejectOld(hoops[1],bars,rolled);
   for(let phase=0;phase<2;phase++){
    const h=contacts38(hoops[phase],bars,{faces:true});
    projection(hoops[phase],a.hoop,rolled,straight);
    for(const wire of [hoops[phase],...ties[phase]]){
     const outer=wire===hoops[phase];
     const {lower,upper}=selfDistance(wire.primitives,outer);
     eq(wire.diameter,9.53);assert(lower>wire.diameter+1);
     const tested=selfGap39(wire);
     assert(tested.low>1);
     if(outer){
      eq(upper,11);assert(lower>10.99989);
      assert(tested.low+9.53<=lower&&tested.upper+9.53>=upper);
     }
     lengths[cut+1]+=wire.centerlineLength*(axis==='X'?3:4)*a.n/2;
    }
    assert.equal(h.ids.length,10);
    eq(h.length,a.cut[0]+cut*10);
    for(const [k,p]of ties[phase].entries()){
     tailBearing(hoops[phase],p,a.offsets[k],rolled&&k===2,cut);
     const c=contacts38(p,bars,{ct:true});
     eq(c.length,a.cut[k+1]+cut*5.3);
     eq(c.tails[phase],straight);
     eq(c.bends[phase],135);eq(c.bends[1-phase],90);
    }
   }
  }
 }
 for(const x of [0,1])for(const y of [0,1,2]){
  const r=jointAudit39(x,y,{...opt,floor,panelH:hx,above:hx/2+opt.roofHead,below:3000});
  assert.equal(r.crossings.contacts,20);
  assert(r.crossings.at5>=g&&Math.abs(r.crossings.freeAt5+10)<1e-7);
  for(const t of r.records){
   assert(t.ratio<1);
   if(t.kind==='through'){through++;continue}
   assert(t.compressionRatio<1&&t.at25.ratio<1);
   if(t.kind==='hook'){hooks++;assert(t.tail-5>=12*t.d&&t.side>=70&&t.vertical>=70)}
   else straight++;
  }
  joints++;
 }
}
const volumes=lengths.map(L=>Math.PI*9.53**2/4*L/1e9);
for(const [i,L]of lengths.entries())eq(L,2840929.91302626+(i-1)*25.9*1062,1e-5);
console.log('RC39 D10 geometric volumes m3',volumes);
assert.deepEqual([joints,hooks,straight,through],[18,120,180,60]);
assert.throws(()=>bars39('X',0),/STOREY/);
assert.throws(()=>beamAudit39('X',900,250,693,1),/COVER_OR_GAP/);
assert.throws(()=>beamAudit39('Y',900,249,690,2),/COVER_OR_GAP/);
assert.throws(()=>jointBeams39(900,51.3,2,1,1),/GRID/);
const settings={...opt,floor:1,panelH:695,above:407.5,below:3000};
const modelPaths=jointBeams39(900,opt.cover,1,2,1),bar=modelPaths[0];
const alter=(shift,tail,radius,dir=1)=>{
 const [first,bend]=bar.primitives,start=first.start.slice();
 const corner=[start[0],bar.bounds.max[1]+shift,start[2]];
 const end=[corner[0],corner[1],corner[2]+dir*(tail+radius)];
 assert.equal(bend.kind,'arc');
 return {...bar,...filletBarPath3d([start,corner,end],radius)};
};
for(const shift of [-5,5])assert.throws(()=>checkEnd39(alter(shift,158,45),settings),/FAR_FACE/);
assert.throws(()=>checkEnd39(alter(0,158,45,-1),settings),/L90/);
assert.throws(()=>checkEnd39(alter(0,157,45),settings),/L90/);
assert.throws(()=>checkEnd39(alter(0,158,44),settings),/L90/);
assert.throws(()=>checkEnd39(bar,{...settings,below:340}),/END_COVER/);
assert.throws(()=>checkEnd39(modelPaths[2],{...settings,colB:700}),/ENCLOSURE/);
assert.throws(()=>beamPaths39('X',900,250,695,1,11,undefined,2),/TAIL_CASE/);
const first=beamPaths39('X',900,250,695,1,11,undefined,-1);
const altered=first.bars.map(b=>({...b,z:Math.sign(b.z)*60}));
assert.throws(()=>contacts38(first.hoops[1],altered,{faces:true}),/BEND_CONTACT|LONGITUDINAL_OVERLAP/);
for(const [p,flags]of [[first.hoops[1],{faces:true}],[first.ties[0][0],{ct:true}],[first.ties[1][0],{ct:true}]]){
 const edited=structuredClone(p),tail=edited.primitives[0];
 tail.length=tail.length<65?6*9.53-.1:74.9;
 assert.throws(()=>contacts38(edited,first.bars,flags),/HOOK/);
}
// Separation without a full 1 mm reserve must still fail the jig test.
const marginal=beamPaths39('X',900,250,695,1,10.2);
for(const h of marginal.hoops){
 const a=selfGap39(h),b=selfDistance(h.primitives);
 assert(a.low>0&&a.upper<1&&b.lower>9.53&&b.upper<10.53);
}
const loose=beamPaths39('X',900,250,695,1,9);
assert.throws(()=>contacts38(loose.hoops[0],loose.bars,{faces:true}),/CONTACT_CLEARANCE/);
// Independent 2-D exact check. A vertical D25 or D29 projects to a point.
// Evaluate the orthogonal foot on each finite line and the radial foot
// on a quarter circle. Include 5 mm of possible extra free tail.
function columnCheck(model){
 const {abs,hypot,min,max}=Math;
 const axisGap=(beam,[x,y],diameter)=>{
  const lengths=beam.primitives.map((p,i)=>{
   const v=p.kind==='arc'?p.center:p.start,dx=x-v[1],dy=y-v[2];
   const dot=q=>q[1]*dx+q[2]*dy;
   if(p.kind==='line'){
    const u=p.startTangent,t=max(0,min(p.length+(i===2?5:0),dot(u)));
    return hypot(dx-t*u[1],dy-t*u[2]);
   }
   assert.equal(p.sweep,Math.PI/2);
   const u=dot(p.u),w=dot(p.v);
   return min(hypot(u-p.radius,w),hypot(u,w-p.radius),
    u>=0&&w>=0?abs(hypot(u,w)-p.radius):Infinity);
  });
  return min(...lengths)-(diameter+beam.diameter)/2-10;
 };
 let pairs=0,least=Infinity,failed=0;
 for(const j of model.designDetails.connections){
  const [f,x,y]=j.nodeId.slice(1).split('').map(Number);
  const current=jointBeams39(900,opt.cover,x,y,f),rejected=jointBeams39(900,51.3,x,y,f);
  const bars=model.designDetails.reinforcement.find(r=>r.memberId===j.columnMemberId).bars;
  assert.equal(bars.length,16);
  assert.equal(bars.filter(b=>b.designation==='D29').length,4);
  for(const b of bars){
   const point=[b.y,b.z].map(t=>Math.round(t*1e4)/10);
   const corner=point.every(v=>abs(v)===326.6),diameter=b.diameter*1000;
   assert.equal(b.designation,corner?'D29':'D25');
   assert(abs(diameter-(corner?28.6:25.4))<1e-8);
   const trial=point.map(v=>Math.sign(v)*({0:0,154.5:156,326.6:327,249:258}[abs(v)]));
   assert(trial.every(Number.isFinite));
   for(const [i,p]of current.entries()){
    pairs++;
    least=min(least,axisGap(p,[b.y*1000,b.z*1000],diameter));
    if(axisGap(rejected[i],trial,diameter)<g)failed++;
   }
  }
 }
 assert.equal(pairs,5760);assert.equal(failed,120);
 assert(least>=g&&abs(least-26.85)<1e-7&&least-.5<g);
 console.log('RC39 axial comparison',{pairs,least,failedInRejectedCase:failed});
}


// Sloping equivalent block in a rectangular section. Force its
// centroid through the tensile steel centroid even after lateral offset.
// Check that all bars of this subset are yielded and tension controlled.
function flexure(model,native,result){
 const {demands}=beamDemands39(model,native);
 const stats={negative:0,positive:0,inflection:0};
 for(const t of result.details){
  const [axis,f,b,h]=t.key.split(','),B=+b,H=+h;
  const bars=bars39(axis,+f),L=axis==='X'?3.7:2.5,d=demands.get(t.id);
  let upper=0;
  const sum=(set,fn)=>set.reduce((a,r)=>a+fn(r),0);
  for(const sign of [1,-1]){
   const edge=sign>0?bars.slice(6):bars.slice(0,4);
   const depth=r=>H/2+sign*r.y;
   const z=Math.min(...bars.map(depth))+5/9;
   upper+=17*B*z*z+sum(bars,r=>r.area*Math.max(400*(z-depth(r)+5),500*(depth(r)+5-z)));
   const key=sign>0?'negative':'positive';
   const choices=sign>0?[bars.slice(4,6)]:[[bars[4]],[bars[5]]];
   for(const extra of choices){
    const set=[...edge,...extra],A=sum(set,r=>r.area);
    const avg=fn=>sum(set,r=>r.area*fn(r))/A;
    const a=400*A/(34*B),offset=Math.abs(avg(r=>r.z))+5;
    const neutral=a*(1+6*offset/B)/.8;
    assert(offset<B/6&&.0033*((Math.min(...set.map(depth))-13)/neutral-1)>=.005);
    const arm=avg(depth)-13-a/2*(1+12*(offset/B)**2);
    const capacity=.85*400*A*arm/1e6;
    assert(capacity>=result.beam.sections.find(s=>s.axis===axis&&s.floor===+f).bound.minimum);
    stats[key]=Math.max(stats[key],t[key].moment/capacity);
    if(sign<0){
     const shear=Math.max(d.maxV,upper/1e6/L+d.maxW*L/2);
     stats.inflection=Math.max(stats.inflection,t.span.ld*shear/(1000*capacity));
    }
   }
  }
 }
 assert(Math.max(...Object.values(stats))<=1);
 eq(stats.negative,.86987281);eq(stats.positive,.36164121);eq(stats.inflection,.67397826);
 console.log('RC39 lateral offset bounds',stats);
}

if(dir){
 const get=f=>readFileSync(join(dir,f),'utf8');
 const model=extractProductModel(get('test-book.json')),native=JSON.parse(get('native.json'));
 const result=anchorAudit39(model,native,opt);
 columnCheck(model);flexure(model,native,result);
 assert.equal(result.sourceHash,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
 assert.equal(result.counts.demandCases,6300);
 assert.equal(result.counts.contacts,7434);
 assert.equal(result.counts.crossings,360);
 assert.equal(result.ends.loose5.short,300);
 assert.equal(result.ends.loose5.beyond,300);
 assert.equal(result.ends.templateStatus,'NOT_CHECKED');
 assert.equal(result.fieldStatus,'NOT_CHECKED');
 assert.equal(result.nativeStraightIntegrity,'NG');
 assert.equal(result.beam.stock.pieces,150);
 assert.equal(result.beam.stock.changes,3141);
 assert.equal(result.beam.extra2.status,'NG');
 assert.equal(result.companionSchedule,'OK');
 assert.equal(result.designTransferAllowed,false);
 assert.throws(()=>beamDemands39(model,{...native,sourceHash:''}),/SOURCE/);
 const one=Object.values(native.cases)[0];
 one.sway.ends.BX10[0]=.1;
 assert.throws(()=>beamDemands39(model,native),/UNIAXIAL_SCOPE/);
 delete one.sway.ends.BX10;
 assert.throws(()=>beamDemands39(model,native),/ACTIONS/);
}
console.log('RC39 beam anchorage', {joints,hooks,straight,through,book:!!dir});
