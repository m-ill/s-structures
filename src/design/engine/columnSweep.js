import {cageKey,columnProbes,momentVeto,shearVeto} from './columnActions.js';
import {columnPool} from './columnPool.js';
import {withLayout,sameLayout,sectionChanged,sortedMembers} from './layout.js';
import {compareCost,compareDesign,total} from './score.js';
import {analyzeFrame} from './frame.js';
import {localRow,solve} from './state.js';
import {requireInput} from './input.js';

const good=row=>row.status==='OK'&&!row.incomplete;
const ready=s=>!s.evaluation.failures.size&&!s.evaluation.limits.size&&
  !s.snapshot.excluded.length&&s.snapshot.rows.every(good);

function budgets(env) {
  const {settings,base,model,native}=env;
  if(!native)return {shapes:Infinity,trials:Infinity};
  const count=base.summary.combinations.length,stations=base.summary.stationCount;
  if(model.nodes.length>120||settings.deflectionLimit===null||base.excluded.length||
    !base.summary.combinations.some(c=>c.comboType==='service'))return {shapes:0,trials:0};
  return {shapes:Math.min(base.summary.method==='direct'?8:24,Math.floor(256/count)),
    trials:Math.floor(2000000/Math.max(1,stations))};
}

function statsFor(g) {
  return {group:g.name,total:0,rejected:0,details:{clearance:0,ties:0,bend:0,reinforcement:0,group:0},unknownReasons:[],
    shearRejected:0,repeatRejected:0,checked:0,ng:0,unknown:0,feasible:0,unavailable:0,dominated:0,deferred:0,
    frames:0,failedFrames:0,frameBlocked:0,changed:false,conclusive:false,
    hintsRemoved:(g.hintsBeforeLimit??g.count)-g.count};
}

// A small solve budget should not be spent entirely on undersized sections.
// Retain a range of areas including the large end for an overloaded group.
// This affects order/coverage only. All untested shapes stay deferred.
function preferredShapes(pool,rows,budget){
  const shapes=new Map();
  for(const {change:{b,h}} of pool)if(rows.some(r=>r.spec.b!==b||r.spec.h!==h))shapes.set(b+'x'+h,b*h);
  if(shapes.size<=budget)return null;
  if(!budget)return new Set();
  const order=[...shapes.keys()];
  const byArea=order.slice().sort((a,b)=>shapes.get(a)-shapes.get(b));
  const out=new Set(order.slice(0,Math.floor(budget/2)));
  const healthy=rows.every(good),slots=budget-out.size;
  if(healthy)byArea.reverse();
  for(let i=0;i<slots;i++)out.add(byArea[Math.round((byArea.length-1)*(1-i/slots))]);
  for(const key of order){if(out.size>=budget)break;out.add(key);}
  return out;
}

