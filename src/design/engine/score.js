// Incompleteness is not zero utilization. Compare by (member, check, combo)
// before ranking quantities, including all unchanged members after a solve.
import {requireInput} from './input.js';

export function quantities(spec,estimate) {
  const {concreteM3,steelKg}=estimate;
  requireInput([concreteM3,steelKg].every(x=>Number.isFinite(x)&&x>=0)&&steelKg>0,
    'DESIGN_QUANTITY_UNKNOWN',spec.id);
  return {concreteM3,rebarKg:spec.material==='rc'?steelKg:0,steelKg:spec.material==='steel'?steelKg:0};
}
export function total(parts) {
  const q={concreteM3:0,rebarKg:0,steelKg:0};
  for(const p of parts) {
    q.concreteM3+=p.concreteM3; q.rebarKg+=p.rebarKg; q.steelKg+=p.steelKg;
  }
  return q;
}

const mass=q=>q.rebarKg+q.steelKg;
export function objective(settings,basis) {
  const {goal,prices:p}=settings;
  if(goal==='cost')return q=>[q.concreteM3*p.concrete+q.rebarKg*p.rebar+q.steelKg*p.steel,mass(q),q.concreteM3];
  if(goal==='steel')return q=>[mass(q),q.concreteM3];
  if(goal==='concrete')return q=>[q.concreteM3,mass(q)];
  // Equal weights on the two *project* aggregates present in the input.
  // The same denominators are used for every group throughout the search.
  return q=>[(mass(q)/mass(basis)+(basis.concreteM3?q.concreteM3/basis.concreteM3:0))/
    (basis.concreteM3?2:1),mass(q),q.concreteM3];
}
export function compareCost(a,b) {
  for(let i=0;i<a.length;i++) {
    const d=a[i]-b[i];
    if(Math.abs(d)>1e-10*Math.max(1,Math.abs(a[i]),Math.abs(b[i]))) return d;
  }
  return 0;
}

export function addCheck(checks,id,demand,capacity,unit,at=null,reason=null) {
  const ratio=Number.isFinite(demand)&&demand>=0&&Number.isFinite(capacity)&&capacity>0?demand/capacity:null;
  checks.push({id,status:ratio===null?'NOT_CHECKED':ratio>1?'NG':'OK',ratio,demand,capacity,unit,at,reason});
}
function collect(row,out) {
  const put=(problem,combo)=>{
    const {id,status,reason}=problem;
    if(!['NG','NOT_CHECKED'].includes(status))return;
    const key=JSON.stringify([row.id,id,combo,status]);
    // A reference value on an unresolved comparison is not progress.
    const ratio=status==='NG'&&Number.isFinite(problem.ratio)?problem.ratio:null;
    const prev=out.get(key);
    if(!prev||prev.ratio!==null&&(ratio===null||prev.ratio<ratio))out.set(key,{
      memberId:row.id,id,status,comboId:combo,reason:reason??null,ratio});
  };
  for(const p of row.problems??[])put(p,p.comboId??null);
  for(const c of row.checks)put(c,c.at?.comboId??null);
}

export function finishRow(spec,result,extra=[]) {
  const checks=[...result.checks,...extra];
  requireInput(result.checks.length&&checks.every(c=>['NG','OK','NOT_CHECKED','N_A'].includes(c.status)&&
    (c.status!=='OK'||c.ratio===null||Number.isFinite(c.ratio)&&c.ratio<=1)),'DESIGN_CHECK_INCONSISTENT',spec.id);
  const problems=result.problems??[];
  const incomplete=problems.some(p=>p.status==='NOT_CHECKED')||!!result.incomplete||result.status==='NOT_CHECKED'||checks.some(c=>c.status==='NOT_CHECKED');
  const failed=problems.some(p=>p.status==='NG')||result.status==='NG'||checks.some(c=>c.status==='NG');
  const status=failed?'NG':incomplete?'NOT_CHECKED':'OK';
  const values=checks.filter(c=>Number.isFinite(c.ratio));
  const governing=values.reduce((a,b)=>!a||b.ratio>a.ratio?b:a,null);
  return {id:spec.id,spec,status,incomplete,checks,problems:result.problems??[],bars:result.bars??[],
    ratio:governing?.ratio??null,forceRatio:result.forceRatio??null,governing:governing?.id??null,
    quantities:quantities(spec,result),
    ...(spec.material==='rc'?{states:result.states??[],centroidDepth:result.centroidDepth??null,
      ...(result.strainAudit?{strainAudit:result.strainAudit}:{}),omissions:result.omissions??[]}:{} )};
}

