import {esc} from '../../report/danb/reportKit.js';
import {frame37,plan37,elevation37,faceBars37,gap37} from '../../report/danb/rc37Diagrams.js';

export const fixed=(x,n=3)=>x==null?'—':x.toFixed(n).replace(/^-0\.0+$/,v=>v.slice(1));
export const fmt=x=>Number(x).toLocaleString('ko-KR');
const phase=x=>x?'B':'A';
const head=(title,tag='')=>`<div class="row head"><h2>${esc(title)}</h2><small>${esc(tag)}</small></div>`;
export const table=(labels,body,name='')=>`<div class="scroll" tabindex="0" role="region" aria-label="${esc(name||labels.join(' '))}">
 <table><thead><tr>${labels.map(k=>'<th scope="col">'+esc(k)+'</th>').join('')}</tr></thead>
 <tbody>${body.map(row=>'<tr>'+row.map((v,i)=>i?'<td>'+esc(v)+'</td>':'<th scope="row">'+esc(v)+'</th>').join('')+'</tr>').join('')}</tbody></table></div>`;
export const badge=(t,warn=false)=>'<span class="chip '+(warn?'caution':'')+'">'+esc(t)+'</span>';
const label=k=>k==='direct'?'직접 2차':'횡변위 확대';
const entries=s=>[['R35',s.original],['J37',s.proposed]];
const methods=['direct','sway'];
const go=(tab,text)=>`<button class="text" data-tab="${tab}">${text} →</button>`;
const stat=(k,v,h)=>`<div class="metric"><span>${k}</span><strong>${v}</strong><small>${h}</small></div>`;
const caution=t=>`<p class="warning">${t}</p>`;
export function home37({scope:s,joints:j,strength:r}){
 const d=s.proposed.direct.basic;
 return `<div class="home">
 <article class="hero">
  <div class="heroText">
   <div class="eyebrow">R35 &nbsp; → &nbsp; J37 &nbsp; / &nbsp; 기본 18조합</div>
   <h2>지지면 초과 4건 해소<br>부재 내부 <em>${d.over}건</em> 유지</h2>
   <p>3층 Y보 4개의 높이를 10 mm 늘렸습니다. 100조건에서 지지면 초과는 0건입니다. 기본 18조합의 같은 위치를 비교하면 기둥 ${d.columns}건, 구속 보 ${d.beams}건이 여전히 1.4배를 넘습니다.</p>
   <div class="actions"><button class="primary" data-tab="ledger">초과 구간 찾기</button><button data-tab="scope">판정 근거 보기</button></div>
  </div>
  <div class="frame">${frame37('N111')}<button data-node="N111">N111 · 패널 전단 최대 ↗</button></div>
 </article>
 <article class="panel hpanel">
  ${head('횡구속 상세','D13 · 기둥 675 × 675')}
  <div class="quantity"><strong>${j.panels.length}<i> / 18곳</i></strong>${badge('공칭량 충족')}</div>
  <div class="ruler"><div><span>최대 소요</span><b>${fixed(j.summary.peakRequiredMm2,2)} mm²</b></div>
  <div class="track"><div style="width:${j.summary.peakRatio*100}%"></div><i style="left:${253.4/633.5*100}%"></i></div>
  <div><span>외곽만 253.4</span><span>제공 633.5 mm²</span></div></div>
  <p>각 방향에 연결철근 3가닥을 포함합니다. 전단에는 외곽후프 두 가닥만 반영했습니다. 직교부에 개별 철근 간격 기준을 적용하면 20 mm 골재는 18곳 모두 미달입니다.</p>
  ${go('joints','18곳 배근도 확인')}
 </article></div>
 <div class="metrics panel">
  ${stat('전 길이 초과','692 / 702','부재·조합 쌍 · 직접 2차')}
  ${stat('지지면 초과','4 → 0','15,600개 성분 · 100조건')}
  ${stat('단면강도 최대비',fixed(r.routes.sway.sections.ratio,4),'선택한 단면의 축력·이축 휨')}
  ${stat('기초 부분 접촉','8 / 600','경로별 · 지반 미확인')}
 </div>
 <div class="pair">
  <article class="panel">${head('설계 보류 사유','검토 우선순위')}
   <div class="tasklist">
    <button data-tab="ledger"><span>01</span><div><strong>변곡점 주변 1.4배 초과</strong><small>영점 밖에서도 초과한 1,184개 구간</small></div>↗</button>
    <button data-tab="joints"><span>02</span><div><strong>접합부와 기둥 상세</strong><small>216단 패널 · 30곳 경계 · 연속 갈고리 교대</small></div>↗</button>
    <button data-tab="strength"><span>03</span><div><strong>현장 배치와 지반 확인</strong><small>20 mm 골재 미달 · 재료 성적 및 지반 자료</small></div>↗</button>
   </div>
  </article>
  <article class="panel">${head('같은 지지면의 전후 비교','BY200 · i면')}
   ${faceBars37(s)}
   <p class="muted">K3_D1.2_WY0.5 · Mz · x = 0.3375 m<br>막대가 세로선을 넘을 때 같은 단면에서 1.4배를 초과합니다.</p>
   ${go('scope','4곳의 부호와 수치 비교')}
  </article>
 </div>`;
}

