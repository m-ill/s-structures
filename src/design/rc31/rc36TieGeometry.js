import {stableHash} from '../../core/stableHash.js';
import {createRc31Model} from './model.js';
import {seismicMembers} from './rc34SeismicJointSection.js';
import {studyOptions} from './rc35Models.js';
import {detailCages,sectionAmount} from './rc34DetailCage.js';
import {auditHooks36,needTie,closeTie} from './rc36TieHooks.js';
import {panelPaths36,panelLevels36,panelClearance36,secondPlane36} from './rc36TiePanels.js';

const {abs,min,max,ceil}=Math;
const prior=[
 [32,102,170,237,304,371,438,505,573,641,709,778],
 [34,104,174,244,314,383,453,523,593,663,732,801],
 [35,105,175,245,315,385,455,525,595,665,735,805]
];
const reversed=['right','right','right','left','left','left'];
const plans=[
 {id:'uniform',offsets:[-18,-18,-19,20,20,20]},
 {id:'nonuniform',offsets:[-18,-17,-19,19.5,19.5,19.5]},
 {id:'dense',counts:[94,64,64],offsets:[11.2,11.2,11.2,-11.2,-11.2,-11.2]},
 {id:'D13',counts:[56,38,38],offsets:[16.2,16.2,16.2,-16.2,-16.2,-16.2]}
];
const alternate13={id:'D13',counts:[56,38,38],offsets:[15.6,15.6,15.6,-15.6,-15.6,-15.6]};
const map=(a,k)=>new Map(a.map(v=>[v[k],v]));
const mm=x=>1000*x;
const gross=({designDetails,...frame})=>stableHash(frame);
const faces=d=>[d.startExtension-d.endSetbackStart,d.endExtension-d.endSetbackEnd];

// Preserve the gross frame, D19 count/size, materials and applied loads.
// A larger hoop cannot occupy the same space at 40 mm cover. Re-fit the
// main bars and beam ends with the existing 3-D placement routine.
function resizedLayout(model,size,other){
 needTie(gross(model)===gross(other),'FRAME_CHANGED');
 const bars=map(other.designDetails.reinforcement,'memberId');
 let beamShorteningMm=0,maxMainShiftMm=0;
 for(const a of model.designDetails.reinforcement){
  const b=bars.get(a.memberId),column=b.memberId.startsWith('C');
  needTie(a.bars.length===b.bars.length&&a.barMaterialId===b.barMaterialId&&
   a.stirrupMaterialId===b.stirrupMaterialId&&a.cover===b.cover,'RESIZE_MATERIAL');
  for(const [i,v] of b.bars.entries()){
   const w=a.bars[i],shift=Math.hypot(w.y-v.y,w.z-v.z);
   needTie(w.area===v.area&&w.diameter===v.diameter&&(column||shift<1e-9),'RESIZE_BAR');
   if(column)maxMainShiftMm=max(maxMainShiftMm,mm(shift));
  }
  for(const [i,f] of faces(a).entries()){
   const change=mm(f-faces(b)[i]);
   const expected=column||abs(f)<1e-10?0:size===13?3.17:6.37;
   needTie(closeTie(change,expected),'RESIZE_ANCHOR');
   if(!column)beamShorteningMm=max(beamShorteningMm,change);
  }
 }
 return {model:other,maxMainShiftMm,beamShorteningMm};
}

function amounts(model,m,d,p,spacing){
 const q=sectionAmount(model,m,d,{...p,stirrupDistribution:{...p.stirrupDistribution,spacing}});
 const area=d.stirrups.area*1e6,hc=595-mm(d.stirrups.diameter);
 const eq3=.3*hc*40/500*((675/595)**2-1),eq4=.09*hc*40/500;
 const requiredMm2=mm(spacing)*max(eq3,eq4);
 needTie(q.nominalStatus==='OK'&&!q.qualifiedSeismicCredit&&q.hx<=.35&&q.directions.length===2&&
  q.directions.every(t=>t.legs===5&&t.governing==='4.5-4'&&closeTie(t.required*1e6,requiredMm2)),'ASH');
 // Every scenario retains all physical ties for lateral support. Only
 // the number counted in the area comparison changes, in each direction.
 const scenarios=[0,1,3].map(crossTieLegs=>{
  const areaMm2=(2+crossTieLegs)*area,limitMm=min(mm(q.spacingLimit),areaMm2/max(eq3,eq4));
  const ratio=requiredMm2/areaMm2;
  return {crossTieLegs,areaMm2,limitMm,ratio,areaStatus:ratio>1?'NG':'OK',qualified:false};
 });
 return {requiredMm2,governing:'4.5-4',hxMm:mm(q.hx),spacingLimitMm:mm(q.spacingLimit),scenarios,
  closedMm2:2*area,conditionalMm2:5*area,minimumLegs:ceil(requiredMm2/area-1e-10),
  closedRatio:requiredMm2/(2*area),conditionalRatio:requiredMm2/(5*area),qualified:false};
}

