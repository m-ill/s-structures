import {five35,fiveEnds35} from '../../design/rc31/rc35Five.js';
import {bandPlot} from '../../report/danb/rc35BandPlot.js';
import {footingRecord} from '../../design/rc31/rc35FoundationRecord.js';
import {foundationItems} from '../../design/rc31/rc35Footing.js';
import {esc} from '../../report/danb/reportKit.js';
import {endEvents,groups35,label35,offset35} from '../../design/rc31/rc35Results.js';
import {article,fmt,frameSVG,grid,stats} from './overview.js';

const route={BOTH:'두 조건',ENDS:'단부만',Q:'Q만',SWAY:'비횡구속 검토',NO_EXCITATION:'횡이동 근거 없음'};
const max=(a,get)=>Math.max(...a.map(get));
const small=n=>n==null?'—':Math.abs(n)>0&&Math.abs(n)<.000001?n.toExponential(2):fmt(n,6);
const band=(a,get)=>fmt(Math.min(...a.map(get)),3)+' ~ '+fmt(max(a,get),3);
const flag=b=>b?'초과':'이내';
const panel=(title,tag,content)=>'<section class="panel">'+article(title,tag)+content+'</section>';
const warn=text=>'<aside class="notice">'+esc(text)+'</aside>';
const tag=(text,bad)=>'<span class="tag '+(bad?'fail':'')+'">'+esc(text)+'</span>';

export function summary35(r){
 const {summary:s,geometry:g}=r,{totals:t,uniquePrimary,byStory,drift}=five35(r);
 return stats([['기둥 단부 5% 초과',s.five+' / '+t.sway.over+'건','직접 / 주 확대 · 공통 '+t.sway.alsoDirect+'건',s.five||t.sway.over],
  ['단부 1.4배 초과',s.direct.ends+' / '+s.sway.ends+'건','직접 / 확대',s.direct.ends+s.sway.ends],
  ['직접해의 초과 구간',fmt(s.direct.intervals)+'개','1차 영점 포함 '+fmt(s.direct.zeroes)+'개',true],
  ['최대 안정계수 Q',fmt(s.qMax,6),'계산 가능 '+s.qCount+' / 600',s.qOver]])+
 panel('층별 횡구속 조건','X·Y 독립 검토 · 100개 조합',
  grid(['층·방향','Q 최댓값','Q 미정','5% 직접 / 확대','두 조건 미충족¹','횡이동 근거 없음','최대 δs'],
   s.stories.map(v=>{
    const p=byStory.find(a=>a.story===v.story&&a.direction===v.direction);
    return [v.story+'층 '+v.direction,small(v.qMax),v.unknownQ,v.overFive+' / '+p.totals.sway.over,
     v.neither,v.unexcited,small(v.sMax)];
   }))+
  '<p>¹ 직접해의 단부 증가율이 5%를 넘고 Q로도 확인되지 않는 층·방향·조합입니다. 층전단력이 0이면 Q를 계산하지 않습니다.</p>'+
  '<p>전단력 0인 '+drift.zeroShear+'건 중 층간변위가 10⁻¹⁰ m를 넘는 경우는 횡하중 단독 '+drift.horizontalOnly+'건, 중력 단독 '+drift.gravityOnly+'건, 전체 하중 '+drift.combined+'건입니다. 중복되는 경우가 있습니다.</p>')+
 panel('기둥 단부의 5% 초과 비교','같은 조합·편심·부재·축·단부 7,200개',
  grid(['해석 방법','5% 초과','그중 층전단력 0','직접해와 공통'],[
   ['직접 2차',t.direct.over,t.direct.zeroShear,'기준'],
   ['주 확대 · 순높이 · 식 4.4-8',t.sway.over,t.sway.zeroShear,t.sway.alsoDirect],
   ['강성 변경 · 식 4.4-7',t.ei7.over,t.ei7.zeroShear,t.ei7.alsoDirect],
   ['길이 변경 · 중심선',t.center.over,t.center.zeroShear,t.center.alsoDirect]])+
  '<p>직접해 또는 주 확대법에서 5%를 넘는 단부는 중복을 제외하고 '+uniquePrimary+'건입니다. 횡구속 판단은 직접해 기준이며 확대법은 민감도 검토입니다. 부재와 단부 탭에서 해당 위치로 이동할 수 있습니다.</p>')+
 panel('직접 2차 해석과 확대법','위치별 1.4배 비교 · 직접 / 확대',
  grid(['조합군','부재·조합 수','초과 부재·조합','초과 구간','초과 단부','직접 5% 초과'],Object.entries(r.groups).map(([k,q])=>[
   groups35[k],fmt(q.memberCases),fmt(q.direct.memberCases)+' / '+fmt(q.sway.memberCases),
   fmt(q.direct.intervals)+' / '+fmt(q.sway.intervals),q.direct.ends+' / '+q.sway.ends,q.five]))+
  '<p>여러 구간을 넘는 부재는 같은 조합에서 한 번만 셉니다. 확대법의 기둥 내부는 단부를 직선으로 연결한 진단값입니다. 직접해는 기둥을 8분할했습니다.</p>')+
 panel('유효길이와 확대계수','고정 지점 · 층별 강체 격막',
  grid(['조건','범위 또는 최댓값','해석상 의미'],[
   ['k',band(g,x=>x.k),'횡이동 허용 정렬도표 추정'],
   ['kℓu / r',band(g,x=>x.slenderness),'22 초과 '+g.filter(x=>!x.shortUnbraced).length+' / 36축'],
   ['ℓu / r',band(g,x=>x.bracedSlenderness),'횡구속 가정에서만 k = 1'],
   ['δs · 식 4.4-14',small(s.deltaMax),'EI 식 4.4-8 · 순높이'],
   ['δs · 강성 변경',small(s.altMax),'EI 식 4.4-7 · 단부 초과 '+s.sensitivity.deltaS7.ends+'건'],
   ['δs · 길이 변경',small(s.centerMax),'층고 적용 · 단부 초과 '+s.sensitivity.deltaCenter.ends+'건'],
   ['δns · 횡구속 가정',small(s.maxDeltaNs),'최소모멘트 지배 '+fmt(s.minimumGoverns)+'축·조합']]))+
 warn('횡구속 가정의 Mc가 원래 큰 단부모멘트의 1.4배를 넘는 경우는 '+s.mcAboveRaw+'건입니다. 이 중 '+s.mcMinimumAbove+'건은 최소편심이 지배합니다. 직접 2차 해석의 위치별 초과와 별도입니다.');
}

