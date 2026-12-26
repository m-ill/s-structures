import {cageDiagram36,shearDiagram36} from '../../report/danb/rc36Diagrams.js';
import {witness36} from '../../report/danb/rc36Figure.js';

export const escape36=x=>String(x??'—').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const esc=escape36;
export const fmt=(n,p=4)=>n==null?'미정':n.toLocaleString('ko-KR',{maximumFractionDigits:p});
export const action=(id,label)=>`<button data-go="${id}" class="text">${esc(label)} <span>→</span></button>`;
export const calc=(step,label)=>`<button data-run="${step}" class="text">${esc(label)} <span>↻</span></button>`;
export const panel=(title,caption,body,end='')=>`<article>
 <div class="row"><h2>${esc(title)}</h2>${end}</div>${caption?`<p class="caption">${esc(caption)}</p>`:''}${body}</article>`;
export const note=(v,warn=false)=>`<p class="${warn?'hold':'note'}">${esc(v)}</p>`;
export const table=(head,rows,title)=>`<div class="scroll" tabindex="0" role="region" aria-label="${esc(title||head.join(', '))}">
 <table><thead><tr>${head.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')}</tr></thead>
 <tbody>${rows.map(r=>'<tr>'+r.map((c,i)=>i===0?'<th scope="row">'+esc(c)+'</th>':'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')}</tbody>
 </table></div>`;
const models=['R35','R36'];
const methods=['direct','sway'];
const mode=k=>k==='direct'?'직접':'확대';
function metric(title,l,r,unit,meta,warning){
 return `<div class="measure${warning?' caution':''}"><span>${esc(title)}</span>
  <strong>${l!=null?`<small>${fmt(l)}</small><i aria-hidden="true"> → </i>`:''}${fmt(r)}<em> ${esc(unit)}</em></strong>
  <div>${esc(meta)}</div></div>`;
}
function pointChart(d){
 return `<figure>${witness36(d.witness)}
  <figcaption>막대는 1.4배 초과 구간, 흰 점은 이 구간의 최대 초과점입니다. 노란 영역은 기준안과 R36의 교집합입니다.</figcaption></figure>`;
}
export function home(d){
 const q=d.paired.direct,a=d.R35.methods,b=d.R36.methods,s=d.ties36.d13;
 return `<div class="metrics">
  ${metric('기둥 단부 5% 초과 · 직접해',a.direct.five,b.direct.five,'건','R35 → R36 · 7,200단부')}
  ${metric('기둥 단부 5% 초과 · 확대법',a.sway.five,b.sway.five,'건','R35 → R36 · 7,200단부')}
  ${metric('내부 1.4배 초과 · 직접해',q.R35.cases,q.R36.cases,'건','기본 18조합 · 702쌍',true)}
  ${metric('D13 전단 초과',null,s.reserveNG,'/ 7,200','R36 · 연결철근 전단 기여 0')}
 </div>
 <div class="decision"><b>채택 보류</b><span>단부 증가는 줄었지만 R36은 기존 692건에 8건이 추가됐습니다. 별도 시험안 ALT3는 4건을 줄였지만, 접합부 간섭과 기초 부분 접촉이 남았습니다.</span></div>
 <div class="twocol">
 ${panel('같은 위치의 초과 구간','BX11 · MAX-WX-N · Mz · 첫 번째 구간',
  pointChart(d)+note('두 안의 최대 초과점만 비교하면 이 겹침을 놓칩니다. 기준과 R36은 같은 축의 54개 구간에서 겹칩니다.'),action('position','원장 열기'))}
 ${panel('판정이 남은 항목','해석 지표와 단면강도를 구분합니다.',
  `<div class="checklist">
   <button data-go="alternatives"><strong>보 단면 대안</strong><span>692 → ${d.alternatives.ALT3.basis.direct.component.to}건 · 변경된 4건의 위치</span></button>
   <button data-go="stability"><strong>횡구속·장주</strong><span>Q 미정 ${d.restraints.qUnavailable}방향 · k 가정 확인</span></button>
   <button data-go="ties"><strong>연결철근·접합부</strong><span>외곽 후프만으로 ${s.confinementWithCtOnly}개 패널 구속량 부족</span></button>
   <button data-go="strength"><strong>단면강도·기초</strong><span>확대법 부분 접촉 8 → 12건 · 지반 자료 필요</span></button>
   <button data-go="paper"><strong>단비 계산서</strong><span>검토 자료 8쪽 · 인쇄 및 파일 저장</span></button>
  </div>`)}
 </div>${overview(d)}`;
}
function overview(d){
 return panel('세 모델과 대칭 시험안','기본 18조합의 직접해 내부 1.4배 초과를 집계합니다. 단부 5%는 100개 조건의 직접해와 확대법 순입니다.',
  table(['모델','단부 5%','내부 1.4배','축별 구간','합성도 초과','순경간 포함'],
   [...['detail','R35','R36'].map((k,i)=>{const x=d.paired.direct[k];return [
    i?k:'기준 상세안',i?d[k].methods.direct.five+' / '+d[k].methods.sway.five:'46 / 86',
    x.cases,fmt(x.intervals),x.vectorCases,x.spanCases];}),['R36S 대칭','0 / 0',692,'1,188',414,690]])+
   note('R36은 보 단면을 바꾸고 자중과 지진력을 다시 계산한 시험안입니다. 대칭안 R36S는 접합부 18곳과 보 지지면 16개가 미충족이고 C211의 외곽 띠철근 전단 검토비가 2.065여서 기각했습니다.'),
   action('strength','설계 영향'));
}

