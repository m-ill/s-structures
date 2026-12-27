import {stableHash} from '../../core/stableHash.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {jointCrossTieTopology} from '../connection/jointCrossTieTopology.js';
import {closureHookContactCoverage} from '../rc/closureHookContactCoverage.js';
import {spatialHoopSupportCoverage} from '../rc/spatialHoopSupportCoverage.js';
import {lineBarContactCoverage} from '../rc/lineBarContactCoverage.js';
import {spatialHoopPerimeterLayout} from '../rc/spatialHoopPerimeterLayout.js';
import {kdsJointHoopQuantity} from '../connection/kdsJointHoopQuantity.js';
import {crossTieAssembly} from '../rc/crossTieAssembly.js';
import {crossTieContactCoverage} from '../rc/crossTieContactCoverage.js';
import {crossTieGeometry} from '../rc/crossTieGeometry.js';
import {crossTieLongitudinalPaths} from '../rc/crossTieLongitudinalPaths.js';
import {outerHoopClosure} from '../rc/outerHoopClosure.js';
import {rectangularTieRequirements} from '../rc/rectangularTieRequirements.js';
import {spatialHoopCrossTieAssembly} from '../rc/spatialHoopCrossTieAssembly.js';
import {spatialHoopLongitudinalPaths} from '../rc/spatialHoopLongitudinalPaths.js';
import {spatialHoopSelfAssembly} from '../rc/spatialHoopSelfAssembly.js';
import {splitRepeatedDistribution} from '../rc/splitRepeatedDistribution.js';
import {stirrupDistribution} from '../rc/stirrupDistribution.js';
import {rc34DetailHook} from './rc34DetailHook.js';

export const statusOf=rows=>rows.includes('NG')?'NG':rows.every(s=>s==='OK')?'OK':'NOT_CHECKED';
const eps=1e-10;

// These checks use the straight portion of each bar inside one physical zone.
// The calling review verifies actual coverage of the zone on every bar first.
// Cache only this translation-invariant shape within the current review.
export function detailCages({bodyFactor}={}){
 if(bodyFactor!==undefined&&bodyFactor!==3)throw Error('RC34_BODY_FACTOR');
 const cache=new Map();
 return (source,{B,H,length,count,offsets})=>{
  const key=stableHash([B,H,length,count,offsets,source.bars,source.cover,source.tieClosure,
   source.tieClosureCorner,source.tieClosureSeparation,source.tieHookTail,source.tieBendInsideRadius,
   source.crossTieBarPairs,source.crossTieHookSides,source.stirrups.diameter]);
  if(!cache.has(key))cache.set(key,assemble(source,{B,H,length,count,offsets,bodyFactor}));
  return cache.get(key);
 };
}

