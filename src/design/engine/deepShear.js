import {deepStrut,deepWeb} from '../rc/kdsDeepBeam.js';
import {missing} from './sectionDetail.js';
import {beamClearMm,deepCases} from './deepActions.js';

const strengthCodes={strut:'DEEP_STRUT_CAPACITY',tie:'DEEP_TIE_CAPACITY',node:'DEEP_NODE_CAPACITY'};
function webLimits(w,s){
 return [
  [w.minAv,w.Av,'mm2','DEEP_VERTICAL_AREA'],
  [w.spacing,w.maxSpacing,'mm','DEEP_VERTICAL_SPACING'],
  [w.minAvh,w.Avh,'mm2','DEEP_HORIZONTAL_AREA'],
  [w.horizontalSpacing,w.maxSpacing,'mm','DEEP_HORIZONTAL_SPACING'],
  ...(w.Avh?[[s.fy,500,'MPa','DEEP_HORIZONTAL_GRADE']]:[])
 ];
}

function check(s,g,w,stm,id,leg,issue){
 const V=w.demandKN,unresolved=w.unresolved;
 const limits=webLimits(w,s);
 w.distributedMet=limits.every(([a,b])=>a<=b);
 // Without an identified load path, the span and detailing diagnostics
 // are conditional. Never call the upper bound a completed shear strength.
 if(!w.load){
  unresolved.push(issue);
  return {...missing(id,issue),deepBeam:w};
 }
 if(issue)unresolved.push(issue);
 if((s.legs??2)!==2)unresolved.push('INTERIOR_SHEAR_LEG_LAYOUT_REQUIRED');
 if(!stm&&!issue)unresolved.push('DEEP_NODE_GEOMETRY_REQUIRED');
 if(w.web==='crossing'){
  limits.length=0;
  if(!stm||s.fc>40)unresolved.push('DEEP_CROSSING_VERIFICATION_REQUIRED');
  else limits.push([.003,stm.crossing,'ratio','DEEP_CROSSING_AREA'],
   [40,stm.gammaDeg,'deg','DEEP_CROSSING_ANGLE'],[2*w.spacing,stm.clearArmMm,'mm','DEEP_CROSSING_PITCH']);
 }
 if(stm){
  limits.push([stm.minMomentKNm,stm.momentKNm,'kN.m','DEEP_MINIMUM_FLEXURE']);
  if(stm.supportAvailableMm===null)unresolved.push('DEEP_DEVELOPMENT_REQUIRED');
  if(stm.anchorIssue==='HIGH_STRENGTH_CONFINEMENT_NOT_SATISFIED'){
   if(stm.Ktr>0)limits.push([.25,stm.Ktr/g.db,'ratio','DEEP_TRANSVERSE_INDEX']);
   limits.push([stm.Ktr>0?2.25:2.5,(stm.cMm+stm.Ktr)/g.db,'ratio','DEEP_HIGH_STRENGTH_CONFINEMENT']);
  }
  else if(stm.anchorIssue)unresolved.push('DEEP_DEVELOPMENT_REQUIRED');
  if(stm.requiredMm!==null&&stm.providedMm!==null)
   limits.push([stm.requiredMm,stm.providedMm,'mm','DEEP_DEVELOPMENT_SHORT']);
 }
 const strength=[[V,w.phiLimitKN,'kN','DEEP_SHEAR_BOUND_EXCEEDED']];
 if(stm)for(const [key,value] of Object.entries(stm.capacities))
  strength.push([V,value,'kN',strengthCodes[key]]);
 if([...strength,...limits].some(([a,b])=>!Number.isFinite(a)||!Number.isFinite(b))||
    strength.some(([,b])=>!(b>0)))return missing(id,'DEEP_NONFINITE');
 const cap=Math.min(...strength.map(r=>r[1]));
 const failure=[...strength,...limits].filter(([a,b])=>a>b).map(([demand,capacity,unit,reason])=>({
  demand,capacity,unit,reason,ratio:capacity>0?demand/capacity:null
 }));
 const worst=failure.reduce((a,b)=>!a||(b.ratio??Infinity)>(a.ratio??Infinity)?b:a,null);
 w.failed=failure.map(f=>f.reason);
 const detail={id,deepBeam:w,effectiveDepth:w.depthMm,phi:.75,phiVn:stm?cap:null,
  forceRatio:V/cap,forceDemand:V,forceCapacity:cap,forceUnit:'kN'};
 if(worst)return {...detail,...worst,status:'NG',failedLimits:failure.map(({reason,ratio})=>({
  reason:reason+(leg?'-'+leg.side:''),ratio}))};
 if(unresolved.length)return {...detail,...missing(id,unresolved[0])};
 return {...detail,status:'OK',reason:null,ratio:V/cap,demand:V,capacity:cap,unit:'kN'};
}

