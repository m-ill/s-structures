// KDS 14 20 80 §§1.5, 4.5.4, 4.6.2. Rebuild the complete stack.
// Ash includes geometrically eligible cross ties in the SPECIFIED assembly
// only. This never gives them Vs, approves installation or alters a Book.
import {stableHash} from '../../core/stableHash.js';
import {validateCatalogMaterial} from '../../materials/rebarProductCatalog.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {kdsJointHoopQuantity} from '../connection/kdsJointHoopQuantity.js';
import {jointCrossTieTopology} from '../connection/jointCrossTieTopology.js';
import {frameHash} from './analysis.js';
import {bentBarPath3d} from '../rc/bentBarPath3d.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';
import {detailCages} from './rc34DetailCage.js';
import {seismicMembers} from './rc34SeismicJointSection.js';
import {layouts36} from './rc36TieGeometry.js';
import {auditHooks36} from './rc36TieHooks.js';
import {require37 as need,basisSame37,basis37,trial37,sameFrame37} from './rc37Model.js';

const {abs,max,min,hypot}=Math;
const mm=x=>x*1000, same=(a,b)=>Number.isFinite(a)&&abs(a-b)<1e-7;
const close=(a,b,key)=>need(same(a,b),key);
const grids=['00','01','02','10','11','12'];
const sides=['right','right','right','left','left','left'];
const offsets=[15.6,15.6,15.6,-15.6,-15.6,-15.6];
const targets=['2:7','3:8','4:9','11:12','13:14','15:16'];
const outer=2*126.7, db=12.7, core=675-2*40, hc=core-db;
const index=(rows,key='id')=>new Map(rows.map(v=>[v[key],v]));
const limits=Object.freeze({hxMm:350,maxPitchMm:114.6,minimumColumnClearMm:40,
 hookExtensionMm:76.2,minimumInsideDiameterMm:50.8,maximumSupportClearMm:150});
const restricted=()=>({status:'REVIEW_REQUIRED',materialTestsVerified:false,fieldFixityVerified:false,
 fabricationApproved:false,designTransferAllowed:false,appliedToModel:false,creditedShearLegs:0});

