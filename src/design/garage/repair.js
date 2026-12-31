import { applyPanelCandidates } from './plateReview.js';
import { rcBeam } from './rc.js';
import { rebar } from './precastCommon.js';

const barText=x=>x.layers.join('+')+'-D'+x.bar;
export const stationText=s=>barText(s.top)+' / '+barText(s.bottom)+' / '+s.tie.legs+'-D'+s.tie.bar+'@'+s.tie.spacingMm;
const fail=r=>r.status==='NG';
const key=r=>r.id.slice(r.id.indexOf('.')+1);
function score(before,after) {
  const a=new Map(after.map(c=>[key(c),c]));
  let resolved=0;
  for (const c of before) {
    const v=a.get(key(c));
    if (!v || v.status==='NOT_CHECKED'&&c.status!=='NOT_CHECKED') return -1;
    if (fail(c)&&v.status==='OK') resolved++;
    if (fail(v)&&(!fail(c)||v.ratio>c.ratio+1e-9)) return -1;
    a.delete(key(c));
  }
  if ([...a.values()].some(c=>c.status!=='OK')) return -1;
  return resolved;
}

function choices(o,s,face,needed,aggregate) {
  const a=s[face], out=[{bars:a,cost:0}];
  if (!needed.has(face)||a.locked) return out;
  const d=rebar(a.bar), edge=a.centerMm??o.centerMm;
  const limit=Math.max(25,d.diameterMm,4/3*aggregate);
  // Continue the present row pattern. Don't move existing layers or use
  // an assumed deeper beam. Allow a single extra pair of bars per layer.
  if (a.layers.length>1&&new Set(a.layers).size!==1) return out;
  for (const add of [1,2]) {
    const layers=a.layers.map(n=>n+add);
    const gap=(o.widthMm-2*edge)/(layers[0]-1)-d.diameterMm;
    if (gap>=limit) out.push({bars:{...a,layers},cost:add*layers.length*d.areaMm2});
  }
  return out;
}
function improve(o,s,i,list,cache,settings,endLocked) {
  const cases=list.map(m=>({
    before:m.checks.filter(c=>c.id.startsWith(i+'.')),
    action:{clearM:m.actions.clearM,stations:[m.actions.stations[i]]}
  }));
  const needed=new Set(cases.flatMap(v=>v.before.filter(fail).map(key)));
  if (!needed.size || s.locked || cases.some(x=>!x.before.length)) return;
  if (endLocked) {
    needed.delete('top');
    needed.delete('bottom');
  }
  const spacing=[s.tie.spacingMm];
  if (!s.tie.locked&&['V','spacing','minimum'].some(k=>needed.has(k))) {
    for (const p of settings.tiePitches??[200,175,150,125,100,90,80]) if (p<s.tie.spacingMm) spacing.push(p);
  }
  const main=face=>choices(o,s,face,needed,settings.aggregateMm??25);
  let best;
  for (const t of main('top')) for (const b of main('bottom')) for (const p of spacing) {
    const cost=t.cost+b.cost+s.tie.legs*rebar(s.tie.bar).areaMm2*o.depthMm*(1/p-1/s.tie.spacingMm);
    if (!cost) continue;
    const next={...s,top:t.bars,bottom:b.bars,tie:{...s.tie,spacingMm:p}};
    let resolved=0;
    for (const row of cases) {
      const r=rcBeam({...o,stations:[next]},row.action,cache);
      const result=score(row.before,r.checks);
      if (result<0) {resolved=-1;break;}
      resolved+=result;
    }
    if (resolved>0&&(!best||resolved>best.resolved||resolved===best.resolved&&cost<best.cost))
      best={next,resolved,cost};
  }
  return best;
}

export function planGarage(g,mesh,members,cache,joints) {
  const lockedEnds=new Set(joints.flatMap(r=>(r.evidence?.stations??[]).map(s=>s.detail+'|'+s.name)));
  const controls=g.design??{};
  const {input,edits,skipped}=controls.lockPanels?{input:structuredClone(g),edits:[],skipped:[]}:applyPanelCandidates(g,mesh);
  for (const l of g.layout.levels) for (const p of l.slabs) if (p.locked) {
    const i=edits.findIndex(v=>v.id===p.id);
    if (i>=0) {
      skipped.push({...edits.splice(i,1)[0],reason:'판 배근 고정'});
      delete input.panelDesign[p.id];
    }
  }
  const layout=g.layout.levels.flatMap(l=>l.beams);
  const locked=new Set(layout.filter(x=>x.locked).map(x=>x.calc));
  for (const d of input.rc.beams) {
    const list=members.filter(m=>m.detail===d.id&&m.kind==='beam'&&m.material==='RC');
    if (!list.some(fail)) continue;
    const stub={id:d.id,detail:d.id,kind:'beam',count:list.length};
    if (d.locked||locked.has(d.id)||controls.lockBeams||list.some(m=>!m.checks.length)) {
      skipped.push({...stub,reason:'일람·부재 고정 또는 단면 자료 확인'});continue;
    }
    const initial=edits.length;
    for (const [i,s] of d.stations.entries()) {
      const fixed=lockedEnds.has(d.id+'|'+s.name);
      const v=improve(d,s,i,list,cache,controls,fixed);
      if (fixed&&list.some(m=>m.checks.some(c=>fail(c)&&[i+'.top',i+'.bottom'].includes(c.id))))
        skipped.push({...stub,position:s.name,reason:'PC 기둥 관통·정착 확인 전 단부 주근 고정'});
      if (!v) continue;
      d.stations[i]=v.next;
      edits.push({...stub,position:s.name,from:stationText(s),to:stationText(v.next),resolved:v.resolved,
        reason:'동일 일람 전체 비교 · 부족 감소 후 추가 철근량 지표 최소'});
    }
    if (initial===edits.length) skipped.push({...stub,reason:'기존 단면·층·지름 내 개선안 없음'});
    else d.notes=[...(d.notes??[]),'보완 배근 · 이음·정착·접합부 간섭과 현장 골재 확인'];
  }
  return {input,edits,skipped};
}
