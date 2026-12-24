import {createRc31Model,RC31_PRELIMINARY} from './model.js';
import {solveRc31Combo,frameHash} from './analysis.js';
import {stableHash} from '../../core/stableHash.js';
import {reviewFrame,rowKey,verifyRows,summarizeRows} from './review.js';
import {stabilityReview} from './stabilityReview.js';

export const RC31_VERSION='rc31-elastic-pilot-v2';
export const RC31_REQUEST=Object.freeze({command:'run_rc31_elastic_pilot',version:1,scenario:'three-storey',maxCorrections:1});
export const RC33_REQUEST=Object.freeze({...RC31_REQUEST,version:2,firstOrderStudy:true});
export const RC34_REQUEST=Object.freeze({...RC33_REQUEST,version:3,maxCorrections:2,detailStudy:true});
const has=(keys,c)=>keys.includes(c.checkId);
const beamChecks=['rc-section-strength','rc-reinforcement-ratio','rc-serviceability','rc-deflection'];
const footingChecks=['foundation-flexure','foundation-reinforcement','foundation-spacing','foundation-distribution'];
const hasEndExcess=row=>row.moments?.some(m=>m.diagnostic?.ends.some(p=>p.exceeds))===true;

export function proposeCorrections(rows){
 const changes=[];
 const propose=(area,match,patch)=>{
  const sources=rows.filter(row=>row.status==='NG'&&match(row));
  if(sources.length)changes.push({area,patch,triggers:sources.map(rowKey),
    entities:[...new Set(sources.map(r=>r.entityId))].sort(),
    checks:[...new Set(sources.map(r=>r.checkId))].sort()});
 };
 // Bounded detailing alternatives for this pilot only. Recheck the entire
 // cage and all joints, supports and combinations, including innocent members.
 const deficient=c=>c.checkId==='rc-confinement'&&
  c.specialFrame?.some(v=>v.id==='beam-minimum-face-steel'&&v.status==='NG');
 propose('BX',c=>/^BX[1-3][012]$/.test(c.entityId)&&(has(beamChecks,c)||deficient(c)),{mainX:13,sideX:13});
 propose('BY',c=>/^BY[1-3][01][01]$/.test(c.entityId)&&deficient(c),{sideY:13});
 propose('FOOTINGS',c=>c.entityId.startsWith('foundation:')&&has(footingChecks,c),{footingBottomSpacing:100});
 // One pre-screened square column family for this synthetic frame. Rebuilding
 // the model regenerates all gravity masses, lateral forces and joint details.
 propose('COLUMNS',c=>c.checkId==='rc-stability'&&/^C[1-3][01][012]$/.test(c.entityId)&&hasEndExcess(c),{columnWidth:.66});
 return changes;
}

