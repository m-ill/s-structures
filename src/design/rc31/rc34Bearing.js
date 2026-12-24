// KDS 41 12 00 §1.7.2 (1.7-8 through 1.7-15), limited to the
// D/L/S/W/E patterns of the example. Linear reactions only. No soil
// capacities, surcharge, vertical seismic component or overturning reduction.
import {resolveMaterialRecord} from '../../materials/registry.js';
import {frameHash} from './analysis.js';
import {requireBase as need} from './rc34BaseStrength.js';
import {pressurePlane} from './rc34Pressure.js';

const lateral=['WX','WX-NEG','WY','WY-NEG','EX','EX-NEG','EY','EY-NEG'];
const components=['rx','ry','rz','rmx','rmy','rmz'];
const offsets=[[0,0],[-10,-10],[-10,10],[10,-10],[10,10]];
const key=(pattern,offset)=>pattern+'|'+offset;

export function bearingCombinations(){
 const rows=[];
 const add=(equation,d,l,s,pattern='',k=0,offset=0)=>{
  const comboId=['ASD',equation,pattern||'G',offset===0?'0':offset>0?'P5':'N5'].join('-');
  rows.push({comboId,equation,d,l,s,pattern,k,offset});
 };
 add(8,1,0,0);add(9,1,1,0);add(10,1,0,1);add(11,1,.75,.75);
 for(const p of lateral){
  const wind=p[0]==='W',k=wind?.65:.7;
  for(const offset of wind?[0]:[0,-.05,.05]){
   add(12,1,0,0,p,k,offset);add(13,1,.75,.75,p,.75*k,offset);
   add(wind?14:15,.6,0,0,p,k,offset);
  }
 }
 return rows;
}

function linearBasis(model,linear,seismic,f){
 const node=f.nodeId,column=model.members.find(m=>m.id===f.columnMemberId);
 need(column.n1===node&&column.id.startsWith('C1')&&column.localAxis.roll===0,'BEARING_AXES');
 const select=(rows,id)=>{
  const set=rows.find(r=>r.id===id);
  need(set?.mesh.converged&&set.reactions.length===6,'BEARING_BASIS');
  const r=set.reactions.find(a=>a.node===node);
  return components.map(k=>r[k]);
 };
 const D=select(linear.responses,'D-ONLY'),DL=select(linear.responses,'SLS-DL'),G=select(linear.responses,'SLS-G');
 const factors=new Map(lateral.map(p=>[key(p,0),select(linear.extra,p)]));
 const close=(a,b)=>need(a.every((n,j)=>Math.abs(n-b[j])<1e-6),'BEARING_RECONSTRUCTION');
 for(const r of seismic.runs){
  const end=r.forces.find(c=>c.id===column.id).end;
  // The base has no nodal load. Its upward vertical column uses local
  // x=global Z, y=global X, z=global Y. Check against zero-offset reactions.
  const v=[1,2,0,4,5,3].map(i=>end[i]),id=key(r.pattern,r.offset);
  if(r.offset===0)close(v,factors.get(id));
  else {need(!factors.has(id),'DUPLICATE_ECCENTRICITY');factors.set(id,v);}
 }
 for(const p of lateral.filter(p=>p[0]==='E')){
  const get=o=>factors.get(key(p,o));
  close(get(0),get(-.05).map((r,i)=>(r+get(.05)[i])/2));
 }
 const combine=({d,l,s,pattern,k,offset})=>D.map((v,i)=>
  (d-l)*v+(l-s)*DL[i]+s*G[i]+(pattern?k*factors.get(key(pattern,offset))[i]:0));
 need(factors.size===16&&model.loadCombinations.length===21,'BEARING_PATTERNS');
 for(const {id,factors} of model.loadCombinations){
  const {D:d=0,L:l=0,S:s=0,...extra}=factors,names=Object.keys(extra);
  need(names.length<=1&&names.every(p=>lateral.includes(p)),'BEARING_COMBINATION');
  const pattern=names[0];
  close(combine({d,l,s,pattern,k:extra[pattern],offset:0}),select(linear.responses,id));
 }
 return combine;
}

const compact=({comboId,node,dxMm,dyMm,areaRatio,qMaxKPa,trialMinKPa,forceResidualKN,momentResidualKNm})=>
 ({comboId,node,dxMm,dyMm,areaRatio,qMaxKPa,trialMinKPa,forceResidualKN,momentResidualKNm});

function summarize(rows){
 const min=fn=>compact(rows.reduce((a,b)=>fn(b)<fn(a)?b:a));
 const cases=new Set(rows.filter(r=>r.partial).map(r=>r.comboId+'|'+r.node));
 return {rows:rows.length,partial:rows.filter(r=>r.partial).length,partialCases:cases.size,
  minimum:min(r=>r.trialMinKPa),area:min(r=>r.areaRatio),maximum:min(r=>-r.qMaxKPa),
  forceErrorKN:Math.max(...rows.map(r=>r.forceResidualKN)),momentErrorKNm:Math.max(...rows.map(r=>r.momentResidualKNm))};
}