// Reuse the regular template for a single transverse layer and its hook
// geometry. The explicit list determines actual intervals, edge distances
// and all inter-layer bounds. First phase follows the entire vertical stack.
function zone(model,m,d,trial,id,levels,offsets,firstPhase){
 const {p,detail}=trial,n=levels.length,h=p.length;
 const gaps=levels.slice(1).map((x,i)=>x-levels[i]),lo=min(...gaps),hi=max(...gaps);
 const first=levels[0],last=h-levels.at(-1),hoop=p.outerHoop.closureGeometry;
 const db=d.stirrups.diameter,bounds=hoop.path.bounds,err=max(...hoop.path.segmentErrors);
 const span=bounds.max[0]-bounds.min[0]+2*err;
 const low=min(...offsets),high=max(...offsets),extent=high-low+db;
 const end=min(first+low,last-high)-db/2,between=lo-extent;
 needTie(n>=2&&n===p.stirrupDistribution.count&&[0,1].includes(firstPhase)&&lo>0&&max(first,last)<=lo/2+1e-10&&
  bounds.min[0]-err>low&&bounds.max[0]+err<high&&end>0&&between>0&&
  detail.status==='OK'&&Object.values(detail.checks).every(v=>v==='OK')&&
  detail.hookContacts===12*n&&detail.maxSupportedClear<.15&&
  p.crossTies.pieces.every(t=>closeTie(offsets[Number(t.sourceMark.slice(2))-1],t.planeOffset)),
  'GEOMETRY_'+id);
 const pairs=p.crossTies.assembly.checks.filter(x=>x.kind==='cross-tie-pair'&&x.marks[0].at(-1)===x.marks[1].at(-1));
 const contact=min(...pairs.map(v=>v.centerlineLowerBound-v.requiredDistance),detail.hoopCrossTieClearanceLowerBound,
  hoop.hookPair.centerlineLowerBound-db);
 needTie(pairs.length===30&&contact>0&&closeTie(d.aggregateMaxSize,.020),'LAYER');
 const lengthM=n*(hoop.geometricCutLength+p.crossTies.pieces.reduce((s,t)=>s+t.geometricLength,0)/2);
 return {id,floor:Number(id[1]),count:n,firstPhase,lastPhase:(firstPhase+n-1)%2,
  firstMm:mm(first),lastEdgeMm:mm(last),
  pitchMm:mm(hi),minPitchMm:mm(lo),endClearMm:mm(end),extentMm:mm(extent),
  interLevelMm:mm(between),layerGapMm:mm(contact),supportedClearMm:mm(detail.maxSupportedClear),
  parallelLowerMm:mm(lo-span-db),straightClearMm:mm(lo-db),massKg:lengthM*d.stirrups.unitMassKgPerM,
  hookContacts:detail.hookContacts,confinement:amounts(model,m,d,p,hi)};
}