export function alternatives(d){
 const list=Object.entries(d.alternatives);
 const pair=(m,field)=>methods.map(k=>fmt(field(m[k]))).join(' / ');
 const row=([tag,q])=>[tag,pair(q.basis,r=>r.component.to),pair(q.all,r=>r.component.to),
  pair(q.all,r=>r.five),pair(q.all,r=>r.ends),pair(q.partial,v=>v)];
 const v=d.alternatives.ALT3;
 return panel('보 단면을 바꾼 세 시험안','직접해 / 확대법 순서입니다. 각 모델의 자중과 지진력을 다시 계산했습니다.',
  table(['모델','18조합 초과','100조건 초과','기둥 단부 5%','전체 단부 1.4배','기초 부분 접촉'],
   [['R35','692 / 474','3,868 / 2,824','8 / 50','0 / 0','8 / 8'],...list.map(row)])+
  note('ALT3에서 직접해 24건과 확대법 80건이 줄었습니다. 두 방법은 같은 구조물에 대한 별도 평가이므로 합산하지 않습니다. 기둥 단부 5% 초과와 기초 부분 접촉은 직접해에서 늘었습니다.',true),
  calc('alternatives','세 안 다시 계산'))+
  panel('기본 692건 중 달라진 네 건','ALT3 · 직접 2차 · Mz · 부재 양단 모멘트 (kN·m)',
   table(['조합','부재','R35 초과 위치','1차 i','1차 j','2차 i','2차 j'],
    v.changes.map(q=>[q.comboId,q.memberId,q.R35.clear?'순경간':'j단 패널',...q.trialMz.map(x=>fmt(x,5))]))+
   note('보 강성이 바뀌며 1차 모멘트의 양단 부호가 같아졌고, 재해석에서 해당 기둥의 두 축을 끝까지 확인했습니다. 단부·내부 모두 1.4배 초과가 사라진 네 건 중 두 건은 원래 접합부 안에 있었습니다.'))+
  panel('사라진 건과 새로 생긴 건','100조건에서 같은 조합·편심·부재를 대조합니다. 앞 세 칸은 감소 / 신규, 마지막은 같은 축에서 초과 위치가 겹친 건수입니다.',
   table(['모델','방법','축별 초과','순경간 포함','합성값 초과','위치 겹침 / 공통'],
    list.flatMap(([tag,q])=>methods.map(k=>[tag,mode(k),...['component','clear','vector'].map(t=>{
     const a=q.all[k][t];return a.removed+' / '+a.added;
    }),q.all[k].overlap+' / '+fmt(q.all[k].common)])))+
   note('ALT3의 기본 18조합에서는 직접해 688건이 같은 부재·조합에서 남았지만, 같은 축과 위치에서 겹친 경우는 78건입니다. 합성값은 진단용입니다.'))+
  panel('채택하지 않은 이유','R35와 같은 675 mm 기둥, 40 MPa 콘크리트 · 폭 × 춤 (mm)',
   table(['시험안','1층 X보','2층 X보','3층 X보','1층 Y보','2층 Y보','3층 Y보'],[
    ['ALT715','BX11만 260 × 715','R35 유지','R35 유지','R35 유지','R35 유지','R35 유지'],
    ['ALT2','262 × 650','274 × 835','260 × 810','266 × 630','266 × 665','266 × 680'],
    ['ALT3','261 × 650','271 × 810','264 × 825','260 × 510','260 × 655','264 × 675']])+
   note('ALT715는 횡이동 확대 시 물리 단부 14건이 1.4배를 초과했습니다. ALT2의 1층 보 주근 겹침 48쌍은 ALT3에서 사라졌습니다. ALT3의 보 직선정착 336건과 관통 60건은 충족했습니다. 기존 상세 검토에서 접합부 12곳과 보 지지면 14개가 미충족이어서 설계에 반영하지 않았습니다.',true))+
  panel('기초 부분 접촉 민감도','기존 폭 3.178 m · 자중을 갱신하며 X 방향을 25 mm씩 늘린 별도 계산입니다.',
   table(['안','직접 / 확대 건수','중심 재하 폭 (m)','10 mm 편차 폭 (m)','최대 압력 (kPa)'],
    list.map(([tag,m])=>[tag,pair(m.partial,v=>v),m.centeredWidth,m.adverseWidth,fmt(Math.max(m.maxPressure.direct,m.maxPressure.sway),3)]))+
   note('폭은 계산상 전면 접촉을 얻는 민감도 값입니다. 지반 자료와 변경 기초의 배근·전단·배치 검토 없이 설계 치수로 사용할 수 없습니다.'));
}

