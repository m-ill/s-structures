// J37. Conditional orthogonal clear-distance sensitivity, not a detailing rule.
// For the obstruction use only exact straight subsegments. Dropping all other
// potential clashes and tolerances enlarges the permitted set of locations.
import assert from 'node:assert/strict';
import {trial37,J37} from '../../src/design/rc31/rc37Model.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {panelPaths36,panelLevels36,panelClearance36} from '../../src/design/rc31/rc36TiePanels.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

assert.ok(process.argv.length===3&&['--check','--details'].includes(process.argv[2]),'--check | --details');
const {abs,min,max,sqrt}=Math,mm=v=>v*1000,eps=1e-7;
const model=trial37(),bars=id=>model.designDetails.reinforcement.find(d=>d.memberId===id);
const db=12.7,clear=4*20/3,L=db+clear,maxQ=22,minQ=L-maxQ,sMin=2*L,sMax=6*19.1;
const cap=(2+3)*126.7,hc=675-2*40-db;
const ashRate=max(.30*((675/595)**2-1),.09)*hc*40/500;
const build=detailCages({bodyFactor:3}),ref=bars('C100');
function template(q){
 const result=build(ref,{B:.675,H:.675,length:.81,count:12,offsets:Array.from({length:6},(_,i)=>(i<3?q:-q)/1000)});
 assert.equal(result.detail.status,'OK');
 assert.equal(result.detail.hookContacts,144);
 assert(result.detail.maxSupportedClear<.15);
 return result;
}
const probe=template(20),small=template(14.8);
const lines=path=>path.primitives.filter(t=>t.kind==='line').map(t=>[t.start,t.end].map(v=>v.map(mm)));
const project=([a,b],[c,d])=>segmentClosest(a.slice(1),b.slice(1),c.slice(1),d.slice(1)).distance;
const ext=lines(probe.p.outerHoop.closureGeometry.path).filter(line=>line.every(p=>abs(p[0])<eps));
assert.equal(ext.length,2);
const tie=probe.p.crossTies.pieces;
assert(tie.length===12&&tie.every(t=>t.diameter===.0127&&lines(t.path).every(line=>line.every(p=>abs(p[0])<eps))));
const ct=tie.filter(t=>['CT2','CT5'].includes(t.sourceMark));
assert.equal(ct.length,4);
// Each X and Y pair crosses in plan, even with opposite hook phases.
const axis=axisX=>tie.filter(t=>(Number(t.sourceMark.slice(2))<=3)===axisX);
for(const x of axis(true))for(const y of axis(false)){
 assert(project(lines(x.path)[1],lines(y.path)[1])<eps);
}
// Even a hook leg and an outer side intersect in plan. Applying the same
// blanket test to every such pair would fail even at the largest offset.
const hookHits=tie.filter(t=>lines(t.path).some((line,i)=>i!==1&&ext.some(e=>project(line,e)<eps)));
assert(hookHits.some(t=>t.sourceIndexOffset===1)); // every alternating 8- or 10-tier layout includes phase 1

function evidence(j){
 const d=bars(j.columnMemberId),source=panelPaths36(model,j,d),height=mm(j.jointPanelHeight);
 assert.deepEqual(d.bars.map(b=>[b.y,b.z,b.diameter]),ref.bars.map(b=>[b.y,b.z,b.diameter]));
 assert.deepEqual(d.crossTieBarPairs,ref.crossTieBarPairs);
 const planes=new Map();
 for(const b of source.beams){
  assert.equal(b.diameter,.0127);
  for(const [a,c]of b.segments){
   assert.equal(a[2],c[2]);
   const z=mm(a[2])+height/2;
   if(!planes.has(z))planes.set(z,[]);
   planes.get(z).push({id:b.id,line:[a,c].map(v=>[mm(v[2])+height/2,mm(v[0]),mm(v[1])])});
  }
 }
 const z=[...planes.keys()].sort((a,b)=>a-b);
 assert.equal(z.length,11);
 const witnesses=z.map(at=>{
  const hit=shape=>shape.flatMap((part,i)=>planes.get(at).map(({line,id})=>({
   bar:id,part:i,mm:project(part,line),path:part,beam:line
  }))).sort((a,b)=>a.mm-b.mm)[0];
  const hits=ct.map(t=>({mark:t.sourceMark,phase:t.sourceIndexOffset,...hit(lines(t.path))}));
  const outer=hit(ext);
  assert(hits.every(v=>v.mm<eps)&&outer.mm<=db/2+eps);
  return {at,hits,outer};
 });
 return {height,z,witnesses,source};
}