// Report one candidate per support. The normal ledger retains the actual
// governing cut, across both placement states and all combinations.
export function deepShear(s,g,cases,inset,d,spacing,put){
 for(const c of cases){
  const {axis,trigger,clearMm,declared,model}=c;
  const id=(trigger==='clear-span'?'rc-shear-':'rc-deep-zone-')+axis;
  const load=declared?s.deepBeam.load:null,web=declared?s.deepBeam.web??'distributed':'distributed';
  const section=deepWeb(s,g,axis,d[axis],spacing);
  const legs=model.sides??[null];
  for(const leg of legs){
   const demandKN=leg?leg.reaction:c.demandKN;
   if(![...Object.values(section),g.db,g.inset,demandKN].every(Number.isFinite)||
    !(section.phiLimitKN>0&&section.spacing>0&&section.horizontalSpacing>0)){
    put(missing(id,'DEEP_NONFINITE'),leg?.at??c.at);
    continue;
   }
   const loadedFace=declared?s.deepBeam.loadedFace??'positive':null;
   const w={axis,trigger,clearMm,load,loadedFace,web,...section,demandKN,limitRatio:demandKN/section.phiLimitKN,
    source:model.source??null,scope:'preliminary-deep-shear-only',
    unresolved:[],stm:null,pointM:c.pointM??null,lateralStability:'NOT_CHECKED'};
   if(model.inactive){
    w.inactive=true;
    put({id,status:'OK',ratio:0,demand:0,capacity:null,unit:'kN',reason:'DEEP_AXIS_UNLOADED',deepBeam:w},c.at);
    continue;
   }
   if(leg)w.stm=deepStrut(s,g,axis,inset,w,model,leg);
   const row=check(s,g,w,w.stm,id,leg,model.reason);
   put(row,leg?.at??c.at);
   // A failed detail must not hide missing equilibrium or anchor data.
   if(row.status==='NG'&&w.unresolved.length)put(missing(id,w.unresolved[0]),leg?.at??c.at);
  }
 }
}

// The shortlist uses one adverse state. Only evaluateSection, with
// every state and all simultaneous actions, can return a check result.
export function prepareDeepScreen(demands){
 const points=demands.some(t=>t.side==='left'||t.side==='right');
 const cache=new Map();
 return (s,g,d)=>{
  if(!points&&!s.deepBeam&&beamClearMm(s)>4*Math.max(s.b,s.h)+1e-9)return null;
  const key=JSON.stringify([s.kind,s.length,s.clearLength,s.b,s.h,s.deepBeam]);
  if(!cache.has(key)){
   if(cache.size>=64)cache.delete(cache.keys().next().value);
   cache.set(key,deepCases(s,demands));
  }
  const {cases,skip}=cache.get(key);
  if(!cases.length)return null;
  let score=0,reason=null;
  deepShear(s,g,cases,g.inset+s.tolerance,d,s.spacing+2*s.tolerance,c=>{
   score=Math.max(score,c.ratio??c.forceRatio??0,c.status==='NG'&&c.ratio===null?1e9:0);
   if(c.status!=='OK')reason??=c.reason;
  });
  return {score,reason,skip};
 };
}