function diagram(a,L){
 const evalAt=(v,t)=>{
  const u=t*(v.length-1),i=Math.min(v.length-2,Math.floor(u));
  return v[i]+(v[i+1]-v[i])*(u-i)+a.udl*L*L*t*(1-t)/2;
 };
 const curves=[a.first,a.mesh,a.amplified].map(v=>Array.from({length:81},(_,i)=>evalAt(v,i/80)));
 const peak=Math.max(1e-8,...curves.flat().map(Math.abs));
 if(peak<=1e-8)return '<p class="quiet">해당 축의 모멘트가 수치 분해능 이내입니다.</p>';
 const lines=curves.map((v,k)=>`<polyline points="${v.map((m,i)=>(32+i*6.1)+','+(92-70*m/peak)).join(' ')}" fill="none"
  stroke="${['#7d8f9d','#00766c','#c15310'][k]}" stroke-width="${[4,2.6,2][k]}" stroke-dasharray="${['2 4','none','7 4'][k]}"/>`).join('');
 return `<div class="chart"><svg viewBox="0 0 552 201" role="img" aria-label="${a.axis} 모멘트 선도. 양의 부호는 위쪽">
  <path d="M32 20V163M520 20V163M32 92H520" stroke="#a9bac3" fill="none"/>
  <path d="M32 20H520M32 163H520" stroke="#c3d3da" stroke-dasharray="2 4"/>
  ${lines}<g fill="#435d6f" font-size="12"><text x="12" y="28">+</text><text x="12" y="97">0</text><text x="12" y="164">−</text>
  <text x="30" y="188">i · 0 m</text><text x="521" y="188" text-anchor="end">j · ${fmt(L)} m</text></g></svg>
  <div class="legend"><span>1차</span><span>직접 2차</span><span>확대</span><small>±${small(peak)} kN·m</small></div></div>`;
}