// Sweep a single group. Hold every other group fixed. For external action
// tables this is separable, as the objective uses fixed project denominators.
// For frames it is a coordinate search, never a project optimum certificate.
function sweep(env,initial,current,g,remaining,stats,notify) {
  const ids=g.members,initialRows=ids.map(i=>current.snapshot.rows[i]);
  const existing=initialRows.every(good)&&(!env.native||ready(current));
  const projectCost=rows=>env.price(total(rows.map(row=>row.quantities)));
  let best=existing?projectCost(initialRows):null,choice=null;
  stats.initialEligible=existing;
  stats.trialLimit=env.settings.fixedColumnTrials??env.settings.maxTrials;
  if(!remaining.trials){
    stats.total=stats.deferred=g.count;
    return null;
  }
  const pool=columnPool(env,initial,g,stats);
  requireInput(stats.total===g.count,'DESIGN_CATALOG_COUNT_MISMATCH',g.name);
  const allowed=env.native?preferredShapes(pool,initialRows,remaining.shapes):null;
  // Cache actions only, never checks or verdicts across reinforcement changes.
  const shapes=new Map(),prepared=new WeakMap(),failedCages=new Set();
  for(const [index,v] of pool.entries()) {
    if(best&&compareCost(v.cost,best)>=0){
      stats.dominated+=pool.length-index;
      break;
    }
    if(stats.checked>=stats.trialLimit||!remaining.trials) {
      stats.deferred+=pool.length-index;
      break;
    }
    const key=cageKey(v.change);
    if(failedCages.has(key)){stats.repeatRejected++;continue;}
    const next=ids.map(i=>withLayout(initial.specs[i],v.change));
    // Equal counts do not imply a common layout if the input carried
    // distinct surveyed centroids and only the hoop pitch changed.
    if(next.some(s=>!sameLayout(next[0],s))){
      stats.rejected++;stats.details.group++;
      continue;
    }
    let frame=current.frame,data=current.data;
    const resized=env.native&&ids.some((i,k)=>sectionChanged(current.specs[i],next[k]));
    if(resized){
      const key=v.change.b+'x'+v.change.h;
      if(!shapes.has(key)){
        if(!remaining.shapes||allowed&&!allowed.has(key)){stats.deferred++;continue;}
        remaining.shapes--;
        const specs=current.specs.slice();
        ids.forEach((i,k)=>{specs[i]=next[k];});
        try {
          frame=analyzeFrame(env.model,specs,env.analysis);
          shapes.set(key,{frame,data:sortedMembers(frame)});
          stats.frames++;env.solves++;
        }catch(e) {
          if(!e.code?.startsWith('FRAME_'))throw e;
          stats.failedFrames++;stats.firstError??=e.code;
          shapes.set(key,null);
        }
      }
      const saved=shapes.get(key);
      if(!saved){stats.unavailable++;continue;}
      ({frame,data}=saved);
    }
    const probes=columnProbes(env,next,ids,data,prepared);
    if(shearVeto(probes,env.settings.target)){stats.shearRejected++;continue;}
    stats.checked++;
    remaining.trials--;
    if(stats.checked===1||stats.checked%50===0)notify({checked:stats.checked,remaining:pool.length-index-1});
    const veto=momentVeto(probes,env);
    if(veto){
      stats.ng++;
      stats.lastRejection={order:v.order,cost:v.cost[0],...veto};
      failedCages.add(key);
      continue;
    }
    const rows=ids.map((i,k)=>localRow(env,g,next[k],data[i],env.context));
    if(rows.some(r=>r.problems.some(p=>p.id==='rc-section-strength'&&p.status==='NG')))
      failedCages.add(key);
    requireInput(compareCost(projectCost(rows),v.cost)===0,'DESIGN_COLUMN_COST_MISMATCH',g.name);
    let tested=null;
    if(env.native&&rows.every(good)){
      const specs=current.specs.slice();
      ids.forEach((i,k)=>{specs[i]=next[k];});
      // Recheck support movements, peers, locked neighbours and project limits.
      tested=solve(env,specs,frame);
    }
    const localPass=rows.every(good)&&(!env.native||ids.every(i=>good(tested.snapshot.rows[i])));
    const decision=localPass&&env.native?compareDesign(current.evaluation,tested.evaluation):null;
    if(localPass&&(!env.native||decision.accept)){
      best=v.cost;
      if(env.native&&!ready(tested))stats.partialStep=true;
      choice={ids,next,tested};
      stats.feasible++;
      stats.chosen=v.change;
      stats.dominated+=pool.length-index-1;
      break;
    }
    const local=tested?ids.map(i=>tested.snapshot.rows[i]):rows;
    const bad=local.find(r=>r.status==='NG');
    if(bad)stats.ng++;
    else if(localPass){
      // The local cage passed, but another member, a frame constraint
      // or the whole-project tie break disallowed the step.
      stats.frameBlocked++;
      stats.lastFrameBlock=decision;
      continue;
    }else {
      stats.unknown++;
      const problems=tested?.snapshot.problems??rows.flatMap(r=>r.problems);
      const q=problems.find(x=>x.status==='NOT_CHECKED');
      const reason=q?.reason??'UNRESOLVED';
      let item=stats.unknownReasons.find(x=>x.reason===reason);
      if(!item)stats.unknownReasons.push(item={reason,count:0,example:v.change,
        comboId:q?.comboId??null,cost:v.cost[0]});
      item.count++;
    }
    const p=bad?.problems?.[0]??tested?.snapshot.problems?.[0]??rows.find(r=>!good(r))?.problems?.[0];
    if(p)stats.lastRejection={order:v.order,cost:v.cost[0],id:p.id,comboId:p.comboId,reason:p.reason};
  }
  requireInput(stats.checked===stats.feasible+stats.ng+stats.unknown+stats.frameBlocked&&
    stats.total===stats.checked+stats.rejected+stats.unavailable+stats.dominated+stats.deferred+stats.shearRejected+stats.repeatRejected,
    'DESIGN_CATALOG_COUNT_MISMATCH',g.name);
  stats.conclusive=!stats.deferred&&!stats.unavailable&&!stats.unknown&&!stats.hintsRemoved&&
    !stats.partialStep&&!stats.frameBlocked;
  stats.changed=!!choice&&ids.some((i,k)=>!sameLayout(current.specs[i],choice.next[k]));
  return choice;
}

