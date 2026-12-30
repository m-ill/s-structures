import {stableHash} from '../../core/stableHash.js';
import {designInput,DESIGN_VERSION,fixedFrame,requireInput} from './input.js';
import {analyzeFrame} from './frame.js';
import {createLayout,sectionChanged,sameLayout} from './layout.js';
import {pitchConflict} from './sectionCrack.js';
import {sectionEstimate} from './section.js';
import {steelQuantity} from './steel.js';
import {compareDesign,quantities,total,objective} from './score.js';
import {changedSpecs,findOptions,planKey} from './search.js';
import {goalPaths,limited} from './goalPaths.js';
import {weightTrials} from './weightTrials.js';
import {solve,frameBinding} from './state.js';

export {DESIGN_VERSION,DEFAULTS} from './input.js';
export {inspectFrame} from './frame.js';
export {evaluateSection} from './section.js';

function prepare(request) {
  const input=designInput(request),{model}=request;
  const base=input.native?analyzeFrame(model,[],input.analysis):fixedFrame(request.schedule);
  const {specs,groups}=createLayout(model,base,input);
  const basis=total(specs.map(s=>quantities(s,s.material==='rc'?sectionEstimate(s):steelQuantity(s))));
  const price=objective(input.settings,basis);
  const env={...input,context:{},model,base,groups,basis,price,binding:frameBinding(base),solves:input.native?1:0};
  return {env,initial:solve(env,specs,base)};
}

function tryBatch(env,prior,batch,seen,events) {
  const groups=batch.map(o=>o.group.name);
  const specs=changedSpecs(prior.specs,batch),key=planKey(specs);
  if(seen.has(key)) {
    events.push({groups,accept:false,reason:'REPEATED_LAYOUT'});
    return null;
  }
  seen.add(key);
  const resize=specs.some((s,i)=>sectionChanged(s,prior.specs[i]));
  let next;
  try {
    // With the supported gross-section stiffness law and unchanged geometry
    // the same actions apply to a bar-only trial. The final replay is fresh.
    next=solve(env,specs,resize?null:prior.frame);
  } catch(e) {
    if(!e.code?.startsWith('FRAME_'))throw e;
    events.push({groups,accept:false,reason:e.code});
    return null;
  }
  const decision=compareDesign(prior.evaluation,next.evaluation);
  const event={groups,...decision,resize,...next.snapshot.summary};
  if(batch.length===1&&batch[0].reason==='WEIGHT_RECHECK') {
    const group=batch[0].group,low=prior.snapshot.analysis.selfWeight;
    event.deltaKN=next.snapshot.analysis.selfWeight.afterKN-low.afterKN;
    event.actualPeak=group.members.reduce((worst,i)=>next.snapshot.rows[i].checks.reduce(
      (p,c)=>['rc-section-strength','reserve'].includes(c.id)&&Number.isFinite(c.ratio)?Math.max(p,c.ratio):p,worst),0);
  }
  events.push(event);
  return decision.accept?next:null;
}

function iterate(env,initial,progress) {
  const history=[],seen=new Set([planKey(initial.specs)]);
  let current=initial,stop='ITERATION_LIMIT';
  if(env.settings.mode==='evaluate')return {current,stop:'EVALUATED',history};
  for(let iteration=1;iteration<=env.settings.maxIterations;iteration++) {
    const step={iteration,search:[],attempts:[]},sets=[],weights=[];
    history.push(step);
    for(const group of env.groups) {
      // Fixed actions are separable. Search paired column groups once in
      // price order, after the ordinary beam and unpaired-group passes.
      if(!env.native&&group.perimeter)continue;
      progress({phase:'group',iteration,group:group.name,index:step.search.length+1,total:env.groups.length});
      const {stats,options,weightOptions}=findOptions(env,current,group);
      step.search.push(stats);
      weights.push(...weightOptions);
      if(options.length)sets.push(options);
    }
    const recheck=()=>{
      if(weights.length)progress({phase:'recheck',iteration,groups:weights.length});
      const trial=weightTrials(env,current,weights,seen,step.attempts,tryBatch);
      for(const a of step.attempts)if(a.phase==='weight')
        step.search.find(g=>g.group===a.groups[0]).weightTried++;
      return trial;
    };
    if(!sets.length) {
      const trial=recheck();
      if(trial){current=trial;continue;}
      stop=step.search.every(x=>x.reason==='LOCKED')?'LOCKED':
        step.search.some(x=>!x.complete&&x.reason!=='LOCKED')?'SEARCH_LIMIT':'NO_LOCAL_GAIN';
      break;
    }
    const best=sets.map(set=>set[0]),log=step.attempts;
    progress({phase:'recheck',iteration,groups:best.length});
    let next=tryBatch(env,current,best,seen,log);
    if(!next) {
      // Split a rejected batch, carrying every previously accepted change
      // into the next trial. Demand sheets only provide local comparisons.
      let accepted=current;
      for(const list of sets)for(const opt of list) {
        if(sets.length===1&&opt===list[0])continue;
        const trial=tryBatch(env,accepted,[opt],seen,log);
        if(trial){accepted=trial;break;}
      }
      if(accepted!==current)next=accepted;
    }
    if(!next)next=recheck();
    if(!next) {
      stop=log.every(a=>a.reason==='REPEATED_LAYOUT')?'REPEATED_LAYOUT':'NO_GLOBAL_GAIN';
      break;
    }
    current=next;
  }
  return {current,stop,history};
}