export function events35(r){
 const events=endEvents(r),five=five35(r);
 const more=five.events.filter(v=>v.sway||v.ei7||v.center);
 const list=more.map(q=>`<button data-case="${q.index}" data-member="${q.memberId}" data-axis="${q.axis}" data-check="sensitivity">
  <b>${q.memberId} · ${q.axis} · ${q.end}</b><span>${esc(label35(q))}</span>
  <span>${q.sway?tag('주 확대',true):''}${q.ei7?tag('강성 변경',true):''}${q.center?tag('길이 변경',true):''}</span></button>`).join('');
 return panel('초과 단부 찾기','직접해 5% 및 두 방법의 1.4배 초과 · 선택하면 해당 위치로 이동합니다.',
  events.length?'<div class="eventList">'+events.map(q=>`<button data-case="${q.index}" data-member="${q.memberId}" data-axis="${q.axis}">
  <b>${q.memberId} · ${q.axis} · ${q.end}</b><span>${esc(label35(q))}</span>
  <span>${q.five?tag('직접 5%',true):''}${q.direct?tag('직접 1.4',true):''}${q.sway?tag('확대 1.4',true):''}</span></button>`).join('')+'</div>':'<p>초과 단부 없음</p>')+
  panel('확대법의 5% 초과 단부','같은 위치가 여러 조건을 넘으면 하나로 표시합니다.',
   '<div class="eventList">'+list+'</div>');
}
export function member35(r,deep,index,id,axis){
 const c=r.cases[index],m=c.members.find(v=>v.memberId===id),a=m.axes.find(x=>x.axis===axis);
 const g=r.geometry.find(x=>x.memberId===id&&x.axis===axis);
 const st=g&&c.stories.find(s=>s.story===g.story&&s.direction===g.direction);
 const q=st?.columns.find(b=>b.memberId===id),d=r.dimensions.find(b=>b.memberId===id);
 const body=`<div class="detail"><figure>${frameSVG(id)}<figcaption>${id} · ${fmt(d.B*1000)} × ${fmt(d.H*1000)} mm</figcaption></figure>
 <div>${article(id+' · '+axis,'부재 길이 '+fmt(m.length)+' m')}${diagram(a,m.length)}</div></div>`;
 const key=grid(['단부','1차','직접 2차','확대','직접 1.4','확대 1.4'],[0,1].map(i=>[
  i?'j':'i',small(a.first[i]),small(a.second[i]),small(a.amplified[i]),flag(a.direct.ends[i]),flag(a.sway.ends[i])]));
 const zones=grid(['방법','초과 구간','영점 포함','최대 초과 위치 (m)','1차','비교값','초과량'],['direct','sway'].map(h=>{
  const z=a[h];return [h==='direct'?'직접':'확대',z.intervals,z.zeroes,small(z.x),small(z.before),small(z.after),small(z.excess)];
 }));
 const b=c.strength.beams.find(v=>v.memberId===id);
 const five=q?fiveEnds35(st,q):null;
 const comparison=q?panel('단부 5% 비교','방법별 모멘트 (kN·m) · 횡구속 판정은 직접해 기준',
  grid(['방법','i 단부','5% 판정 i','j 단부','5% 판정 j'],[
   ['직접 2차','direct'],['주 확대','sway'],['강성 변경','ei7'],['길이 변경','center']
  ].map(([label,k])=>[label,...five.flatMap(v=>[small(v[k].moment),flag(v[k].exceeds)])]))+
  '<p>1차 층간변위 (mm) · 횡하중 단독 '+small(st.delta0*1000)+' · 중력 단독 '+small(st.deltaGravity*1000)+' · 전체 하중 '+small(st.deltaTotal*1000)+'</p>'):'';
 const split=q?grid(['항목','계산값','조건'],[
  ['층·축',g.story+'층 '+g.direction,route[st.route]],
  ['층전단력 (kN)',small(st.Vu),st.Q===null?'Q 미정':'Q = '+small(st.Q)],
  ['기둥 축력 Pu (kN)',fmt(q.P),'직접 2차 '+fmt(q.Pdirect)],
  ['k / 순높이',fmt(g.k)+' / '+fmt(g.lu,5)+' m','kℓu/r = '+fmt(g.slenderness)],
  ['Mns · i / j',q.locked.map(small).join(' / '),'횡변위 구속'],
  ['Ms · i / j',q.sway.map(small).join(' / '),'구속 반력 해제'],
  ['δs',small(st.deltaS),'Mns + δs Ms'],
  ['횡구속 가정 Mc',small(q.braced.Mc),'최소 '+fmt(q.braced.minimum)+' · 1.4 '+flag(q.braced.exceedsRaw)]
 ]):grid(['전달 증분 i / j','전단 i / j (kN)','최대 단면비','지배 위치 (m)'],[
  [b.change.map(small).join(' / '),b.shear.map(x=>fmt(x)).join(' / '),small(b.section),fmt(b.x)]]);
 let extra='';
 if(deep){
  const v=['direct','sway'].flatMap(h=>deep.cases[index][h].rows.find(x=>x.memberId===id).cuts
   .filter(z=>z.axis===axis).map(z=>[h==='direct'?'직접':'확대',fmt(z.x,6),fmt(z.N),fmt(z.My),fmt(z.Mz),small(z.section),
    small(z.momentCapacity),z.localSolutions||'축력만',z.recovered?'평형 보정':z.lowerFound?'낮은 내력 적용':'—']));
  if(v.length)extra=panel('초과 구간의 동시 단면력','N은 압축일 때 음수',
   grid(['방법','위치 (m)','N (kN)','My','Mz','단면비','휨내력 (kN·m)','국부 해 수','재검산'],v));
 }
 return '<section class="panel">'+body+key+'<p>모멘트 단위 kN·m. 점선 확대곡선은 기둥 단부 사이에서 선형으로 표시합니다.</p></section>'+
  comparison+panel('조합과 전달력',label35(c),split)+panel('위치별 1.4배 검토','각 방법의 최대 초과 구간',zones)+extra;
}

