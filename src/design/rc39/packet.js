// The displayed packet is derived from the complete run. Keep SI geometry
// and counts separate. Rounding here never enters an engineering decision.
import {stableHash} from '../../core/stableHash.js';
import {C39,need} from './model.js';
import {C38} from '../rc31/rc38Model.js';
export const archive39='7642e215813217a7b2c581f405c3658ab9174452c22d1b217fd0e8ca36c43881';
export const routes39=['direct','sway'];
const {max}=Math;
const pick=(v,names)=>Object.fromEntries(names.split(' ').map(k=>[k,v[k]]));
const maximum=(rows,k)=>max(...rows.map(r=>r[k]));
const env=r=>({
 ...pick(r,'minD minMargin maxVe maxLongitudinal independentUnproved'),
 ...Object.fromEntries('stress flow pair residual closedOnly spacing elastic ratio threshold'.split(' ').map(k=>[k,r[k].ratio])),
 count:r.ratio.count,over:r.ratio.over,at:r.stress.at,outerOver:r.closedOnly.over
});
const compact=r=>({
 ...Object.fromEntries('sections columns beams critical nonzero atFaces panel hierarchy axialColumn biaxialColumn columnShear beamShear'.split(' ')
  .map(k=>[k,pick(r[k],'count ratio failures over')])),
 dense:r.dense,flexure:r.sections.at,panelPeak:r.panel.at,hierarchyPeak:r.hierarchy.at,
 column:env(r.column),beam:env(r.beam),transfer:{
  ...pick(r.transfer,'minimumReverseKN controlledMargin reversed peakReverseKN worst'),
  ...Object.fromEntries('fy400 minus13 allSteel joint reversalTrial'.split(' ')
   .map(k=>[k,r.transfer[k].map(v=>pick(v,'over count ratio'))]))}
});
const roundData=v=>JSON.parse(JSON.stringify(v,(_,x)=>{
 if(typeof x!=='number')return x;
 need(Number.isFinite(x),'NUMERIC');
 return Number(x.toFixed(7));
}));
const state=r=>pick(r,'source reference status full divisions groundVerified fieldVerified kdsRatioRuling depthRuling engineeringQualification appliedToModel designTransferAllowed fabricationApproved sourceRowsReclassified');

export function lowAxial39(geometry){
 // Supplemental 4.4.1 screen for low axial force. Centroid choice
 // changes both the minimum span and the available shear resistance.
 return [1,2,3].map((floor,i)=>{
  const h=geometry.map(p=>Math.max(p[1],p[3]));
  const span=(i?3000:3600)-(h[i]+(h[i-1]??0))/2;
  const force=4*642.4+12*506.7,outer=2*(642.4+506.7);
  const deeper=450+326.6*outer/(force-outer);
  return {floor,span,limit:span/4,all:4*(450+13)/span,other:4*(deeper+13)/span,
   nominal:4*deeper/span,outer:4*(450+326.6+13)/span,minArea:1.4*900*(deeper+13)/400/outer};
 });
}

export function snapshot39(r){
 need(r.schema==='rc39-review-v1'&&r.full&&r.divisions===8&&r.strength?.source===C39&&
  r.detail?.anchors.sourceHash===C39&&r.detail?.mat.sourceHash===C39&&r.source===C39&&r.reference===C38,'SNAPSHOT');
 const {cage,anchors:a,columns,mat,service}=r.detail;
 const {routes,beams,planes,combinedReserve}=r.strength;
 const {square}=mat;
 return roundData({
  schema:'rc39-brief-v1',...state(r),lowAxial:lowAxial39(r.dimensions),comparison:r.comparison,dimensions:r.dimensions,
  lengths:pick(r.lengths,'qMax storyDirections observed undefinedQ zeroMovementUnexcited bracedAssumptionShort swayEstimateLong bracingVerified waiverApplied'),
  cage:{...pick(cage,'clearance pitch confinement tolerance statuses'),
   panels:cage.panels.map(p=>pick(p,'floor nx ny checks nominalAxial nominalTies clear tieError independent5 independent5Failures unresolved'))},
  anchors:{...pick(a,'counts integrity companionSchedule nativeStraightIntegrity fieldStatus'),
   beam:{...pick(a.beam,'minClearAt5 supportAt2 coverAt5 localPitch firstMax crossingClearAt5 unbound5 extra2 minClosure'),
    inspection:a.beam.sections[0].inspection},
   ends:pick(a.ends,'hook straight through compression lengthOnlyAt25 datumRequired freeEndAt5 freeEndAt25 freeOrthogonalAt5')},
  columns,mat:{...pick(mat,'reference geometry checks loads maximum over groundVerified open status'),
   square:pick(square,'maximum over loads'),service:service.rectangle},
  planes:planes.map(({node,axis,shear,hierarchy})=>({node,axis,shear:shear.ratio,relation:hierarchy.ratio})),
  bounds:{area:maximum(beams,'areaRatio'),corner:maximum(beams,'cornersOnly'),limit:maximum(beams,'limitRatio'),
   minimum:maximum(beams,'minimumRatio'),count:beams.length},
  strength:{combinedReserve,direct:compact(routes.direct),sway:compact(routes.sway)}
 });
}

