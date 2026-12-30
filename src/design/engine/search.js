import {candidates,withLayout,sameLayout,layoutKey,sectionChanged} from './layout.js';
import {compareCost,compareDesign,quantities,rating,total} from './score.js';
import {prepareSectionScreen} from './section.js';
import {steelQuantity} from './steel.js';
import {actions,localRow} from './state.js';

function compareTrial(a,b) {
  const {evaluation:x}=a,{evaluation:y}=b;
  return compareCost(x.rank,y.rank)||compareCost(x.cost,y.cost)||a.order-b.order;
}
const byPrice=(a,b)=>compareCost(a.cost,b.cost)||a.order-b.order;
const stiffness=s=>s.material==='rc'?s.b*s.h**3:0;

function shortlist(env,state,g,limit,service,stats,ceiling) {
  const {data,specs}=state, first=specs[g.members[0]];
  const steel=first.material==='steel';
  const screens=steel?[]:g.members.map(i=>prepareSectionScreen(actions(data[i],specs[i]),env.settings));
  const pool=[];
  for(const change of candidates(g,first)) {
    stats.enumerated++;
    let changed=false,score=0,feasible=true,valid=true;
    const parts=[];
    for(const [j,i] of g.members.entries()) {
      const spec=withLayout(specs[i],change);
      changed||=!sameLayout(spec,specs[i]);
      const q=steel?steelQuantity(spec):screens[j](spec);
      if(!Number.isFinite(q.steelKg)||q.steelKg<=0||!Number.isFinite(q.concreteM3)){valid=false;break;}
      parts.push(quantities(spec,q));
      if(!steel){score=Math.max(score,q.score??1e6);feasible&&=q.feasible;}
    }
    if(!valid){stats.invalid++;continue;}
    if(!changed){stats.unchanged++;continue;}
    const item={change,order:stats.enumerated,cost:env.price(total(parts)),score,feasible};
    if(ceiling&&compareCost(item.cost,ceiling)>=0){stats.dominated++;continue;}
    pool.push(item);
  }
  // Small catalogs are enumerated exactly. For larger ones interleave
  // low-cost, reserve and diverse sections. Heuristics only order work.
  if(pool.length<=limit||steel)return pool.sort(byPrice);
  const goal=env.settings.target;
  const byRank=(a,b)=>Number(b.feasible)-Number(a.feasible)||
    Math.max(0,a.score-goal)-Math.max(0,b.score-goal)||byPrice(a,b);
  const ranked=pool.sort(byRank);
  const strong=pool.filter(r=>r.feasible&&r.score<=goal*.82).sort(byPrice);
  const distinct=new Map();
  for(const row of ranked) {
    const key=row.change.b+'x'+row.change.h;
    if(!distinct.has(key))distinct.set(key,row);
  }
  const sizes=[...distinct.values()];
  if(service)sizes.sort((a,b)=>stiffness({...b.change,material:'rc'})-stiffness({...a.change,material:'rc'}));
  const reserve=[...pool].sort((a,b)=>Number(b.feasible)-Number(a.feasible)||a.score-b.score||byPrice(a,b));
  const take=new Set();
  for(let i=0;take.size<limit&&i<pool.length;i++) {
    for(const v of [ranked[i],strong[i],sizes[i],i<2?reserve[i]:null])
      if(v&&take.size<limit)take.add(v);
  }
  return [...take];
}

// Match the current RC dead-load basis (including any slab deduction).
// Density and span are invariant within each member. Require a reduction
// on every member, separately from the gross concrete and objective tests.
function lighterMember(m,s,weight) {
  const slab=s.kind==='beam'?weight.beamSlabMm:0;
  const unit=weight.unitWeightKNm3??m.density*9.80665;
  const current=unit*(m.area-m.b*slab/1e6)*m.length;
  const proposed=unit*(s.b*(s.h-slab)/1e6)*s.length;
  return Number.isFinite(current)&&Number.isFinite(proposed)&&proposed>0&&compareCost([proposed],[current])<0;
}

function strengthOnly(evaluation) {
  if(!evaluation.failures.size)return false;
  for(const p of evaluation.failures.values()) {
    if(p.status!=='NG'||!Number.isFinite(p.ratio)||!['rc-section-strength','reserve'].includes(p.id))return false;
  }
  return true;
}