// Check both directions even when their areas happen to be equal. Read
// the body coordinates from the bent paths, not the longitudinal bar grid.
function detailProof(g,d){
 const bar={...d,crossTieHookSides:sides};
 const {p,detail}=detailCages({bodyFactor:3})(bar,{B:.675,H:.675,length:.81,count:12,offsets:offsets.map(x=>x/1000)});
 need(detail.status==='OK'&&Object.values(detail.checks).every(x=>x==='OK'),'TEMPLATE');
 const bends=p.outerHoop.closureGeometry.path.primitives.filter(v=>v.kind==='arc');
 need(bends.length===5&&bends.every((v,i)=>same(mm(v.radius)-db/2,(i===0||i===4?2:3)*db)),'BODY_BEND');
 const hooks=auditHooks36(bar,p);
 need(stableHash(hooks)===stableHash(g.hooks)&&hooks.shearCredit==='NOT_ESTABLISHED','TEMPLATE_HOOKS');
 const top=jointCrossTieTopology(p,{hcB:hc/1000,hcH:hc/1000});
 need(top.status==='OK'&&top.phases.length===2&&top.nominalHx<=.35,'TOPOLOGY');
 const phases=top.phases.map(({phase,directions})=>{
  const pieces=hooks.phases[phase];
  const paths=pieces.map((t,i)=>{
   const dir=directions.find(u=>u.steelDirection===(i<3?'H':'B'));
   const body=dir.ties.find(v=>v.mark===t.mark);
   need(body?.sourceMark==='CT'+(i+1)&&t.axis===(i<3?'X':'Y')&&t.phase===phase&&
    t.anchorGeometry==='OK'&&t.creditedShearLegs===0&&t.ends.map(x=>x.bar).join(':')===targets[i],'TIE_IDENTITY');
   close(t.offsetMm,offsets[i],'OFFSET');
   for(const [end,e] of t.ends.entries()){
    need(e.angle===(end===phase?135:90)&&e.tailMm+1e-8>=6*db&&
     e.insideRadiusMm+1e-8>=2*db&&e.contactFraction>=-1e-8&&e.contactFraction<=1+1e-8,
     'HOOK_CONTACT');
    close(e.edgeMm,40,'HOOK_COVER');
   }
   return {mark:body.sourceMark,axis:t.axis,barPair:targets[i],bodyMm:mm(body.position),
    offsetMm:t.offsetMm,side:t.side,hookAtFirst:t.ends[0].angle,hookAtSecond:t.ends[1].angle,
    tailMm:t.ends.map(e=>e.tailMm),insideDiameterMm:t.ends.map(e=>2*e.insideRadiusMm)};
  });
  const gaps=directions.map(dir=>{
   need(dir.positions.length===5&&dir.ties.length===3,'LEG_COUNT');
   const positions=dir.positions.map(mm);
   close(positions[0],-hc/2,'MIN_BODY');close(positions[4],hc/2,'MAX_BODY');
   const distances=positions.slice(1).map((x,i)=>x-positions[i]);
   need(min(...distances)>db&&max(...distances)<=350,'HX');
   return max(...distances);
  });
  return {phase,paths,hxMm:max(...gaps)};
 });
 const hxMm=max(...phases.map(t=>t.hxMm));
 close(hxMm,mm(top.nominalHx),'NOMINAL_HX');
 // Project the actual centre lines in local y,z. Decimillimetre
 // rounding is for drawing only and never enters a distance check.
 const yz=point=>{
  const pair=point.slice(-2);
  need(pair.length===2&&pair.every(x=>Number.isFinite(x)&&abs(x)<.3375),'PLAN_COORDINATE');
  return pair.map(v=>Math.round(v*10000)/10);
 };
 const plan={bars:d.bars.map(b=>yz([0,b.y,b.z])),
  hoop:p.outerHoop.closureGeometry.path.points.map(yz),
  phases:phases.map(({phase,paths})=>paths.map(({mark})=>{
   const path=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===phase&&t.sourceMark===mark);
   need(path.length===1&&path[0].points.length>4,'PLAN');
   const body=path[0].path.primitives[2],horizontal=Number(mark.slice(2))<4;
   const long=horizontal?1:2,short=horizontal?2:1;
   need(body.kind==='line'&&min(body.start[long],body.end[long])<-.25&&
    max(body.start[long],body.end[long])>.25&&same(body.start[short],body.end[short])&&
    abs(body.start[short])<.25,'ORTHOGONAL_BODY');
   return path[0].points.map(yz);
  }))};
 return {phases,hxMm,plan,outerHookGapMm:hooks.outerHookGapMm,
  hookInsideMm:25.4,bodyInsideMm:38.1,outerHookAngles:[...p.outerHoop.closureGeometry.hookAngles],closureMm:15.2,corner:d.tieClosureCorner};
}

// Enclose the gap for *adjacent outer hoops* by resampling the real
// three-dimensional bends. Every point of the upper hoop lies above
// every point of the lower one, so translation to a larger pitch cannot
// reduce their separation. No claim is made for concrete flow past CTs.
function outerClearance(bar,pitchMm){
 const {p}=detailCages({bodyFactor:3})(bar,{B:.675,H:.675,length:.81,count:12,offsets:offsets.map(x=>x/1000)});
 const {points,segmentErrors,status}=bentBarPath3d(p.outerHoop.closureGeometry.path.primitives,{maxAngle:Math.PI/240});
 need(status==='OK'&&pitchMm>mm(max(...points.map(v=>v[0]))-min(...points.map(v=>v[0]))),'PITCH');
 function translated(eachMm){
  const shifted=points.map(([x,y,z])=>[x+(pitchMm-2*eachMm)/1000,y,z]);
  let lowMm=Infinity,highMm=Infinity;
  for(let i=1;i<points.length;i++)for(let j=1;j<points.length;j++){
   const {distance}=segmentClosest(points[i-1],points[i],shifted[j-1],shifted[j]);
   const error=mm(segmentErrors[i-1]+segmentErrors[j-1]);
   lowMm=min(lowMm,mm(distance)-db-error);highMm=min(highMm,mm(distance)-db+error);
  }
  need(lowMm<=highMm&&highMm-lowMm<.004,'BEND_ENCLOSURE');
  return {eachMm,lowMm,highMm};
 }
 const nominal=translated(0),sensitivity=[translated(.1),translated(.33)];
 need(nominal.lowMm>80/3&&sensitivity[0].lowMm>80/3&&sensitivity[1].highMm<80/3,'BEND_CLEARANCE');
 return {pitchMm,...nominal,sensitivity};
}