export function packet39(r,archive,supplement){
 need(archive.sourceHash===C39&&archive.designTransferAllowed===false&&archive.cases===100,'EXTERNAL_SOURCE');
 const external={...pick(archive,'sourceHash cases intervals nominal extended solverVersions rawEndAndReactionCount againstJS'),
  sha256:archive39};
 const data={...snapshot39(r),external,supplement:roundData(supplement)};
 return {data,digest:stableHash(data)};
}

export function validate39({data:d,digest}){
 need(d&&d.schema==='rc39-brief-v1'&&d.full===true&&d.divisions===8&&
  d.status==='NG'&&d.source===C39&&d.reference===C38&&d.engineeringQualification==='NOT_ESTABLISHED'&&
  d.designTransferAllowed===false&&d.groundVerified===false&&d.fieldVerified===false&&
  d.appliedToModel===false&&d.fabricationApproved===false&&d.sourceRowsReclassified===0&&
  d.kdsRatioRuling===false&&d.depthRuling===false&&d.mat.groundVerified===false&&
  d.cage.panels.length===18&&new Set(d.cage.panels.map(p=>[p.floor,p.nx,p.ny].join(':'))).size===18&&
  d.cage.panels.every(p=>p.checks===1200&&p.tieError===5&&p.unresolved===0&&p.independent5Failures===0&&
   p.independent5>=d.cage.clearance.required&&p.clear>=d.cage.clearance.required)&&
  d.cage.clearance.required>=26.6666666&&d.cage.clearance.station>=d.cage.clearance.required&&
  d.cage.clearance.independent5<d.cage.clearance.required&&d.cage.statuses.independent5==='NG'&&
  d.cage.statuses.asBuilt==='NOT_CHECKED'&&d.anchors.fieldStatus==='NOT_CHECKED'&&
  d.lengths.waiverApplied===false&&d.external?.sourceHash===C39&&d.external.sha256===archive39&&
  d.anchors.beam.inspection?.status==='NOT_CHECKED'&&d.anchors.beam.inspection.actualRibGapRequired===true&&
  d.anchors.beam.minClosure>d.anchors.beam.inspection.closureRelative&&d.anchors.beam.minClearAt5>=d.cage.clearance.required&&
  d.supplement?.source===C39&&d.supplement.applied===false&&
  d.supplement.material?.adopted===false&&d.supplement.material.overBox===408&&
  d.supplement.thick?.length===2&&d.supplement.thick.every((t,i)=>t.h===940+20*i&&t.adopted===false&&
   t.above29<0&&t.oldHoopGap<0&&t.margin50>0&&t.tail>t.pitch)&&
  routes39.every(k=>d.strength[k].dense?.applied===false&&d.strength[k].dense.qualified===false&&
   d.strength[k].dense.designTransferAllowed===false&&d.strength[k].dense.depth===437&&
   d.strength[k].dense.floors.length===3&&d.strength[k].dense.floors.every((z,i)=>z.count===1200&&
    z.threshold<1&&z.ratio<=1&&z.over===0&&z.combinedOver===(i?1200:0))&&d.external.intervals[k]===d.comparison[k].after.all.intervals&&
   d.external.nominal[k]===d.comparison[k].after.basic.over&&d.external.extended[k]===d.comparison[k].after.all.over)&&
  stableHash(d)===digest,'REFERENCE');
 return d;
}

// Recomputed values may differ at roundoff on a different JS engine.
// Do not re-label or replace a published packet when a check differs.
export function match39(r,known){
 const {external,supplement,...expected}=known;
 const actual=snapshot39(r);
 const diff=(a,b,field)=>{
  if(a===b)return;
  if(typeof a==='number'&&typeof b==='number'&&Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1.1e-7)return;
  need(a&&b&&typeof a==='object'&&typeof b==='object'&&Object.keys(a).length===Object.keys(b).length,'REPLAY_'+field);
  for(const k of Object.keys(b))diff(a[k],b[k],field+'.'+k);
 };
 diff(actual,expected,'C39');
 return true;
}