export function compareReanalysis(before,trial,changes){
 if(!before?.sourceHash||!trial?.sourceHash||before.sourceHash===trial.sourceHash||
   !before.rows?.length||!trial.rows?.length||!changes?.length||
   JSON.stringify(before.comboIds)!==JSON.stringify(trial.comboIds)||
   JSON.stringify(proposeCorrections(before.rows))!==JSON.stringify(changes))
  throw Error('RC31_CORRECTION_IDENTITY');
 const index=run=>{
  const map=new Map();
  for(const r of run.rows){
   if(map.has(rowKey(r))||!['OK','NG','N_A','NOT_CHECKED','WARN','FAILED'].includes(r.status)||
     r.ratio!=null&&!Number.isFinite(r.ratio))throw Error('RC31_COMPARISON_INVALID');
   map.set(rowKey(r),r);
  }
  return map;
 };
 const original=index(before),next=index(trial),regressions=[],resolved=[],remaining=[];
 if(original.size!==next.size)throw Error('RC31_COMPARISON_SCOPE');
 for(const [key,a] of original){
  const b=next.get(key);
  if(!b)throw Error('RC31_COMPARISON_SCOPE');
  if((a.status==='N_A')!==(b.status==='N_A')||a.status==='N_A'&&a.reason!==b.reason||
   a.status==='OK'&&b.status!=='OK'||!a.incomplete&&b.incomplete||
   b.status==='NG'&&(a.status!=='NG'||b.reason!==a.reason)||['FAILED','WARN'].includes(b.status)||
   Number.isFinite(a.ratio)&&!Number.isFinite(b.ratio)&&a.status===b.status||
   a.status==='NG'&&!['NG','OK'].includes(b.status)||
   a.moments&&stabilityRegressed(a,b))regressions.push(key);
  if(a.status==='NG'&&b.status==='OK'&&!b.incomplete)resolved.push(key);
  if(b.status==='NG')remaining.push(key);
 }
 const closed=new Set(resolved);
 // Closing an end exceedance is a narrower objective than closing an NG
 // row. A shifted internal zero may still keep that same row NG.
 const ends=changes.find(c=>c.area==='COLUMNS')?.triggers??[];
 const repairedEnds=ends.filter(k=>!hasEndExcess(next.get(k))&&!next.get(k).incomplete);
 const uncorrected=changes.flatMap(c=>c.triggers.filter(k=>
  c.area==='COLUMNS'?!repairedEnds.includes(k):!closed.has(k)));
 // Moving a zero can redistribute excess within an already flagged axis.
 // Expose every local increase and reject worsening of the envelope or
 // summed length. These are pilot selection guards, not KDS acceptance rules.
 const localChanges=[];
 const stats=map=>{
  const byAxis=new Map();
  let width=0,total=0,excess=0;
  for(const [key,r] of map)for(const m of r.moments??[]){
   const zones=m.diagnostic?.intervals??[];
   let sum=0,peak=0;
   for(const z of zones){
    width=Math.max(width,z.end-z.start);
    sum+=z.end-z.start;
    peak=Math.max(peak,z.maxExcess);
   }
   total+=sum;excess=Math.max(excess,peak);
   byAxis.set(key+'|'+m.axis,{sum,peak});
  }
  return {byAxis,width,total,excess};
 };
 const a=stats(original),b=stats(next);
 for(const metric of ['width','total','excess'])
  if(b[metric]>a[metric]+1e-9)regressions.push('rc-stability|'+metric);
 for(const [key,was] of a.byAxis){
  const now=b.byAxis.get(key);
  if(!now)continue;
  const wider=now.sum>was.sum+1e-9,higher=now.peak>was.peak+1e-9;
  if(wider||higher)localChanges.push({key,wider,higher});
 }
 return {accepted:!!(resolved.length||repairedEnds.length)&&!regressions.length&&!uncorrected.length,
  regressions,resolved,repairedEnds,remaining,uncorrected,localChanges};
}

function stabilityRegressed(a,b){
 if(!b.moments||b.moments.length!==2||a.moments.length!==2)return true;
 return a.moments.some((m,i)=>{
  const prev=m.diagnostic,next=b.moments[i].diagnostic;
  if(m.axis!==b.moments[i].axis||!prev||!next)return true;
  const count=(d,test)=>d.intervals.filter(test).length;
  return next.ends.some((p,i)=>p.exceeds&&(!prev.ends[i].exceeds||p.excess>prev.ends[i].excess+1e-9))||
   next.peakExcesses.some(p=>!prev.peakExcesses.some(q=>q.field===p.field&&q.sign===p.sign))||
   next.intervals.length>prev.intervals.length||
   count(next,z=>!z.firstZero&&!z.physicalEnd)>count(prev,z=>!z.firstZero&&!z.physicalEnd);
 });
}

// Independent resultant check for this fixture's explicit, global UDLs
// and point forces. Includes gravity assigned directly at the six supports.
export function auditResultants(model,run){
 const combinations=[],byId=new Map(model.members.map(r=>[r.id,r]));
 const nodes=new Map(model.nodes.map(r=>[r.id,r]));
 for(const combo of model.loadCombinations){
  const set=run.responses.find(r=>r.id===combo.id),sum=[0,0,0];
  for(const load of model.loads){
   const factor=combo.factors[load.case]??0,axis='xyz'.indexOf(load.dir.at(-1));
   if(!['nodal','udl'].includes(load.type)||axis<0)throw Error('RC31_LOAD_SCOPE');
   let force=load.P;
   if(load.type==='udl'){
    const member=byId.get(load.member),a=nodes.get(member.n1),b=nodes.get(member.n2);
    force=load.w*Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
   }
   sum[axis]+=(load.dir.startsWith('-')?-1:1)*force*factor;
  }
  const supports=new Set(model.nodes.filter(n=>n.support==='fixed').map(n=>n.id));
  for(const r of set.reactions){
   if(!supports.delete(r.node))throw Error('RC31_REACTION_SCOPE');
   sum[0]+=r.rx;sum[1]+=r.ry;sum[2]+=r.rz;
  }
  const maximum=Math.max(...sum.map(Math.abs));
  if(supports.size||!Number.isFinite(maximum)||maximum>1e-6)throw Error('RC31_FORCE_IMBALANCE '+combo.id);
  combinations.push({comboId:combo.id,residualKN:sum,maximum});
 }
 const flags=run.rows.filter(r=>r.checkId==='rc-stability'&&r.status==='NG');
 const peakExcesses=flags.filter(r=>r.moments?.some(m=>m.peaks?.some(p=>
  p.second.value-1.4*p.first.value>1e-9+1e-9*Math.max(p.first.value,p.second.value))));
 return {combinations,maxImbalanceKN:Math.max(...combinations.map(c=>c.maximum)),
  stabilityNG:flags.length,withZeroReference:flags.filter(r=>r.moments?.some(m=>m.zeroReference)).length,
  withSignedPeakExcess:peakExcesses.length,
  peakCoverage:flags.filter(r=>r.moments?.length===2&&r.moments.every(m=>m.peaks?.length===2)).length};
}

