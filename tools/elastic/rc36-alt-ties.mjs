// Rebuild either ALT2 or ALT3 fixture from beam dimensions. Rejected
// joints are retained independently of the isolated member checks.
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {centres36} from '../../src/design/rc31/rc36Centres.js';
import {studyOptions,studyCases} from '../../src/design/rc31/rc35Models.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {panelPaths36,panelLevels36,panelClearance36} from '../../src/design/rc31/rc36TiePanels.js';
import assert from 'node:assert/strict';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transfer35,transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {nominalTie36} from '../../src/design/rc31/rc36TieShear.js';
import {evaluateJointCongestion} from '../../src/design/connection/jointCongestion.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {auditHooks36} from '../../src/design/rc31/rc36TieHooks.js';
import {crossTieGeometry} from '../../src/design/rc/crossTieGeometry.js';
import {rc34DetailHook} from '../../src/design/rc31/rc34DetailHook.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

const is3=process.argv.includes('--alt3');
assert.deepEqual(process.argv.slice(2),is3?['--check','--alt3']:['--check'],'rc36-alt-ties.mjs --check [--alt3]');
const opts=studyOptions('R35');
const sizes=is3?{X:[[261,650],[271,810],[264,825]],Y:[[260,510],[260,655],[264,675]]}:{X:[[262,650],[274,835],[260,810]],Y:[[266,630],[266,665],[266,680]]};
for(const [id,v] of Object.entries(opts.beamDimensions))[v.B,v.H]=sizes[id[1]][id[2]-1];
const source=alternative36(is3?'ALT3':'ALT2');
const alt=createRc31Model({...opts,columnHoop:13,closureSeparation:.016});
// Reinforcement centres can differ in their last bits between engines.
// Check the generated D13 shape before restoring the exact centres.
for(const d of alt.designDetails.reinforcement){
 const id=d.memberId;
 const positions=id.startsWith('C')?centres36(id,13)
  :source.designDetails.reinforcement.find(r=>r.memberId===id).bars.map(b=>[b.y,b.z]);
 assert.equal(positions.length,d.bars.length);
 d.bars.forEach((bar,i)=>{
  const [y,z]=positions[i];
  assert.ok(Math.max(Math.abs(bar.y-y),Math.abs(bar.z-z))<=1e-10,id+' bar '+i);
  bar.y=y;bar.z=z;
 });
}
const members=seismicMembers(source),steel=(m,id)=>m.designDetails.reinforcement.find(d=>d.memberId===id);
const {abs,min,max,ceil}=Math;
const close=(a,b,tol=1e-7)=>assert.ok(Number.isFinite(a)&&abs(a-b)<tol,a+' vs '+b);
const cols=[...members.values()].filter(m=>m.column);
const data=cols.map(c=>{
 const d=steel(alt,c.id);
 return {base:c,changed:{...c,bars:d.bars,tie:d.stirrups},
  n10:2*ceil(c.clear/c.tie.spacing/2-1e-10),n13:[56,38,38][c.id[1]-1]};
});

const originalHash=is3?'97e971820fb77abcfdd53932bbf32fe1a5ac570f7d136d713e7ada91964ac843'
 :'8597cabd02d3028ab0009aac6ce47176570927d5bd2d61a5fa2f5f74c48d6814';
const d13Hash=is3?'f8a2437b4279caaa19712b9608271a8e567e31b17aa77abfe0cf1bbda725b632'
 :'d28d739ddcd6b5736ca7e1cccb2bb779c807eb98434b0cddc042bdc41e452926';
assert.equal(frameHash(source),originalHash);assert.equal(frameHash(alt),d13Hash);
const jointPaths=(m,j)=>evaluateJointCongestion(m,j);
const create=detailCages();
const sides=['right','right','right','left','left','left'];
const planes=mm=>[1,1,1,-1,-1,-1].map(v=>mm*v/1000);
const floor=j=>Number(j.nodeId[1]);
const byFloor=(rows,i)=>rows.filter(x=>x.floor===i);

