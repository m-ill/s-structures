import {evaluateJointCongestion} from '../connection/jointCongestion.js';
import {evaluateJointHookAnchorage} from '../connection/jointHookAnchorage.js';
import {jointTransverseLongitudinalAssembly} from '../connection/jointTransverseLongitudinalAssembly.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';
import {panelWitness} from './rc34DetailGeometry.js';
import {needTie,closeTie} from './rc36TieHooks.js';

const {min,max,abs,hypot}=Math;

// Recompute actual longitudinal paths after changing the hoop diameter.
// Reject shortened, curved, discontinuous or unidentified column steel.
export function panelPaths36(model,j,d){
 const g=evaluateJointCongestion(model,j),a=evaluateJointHookAnchorage(model,j);
 needTie(g.status==='OK'&&a.status==='OK'&&g.barPaths?.length===38&&
  g.pathCoordinates==='column-local-y,z,x; metres from joint node'&&
  g.minimumClearance>=.020*4/3-1e-10&&new Set(g.barPaths.map(b=>b.id)).size===38,
  'JOINT_PATHS_'+(g.reason??g.status)+'_ANCHORAGE_'+(a.reason??a.status));
 const h=j.jointPanelHeight;
 for(const [i,bar] of d.bars.entries()){
  const id=d.memberId+':B'+(i+1),p=g.barPaths.find(b=>b.id===id||b.continuationIds?.includes(id));
  const line=p?.segments[0];
  needTie(p?.segments.length===1&&p.sagitta===0&&closeTie(p.diameter,bar.diameter)&&
   line.every(([y,z])=>closeTie(y,bar.y)&&closeTie(z,bar.z))&&
   closeTie(line[0][2],-h/2)&&closeTie(line[1][2],h/2),'PANEL_COLUMN');
 }
 const beams=g.barPaths.filter(b=>b.id.startsWith('B'));
 needTie(beams.length===22&&beams.every(b=>b.segments.length>0&&b.sagitta===0&&
  b.segmentErrors.length===b.segments.length&&b.segmentErrors.every(v=>v===0)&&
  b.segments.every(line=>line.length===2&&line.every(q=>q.every(Number.isFinite)&&
   closeTie(q[2],b.segments[0][0][2])))),'PANEL_BEAM');
 return {g,beams,anchorage:a.status};
}

// Candidate only. Put a level midway between successive beam steel planes,
// on a half-mm grid. Clamp the outside two gaps of the dense D10 variant
// to 83 mm for full (unreduced) confinement. Test every physical bar later.
export function panelLevels36(id,height,beams){
 const z=[...new Set(beams.map(b=>b.segments[0][0][2]+height/2))].sort((a,b)=>a-b);
 needTie(z.length===11&&z[0]>0&&z.at(-1)<height,'BEAM_PLANES');
 const end=id==='D13'?28:17;
 const interior=z.slice(1).map((v,i)=>Math.round(1000*(v+z[i]))/2);
 interior[0]=min(interior[0],end+83);
 interior[interior.length-1]=max(interior.at(-1),1000*height-end-83);
 return [end,...interior,1000*height-end].map(v=>v/1000);
}

function singleton(p,level,x,firstPhase) {
 const distribution={status:'OK',explicitEnds:true,count:1,first:x,last:x,
  positions:[x],spacing:p.stirrupDistribution.spacing};
 const pieces=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===(level+firstPhase)%2)
  .map(t=>({...t,sourceIndexOffset:level,distribution}));
 needTie(pieces.length===6,'PHASE');
 return {...p,stirrupDistribution:distribution,crossTies:{pieces}};
}