export function scope37({scope:s,external:e}){
 const p=s.proposed.direct.basic,b=s.proposed.bracing;
 const rows=entries(s).flatMap(([id,v])=>methods.flatMap(k=>['basic','all'].map(group=>{
  const t=v[k][group];
  return [id+' '+label(k),group==='basic'?18:100,t.columns,t.beams,fmt(t.over),fmt(t.clear),fmt(t.intervals),t.endOver,t.faceOver,t.over5];
 })));
 return `<div class="pair">
 <article class="panel">
  ${head('1.4배를 어디에 적용하나','KDS 14 20 20 · 4.4.2')}
  <p class="math">|MⅡ(x)| − 1.4 × |MⅠ(x)| &gt; ε</p>
  <p>같은 부재·하중조합·편심·주축의 동일 위치에서 총 2차 모멘트와 탄성 1차 모멘트를 비교합니다. 영점에서 비를 만들지 않고 차이로 판정합니다.</p>
  <details><summary>수치 오차와 비교 방법</summary>
   <p>ε = 10⁻⁹ × (1 + max(|MⅠ|, |MⅡ|)), 단위 kN·m. 정확히 1.4배이면 초과하지 않습니다. 1차 모멘트를 최소 편심값으로 바꾸지 않습니다.</p>
   <p>기둥 8분할 해를 구간별 선형으로 연결합니다. 보의 등분포하중은 2차식으로 복원합니다. 횡변위 확대는 Mns + δs Ms의 단부 평형을 사용하므로 기둥 내부 Pδ 및 δns를 독립적으로 모두 다루지는 않습니다.</p>
  </details>
 </article>
 <article class="panel">
  ${head('기준 조문과 예제 규칙')}
  <dl><dt>압축 기둥 18개</dt><dd>4.4.2(3)~(4)에 따라 양단 사이 모든 위치와 각 주축을 봅니다.</dd>
  <dt>구속 보 21개</dt><dd>강접 42곳을 확인했습니다. 전 길이 축별 비교는 예제의 보수적인 검사 규칙입니다.</dd>
  <dt>기타 지지부재</dt><dd>6개 고정 지점은 모델 경계입니다. 기초 및 지반은 별도 검토를 요구합니다.</dd></dl>
  ${go('ledger','모든 부재·조합 추적')}
 </article></div>
 <article class="panel">${head('기본 18조합과 전체 100조건','100조건에 기본 조합 포함')}
 ${table(['모델·경로','조건','기둥','구속 보','초과 쌍','순경간 포함','구간','양단','지지면','기둥 5%'],rows)}
 <p>부재 한 개와 조건 한 개를 한 쌍으로 셉니다. 끝과 면은 양단의 두 축을 셉니다. 같은 쌍에서 경계와 내부의 초과가 겹칠 수 있습니다.</p>
 ${caution('기본 직접해에서 1차 영점을 포함한 '+fmt(p.intervals)+'개 구간은 영점 밖에서도 초과합니다. 등간격 9점으로만 확인하면 '+p.underResolved+'건을 놓칩니다. 원안의 판정은 그대로 유지합니다.')}
 </article>
 <article class="panel">${head('보 지지면 4곳','Mz · 위치 m · 모멘트 kN·m')}
 ${table(['위치','경로','부재·면','조합','R35 Ⅰ','R35 Ⅱ','J37 Ⅰ','J37 Ⅱ','수정 후 Δ'],methods.flatMap(k=>s.original[k].events.map(v=>{
  const t=s.proposed[k].rechecked.find(t=>t.member===v.member&&t.combo===v.combo&&t.side===v.side&&t.axis===v.axis);
  return [v.x,label(k),v.member+' '+v.side,v.combo,...[v.one,v.two,t.one,t.two,t.extra].map(x=>fixed(x,6))];
 })))}
 <p>이 4건은 추가 조건에 있습니다. 기본 18조합에서 지지면 초과는 두 모형 모두 0건입니다.</p>
 </article>
 <div class="pair"><article class="panel">${head('횡구속과 장주효과','KDS 4.4.1 · 4.4.5')}
 <p>관측한 층·방향 ${b.storyDirections}개 중 ${b.observed}개의 Q 최댓값은 ${fixed(b.qMax,6)}입니다. 나머지 ${b.undefinedQ}개는 층 전단이 0이어서 Q를 정할 수 없습니다.</p>
 ${table(['가정','세장비 기준','축별 평가'],[['횡구속 k = 1','min(40, 34 − 12 M₁/M₂)','단주 3,600건'],['비횡구속 k 추정','22','장주 3,600건']])}
 <p>별도 벽·가새를 가정하지 않았습니다. 일부 조건에서 Q ≤ 0.05여도 전체 골조에 생략 규정을 적용하지 않았습니다.</p>
 </article><article class="panel">${head('외부 검산 기록','OpenSees '+e.versions[0]+' · SciPy '+e.versions[1])}
 ${table(['전 길이','모두 겹침','모두 분리','위치 민감'],e.overlap.map((v,i)=>[(i?'100조건':'18조합'),...v.slice(1)]))}
 <p>두 골조의 초과 구간이 겹치는지 해석기별로 비교했습니다. 기본 18조합 중 ULS-G2의 C301·C311은 8분할과 연속해의 결과가 다릅니다.</p>
 <details><summary>기둥 분할 수에 따른 차이</summary>
 ${table(['분할','R35','J37','두 모델 겹침'],s.mesh.steps.map(t=>[t.n,...t.groups.map(g=>g.pairs),t.overlapping]))}
 <p>4→8분할에서는 MAX-EY-N의 C300·C310이, 8→16분할에서는 ULS-G2의 C301·C311이 겹침에서 이격으로 바뀝니다. 전 길이 초과 692건은 그대로입니다.</p></details>
 </article></div>`;
}

