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
  const r=spec.material==='rc'?evaluateSection(spec,cuts,{context,crackEnvironment:env.settings.crackEnvironment}):evaluateSteel(env.model,spec,cuts);
  if(spec.material==='rc'&&spec.kind==='beam'&&env.settings.beamEndSpacing)extra.push(beamEndSpacing(spec));
  if(outsideCatalog(g,spec))extra.push({id:'catalog',status:'NG',ratio:null,reason:'OUTSIDE_CATALOG'});
  if(env.settings.target<1&&Number.isFinite(r.forceRatio))
    addCheck(extra,'reserve',r.forceRatio,env.settings.target,'–');
  return finishRow(spec,r,extra);
}

function serviceChecks(m,spec,settings) {
  const out=[];
  if(settings.deflectionLimit!==null) {
    const limit=spec.length*1000/settings.deflectionLimit;
    if(!m.serviceByCombo?.length)addCheck(out,'service-chord',null,limit,'mm',null,'SERVICE_COMBINATION_REQUIRED');
    for(const {comboId,x,basis,maxServiceDeflectionMm:value} of m.serviceByCombo??[]) {
      requireInput(comboId&&Number.isFinite(value)&&value>=0,'DESIGN_SERVICE_INVALID',m.id);
      addCheck(out,'service-chord',value,limit,'mm',{comboId,x,basis});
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
      rows[i]={...result,group:g.name,actionCount:actions(m,s).length,actionHash:stableHash(m.demands),serviceHash:stableHash(m.serviceByCombo??[]),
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
  const snapshot={rows,summary:evaluation.summary,analysis:frame.summary,excluded:frame.excluded,
    projectChecks:project.flatMap(p=>p.checks),problems:[...evaluation.failures.values()]};
  return {snapshot,frame,data,evaluation,specs};
}
