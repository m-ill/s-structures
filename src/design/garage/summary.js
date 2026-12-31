import {stableHash} from '../../core/stableHash.js';
import {summarize} from './members.js';

export function garageRows(v) {
  return [...v.members,...v.panels,...v.walls,...v.joints,...v.foundations.rows];
}
export function controls(row) {
  if (!row.cases) return row.checks??[];
  return Object.entries(row.cases).flatMap(([combo,c])=>(c.checks??[]).map(d=>({...d,combo})));
}
// A conditional ratio can exceed the governing failure. Retain the full
// numerical envelope, but always identify an actual failure on an NG row.
export function governing(row) {
  if (row.status!=='NG'||row.peak?.status==='NG')return row.peak;
  const failed=controls(row).filter(c=>c.status==='NG');
  return failed.find(c=>!Number.isFinite(c.ratio))??
    failed.reduce((a,c)=>!a||c.ratio>a.ratio?c:a,null);
}

// The historical detail is a separate sensitivity study. Show the active
// detail first and never merge a sensitivity case into its checks.
export function panelStudyRows(row) {
  const q=row.detailStudy;
  if (!q) return [];
  const rows=[...row.checks.filter(c=>c.status==='NG'||['v0.shear','v0.interface'].includes(c.id))
    .map(c=>({source:'적용 · '+row.mark,check:c}))];
  for (const p of q.cases) {
    const keys=new Set(['hcs.end','hcs.interface','hcs.cutoff','hcs.pour']);
    const chosen=p.checks.filter(c=>c.status==='NG'||c.id===p.peak?.id||
      (p.id==='archive'&&keys.has(c.id))||c.ratio>1);
    for (const check of chosen) rows.push({source:p.label,check,fc:p.fc});
  }
  return rows;
}

export const category=r=>r.kind==='cap'||r.kind==='group'?'foundation':r.kind||'joint';
const blank=()=>({total:0,OK:0,REVIEW:0,NOT_CHECKED:0,NG:0});
function add(a,s) {
  a.total++;
  a[Object.hasOwn(a,s)?s:'NOT_CHECKED']++;
}

export function garageSummary(v) {
  const rows=garageRows(v), counts=blank(),checks=blank(),families={};
  const ids=new Set();
  let holds=0;
  for (const r of rows) {
    const k=category(r);
    if (ids.has(r.id)) throw new Error('검토 식별자 중복 · '+r.id);
    ids.add(r.id);
    const group=families[k]??={counts:blank(),checks:blank()};
    add(counts,r.status);add(group.counts,r.status);
    const c=controls(r);
    if (r.holds.length) holds++;
    for (const x of c) {add(checks,x.status);add(group.checks,x.status);}
    if (!c.length) {add(checks,'NOT_CHECKED');add(group.checks,'NOT_CHECKED');}
  }
  return {counts,checks,families,holds,ground:groundScope(v),linked:v.foundations.totals.linked,calculated:v.foundations.totals.calculated,
    unmatched:v.foundations.unmatched.length,openArea:v.ledger.openArea,
    pcBeams:v.members.filter(r=>r.material==='PC'&&r.kind==='beam').length,
    pcColumns:v.members.filter(r=>r.material==='PC'&&r.kind==='column').length,
    hollow:v.panels.filter(r=>['HCS','PC'].includes(r.material)).length};
}

export function combineFoundationChecks(f) {
  for (const row of f.rows) {
    const {peak,status}=summarize(controls(row),row.holds);
    row.peak=peak;
    if (status==='NG') row.status='NG';
  }
}

const priority={OK:0,REVIEW:1,NOT_CHECKED:2,NG:3};
const severity=x=>Number.isFinite(x?.ratio)?x.ratio:x?.status==='NG'?Infinity:-Infinity;
// No utilization is available when, for example, capacity is zero. A
// missing ratio must not hide an NG with no calculable resistance.
const worse=(x,y)=>!y||priority[x.status]>priority[y.status]||
  x.status===y.status&&severity(x)>severity(y);