// Compare the original and re-fitted D13 layouts. Verify failures from
// actual straight segments, independently of the CT trial. Each beam
// pair is counted only once per physical panel.
function longitudinal(m){
 const rows=m.designDetails.connections.map(j=>{
  const g=jointPaths(m,j);
  assert.equal(g.barPaths.length,38);close(g.minimumClearance,80/3000);
  assert.equal(g.status,!is3&&floor(j)===1?'NG':'OK');
  const failures=g.failedPairs;
  for(const p of failures){
   const [a,b]=p.bars.map(id=>g.barPaths.find(v=>v.id===id));
   assert.equal(a.diameter,.0127);assert.equal(b.diameter,.0127);
   assert.ok(a.id.startsWith('B')&&b.id.startsWith('B'));
   const separation=min(...a.segments.flatMap(u=>b.segments.map(v=>segmentClosest(...u,...v).distance)));
   close(p.clearance,separation-.0127);
  }
  return {floor:floor(j),node:j.nodeId,failed:failures.length,
   overlap:failures.filter(p=>p.clearance<0).length,minimumMm:g.minimum.clearance*1000,bars:g.minimum.bars};
 });
 assert.equal(rows.length,18);
 for(const r of byFloor(rows,1)){
  assert.deepEqual([r.failed,r.overlap],is3?[0,0]:[16,8]);if(!is3)close(r.minimumMm,-12.7);
 }
 const example=rows.find(v=>v.node==='N100');
 if(is3)close(example.minimumMm,28.61124222);
 else assert.deepEqual(example.bars.slice().sort(),['BX10:B1','BY100:B1']);
 return {failed:rows.reduce((s,r)=>s+r.failed,0),overlap:rows.reduce((s,r)=>s+r.overlap,0),example};
}

// Only a counterexample is needed. A collision of two straight
// segments cannot be repaired by refining the remaining hook arcs.

const std=planes(15.6);
function inspect(j){
 const h=j.jointPanelHeight,g=jointPaths(alt,j),d=steel(alt,j.columnMemberId);
 const beams=g.barPaths.filter(b=>b.id.startsWith('B'));
 const levels=panelLevels36('D13',h,beams);
 const geometry={B:.675,H:.675,length:h,cover:.04},hoop=outerHoopClosure(d,geometry);
 const phases=[0,1].map(phase=>{
  const pieces=crossTieGeometry({...d,crossTiePlaneOffsets:std.map(String),crossTieHookSides:
   std.map(x=>(x>0)!==!!phase?'right':'left')},geometry).pieces;
  const paths=pieces.map(t=>({...t,lines:rc34DetailHook(t,phase,geometry).path.lines.map(l=>l.map(p=>[t.planeOffset,...p]))}));
  return [{mark:'hoop',diameter:hoop.diameter,lines:hoop.path.primitives.filter(t=>t.kind==='line').map(t=>[t.start,t.end])},...paths];
 });
 const hits=[];
 for(const [level,x] of levels.entries())for(const path of phases[level%2])for(const b of beams){
  const z=b.segments[0][0][2]+h/2;
  if(Math.abs(x-z)>.035)continue;
  let gap=Infinity;
  for(const [a,c]of path.lines)for(const segment of b.segments){
   const [u,v]=segment.map(([y,z,r])=>[r+h/2-x,y,z]);
   gap=Math.min(gap,segmentClosest(a,c,u,v).distance-(path.diameter+b.diameter)/2);
  }
  if(gap< -1e-9)hits.push({level:level+1,x:x*1000,mark:path.mark,beam:b.id,z:z*1000,gap:gap*1000});
 }
 hits.sort((r,s)=>r.gap-s.gap);
 return {node:j.nodeId,floor:floor(j),hits:hits.length,critical:hits[0]??null};
}
function checkPanel(j,offset){
 const original=steel(alt,j.columnMemberId);
 const d={...original,crossTieHookSides:sides};
 const h=j.jointPanelHeight;
 const {p,detail}=create(d,{B:.675,H:.675,length:h,count:12,offsets:planes(offset)});
 const links=panelPaths36(alt,j,d),levels=panelLevels36('D13',h,links.beams);
 const proof=panelClearance36(links,p,j.nodeId,levels,j.nodeId.endsWith('00'));
 auditHooks36(d,p);
 assert.equal(detail.status,'OK');
 return {node:j.nodeId,detail:detail.status,first:levels[0]*1000,end:(h-levels.at(-1))*1000,
  peak:Math.max(...levels.slice(1).map((z,k)=>1000*(z-levels[k]))),
  min:Math.min(...levels.slice(1).map((z,k)=>1000*(z-levels[k]))),
  outer:detail.hoopCrossTieClearanceLowerBound*1000,w:proof.witness};
}