// Exposed for negative tests. This only rejects inconsistent repeats. It
// cannot confer credit. Credit is computed from internally rebuilt paths.
export function checkRepeat37(lower,upper,pitchMm){
 need(Number.isFinite(pitchMm)&&pitchMm>0&&pitchMm<=limits.maxPitchMm+1e-8&&
  lower.phase+upper.phase===1&&[lower,upper].every(g=>[0,1].includes(g.phase)&&g.paths.length===6),
  'REPEAT');
 for(let i=0;i<6;i++){
  const a=lower.paths[i],b=upper.paths[i];
  need([a,b].every(r=>r.barPair===targets[i]&&r.mark==='CT'+(i+1)&&r.axis===(i<3?'X':'Y')&&
   ['left','right'].includes(r.side)&&r.tailMm.length===2&&r.insideDiameterMm.length===2&&
   r.tailMm.every(x=>Number.isFinite(x)&&x>=limits.hookExtensionMm-1e-8)&&
   r.insideDiameterMm.every(x=>Number.isFinite(x)&&x>=limits.minimumInsideDiameterMm-1e-8))&&
   a.side!==b.side&&a.hookAtFirst!==b.hookAtFirst&&a.hookAtSecond!==b.hookAtSecond&&
   a.hookAtFirst===b.hookAtSecond&&a.hookAtSecond===b.hookAtFirst&&
   [a.hookAtFirst,a.hookAtSecond].sort().join()==='135,90','ALTERNATE_END');
  close(pitchMm+b.offsetMm-a.offsetMm,pitchMm,'SAME_PITCH');
 }
}

// Do not use the arithmetic mean of nonuniform spacings. The larger of
// the two adjacent pitches governs each plane. The two transitions are
// included on both sides of the physical joint.
function quantity(row,proof,pitchMm){
 const s=pitchMm/1000;
 const credit={status:'OK',diameter:.0127,spacing:s,hx:proof.hxMm/1000,directions:[]};
 for(const [axis,steelDirection] of [['X','H'],['Y','B']]){
  const n=min(...proof.phases.map(p=>p.paths.filter(t=>t.axis===axis).length));
  need(n===3,'CT_COUNT');
  credit.directions.push({steelDirection,additionalArea:n*126.7e-6});
 }
 const q=kdsJointHoopQuantity({B:.675,H:.675,cover:.04,diameter:.0127,spacing:s,
  longitudinalDiameter:.0191,fck:40,fy:500,area:126.7e-6,transverseCredit:credit});
 need(q.status==='OK'&&!q.reductionApplied&&q.directions.length===2&&q.criteria.every(c=>c.status==='OK'),'HOOP_LIMIT');
 close(mm(q.spacingLimit),limits.maxPitchMm,'SPACING_LIMIT');
 close(mm(q.hx),row.confinement.hxMm,'HX_CHECK');
 const eq3=.30*pitchMm*hc*(40/500)*((675/core)**2-1),eq4=.09*pitchMm*hc*(40/500);
 const requiredMm2=max(eq3,eq4),outerOnly=requiredMm2>outer?'NG':'OK';
 const directions=q.directions.map(r=>{
  const providedMm2=r.providedArea*1e6;
  close(r.equations[0].requiredArea*1e6,eq3,'EQUATION_3');
  close(r.equations[1].requiredArea*1e6,eq4,'EQUATION_4');
  close(providedMm2,633.5,'AREA');
  close(r.ratio,requiredMm2/providedMm2,'AREA_RATIO');
  return {axis:r.steelDirection==='H'?'X':'Y',governing:r.governingEquation,requiredMm2,
   providedMm2,ratio:r.ratio,outerOnly,detail:r.status};
 }).sort((a,b)=>a.axis<b.axis?-1:1);
 return {pitchMm,eq3,eq4,requiredMm2,providedMm2:633.5,ratio:requiredMm2/633.5,
  // A single leg can close the arithmetic deficit and still breach hx.
  // The physical layout always retains all three CTs per direction.
  extraForAreaOnly:max(0,Math.ceil(requiredMm2/126.7-1e-10)-2),directions,outerOnly,
  criteria:q.criteria.map(r=>({id:r.id,ratio:r.ratio})),calculated:'OK'};
}

