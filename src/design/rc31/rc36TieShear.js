import {studyCases} from './rc35Models.js';
import {frame35,solve35} from './rc35Frame.js';
import {effectiveLengths,sections35} from './rc35Limits.js';
import {storyResults} from './rc35Stories.js';
import {transfer35,transferSolver} from './rc35Transfer.js';
import {createAxialCapacityCurve} from '../rc/providedSection.js';
import {kdsStressBlock} from '../rc/kdsStrength.js';
import {jointShearTrial} from './rc34SeismicJointShear.js';
import {needTie,closeTie} from './rc36TieHooks.js';

const {abs,max,min,sqrt,hypot}=Math;
const positive=v=>Number.isFinite(v)&&v>0;
const methods=['direct','sway'];

// Independent N, mm check against the kN, m member kernel. The single
// straight CTs in 3..5-leg cases are sensitivity bounds, never credits.
// Only two legs can be used for closed torsional flow, in every case.
export function nominalTie36({diameterMm:db,pitchMm:s,legs,dMm:d,veKN,puKN,tKNm}){
 needTie([9.53,12.7].includes(db)&&[s,d,veKN,puKN].every(positive)&&d<=635-db/2&&s<=115&&
  Number.isFinite(tKNm)&&Number.isInteger(legs)&&legs>=2&&legs<=5,'SECTION_INPUT');
 const one=db===9.53?71.33:126.7,Av=legs*one,hc=595-db,Aoh=hc**2,phi=.75;
 const V=veKN*1000,T=abs(tKNm)*1e6;
 const threshold=phi*sqrt(40)/12*675**3/4*sqrt(1+1000*puKN/(675**2*sqrt(40)/3));
 const oneVs=one*500*d/s,Vs=legs*oneVs,cap=.2*(1-40/250)*40*675*d;
 const minimum=max(sqrt(40)/16,.35)*675*s/500;
 const limit=Vs>sqrt(40)*675*d/3?d/4:d/2;
 const At=T*s/(2*phi*.85*Aoh*500),available=Av-2*At;
 const combined=hypot(V/(675*d),T*4*hc/(1.7*Aoh*Aoh))/(phi*2*sqrt(40)/3);
 const av=V*s/(phi*500*d),remaining=phi*min(cap,available*500*d/s);
 const capacity=phi*min(cap,Vs);
 const shear=max(s/limit,V/capacity,minimum/Av);
 const reserve=max(shear,combined,(av+2*At)/Av,At/one,V/remaining);
 needTie([threshold,oneVs,cap,remaining,capacity,shear,reserve].every(positive)&&
  T<threshold&&At<one&&2*one>=minimum,'TORSION_OR_MINIMUM');
 return {shear,reserve,spacingLimitMm:limit,minimumAvMm2:minimum,requiredAvMm2:av,
  torsionRatio:T/threshold,reserveAtMm2:At,sectionRatio:combined,areaMm2:Av,
  singleVsKN:oneVs/1000,closedVsKN:2*oneVs/1000,hypotheticalCtVsKN:(legs-2)*oneVs/1000,
  vsKN:Vs/1000,capKN:cap/1000,capacityKN:capacity/1000,remainingKN:remaining/1000,
  // These pitch limits invert only the steel-force inequalities. The
  // separate pitch, concrete cap and confinement limits still apply.
  strengthPitchMm:s*Av/av,reservePitchMm:s*Av/(av+2*At),
  creditedCtVsKN:null,designTransferAllowed:false};
}

// Only the probable (phi=1, tension 1.25 fy) branches of the section
// enter Ve. Recompute both signs and both axes at this exact axial load
// using the full angular equilibrium search, without a design-PM sweep.
// The CLI separately checks governing states with RC34's sectionProbe.
function probable(m,N){
 const {B,H,bars,fc,fy,Es}=m;
 const curve=createAxialCapacityCurve({B,H},bars,{fc,fy:1.25*fy,Es},kdsStressBlock(fc),N,x=>x);
 const result={};
 for(const axis of m.axes){
  const y=axis==='Y';
  const [negative,positive]=[-1,1].map(sign=>{
   const r=curve(y?{My:sign,Mz:0}:{My:0,Mz:sign});
   needTie(r.ok&&r.capacity>0&&r.steel.length===bars.length&&
    r.steel.every(v=>v.stress>=-fy-1e-8)&&abs(r.N-N)<=1e-5*max(1,abs(N)),'SECTION_EQUILIBRIUM');
   const tension=bars.filter((_,i)=>r.steel[i].strain>0);
   const area=tension.reduce((s,b)=>s+b.area,0);
   const d=tension.reduce((s,b)=>s+b.area*((y?B:H)/2+sign*(y?-b.z:b.y)),0)/area;
   needTie(d>0&&d<(y?B:H),'TENSION_CENTROID');
   return {probable:r.capacity,d};
  });
  result[axis]={negative,positive,sumMpr:negative.probable+positive.probable,d:min(negative.d,positive.d)};
 }
 return result;
}

