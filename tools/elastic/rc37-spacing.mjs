// Conditional geometric exclusion for the fixed synthetic J37 cage only.
// Run from the repository root. No design status, shear credit or Book changes.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const rc=name=>import(pathToFileURL(resolve('src/design/rc31',name+'.js')));
const {trial37}=await rc('rc37Model');
const {frameHash}=await rc('analysis');
const {detailCages}=await rc('rc34DetailCage');
const {jointDetails37,assertDetail37}=await rc('rc37Joints');
const frame='ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69';
const schedule='66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6';
const {abs,max,min,hypot,sqrt,atan2,sin,cos,PI}=Math;
const db=12.7,g=20,clear=4*g/3,D=db+clear,cap=6*19.1;
const eps=1e-7; // mm, subtracted from every exclusion bound
const mm=x=>x*1000;
const near=(x,y)=>assert.ok(abs(x-y)<eps/10,'coordinate or dimension mismatch');
const same=(a,b)=>near(hypot(...a.map((v,i)=>v-b[i])),0);
const phases=[0,1],marks=[1,2,3,4,5,6];

function template(){
 const model=trial37();
 assert.equal(frameHash(model),frame);
 const d=model.designDetails.reinforcement.find(t=>t.memberId==='C100');
 const offsets=d.crossTiePlaneOffsets.map(Number);
 near(mm(d.stirrups.diameter),db);
 near(mm(d.aggregateMaxSize),g);
 const cols=model.designDetails.reinforcement.filter(t=>t.memberId.startsWith('C'));
 const joints=model.designDetails.connections.filter(t=>/^N[123][01][012]$/.test(t.nodeId));
 assert.equal(cols.length,18);
 assert.equal(joints.length,18);
 for(const col of cols){
  for(const key of ['bars','cover','tieClosure','tieClosureCorner','tieClosureSeparation',
    'tieHookTail','tieBendInsideRadius','crossTieBarPairs','aggregateMaxSize']){
   assert.deepEqual(col[key],d[key]);
  }
  near(mm(col.stirrups.diameter),db);
  const j=joints.find(t=>t.columnMemberId===col.memberId);
  assert.equal(j.jointClosureCorner,d.tieClosureCorner);
  assert.deepEqual(j.jointCrossTieBarPairs,d.crossTieBarPairs);
 }
 // jointDetails37 checks each panel, both hook phases and all model offsets.
 const {p,detail}=detailCages({bodyFactor:3})(d,{B:.675,H:.675,length:.81,count:12,offsets});
 assert.equal(detail.status,'OK');
 const hoop=p.outerHoop.closureGeometry.path.primitives;
 const ties=marks.map(i=>phases.map(phase=>{
  const list=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===phase&&t.sourceMark==='CT'+i);
  assert.equal(list.length,1);
  const t=list[0];
  near(mm(t.diameter),db);
  near(mm(t.planeOffset),i<4?15.6:-15.6);
  return t.path.primitives;
 }));
 return {hoop,ties};
}

// Exact arc point of extreme ordinate in the longitudinal direction of a CT.
// The angle must be on the signed physical sweep, including its endpoints.
function extreme(arc,k,sign){
 assert.equal(arc.kind,'arc');
 near(mm(arc.radius),31.75);
 const t=atan2(sign*arc.v[k],sign*arc.u[k]);
 const angle=[t,t-2*PI,t+2*PI].find(x=>x/arc.sweep>=-1e-12&&x/arc.sweep<=1+1e-12);
 assert.ok(Number.isFinite(angle),'point outside hook sweep');
 const a=arc.sweep*max(0,min(1,angle/arc.sweep));
 const q=arc.center.map((v,i)=>mm(v+arc.radius*(arc.u[i]*cos(a)+arc.v[i]*sin(a))));
 near(q[k],sign*291.15);
 near(q[0],0);
 return q;
}

function through(line,k,value){
 assert.equal(line.kind,'line');
 const t=(value-mm(line.start[k]))/mm(line.end[k]-line.start[k]);
 assert.ok(t>0&&t<1,'intersection outside straight body');
 return line.start.map((v,i)=>mm(v+t*(line.end[i]-v)));
}