// The search allows independent signs, both phases and independent offset
// magnitudes up to 22 mm. In a tier the two central ties must straddle x.
// Both |q| >= L-22. The two compulsory tie bands and the compulsory outer
// band overlap, excluding the OPEN interval of radius db+(L-22) about z.
// Shrink the forbidden band slightly to retain tangent endpoints.
const outerRadius=sqrt(db**2-(db/2+eps)**2)-eps;
assert(outerRadius>maxQ-db+eps);
const radius=db+minQ-eps;
function bounds(z,h){
 const part=[0,...z.map(v=>v+radius)].map((a,i)=>[a,z[i]===undefined?h:z[i]-radius]).filter(([a,b])=>a<=b);
 // Propagate all closed intervals, never grid samples. Omitting both
 // half-pitch end and interface restrictions favours the alternative.
 let frontier=part,n=0;
 while(frontier.length){
  n++;
  frontier=frontier.flatMap(([u,v])=>part.map(([a,b])=>[max(a,u+sMin-eps),min(b,v+sMax+eps)]).filter(([a,b])=>a<=b));
  assert(n<=12);
 }
 return {maxTiers:n,part};
}

// Retain the existing 1010 stations for a separate offset sensitivity.
// A template supplies a single shape. panelClearance36 uses the explicit
// station list and first phase, not its internal uniform distribution.
const panels=[],stacks=new Map(),joints=model.designDetails.connections;
for(const j of joints.slice().sort((a,b)=>Number(a.nodeId[1])-Number(b.nodeId[1]))){
 const id=j.nodeId,key=id.slice(2),floor=Number(id[1]),{z,height,witnesses,source}=evidence(j);
 const bound=bounds(z,height);
 assert.equal(bound.maxTiers,[0,2,2,3][floor]);
 const levels=panelLevels36('D13',j.jointPanelHeight,source.beams),phase=+(j.jointCrossTieHookSides[0]==='left');
 const beam=panelClearance36(source,{...small.p,length:j.jointPanelHeight},id,levels,false,phase);
 const center=mm(model.nodes.find(n=>n.id===id).z),base=center-height/2;
 if(!stacks.has(key))stacks.set(key,{top:0,tiers:[]});
 const stack=stacks.get(key),n=['N201','N211'].includes(id)?39:[0,56,38,38][floor];
 const pitch=(base-stack.top)/n;
 assert.equal(+(bars(j.columnMemberId).crossTieHookSides[0]==='left'),stack.tiers.length%2);
 for(let i=0;i<n;i++)stack.tiers.push({id:j.columnMemberId,x:stack.top+(i+.5)*pitch});
 assert.equal(phase,stack.tiers.length%2);
 for(const x of levels)stack.tiers.push({id,x:base+mm(x)});
 stack.top=base+height;
 panels.push({id,phase,z,height,...bound,witnesses,beam:beam.witness});
}
const intervals=[...stacks.values()].flatMap(({tiers})=>tiers.slice(1).map((t,i)=>({
 kind:t.id!==tiers[i].id?'interface':t.id.startsWith('N')?'panel':'column',mm:t.x-tiers[i].x
})));
const byZone=Object.fromEntries(['column','interface','panel'].map(kind=>{
 const values=intervals.filter(r=>r.kind===kind).map(r=>r.mm);
 return [kind,{minPitch:min(...values),maxPitch:max(...values),intervals:values.length}];
}));
assert.equal(intervals.length,1004);
assert.equal(byZone.interface.intervals,30);
assert(abs(byZone.column.minPitch-2177.5/39)<eps);
const crossing=q=>({q,same:2*q-db,adjacent:Object.fromEntries(Object.entries(byZone).map(([k,v])=>[k,v.minPitch-2*q-db]))});
const beam=min(...panels.map(r=>r.beam.lowerMm));
const alternate={...crossing(14.8),beam,outerCtLower:mm(small.detail.hoopCrossTieClearanceLowerBound)};
assert(beam>4.88&&beam<4.89&&alternate.outerCtLower>2.03&&alternate.outerCtLower<2.04);
const summary={model:J37,scope:'ORTHOGONAL_CT_SENSITIVITY',placement:'UNRESOLVED',adopted:false,
 approved:false,creditedShearLegs:0,panels:panels.length,planeCount:panels.length*11,axes:2*panels.length,
 required:clear,L,sMin,sMax,minQ,maxQ,outerRadius,radius,outerTieHookUpper:maxQ-db+eps,
 ashRate,maxAshRequired:sMax*ashRate,conditionalAreaMm2:cap,outerOnlyMm2:2*126.7,
 maxTierUpperByFloor:[1,2,3].map(i=>max(...panels.filter(t=>t.id[1]===String(i)).map(t=>t.maxTiers))),
 byZone,baseline:crossing(15.6),alternate};
assert.equal(panels.length,18);
assert.deepEqual(summary.maxTierUpperByFloor,[2,2,3]);
assert(summary.outerTieHookUpper<clear&&alternate.adjacent.column<clear);
assert(summary.maxAshRequired<cap&&sMin*ashRate>2*126.7);
console.log(JSON.stringify(process.argv.includes('--details')?{summary,panels}:summary,null,2));