function specs(geometry){
 const get=id=>geometry.find(v=>v.id===id);
 const rows=(get('uniform')?[70,72]:[]).flatMap(pitchMm=>[5,4,3,2].map(legs=>({
  id:pitchMm+'x'+legs,pitchMm,legs,geometryId:'uniform',fixed:true})));
 for(const g of geometry){
  const legs=['dense','D13'].includes(g.id)?2:5;
  rows.push({id:g.id,geometryId:g.id,legs,pitchMm:g.shearPitchMm});
  if(legs>2)rows.push({id:g.id+'x2',geometryId:g.id,legs:2,pitchMm:g.shearPitchMm});
 }
 for(const add of [2,5])rows.push({id:'D13+'+add,geometryId:'D13',legs:2,
  pitchMm:get('D13').shearPitchMm+add,add});
 return rows.map(row=>{
  const g=get(row.geometryId),diameterMm=g.id==='D13'?12.7:9.53;
  needTie(g.geometryStatus==='OK'&&closeTie(diameterMm,g.diameterMm),'SECTION_GEOMETRY');
  const section=new Map(g.columns.map(c=>[c.id,row.fixed?row.pitchMm:c.shearPitchMm+(row.add??0)]));
  const area=g.hooks.nominalAreaMm2;
  const ash=.09*(595-diameterMm)*40/500;
  return {...row,section,diameterMm,area,ash,depthReachMm:min(...g.hooks.phases.flat().map(t=>t.depthReachMm))};
 });
}

function stats(){
 return {checks:0,shearNG:0,reserveNG:0,maxShear:0,maxReserve:0,maxTorsion:0,maxAnalysisKN:0,
  maxPuKN:0,zeroVcTriggers:0,overAxialThreshold:0,minReservePitchMm:Infinity};
}
function record(result,row){
 result.checks++;
 if(row.shear>1)result.shearNG++;
 if(row.reserve>1)result.reserveNG++;
 if(row.shear>result.maxShear){result.maxShear=row.shear;result.shearGoverning=row;}
 if(row.reserve>result.maxReserve){result.maxReserve=row.reserve;result.governing=row;}
 if(row.analysisKN>result.maxAnalysisKN){
  result.maxAnalysisKN=row.analysisKN;
  result.analysisGoverning={member:row.member,axis:row.axis,combo:row.combo,offset:row.offset,
   method:row.method,analysisKN:row.analysisKN,puKN:row.puKN,tKNm:row.tKNm,capacityKN:row.capacityKN};
 }
 result.maxTorsion=max(result.maxTorsion,row.torsionRatio);
 result.maxPuKN=max(result.maxPuKN,row.puKN);
 if(row.zeroVcTrigger)result.zeroVcTriggers++;
 if(row.puKN>row.axialThresholdKN)result.overAxialThreshold++;
 result.minReservePitchMm=min(result.minReservePitchMm,row.reservePitchMm);
}

