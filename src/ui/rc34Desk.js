// S-Structures example only. The model being edited stays outside this worker.
import {offsetRows} from '../design/rc31/rc34OffsetStability.js';

export const candidatePanel=`<div id="candidate" hidden>
 <div class="rc34Title"><b>상세 후보</b><small>미채택</small></div>
 <div id="record"></div>
 <details class="review" id="detail"><summary>부재·조합별 추가 검산</summary>
 <label>검토 종류<select id="domain">
  <option value="zones">직접 2차 초과 위치</option><option value="eccentric">지진 편심 · 골조 확대</option><option value="member">기둥·보 확대 및 재분배</option>
  <option value="ties">횡보강 배치</option><option value="joint">접합부 전단·정착</option>
  <option value="base">기초 접지와 안전 여유</option><option value="pressure">허용응력용 접촉 비교</option>
  <option value="option">직사각형 기초 강도·배근</option><option value="service">기둥 처짐과 균열</option>
  <option value="restraint">층별 횡구속 조건</option><option value="open">미검토 원행별 근거</option>
 </select></label>
 <label>검토 대상<select id="subject"></select></label>
 <label>위치 또는 조합<select id="scenario"></select></label>
 <p id="valueReading" role="status"></p>
 <small>실제 설계 전달은 차단됩니다. 제안 배근에는 현장 조립과 내진 상세 검토가 필요합니다.</small>
 </details>
 <label>단비 계산서 이동<select id="chapter" disabled></select></label>
 </div>`;

export const candidateStyle=`
 #candidate{border-top:2px solid #14435b;margin:8px 0 15px;padding-top:12px}
 #candidate label{display:block}
 #record,#valueReading{white-space:pre-line;font-size:13px;line-height:1.65;font-variant-numeric:tabular-nums}
 #record{margin:10px 0}
 #candidate .review{border:0;padding:0;margin:9px 0}
 #valueReading{border-left:3px solid #126c76}
 .rc34Title{display:flex;align-items:center;justify-content:space-between}
 .rc34Title small{background:#fff1de;padding:2px 10px;color:#7c4309;border-radius:4px;font-weight:bold}
`;
const fixed=(n,d=4)=>Number.isFinite(n)?n.toFixed(d):'미정';
const mm=n=>fixed(n*1000,3);
const key=r=>r.memberId+'|'+r.comboId;
const join=items=>items.join('\n');