// The clear-column cages are checked in isolation. A valid cage shape
// neither clears the adjacent joint nor qualifies the complete stack.
function clearColumns(){
 const rows=[];
 for(const {base,n10,n13} of data)for(const [m,count] of [[source,n10],[alt,n13]]){
  const d=steel(m,base.id),bar=m===source?d:{...d,crossTieHookSides:sides};
  const offsets=m===source?[-.018,-.017,-.019,.0195,.0195,.0195]:planes(15.6);
  const {p,detail}=create(bar,{B:base.B,H:base.H,length:base.clear,count,offsets});
  assert.equal(detail.status,'OK');assert.equal(detail.hookContacts,12*count);
  auditHooks36(bar,p);
  if(base.id.endsWith('00'))rows.push({id:base.id,db:d.stirrups.diameter*1000,count,pitchMm:base.clear*1000/count});
 }
 return rows;
}

// Interior blocking intervals in ALT3. Vary the order, side and phase
// of each of CT2 and CT5 independently. Only necessary conditions enter.
function obstruction(panels){
 const {hypot,sqrt}=Math,mm=x=>1000*x,model=alt;
 const member=id=>model.designDetails.reinforcement.find(b=>b.memberId===id);
 const d=member('C201'),db=mm(d.stirrups.diameter),area=d.stirrups.area*1e6;
 close(db,12.7);close(area,126.7);close(d.cover,.04);close(d.tieClosureSeparation,.016);
 assert.deepEqual(d.crossTieBarPairs,['2:7','3:8','4:9','11:12','13:14','15:16']);
 const dimensions={B:.675,H:.675,length:.65};
 const hoop=outerHoopClosure(d,dimensions);
 assert.equal(hoop.status,'OK');
 assert.equal(hoop.corner,'+y+z');
 const flat=hoop.path.primitives.filter(p=>p.kind==='line'&&p.start[0]===0&&p.end[0]===0)
  .map(p=>[p.start.slice(1),p.end.slice(1)]);
 assert.equal(flat.length,2);

 // A witness pair of points on the finite segments gives an upper bound
 // on the minimum separation. Re-evaluate the actual points from the
 // returned parameters, so this proof never relies on an optimistic gap.
 function distance([a,b],[c,d]){
  const {s,t}=segmentClosest(a,b,c,d);
  assert.ok(s>=0&&s<=1&&t>=0&&t<=1);
  return mm(hypot(...a.map((x,k)=>x+s*(b[k]-x)-c[k]-t*(d[k]-c[k]))));
 }
 function nearest(lines,targets){
  return min(...lines.flatMap(l=>targets.map(t=>distance(l,t))));
 }

 // Keep all six CTs. CT2 and CT5 alone suffice for the contradiction.
 // Test each central tie with both hook sides and both 135/90 phases.
 // Their straight transverse bodies intersect. They also touch a flat
 // outer side in projection at a true sampled point on the finite hook.
 const templates=['left','right'].map(side=>crossTieGeometry({...d,
  crossTieHookSides:Array(6).fill(side),crossTiePlaneOffsets:[.0156,.0156,.0156,-.0156,-.0156,-.0156].map(String)},
  dimensions).pieces);
 const families=[1,4].map(k=>templates.flatMap(list=>[0,1].map(phase=>{
  const t=rc34DetailHook(list[k],phase,{...dimensions,cover:.04});
  assert.deepEqual(t.bars,k===1?[3,8]:[13,14]);
  assert.deepEqual(t.hookAngles,phase?[90,135]:[135,90]);close(t.diameter,.0127);
  close(nearest(t.points.map(p=>[p,p]),flat),0);
  return t;
 })));
 for(const a of families[0])for(const b of families[1])close(distance(a.path.lines[1],b.path.lines[1]),0);

 // All elevations are measured in the panel from its lower face. At
 // each beam plane use only straight path pairs. Each pair of beam bars
 // intersects a straight portion of both CTs in every hook orientation.
 function beamPlanes(j){
  const detail=member(j.columnMemberId);
  assert.deepEqual(detail.bars,d.bars);assert.deepEqual(detail.crossTieBarPairs,d.crossTieBarPairs);
  close(detail.stirrups.diameter,d.stirrups.diameter);close(detail.cover,d.cover);
  assert.equal(detail.tieClosureCorner,d.tieClosureCorner);close(detail.tieClosureSeparation,.016);
  const count=j.memberIds.filter(id=>id.startsWith('B')).length;
  assert.ok(count===2||count===3);
  close(j.jointWidth,.675);close(j.jointDepth,.675);
  const {beams}=panelPaths36(model,j,detail),z=b=>b.segments[0][0][2];
  const levels=[...new Set(beams.map(z))].sort((a,b)=>a-b);
  assert.equal(levels.length,11);
  return levels.map(h=>{
   const group=beams.filter(b=>z(b)===h);
   assert.equal(group.length,2);
   for(const b of group)close(mm(b.diameter),db);
   const lines=group.flatMap(b=>b.segments.map(s=>s.map(v=>v.slice(0,2))));
   for(const t of families.flat())close(nearest(t.path.lines,lines),0);
   const horizontal=nearest(flat,lines);
   assert.ok(horizontal<=6.35+1e-8);
   return {z:mm(h+j.jointPanelHeight/2),horizontal};
  });
 }
 // Using 12.66 instead of the touching distance 12.7 proves strict
 // overlap inside each band. CTs must have opposite signs because
 // neither CT can be closer than 12.69 mm to the flat outer side.
 const r=db-.04,lo=12.69,hi=23.5,cap=6*19.1;
 assert.ok(hi-lo<r&&lo<db&&sqrt(r*r-(6.35+1e-8)**2)>hi-r);
 const paths=panels.filter(j=>floor(j)===1);
 assert.equal(paths.length,6);
 const rows=paths.map(j=>{
  close(j.jointPanelHeight,.65);
  const heights=beamPlanes(j).map(v=>v.z);
  function blocked(first,last,radius){
   const a=heights.slice(first-1,last);
   assert.ok(a.slice(1).every((z,i)=>z-a[i]<2*radius));
   const startMm=a[0]-radius,endMm=a.at(-1)+radius,lengthMm=endMm-startMm;
   assert.ok(startMm>cap/2&&650-endMm>cap/2&&lengthMm>cap);
   return {startMm,endMm,lengthMm};
  }
  return {fixed:blocked(2,8,15.6+r),variable:blocked(4,8,lo+r)};
 });
 for(const v of rows){
  close(v.fixed.lengthMm,346.61790236);close(v.variable.lengthMm,244.09732719);
 }
 // Two adjacent, identically oriented D13 hooks must clear at least
 // the two analytic points. Their straight sides also cannot overlap.
 const {PI,cos,sin}=Math;
 function point(arc,theta){
  assert.equal(arc.kind,'arc');assert.ok(theta>=0&&theta<=arc.sweep);
  return arc.center.map((v,k)=>v+arc.radius*(arc.u[k]*cos(theta)+arc.v[k]*sin(theta)));
 }
 const a=point(hoop.path.primitives[1],PI/2),b=point(hoop.path.primitives.at(-2),PI/4);
 const shift=mm(a[0]-b[0]),xy=mm(hypot(a[1]-b[1],a[2]-b[2]));
 const reach=sqrt(r*r-xy*xy),pitchFloor=shift+reach;
 assert.ok(shift-reach<r);close(pitchFloor,29.31238776);
 const outerOnlyCap=2*area/(.09*(675-80-db)*40/500);
 close(outerOnlyCap,60.44039918);
 const upperFloors=[2,3].map(i=>{
  const joints=panels.filter(j=>floor(j)===i);
  assert.equal(joints.length,6);
  const trials=joints.map(j=>{
   // Same cross section and hoop shape in each panel. In particular
   // the closure points do not move with the height of the panel.
   const probe=outerHoopClosure(member(j.columnMemberId),{...dimensions,length:j.jointPanelHeight});
   assert.deepEqual(probe.path.primitives,hoop.path.primitives);
   const heights=beamPlanes(j).map(v=>v.z),radius=lo+r;
   const width=max(...heights.slice(1).map((x,k)=>x-heights[k]-2*radius));
   assert.ok(width<pitchFloor);
   // At most one level per interior gap. Any bracketing stations
   // must span the 11 blocked bands in no more than 11 pitches.
   const span=heights.at(-1)-heights[0]+2*radius,lower=span/heights.length;
   assert.ok(heights[0]>radius&&mm(j.jointPanelHeight)-heights.at(-1)>radius);
   assert.ok(lower>outerOnlyCap);
   return {maxOpeningMm:width,blockedSpanMm:span,peakPitchLowerMm:lower};
  });
  for(const t of trials)assert.deepEqual(t,trials[0]);
  return {floor:i,panels:trials.length,...trials[0]};
 });
 return {panels:rows.length,upperPitchMm:cap,maxOffsetMm:hi,...rows[0],
  outerOnlyCapMm:outerOnlyCap,pitchFloorMm:pitchFloor,upperFloors};
}