export function bases35(r,index){
 const f=r.foundation,c=r.cases[index],rows=[];
 r.cases.forEach((v,i)=>{
  for(const m of ['direct','sway'])for(const b of v.support[m])if(b.partial)
   rows.push(`<button data-case="${i}" class="${i===index?'chosen':''}"><b>${b.nodeId} · ${m==='direct'?'직접':'확대'}</b>
   <span>${esc(label35(v))}</span><span>${fmt(b.trialMinKPa,4)} kPa</span></button>`);
 });
 const sizes=[f.sensitivity,f.shifted].filter(Boolean);
 return panel('원 기초와 압축 전용 접촉',fmt(f.B*1000)+' × '+fmt(f.L*1000)+' × '+fmt(f.h*1000)+' mm',
  grid(['계산','부분 접촉','전면식 최소 (kPa)','최소 접촉률','압축 전용 최대 (kPa)'],[f.direct,f.sway].map((b,i)=>[
   i?'확대':'직접',b.partial+' / 600',fmt(b.minFull,5),fmt(100*b.minAreaRatio,4)+'%',fmt(b.maxPressure,4)]))+
  '<p>기초판 중심을 기준으로 압력 평면의 압축 부분만 적분합니다. 기둥 하단의 절점 자중과 기초판 자중, 전단력의 모멘트 팔을 포함했습니다.</p>')+
 panel('부분 접촉 위치','해당 조합으로 이동','<div class="eventList">'+rows.join('')+'</div>')+
 panel('지점별 압력과 반력',label35(c),grid(['지점','방식','Rz (kN)','전면식 최소','압축 최소','압축 최대','접촉률'],
  ['direct','sway'].flatMap(h=>c.support[h].map(b=>[b.nodeId,h==='direct'?'직접':'확대',fmt(b.rz),
   fmt(b.trialMinKPa,4),fmt(b.qMinKPa,4),fmt(b.qMaxKPa,4),fmt(100*b.areaRatio,4)+'%'])))+
  '<p>압력 단위 kPa. 부호가 있는 지점력과 저면 모멘트는 기초 CSV에 포함됩니다.</p>')+
 panel('X방향 폭 변경 시험','25 mm 간격 · 원본 유지',
  grid(['기둥 위치','최초 전면 접촉 폭','최소 이격','접촉 검토','최소 압력 (kPa)'],
   sizes.map(b=>[b.offset?'양축 ±10 mm 가정':'기초 중앙',fmt(1000*b.B)+' mm',fmt(1000*b.gap)+' mm',
    fmt(b.count)+'건',small(b.minFull)]))+
  '<p>Y방향 길이와 두께를 유지하고 X 폭에 맞춰 자중을 다시 계산했습니다. 이격 조건은 예제 입력 '+fmt(1000*f.requiredGap)+' mm입니다.</p>')+
 witness35(r)+
 warn('폭 변경 시험은 접촉만 비교합니다. 기존 철근 배치를 그대로 적용할 수 없습니다. 사용하중의 지내력과 침하, 지반조사 결과, 실제 배근은 별도 검토 대상입니다.');
}