function checkLongitudinal(m,d,j,beamMembers){
 const bars=d.bars;
 need(d.barProductGrade==='SD400S'&&d.stirrupProductGrade==='SD500S'&&bars.length===16&&
  bars.every(b=>same(mm(b.diameter),19.1))&&d.crossTieBarPairs.join()===targets.join()&&
  j.jointCrossTieBarPairs.join()===targets.join()&&j.jointTieClosure==='seismic-135'&&
  j.reinforcement.legs===2&&j.reinforcement.designation==='D13'&&j.barAreaBasis==='specified-nominal'&&
  j.jointHoopForm==='closed-rectangular-two-leg'&&j.jointCrossTiePattern==='alternating-hook-side',
  'JOINT_REBAR');
 need(j.barProductGrade==='SD500S','JOINT_GRADE');
 validateCatalogMaterial(j,'bar',resolveMaterialRecord(m,j.reinforcement.materialId));
 for(const [a,b]of [[j.jointWidth,.675],[j.jointDepth,.675],[j.jointCover,.04],
  [j.jointHookTail,.0762],[j.jointBendInsideRadius,.0254],[j.jointClosureSeparation,.0152],
  [j.reinforcement.area,126.7e-6],[j.reinforcement.diameter,.0127]])close(a,b,'PANEL_SHAPE');
 need(beamMembers.length>=2&&beamMembers.length<=3&&
  beamMembers.every(t=>!t.column&&t.B<.75*j.jointWidth),'NO_REDUCTION');
 close(max(...beamMembers.map(t=>t.H)),j.jointPanelHeight,'PANEL_HEIGHT');
 let clear=Infinity;
 for(const [i,a]of bars.entries())for(const b of bars.slice(i+1)){
  clear=min(clear,mm(hypot(a.y-b.y,a.z-b.z)-(a.diameter+b.diameter)/2));
 }
 need(clear>=max(40,1.5*19.1,4/3*20),'BAR_CLEAR');
 return clear;
}