export function rating(rows,price,extra=[]) {
  const failures=new Map(),limits=new Map();
  for (const row of [...rows,...extra]) {
    collect(row,failures);
    if(row.limits)for(const [key,value] of row.limits)limits.set(key,value);
    const missing=row.incomplete||row.status==='NOT_CHECKED';
    // A failed or incomplete kernel must supply at least one named reason.
    if(missing&&!row.checks.some(c=>c.status==='NOT_CHECKED')&&!row.problems?.some(p=>p.status==='NOT_CHECKED'))
      failures.set(JSON.stringify([row.id,'UNRESOLVED']),{memberId:row.id,id:'UNRESOLVED',status:'NOT_CHECKED',ratio:null});
    if(row.status==='NG'&&!row.checks.some(c=>c.status==='NG'))
      failures.set(JSON.stringify([row.id,'FAILED']),{memberId:row.id,id:'FAILED',status:'NG',ratio:null});
  }
  const q=total(rows.map(r=>r.quantities)),cost=price(q);
  const missing=[...failures.values()].filter(c=>c.status==='NOT_CHECKED').length;
  const failed=failures.size-missing,rank=[missing,failed,0,0];
  for(const {status,ratio} of failures.values())if(status==='NG'&&Number.isFinite(ratio)) {
    rank[2]=Math.max(rank[2],ratio);rank[3]+=Math.max(0,ratio-1);
  }
  return {failures,limits,rank,cost,summary:{...q,objective:cost[0],ng:failed,unchecked:missing,
    members:rows.length,okMembers:rows.filter(r=>r.status==='OK').length,
    ngMembers:rows.filter(r=>r.status==='NG').length,
    incompleteMembers:rows.filter(r=>r.incomplete).length}};
}

export function compareDesign(before,after) {
  let improved=before.failures.size>after.failures.size||
    (before.limits?.size??0)>(after.limits?.size??0);
  for(const [k,p] of after.failures) {
    const old=before.failures.get(k);
    if(!old)return {accept:false,reason:'NEW_PROBLEM',problem:p};
    if(old.ratio!==null&&(p.ratio===null||p.ratio>old.ratio+1e-9))
      return {accept:false,reason:'WORSE_PROBLEM',problem:p};
    if(p.ratio!==null&&old.ratio!==null&&p.ratio<old.ratio-1e-9)improved=true;
  }
  // Do not let a lower governing ratio hide an overload or a newly
  // failed detail under the same member/check/combination identifier.
  for(const [k,p] of after.limits??[]) {
    const old=before.limits?.get(k);
    if(!old)return {accept:false,reason:'NEW_PROBLEM',problem:p};
    if(old.ratio!==null&&(p.ratio===null||p.ratio>old.ratio+1e-9))
      return {accept:false,reason:'WORSE_PROBLEM',problem:p};
    if(p.ratio!==null&&old.ratio!==null&&p.ratio<old.ratio-1e-9)improved=true;
  }
  if(improved)return {accept:true,reason:after.failures.size?'PARTIAL':'RESOLVED'};
  // Unchanged problem keys are still reported on a cheaper proposal.
  const cheaper=compareCost(after.cost,before.cost)<0;
  return {accept:cheaper,reason:cheaper?'LOWER_OBJECTIVE':'NO_GAIN'};
}