export function strength35(r,deep){
 const s=r.summary.strength;
 const basic=panel('확대 후 동시 부재력 검토','Mns + δs Ms · 식 4.4-14',
  grid(['검토','계산 수','최대 검토비','미충족 부재·조합'],[
   ['기둥 양단 P–M–M',fmt(s.ends)+'단부',small(s.maxPmm),s.columnIssues],
   ['보 단면',fmt(s.positions)+'위치',small(s.maxBeam),s.beamIssues],
   ['보 전단',fmt(s.beams)+'건',small(s.maxShear),'보 단면과 함께 집계'],
   ['보 비틀림 생략 조건',fmt(s.beams)+'건',small(s.maxTorsion),'보 단면과 함께 집계']])+
  '<p>실제 양 단부의 동시 축력과 휨모멘트, 보 등분포하중의 내부 극값을 사용합니다. 위치별 1.4배 한계를 대체하지 않습니다.</p>');
 if(!deep)return basic+warn('정밀 검토를 실행하면 부재 내부의 초과 위치, 기둥 전단·비틀림, 최소편심과 접합부, 시험 횡보강 배치를 추가로 계산합니다. 수 분이 걸릴 수 있습니다.');
 const d=deep.summary,q=deep.geometryTrial;
 const pair=(k,name)=>[name,...[d.direct,d.sway].map(a=>fmt(a[k],6))];
 return basic+panel('내부 단면과 민감도','수치 비교 · 설계 미승인',grid(['검토','직접','확대'],[
  pair('points','평가 위치 수 · 중복 포함'),pair('intervals','1.4배 초과 구간 수'),pair('intervalIssues','초과점 단면·공통 전단·비틀림 미충족'),
  pair('multipleCuts','초과점에서 평형해 2개 이상'),pair('recoveredCuts','초기 평형 오차를 보정한 초과점'),
  pair('lowerCuts','평형을 만족한 초기값보다 작은 내력 적용¹'),pair('maxCutSection','초과점 최대 단면비'),pair('maxColumnShear','기둥 최대 전단비'),pair('maxColumnTorsion','기둥 최대 비틀림비'),
  pair('elasticIssues','확인한 탄성력으로 미충족'),pair('axisInterior','내부에서 단부보다 큰 축 극값'),
  pair('mcOver','Mc가 1차 큰 단부값의 1.4배 초과'),pair('maxCorner','최소편심 가정 부호 4개 최대 단면비'),
  pair('maxWeightSection','기둥 양단 자중 보정 최대 단면비')])+
  '<p>철근의 압축영역 포함 여부를 바꿔 원래 식에 대입하고, 같은 축력과 휨 방향에서 확인한 가장 작은 내력을 씁니다. ¹ 차이가 0.00001 kN·m를 넘는 위치 수입니다. 전 구간 최대 단면비는 별도 검토가 필요합니다.</p>')+
 panel('내진 횡보강과 접합부','공칭 형상과 충분조건 검토',grid(['검토','직접','확대'],[
  pair('perimeterOver','원래 외곽 2가닥만 사용 시 초과'),pair('perimeterMax','원래 외곽 보강 최대 검토비'),
  pair('trialCount','시험 배근 검토 건수'),pair('trialMax','시험 배근 최대 검토비'),
  pair('trialOver','시험 배근 초과 수'),pair('trialMissing','시험 배근 미계산 수'),
  pair('jointCases','접합부 방향·조합 수'),pair('jointBoundOpen','접합부 충분조건 미확인'),
  pair('jointRelation','보·기둥 강도 관계 최대비'),pair('panelBound','패널 전단 상한비')])+
  '<p>원배치의 패널 경계 침범 '+q.sourceCrossings+'면. 시험 배근 형상 확인은 보 단부 '+q.verifiedFaces+'/42, 기둥 '+q.verifiedColumns+
  '/18, 접합부 '+q.verifiedJoints+'/18입니다. 접합부와 보 철근 사이 이격 하한은 '+fmt(q.minBeamClearance*1000,4)+' mm입니다.</p>')+
 warn('시험 배근은 원본에 반영되지 않았습니다. 공차·재료 성적서·접합부 부호별 평형과 슬래브 참여를 확인하기 전에는 설계나 제작에 사용할 수 없습니다.');
}