// Conservative scope. All bars must have a corner or a cross-tie hook at
// each level. Compare both the polygon between bar centres and the spatial
// hoop distance between contacts, including the bends at the corners.
function support(d,p){
 const c=p.outerHoop.closureGeometry;
 const lines=c.path.primitives.filter(v=>v.kind==='line').slice(1,-1);
 c.contactCoverage=closureHookContactCoverage(d,p);
 c.supportCoverage=spatialHoopSupportCoverage(d,p);
 c.faceContactCoverage=lineBarContactCoverage(d,p,{lines,diameter:c.diameter});
 const layout=spatialHoopPerimeterLayout(d,p),faces=c.faceContactCoverage.checks;
 const pending={status:'NOT_CHECKED',faces,lines};
 if(layout.status!=='OK')return pending;
 const corners=layout.cornerBarIndices;
 for(const phase of [0,1]){
  const bars=p.crossTies.pieces.filter(t=>t.sourceIndexOffset===phase).flatMap(t=>t.bars);
  if(new Set([...corners,...bars]).size!==d.bars.length)return pending;
 }
 const radius=i=>d.bars[i-1].diameter/2;
 const direct=layout.gaps.map(g=>g.length-radius(g.from)-radius(g.to));
 const bends=[c.contactCoverage.checks[0],...c.supportCoverage.bodyContact.checks,c.contactCoverage.checks[1]];
 const contacts=[];
 let s=0,l=0,b=0;
 for(const part of c.path.primitives.slice(1,-1)){
  const point=(row,bar)=>row.candidates.find(r=>r.bar===bar&&r.status==='OK')?.contacts[0];
  if(part.kind==='arc'){
   const bar=corners[b%4],angle=point(bends[b++],bar)?.angle;
   contacts.push({bar,s:s+part.radius*Math.abs(angle)});
  }else{
   const face=faces[l++];
   for(const bar of face.contactedBarIndices)if(!corners.includes(bar))
    contacts.push({bar,s:s+part.length*point(face,bar)?.parameter});
  }
  s+=part.length;
 }
 contacts.sort((a,b)=>a.s-b.s);
 if(contacts.length!==d.bars.length+1||contacts.some((r,i)=>!Number.isFinite(r.s)||
  r.bar!==layout.positions[i%d.bars.length].barIndex))return pending;
 const along=contacts.slice(1).map((r,i)=>r.s-contacts[i].s-radius(r.bar)-radius(contacts[i].bar));
 const maxSupportedClear=Math.max(...direct,...along);
 return {status:maxSupportedClear<.15-1e-12?'OK':'NG',maxSupportedClear,faces,lines};
}

function assemble(source,{B,H,length,count,offsets,bodyFactor}){
 const spacing=length/count,first=spacing/2;
 const d={...source,stirrups:{...source.stirrups,spacing},tieFirstStart:first,tieFirstEnd:first,
  crossTiePlaneOffsets:offsets.map(String)};
 const {cover,stirrups:{diameter},tieBendInsideRadius:insideRadius,tieHookTail:tail}=d;
 const distribution=stirrupDistribution(d,length),split=splitRepeatedDistribution(distribution);
 if(!distribution.positions||distribution.count!==count||split.groups.length!==2)
  throw Error('RC34_DETAIL_DISTRIBUTION');
 const bodyInsideRadius=bodyFactor===undefined?undefined:bodyFactor*diameter;
 const closure=outerHoopClosure(d,{B,H},{bodyInsideRadius}),pieces=[];
 for(const group of split.groups){
  const sides=d.crossTieHookSides.map(side=>group.sourceIndexOffset===0?side:side==='left'?'right':'left');
  const prototype=crossTieGeometry({...d,crossTieHookSides:sides},{B,H,length});
  if(prototype.pieces?.length!==d.crossTieBarPairs.length)throw Error('RC34_DETAIL_TIE_GEOMETRY');
  for(const piece of prototype.pieces)pieces.push(rc34DetailHook({...piece,...group,
   sourceMark:piece.mark,mark:piece.mark+'-'+(group.sourceIndexOffset+1)},group.sourceIndexOffset,{B,H,cover}));
 }
 const assembly=crossTieAssembly({pieces,bars:d.bars,distribution,length,hoopGeometry:{B,H,cover,diameter,insideRadius}});
 const p={B,H,length,hoops:{height:length},stirrupDistribution:distribution,outerHoop:{closureGeometry:closure},
  crossTies:{pieces,assembly,pattern:'alternating-hook-side'},
  bars:d.bars.map(b=>({points:[[0,b.y],[length,b.y]],segmentErrors:[0],cutLength:length}))};
 const contact=crossTieContactCoverage(d,p),lateral=support(d,p);
 const dimensions=rectangularTieRequirements({B,H,bars:d.bars,diameter,spacing,
  firstStart:first,firstEnd:first,tail,insideRadius});
 const opposite=pieces.every(piece=>{
  const axis=piece.path.u.findIndex(v=>Math.abs(v)>1-eps)+1;
  const ends=piece.bars.map(bar=>lateral.lines.flatMap((face,i)=>
   Math.abs(face.start[axis]-face.end[axis])<eps&&lateral.faces[i]?.contactedBarIndices.includes(bar)
    ?[Math.sign(face.start[axis])]:[]));
  return axis>0&&ends[0].some(sign=>sign&&ends[1].includes(-sign));
 });
 const mixed=spatialHoopCrossTieAssembly(d,p);
 const checks={
  dimensions:dimensions.status==='OK'&&dimensions.checks.every(c=>c.ratio<=1+eps)&&
   closure.hookAngles?.every(a=>a===135)&&tail>=Math.max(.075,6*diameter)?'OK':'NG',
  outer:closure.status,outerSelf:spatialHoopSelfAssembly(closure,distribution).status,
  outerLongitudinal:spatialHoopLongitudinalPaths(d,p).status,outerSupport:closure.supportCoverage.status,
  crossTieCover:statusOf(pieces.map(t=>t.status)),crossTieAssembly:assembly.status,
  crossTieLongitudinal:crossTieLongitudinalPaths(d,p).status,crossTieContact:contact.status,
  outerCrossTie:mixed.status,lateralSupport:lateral.status,oppositeFaces:opposite?'OK':'NOT_CHECKED'
 };
 const minimumGap=Math.min(...mixed.checks.map(c=>c.centerlineLowerBound-c.requiredDistance));
 const critical=mixed.checks.filter(c=>c.witness&&Number.isFinite(c.centerlineUpperBound))
  .sort((a,b)=>a.centerlineUpperBound-b.centerlineUpperBound)[0];
 return {p,detail:{hoopCrossTieWitness:critical?{...critical.witness,mark:critical.tie,
  upperBound:critical.centerlineUpperBound-critical.requiredDistance}:null,status:statusOf(Object.values(checks)),checks,
  maxSupportedClear:lateral.maxSupportedClear??null,
  hoopCrossTieClearanceLowerBound:Number.isFinite(minimumGap)?minimumGap:null,
  hookContacts:contact.checks.reduce((n,r)=>n+(r.coverage?.coveredCount||0),0)}};
}