// A small group cost difference can sit inside project-scale rounding.
// Preserve the old layout if the project comparison cannot confirm a gain.
function acceptStep(current,tested,items) {
  const result=compareDesign(current.evaluation,tested.evaluation);
  if(result.accept)return true;
  requireInput(result.reason==='NO_GAIN','DESIGN_COLUMN_COMPARISON',result.reason);
  for(const item of items)if(item.changed){
    item.changed=false;
    item.noGain=true;
    item.conclusive=false;
    delete item.chosen;
  }
  return false;
}

export function sweepColumns(env,initial,pass,progress) {
  const groups=env.groups.filter(g=>g.perimeter);
  if(!groups.length)return pass;
  const remaining=budgets(env),items=[];
  const report={scope:env.native?'coordinate':'fixed',items,changed:0,
    previousStop:pass.history.some(h=>h.search.length)?pass.stop:null};
  let current=pass.current;
  const fixed=current.specs.slice();
  for(const g of groups){
    const stats=statsFor(g);
    items.push(stats);
    const notify=data=>progress({phase:'columns',group:g.name,index:items.length,total:groups.length,...data});
    notify({});
    // Reserve a share of the remaining solve budget for later groups.
    // Cages at the current geometry can still reuse the existing frame.
    const share={shapes:Math.ceil(remaining.shapes/(groups.length-items.length+1)),trials:remaining.trials};
    const choice=sweep(env,initial,current,g,share,stats,notify);
    remaining.trials=share.trials;
    remaining.shapes-=stats.frames+stats.failedFrames;
    if(!choice)continue;
    if(env.native) {
      if(!acceptStep(current,choice.tested,[stats]))continue;
      current=choice.tested;
    } else choice.ids.forEach((id,k)=>{fixed[id]=choice.next[k];});
    report.changed++;
  }
  if(!env.native&&report.changed) {
    const tested=solve(env,fixed);
    if(acceptStep(current,tested,items))current=tested;
    else report.changed=0;
  }
  report.partial=items.some(x=>x.deferred||x.unavailable||x.hintsRemoved);
  report.inconclusive=items.some(x=>!x.conclusive);
  const stop=items.some(x=>x.deferred||x.hintsRemoved)?'COLUMN_BUDGET':
    items.some(x=>x.unavailable)?'COLUMN_UNAVAILABLE':report.inconclusive?'COLUMN_INCONCLUSIVE':
    env.native?'COLUMN_COORDINATE':'COLUMN_FIXED';
  return {...pass,current,columnReview:report,stop};
}