export function stability(d){
 const s=d.restraints,t=d.trialDesign;
 return panel('층전단력이 없는 방향','기둥 단부 5%와 안정지수 Q는 서로 다른 경로입니다. 층전단력 0에서는 Q를 미정으로 둡니다.',
  table(['모델','Q 산출','Q 미정','최대 Q','무여기','단부 최대비 · 직접','단부 최대비 · 확대'],
   models.map(k=>{const r=d[k],v=r.stability;
    return [k,v.qAvailable,v.qUnavailable,fmt(v.qMax,6),v.unexcited,fmt(r.methods.direct.worst,6),fmt(r.methods.sway.worst,6)];}))+
  note('횡이동 성분이 미소한 무여기 상태에서도 R35의 기둥축 '+s.unexcitedRootExceeds+'개에 1차 모멘트 영점 부근의 내부 초과가 남습니다.',true),calc('stability','100조건 재검산'))+
 panel('기둥 유효길이와 세장비','비횡구속 기준 22와 횡구속을 전제한 k = 1을 비교합니다. 실제 횡구속은 미확정입니다.',
  table(['모델','가정 k','kℓu / r','비횡구속 장주축','횡구속 가정 단주축'],
   [s,t].map((g,i)=>[models[i],fmt(g.kMin,3)+' ~ '+fmt(g.kMax,3),fmt(g.slendernessMin,2)+' ~ '+fmt(g.slendernessMax,2),
    fmt(g.longSway),fmt(d[models[i]].stability.shortBraced)]))+
  table(['R35 층','방향','Q 미정','무여기','5% 직접','5% 확대','k 상향 시 5%','최대 δs'],
   d.stories.map(v=>[v.story+'층',v.direction,v.qUnavailable,v.unexcited,v.directFive,v.swayFive,v.trialFive,fmt(v.deltaMax,6)]))+
  note('동시 안정 한계에 맞춰 k를 키운 수치 시험에서 R35 확대법의 단부 5% 초과가 '+s.trialFive+'건으로 늘고, 보 단부 '+s.trialEnds14+'개가 1.4배를 넘었습니다.'))+
 panel('R35 직접해 단부 초과 8건','모두 편심 0, 국부 My축 i단입니다. 각 모멘트 단위는 kN·m입니다.',
  table(['조합','기둥','1차','직접 2차','증가율 (%)'],d.endExample.map(r=>[r.comboId,r.memberId,fmt(r.first,7),fmt(r.second,7),fmt((r.ratio-1)*100,4)])))+
 panel('편심 중간값 민감도','R36에서 1차 영점 근처를 겨냥한 시험입니다. 설계 조합 수에는 넣지 않습니다.',
  table(['표적','조합','단부','5% 초과','1.4배 초과','최대 |M₂| (kN·m)'],
   [d.offset.zero,d.offset.rounded].map((r,i)=>[i?'1 mm 반올림':'1차 영점',r.combinations,r.targets,r.five,r.over14,r.maxAbs]))+
  note('MIN-EY-P · C112 Mz i단에서 편심을 +242 mm로 이동하면 1차 −0.006715, 2차 −0.013528 kN·m입니다. 1차 영점에서는 배율을 계산하지 않습니다.'));
}