function review(plan,model,columns,paths,create,odd=false){
 const {id,counts}=plan,offsets=plan.offsets.map(x=>x/1000);
 const members=map(model.members,'id'),bars=map(model.designDetails.reinforcement,'memberId');
 const dFor=k=>({...bars.get(k),...(counts?{crossTieHookSides:reversed}:{})});
 const cages=[],panels=[],interfaces=[],hooks=[],checked=new Set(),nextPhase=new Map();
 function prepare(k,length,count){
  const d=dFor(k),trial=create(d,{B:.675,H:.675,length,count,offsets});
  if(!checked.has(trial)){
   hooks.push(auditHooks36(d,trial.p));checked.add(trial);
  }
  return {d,trial};
 }
 // Propagate phase from each support up, without assuming the order of
 // member records. All 12-level panels preserve their entry phase for
 // the following column. Reversal within an even column permutes the
 // two translated layers. Both adjacent layer orders were checked.
 for(const c of columns.slice().sort((a,b)=>Number(a.id[1])-Number(b.id[1]))){
  const k=c.id,m=members.get(k),h=c.clear;
  const n=odd&&['C201','C211'].includes(k)?39:
   counts?.[Number(k[1])-1]??ceil(h/bars.get(k).stirrups.spacing/2-1e-10)*2;
  const start=k[1]==='1'?0:nextPhase.get(m.n1);
  const {d,trial}=prepare(k,h,n);
  needTie(d.startFabricationShape==='straight'&&d.endFabricationShape==='straight'&&
   !d.lapRequired&&d.start===0&&d.end===1&&faces(d).every(f=>f>=0),'COLUMN_END');
  const row=zone(model,m,d,trial,k,trial.p.stirrupDistribution.positions,offsets,start);
  needTie(!nextPhase.has(m.n2)&&(!start||n%2===0),'PHASE_STACK');
  nextPhase.set(m.n2,1-row.lastPhase);
  cages.push({...row,shearPitchMm:row.pitchMm});
 }
 const floors=new Set();
 for(const j of model.designDetails.connections){
  const node=j.nodeId,k=j.columnMemberId,m=members.get(k),h=j.jointPanelHeight;
  const {d,trial}=prepare(k,h,12),source=paths.get(node);
  const floor=Number(node[1]);
  const levels=counts?panelLevels36(id,h,source.beams):id==='nonuniform'?
   prior[floor-1].map(v=>v/1000):trial.p.stirrupDistribution.positions;
  const start=nextPhase.get(node);
  const panel=zone(model,m,d,trial,node,levels,offsets,start);
  const contact=panelClearance36(source,trial.p,node,levels,!floors.has(floor)||start===1,start);
  floors.add(floor);
  const beamCount=j.memberIds.filter(v=>v.startsWith('B')).length;
  needTie(beamCount===2||beamCount===3,'NO_FOUR_FACE_REDUCTION');
  const closedLimit=panel.confinement.scenarios[0].limitMm;
  const obstruction=id==='D13'?secondPlane36(source.beams,trial.p,closedLimit,start):null;
  panels.push({...panel,levelsMm:levels.map(mm),...contact,beamCount,reductionApplied:false,
   minimumClosedLevels:ceil(h*1000/closedLimit),obstruction});
  for(const key of j.memberIds.filter(v=>v.startsWith('C'))){
   const col=cages.find(c=>c.id===key),below=k===key;
   const pitchMm=below?col.lastEdgeMm+panel.firstMm:panel.lastEdgeMm+col.firstMm;
   const gapMm=pitchMm-panel.extentMm;
   const a=dFor(key),other=members.get(key);
   const lowPhase=below?col.lastPhase:panel.lastPhase,highPhase=below?panel.firstPhase:col.firstPhase;
   needTie((below?other.n2:other.n1)===node&&lowPhase!==highPhase&&panel.count%2===0&&
    a.bars.every((b,i)=>closeTie(b.y,d.bars[i].y)&&closeTie(b.z,d.bars[i].z))&&
    a.crossTieHookSides.every((s,i)=>s===d.crossTieHookSides[i])&&
    a.crossTieBarPairs.every((s,i)=>s===d.crossTieBarPairs[i])&&gapMm>0,'INTERFACE');
   col.shearPitchMm=max(col.shearPitchMm,pitchMm);
   // Include the end-to-start spacing of the physical hoop pair in
   // the parallel-bar aggregate screen. The envelope includes bends.
   const parallelLowerMm=pitchMm-(panel.minPitchMm-panel.parallelLowerMm);
   interfaces.push({node,member:key,below,pitchMm,gapMm,alternating:true,lowPhase,highPhase,parallelLowerMm,
    confinement:amounts(model,m,d,trial.p,pitchMm/1000)});
  }
 }
 needTie(cages.length===18&&panels.length===18&&interfaces.length===30&&
  hooks.length>0&&hooks.every(r=>stableHash(r)===stableHash(hooks[0])),'ZONE_COUNT');
 const rows=[...cages,...panels],sum=k=>rows.reduce((s,r)=>s+r[k],0);
 const minBeamGapMm=min(...panels.map(p=>p.witness.lowerMm));
 const minGapMm=min(...rows.flatMap(r=>[r.interLevelMm,r.layerGapMm]),minBeamGapMm,...interfaces.map(i=>i.gapMm));
 const parallelLowerMm=min(...rows.map(r=>r.parallelLowerMm)),straightClearMm=min(...rows.map(r=>r.straightClearMm));
 const threshold=20*4/3,interfaceParallelLowerMm=min(...interfaces.map(l=>l.parallelLowerMm));
 const allParallelLowerMm=min(parallelLowerMm,interfaceParallelLowerMm);
 const aggregate={nominalMm:20,requiredMm:threshold,straightClearMm,parallelLowerMm,
  interfaceParallelLowerMm,allParallelLowerMm,
  parallelScreen:straightClearMm<threshold?'NG':allParallelLowerMm>=threshold?'OK':'NOT_CHECKED',
  crossingAndPlacement:'NOT_CHECKED'};
 const panelConfinement={
  maxPitchMm:max(...panels.map(p=>p.pitchMm)),closedLimitMm:panels[0].confinement.scenarios[0].limitMm,
  secondPlaneBlocked:panels.filter(p=>p.obstruction?.obstructed).length,
  scenarios:[0,1,3].map((crossTieLegs,i)=>{
   const amounts=panels.map(p=>p.confinement.scenarios[i]);
   const over=amounts.filter(a=>a.areaStatus==='NG').length;
   return {crossTieLegs,limitMm:amounts[0].limitMm,areaMm2:amounts[0].areaMm2,
    maxRatio:max(...amounts.map(a=>a.ratio)),panelNG:over,axisNG:2*over,qualified:false};
  }),
  geometryEvidence:'ALTERNATING_HOOKS_SAME_SIZE_AND_PITCH',credit:'CONDITIONAL_ONLY',
  holds:['ACTUAL_HOOK_FIXITY','MATERIAL_TESTS','PLACEMENT_TOLERANCE','SEISMIC_REVIEW']};
 const tolerance=[1,2].map(eachMm=>({eachMm,unintendedGapLowerMm:minGapMm-2*eachMm,
  parallelLowerMm:allParallelLowerMm-2*eachMm,hookFixity:'NOT_CHECKED'}));
 return {id,status:'REVIEW_REQUIRED',geometryStatus:'OK',panelConfinement,tolerance,diameterMm:mm(dFor('C201').stirrups.diameter),
  offsetsMm:plan.offsets.slice(),firstSides:dFor('C201').crossTieHookSides.slice(),hooks:hooks[0],
  columns:cages,panels,interfaces,minGapMm,minBeamGapMm,aggregate,
  levels:sum('count'),hookContacts:sum('hookContacts'),massKg:sum('massKg'),
  shearPitchMm:max(...cages.map(c=>c.shearPitchMm)),
  holds:['PLACEMENT_TOLERANCE','CONCRETE_FLOW','SEISMIC_MATERIALS','DESIGN_REVIEW'],
  designTransferAllowed:false,appliedToModel:false,fabricationApproved:false};
}