function witness35(r){
 const batch=footingRecord(r);
 if(!batch)return '';
 const w=r.foundation.witness;
 const rows=w.options.map(o=>[o.name==='source'?'원안':o.name.startsWith('x')?'폭만 변경':o.split?'배근 변경':'치수 변동',
  [o.W,o.L,o.H].map(x=>fmt(x)).join(' × '),o.x+' / '+o.y,small(o.results.sway.minFull),
  o.results.direct.incomplete+' / '+o.results.sway.incomplete]);
 const n=w.options.find(t=>t.name==='nominal').results;
 const b=w.options.find(t=>t.name==='balance'),data=b.split;
 const pitch=f=>fmt(f.pitchMin,2)+' ~ '+fmt(f.pitchMax,2);
 return panel('기초 배근 · 한 지점의 동시 검토',w.nodeId+' · '+label35(w),
  grid(['시험 조건','폭 × 길이 × 두께 (mm)','위치 X / Y (mm)','확대 전면식 최소','미충족 직접 / 확대'],rows)+
  '<p>원안과 폭만 늘린 안은 등간격 배근입니다. 3,765 mm 시험안은 중앙대 분포를 적용하고 피복 90 mm, 매입 400 mm를 유지합니다. 폭만 바꾼 두 안에서는 중앙대 분포가 미충족입니다.</p>')+
 panel('중앙대와 양쪽 외측','단변 방향의 추가 민감도',
  grid(['치수 B × L × h (mm)','분포 최대비','상부 외측 최대비','하부 외측 최대비','최소압¹ (kPa)','기초 이격¹ (mm)'],
   w.options.filter(t=>t.split).map((o,i)=>{
    const p=[batch,batch.band,batch.balance][i];
    return [[o.W,o.L,o.H].join(' × '),fmt(p.maxDistribution,7),fmt(o.split.top.maxSide,5),
     fmt(o.split.bottom.maxSide,5),fmt(p.minTrialKPa,7),p.minSpacingMm];
   }))+
  '<p>상부에도 최소량 0.002Bh를 가정하고 중앙대에 2L/(B+L), 나머지는 좌우 폭에 비례해 배분했습니다. 각 면의 484개 배치를 비교해 한쪽 소요량이 제공량을 넘는 조건을 확인합니다. 추가 검토로 설계 적합성을 확정하지 않습니다.</p>'+
  '<p>¹ 치수 ±5 mm와 위치 ±10 mm의 별도 모서리 검산 기록입니다. 현장 허용오차는 확인되지 않았습니다.</p>')+
 panel('3,890 × 3,170 × 585 mm 시험 배근','시공·지반 확인 필요',
  bandPlot(data)+
  '<p>기둥과 철근 중심선을 표시했습니다. B방향은 회색, L방향은 중앙대 청록색과 외측 주황색입니다. 명목 L방향 간격은 상부 '+
   pitch(data.top)+' mm, 하부 '+pitch(data.bottom)+' mm입니다.</p>'+
  grid(['검토비','N002 직접','N002 확대','세 조건 최대','32개 모서리 최대'],
   b.results.direct.checks.map((v,i)=>[foundationItems[v.key],small(v.ratio),small(b.results.sway.checks[i].ratio),fmt(batch.balance.maxRatios[i],7),fmt(batch.corners.maxRatios[i],7)]))+
  '<p>별도 검산 기록입니다. 32개 모서리 × 해석 3종 × 100조합 × 6기초에서 10개 항목씩 '+fmt(batch.corners.checks)+'회 검토했습니다. 전면식 압력 범위는 '+fmt(batch.corners.minimumKPa,6)+' ~ '+fmt(batch.corners.maximumKPa,6)+' kPa입니다. 치수 사이의 연속 최댓값과 지반 적합성은 확인하지 않았습니다.</p>'+
  '<p>고정 배치에서 기둥 주근과의 최소 추가 여유는 '+fmt(batch.balance.clearFixedMm,3)+' mm입니다. 공차·정착 상세·지반 자료를 확인하기 전에는 채택할 수 없습니다.</p>')+
 panel('3,765 × 3,175 × 593 mm 배근 변경안','원본 미적용',
  grid(['검토비','선택 지점 직접','선택 지점 확대','별도 검증 최대¹'],
   n.direct.checks.map((v,i)=>[foundationItems[v.key],small(v.ratio),small(n.sway.checks[i].ratio),fmt(batch.maxRatios[i],7)]))+
  '<p>¹ 원자료의 명목·최소 압력·최소 연장 여유 조건에서 1차·직접·확대법으로 각각 100조합과 6개 기초를 검산한 기록입니다. 내장된 최대비와 이 화면에서 계산한 N002 값을 구분합니다.</p>'+
  '<p>치수 ±5 mm, 위치 양축 ±10 mm에 대한 별도 시험에서 최소 전면 압력 '+small(batch.minTrialKPa)+' kPa, 최소 이격 '+
  batch.minSpacingMm+' mm, 중앙대 분포 최대비 '+fmt(batch.maxDistribution,7)+'입니다. 지반과 제작 승인은 보류합니다.</p>');
}
