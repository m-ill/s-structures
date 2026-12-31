import {memberStrainAudit,columnStrainQualified} from '../rc/kdsStrain.js';
import { beamActions, columnActions } from './actions.js';
import { rcBeam } from './rc.js';
import { precastReview,strandSensitivity } from './precast.js';

export function summarize(checks,holds=[]) {
  const status=checks.some(r=>r.status==='NG')?'NG':!checks.length||checks.some(r=>r.status==='NOT_CHECKED')?'NOT_CHECKED':
    holds.length||checks.some(r=>r.status!=='OK')?'REVIEW':'OK';
  const peak=checks.reduce((p,v)=>Number.isFinite(v.ratio)&&(!p||v.ratio>p.ratio)?v:p,null);
  return {status,peak,checks,holds:[...new Set(holds)]};
}
export function currentReview(detail,demand) {
  // Reference forces and printed results must never fill gaps in the model.
  const {printed,reference,...item}=detail;
  return precastReview(item,demand);
}

export function stressHistory(detail,r,A) {
  const {pc,composite:c}=r.loads,t=r.forces.prestress;
  if (!t || !A.serviceFrame || !pc?.Iz || !c?.Iz) return;
  const pts=[];
  for (const v of A.serviceFrame) for (const y of [0,pc.h]) {
    const yp=(y-pc.y)/(pc.Iz*1e12),yc=(y-c.y)/(c.Iz*1e12);
    const pre=t.pe*1000*(1/pc.areaMm2+yp*t.eccentricityMm)+v.earlyM*1e6*yp+v.earlyN*1000/pc.areaMm2;
    pts.push({t:v.t,y,service:pre+v.postM*1e6*yc+v.postN*1000/c.areaMm2,
      work:pre+v.workM*1e6*yp+v.workN*1000/pc.areaMm2});
  }
  for (const [k,label] of [['service','사용'],['work','시공']]) {
    const v=pts.reduce((a,b)=>a[k]>b[k]?a:b), demand=Math.max(0,v[k]), capacity=.6*detail.fc;
    const ratio=demand/capacity;
    if (!Number.isFinite(ratio)) {r.holds.push('단계 응력 입력 확인'); continue;}
    r.checks.push({id:'frame.'+k,label:'골조 '+label+' 압축',demand,capacity,unit:'MPa',ratio,t:v.t,y:v.y,
      status:ratio>1?'NG':'REVIEW'});
  }
  r.holds.push('단계 합산은 경간 1/4·1/2·3/4의 PC 상하연 · 전달길이·균열 별도');
  A.stageStress=pts;
}
function resolveColumn(o,level,rc) {
  const candidates=rc.columns.filter(q=>q.levels.includes(level)&&q.aliases.includes(o.mark));
  const matches=candidates.filter(q=>q.widthMm===o.b&&q.depthMm===o.h);
  const turned=candidates.filter(q=>q.widthMm===o.h&&q.depthMm===o.b);
  return matches.length===1?matches[0]:turned.length===1?turned[0]:null;
}
function column(o,item,detail,F,policy,original,cache,actions=columnActions(item,F,detail)) {
  // Reuse a strength calculation only on bit-for-bit identical section,
  // simultaneous end actions, strain scope and initial qualification. Both
  // geometries and all construction passes are solved again.
  // A separate drawing-center sensitivity must never override the original
  // simultaneous demand ratios, even when both use the same frame forces.
  actions=actions.map(({ratios,...a})=>a);
  const key=qualified=>JSON.stringify(['column',o.id,detail,actions,policy,qualified,item.holds]);
  const stamp=key(original?.get(o.id));
  if (cache.has(stamp)) return cache.get(stamp);
  const holds=[...item.holds],checks=new Map();
  const matching=detail && ((detail.widthMm===o.b&&detail.depthMm===o.h)||(detail.widthMm===o.h&&detail.depthMm===o.b));
  if (!matching) holds.push('기둥 단면 방향·배근 형식 불일치');
  let audit;
  if (matching) {
    const spec={kind:'column',fc:detail.fc,fy:detail.fy,b:detail.widthMm,h:detail.depthMm};
    const demands=actions.filter(a=>a.combo!=='service').map(a=>({N:-a.compressionKN,comboId:a.combo,x:a.side*item.L}));
    audit=memberStrainAudit(spec,demands,{columnStrain:policy,
      initialColumnQualified:original?original.get(o.id)===true:columnStrainQualified(spec,demands)});
  }
  const storeKey=key(audit?.qualified);
  if (matching) for (const a of actions) {
    if (a.combo==='service') continue;
    const review=currentReview(detail,{...a,strainAudit:audit});
    holds.push(...review.holds);
    a.ratios=Object.fromEntries(review.checks.filter(c=>['pm','axial','shearX','shearY'].includes(c.id)&&
      Number.isFinite(c.ratio)).map(c=>[c.id,c.ratio]));
    if (review.status==='NOT_CHECKED'&&!review.checks.length) {
      checks.set('gap',{id:'gap',label:'이축 휨·전단 누락',status:'NOT_CHECKED',combo:a.combo,side:a.side});
    }
    for (const row of review.checks) {
      const k=row.id+'|'+row.status;
      const v=checks.get(k);
      if (!v||row.ratio>v.ratio) checks.set(k,{...row,combo:a.combo,side:a.side});
    }
  }
  const strain=audit&&{policy:audit.policy,qualified:audit.qualified,initial:audit.initialQualified,combined:audit.combined,
    limit:audit.limitKN,maximum:audit.maxPuKN,at:audit.maxPuAt};
  const value={actions,strain,...summarize([...checks.values()],holds)};
  cache.set(storeKey,value);
  return value;
}
function beam(mesh,item,d,F,cache) {
  const A=beamActions(mesh,item,F,d);
  const holds=[...item.holds];
  let r;
  if (!d || d.widthMm!==item.o.width || d.depthMm!==item.o.depth) holds.push('보 일람표와 해석 단면 확인');
  else if (item.o.material==='PC') {
    r=currentReview(d,A);
    stressHistory(d,r,A);
    if (A.erectionNegativeKNm>1e-5) holds.push('시공 중 부모멘트 별도 확인');
  } else {
    r=rcBeam(d,A,cache);
    holds.push(...d.notes??[]);
    if (d.stations.length===3 && item.o.reverse==null) holds.push('연속단·불연속단 방향 확인');
  }
  if (r?.status==='NOT_CHECKED'&&r.checks.length && !r.checks.some(c=>c.status==='NOT_CHECKED'))
    r.checks.push({id:'gap',label:'추가 단면 확인',status:'NOT_CHECKED'});
  const alt=d&&item.o.material==='PC'?strandSensitivity(d,A,stressHistory):undefined;
  if (alt) holds.push(alt.hold);
  return {actions:A,strandSensitivity:alt,deep:r?.deep,mass:item.mass,...summarize(r?.checks??[],[...holds,...r?.holds??[]])};
}
function footingPaths(mesh,member) {
  const list=mesh.links.get(member.o.id)??[];
  return [...list];
}
export function reviewMembers(g,mesh,F,cache,original,progress) {
  const rows=[],total=g.layout.levels.reduce((s,l)=>s+l.columns.length+l.beams.length,0);
  const details=new Map(g.rc.beams.map(x=>[x.id,x]));
  for (const item of mesh.items.values()) {
    const {o,kind,level,ref}=item;
    if (kind==='wall') continue;
    if (rows.length%50===0) progress?.('members',rows.length,total,o.id);
    const c=kind==='column';
    const d=o.material==='PC'?ref:c?resolveColumn(o,level,g.rc):details.get(o.calc);
    let review=c?column(o,item,d,F,g.columnStrain,original,cache):beam(mesh,item,d,F,cache);
    const alt=c&&o.material==='PC'&&g.fabrication?.columnCenter;
    if (alt && d && alt.columns.includes(o.mark) && alt.centerMm!==d.centerMm) {
      const p=column(o,item,{...d,centerMm:alt.centerMm},F,g.columnStrain,original,cache,review.actions);
      review={...review,centerSensitivity:{centerMm:alt.centerMm,referenceMm:d.centerMm,status:p.status,
        peak:p.peak,ng:p.checks.filter(a=>a.status==='NG').map(c=>c.id),adopted:false},
        holds:[...review.holds,'도면·계산서 주근 중심 상이 · 검토 단면 확정 필요']};
      if (review.status==='OK')review.status='REVIEW';
    }
    const head={id:o.id,kind,level,material:o.material,mark:o.mark,detail:d?.id,page:d?.page,
      width:c?o.b:o.width,depth:c?o.h:o.depth,length:item.L,confidence:o.confidence};
    const row={...head,...review,supports:c?[o.transferTo].filter(Boolean):[o.supportA,o.supportB],ends:[mesh.nodes[item.i].id,mesh.nodes[item.j].id],footings:footingPaths(mesh,item)};
    rows.push(row);
    item.review=row;
  }
  return rows;
}