// Deliberately retain a rejected larger-bar probe. A single collision at
// C201 precludes this arrangement and no capacity is claimed for it.
function rejected16(model,columns,create){
 const {model:trial}=resizedLayout(model,16,createRc31Model({...studyOptions('R35'),columnHoop:16,closureSeparation:.019})),m=columns.find(c=>c.id==='C201');
 const d=trial.designDetails.reinforcement.find(b=>b.memberId===m.id);
 const {detail}=create({...d,crossTieHookSides:reversed},
  {B:m.B,H:m.H,length:m.clear,count:28,offsets:[.0172,.0172,.0172,-.0172,-.0172,-.0172]});
 const w=detail.hoopCrossTieWitness;
 needTie(detail.status==='NG'&&detail.checks.outerCrossTie==='NG'&&w?.upperBound<0,'REJECTION');
 return {id:'D16',member:m.id,status:'NG',pitchMm:mm(m.clear/28),mark:w.mark,
  upperGapMm:mm(w.upperBound),checks:detail.checks,appliedToModel:false,designTransferAllowed:false};
}

export function layouts36(model,columns,progress,alternative,odd=false,shape){
 needTie(!odd||alternative?.designDetails?.reinforcement?.filter(d=>d.memberId.startsWith('C'))
  .every(d=>closeTie(d.tieClosureSeparation,.0152)),'ODD_CONFIGURATION');
 const other=alternative??createRc31Model({...studyOptions('R35'),columnHoop:13,closureSeparation:.016});
 const {model:trial,...changes}=resizedLayout(model,13,other),trialHash=stableHash(trial);
 const create=detailCages(shape),geometry=[];
 for(const frame of alternative?[trial]:[model,trial]){
  const bars=map(frame.designDetails.reinforcement,'memberId');
  const paths=new Map(frame.designDetails.connections.map(j=>[j.nodeId,panelPaths36(frame,j,bars.get(j.columnMemberId))]));
  for(const plan of plans.filter(v=>(v.id==='D13')===(frame===trial))){
   progress(geometry.length,'geometry-'+plan.id);
   geometry.push(review(alternative?alternate13:plan,frame,columns,paths,create,odd));
  }
 }
 const rejected=alternative?[]:[rejected16(model,columns,create)];
 needTie(stableHash(trial)===trialHash,'TRIAL_CHANGED');
 const bars=map(trial.designDetails.reinforcement,'memberId');
 const sections13=columns.map(c=>{
  const d=bars.get(c.id);
  return {...c,bars:d.bars,tie:d.stirrups};
 });
 return {geometry,sections13,changes,rejected};
}