export function ties(d){
 const t=d.ties36,p=t.d13.panelConfinement;
 return `<div class="twocol">
  ${panel('C201 연결철근 배치','R36 · 기둥 675 × 675 mm · 주근과 연결 방향',
   cageDiagram36(t)+note('갈고리와 굽힘을 생략한 개념도입니다. 각 철근 양단은 135°와 90°이며, 다음 단에서 갈고리 방향이 바뀝니다.'))}
  ${panel('정착과 간섭','실제 후크 경로와 주근 접촉을 대조한 공칭 배치입니다.',
   table(['검토 항목','R35','R36'],[
    ['기둥 최대 피치 (mm)',...models.map((k,i)=>fmt([d.ties35,t][i].d13.pitchMm,3))],
    ['최소 간섭 여유 (mm)',fmt(d.ties35.d13.minGapMm,3),fmt(t.d13.minGapMm,3)],
    ['기둥·패널 단수',fmt(d.ties35.d13.levels),fmt(t.d13.levels)],
    ['접촉점',fmt(d.ties35.d13.hookContacts),fmt(t.d13.hookContacts)],
    ['후프·연결철근 (t)',fmt(d.ties35.d13.massKg/1000,3),fmt(t.d13.massKg/1000,3)]])+
   note('R36의 경계 포함 평행 철근 간격 하한은 26.695 mm입니다. 골재 비교치 26.667 mm에 가까워 공차와 다짐 조건을 확인해야 합니다.',true))}
 </div>`+
 panel('전단과 횡구속을 분리한 판정','전단 기여를 인정한 연결철근은 0가닥입니다. 횡구속량은 방향별로 가정한 연결철근 수에 따라 비교합니다.',
  table(['패널당 가정','면적 (mm²)','한계 간격 (mm)','최대 소요 / 제공량','미충족 패널','구속 자격'],
   p.scenarios.map(v=>[v.crossTieLegs+'가닥',v.areaMm2,fmt(v.limitMm,3),fmt(v.maxRatio),v.panelNG+' / 18',v.crossTieLegs?'조건부':'외곽만']))+
  note('패널 최대 간격 '+p.maxPitchMm+' mm. 방향별로 1가닥 이상을 인정하려면 실제 고정, 재료 성적 및 내진상세 확인이 필요합니다.',true),calc('ties36','R36 재검산'))+
 `<div class="twocol">
  ${panel('간격 증가에 따른 전단비','R36 · 비틀림용 면적 선공제 · 각 조건 7,200건',
   shearDiagram36()+note('39단은 C201·C211과 위층 교대 방향을 바꾼 별도 검토입니다. +5 mm일 때 18기둥 모두 외곽만으로는 구속량이 부족합니다.'))}
  ${panel('전단력 산정','R36 · 비틀림 공제 후 지배점 · C201 Y',
   table(['검토량','값'],[['탄성 전단력',fmt(t.governing.analysisKN,3)+' kN'],['예상 휨강도에 따른 전단력',fmt(t.governing.plasticKN,3)+' kN'],
    ['외곽 2가닥 φVs',fmt(t.governing.capacityKN,3)+' kN'],['가닥당 비틀림용 면적',fmt(t.governing.reserveAtMm2,6)+' mm²'],
    ['비틀림 선공제 후 내력',fmt(t.governing.remainingKN,3)+' kN'],['최대 검토비',fmt(t.d13.maxReserve,6)]])+
   note('D13 두 가닥, Vc = 0. 주근을 최대 '+fmt(t.changes.maxMainShiftMm,3)+' mm 옮기고 보 정착단을 '+t.changes.beamShorteningMm+' mm 줄인 배치입니다.'))}
 </div>`+
 panel('가닥 수 민감도','R35 시험에서 가정한 가닥 수입니다. 실물 정착과 전단 기여는 미확정입니다.',
  table(['지름','간격 (mm)','가정 가닥','최대 전단비','공제 후 최대','전단 초과','공제 후 초과'],
   d.ties35.variants.map(v=>[v.diameterMm===12.7?'D13':'D10',fmt(v.pitchMm,3),v.legs,fmt(v.maxShear,5),fmt(v.maxReserve,5),fmt(v.shearNG),fmt(v.reserveNG)])),
  calc('ties35','R35 재검산'));
}