export function finishRc31(before,trial=null){
 const changes=proposeCorrections(before.rows);
 if(Boolean(changes.length)!==Boolean(trial))throw Error('RC31_TRIAL_REQUIRED');
 const config={...RC31_PRELIMINARY,...Object.assign({},...changes.map(p=>p.patch))};
 for(const [run,options] of [[before,RC31_PRELIMINARY],[trial,config]]){
  if(!run)continue;
  const model=createRc31Model(options);
  if(frameHash(model)!==run.sourceHash)throw Error('RC31_WRONG_MODEL');
  if(stableHash(verifyRows(model,run.rows))!==stableHash(run.coverage)||
    stableHash(stabilityReview(model,run.rows))!==stableHash(run.stability)||
    stableHash(summarizeRows(run.rows))!==stableHash(run.summary)||
    stableHash(run.comboIds)!==stableHash(model.loadCombinations.map(c=>c.id))||
    stableHash(run.responses.map(r=>r.id))!==stableHash(run.comboIds)||
    run.responses.some(r=>!r.mesh?.converged||r.mesh.maximumNormalizedChange>1||
      !Number.isFinite(r.mesh.maximumNormalizedChange)||r.forces.length!==39||r.reactions.length!==6))
   throw Error('RC31_REVIEW_STALE');
 }
 const equilibrium={before:auditResultants(createRc31Model(),before),
  trial:trial?auditResultants(createRc31Model(config),trial):null};
 const comparison=trial?compareReanalysis(before,trial,changes):null;
 const selected=comparison?.accepted?'trial':'before';
 const result=selected==='trial'?trial:before;
 const disposition=result.summary.counts.NG?'NG':'REVIEW_REQUIRED';
 return {version:RC31_VERSION,request:RC31_REQUEST,initial:RC31_PRELIMINARY,proposed:config,before,
  trial,changes,comparison,selected,disposition,equilibrium,designTransferAllowed:false,
  engineeringQualification:'NOT_ESTABLISHED'};
}

export async function solveRc31Frame(stage,options,{signal,onProgress=()=>{},solve=solveRc31Combo,concurrency=1}={}){
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>8)throw Error('RC31_CONCURRENCY');
 const check=()=>{if(signal?.aborted)throw Error('CANCELLED');};
 const model=createRc31Model(options),source=frameHash(model),byCombo={};
 const total=model.loadCombinations.length;
 const queue=model.loadCombinations.map(c=>c.id);
 let stopped=false;
 const consume=async()=>{
  while(queue.length&&!stopped){
   check();
   const id=queue.shift();
   onProgress({pass:stage,stage:'analysis',done:Object.keys(byCombo).length,total,comboId:id});
   try{byCombo[id]=await solve(model,id,{signal,pass:stage});}
   catch(error){stopped=true;throw error;}
   if(stopped)return;
   if(source!==frameHash(model))throw Error('RC31_MODEL_CHANGED');
  }
 };
 try{await Promise.all(Array.from({length:concurrency},consume));}
 catch(error){stopped=true;throw error;}
 check();
 const ordered=Object.fromEntries(model.loadCombinations.map(c=>[c.id,byCombo[c.id]]));
 return reviewFrame(model,ordered,{signal,onProgress:s=>onProgress({pass:stage,...s})});
}

export async function runRc31(options={}){
 const execute=(pass,settings)=>solveRc31Frame(pass,settings,options);
 const check=()=>{if(options.signal?.aborted)throw Error('CANCELLED');};
 const before=await execute('before',RC31_PRELIMINARY),changes=proposeCorrections(before.rows);
 check();
 const trial=changes.length?await execute('trial',Object.assign({},...changes.map(c=>c.patch))):null;
 check();
 return finishRc31(before,trial);
}

export function rc31Csv(run){
 const keys=['comboId','entityId','checkId','status','ratio','x','demand','capacity','reason','incomplete','review','codeStatus'];
 const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 return '\uFEFF'+[keys,...run.rows.map(row=>keys.map(k=>row[k]))].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}