function buildStack(g,proof,model,members,grid){
 const sections=index(g.columns),panels=index(g.panels),details=index(model.designDetails.reinforcement,'memberId');
 const joints=index(model.designDetails.connections,'nodeId'),nodes=index(model.nodes);
 const sequence=[],rows=[],joins=[];
 for(const floor of [1,2,3]){
  const key=floor+grid,id='N'+key,col='C'+key;
  const j=joints.get(id),c=members.get(col),panel=panels.get(id),column=sections.get(col);
  const beams=j.memberIds.map(k=>members.get(k)).filter(v=>!v.column);
  const clear=checkLongitudinal(model,details.get(col),j,beams);
  const center=mm(nodes.get(id).z),height=mm(j.jointPanelHeight);
  need(c.nodes[1]===id&&j.columnMemberId===col&&j.restraint==='rigid'&&
   panel.anchorage==='OK'&&panel.beamCount===beams.length&&panel.pairs===1848&&
   panel.witness.lowerMm>0&&panel.longitudinalClearMm>=panel.requiredLongitudinalMm,'JOINT_PATHS');
  for(const zone of [column,panel]){
   const inside=zone===panel,length=inside?height:mm(c.clear),first=zone.firstMm;
   const positions=inside?zone.levelsMm.slice():Array.from({length:zone.count},(_,i)=>(i+.5)*length/zone.count);
   const base=center-height/2-(inside?0:length);
   close(base,rows.at(-1)?.endMm??0,'CONTINUOUS_COLUMN');
   close(positions[0],first,'FIRST');close(length-positions.at(-1),zone.lastEdgeMm,'LAST');
   need(zone.firstPhase===sequence.length%2&&zone.hookContacts===positions.length*12&&
    max(first,zone.lastEdgeMm)<=zone.minPitchMm/2+1e-8&&zone.supportedClearMm<150&&
    zone.endClearMm>0&&zone.interLevelMm>0&&zone.layerGapMm>0&&zone.parallelLowerMm>=80/3,'ZONE');
   const template=inside?j:details.get(col),phase=proof.phases[zone.firstPhase];
   const starts=inside?template.jointCrossTieHookSides:template.crossTieHookSides;
   const planes=inside?template.jointCrossTiePlaneOffsets:template.crossTiePlaneOffsets;
   need(starts.length===6&&planes.length===6&&phase.paths.every((p,i)=>
    p.side===starts[i]&&same(p.offsetMm,mm(Number(planes[i])))),'BOOK_OFFSETS');
   const row={id:zone.id,floor,grid,inside,baseMm:base,endMm:base+length,lengthMm:length,
    count:zone.count,firstPhase:zone.firstPhase,lastPhase:zone.lastPhase,positionsMm:positions,
    minLongitudinalMm:clear,maxSupportedMm:zone.supportedClearMm,contactCount:zone.hookContacts,
    minParallelMm:zone.parallelLowerMm,gapMm:min(zone.interLevelMm,zone.layerGapMm),
    minPitchMm:zone.minPitchMm,internalPitchMm:zone.pitchMm,
    requiredEndLengthMm:max(675,mm(c.clear)/6,450),
    ...(inside?{beams:beams.map(t=>t.id),column:col,beamGapMm:panel.witness.lowerMm,
      beamWitness:panel.witness,barClearMm:panel.longitudinalClearMm,anchorage:panel.anchorage}:{}),
    locations:[]};
   for(const [i,z] of positions.entries()){
    const phase=sequence.length%2,at=base+z,previous=sequence.at(-1),pitch=previous?at-previous.at:null;
    if(previous){
     checkRepeat37(proof.phases[previous.phase],proof.phases[phase],pitch);
     previous.place.aboveMm=pitch;
     if(previous.row.id!==zone.id){
      const lower=previous.row.id,upper=zone.id;
      const link=g.interfaces.find(t=>t.node===(inside?upper:lower)&&t.member===(inside?lower:upper));
      need(link?.alternating&&link.lowPhase===previous.phase&&link.highPhase===phase&&
       link.gapMm>0&&link.parallelLowerMm>=80/3,'BOUNDARY');
      close(link.pitchMm,pitch,'EDGE_PITCH');
      joins.push({lower,upper,pitchMm:pitch,lowPhase:previous.phase,highPhase:phase,
       gapMm:link.gapMm,parallelMm:link.parallelLowerMm,ctPitchMm:pitch});
     }
    }
    const place={level:i+1,zMm:z,phase,belowMm:pitch,aboveMm:null};
    sequence.push({at,phase,row,place});row.locations.push(place);
   }
   need(sequence.at(-1).phase===row.lastPhase,'LAST_PHASE');
   rows.push(row);
  }
 }

 need(rows.length===6&&joins.length===5,'STACK');
 for(const row of rows){
  const zone=(row.inside?panels:sections).get(row.id);
  const interior=row.locations.slice(1).map(t=>t.belowMm);
  close(min(...interior),zone.minPitchMm,'MIN_PITCH');close(max(...interior),zone.pitchMm,'MAX_PITCH');
  for(const r of row.locations){
   const s=max(r.belowMm??0,r.aboveMm??0);
   r.governingMm=s;r.requiredMm2=max(.3*((675/core)**2-1),.09)*s*hc*40/500;
   need(r.requiredMm2<633.5,'AREA_AT_LEVEL');
  }
  const s=max(...row.locations.map(t=>t.governingMm));
  if(!row.inside)close(s,zone.shearPitchMm,'SHEAR_PITCH');
  Object.assign(row,quantity(zone,proof,s));
 }
 return {rows,joins,levels:sequence.length};
}

