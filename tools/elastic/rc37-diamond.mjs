// J37 conditional exclusion for a retained outer hoop and a diamond inside.
// Run at repository root with --check [--json]. No Book changes, KDS
// approval, fabrication acceptance, diagonal steel or shear credit.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const source=name=>import(pathToFileURL(resolve('src',name+'.js')));
const rc=name=>source('design/rc31/'+name);
const {trial37}=await rc('rc37Model');
const {jointDetails37,assertDetail37}=await rc('rc37Joints');
const {detailCages}=await rc('rc34DetailCage');
const {panelPaths36}=await rc('rc36TiePanels');
const {frameHash}=await rc('analysis');
const {stableHash}=await source('core/stableHash');

const args=process.argv.slice(2);
assert.deepEqual(args,args.includes('--json')?['--check','--json']:['--check']);
const m=trial37(), d=id=>m.designDetails.reinforcement.find(t=>t.memberId===id),bar=d('C100');
const built=detailCages({bodyFactor:3})(bar,{B:.675,H:.675,length:.81,count:12,offsets:bar.crossTiePlaneOffsets.map(Number)});
const hoop=built.p.outerHoop.closureGeometry.path.primitives;
const det=jointDetails37();assertDetail37(det);
assert.equal(det.designTransferAllowed,false);assert.equal(det.fabricationApproved,false);
assert.equal(det.creditedShearLegs,0);assert.equal(det.appliedToModel,false);
assert.equal(frameHash(m),'ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69');
assert.equal(det.source,frameHash(m));
assert.equal(det.schedule,'66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6');
assert.equal(stableHash(det.declaration),det.schedule);
assert.equal(det.declaration.stationUnit,'1e-6 mm');
const {abs,hypot,min,max}=Math,db=12.7,gap=4*20/3,eps=1e-6,D=db+gap,pitch=114.6,edge=291.15;
const eq=(a,b)=>assert(abs(a-b)<eps,[a,b].join(' != '));
const mm=a=>a.map(x=>x*1000);
function dimensions(t){
 const section=m.sections.find(s=>s.id+'@'+s.version===t.secId);
 assert.equal(section.dimensionUnit,'mm');
 for(const k of ['B','H'])eq(section.params[k],1000*section.properties[k]);
 return section.params;
}
const width=m.members.filter(t=>t.id.startsWith('B')).map(t=>dimensions(t).B);
const columns=m.members.filter(t=>t.id.startsWith('C'));assert.equal(columns.length,18);
for(const c of columns){const x=dimensions(c);eq(x.B,675);eq(x.H,675);}
assert.equal(width.length,21);assert(max(...width)<.75*675);
assert.equal(m.designDetails.connections.length,18);
eq(1000*bar.aggregateMaxSize,20);eq(1000*bar.cover,40);eq(bar.stirrupNominalAreaMm2,126.7);
eq(1000*bar.stirrups.diameter,db);eq(1000*bar.tieClosureSeparation,15.2);
eq(1000*bar.tieHookTail,76.2);eq(675/2-40-db/2,edge);
for(const k of [1,3,5,7,9]){
 assert.equal(hoop[k].kind,'arc');
 eq(1000*hoop[k].radius,(k===1||k===9)?31.75:44.45);
}
const xy=i=>mm([bar.bars[i-1].y,bar.bars[i-1].z]);
assert.equal(bar.bars.length,16);
for(const b of bar.bars)eq(1000*b.diameter,19.1);
const locked=[[3,-275.25,-4],[8,275.25,-4],[13,0,-275.25],[14,0,275.25]];
for(const [i,y,z] of locked){const [u,v]=xy(i);eq(u,y);eq(v,z);eq(edge-max(abs(u),abs(v)),(db+19.1)/2);}
assert.equal(built.detail.status,'OK');
function clearance(order){
 const gaps=order.map((i,k)=>{
  const j=order[(k+1)%order.length];
  return hypot(...delta(xy(i),xy(j)))-19.1;
 });
 return [min(...gaps),max(...gaps)];
}
function cross2(a,b){return a[0]*b[1]-a[1]*b[0]}
const delta=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const perimeter=[1,2,3,4,5,12,14,16,10,9,8,7,6,15,13,11];
const allGap=clearance(perimeter),alternateGap=clearance(perimeter.filter((_,i)=>i%2===0));
assert(allGap[1]<150&&alternateGap[0]>150);
const tips=[3,13,8,14].map(xy);
const inradius=min(...tips.map((s,i)=>{
 const t=tips[(i+1)%4],det=cross2(s,t);assert(det>0);return det/hypot(...delta(s,t));
}));
assert(inradius>130);
const tangentDelta=4/(Math.SQRT2-1),inner=3*db+db/2-(db+19.1)/2;
const coeff3=.30*582.3*(40/500)*((675/595)**2-1),coeff4=.09*582.3*(40/500);
const demand=max(coeff3,coeff4),outer=2*bar.stirrupNominalAreaMm2;
const area={
 label:'Sensitivity only. No credit for diagonal bars or Vs.',
 coeff3,coeff4,atPitch:demand*pitch,outer,outerMaxS:outer/demand,
 assumedProjection:outer*(1+1/Math.SQRT2),
 projectedMaxS:outer*(1+1/Math.SQRT2)/demand,uncutTwoLegMaxS:2*outer/demand
};
assert(area.outerMaxS<2*D&&area.projectedMaxS<pitch);
const bend={
 equalRadiusAxisOffset:4,normalError:4/Math.SQRT2,
 radialInterference:hypot(inner,4)-inner,tangentDelta,
 adjustedRadiiNoClosure:[44.45,44.45+tangentDelta,44.45+2*tangentDelta]
};
// A projected crossing is an exact obstruction. For the tilted sides the
// closest-point correction stays well inside the two finite segments.
function cross(s,t,hoop=[]) {
 const out=[],r=delta(t,s);
 for(const k of [2,4,6,8]){
  const h=hoop[k]; assert.equal(h.kind,'line');
  const [za,...a]=mm(h.start),[zb,...b]=mm(h.end),v=delta(b,a),u=delta(a,s),det=cross2(r,v);
  if(abs(det)<1e-9)continue;
  const alpha=cross2(u,v)/det,beta=cross2(u,r)/det;
  if(alpha>0&&alpha<1&&beta>0&&beta<1){
   assert(min(alpha,1-alpha)*hypot(...r)>1);
   assert(min(beta,1-beta)*hypot(...v)>1);
   assert(abs(zb-za)/hypot(...v)<.014);eq(r[0]*v[0]+r[1]*v[1],0);
   out.push({k,local:za+beta*(zb-za),planYZ:[s[0]+alpha*r[0],s[1]+alpha*r[1]]});
  }
 }
 return out;
}
// Remove only the open forbidden intervals, generously retaining the edges.
function windows(H,obstacles,lo=0,hi=H){
 const z=obstacles.slice().sort((a,b)=>a-b),w=[];let left=lo;
 for(const x of z) {
  if(left<=min(hi,x-D+eps))w.push([left,min(hi,x-D+eps)]);
  left=max(left,x+D-eps);
 }
 if(left<=hi)w.push([left,hi]);
 return w;
}
function pack(w,delta=D-eps){
 const p=[];
 for(const [a,b] of w)for(let z=max(a,(p.at(-1)??-1e10)+delta);z<=b;z+=delta)p.push(z);
 return p;
}
// Overestimate by allowing the outer hoop to rotate, reflect or invert at each level.
// These transformations ignore possible corner-bar interferences. A pair of transformed
// hoops shares each projected side midpoint. The four local offsets sum to zero for
// each hoop, so one difference is non-positive. No move exceeds 2*7.91 < D.
// Therefore any two projected copies require reference separation >= D-eps.
const variants=[];
for(const signx of [1,-1])for(const signy of [1,-1])for(const swap of [0,1])for(const flip of [1,-1]){
 const f=([z,u,v])=>[z*flip,(swap?v:u)*signx,(swap?u:v)*signy];
 const hh=hoop.map(x=>({...x,start:f(x.start),end:f(x.end)}));
 const mid=[[-400,0],[0,-400],[400,0],[0,400]].map(s=>{
  const xs=cross(s,[0,0],hh);assert.equal(xs.length,1);return xs[0].local;
 });
 eq(mid.reduce((p,q)=>p+q,0),0);assert(max(...mid.map(abs))<7.91);
 variants.push({signx,signy,swap,flip,hh,mid});
}
function union(w){
 const u=[];for(const [a,b] of w.slice().sort((a,b)=>a[0]-b[0])){
  if(!u.length||a>u.at(-1)[1])u.push([a,b]);else u.at(-1)[1]=max(b,u.at(-1)[1]);
 }return u;
}
// The previous column's upper CT2 and next column's lower CT5 each
// project onto one face of the fixed hoop and a locked diamond apex.
// Verify the negative extreme of the actual arc is on its signed sweep.
for(const [name,k,off,tip] of [['CT2',1,15.6,[0,-edge,-4]],['CT5',2,-15.6,[0,0,-edge]]]){
 const parts=built.p.crossTies.pieces.filter(t=>t.sourceMark===name);
 assert.deepEqual(parts.map(p=>p.sourceIndexOffset),[0,1]);
 for(const t of parts){
  eq(1000*t.planeOffset,off);
  const a=t.path.primitives[1];assert.equal(a.kind,'arc');
  const c=Math.atan2(-a.v[k],-a.u[k]);
  const u=[c,c+2*Math.PI,c-2*Math.PI].find(u=>u/a.sweep>=-1e-12&&u/a.sweep<=1+1e-12);
  assert(Number.isFinite(u));
  const point=a.center.map((x,j)=>1000*(x+a.radius*(a.u[j]*Math.cos(u)+a.v[j]*Math.sin(u))));
  point.forEach((x,j)=>eq(x,tip[j]));
  const x=hoop[k===1?4:6];eq(x.start[0],0);eq(x.end[0],0);
  eq(1000*x.start[k],-edge);eq(1000*x.end[k],-edge);
  assert((x.start[3-k]*1000-tip[3-k])*(x.end[3-k]*1000-tip[3-k])<0);
 }
}
const stations=id=>det.declaration.layout.find(r=>r[0]===id)[2].map(v=>v/1e6);
const panels=[];
for(const j of m.designDetails.connections){
 const id=j.nodeId,floor=Number(id[1]),grid=id.slice(2),H=j.jointPanelHeight*1000;
 const column=d(j.columnMemberId);
 const lower='C'+floor+grid,higher='C'+(floor+1)+grid;
 assert.equal(j.columnMemberId,lower);
 for(const key of ['bars','cover','tieClosure','tieClosureCorner','tieClosureSeparation','aggregateMaxSize']){
  assert.deepEqual(column[key],bar[key]);
 }
 assert.equal(j.jointClosureCorner,bar.tieClosureCorner);eq(j.jointCover,bar.cover);
 eq(j.jointClosureSeparation,bar.tieClosureSeparation);eq(j.jointBendInsideRadius,bar.tieBendInsideRadius);
 const zNode=n=>1000*m.nodes.find(t=>t.id==='N'+n+grid).z;
 const hPrev=floor===1?0:1000*m.designDetails.connections.find(t=>t.nodeId==='N'+(floor-1)+grid).jointPanelHeight;
 const length=zNode(floor)-zNode(floor-1)-(H+hPrev)/2;
 const below=length-stations(lower).at(-1),above=floor<3?stations(higher).at(0):null;
 eq(below,stations(lower).at(0));assert(below>27&&below<29);assert.equal(stations(id).length,12);
 const {beams}=panelPaths36(m,j,column);
 const heights=new Set(),intersections=[];
 for(const b of beams){
  eq(b.diameter*1000,db);
  let passes=false;
  for(const seg of b.segments){
   const [s,t]=seg.map(mm),z=s[2]+H/2, dx=abs(s[0]-t[0]),dy=abs(s[1]-t[1]),i=dx>dy?0:1,f=1-i;
   eq(t[2],s[2]);eq(s[f],t[f]); heights.add(z);
   // One point is inside the convex hull of the four middle bars and the other
   // beyond the maximum cover envelope. A closed convex planar loop intersects it.
   if(abs(s[f])<inradius&&s[i]*t[i]<=0&&max(abs(s[i]),abs(t[i]))>edge)passes=true;
   for(const x of cross(s,t,hoop))intersections.push({...x,id:b.id,z,offset:z-x.local});
  }
  assert(passes,b.id);
 }
 assert.equal(heights.size,11);assert.equal(new Set(intersections.map(x=>x.id)).size,22);
 const zs=[...heights].sort((a,b)=>a-b),hs=intersections.map(x=>x.offset);
 const lo=D+15.6-below-eps,hi=H-(above===null?0:D+15.6-above-eps);
 const ob=windows(H,hs),dbw=windows(H,zs),tob=windows(H,hs,lo,hi),tdbw=windows(H,zs,lo,hi);
 const bothBound=pack(union([...tob,...tdbw])).length;
 const secondMinimum=lo+D-eps;
 assert(secondMinimum>pitch/2);
 const vo=variants.map(({hh})=>windows(H,beams.flatMap(b=>b.segments.flatMap(seg=>{
  const [s,t]=seg.map(mm);
  return cross(s,t,hh).map(x=>s[2]+H/2-x.local);
 }))));
 const ub=union(vo.flat());
 const counts={
  fixedH:pack(ob).length,planeP:pack(dbw).length,fixedHwithCT:pack(tob).length,
  transformedH:pack(ub).length,fixedHplusPlanePwithCT:bothBound,
  minHifPitchAtBothEnds:Math.ceil(H/pitch)-1
 };
 assert.equal(counts.fixedH,id==='N312'?3:2);
 assert.equal(counts.transformedH,floor===1?2:3);
 assert.equal(counts.planeP,floor===3?3:2);
 assert.equal(counts.fixedHwithCT,floor!==3&&grid.startsWith('0')?1:counts.fixedH);
 assert.equal(counts.fixedHplusPlanePwithCT,floor===3?3:2);
 assert.equal(counts.minHifPitchAtBothEnds,7);
 const gaps=zs.slice(1).map((z,i)=>z-zs[i]);
 const pairS=[8,9,10].map(n=>H/n);
 // Auxiliary bound when the eleven beam levels move but retain D between
 // levels and the same plan paths. At most 2*n sorted consecutive pairs
 // can be affected by the n sloping outers. A planar P has zero offset.
 assert(min(...gaps)>D);
 const slopeOffset=max(...intersections.map(x=>abs(x.local)));
 const rearranged=[7,8,9,10].map(n=>(10+2*n)*(D-eps)-2*n*slopeOffset);
 assert(rearranged.every(x=>x>H));
 panels.push({id,floor,H,zs,below,above,lo,hi,secondMinimum,largestGap:max(...gaps),pairS,slopeOffset,rearranged,
  fixedHWindows:ob,planePWindows:dbw,fixedHWithCTWindows:tob,planePWithCTWindows:tdbw,
  transformedHWindows:ub,counts,intersections});
}
const stats=k=>[1,2,3].map(n=>panels.filter(p=>p.counts[k]===n).length);
const out={
 status:'EXCLUDED_IF_STRICT_CROSSING_CLEARANCE',approved:false,creditedShearLegs:0,
 frame:det.source,schedule:det.schedule,units:'mm and mm^2',aggregate:20,db,D,pitch,eps,
 beamWidths:[min(...width),max(...width)],panels:panels.length,beamBars:22*panels.length,
 projectedWitnesses:panels.reduce((v,p)=>v+p.intersections.length,0),inradius,
 allGap,alternateGap,bend,area,
 rearrange11WithGapD:{
  largestSlopingSideOffset:max(...panels.map(p=>p.slopeOffset)),
  minLengthFor7to10Pairs:[0,1,2,3].map(i=>min(...panels.map(p=>p.rearranged[i])))
 },
 secondMinimum:[min(...panels.map(p=>p.secondMinimum)),max(...panels.map(p=>p.secondMinimum))],
 countsByOneTwoThreeLevels:{
  fixedH:stats('fixedH'),fixedHwithCT:stats('fixedHwithCT'),
  transformedH:stats('transformedH'),planeP:stats('planeP'),fixedHplusPlanePwithCT:stats('fixedHplusPlanePwithCT')
 },
 byFloor:[1,2,3].map(f=>{
  const P=panels.filter(p=>p.floor===f),p=P[0];
  assert.equal(P.length,6);
  for(const q of P)assert.deepEqual(q.zs,p.zs);
  return {floor:f,H:p.H,largestGap:p.largestGap,pairS:p.pairS,planePWindows:p.planePWindows};
 })
};
assert.equal(out.projectedWitnesses,456);
eq(out.rearrange11WithGapD.largestSlopingSideOffset,5.056129325220234);
assert.deepEqual(out.countsByOneTwoThreeLevels.fixedH,[0,17,1]);
assert.deepEqual(out.countsByOneTwoThreeLevels.fixedHwithCT,[6,11,1]);
if(args.includes('--json'))out.rows=panels;
console.log(JSON.stringify(out,null,args.includes('--json')?0:2));