// Recheck only normal pressure when widening all six bases in X. The
// overhang, section capacity, steel, property boundary and site are open.
function widening(model,f,rows){
 const bases=model.nodes.filter(n=>n.support==='fixed');
 const spacing=field=>Math.min(...bases.flatMap(a=>bases.filter(b=>b[field]>a[field]).map(b=>b[field]-a[field])));
 const X=spacing('x'),Y=spacing('y'),{L,footprintClearance:g}=f;
 need(Y-L-.020>=g-1e-9&&X-f.B-.020>=g-1e-9,'BEARING_SPACING');
 const maxWidthMm=Math.floor((X-g-.020)*1000+1e-7);
 const at=B=>{
  let qMin=Infinity,qMax=-Infinity,worst;
  for(const r of rows){
   const avg=r.P/(B*L)+r.weightKPa;
   const edge=6*(Math.abs(r.My)/B+Math.abs(r.Mx)/L)/(B*L);
   if(avg-edge<qMin){qMin=avg-edge;worst=r;}
   qMax=Math.max(qMax,avg+edge);
  }
  return {widthMm:Math.round(B*1000),qMin,qMax:qMin>=0?qMax:null,governing:worst.comboId,node:worst.node,
   dxMm:worst.dxMm,dyMm:worst.dyMm,clearXmm:1000*(X-B)-20,clearYmm:1000*(Y-L)-20,
   volumeChangeM3:6*(B-f.B)*L*f.thickness};
 };
 let previous=null,candidate=null;
 for(let mm=10*Math.ceil(f.B*100);mm<=maxWidthMm;mm+=10){
  const test=at(mm/1000);
  if(test.qMin>=0){candidate=test;break;}
  previous=test;
 }
 return {maxWidthMm,previous,candidate,appliedToModel:false,strengthRechecked:false,
  scope:'Pressure only, fixed support reactions, no ground compliance or bearing capacity assumed.'};
}

export function bearingStudy(model,linear,seismic){
 const sourceHash=frameHash(model),foundations=model.designDetails.foundations;
 need(sourceHash===linear.sourceHash&&sourceHash===seismic.sourceHash&&foundations.length===6&&
  new Set(foundations.map(f=>f.nodeId)).size===6,'BEARING_SCOPE');
 const combinations=bearingCombinations(),rows=[];
 for(const f of foundations){
  const {B,L,thickness:h,nodeId:node}=f;
  need(B===3.178&&L===B&&h===.585&&f.reactionBasis==='superstructure-only'&&
   f.reactionVerticalReference==='footing-top'&&f.reactionMomentReference==='column-center'&&
   f.footingWeightCaseId==='D'&&f.footprintClearance===.2,'BEARING_GEOMETRY');
  need(['uniformOverburdenPressure','uniformBuoyancyPressure','columnOffsetX','columnOffsetY']
   .every(k=>f[k]===undefined||f[k]===0),'BEARING_UNSUPPORTED_OFFSET_OR_PRESSURE');
  const rho=resolveMaterialRecord(model,f.materialId).elastic.rho;
  const combine=linearBasis(model,linear,seismic,f);
  for(const c of combinations){
   const [Hx,Hy,P,rx,ry,rz]=combine(c),weightKPa=c.d*rho*9.80665*h,N=P+weightKPa*B*L;
   need(P>0&&rho===2.4&&[Hx,Hy,rz].every(Number.isFinite),'BEARING_ACTIONS');
   for(const [dxMm,dyMm] of offsets){
    const x=dxMm/1000,y=dyMm/1000,Mx=rx-h*Hy+y*P,My=ry+h*Hx-x*P,Mz=rz+x*Hy-y*Hx;
    const values=pressurePlane(B,L,N,Mx,My);
    rows.push({...c,node,dxMm,dyMm,Hx,Hy,P,weightKPa,N,Mx,My,Mz,...values});
   }
  }
 }
 const nominal=rows.filter(r=>!r.dxMm),central=rows.filter(r=>!r.offset);
 const summary={total:summarize(rows),nominal:summarize(nominal),central:summarize(central),
  centralNominal:summarize(central.filter(r=>!r.dxMm)),widening:widening(model,foundations[0],rows)};
 return {sourceHash,version:'rc34-compression-contact-v1',combinations,rows,summary,
  scope:'Fixed-support linear ASD sensitivity. Rigid base and planar compression only. Fill and site loads unknown.',
  methodReviewRequired:true,designTransferAllowed:false,soilApproved:false,serviceReclassified:0};
}