function measure(m,axis,c,method,f,section,r){
 const {legs,diameterMm}=r,pitchMm=r.section.get(m.id);
 const t=jointShearTrial(m,axis,c.combo,f,section,{spacing:pitchMm/1000,legs});
 const dMm=section.d*1000,puKN=-f.N,tKNm=f.Tq;
 const analysisKN=abs(axis==='X'?f.Vy:f.Vz),plasticKN=section.sumMpr/m.clear;
 const veKN=max(analysisKN,plasticKN);
 const k=nominalTie36({diameterMm,pitchMm,legs,dMm,veKN,puKN,tKNm});
 needTie(dMm<=r.depthReachMm&&closeTie(m.tie.area*1e6,r.area)&&
  closeTie(t.Ve,veKN)&&closeTie(t.analysis,analysisKN)&&closeTie(t.plastic,plasticKN)&&t.gravityReaction===0&&
  t.torsion.neglectPermitted&&closeTie(t.torsion.At*1e6,k.reserveAtMm2)&&
  closeTie(t.torsion.ratio,k.torsionRatio)&&closeTie(t.torsion.residual,k.remainingKN)&&
  closeTie(t.proposed.Vs,k.vsKN)&&closeTie(t.proposed.maxVs,k.capKN)&&
  closeTie(t.proposed.spacingLimit*1000,k.spacingLimitMm)&&closeTie(t.proposed.ratio,k.shear)&&
  closeTie(t.ratio,k.reserve),'CAPACITY');
 return {method,member:m.id,floor:Number(m.id[1]),axis,combo:c.comboId,offset:c.offset,legs,
  diameterMm,pitchMm,puKN,tKNm,dMm,veKN,analysisKN,plasticKN,
  mprNegativeKNm:section.negative.probable,mprPositiveKNm:section.positive.probable,
  clearMm:m.clear*1000,zeroVcTrigger:t.zeroVcTrigger,axialThresholdKN:m.axialLimit,
  basis:analysisKN>=plasticKN?'analysis':'plastic',...k};
}

function totals(r){
 const {id,geometryId,pitchMm,legs,diameterMm,area,ash}=r;
 return {id,geometryId,pitchMm,legs,diameterMm,
  hypotheticalCrossTies:legs-2,actualPitch:!r.fixed&&!r.add,designTransferAllowed:false,
  confinement:{requiredMm2:ash*pitchMm,providedIfSameLegsMm2:legs*area,
   ratioIfSameLegs:ash*pitchMm/(legs*area),limitIfSameLegsMm:legs*area/ash},
  ...stats(),byMethod:{direct:stats(),sway:stats()}};
}

export function shear36(model,members,sections13,geometry,progress){
 const frame=frame35(model),solver=transferSolver(frame);
 const lengths=effectiveLengths(frame,sections35(model));
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(r=>r.id==='D-ONLY')}).first;
 const cases=studyCases(model,true),variants=[],columns=[];
 needTie(cases.length===100&&new Set(cases.map(c=>c.comboId+'/'+c.offset)).size===100,'CASES');
 const groups=[members,sections13].map((list,i)=>{
  const selected=specs(geometry).filter(r=>(r.geometryId==='D13')===Boolean(i));
  if(!selected.length)return [];
  return list.map(m=>{
   needTie(m.fc===40&&m.fy===400&&m.fyt===500&&closeTie(m.H,.675)&&
    closeTie(m.B,.675)&&m.loads.length===0&&closeTie(m.cover,.04)&&m.axes.join()==='X,Y','COLUMN');
   return {m,options:selected.map(r=>{
    const total=variants.find(v=>v.id===r.id)??totals(r);
    if(!variants.includes(total))variants.push(total);
    const local={};
    for(const method of methods)for(const axis of m.axes){
     const row={variant:r.id,method,member:m.id,floor:Number(m.id[1]),axis,legs:r.legs,...stats()};
     local[method+axis]=row;columns.push(row);
    }
    return {r,total,local};
   })};
  });
 });
 for(const [index,c] of cases.entries()){
  progress(index,c.comboId,c.offset);
  const a=solve35(frame,c),s=storyResults(frame,c,lengths,a,dead);
  const sets={direct:a.direct,sway:transfer35(frame,solver,a,s)};
  for(const method of methods)for(const group of groups)for(const {m,options} of group){
   const action=sets[method].end.get(m.id);
   needTie(action?.length===12&&action.every(Number.isFinite)&&
    [0,1,2,3].every(i=>abs(action[i]+action[i+6])<1e-7)&&action[0]>0,'END_EQUILIBRIUM');
   const f={N:-action[0],Vy:max(abs(action[1]),abs(action[7])),Vz:-action[2],Tq:-action[3]};
   const sec=probable(m,f.N);
   for(const axis of m.axes)for(const {r,total,local} of options){
    const row=measure(m,axis,c,method,f,sec[axis],r);
    record(total,row);record(total.byMethod[method],row);record(local[method+axis],row);
   }
  }
 }
 needTie(variants.every(v=>v.checks===7200&&methods.every(m=>v.byMethod[m].checks===3600))&&
  columns.length===72*variants.length&&columns.every(v=>v.checks===100&&v.analysisGoverning),'COVERAGE');
 return {variants,columns};
}