function panelTrial(){
 const panels=alt.designDetails.connections,rows=panels.map(inspect);
 const perFloor=[1,2,3].map(i=>byFloor(rows,i).map(v=>v.hits));
 assert.deepEqual(perFloor,(is3?[60,0,0]:[44,0,15]).map(n=>Array(6).fill(n)));
 const example=rows.find(r=>r.node===(is3?'N100':'N300')).critical;
 assert.deepEqual([example.beam,example.mark,example.level],is3?['BX10:B11','CT4',10]:['BX30:B1','CT4',2]);
 close(example.x,is3?500.5:99);close(example.gap,is3?-7.838396313:-.90202128);
 // Check both upper floors in detail. Only ALT2 level 3 is re-offset.
 // No local change is transferred across a panel-column interface.
 const local=[2,3].map(i=>{
  const offset=is3||i===2?15.6:14;
  const r=panels.filter(j=>floor(j)===i).map(j=>checkPanel(j,offset));
  assert.equal(r.length,6);
  const gap=min(...r.map(t=>t.w.lowerMm));
  close(gap,is3?(i===2?4.59834691:4.09795061):(i===2?3.16160369:.69797872));
  return {floor:i,offsetMm:offset,panelBeamGapMm:gap,outerCtGapMm:min(...r.map(t=>t.outer)),
   maxPitchMm:max(...r.map(t=>t.peak)),interfaceChecked:false};
 });
 return {straightConflicts:perFloor.map(row=>row.reduce((s,x)=>s+x,0)),example,local,
  obstruction:is3?obstruction(panels):null};
}