function response(r) {
  if (r.cases) return Object.fromEntries(Object.entries(r.cases).map(([k,c])=>[k,
    [c.N,c.Mx,c.My,c.piles?.map(p=>[p.x,p.y,p.reaction])]]));
  // Exclude derived resistance ratios and fabrication stresses.
  const a=r.actions;
  if (Array.isArray(a))return a.map(({ratios,...q})=>q);
  if (a) {
    const {stageStress,...q}=a;
    return q;
  }
  return r.load??null;
}
const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b)&&stableHash(a)!==stableHash(b);

export function groundScope(v) {
  const g=v.foundations.ground;
  if(!g)return null;
  const verified=g.loads.groundMatched===true;
  return {id:g.id,verified,status:g.status==='NG'?'NG':verified?g.status:'NOT_CHECKED',
    area:g.loads.area,net:g.loads.net};
}

function problems(r) {
  const bad=new Map();
  for (const c of controls(r)) {
    const k=[c.source,c.id,c.combo??''].join('|');
    const a=bad.get(k);
    if (worse(c,a)) bad.set(k,c);
  }
  return bad;
}
export function compareGarage(b,t) {
  const original=new Map(garageRows(b).map(r=>[r.id,r]));
  const regressions=[],resolved=[],conditional=[],improved=[];
  // Ground panels are already targets in v.panels. Compare their shared
  // hydrostatic review separately without counting the same area twice.
  const bg=groundScope(b),tg=groundScope(t);
  if (bg?.id!==tg?.id||!!bg!==!!tg)throw Error('지반판 검토 범위 변경');
  if (bg&&worse(tg,bg))regressions.push({id:bg.id,check:'지반판 수압과 면적 대조'});
  const loadsChanged=changed(b.ledger.total,t.ledger.total);
  let actionsChanged=loadsChanged||changed(b.foundations.ground?.loads??null,t.foundations.ground?.loads??null);
  for (const r of garageRows(t)) {
    const a=original.get(r.id);
    if (!a) throw new Error('변경안 검토 대상 오류 · '+r.id);
    original.delete(r.id);
    if(!actionsChanged)actionsChanged=changed(response(a),response(r));
    const before=problems(a),after=problems(r);
    for(const z of r.evidence?.stations??[]) {
      const prior=a.evidence?.stations?.find(x=>x.name===z.name);
      if (prior&&['minRelocate','equalSpacingInterference','requiredReplacementIfCut'].some(k=>z.top[k]>prior.top[k]))
        regressions.push({id:r.id,check:z.name+' 통과 간섭 증가'});
    }
    if (a.status==='NG'&&['REVIEW','OK'].includes(r.status)) improved.push(r.id);
    if (r.status==='NOT_CHECKED'&&a.status!=='NOT_CHECKED'&&
        !controls(a).some(c=>c.status==='NOT_CHECKED')) regressions.push({id:r.id,check:'미검토'});
    for (const [key,v] of after) {
      const u=before.get(key);
      if (v.status==='NG' && (u?.status!=='NG'||severity(v)>severity(u)+1e-8)||
        v.status==='NOT_CHECKED' && u?.status!=='NOT_CHECKED') regressions.push({id:r.id,check:key,ratio:v.ratio});
    }
    for (const [key,v] of before) {
      const u=after.get(key);
      if (!u) regressions.push({id:r.id,check:key,reason:'누락'});
      if (v.status==='NG'&&u?.status==='REVIEW') conditional.push({id:r.id,check:key});
      if (v.status==='NG'&&u?.status==='OK') resolved.push({id:r.id,check:key});
    }
  }
  if (original.size) throw new Error('검토 범위 축소');
  return {regressions,resolved,conditional,improved,loadsChanged,actionsChanged,base:b.summary.counts,trial:t.summary.counts};
}