// KDS 14 20 80 §4.5.4. Use nominal product areas and the smaller number
// of legs over both phases. No four-face reduction or design credit.
export function sectionAmount(model,member,d,p){
 const {diameter,area}=d.stirrups,spacing=p.stirrupDistribution.spacing;
 const fck=resolveMaterialRecord(model,member.matId)?.strength?.concrete?.fck;
 const fy=resolveMaterialRecord(model,d.stirrupMaterialId)?.strength?.steel?.Fy;
 const db=Math.min(...d.bars.map(b=>b.diameter));
 const q=kdsJointHoopQuantity({B:p.B,H:p.H,cover:d.cover,diameter,spacing,area,longitudinalDiameter:db,fck,fy});
 const topology=jointCrossTieTopology(p,q);
 if(topology.status!=='OK'||q.directions?.length!==2)throw Error('RC34_DETAIL_AREA_SCOPE');
 const hx=topology.nominalHx;
 const spacingLimit=Math.min(p.B/4,p.H/4,6*db,Math.max(.10,Math.min(.15,.10+(.35-hx)/3)));
 const directions=q.directions.map(r=>{
  const legs=2+Math.min(...topology.phases.map(phase=>phase.directions.find(t=>t.steelDirection===r.steelDirection).ties.length));
  const nominal=legs*area,ratio=r.requiredArea/nominal;
  return {axis:r.steelDirection,legs,required:r.requiredArea,governing:r.governingEquation,
   outer:2*area,outerInsufficient:2*area<r.requiredArea-eps,nominal,ratio};
 });
 const maxPitch=Math.min(spacingLimit,...directions.map(r=>spacing/r.ratio));
 const ok=hx<=.35+eps&&spacing<=maxPitch+eps&&d.cover<=.10+eps&&fck>=21&&fy<=500;
 return {directions,spacing,hx,spacingLimit,maxPitch,nominalStatus:ok?'OK':'NG',qualifiedSeismicCredit:false};
}