export function joint37({joints:j,strength:r},id,level){
 const t=j.panels.find(v=>v.id===id),c=j.columns.find(v=>v.id===t.column);
 const v=j.proof.phases[(t.firstPhase+level)%2];
 const at=t.positionsMm[level];
 const boundary=up=>j.edges.find(e=>e[up?0:1]===id)?.[2]??0;
 const lo=level?at-t.positionsMm[level-1]:boundary(false);
 const hi=level<11?t.positionsMm[level+1]-at:boundary(true);
 const pitch=Math.max(lo,hi);
 const required=t.requiredMm2*pitch/t.pitchMm;
 const groups=r.bounds.filter(z=>z.node===id);
 const link=(k,name)=>`<button data-level="${k}" aria-pressed="${level===k}">${name}</button>`;
 return `<article class="panel">
  <div class="row"><h2>접합부 선택</h2><small>모든 층 · 18곳</small></div>
  <div class="nodes">${[1,2,3].map(f=>`<div><strong>${f}층</strong>${j.panels.filter(q=>q.floor===f).map(q=>
    `<button data-node="${q.id}" aria-pressed="${id===q.id}">${q.id}</button>`).join('')}</div>`).join('')}</div>
 </article>
 <div class="pair joint">
  <article class="panel">
   ${head(id+' · '+(level+1)+'단 '+phase(v.phase)+'형','평면 / 높이 · mm')}
   <div class="drawing"><div>${plan37(j.proof,v.phase)}</div><div>${elevation37(t,level)}</div></div>
   <div class="legend"><span>외곽후프 D13</span><span>CT1~3 +15.6</span><span>CT4~6 −15.6</span></div>
   <div class="stations" aria-label="높이별 기준면">${t.positionsMm.map((z,i)=>link(i,(i+1)+'단 <b>'+z+'</b>')).join('')}</div>
   <p class="muted">하단 기준 높이 ${at} mm · 하부 ${t.column} · 연결 보 ${t.beams.join(', ')}. 단을 누르면 주근의 갈고리 방향이 바뀝니다.</p>
  </article>
  <article class="panel">
   ${head('이 단의 방향별 구속량','KDS 14 20 80')}
   <div class="quantity"><strong>${fixed(required,2)}<i> / 633.50 mm²</i></strong>${badge('공칭 충족')}</div>
   <p>s = max(${lo?fixed(lo):'하단 없음'}, ${hi?fixed(hi):'상단 없음'}) = ${fixed(pitch)} mm</p>
   <details><summary>두 식과 연결철근 산입 조건</summary>
    <p>α = s × 582.3 × 40 / 500. 식 (4.5-3)은 0.3 α × [(675 / 595)² − 1] = ${fixed(t.eq3*pitch/t.pitchMm)} mm²입니다. 식 (4.5-4)의 0.09 α = ${fixed(required)} mm²가 지배합니다.</p>
    <p>외곽후프만 산입한 253.4 mm²는 부족합니다. 같은 간격 D13 연결철근 3가닥이 외곽 주근에 고정되고 갈고리 양단이 교대하는 경우 각 방향에 380.1 mm²를 더합니다. 4면 감량은 적용하지 않습니다.</p>
   </details>
   ${table(['CT','주근 쌍','첫 끝','뒤 끝','높이 mm'],v.paths.map(k=>[k.mark,k.barPair.replace(':',' ↔ '),k.hookAtFirst+'°',k.hookAtSecond+'°',fixed(at+k.offsetMm,1)]))}
   <p>여장 76.2 mm · 표준갈고리 내면 반지름 25.4 mm · 후프 중간 내면 반지름 38.1 mm</p>
   ${head('패널 전단','100조건 · 두 경로 최댓값')}
   ${table(['방향','수요 kN','저항 kN','전단비','기둥·보 비'],groups.map(g=>[g.axis,fixed(g.demand,1),fixed(g.capacity,1),fixed(g.shear,4),fixed(g.hierarchy,4)]))}
   ${caution('이 패널의 CT 직교부 공칭 여유는 18.5 mm입니다. 개별 철근 기준으로는 20 mm 골재 미달입니다. 전단과 구속량 판정에 합산하지 않습니다.')}
   <p>보 주근과 횡철근의 공칭 여유 ${fixed(t.beamGapMm)} mm. 주근끼리의 최소 순간격은 ${fixed(t.barClearMm)} mm입니다.</p>
  </article>
 </div>
 <article class="panel">
  ${head('세로 배치와 경계','아래에서 위 순서 · mm')}
  ${table(['구간','높이','단수','시작 → 끝','내부 최소','경계 포함 최대','소요 mm²'],
   [...j.columns,...j.panels].filter(p=>p.id.slice(2)===c.id.slice(2)).sort((a,b)=>a.floor-b.floor||a.id.localeCompare(b.id))
    .map(k=>[k.id,k.lengthMm,k.count,phase(k.firstPhase)+' → '+phase(k.lastPhase),fixed(k.minPitchMm),fixed(k.pitchMm),fixed(k.requiredMm2,2)]))}
  <p>외곽 주근을 따라 매단 끝을 바꿉니다. 같은 굵기와 간격을 유지하고, 패널과 기둥을 이어서 교대를 확인했습니다. 공칭 접촉과 현장 고정은 구분합니다.</p>
  <div class="actions">${go('strength','시공 오차 및 기초 확인')}<button data-file="joints">1,010단 CSV</button></div>
 </article>`;
}