// Standalone comparator for this 3-storey layout with different beam
// dimensions. Reconstruct both frames. No caller can pass a strength,
// material grade, joint path, checked flag or an existing design result.
export function reviewD13Geometry36(options){
 const base=studyOptions('R35'),expected=Object.keys(base.beamDimensions);
 const dims=options?.beamDimensions;
 needTie(dims&&typeof dims==='object'&&Object.keys(dims).length===expected.length&&
  stableHash({...options,beamDimensions:base.beamDimensions})===stableHash(base),'OPTIONS');
 const checked=studyOptions('R35');
 for(const id of expected){
  const b=dims[id];
  needTie(Object.hasOwn(dims,id)&&b&&Object.keys(b).sort().join()==='B,H,fck'&&
   b.fck===40&&Number.isFinite(b.B)&&b.B>=200&&b.B<=500&&
   Number.isFinite(b.H)&&b.H>=500&&b.H<=950,'BEAM_DIMENSIONS');
  checked.beamDimensions[id]={B:b.B,H:b.H,fck:b.fck};
 }
 const unavailable={id:'D13',status:'REVIEW_REQUIRED',geometryStatus:'NOT_CHECKED',
  columns:[],panels:[],interfaces:[],holds:[],appliedToModel:false,designTransferAllowed:false,
  fabricationApproved:false};
 try{
  const original=createRc31Model(checked);
  const columns=[...seismicMembers(original).values()].filter(c=>c.column);
  const candidate=createRc31Model({...checked,columnHoop:13,closureSeparation:.016});
  const {model,...changes}=resizedLayout(original,13,candidate);
  const bars=map(model.designDetails.reinforcement,'memberId'),paths=new Map();
  for(const j of model.designDetails.connections){
   try{paths.set(j.nodeId,panelPaths36(model,j,bars.get(j.columnMemberId)));}
   catch(e){unavailable.holds.push({node:j.nodeId,reason:e.message});}
  }
  if(unavailable.holds.length)return unavailable;
  const plan=stableHash(base)===stableHash(checked)?plans.at(-1):alternate13;
  return {...review(plan,model,columns,paths,detailCages()),changes};
 }catch(e){
  return {...unavailable,holds:[{reason:e.message}]};
 }
}