// An exported PDF/JSON or a Book alone cannot substitute for the rebuilt
// geometry. Reject deserialised, partial and subsequently edited schedules.
const validated=new WeakMap();
export function assertDetail37(detail){
 need(validated.has(detail)&&validated.get(detail)===stableHash(detail),'DETAIL_CHANGED');
}

export function jointDetails37(originalFrame=false,progress=()=>{}){
 need(typeof originalFrame==='boolean','OPTION');
 const model=originalFrame?sameFrame37():trial37(),basis=originalFrame?basisSame37():basis37();
 const source=frameHash(model),members=seismicMembers(basis),cols=[...members.values()].filter(v=>v.column);
 const {geometry:[g],changes}=layouts36(basis,cols,progress,model,true,{bodyFactor:3});
 need(g.geometryStatus==='OK'&&g.aggregate.parallelScreen==='OK'&&g.interfaces.length===30&&
  g.offsetsMm.every((x,i)=>same(x,offsets[i]))&&g.firstSides.join()===sides.join(),'DETAIL_SCOPE');
 const bar=model.designDetails.reinforcement.find(d=>d.memberId==='C100');
 const proof=detailProof(g,bar);
 const stacks=grids.map(grid=>buildStack(g,proof,model,members,grid));
 const rows=stacks.flatMap(t=>t.rows),joins=stacks.flatMap(t=>t.joins);
 const columns=rows.filter(r=>!r.inside),panels=rows.filter(r=>r.inside);
 const levels=stacks.reduce((a,t)=>a+t.levels,0);
 const contacts=rows.reduce((a,t)=>a+t.contactCount,0);
 need(rows.length===36&&panels.length===18&&levels===g.levels&&contacts===levels*12&&
  frameHash(model)===source,'COVERAGE');
 const declaration={main:'SD400S',transverse:'SD500S',gradeBasis:'SPECIFIED_ONLY',outer:'D13',ties:'D13',
  hookInsideMm:25.4,bodyInsideMm:38.1,coverMm:40,aggregateMm:20,frame:source,closureMm:15.2,firstSides:sides.slice(),offsetsMm:offsets.slice(),
  pairs:targets.slice(),layout:rows.map(r=>[r.id,r.firstPhase,r.positionsMm.map(v=>Math.round(v*1e6))]),
  stationUnit:'1e-6 mm',units:'mm'};
 const atPitch=panels.map(p=>p.requiredMm2);
 // Each of three straight CT bodies in either direction spans all
 // three bodies of the other direction in both hook phases. These
 // clearances are physical observations, not parallel-bar rules.
 const separation=offsets[0]-offsets[3];
 const crossed=zones=>min(...zones.map(t=>t.minPitchMm))-separation-db;
 const crossings={sameLevelMm:separation-db,columnAdjacentMm:crossed(columns),
  panelAdjacentMm:crossed(panels),interfaceAdjacentMm:min(...joins.map(v=>v.pitchMm))-separation-db,
  atLevel:9*levels,betweenLevels:9*(levels-6),placement:'NOT_CHECKED'};
 need(min(crossings.sameLevelMm,crossings.columnAdjacentMm,crossings.panelAdjacentMm,
  crossings.interfaceAdjacentMm)>0,'ORTHOGONAL_GAP');
 // KDS 14 20 01 §3.1.1(2)④ 다, conservative individual-bar screen.
 // No compaction waiver. A passing parallel check cannot clear these
 // crossings. Count pairs, not rejected joints or independent failures.
 const threshold=4*declaration.aggregateMm/3;
 const steps=rows.flatMap(r=>r.locations.slice(1).map(x=>({s:x.belowMm,panel:r.inside})));
 const pitches=[...steps,...joins.map(v=>({s:v.pitchMm,panel:false}))];
 need(pitches.length===levels-6&&pitches.every(t=>t.s>separation+db),'INTERVALS');
 const blocked=pitches.filter(t=>t.s-separation-db<threshold);
 // Changing a constant offset alone cannot fit both gaps. Their sum
 // at a given pitch s is s - 2db regardless of the chosen separation.
 const pitchNeededMm=2*(threshold+db);
 const screen={basis:'INDIVIDUAL_CT_CROSSINGS',compactionWaiver:false,thresholdMm:threshold,
  panelsBelow:panels.filter(t=>min(crossings.sameLevelMm,t.minPitchMm-separation-db)<threshold).length,
  sameBelow:crossings.sameLevelMm<threshold?crossings.atLevel:0,adjacentBelow:blocked.length*9,
  panelSameBelow:panels.reduce((a,t)=>a+t.count*9*Number(crossings.sameLevelMm<threshold),0),
  panelAdjacentBelow:blocked.filter(t=>t.panel).length*9,
  adjacentBelowAggregate:pitches.filter(t=>t.s-separation-db<declaration.aggregateMm).length*9,
  pitchNeededMm,panelIntervals:steps.filter(t=>t.panel).length,
  offsetAloneInsufficient:steps.filter(t=>t.panel&&t.s<pitchNeededMm).length};
 screen.status=screen.sameBelow||screen.adjacentBelow?'NG':'NOT_CHECKED';
 need(screen.panelsBelow===18&&screen.adjacentBelow>0,'PLACEMENT_SCREEN');
 crossings.screen=screen;
 const closestOuter=outerClearance(bar,min(...rows.map(r=>r.minPitchMm),...joins.map(j=>j.pitchMm)));
 const summary={panels:panels.length,axes:2*panels.length,levels,contacts,
  panelLevels:panels.reduce((s,p)=>s+p.count,0),beamPairs:g.panels.reduce((s,p)=>s+p.pairs,0),
  outerOnlyNg:panels.filter(r=>r.outerOnly==='NG').length,
  specifiedNg:panels.filter(r=>r.calculated!=='OK').length,
  peakRequiredMm2:max(...atPitch),providedMm2:633.5,peakRatio:max(...atPitch)/633.5,
  minGapMm:g.minGapMm,minBeamGapMm:g.minBeamGapMm,aggregate:g.aggregate,closestOuter,crossings,
  maxSupportedMm:max(...rows.map(r=>r.maxSupportedMm)),minimumMainClearMm:min(...rows.map(r=>r.minLongitudinalMm)),
  maxPitchMm:max(...rows.map(r=>r.pitchMm)),massKg:g.massKg,interfaceCount:joins.length,
  maxInterfaceMm:max(...joins.map(t=>t.pitchMm)),checkedIntervals:levels-6,
  alternateEndsChecked:6*(levels-6),hxMm:proof.hxMm,
  movementsMm:[.1,1,2].map(each=>({each,nonContactMargin:g.minGapMm-2*each,
   parallelMargin:g.aggregate.allParallelLowerMm-80/3-2*each}))};
 const result={schema:'rc37-joint-schedule-v1',...restricted(),source,originalFrame,changes,limits,summary,
  schedule:stableHash(declaration),declaration,proof,columns,panels,joins,
  excluded:['MATERIAL_CERTIFICATES','AS_BUILT_FIXITY','PLACEMENT_AND_CONSOLIDATION',
   'SLAB_PARTICIPATION','SITE_ACTIONS','FOUNDATION_INTERACTION','ENGINEERING_REVIEW']};
 validated.set(result,stableHash(result));
 return result;
}