export function strength(d){
 const kinds=[['columns','기둥 양단'],['beams','보 단면·전단'],['intervals','구간별 최대 초과점'],['original','기준안의 최대 초과점']];
 return panel('축력과 양축 휨의 동시 검토','R36 · D13에 맞춰 주근 위치 변경 · 100개 조합',
  table(['검토 대상','경로','검사수','최대 검토비','강도 초과','같은 점 1.4배 초과'],
   kinds.flatMap(([id,k])=>methods.map(m=>{const r=d.strength[m][id];
    return [k,mode(m),fmt(r.n),fmt(r.max,6),r.ng,['intervals','original'].includes(id)?fmt(r.over14):'별도 집계'];})))+
  note('기둥은 두 단부를 한 쌍으로, 보는 조합과 부재별로 집계합니다. 내부 최대점은 구간의 초과량이 가장 큰 위치입니다. 이 단면의 강도 여유가 다른 위치의 강도나 1.4배 제한의 충족을 보장하지 않습니다.',true),
  calc('capacity','단면 재검산'))+
 panel('기초 접촉','3.178 m 정방형 기초 · 두께 585 mm · 경로별 600건',
  table(['모델','경로','부분 접촉','최소 접촉비','최대 압력 (kPa)','전면 접촉 시험 폭 (m)','10 mm 편차 (m)'],
   models.flatMap(k=>methods.map(m=>{const s=d[k],q=s.methods[m];
    return [k,mode(m),q.partial,fmt(100*q.minAreaRatio,3)+'%',fmt(q.maxPressure,3),s.centeredWidth,s.adverseWidth];})))+
  note('고정단의 강도조합 반력으로 접촉만 검토했습니다. 시험 폭은 X방향으로 25 mm씩 늘린 값입니다. 6개 기초 각각의 지내력·침하 자료와 변경 기초의 철근 검토가 필요합니다.',true))+
 panel('R36 보 단면','기둥 675 × 675 mm · 콘크리트 40 MPa · 보 폭 × 높이 (mm)',
  table(['층','X 외측 0','X 중앙','X 외측 2','Y 공통'],[1,2,3].map(i=>[i+'층',...[0,1,2,3].map(j=>{
   const v=d.dimensions[j===3?'BY'+i+'00':'BX'+i+j];return v.B+' × '+v.H;
  })]))+note('두 외측 X보의 슬래브 아래 단면적과 질량은 같습니다. 강성은 달라져 중앙에 하중을 가해도 비틀림이 생길 수 있습니다.'));
}