// Horizontal beam bars. A chord lies between its endpoint elevations.
// Cartesian products of the projected chord and this vertical interval
// enclose it. Subtract sagitta and both radii to bound the true clearance
// from below. The projected closest pair itself gives an upper witness.
// Never feed an irregular schedule to a periodic distribution routine.
export function panelClearance36({g,beams,anchorage},p,node,levels,verify,firstPhase=0){
 const hoop=p.outerHoop.closureGeometry;
 const shapes=[0,1].map(phase=>[{mark:'outer-hoop',diameter:hoop.diameter,...hoop.path},
  ...p.crossTies.pieces.filter(t=>t.sourceIndexOffset===phase).map(t=>({
   mark:t.mark,diameter:t.diameter,segmentErrors:t.segmentErrors,
   points:t.points.map(pt=>[t.planeOffset,...pt])}))]);
 let low=Infinity,witness=null,pairs=0;
 for(const [index,x] of levels.entries()){
  for(const b of beams)for(const path of shapes[(firstPhase+index)%2]){
   pairs++;
   const radius=(path.diameter+b.diameter)/2,z=b.segments[0][0][2]+p.length/2-x;
   for(let k=1;k<path.points.length;k++){
    const a=path.points[k-1],c=path.points[k],e=path.segmentErrors[k-1];
    const dz=max(0,min(a[0],c[0])-z,z-max(a[0],c[0]));
    if(dz-radius-e>=low)continue;
    for(const [s,t] of b.segments){
     const r=segmentClosest(a.slice(1),c.slice(1),s.slice(0,2),t.slice(0,2));
     const lower=hypot(dz,r.distance)-radius-e;
     if(lower>=low)continue;
     low=lower;
     const upper=hypot(z-a[0]-r.s*(c[0]-a[0]),r.distance)-radius+e;
     witness={node,bar:b.id,mark:path.mark,level:index+1,stationMm:1000*x,
      lowerMm:1000*lower,upperMm:1000*upper};
    }
   }
  }
 }
 needTie(Number.isFinite(low)&&low>0&&witness?.upperMm>=low*1e3-1e-8&&pairs===levels.length*154,
  'PANEL_COLLISION_'+node);
 // Independent full 3-D kernel at the critical plane of each floor.
 // This includes the intended contacts with the sixteen column bars.
 if(verify){
  const i=witness.level-1,one=singleton(p,i,levels[i],firstPhase);
  const assembly=jointTransverseLongitudinalAssembly(one,g),w=panelWitness(node,assembly);
  needTie(assembly.status==='OK'&&assembly.incomplete===false&&assembly.checks.length===38&&
   w?.lowerBound>0&&w.upperBound>=low-1e-9&&w.lowerBound<=witness.upperMm/1000+1e-9&&
   closeTie(w.station,levels[i]),'PANEL_SECOND_CHECK');
 }
 return {pairs,witness,independentPlane:verify,anchorage,
  longitudinalClearMm:g.minimum.clearance*1000,requiredLongitudinalMm:g.minimumClearance*1000};
}

// Optional constructive obstruction for the closed-only D13 case. This
// applies to the retained CT paths, nonoverlapping layers, half-pitch
// ends, and the recorded first phase. It is not a universal cage impossibility.
export function secondPlane36(beams,p,limitMm,firstPhase=0){
 const h=p.outerHoop.closureGeometry,db=h.diameter;
 const left=min(...p.crossTies.pieces.map(t=>t.planeOffset)),right=max(...p.crossTies.pieces.map(t=>t.planeOffset));
 const from=1000*((db/2-left)+(right-left+db)),to=1.5*limitMm;
 needTie(from<to&&closeTie(db,.0127),'SECOND_PLANE');
 const paths=[{mark:'outer-hoop',...h.path},
  ...p.crossTies.pieces.filter(t=>t.sourceIndexOffset===1-firstPhase).map(t=>({...t,points:t.points.map(pt=>[t.planeOffset,...pt])}))];
 const intervals=[];
 for(const b of beams){
  const elevation=b.segments[0][0][2]+p.length/2;
  if(elevation>.13)continue;
  // Strictly inside the physical radius, not on an ambiguous contact.
  const radius=(db+b.diameter)/2-.0001;
  for(const path of paths)for(let i=1;i<path.points.length;i++){
   const a=path.points[i-1],c=path.points[i];
   if(path.segmentErrors[i-1]!==0||!closeTie(a[0],c[0]))continue;
   for(const [s,t] of b.segments){
    const r=segmentClosest(a.slice(1),c.slice(1),s.slice(0,2),t.slice(0,2));
    if(r.distance>=radius)continue;
    const center=1000*(elevation-a[0]),dz=1000*Math.sqrt(radius**2-r.distance**2);
    intervals.push({bar:b.id,mark:path.mark,segment:i-1,fromMm:center-dz,toMm:center+dz,
     centerMm:center,horizontalMm:r.distance*1000,radiusMm:(db+b.diameter)*500});
   }
  }
 }
 const witnesses=[];
 let x=from;
 while(x<to){
  const best=intervals.filter(r=>r.fromMm<=x&&r.toMm>x).sort((a,b)=>b.toMm-a.toMm)[0];
  if(!best)break;
  witnesses.push(best);x=best.toMm;
 }
 return {fromMm:from,toMm:to,witnesses,obstructed:x>=to,
  scope:'RETAINED_LAYERS_AND_HALF_PITCH_ENDS'};
}
