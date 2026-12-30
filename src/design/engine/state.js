import {columnLateral} from './columnLateral.js';
import {stableHash} from '../../core/stableHash.js';
import {analyzeFrame} from './frame.js';
import {evaluateSection,beamEndSpacing} from './section.js';
import {evaluateSteel} from './steel.js';
import {outsideCatalog,sortedMembers,layoutKey} from './layout.js';
import {requireInput} from './input.js';
import {addCheck,finishRow,rating} from './score.js';

export function actions(m,spec) {
  return m.demands.filter(d=>!d.comboType||d.comboType===(spec.material==='rc'?'strength':'service'));
}
export function localRow(env,g,spec,m,context,extra=[]) {
  const cuts=actions(m,spec);
  // The user target is a limit on the peak in *each* design combination.
  // Keep its simultaneous forces and location even when a different
  // combination governs the member, including during local screening.
  const peaks=env.settings.target<1?new Map():null;
  const limits=new Map();
  const violation=(id,comboId,component,ratio)=>{
    const key=JSON.stringify([spec.id,id,comboId,component]),old=limits.get(key);
    if(!old||old.ratio!==null&&(ratio===null||old.ratio<ratio))
      limits.set(key,{memberId:spec.id,id,comboId,component,ratio,status:'NG'});
  };
  const onForce=(value,at,check,failedLimits)=>{
    if(peaks) {
      requireInput(at?.comboId&&Number.isFinite(value),'DESIGN_RESERVE_INVALID',spec.id);
      const old=peaks.get(at.comboId);
      if(!old||old.value<value)peaks.set(at.comboId,{value,at:{...at,sourceCheck:check}});
    }
    if(spec.material==='rc'||check.startsWith('steel-torsion')){
      if(value>1)violation(check,at.comboId,'capacity',value);
      if(failedLimits)for(const part of failedLimits)violation(check,at.comboId,part.reason,part.ratio);
    }
  };
  const r=spec.material==='rc'?evaluateSection(spec,cuts,{context,crackEnvironment:env.settings.crackEnvironment,
    columnStrain:env.settings.columnStrain,initialColumnQualified:spec.initialColumnQualified,onForce}):
    evaluateSteel(env.model,spec,cuts,onForce,m.demands);
  if(spec.material==='rc'&&spec.kind==='beam'&&env.settings.beamEndSpacing)extra.push(beamEndSpacing(spec));
  if(outsideCatalog(g,spec))extra.push({id:'catalog',status:'NG',ratio:null,reason:'OUTSIDE_CATALOG'});
  if(peaks)for(const {value,at} of peaks.values())
    addCheck(extra,'reserve',value,env.settings.target,'–',at);
  return {...finishRow(spec,r,extra),limits};
}

function serviceChecks(m,spec,settings) {
  const out=[];
  if(settings.deflectionLimit!==null) {
    const limit=spec.length*1000/settings.deflectionLimit;
    if(!m.serviceByCombo?.length)addCheck(out,'service-chord',null,limit,'mm',null,'SERVICE_COMBINATION_REQUIRED');
    for(const {comboId,x,basis,span,review,maxServiceDeflectionMm:value} of m.serviceByCombo??[]) {
      requireInput(comboId&&Number.isFinite(value)&&value>=0,'DESIGN_SERVICE_INVALID',m.id);
      const at={comboId,x,basis,...(span?{span}:{})};
      addCheck(out,'service-chord',value,span?span.length*1000/settings.deflectionLimit:limit,'mm',at);
      if(review)addCheck(out,'service-support',null,null,'mm',at,'INTERMEDIATE_RESTRAINT_REVIEW');
    }
  }
  return out;
}

export function frameBinding(frame) {
  return stableHash({method:frame.summary.method,combos:frame.summary.combinations.map(c=>[c.comboId,c.comboType]),
    excluded:frame.excluded,scope:sortedMembers(frame).map(m=>[m.id,m.kind,m.length,m.materialId,
      [...new Set(m.demands.map(d=>d.comboId))].sort()])});
}

export function solve(env,specs,frame=null) {
  if(!frame) {
    frame=env.native?analyzeFrame(env.model,specs,env.analysis):env.base;
    if(env.native)env.solves++;
  }
  requireInput(frameBinding(frame)===env.binding,'DESIGN_ANALYSIS_SCOPE_CHANGED');
  const data=sortedMembers(frame),context=env.context,rows=[],project=[];
  for(const g of env.groups) {
    const different=new Set(g.members.map(i=>layoutKey(specs[i]))).size>1;
    for(const i of g.members) {
      const s=specs[i],m=data[i];
      requireInput(s.id===m.id&&(!env.native||s.b===m.b&&s.h===m.h&&
        (s.material==='rc'?m.fc===s.fc:s.sectionId===m.sectionId)),'DESIGN_SECTION_NOT_APPLIED',s.id);
      const extra=env.native?serviceChecks(m,s,env.settings):[];
      if(different)extra.push({id:'group',status:'NG',ratio:null,reason:'GROUP_NOT_UNIFORM'});
      const result=localRow(env,g,s,m,context,extra);
      rows[i]={...result,group:g.name,actionCount:actions(m,s).length,
        ...(s.material==='rc'&&s.kind==='column'?{columnLateral:columnLateral(s)}:{}),
        ...(s.material==='steel'?{strengthCount:m.demands.filter(d=>d.comboType==='strength').length}:{}),
        actionHash:stableHash(m.demands),serviceHash:stableHash(m.serviceByCombo??[]),
        links:m.detailChannels??[],serviceBasis:m.serviceBasis??null};
    }
  }
  const {maxMovementMm}=env.settings;
  if(maxMovementMm!==null) {
    const checks=[];
    for(const c of frame.summary.combinations.filter(c=>c.comboType==='service'))
      addCheck(checks,'movement',c.maxDisplacementMm,maxMovementMm,'mm',{comboId:c.comboId});
    if(!checks.length)addCheck(checks,'movement',null,maxMovementMm,'mm',null,'SERVICE_COMBINATION_REQUIRED');
    project.push({id:'@frame',checks});
  }
  const evaluation=rating(rows,env.price,project);
  // Comparison maps are per-solve state. Keep the grouped verdicts in
  // the report, and the exact rejected component in the search history.
  const columns=rows.filter(r=>r.columnLateral);
  if(columns.length)Object.assign(evaluation.summary,{
    columnCount:columns.length,
    lateralReview:columns.filter(r=>r.columnLateral.requiresAdditionalReview).length,
    lateralUnknown:columns.filter(r=>r.columnLateral.requiresAdditionalReview===null).length,
    conditionalColumns:columns.filter(r=>r.strainAudit?.formerFailures>0).length,
    conditionalCombinations:columns.reduce((n,r)=>n+(r.strainAudit?.formerCombinations??0),0),
    conditionalStates:columns.reduce((n,r)=>n+(r.strainAudit?.formerFailures??0),0)
  });
  const snapshot={rows:rows.map(({limits,...r})=>r),summary:evaluation.summary,analysis:frame.summary,excluded:frame.excluded,
    projectChecks:project.flatMap(p=>p.checks),problems:[...evaluation.failures.values()]};
  return {snapshot,frame,data,evaluation,specs};
}