export function findOptions(env,state,g) {
  const {name,members}=g,{specs,snapshot,data}=state;
  const stats={group:name,enumerated:0,invalid:0,unchanged:0,dominated:0,exact:0,eligible:0,refused:0,
    complete:false,firstConflict:null,leaders:[],weightCandidates:0,weightEligible:0,weightTried:0};
  const weightOptions=[];
  if(g.fixed) return {stats:{...stats,reason:'LOCKED'},options:[],weightOptions};
  // An unmodified/locked neighbour may govern a continuous frame. A more
  // expensive local section can then be the least-cost *feasible* project.
  const joints=new Set(members.flatMap(i=>[data[i].n1,data[i].n2]));
  const neighbour=env.native&&data.some((m,i)=>snapshot.rows[i].status==='NG'&&
    !members.includes(i)&&(joints.has(m.n1)||joints.has(m.n2)));
  stats.adjacentDemand=neighbour;
  const service=neighbour||members.some(i=>snapshot.rows[i].checks.some(c=>c.id==='service-chord'&&c.status==='NG'))||
    snapshot.projectChecks.some(c=>c.status==='NG');
  const context=env.context,before=rating(members.map(i=>localRow(env,g,specs[i],data[i],context)),env.price);
  const enforce=members.some(i=>snapshot.rows[i].checks.some(c=>c.id==='group'));
  const ceiling=!service&&!enforce&&!before.failures.size?before.cost:null;
  const list=shortlist(env,state,g,env.settings.maxTrials,service,stats,ceiling);
  const kept=[],weight=snapshot.analysis?.selfWeight;
  // A partial lock is already enforced by the catalog. A group mismatch,
  // service problem, or missing check must never open this extra path.
  const canRecheck=env.native&&ceiling&&['native','add','delta'].includes(weight?.mode)&&
    snapshot.projectChecks.every(c=>c.status==='OK')&&
    members.every(i=>specs[i].material==='rc'&&snapshot.rows[i].status==='OK'&&!snapshot.rows[i].incomplete);
  for(const item of list) {
    const next=members.map(i=>withLayout(specs[i],item.change));
    const rows=next.map((s,j)=>localRow(env,g,s,data[members[j]],context));
    const evaluation=rating(rows,env.price);
    stats.exact++;
    const decision=compareDesign(before,evaluation);
    const resize=next.some((s,j)=>sectionChanged(specs[members[j]],s));
    // A service drift or a nonuniform group may require an upsize even
    // when it is more expensive. Only a subsequent project solve can accept it.
    const exploratory=decision.reason==='NO_GAIN'&&(service&&resize||enforce);
    const priceOnly=decision.reason==='LOWER_OBJECTIVE'&&evaluation.failures.size>0;
    if((decision.accept&&(!priceOnly||service||enforce))||exploratory) {
      kept.push({order:item.order,change:item.change,group:g,next,evaluation,resize,
        reason:exploratory?'GLOBAL_CONSTRAINT':decision.reason});
    }else{
      stats.refused++;
      if(decision.problem)stats.firstConflict??=decision.problem;
      // Preserve shortlist order and the normal rejection. Only a fresh
      // whole-frame analysis can establish whether this change is usable.
      if(canRecheck&&resize&&compareCost(evaluation.cost,before.cost)<0&&
         evaluation.summary.concreteM3<before.summary.concreteM3&&strengthOnly(evaluation)&&
         next.every((s,j)=>lighterMember(data[members[j]],s,weight))) {
        stats.weightEligible++;
        if(weightOptions.length<2)weightOptions.push({order:item.order,change:item.change,group:g,next,evaluation,resize,reason:'WEIGHT_RECHECK'});
      }
    }
  }
  stats.complete=!stats.invalid&&stats.exact+stats.unchanged+stats.dominated===stats.enumerated;
  stats.eligible=kept.length;
  kept.sort(compareTrial);
  if(service) {
    // Prioritize a stiffer option for a service failure, retaining the
    // cheaper alternatives for fallback if the first one fails the re-solve.
    const s=specs[members[0]];
    const stiffer=kept.findIndex(v=>v.resize&&(s.material==='steel'?v.next[0].area>s.area:stiffness(v.next[0])>stiffness(s)));
    if(stiffer>0)kept.unshift(...kept.splice(stiffer,1));
  }
  const selected=[],sections=new Set();
  for(const v of kept) {
    const key=v.change.sectionId??[v.change.b,v.change.h].join('x');
    if(sections.has(key))continue;
    selected.push(v); sections.add(key);
    if(selected.length===3)break;
  }
  if(service){
    const current=specs[members[0]];
    const larger=kept.filter(o=>o.resize&&(current.material==='steel'?
      o.next[0].area>current.area:stiffness(o.next[0])>stiffness(current)));
    const biggest=larger.sort((a,b)=>current.material==='steel'?
      b.next[0].area-a.next[0].area:stiffness(b.next[0])-stiffness(a.next[0]))[0];
    if(biggest&&!selected.includes(biggest))selected.push(biggest);
  }
  // Include a reinforcement-only fallback of the leading geometry. A
  // lighter bar arrangement can fail after self-weight redistribution.
  if(selected.length&&specs[members[0]].material==='rc'){
    const best=selected[0].change;
    const alt=kept.slice(1).find(v=>v.change.b===best.b&&v.change.h===best.h);
    if(alt)selected.splice(1,0,alt);
  }
  stats.leaders=selected.map(v=>({change:v.change,reason:v.reason,...v.evaluation.summary}));
  stats.reason=!stats.enumerated?'NO_CANDIDATES':selected.length?'PROPOSED':stats.complete?'NO_LOCAL_GAIN':'SEARCH_LIMIT';
  stats.weightCandidates=weightOptions.length;
  return {stats,options:selected,weightOptions};
}

export function changedSpecs(specs,batch) {
  const next=specs.slice();
  for (const opt of batch) opt.group.members.forEach((i,j)=>{next[i]=opt.next[j];});
  return next;
}
export const planKey=specs=>JSON.stringify(specs.map(layoutKey));