export function strength37({strength:t,scope:s,joints:j,cages:c}){
 const a=t.routes.direct,b=t.routes.sway,g=j.summary,x=g.crossings,d=t.development;
 const checks=[['sections','선택 단면'],['columns','기둥'],['beams','보'],['atFaces','면'],['critical','초과 지배점'],
  ['nonzero','비영점 확인'],['columnShear','기둥 전단'],['beamShear','보 전단'],['torsion','비틀림 한계'],['sensitivity','s+5, d−5'],['panel','패널 전단'],['hierarchy','기둥·보 비교']];
 return `<div class="metrics panel">
  ${stat('선택 단면 수',fmt(a.sections.count+b.sections.count),'직접 2차 + 횡변위 확대')}
  ${stat('기둥 전단비',fixed(a.columnShear.ratio,4),'CT 기여 및 Vc 0')}
  ${stat('패널 전단비',fixed(b.panel.ratio,4),'상한 · N111 Y')}
  ${stat('기초 부분 접촉','8 / 600','경로별 · 지반 검토 보류')}
 </div>
 <div class="pair">
 <article class="panel">
  ${head('단면과 전단 비교','J37 · 경로별 최대비')}
  ${table(['검토','직접 수','직접 비','확대 수','확대 비','NG·초과'],checks.map(([k,title])=>[title,fmt(a[k].count),fixed(a[k].ratio,4),fmt(b[k].count),fixed(b[k].ratio,4),(a[k].failures??a[k].over)+(b[k].failures??b[k].over)]))}
  <p>기둥 분할점, 보 극값, 접합부 면과 초과 구간 지배점 등을 확인했습니다. 일부 항목은 겹칩니다. 선택한 단면의 N·My·Mz 강도와 비틀림을 따로 검사했습니다.</p>
  <details><summary>전단과 정착의 범위</summary>
   <p>부재 전단은 외곽후프 두 가닥만 사용합니다. 기둥 전단 지배 위치에서 간격을 5 mm 늘리고 유효깊이를 5 mm 줄이면 최대비 ${fixed(a.sensitivity.ratio,6)}입니다. 강도비와 단면 변형률을 구분합니다.</p>
   <p>보 21개, ${fmt(c.hoopPlanes)}단, CT ${fmt(c.crossTies)}개입니다. 42개 지지면에서 첫 조립체가 50 mm 안에 들어옵니다. 직선 정착 ${d.straight}개, 관통 ${d.through}개를 확인했습니다.</p>
  </details>
 </article>
 <article class="panel">
  ${head('직교 철근의 타설 여유','C201 · C211')}
  ${gap37(g)}
  ${caution('KDS 14 20 01의 개별 철근 제한을 직교 경로에 적용하면 패널 '+x.screen.panelsBelow+'곳이 20 mm 골재 기준에 미달합니다. 무공극 다짐 예외는 적용하지 않았습니다.')}
  <details><summary>높이차만으로 해결할 수 없는 이유</summary>
   <p>20 mm 골재에는 26.667 mm의 순간격이 필요합니다. 같은 단 직교 여유는 18.5 mm, 인접 단은 기둥 최소 ${fixed(x.columnAdjacentMm)} mm, 패널 최소 ${fixed(x.panelAdjacentMm)} mm입니다.</p>
   <p>두 여유의 합은 s − 2db입니다. 각 여유를 모두 충족하려면 s ≥ ${fixed(x.screen.pitchNeededMm)} mm입니다. 패널 ${x.screen.panelIntervals}개 간격 중 ${x.screen.offsetAloneInsufficient}개는 높이차만 조정해서는 맞출 수 없습니다. 배근과 배합을 함께 검토하고 실제 다짐 경로를 확인해야 합니다.</p></details>
  ${head('외곽후프의 단간 이동','4 / 3 × 20 = 26.667 mm')}
  ${table(['각 단 접근 mm','하한 mm','상한 mm','평행 구간'],[g.closestOuter,...g.closestOuter.sensitivity].map(v=>
   [v.eachMm,fixed(v.lowMm,4),fixed(v.highMm,4),v.lowMm>=g.aggregate.requiredMm?'충족':'미달']))}
  <p>공칭 지름으로 계산한 가장 가까운 외곽후프 두 단의 민감도입니다. 0.33 mm는 가정한 이동량입니다. 공사 허용오차는 별도입니다.</p>
  ${go('joints','갈고리 배치 보기')}
 </article></div>
 <article class="panel">${head('독립기초의 부분 접촉','6지점 × 100조건')}
 ${table(['골조','방식','부분 접촉','최소 면적비','최대 압력 kPa','전면 가정 최소 kPa'],entries(s).flatMap(([id,m])=>methods.map(k=>{
  const v=m.contact[k];return [id,label(k),v.partial+' / '+v.count,fixed(v.minAreaRatio*100,3)+'%',fixed(v.maxPressure),fixed(v.minFull)];
 })))}
 <p>별도의 지반 검토서가 없어 반력과 가정한 접촉 압력까지만 계산했습니다. 현장 지내력과 침하, 부분 접촉 허용 여부를 판단할 자료가 필요합니다.</p></article>`;
}