// Hypothetical steel checks in clear columns only. Keep failed panel
// evidence separate. No approved cage or seismic credit is passed in.
function trialShear(){
 const frame=frame35(source),solver=transferSolver(frame),geometry=effectiveLengths(frame,sections35(source));
 const dead=solve35(frame,{model:source,combo:source.loadCombinations.find(r=>r.id==='D-ONLY')}).first;
 const probe=sectionProbe(),cases=studyCases(source,true);
 assert.equal(cases.length,100);
 const totals=new Map();
 for(const c of cases){
  const a=solve35(frame,c),stories=storyResults(frame,c,geometry,a,dead);
  const sets={direct:a.direct,sway:transfer35(frame,solver,a,stories)};
  for(const [method,set] of Object.entries(sets))for(const {base,changed,n10,n13} of data){
   const v=set.end.get(base.id),f={N:-v[0],Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:-v[3]};
   assert.ok(f.N<0&&v.every(Number.isFinite));
   for(const k of [0,1,2,3])close(v[k],-v[k+6]);
   for(const [m,count,db] of (is3?[[changed,n13,12.7]]:[[base,n10,9.53],[changed,n13,12.7]])){
    const sec=probe(m,f.N);
    for(const axis of m.axes)for(const extra of [0,5]){
     const pitchMm=m.clear*1000/count+extra;
     const t=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing:pitchMm/1000});
     const r=nominalTie36({diameterMm:db,pitchMm,legs:2,dMm:sec[axis].d*1000,veKN:t.Ve,puKN:-f.N,tKNm:f.Tq});
     close(t.ratio,r.reserve);close(t.proposed.ratio,r.shear);close(t.proposed.Vs,r.vsKN);
     close(t.Ve,max(abs(axis==='X'?f.Vy:f.Vz),sec[axis].sumMpr/m.clear));
     const key=(m===base?'D10':'D13')+'+'+extra;
     if(!totals.has(key))totals.set(key,{key,checks:0,shearNG:0,reserveNG:0,maxShear:0,maxReserve:0});
     const row=totals.get(key);
     row.checks++;row.shearNG+=Number(r.shear>1);row.reserveNG+=Number(r.reserve>1);
     row.maxShear=max(row.maxShear,r.shear);
     if(row.maxReserve<r.reserve){
      row.maxReserve=r.reserve;row.governing={member:m.id,method,axis,combo:c.comboId,offset:c.offset,pitchMm,
       puKN:-f.N,analysisKN:t.analysis,veKN:t.Ve,tKNm:f.Tq,dMm:sec[axis].d*1000,capacityKN:r.capacityKN,
       remainingKN:r.remainingKN};
     }
    }
   }
  }
 }
 return [...totals.values()];
}