// Components are axial height, local y, local z. Heights of hoop and CT
// are their reference levels, not the raised closure of the spatial hoop.
function projections({hoop,ties}){
 assert.equal(hoop.length,11);
 for(const i of [1,3,5,7,9]){
  assert.equal(hoop[i].kind,'arc');
  near(mm(hoop[i].radius)-db/2,i===1||i===9?25.4:38.1);
 }
 near(mm(hoop[1].center[0]-hoop[9].center[0]),15.2);
 const contacts=marks.map((i,index)=>{
  const k=i<=3?1:2,b=3-k;
  const zero=hoop[k===1?4:6],tilted=hoop[k===1?8:2];
  near(mm(zero.start[0]),0);
  near(mm(zero.end[0]),0);
  const pair=ties[index].map((parts,phase)=>{
   assert.equal(parts.length,5);
   near(abs(parts[1].sweep),phase?PI/2:3*PI/4);
   near(abs(parts[3].sweep),phase?3*PI/4:PI/2);
   const q=extreme(parts[1],k,-1);
   same(q,through(zero,b,q[b]));
   const far=extreme(parts[3],k,1);
   const sloped=through(tilted,b,far[b]);
   same(far.slice(1),sloped.slice(1));
   assert.ok((k===1?-1:1)*sloped[0]>0);
   return {q,oppositeHeight:sloped[0]};
  });
  same(pair[0].q,pair[1].q); // CT of the same mark, even across opposite phases
  near(pair[0].oppositeHeight,pair[1].oppositeHeight);
  return {mark:'CT'+i,zeroPointMm:pair[0].q,oppositeAxialMm:pair[0].oppositeHeight};
 });
 let crossed=0;
 for(const x of ties.slice(0,3))for(const y of ties.slice(3)){
  for(const a of x)for(const b of y){
   const px=through(a[2],1,mm(b[2].start[1]));
   const py=through(b[2],2,mm(a[2].start[2]));
   same(px,py);
   near(px[0],0);
   crossed++;
  }
 }
 assert.equal(crossed,36);
 return {contacts,crossed};
}

// Pick H, any one X mark and any one Y mark. Their mutual axial distances
// are >= D even for repeats of one mark with different hook orientations.
// Sorting 3n arbitrary heights produces 3n-1 gaps, not 3n for a finite cage.
function finite(rows){
 const seq=rows.toSorted((a,b)=>a.baseMm-b.baseMm);
 const start=seq[0].baseMm,L=seq.at(-1).endMm-start;
 const h=seq.flatMap((r,i)=>{
  if(i)near(seq[i-1].endMm,r.baseMm);
  assert.equal(r.positionsMm.length,r.count);
  return r.positionsMm.map(x=>x+r.baseMm-start);
 });
 const n=h.length,span=(3*n-1)*(D-eps),gaps=h.slice(1).map((x,i)=>x-h[i]);
 assert.ok(h[0]>0&&h.at(-1)<L&&gaps.every(s=>s>D&&s<=cap+eps));
 assert.ok(span>L);
 // Keep the actual hoops fixed, ignore cover and every other obstruction.
 const places=s=>Math.floor(s/(D-eps));
 const slots=places(h[0])+places(L-h.at(-1))+gaps.reduce((a,s)=>a+places(s)-1,0);
 assert.ok(slots<2*n);
 return {
  levels:n,lengthMm:L,requiredSpanLowerMm:span,requiredCt1Ct4:2*n,maxFixedHoopSlots:slots,
  // An upper bound on aggregate size, never a proposed mix or permission.
  aggregateCeilingMm:.75*(L/(3*n-1)+eps-db)
 };
}

function packing(detail){
 const {panels,columns,summary}=detail;
 assert.equal(panels.length,18);
 assert.equal(columns.length,18);
 near(detail.limits.maxPitchMm,cap);
 near(summary.aggregate.nominalMm,g);
 near(summary.aggregate.requiredMm,clear);
 assert.equal(summary.levels,1010);
 assert.equal(summary.panelLevels,216);
 const byPanel=panels.map(r=>{
  const p=finite([r]);
  assert.equal(p.levels,12);
  near(p.lengthMm,[810,835,840][r.floor-1]);
  assert.equal(p.maxFixedHoopSlots,1);
  const w=r.beamWitness;
  assert.ok(w.node===r.id&&w.bar.startsWith('B')&&w.lowerMm>0&&w.lowerMm<=w.upperMm+eps&&w.upperMm<clear-eps);
  return {node:r.id,...p};
 });
 const stacks=[...new Set(columns.map(c=>c.grid))].map(grid=>{
  const rows=[...columns,...panels].filter(r=>r.grid===grid);
  assert.equal(rows.length,6);
  const stack=finite(rows);
  near(stack.lengthMm,10020);
  assert.equal(stack.levels,['01','11'].includes(grid)?169:168);
  assert.equal(stack.maxFixedHoopSlots,3);
  return {grid,...stack};
 });
 assert.equal(stacks.length,6);
 assert.equal(stacks.reduce((s,r)=>s+r.levels,0),summary.levels);
 const beamWitness=panels.map(t=>t.beamWitness).reduce((a,b)=>a.upperMm<=b.upperMm?a:b);
 // One H-H interval (s<=cap) has <=1 slot. If BOTH free end distances
 // are <=cap, each admits <=2 CTs. Even these weaker boundary conditions
 // give <=n+3 CT slots, fewer than 2n whenever n>=4.
 const maxBay=Math.floor(cap/(D-eps))-1,maxEnd=maxBay+1;
 assert.equal(maxBay,1);
 assert.equal(maxEnd,2);
 const minLevels=Math.ceil((min(...byPanel.map(p=>p.lengthMm))-eps)/cap)-1;
 assert.ok(minLevels>=4&&(minLevels-1)*maxBay+2*maxEnd<2*minLevels);
 return {
  distinctHoopCtWitnesses:summary.levels*6,panelHoopCtWitnesses:summary.panelLevels*6,
  hoopCtClearUpperMm:15.6-db+eps,beamPanelsBelow:panels.length,beamWitness,
  maxBay,maxEnd,minPanelLevelsWithBothEndsAtMostCap:minLevels,
  panels:byPanel.filter(p=>p.node.endsWith('00')),stacks
 };
}

