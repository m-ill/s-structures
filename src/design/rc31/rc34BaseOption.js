// A separate rectangular option for this six-base example only. All six
// column bases are fixed at foundation top. Changing the foundation below
// the support does not change that frame, but does change the load ledgers.
import {resolveMaterialRecord} from '../../materials/registry.js';
import {eccentricModel} from './rc34Seismic.js';
import {stableHash} from '../../core/stableHash.js';
import {rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';
import {evaluateProvidedFooting} from '../foundation/providedFooting.js';
import {footingBarLayout,footingDistribution} from '../foundation/footingBarLayout.js';
import {minimumFlexuralBarClearSpacing} from '../rc/kdsSpacing.js';
import {frameHash} from './analysis.js';
import {development,requireBase as need,matchBase} from './rc34BaseStrength.js';
import {pressurePlane} from './rc34Pressure.js';

const d19=rebarCatalogProduct({diameter:19});
const item=name=>'foundation-'+name;
const steelChecks=['anchorage','distribution','depth','spacing','column-transfer','punching',
 'flexure','one-way-shear','reinforcement','overturning'];

function option(f,B){
 const r=structuredClone(f);
 r.B=B;r.barDistribution='kds-centered-band';
 // The square base uses 95 mm. On the wider centred band, 115 mm
 // leaves 48 central bars even after regenerating at ±10 mm and
 // increases tolerance to local pitch reduction. Nominal extension
 // stays the same. Recalculate all strengths below.
 r.reinforcement.bottomL.spacing=.115;
 r.reinforcement.topL={diameter:d19.diameterMm/1000,area:d19.areaMm2/1e6,designation:d19.designation,
  unitMassKgPerM:d19.unitMassKgPerM,areaBasis:'specified-nominal',spacing:.225};
 return r;
}

// For an as-drawn centred grid reserve the 10 mm displacement. For a
// shifted grid the displacement is already in its actual coordinates.
function crossing(model,f,reserveM=.010){
 const column=model.designDetails.reinforcement.filter(r=>r.memberId===f.columnMemberId&&r.start===0);
 need(column.length===1&&column[0].bars.length>0,'OPTION_COLUMN');
 let marginM=Infinity;
 const mats=[];
 for(const face of ['top','bottom'])for(const axis of ['B','L']){
  const {count,positions,centerBand,minimumSpacing,maximumSpacing,status}=footingBarLayout(f,face,axis);
  const width=f[axis==='B'?'L':'B'],bar=f.reinforcement[face+axis];
  need(status==='OK'&&count>1&&positions.length===count,'OPTION_LAYER');
  let clear=null;
  if(face==='top'){
   clear=Infinity;
   // This frame's column local y and z are global X and Y, respectively.
   for(const b of column[0].bars)for(const pos of positions){
    const delta=Math.abs(pos-width/2-(axis==='B'?b.z+(f.columnOffsetY??0):b.y+(f.columnOffsetX??0)))-(bar.diameter+b.diameter)/2;
    clear=Math.min(clear,delta);
    marginM=Math.min(marginM,delta-reserveM-minimumFlexuralBarClearSpacing(bar.diameter,f.aggregateMaxSize));
   }
  }
  mats.push({face,axis,count,band:centerBand?.count??null,minimumSpacing,maximumSpacing,clear,
   positions,bar:bar.designation,inputSpacing:bar.spacing});
 }
 return {mats,marginMm:marginM*1000};
}

export function selectWiderBase(model,pressure){
 const f=model.designDetails.foundations[0],{candidate,maxWidthMm}=pressure.summary.widening;
 need(candidate&&candidate.widthMm<=maxWidthMm,'OPTION_SCOPE');
 const uniform={...f,B:candidate.widthMm/1000};
 const distribution=footingDistribution(uniform);
 const attempts=[];
 for(let width=candidate.widthMm;width<=maxWidthMm;width+=10){
  const base=option(f,width/1000),placement=crossing(model,base);
  const layout=footingDistribution(base);
  attempts.push({widthMm:width,distribution:layout.status,marginMm:placement.marginMm});
  if(layout.status!=='OK'||placement.marginMm<0)continue;
  const foundations=model.designDetails.foundations.map(g=>option(g,base.B));
  const geometry=foundations.map(g=>crossing(model,g));
  need(geometry.every(v=>v.marginMm>=0&&stableHash(v.mats)===stableHash(placement.mats)),'OPTION_PLACEMENT');
  return {uniform:{widthMm:candidate.widthMm,status:distribution.status,ratio:distribution.ratio},
   foundations,attempts,placement,widthMm:width};
 }
 throw Error('RC34_BASE_OPTION_OUT_OF_RANGE');
}

// Regenerating the centre band with a moved column is different from
// holding a fabricated mesh fixed while varying reaction eccentricity.
function placementRisks(model,f,placement){
 const compare=spacing=>[[-10,-10],[-10,10],[10,-10],[10,10]].map(([dxMm,dyMm])=>{
  const g=structuredClone(f);
  g.columnOffsetX=dxMm/1000;g.columnOffsetY=dyMm/1000;g.reinforcement.topL.spacing=spacing;
  const p=crossing(model,g);
  const layer=p.mats.find(r=>r.face==='top'&&r.axis==='L');
  return {dxMm,dyMm,barCount:layer.count,clearMm:layer.clear*1000,intersects:layer.clear<0};
 });
 const offsets=compare(.225),former=compare(.220);
 const first=structuredClone(f);
 first.reinforcement.topL.spacing=.220;
 const positions=base=>crossing(model,base).mats.map(s=>s.positions);
 need(stableHash(positions(first))===stableHash(positions(f)),'OPTION_ORIGINAL_POSITIONS');
 const bar=f.reinforcement.bottomL;
 const pitch=placement.mats.find(r=>r.face==='bottom'&&r.axis==='L').minimumSpacing;
 // Average of orthogonal bottom reinforcement effective depths, as used
 // by the two-way shear critical perimeter in the production solver.
 const d=f.thickness-f.cover-(.75*f.reinforcement.bottomB.diameter+.25*bar.diameter);
 const limit=(f.L-f.columnDepth-d)/2-f.cover-f.thickness-.010-.013/2-.025;
 const fc=resolveMaterialRecord(model,f.materialId)?.strength?.concrete?.fck;
 need(fc===40,'OPTION_MATERIAL');
 const margin=(delta,spacing=pitch)=>limit-development(bar,fc,Math.min(f.cover+bar.diameter/2,spacing/2-delta));
 // Previous pitch is the same widened base with the 95 mm input.
 const previous=structuredClone(f);
 previous.reinforcement.bottomL.spacing=.095;
 const previousLayer=footingBarLayout(previous,'bottom','L');
 const layer=placement.mats.find(r=>r.face==='bottom'&&r.axis==='L');
 need(previousLayer.status==='OK'&&layer.count===56&&layer.band===48&&
  offsets.every(({dxMm,dyMm})=>{
   const bars=footingBarLayout({...f,columnOffsetX:dxMm/1000,columnOffsetY:dyMm/1000},'bottom','L');
   return bars.status==='OK'&&bars.count===layer.count&&bars.centerBand?.count===layer.band&&
    Math.abs(bars.minimumSpacing-pitch)<1e-9;
  }),'OPTION_BOTTOM_GRID');
 need(margin(0)>0,'OPTION_EXTENSION');
 let lo=0,hi=(pitch-bar.diameter)/2-1e-9;
 for(let i=0;i<45;i++){
  const mid=(lo+hi)/2;
  if(margin(mid)>0)lo=mid;else hi=mid;
 }
 return {inputSpacingMm:225,formerSpacingMm:220,unchangedNominalGrid:true,regenerated:offsets,former,
  regenerationReview:offsets.some(r=>r.intersects),
  extension:{pitchMm:1000*pitch,limitMm:limit*1000,simultaneousMarginMm:1000*margin(0),
   bottomSpacingMm:1000*bar.spacing,bottomCount:layer.count,previousCount:previousLayer.count,
   previousInputMm:95,previousPitchMm:1000*previousLayer.minimumSpacing,
   previousAtTwoPointFiveMm:1000*margin(.0025,previousLayer.minimumSpacing),
   eachClosingMm:1000*lo,atTwoPointFiveMm:1000*margin(.0025),atEndFiftyMm:1000*margin(.0025)-25}};
}

function recheck(model,run,mode,extra=[]){
 const rows=[],maxima={};
 const cases=extra.length?extra.map(r=>({id:r.comboId,offset:r.offset,solution:r[mode]})):
  model.loadCombinations.filter(r=>r.type==='strength').map(c=>({id:c.id,offset:0}));
 for(const {id,offset,solution} of cases){
  const combo=model.loadCombinations.find(c=>c.id===id);
  const response=extra.length?solution:run.responses.find(r=>r.id===combo.id);
  need(combo.type==='strength'&&response.reactions.length===6&&new Set(response.reactions.map(r=>r.node)).size===6&&
   (solution?Math.abs(offset)===.05&&[4,6,8].includes(response.mesh):response.mesh.converged),'OPTION_CONVERGENCE');
  const set={combo,reactions:Object.fromEntries(response.reactions.map(r=>[r.node,r]))};
  for(const f of model.designDetails.foundations){
   const checks=evaluateProvidedFooting(model,f,set);
   const ratios={},open=[];
   for(const name of steelChecks){
    const r=checks[item(name)];
    need(r&&['OK','NG','NOT_CHECKED'].includes(r.status),'OPTION_STRENGTH');
    ratios[name]=r.ratio;
    if(r.status!=='OK'||!Number.isFinite(r.ratio))open.push(name);
    if(Number.isFinite(r.ratio)&&(!maxima[name]||maxima[name].ratio<r.ratio))
     maxima[name]={comboId:combo.id,offset,node:f.nodeId,ratio:r.ratio};
   }
   const {qmin,qmax}=checks[item('overturning')].contact;
   rows.push({mode,offset,comboId:combo.id,node:f.nodeId,qmin,qmax,ratios,open});
  }
 }
 need(rows.length===(extra.length?96:108),'OPTION_CASES');
 return {rows,maxima,computed:rows.length,checkedItemsWithinLimits:rows.filter(r=>!r.open.length&&r.qmin>=0).length};
}

// Do not substitute the nominal reactions for a missing 5% eccentric run.
export function requireEccentricReactions(model,rows){
 const nodes=new Set(model.nodes.filter(n=>n.support==='fixed').map(n=>n.id));
 const seen=new Set(),hashes=new Map();
 need(nodes.size===6&&Array.isArray(rows)&&rows.length===16,'OPTION_ECCENTRIC_SCOPE');
 for(const r of rows){
  const c=model.loadCombinations.find(c=>c.id===r?.comboId);
  const id=c?.id+'|'+r?.offset;
  need(c?.type==='strength'&&['EX','EY','EX-NEG','EY-NEG'].includes(r.pattern)&&c.factors[r.pattern]===1&&
   [-.05,.05].includes(r.offset)&&!seen.has(id),'OPTION_ECCENTRIC_CASE');
  seen.add(id);
  for(const mode of ['direct','linear']){
   const s=r[mode];
   need([4,6,8].includes(s?.mesh)&&Array.isArray(s.reactions)&&s.reactions.length===6&&
    new Set(s.reactions.map(a=>a?.node)).size===6&&s.reactions.every(a=>nodes.has(a?.node)&&
     ['rx','ry','rz','rmx','rmy','rmz'].every(k=>Number.isFinite(a[k]))),'OPTION_ECCENTRIC_SOLUTION');
  }
  const key=r.pattern+'|'+r.offset;
  if(!hashes.has(key))hashes.set(key,frameHash(eccentricModel(model,r.pattern,r.offset)));
  need(r.sourceHash===hashes.get(key),'OPTION_ECCENTRIC_HASH');
 }
 need(hashes.size===8,'OPTION_ECCENTRIC_COVERAGE');
}

export function baseOptionReview(model,direct,linear,pressure,baseSeismic,options={}){
 const {signal,onProgress=()=>{}}=options;
 need(frameHash(model)===direct.sourceHash&&baseSeismic.sourceHash===direct.sourceHash&&
  pressure.sourceHash===direct.sourceHash&&direct.sourceHash===linear.sourceHash,'OPTION_SOURCE');
 requireEccentricReactions(model,baseSeismic.rows);
 const proposal=selectWiderBase(model,pressure),[base]=proposal.foundations;
 const m={...model,designDetails:{...model.designDetails,foundations:proposal.foundations}};
 const {B,L,thickness}=base,service=[];
 const originals=model.designDetails.foundations;
 const xs=model.nodes.filter(v=>v.support==='fixed');
 const clearances=[];
 for(const [i,n] of xs.entries())for(const other of xs.slice(i+1)){
  clearances.push(Math.hypot(Math.max(0,Math.abs(n.x-other.x)-B-.020),Math.max(0,Math.abs(n.y-other.y)-L-.020)));
 }
 need(clearances.length===15&&Math.min(...clearances)>=base.footprintClearance,'OPTION_GAP');
 for(const r of pressure.rows){
  const N=r.P+r.weightKPa*B*L;
  const s=pressurePlane(B,L,N,r.Mx,r.My);
  service.push({comboId:r.comboId,node:r.node,dxMm:r.dxMm,dyMm:r.dyMm,N,qMinKPa:s.qMinKPa,
   qMaxKPa:s.qMaxKPa,partial:s.partial,trialMinKPa:s.trialMinKPa});
 }
 need(service.length===1560,'OPTION_CONTACT');
 const risks=placementRisks(model,base,proposal.placement);
 const placements=[[0,0],...risks.regenerated.map(r=>[r.dxMm,r.dyMm])];
 const checks=[];
 for(const [i,[dxMm,dyMm]] of placements.entries()){
  if(signal?.aborted)throw Error('CANCELLED');
  onProgress({pass:'detail',stage:'base-option',done:i,total:placements.length,comboId:dxMm+' / '+dyMm+' mm'});
  const variations=proposal.foundations.map(f=>({...f,columnOffsetX:dxMm/1000,columnOffsetY:dyMm/1000}));
  if(variations.some(f=>footingDistribution(f).status!=='OK'||crossing(model,f,0).marginMm<0))continue;
  const a={...m,designDetails:{...m.designDetails,foundations:variations}};
  const records={direct:recheck(a,direct,'direct'),linear:recheck(a,linear,'linear'),
   directEccentric:recheck(a,direct,'direct',baseSeismic.rows),linearEccentric:recheck(a,linear,'linear',baseSeismic.rows)};
  const checked=Object.values(records).reduce((n,t)=>n+t.checkedItemsWithinLimits,0);
  checks.push({dxMm,dyMm,checked,records});
 }
 need(checks.length&&checks[0].dxMm===0,'OPTION_NOMINAL_GRID');
 const {direct:D,linear:F,directEccentric:ED,linearEccentric:EF}=checks[0].records;
 const extreme=fn=>service.reduce((a,b)=>fn(b)<fn(a)?b:a);
 const volumeChangeM3=6*L*(B-originals[0].B)*thickness;
 const summary={widthMm:proposal.widthMm,minimum:extreme(s=>s.trialMinKPa),maximum:extreme(s=>-s.qMaxKPa),
  partial:service.filter(v=>v.partial).length,rows:service.length,placementMarginMm:proposal.placement.marginMm,
  gapAtOffsetMm:1000*Math.min(...clearances),volumeChangeM3,direct:D.checkedItemsWithinLimits,linear:F.checkedItemsWithinLimits,
  directEccentric:ED.checkedItemsWithinLimits,linearEccentric:EF.checkedItemsWithinLimits,
  maxDistribution:Math.max(...checks.flatMap(c=>Object.values(c.records).map(r=>r.maxima.distribution.ratio))),
  checked:checks.reduce((n,r)=>n+r.checked,0),expected:placements.length*408,
  regenerated:risks.regenerated.filter(r=>!r.intersects).length};
 matchBase(summary.widthMm,B*1000,'OPTION_WIDTH');
 const reasons=[];
 if(summary.partial)reasons.push('PARTIAL_CONTACT');
 if(checks.length<placements.length)reasons.push('REGENERATED_PLACEMENT');
 if(summary.checked!==summary.expected)reasons.push('STRENGTH_OR_DETAIL');
 const status=reasons.length?'REJECTED':'REVIEW_REQUIRED';
 return {risks,status,reasons,methodReviewRequired:true,sourceHash:direct.sourceHash,optionHash:stableHash(proposal.foundations),proposal,summary,
  service,checks,appliedToModel:false,designTransferAllowed:false,soilApproved:false,
  scope:'Fixed supports. Nominal and four placement extremes. Strength with regenerated centre bands. Pressure and bar-clash sensitivity also checked with fixed mesh. No soil interaction, ground approval or site fit.'};
}
