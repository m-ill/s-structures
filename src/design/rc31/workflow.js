import {createRc31Model,RC31_PRELIMINARY} from './model.js';
import {solveRc31Combo,frameHash} from './analysis.js';
import {stableHash} from '../../core/stableHash.js';
import {reviewFrame,rowKey,verifyRows,summarizeRows} from './review.js';

export const RC31_VERSION='rc31-elastic-pilot-v1';
export const RC31_REQUEST=Object.freeze({command:'run_rc31_elastic_pilot',version:1,scenario:'three-storey',maxCorrections:1});
const has=(keys,c)=>keys.includes(c.checkId);
const beamChecks=['rc-section-strength','rc-reinforcement-ratio','rc-serviceability','rc-deflection'];
const footingChecks=['foundation-flexure','foundation-reinforcement','foundation-spacing','foundation-distribution'];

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
   a.status==='NG'&&!['NG','OK'].includes(b.status))regressions.push(key);
  if(a.status==='NG'&&b.status==='OK'&&!b.incomplete)resolved.push(key);
  if(b.status==='NG')remaining.push(key);
 }
 const closed=new Set(resolved);
 const uncorrected=changes.flatMap(c=>c.triggers).filter(k=>!closed.has(k));
 return {accepted:resolved.length>0&&!regressions.length&&!uncorrected.length,
  regressions,resolved,remaining,uncorrected};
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

export async function runRc31({signal,onProgress=()=>{},solve=solveRc31Combo,concurrency=1}={}){
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>8)throw Error('RC31_CONCURRENCY');
 const check=()=>{if(signal?.aborted)throw Error('CANCELLED');};
 async function execute(stage,options){
  const model=createRc31Model(options),source=frameHash(model),byCombo={};
  const total=model.loadCombinations.length;
  const queue=model.loadCombinations.map(c=>c.id);
  const consume=async()=>{
   while(queue.length){
    check();
    const id=queue.shift();
    onProgress({pass:stage,stage:'analysis',done:Object.keys(byCombo).length,total,comboId:id});
    byCombo[id]=await solve(model,id,{signal,pass:stage});
    if(source!==frameHash(model))throw Error('RC31_MODEL_CHANGED');
   }
  };
  await Promise.all(Array.from({length:concurrency},consume));
  check();
  const ordered=Object.fromEntries(model.loadCombinations.map(c=>[c.id,byCombo[c.id]]));
  return reviewFrame(model,ordered,{signal,onProgress:s=>onProgress({pass:stage,...s})});
 }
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