// e bounds each in-plane coordinate of a labelled point and w its out-of-
// plane warp, per bar, AFTER each bar's free axial translation. Triangle
// inequality supplies a favourable necessary bound. Robust axial drift is
// separate: the two independent centre shifts can move toward each other.
function lower(e,w,diameterExtra=0,aggregate=g){
 const required=db+diameterExtra+4*aggregate/3;
 return max(0,sqrt(max(0,required**2-8*e**2))-2*w-eps);
}

function sensitivities(){
 const packingTest=(s)=>({
  repeatedPitchLowerMm:3*s,excludesRepeat:3*s>cap,
  fixedPanelSpanLowerMm:35*s,excludesFixedTwelve:35*s>840
 });
 const aggregates=[13,15,19,20,25].map(mm=>({aggregateMm:mm,...packingTest(lower(0,0,0,mm))}));
 const fabrication=[.1,.33,1,2,3,4,5].map(each=>({
  eachAxisMm:each,inPlaneOnly:packingTest(lower(each,0)),allThree:packingTest(lower(each,each))
 }));
 const shifts=[.1,.33,.5,1,1.45,2,5].map(u=>({
  perBarAxialMm:u,robustRepeatLowerMm:3*(D+2*u-eps),
  adverseHoopCtUpperMm:15.6-db-2*u+eps
 }));
 const diameter=[.5,1,2].map(delta=>({extraDiameterMm:delta,...packingTest(lower(0,0,delta))}));
 assert.ok(!aggregates[2].excludesRepeat&&aggregates[2].excludesFixedTwelve);
 assert.ok(fabrication.every(x=>x.allThree.excludesFixedTwelve));
 assert.ok(fabrication[4].inPlaneOnly.excludesRepeat&&!fabrication[5].inPlaneOnly.excludesRepeat);
 assert.ok(shifts.at(-2).adverseHoopCtUpperMm<0);
 return {aggregates,fabrication,shifts,diameter};
}

export function spacingBound37(detail=jointDetails37()){
 assertDetail37(detail);
 assert.equal(detail.source,frame);
 assert.equal(detail.schedule,schedule);
 assert.equal(detail.originalFrame,false);
 const raw=template(),geometry=projections(raw),coverage=packing(detail);
 const sensitivity=sensitivities();
 return {schema:'rc37-individual-spacing-v1',frame,schedule,units:'mm',
  assumption:'DISTINCT_HOOP_CT_CT_BEAM_PAIRS',compactionWaiver:false,
  calculation:'PLACEMENT_ONLY_EXCLUDED_UNDER_ASSUMPTION',status:'REVIEW_REQUIRED',
  appliedToModel:false,concretePlacementApproved:false,creditedShearLegs:0,
  aggregateMm:g,clearMm:clear,diameterMm:db,centreMm:D,repeatIdealMm:3*D,
  capMm:cap,repeatAggregateCeilingMm:.75*(cap/3-db),guardMm:eps,
  geometry,coverage,sensitivity};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 assert.deepEqual(process.argv.slice(2),['--check'],'run node tools/elastic/rc37-spacing.mjs --check');
 const result=spacingBound37();
 // A moved side or shortened bend must not reuse the old certificate.
 const base=template(),moved=structuredClone(base);
 moved.hoop[4].start[0]+=.001;
 assert.throws(()=>projections(moved),/coordinate/);
 const cut={...base.ties[0][0][1],sweep:-.1};
 assert.throws(()=>extreme(cut,1,-1),/outside hook/);
 const short=structuredClone(base);
 short.ties[0][0][2].end[1]=-.24;
 assert.throws(()=>projections(short),/outside straight/);
 console.log(JSON.stringify(result,(_,v)=>typeof v==='number'?+v.toFixed(10):v,2));
}