const d10Longitudinal=longitudinal(source),d13Longitudinal=longitudinal(alt);
assert.deepEqual([d10Longitudinal.failed,d10Longitudinal.overlap,d13Longitudinal.failed,d13Longitudinal.overlap],
 is3?[0,0,0,0]:[96,48,96,48]);
const columns=clearColumns(),panels=panelTrial();
const shear=trialShear();
assert.deepEqual(shear.map(t=>[t.key,t.checks,t.shearNG,t.reserveNG]),[
 ['D10+0',7200,7200,7200],['D10+5',7200,7200,7200],['D13+0',7200,0,0],['D13+5',7200,0,0]
].slice(is3?2:0));
for(const [i,v] of shear.entries()){
 close(v.maxShear,is3?[.91398886,.99049013][i]:[1.81800947,1.95491383,.91446921,.99143450][i]);
 close(v.maxReserve,is3?[.92235491,.99955642][i]:[1.84658197,1.98799464,.92233890,.99996654][i]);
}
// One local counterexample just past the +5 mm force-only branch.
// This perturbation is not a permissible construction tolerance.
const governing=shear.at(-1).governing,extraMm=is3 ? .04 : .003;
const beyond=nominalTie36({...governing,diameterMm:12.7,legs:2,pitchMm:governing.pitchMm+extraMm});
assert.ok(beyond.reserve>1&&beyond.remainingKN<governing.veKN);
if(!is3)close(beyond.reservePitchMm,64.41004999);
const pitchSensitivity={limitMm:beyond.reservePitchMm,atExtraMm:5+extraMm,ratio:beyond.reserve,
 marginAtPlus5Mm:beyond.reservePitchMm-governing.pitchMm};
assert.equal(frameHash(source),originalHash);assert.equal(frameHash(alt),d13Hash);
console.log(JSON.stringify({schema:'rc36-alt-ties-v1',alternative:is3?'ALT3':'ALT2',originalHash,d13Hash,
 status:'REVIEW_REQUIRED',jointAssembly:'NG',appliedToModel:false,designTransferAllowed:false,
 fabricationApproved:false,verifiedShearCrossTies:0,d10Longitudinal,d13Longitudinal,
 columns,panels,pitchSensitivity,shearScope:'ISOLATED_CLEAR_COLUMNS_ONLY',shear},null,2));