export function showCandidate(target,get,v,checkLabel){
 const list=(id,pairs)=>{
  const el=get(id);
  el.replaceChildren(...pairs.map(([value,name])=>new target.Option(name,value)));
 };
 const byKey=rows=>new Map(rows.map(r=>[key(r),r]));
 const mag=byKey(v.magnification.rows),transfer=byKey([...v.transfer.rows,...v.transfer.columns]);
 const schedules=new Map(v.details.candidate.schedule.map(r=>[r.id,r]));
 const s=v.summary,anchorage=s.joints.anchorage;
 const mark=r=>r.node+' '+r.member+' B'+r.bar;
 const rec=v.external.matched?'사전 기록 일치':'기록 불일치 · 재검산 필요';
 get('candidate').hidden=false;
 get('detail').hidden=false;
 get('domain').value='zones';
 get('record').textContent=join(['직접 NG '+s.direct.NG+'건 · 1차 NG '+s.linear.NG+'건',
  '추가 지진 편심 '+s.eccentric.cases+'건 중 단부 1.4배 초과 '+s.eccentric.endExcess+'곳',
  '동시 검산 '+s.cuts.detail.met+' / '+s.cuts.detail.stations+'곳',
  '미검토 '+s.pending.source+'건 중 '+s.pending.computed+'건 계산 보충',
  '외부 근거 대기 '+s.pending.open+'건 · 승인 전환 0건',
  '부분 접촉 '+s.pressure.total.partial+' → '+s.option.partial+'건 · 기초 대안 미채택',
  'OpenSees '+v.external.candidate.version+' · '+rec]);
 function entries(type){
  if(type==='eccentric')return offsetRows(v.baseSeismic)
   .sort((a,b)=>Number(b.overLimitI||b.overLimitJ)-Number(a.overLimitI||a.overLimitJ)||
    Number(b.overFiveI||b.overFiveJ)-Number(a.overFiveI||a.overFiveJ)||b.maxExcess-a.maxExcess)
   .map(r=>{
    const label=r.comboId+' · '+(r.offset>0?'+':'')+r.offset*100+'% · '+r.axis;
    const end=(id,p,q,limit,five,reversal)=>id+'단 '+fixed(p,6)+' → '+fixed(q,6)+' kN·m'+
     (limit?' · 1.4배 초과':'')+(five?' · 5% 초과':'')+(reversal?' · 부호 반전':'');
    return [r.memberId,label+(r.overLimitI||r.overLimitJ?' · 단부 NG':''),()=>[
     r.memberId+' · '+label,'1차 → 직접 2차 · 추가 16조합',
     end('i',r.firstI,r.secondI,r.overLimitI,r.overFiveI,r.reversedI),end('j',r.firstJ,r.secondJ,r.overLimitJ,r.overFiveJ,r.reversedJ),
     '위치별 초과 '+r.intervals+'구간 · 1차 영점 포함 '+r.zeroes+'구간',
     '최대 초과 '+fixed(r.maxExcess,7)+' kN·m',
     r.memberId.startsWith('C')?'기둥 단부 5% 검사는 횡구속 판단용입니다.':'보는 기둥 단부 5% 검사 대상에서 제외합니다.']];
   });
  if(type==='member')return v.magnification.rows.map(r=>[r.memberId,r.comboId+' · 직접 '+r.directStatus,()=>{
   const t=transfer.get(key(r));
   const axis=a=>'δ '+fixed(a.delta,6)+' · Mc '+fixed(a.Mc,3)+' kN·m';
   return [r.memberId+' · '+r.comboId,'직접 '+r.directStatus+' · '+r.zones+'개 구간',
    ...(r.role==='column'?['My '+axis(r.axes.My),'Mz '+axis(r.axes.Mz),'압축력 범위 '+fixed(t.low,2)+'~'+fixed(t.high,2)+' kN']:
     ['순경간 '+mm(r.clear)+' mm / 4h '+mm(r.limit)+' mm','분배 비틀림비 '+fixed(t.torsionRatio)]),
    '확대 단면비 '+fixed(r.sectionCheck?.maxRatio),'분배 단면비 '+fixed(t.sectionRatio),
    '전단 Y / Z  '+fixed(t.shearY)+' / '+fixed(t.shearZ),'조건 검산 '+(t.met&&r.met?'충족':'추가 검토')];
  }]);
  if(type==='ties')return [...schedules.values()].map(r=>[r.id,'배치 · '+r.count+'단',()=>[
   r.id+' · '+r.status+' (형상 제안)','시작 '+mm(r.start)+' ~ 끝 '+mm(r.end)+' mm',
   '첫 단 '+mm(r.first)+' mm','최종 단 '+mm(r.last)+' mm','간격 '+mm(r.spacing)+' mm',
   '연결근 '+r.proposed.ties+'개 · 후프 포함 '+fixed(r.proposed.mass,2)+' kg',
   '양쪽 135° / 90° 교대','제작·시공 공차 미승인']]);
  if(type==='joint')return v.joints.joints.map(r=>[r.node,r.axis+'축 · '+fixed(r.panel.ratio),()=>[
   r.node+' · 면적 '+fixed(r.panel.area)+' m²','패널 전단비 '+fixed(r.panel.ratio),
   fixed(r.panel.envelope,2)+' / '+fixed(r.panel.capacity,2)+' kN','강기둥·약보 민감도 '+fixed(r.relation.ratio),
   '정착 최대비 (전체)','인장 '+fixed(anchorage.tension.ratio)+' · '+mark(anchorage.tension),
   '압축 '+fixed(anchorage.compression.compressionRatio)+' · '+mark(anchorage.compression),
   '관통 '+fixed(anchorage.crossing.ratio)+' · '+mark(anchorage.crossing),
   '직선 '+anchorage.noShorteningEnds+'단부 · 심부 도달 단축 여유 0 mm',
   '추가 전단력 한계 '+fixed(r.panel.capacity-r.panel.envelope,2)+' kN (양면 합계, 다른 조건 고정)']]);
  if(type==='base')return [...v.base.rows].sort((a,b)=>a.contactLimit.perAxisMm-b.contactLimit.perAxisMm)
   .map(r=>[r.entityId.slice(11),r.comboId+' · '+fixed(r.qMin,2)+' kPa',()=>[
    r.comboId+' · N '+fixed(r.N,2)+' kN','최소 '+fixed(r.qMin,3)+' kPa','최대 '+fixed(r.qMax,3)+' kPa',
    '동시 편심 경계 '+fixed(r.contactLimit.perAxisMm,3)+' mm',
    ...(r.service?['지지력비 '+fixed(r.service.bearing),'침하 '+mm(r.service.settlement)+' mm (가정)']:
     ['뚫림 검토비 '+fixed(r.punching.ratio),'기둥력 전달비 '+fixed(r.transfer.ratio)]),'지반 확인 필요']]);
  if(type==='pressure')return v.pressure.rows.map((r,i)=>({r,w:v.option.service[i]}))
   .sort((a,b)=>a.r.areaRatio-b.r.areaRatio||b.r.qMaxKPa-a.r.qMaxKPa)
   .map(({r,w})=>[r.node,r.comboId+' · '+r.dxMm+' / '+r.dyMm+' mm',()=>[
    r.node+' · 식 1.7-'+r.equation+' · '+(r.pattern||'중력')+' · 편심 '+r.offset*100+'%',
    'D × '+r.d+' · L × '+r.l+' · S × '+r.s+' · 횡력 × '+fixed(r.k,4),
    '기둥 위치 X / Y  '+r.dxMm+' / '+r.dyMm+' mm',
    '전면 접촉 가정 최소 '+fixed(r.trialMinKPa)+' kPa',
    (r.partial?'부분':'전면')+' 접촉 · '+fixed(100*r.areaRatio,3)+'%',
    '압축 접지압 '+fixed(r.qMinKPa)+' ~ '+fixed(r.qMaxKPa)+' kPa',
    '대안 폭 '+v.option.summary.widthMm+' mm · '+(w.partial?'부분':'전면')+' 접촉',
    '대안 '+fixed(w.qMinKPa)+' ~ '+fixed(w.qMaxKPa)+' kPa',
    '1차 반력 · 기초 자중 포함 · 지반 확인 필요']]);
  if(type==='option')return v.option.checks.flatMap(c=>Object.values(c.records).flatMap(t=>t.rows.map(r=>{
   const method=r.mode==='direct'?'2차':'1차';
   const pos=c.dxMm+' / '+c.dyMm+' mm';
   const ratio=id=>fixed(r.ratios[id]);
   return [r.node+' · '+method+' · '+pos,r.comboId+' · 편심 '+r.offset*100+'%',()=>[
    r.node+' · '+method+' · '+r.comboId,'기둥 위치 X / Y  '+pos,
    '폭 '+s.option.widthMm+' mm · '+(r.open.length?'추가 검토 '+r.open.length+'건':'10개 조건 수치 충족'),
    '뚫림 '+ratio('punching')+' · 휨 '+ratio('flexure'),
    '전단 '+ratio('one-way-shear')+' · 전달 '+ratio('column-transfer'),
    '배근 '+ratio('reinforcement')+' · 정착 '+ratio('anchorage'),
    '분포 '+ratio('distribution')+' · 간격 '+ratio('spacing'),
    '깊이 '+ratio('depth')+' · 합력 위치 '+ratio('overturning'),
    '상부 L 최대 간격 입력 220 → 225 mm',
    '하부 L 최대 간격 입력 95 → 115 mm',
    '하부 L 공칭 '+v.option.risks.extension.bottomCount+'개 · 복합 오차 연장 여유 '+fixed(v.option.risks.extension.atTwoPointFiveMm,3)+' mm',
    '공칭 28개 위치 유지 · 재배치 후 간섭 '+v.option.risks.regenerated.filter(a=>a.intersects).length+'건',
    '원본 기초 유지 · 상세·지반 확인 전']];
  })));
  if(type==='service')return v.service.rows.map(r=>[r.memberId,r.comboId,()=>[
   '상대변형 상한 (mm)','1차 '+fixed(r.linear.chord.boundMm,6),'2차 '+fixed(r.direct.chord.boundMm,6),
   'D 차분 '+fixed(r.direct.increment.boundMm,6)+' mm','2차 축단축 '+fixed(r.direct.shorteningMm,5)+' mm',
   r.sustained?'건조 가정 · 2차 균열 상한 '+fixed(r.direct.crack.widthBoundMm,6)+' mm':'균열은 D 단독 지속 가정','기둥 한계 확인 필요']]);
  if(type==='restraint')return v.restraint.rows.map(r=>[r.level+r.axis,r.comboId+' · Q '+fixed(r.q,6),()=>[
   r.level+'층 · '+r.axis+' · '+r.comboId,'Q '+(r.observed?fixed(r.q,6):'산정 불가 (무전단)'),
   '패턴 '+r.pattern+' · '+fixed(r.envelope,6),'단부 5% 초과 '+r.aboveFive+'개',
   ...r.exceptions.map(p=>p.id+' · '+mm(p.x)+' mm'),'횡구속 적용 검토 필요']]);
  if(type==='open')return v.ledger.rows.map(r=>[r.entityId,r.comboId+' · '+checkLabel(r.checkId),()=>[
   r.entityId+' · '+r.comboId,checkLabel(r.checkId)+' · 미검토',r.computed?'수치 근거 연결':'외부 근거 대기',
   ...r.missing.map(checkLabel),'종합판정 유지']]);
  return [...v.cuts.detail.rows].sort((a,b)=>b.excess-a.excess).map(r=>[r.memberId,
   r.comboId+' · '+r.axis+' · '+mm(r.x)+' mm',()=>{
    const t=schedules.get(r.memberId);
    const location=r.end<t.start||r.start>t.end?'접합부 안':r.start>=t.start&&r.end<=t.end?'순경간 안':'접합부 경계';
    return [r.memberId+' · '+r.comboId+' · '+r.axis+' · '+mag.get(key(r)).directStatus,location+' · i단 기준',
     mm(r.start)+'~'+mm(r.end)+' mm','1차 영점 '+(r.firstZeroX===null?'없음':mm(r.firstZeroX)+' mm'),
     '최대 초과 '+fixed(r.excess,6)+' kN·m','동시 단면비 '+fixed(r.section,6),
     '전단 Y / Z  '+fixed(r.shearY)+' / '+fixed(r.shearZ),'비틀림비 '+fixed(r.torsion)];
   }]);
 }
 let rows=[],selected=[];
 const read=()=>{get('valueReading').textContent=join(selected[Number(get('scenario').value)][2]());};
 const subjects=()=>{
  selected=rows.filter(t=>t[0]===get('subject').value);
  list('scenario',selected.map((r,i)=>[String(i),r[1]]));
  read();
 };
 const change=()=>{
  rows=entries(get('domain').value);
  const counts=new Map();
  for(const [id] of rows)counts.set(id,(counts.get(id)??0)+1);
  list('subject',[...counts].map(([id,n])=>[id,id+' · '+n+'건']));
  subjects();
 };
 get('domain').onchange=change;get('subject').onchange=subjects;get('scenario').onchange=read;
 change();
}

export function reportChapters(target,get,pages){
 const chapter=get('chapter');
 const items=pages.flatMap((p,i)=>{
  const h=p.querySelector('h2 .st')?.textContent;
  return h?[[i,(i+1)+'쪽 · '+h]]:[];
 });
 chapter.replaceChildren(...items.map(([i,h])=>new target.Option(h,String(i))));
 chapter.onchange=()=>pages[Number(chapter.value)].scrollIntoView({block:'start'});
 chapter.disabled=false;
}
