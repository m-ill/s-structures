// Deterministic, portable numeric snapshot for the DANB calculation
// sheet. Full precision and every zone remain available in the ledger.
import {stableHash} from '../../core/stableHash.js';
import {blocked37} from './rc37Scope.js';
import {need38 as need,C38} from './rc38Model.js';
import {methods38,schedule38} from './rc38Review.js';

const {min,max}=Math;
const pick=(obj,names)=>Object.fromEntries(names.split(' ').map(k=>{
 need(Object.hasOwn(obj,k),'MISSING_'+k);
 return [k,obj[k]];
}));
const both=fn=>Object.fromEntries(methods38.map(k=>[k,fn(k)]));
export const rounded38=obj=>JSON.parse(JSON.stringify(obj,(_,v)=>{
 if(typeof v!=='number')return v;
 need(Number.isFinite(v),'NONFINITE');
 return Number(v.toFixed(7));
}));
export function geometry38({joints:j,base:b}){
 need(j.source===C38&&j.schedule===schedule38&&!j.fabricationApproved&&!b.groundVerified,'REFERENCE_ID');
 const {check,...contacts}=j.support;
 const {layers,...base}=b;
 const cases=j.panels.map(p=>pick(p,'id floor pitch minimum beamGap endGap minBars requiredMm2 providedMm2 pairs count straight anchorage'));
 const panels=[1,2,3].map(f=>pick(j.panels.find(p=>p.floor===f),'floor h H X Y pitch requiredMm2'));
 const columns=[1,2,3].map(f=>pick(j.columns.find(c=>c.floor===f),'floor length s start end n'));
 const beam=fn=>j.beams.map(fn);
 const count=fn=>beam(t=>t.ids.length*fn(t)).reduce((a,b)=>a+b,0);
 return rounded38({source:j.source,schedule:j.schedule,base,contacts,cases,panels,columns,
  ...pick(j,'main atOne at25 count levels hx limit half cover same other adjacentMin boundaryMin minBars minBeamHoop hoopLengths'),
  roof:j.roof[0],support:check.map(t=>pick(t,'ids closure maxSupported')),links:j.interfaces.length,
  interfaceMax:max(...j.interfaces.map(r=>r.pitch)),
  pairs:j.panels.reduce((s,p)=>s+p.pairs,0),beamHoops:count(r=>r.n),crossTies:count(r=>r.numberOfTies),
  shortest:min(...beam(t=>t.least)),beamCover:min(...beam(t=>t.edge)),longest:max(...beam(t=>t.maxSupport)),
  beams:beam(t=>pick(t,'floor axis B H n s first last least maxSupport face edge')),
  witness:pick(j.witness,'mark node height hoop layer low a b')});
}
export function trace38(s){
 const {prior,baseline,trial,changes,lengths,foundation}=s;
 need(trial.source===C38&&!s.designTransferAllowed&&!lengths.waiverApplied,'TRACE_ID');
 const series=(a,names)=>both(k=>Object.fromEntries(names.map(key=>{
  const t=a[k][key];
  const fields='pairs over columns beams clear intervals overAxes containZero finiteWitnesses ends endOver faceOver peakOver vector over5 underResolved';
  return [key,{...pick(t,fields),peak:t.largest.excess}];
 })));
 const sample=s.rows.direct.find(t=>t.member==='BX11'&&t.offset===-.05&&t.combo==='K5_D1.2_EX-NEG_L_S0.2');
 // Optional section checks annotate zones. Keep plotting coordinates
 // independent of those annotations for a fast and a full replay.
 const single=t=>({...pick(t,'member combo offset method length lo hi fields'),
  zones:t.zones.map(z=>({...pick(z,'axis start end x amount zero before after'),
   witness:pick(z.witness,'x first second excess'),overClear:z.overClear}))});
 const changed=s.rows.direct.find(t=>t.key==='C111/MIN-EX-N/0');
 const example={current:single(sample),removed:single(changed.previous),resolved:single(changed)};
 need(sample.zones.length===2&&!changed.over&&changed.previous.over,'REPORT_SAMPLE');
 const method=k=>{
  const t=trial[k],r=s.rows[k];
  const width=rows=>rows.reduce((sum,v)=>sum+v.zones.reduce((a,z)=>a+(z.end-z.start),0),0);
  return {...pick(changes[k],'basic all identity'),maxFace:t.all.highestFace.ratio,
   basicLength:width(r.filter(v=>v.isBase)),length:width(r)};
 };
 return rounded38({source:trial.source,example,r35:prior.source,j37:baseline.source,
  prior:series(prior,['basic']),baseline:series(baseline,['basic','all']),trial:series(trial,['basic','all']),
  removed:changes.direct.removed,changes:both(method),
  lengths:pick(lengths,'storyDirections observed undefinedQ qMax bracedAssumptionShort swayEstimateLong'),
  foundation:{...both(k=>pick(foundation[k],'count partial minFull minAreaRatio maxPressure')),
   centered:foundation.sensitivity.B,shifted:foundation.shifted.B}});
}
export function capacities38(t){
 need(t.source===C38&&t.creditedInnerHoops===0&&t.creditedVcKN===0&&!t.qualifiedShear&&
  !t.slabIncluded&&!t.designTransferAllowed,'STRENGTH_ID');
 const {beams:b,development:a}=t;
 const high=key=>max(...b.map(m=>m[key]));
 return rounded38({source:t.source,reserve:t.combinedReserve,
  routes:both(k=>Object.fromEntries(Object.entries(t.routes[k]).map(([name,v])=>{
   const sample=v&&typeof v==='object';
   return [name,sample?{...pick(v,'count over ratio'),...('failures' in v?{failures:v.failures}:{})}:v];
  }))),
  planes:t.planes.map(p=>[p.node,p.axis,p.shear.ratio,p.hierarchy.ratio]),
  development:{...pick(a,'straightBars throughPairs ends minDevelopmentSurplus'),
   ...pick(a.tension,'available tension compression compressionRatio ratio'),crossing:a.crossing.ratio},
  minimum:high('minimumRatio'),bound:high('limitRatio'),area:high('areaRatio'),corners:high('cornersOnly'),
  bars:b.filter(m=>/^BX.0$|^BY.00$/.test(m.id)).map(m=>({id:m.id,
   groups:m.groups.map(g=>pick(g,'area d minArea ratio')),limit:m.pitchLimit,minimum:m.minimumRatio}))});
}
export function pack38(detail,scope,diagnostics,ext,archive){
 const {main:m,baseline,scales,variants}=diagnostics;
 need(m&&diagnostics.source===C38&&baseline===scope.baseline.source&&
  ext.sourceHash===C38&&ext.cases===100&&variants.length===8&&scales.length===6,'SUPPLEMENT');
 const extra=rounded38({q:m.q,limits:pick(m.lengths,'k lu braced sway k1Short swayShort ratioUndefined'),
  loads:pick(m.loads,'dead baseShear base floors'),before:pick(diagnostics.baselineLoads,'dead baseShear'),
  ei7:m.counts.deltaS7.all.over5,ei8:m.counts.deltaS.all.over5,peak:m.counts.direct.all.max5,
  stiffer:[variants[2].direct,variants[2].sway].map(o=>pick(o,'endOver faceOver over5')),
  scales:scales.map(r=>[r.alpha,r.direct.basic,r.direct.all,r.direct.width,r.direct.peak])});
 const external={archive,...pick(ext,'sourceHash solverVersions rawEndAndReactionCount intervals keySHA256'),
  errors:Object.entries({...ext.againstJS,cross:ext.external}).map(([name,r])=>[name,
   r.ends.direct.endKNm,r.ends.direct.supportKN,r.boundsM.direct,r.boundsM.sway])};
 const data={schema:'rc38-review-v1',status:'REVIEW_REQUIRED',source:C38,
  geometry:geometry38(detail),scope:trace38(scope),strength:capacities38(scope.strength),extra,external,
  bracingVerified:false,interpretation:'UNCONFIRMED',waiverApplied:false,creditedInnerHoops:0,...blocked37};
 return {data,digest:stableHash(data)};
}