export const proofHash=result=>stableHash({...result,proof:undefined});
export function verifyDesign(result,request) {
  requireInput(result?.version===DESIGN_VERSION&&result.designTransferAllowed===false&&
    result.proof===proofHash(result),'DESIGN_RESULT_CHANGED');
  if(request)requireInput(stableHash(request)===result.sourceHash,'DESIGN_INPUT_CHANGED');
  return result;
}

// Pure synchronous API for workers, Node and controlled agent requests.
// The caller owns cancellation by terminating its worker or throwing in onProgress.
export function runDesign(request,{onProgress=()=>{}}={}) {
  const sourceHash=stableHash(request);
  onProgress({phase:'initial'});
  const {env,initial}=prepare(request);
  const {current,history,stop,comparison,catalogReview,columnReview}=goalPaths(env,initial,iterate,onProgress);
  onProgress({phase:'replay'});
  env.context={};
  const replay=solve(env,current.specs);
  requireInput(stableHash(replay.snapshot)===stableHash(current.snapshot),'DESIGN_REPLAY_MISMATCH');
  requireInput(sourceHash===stableHash(request),'DESIGN_INPUT_CHANGED');
  const changed=initial.specs.filter((s,i)=>!sameLayout(s,replay.specs[i])).map(s=>s.id);
  const before=initial.snapshot,after=replay.snapshot;
  const {ng,unchecked}=after.summary;
  const missing=[];
  if(!env.native)missing.push('SUPPLIED_CUTS_ONLY','FRAME_REANALYSIS_REQUIRED');
  if(env.settings.deflectionLimit===null)missing.push('DEFLECTION_LIMIT_NOT_SET');
  if(env.settings.maxMovementMm===null)missing.push('MOVEMENT_LIMIT_NOT_SET');
  if(after.rows.some(r=>r.spec.material==='rc'))missing.push('RC_STABILITY_AND_LONG_TERM','ANCHORAGE_JOINTS_AND_FOUNDATIONS');
  if(after.rows.some(r=>r.spec.kind==='column'&&r.spec.material==='rc'))missing.push('COLUMN_LATERAL_SUPPORT');
  if(after.rows.some(r=>r.strainAudit?.combined))missing.push('COLUMN_PM_SCOPE');
  if(after.rows.some(r=>r.omissions?.includes('deep-lateral-stability')))missing.push('DEEP_STABILITY_AND_DETAIL');
  if(after.rows.some(r=>r.spec.material==='steel'))missing.push('STEEL_ALLOWABLE_PRELIMINARY');
  if(!env.settings.crackEnvironment&&after.rows.some(r=>r.spec.material==='rc'&&r.spec.kind==='beam'))missing.push('BEAM_CRACK_SPACING_NOT_SELECTED');
  if(!env.settings.beamEndSpacing&&after.rows.some(r=>r.spec.material==='rc'&&r.spec.kind==='beam'))missing.push('BEAM_END_PITCH_NOT_SELECTED');
  if(after.rows.some(r=>r.links.length))missing.push('LINKED_DETAIL_REVIEW');
  const truncated=comparison?comparison.trials.some(t=>t.truncated):limited(history,catalogReview,columnReview);
  const status=ng?'NG':!env.native||unchecked||after.excluded.length||after.summary.conditionalColumns||env.settings.deflectionLimit===null?'NOT_CHECKED':'OK';
  const conflicts=env.groups.flatMap(g=>{
    if(g.members.some(i=>initial.specs[i].centroidDepth!==undefined))return [];
    const conflict=pitchConflict(initial.specs[g.members[0]],g.catalog,env.settings.crackEnvironment);
    return conflict?[{group:g.name,...conflict}]:[];
  });
  const result={version:DESIGN_VERSION,conflicts,sourceHash,name:request.name??request.model?.projectName??'구조설계 검토',
    mode:env.native?'frame':'fixed',settings:env.settings,status,missing,truncated,designTransferAllowed:false,
    scope:env.native?'elastic-frame-member-comparison':'fixed-action-section-comparison',
    sourceSections:[...new Set(initial.specs.map(s=>s.basis))],
    analysisOptions:env.analysis,solves:env.solves,replayed:true,changed,stop,history,
    ...(columnReview?{columnReview}:{}),...(comparison?{comparison}:{}),...(catalogReview?{catalogReview}:{}),
    groups:env.groups.map(g=>({name:g.name,locks:g.locks,catalog:g.catalog,
      ...(g.perimeter?{pairedFaces:true,combinations:g.count,retainedUnequal:[...g.retained.keys()]}:{}),
      ...(g.hintsBeforeLimit?{hintsBeforeLimit:g.hintsBeforeLimit}:{}),
      ids:g.members.map(i=>initial.specs[i].id)})),before,after};
  return {...result,proof:proofHash(result)};
}
