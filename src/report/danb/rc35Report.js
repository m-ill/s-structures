// Read-only DANB annex. The template, print rules and font export are
// shared with the S-Structures RC31 calculation book.
import {five35,fiveEnds35} from '../../design/rc31/rc35Five.js';
import {bandPlot} from './rc35BandPlot.js';
import {plot35} from './rc35Plot.js';
import {footingRecord} from '../../design/rc31/rc35FoundationRecord.js';
import {foundationItems} from '../../design/rc31/rc35Footing.js';
import {DANB_TEMPLATE,cover,framePages,header,keyValues,note,table} from './reportKit.js';
import {bind35,endEvents,groups35,names35,label35} from '../../design/rc31/rc35Results.js';

const fmt=(x,p=5)=>x==null?'미정':x.toLocaleString('ko-KR',{maximumFractionDigits:p});
const fixed=(x,p=4)=>x==null?'미정':Number(x.toFixed(p));
const scale=(r,key)=>r[key].toLocaleString('ko-KR');
const mm=x=>fmt(x*1000,2);
const max=(a,get)=>Math.max(...a.map(get));
const min=(a,get)=>Math.min(...a.map(get));
const band=(a,get)=>fmt(min(a,get))+' ~ '+fmt(max(a,get));
const pair=(q,get)=>get(q.direct)+' / '+get(q.sway);
const unit=()=>note('길이 m, 모멘트 kN·m, 힘 kN, 압력 kPa. 정수는 표에 표시한 검토 수량입니다. 반올림 전 값으로 판정합니다.');
const mode={direct:'직접 2차',sway:'확대법'};

function front(r,d,five){
 const {summary:s,dimensions:dim,foundation:f}=r;
 const section=id=>{
  const row=dim.find(b=>b.memberId===id);
  return mm(row.B)+' × '+mm(row.H);
 };
 return cover({title:'3층 RC 횡구속 및 2차 해석',badge:'검토 전용',project:'S-Structures 공개 검증 예제',key:'비교 모델',value:names35[r.trial],
  big:[['기둥 단부 5% 초과',s.five+' / '+five.totals.sway.over,'건','직접 2차 / 주 확대법'],['단부 1.4배 초과',pair(s,v=>v.ends),'건','직접 2차 / 확대법']],
  sub:[['전체 조합',s.cases],['층·방향',s.storyDirections],['검토 부재',39],['최대 Q',fmt(s.qMax,6)],['최대 δs',fmt(s.deltaMax,6)]]})+
 header(1,'검토 결론','최종 설계 승인 보류')+
 keyValues([
  ['직접 2차',scale(s.direct,'memberCases')+' / '+scale(s,'memberCases')+' 부재·조합 초과','동일 위치에서 1차 모멘트 크기의 1.4배와 비교'],
  ['초과 구간',scale(s.direct,'intervals')+'개','1차 영점 포함 '+scale(s.direct,'zeroes')+'개'],
  ['횡구속 · 직접해',s.neither+'개 층·방향·조합에서 입증 안 됨','횡이동에 대한 정보가 없는 '+s.unexcited+'건은 별도'],
  ['기초 접촉',f.direct.partial+' / '+f.sway.partial+'건 부분 접촉','직접 / 확대, 각 600건'],
  ['계산 범위',d?'골조와 정밀 검토':'골조 검토','정밀 검토는 단면·접합부 검산과 시험 횡보강 형상을 포함']
 ])+note('단부 검사나 단면 강도의 충족으로 내부 초과를 지우지 않습니다. 하중의 실제 적용성, 구속 상태, 상세 및 지반은 독립 검토가 필요합니다.',true)+
 header(2,'입력 단면과 계산 범위','중심선 모형')+
 table(['층','층고 (m)','기둥 (mm)','X 보 (mm)','Y 보 (mm)'],[1,2,3].map(i=>
  [i,i===1?3.6:3,section('C'+i+'00'),section('BX'+i+'0'),section('BY'+i+'00')]))+
 note('경간 X 4.6 m × 1, Y 3.4 m × 2. 콘크리트 40 MPa. 기둥 18개, 보 21개, 접합부 18곳, 고정 지점 6곳. 슬래브의 보 휨강도 참여는 포함하지 않았습니다.')+
 table(['조합군','조합','직접해 5% 초과','직접 초과 부재·조합','확대 초과 부재·조합'],Object.entries(r.groups).map(([k,q])=>
  [groups35[k],q.cases,q.five,q.direct.memberCases,q.sway.memberCases]))+
 note('KDS 41 12 00 1.7.1의 예제 하중군 D·L·S·W·E를 대상으로 비고정하중의 부재와 정·부 방향을 고려합니다. 지진 조합은 ±5% 우발편심을 별도로 둡니다. 실제 현장의 하중 산정과 전체 설계 조합은 이 예제 범위 밖입니다.')+
 note('원본 식별값  '+r.sourceHash)+unit();
}

function leadingFive(r,comparison){
 const cases=[['직접 2차','direct'],['주 확대','sway'],['강성 변경','ei7'],['길이 변경','center']];
 return cases.map(([name,key])=>{
  const rows=comparison.events.filter(e=>e[key]).map(e=>{
   const st=r.cases[e.index].stories.find(s=>s.columns.some(q=>q.memberId===e.memberId&&q.axis===e.axis));
   const q=st.columns.find(x=>x.memberId===e.memberId&&x.axis===e.axis),i=e.end==='i'?0:1;
   return {e,first:q.first[i],...fiveEnds35(st,q)[i][key]};
  });
  if(!rows.length)return [name,'초과 없음','—','—','—','—'];
  const z=rows.reduce((a,b)=>a.extra>=b.extra?a:b),e=z.e;
  return [name,label35(e),e.memberId+' '+e.axis+' '+e.end,
   fixed(z.first,7),fixed(z.moment,7),fixed(z.extra,7)];
 });
}

function stability(r,five){
 const s=r.summary,t=r.cases.flatMap(c=>c.stories);
 const governing=t.filter(q=>q.Q!=null).reduce((a,b)=>a.Q>=b.Q?a:b);
 const z=governing;
 return header(3,'횡구속 조건과 층 안정성 지수','KDS 14 20 20 4.4.5')+
 note('층별 횡구속은 직접해의 기둥 단부 5% 및 Q ≤ 0.05 조건으로 검토합니다. 확대법의 5%는 민감도입니다. 전체 골조는 비횡구속으로 계산합니다.',true)+
 table(['위치','산정 Q 수','Q 최대','슬래브 끝 Q','5% 직접 / 확대','미입증¹','횡이동 근거 없음'],
  s.stories.map(b=>[b.story+'층 '+b.direction,b.observed,fixed(b.qMax,7),fixed(b.maxEdgeQ,7),
   b.overFive+' / '+five.byStory.find(v=>v.story===b.story&&v.direction===b.direction).totals.sway.over,b.neither,b.unexcited]))+
 note('¹ 5% 초과가 있고 Q로도 확인할 수 없는 층·방향·조합입니다. 횡변위가 유발되지 않은 경우를 긍정적 구속 근거로 집계하지 않습니다.')+
 keyValues([['Q 검토',s.qCount+'건 산정, '+s.qUnavailable+'건 미정','Q > 0.05인 산정값 '+s.qOver+'건'],
  ['전단력 0', '횡하중 단독 '+five.drift.horizontalOnly+'건 · 중력 단독 '+five.drift.gravityOnly+'건','전체 하중의 층간변위가 10⁻¹⁰ m 초과 '+five.drift.combined+'건'],
  ['단부 5% 초과','직접 '+s.five+'건 · 주 확대 '+five.totals.sway.over+'건','공통 '+five.totals.sway.alsoDirect+'건 · 중복 제외 '+five.uniquePrimary+'건'],
  ['그중 전단력 0','직접 '+s.fiveZeroShear+'건 · 주 확대 '+five.totals.sway.zeroShear+'건','Q는 미정이며 두 방법은 별도로 비교']])+
 table(['방법','5% 초과량 최대 조합','부재·축·끝','1차','비교값','초과량'],leadingFive(r,five))+
 note('초과량은 |비교값| − 1.05 |1차|입니다. 같은 위치에서 각 방법을 1차와 비교했습니다. 같은 최대값이 여러 곳이면 한 곳을 표시합니다.')+
 header(4,'지배 조합 계산','식 4.4-3')+
 keyValues([['검토 위치',z.story+'층 '+z.direction,label35(z)],
  ['층 축력 합',fmt(z.sumPu)+' kN','한 층의 기둥 6개'],
  ['층전단력',fmt(z.Vu)+' kN','계산에는 크기를 적용'],
  ['1차 상대변위',fmt(z.delta0*1000,6)+' mm','수평하중 단독, 기둥 열 최대'],
  ['층 높이',z.height+' m','중심선 사이'],
  ['안정성 지수',fmt(z.Q,8),'Δ₀ ΣPu / (|Vu| ℓc)'],
  ['다른 기준점','층 중심 '+fmt(z.Qcenter,8),'슬래브 끝 '+fmt(z.edgeQ,8)]])+
 note('격막은 층마다 면내 2방향 이동과 회전을 공유합니다. 기둥 열보다 200 mm 밖에 있는 슬래브 끝 지표는 민감도용입니다. 수평하중의 지속 성분을 두지 않은 예제에서 βds는 0입니다.')+
 header(5,'해석 검산','조합별 동시성')+
 keyValues([['직접 해석','기둥 8분할','전단변형과 압축에 따른 기하강성 반영'],
  ['최대 반복',s.maxIterations+'회','축력 변화 '+s.axialResidual.toExponential(3)+' kN'],
  ['전달 평형',s.equilibrium.toExponential(3),'절점·요소 등의 잔차 성분 최댓값 (kN 또는 kN·m)']])+unit();
}

function lengths(r,five){
 const g=r.geometry,s=r.summary;
 const rows=g.filter(b=>b.direction==='X').map(x=>{
  const y=g.find(b=>b.memberId===x.memberId&&b.direction==='Y');
  return [x.memberId,fixed(x.lu),fixed(y.lu),fixed(x.k),fixed(y.k),fixed(x.slenderness,2),
   fixed(y.slenderness,2),fixed(x.pc8,0),fixed(y.pc8,0)];
 });
 return header(6,'기둥 유효길이계수와 세장비','KDS 14 20 20 4.4.1, 4.4.4, 4.4.7')+
 note('기둥은 정사각형이고 회전반경은 해당 방향 폭의 0.30배입니다. G는 절점에 연결된 기둥과 보의 Σ(EI/ℓ) 비입니다. 기둥 0.70Ig, 보 0.35Ig, 기초 고정 G = 0을 적용했습니다.')+
 table(['기둥','ℓu X','ℓu Y','k X','k Y','kℓu/r X','kℓu/r Y','Pc X','Pc Y'],rows)+
 note('ℓu 단위 m, Pc 단위 kN. X, Y는 횡이동 방향입니다. 이 예제에서 X는 국부 Mz, Y는 국부 My에 해당합니다.')+
 keyValues([['k 추정 범위',band(g,x=>x.k),'횡이동 허용 정렬도표의 이상화'],
  ['비횡구속 kℓu/r',band(g,x=>x.slenderness),'22 초과 '+g.filter(b=>!b.shortUnbraced).length+' / 36축'],
  ['횡구속 가정 ℓu/r',band(g,x=>x.bracedSlenderness),'조합별 단주 조건 충족 '+s.shortBraced+' / '+s.bracedChecks],
  ['기본 Pc','π² EI / (kℓu)²','식 4.4-8의 0.4EcIg / (1 + βds)']])+
 note('AISC 360-16 Commentary 식 C-A-7-2의 이상화로 k를 추정했습니다. 실제 골조 기초 회전강성과 횡지지 상태를 확정하는 절차는 별도로 필요합니다.',true)+
 header(7,'확대계수 민감도','식 4.4-12~14')+
 table(['평가 방법','최대 δs','기둥 5% 초과','단부 1.4배 초과','산정 최대 단부비'],[
  ['순높이·식 4.4-8',fixed(s.deltaMax,7),five.totals.sway.over,s.sway.ends,fixed(s.sway.maxEndRatio.ratio,6)],
  ['순높이·식 4.4-7',fixed(s.altMax,7),five.totals.ei7.over,s.sensitivity.deltaS7.ends,fixed(s.sensitivity.deltaS7.maxRatio,6)],
  ['중심선 높이·식 4.4-8',fixed(s.centerMax,7),five.totals.center.over,s.sensitivity.deltaCenter.ends,fixed(s.sensitivity.deltaCenter.maxRatio,6)]])+
 note('δs = 1 / (1 − ΣPu / (0.75 ΣPc)). 단부비의 분모가 0에 가까우면 비율을 표시하지 않아도 초과 판정은 수행합니다. 대안은 단부 비교이며 내부 분포를 대체하지 않습니다.');
}

function locations(r){
 const s=r.summary,rows=Object.entries(r.groups);
 return header(8,'1.4배 한계와 변곡점','KDS 14 20 20 4.4.2')+
 note('각 부재의 같은 조합·위치·축에서 |M₂| − 1.4 |M₁|을 구합니다. 내부에서 부호가 바뀌면 먼저 영점으로 분리한 다음 각 초과 구간의 시작과 끝, 최대 초과 위치를 찾습니다.',true)+
 table(['해석','조합군','부재·조합','축·조합','초과 구간','영점 포함','기둥 단부','보 단부'],
  Object.keys(mode).flatMap(k=>rows.map(([h,q])=>[mode[k],groups35[h],q[k].memberCases,
   q[k].axes,q[k].intervals,q[k].zeroes,q[k].columnEnds,q[k].beamEnds])))+
 note('구간이 여러 개여도 부재 한 개와 조합 한 개는 한 번만 집계합니다. 기본 18개와 100개 전체를 구분합니다. 1차 영점이 있는 구간도 기존 초과 건수에 남겨 둡니다.')+
 keyValues([
  ['초과 부재·조합',pair(s,x=>scale(x,'memberCases')),'직접 2차 / 확대법'],
  ['초과 구간',pair(s,x=>scale(x,'intervals')),'1차 영점 포함 '+pair(s,x=>scale(x,'zeroes'))],
  ['절대 최댓값 비율 초과',pair(s,x=>x.peakExceeds),'위치가 다를 수 있는 보조 비교'],
  ['단부비 미정',pair(s,x=>fmt(x.undefinedRatios)),'이 중 차이식 초과 '+pair(s,x=>x.undefinedOver)]
 ])+header(9,'최대 초과 위치와 단부비','모멘트 크기를 구분하여 표시')+
 table(['해석','하중조합','부재·축','위치 (m)','1차','비교값','초과량'],Object.keys(mode).map(k=>{
  const a=s[k].maxExcess;
  return [mode[k],label35(a),a.memberId+' '+a.axis,fixed(a.x,6),fixed(a.before,8),fixed(a.after,7),fixed(a.excess,7)];
 }))+
 table(['해석','하중조합','부재·축·끝','1차','비교값','최대 단부비'],Object.keys(mode).map(k=>{
  const a=s[k].maxEndRatio;
  return [mode[k],label35(a),a.memberId+' '+a.axis+' '+a.end,fixed(a.first,7),fixed(a.moment,7),fixed(a.ratio,5)];
 }))+
 plot35(r)+
 note('기둥의 직접 해석은 분할절점 사이에서 선형으로 복원했습니다. 확대법의 기둥 내부는 양단 사이의 직선으로 비교한 진단값입니다. 보에는 실제 조합의 등분포하중 포물선을 사용했습니다.')+
 note('부재 내부의 두 지점에서 각각 발생한 최댓값을 한 단면의 동시 모멘트로 사용하지 않습니다. 비율의 분모가 작은 위치도 면제하지 않습니다.')+unit();
}
function ends(r){
 const events=endEvents(r),pages=[];
 for(let i=0;i<Math.max(events.length,1);i+=18){
  const list=events.slice(i,i+18);
  const checks=e=>[e.five?'5%':'',e.direct?'직접':'',e.sway?'확대':''].filter(Boolean).join(' · ');
  pages.push(header(10,'기둥·보 초과 단부 목록 및 분리',events.length?(i+1)+'~'+(i+list.length)+' / '+events.length+'건':'해당 단부 없음')+
   note('5%는 직접해의 기둥 단부입니다. 직접·확대 표시는 각 방법의 단부 1.4배 초과입니다. 확대법의 5% 민감도는 3절과 7절, 기둥 CSV에서 확인합니다.')+
   table(['조합 및 편심','부재','축·끝','1차','직접 2차','확대법','초과 검사'],list.map(e=>[
    label35(e),e.memberId,e.axis+' '+e.end,fixed(e.first,7),fixed(e.second,7),fixed(e.amplified,7),checks(e)]))+
   note('부재 국부 좌표계의 물리적 i단과 j단을 구분합니다. 좌측 열에 ±5%가 없는 행은 하중의 명목 위치입니다. 단부 모멘트의 부호는 양쪽 단면의 곡률 기준입니다.')+
   header(11,'부호를 유지한 모멘트 분리','식 4.4-12')+
   table(['기둥','단부','Mns','Ms','δs','Mns + δs Ms'],list.filter(e=>e.five).slice(0,4).map(e=>{
    const st=r.cases[e.index].stories.find(x=>x.columns.some(col=>col.memberId===e.memberId&&col.axis===e.axis));
    const col=st.columns.find(x=>x.memberId===e.memberId),j=e.end==='i'?0:1;
    return [e.memberId,e.axis+' '+e.end,fixed(col.locked[j],7),fixed(col.sway[j],7),fixed(st.deltaS,7),fixed(e.amplified,7)];
   }))+
   note('위 목록의 5% 초과 중 앞 네 단부까지 표시합니다. 면내 이동과 회전을 구속한 경우의 Mns에 구속 반력을 해제한 Ms의 확대값을 더합니다. 직접 2차 해석 결과에는 δs를 곱하지 않습니다.')+unit());
 }
 return pages;
}

function actions(r,d){
 const {summary:s}=r,z=s.strength;
 const controls=r.cases.flatMap(c=>c.strength.beams.map(b=>({...b,comboId:c.comboId,offset:c.offset})))
  .sort((a,b)=>b.section-a.section).filter((b,i,a)=>a.findIndex(q=>q.memberId===b.memberId)===i).slice(0,6);
 return header(12,'확대모멘트 전달과 보·기둥 강도','KDS 14 20 20 4.4.7(5)')+
 note('층의 면내 운동을 구속하고 기둥 단부의 휨 증분과 평형 전단력을 가합니다. 보의 휨과 비틀림, 기둥 축방향 변형을 함께 풀어 보 단부와 기둥 축력의 변화를 구합니다. 면내 추가 합력은 별도로 유지합니다.')+
 table(['검토','평가 수','최대 검토비','범위'],[
  ['기둥 P–M–M',scale(z,'ends')+'단부',fixed(z.maxPmm,6),z.columnIssues+'건 미충족'],
  ['보 단면',scale(z,'positions')+'위치',fixed(z.maxBeam,6),'보 전체 미충족 '+z.beamIssues+'건'],
  ['보 전단',scale(z,'beams')+'건',fixed(z.maxShear,6),'양방향'],
  ['보 비틀림',scale(z,'beams')+'건',fixed(z.maxTorsion,6),'생략 한계 비교']])+
 note('같은 해석 경로·조합·위치의 축력과 두 모멘트를 사용합니다. KDS 14 20 20의 평형을 확인할 때 축력 정규화 오차와 방향 오차 |sin Δθ|를 각각 10⁻⁷ 이내로 제한했습니다. 이는 계산 오차 기준입니다.')+
 header(13,'보의 지배 위치와 전달 증분','단면비가 큰 보 6개')+
 table(['부재','조합','i단 증분','j단 증분','위치 (m)','Mz','단면비'],controls.map(b=>[
  b.memberId,label35(b),...b.change.map(v=>fixed(v,5)),fixed(b.x),fixed(b.Mz),fixed(b.section,6)]))+
 header(14,'최소편심과 강성 민감도','별도 계산')+
 keyValues([['최소모멘트','Pu (0.015 + 0.03h)','횡구속 가정, h 단위 m'],
  ['최소편심 지배',scale(s,'minimumGoverns')+'축·조합','총 '+scale(s,'bracedChecks')+'축·조합'],
  ['δns 최댓값',fmt(s.maxDeltaNs,7),'지속 축력비를 1로 두면 '+fmt(s.maxDeltaNsUpper,7)],
  ['Mc > 1.4 M₂',s.mcAboveRaw+'건','최소편심 지배 '+s.mcMinimumAbove+'건']])+
 (d?table(['민감도','기둥 양단 최대비','보 최대비','보 전단','보 비틀림','미충족'],['deltaS7','deltaCenter'].map((k,i)=>{
  const t=d.summary[k];return [i?'중심선 높이':'식 4.4-7',fixed(t.maxPmm,6),fixed(t.maxBeam,6),fixed(t.maxShear,6),fixed(t.maxTorsion,6),t.columnIssues+t.beamIssues];
 })):note('두 강성·길이 민감도에 대한 단면 재검산은 정밀 계산에 포함됩니다.'))+
 note('Mc는 횡구속을 가정해 식 4.4-4에 따라 구한 최소편심 포함 설계 모멘트입니다. 여기서 M₂는 1차 해석의 큰 단부값입니다. 이 비교는 위치별 직접 2차 해석 대조와 별도입니다.',true)+unit();
}

function base(r){
 const f=r.foundation;
 const floors=['direct','sway'].flatMap(k=>r.cases[0].support[k].map(a=>{
  const q=r.cases.map(c=>({...c.support[k].find(x=>x.nodeId===a.nodeId),offset:c.offset,comboId:c.comboId}));
  const z=q.reduce((a,b)=>a.trialMinKPa<=b.trialMinKPa?a:b);
  return [mode[k],z.nodeId,label35(z),fixed(z.rz,2),fixed(z.trialMinKPa),fixed(z.areaRatio*100,3),fixed(max(q,x=>x.qMaxKPa),3)];
 }));
 return header(15,'고정단 반력과 기초 저면 접촉','6개소 · 100개 조합')+
 note('지반 확인 전의 구조 해석 결과입니다. 계수하중으로 계산한 접촉압을 허용지내력이나 사용하중 침하와 비교하여 승인하지 않습니다.',true)+
 keyValues([['기초판 (mm)',[f.B,f.L,f.h].map(mm).join(' × '),'중심 재하, 지하수와 되메움 미반영'],
  ['평면 이격',mm(f.gap)+' mm','예제 조건 '+mm(f.requiredGap)+' mm, 기초 쌍 '+f.pairs+'개'],
  ['부분 접촉',f.direct.partial+' / '+f.sway.partial+'건','직접 2차 / 확대법, 각 600건']])+
 table(['방식','지점','최소압 조합','Rz','전면식 최소','접촉률 (%)','전체 최대압'],floors)+
 note('Rz와 접촉률은 해당 지점의 최저 전면 압력 조합에서 구했습니다. 전체 최대압은 지점별 100개 조합의 포괄값입니다. 하단 절점 기둥 자중과 기초 자중을 한 번씩 더하고 기초 두께에 의한 전단 모멘트를 포함했습니다.')+
 note('선형 전면 접촉식에 음압이 생기면 압축만 전달하는 영역을 구해 힘과 모멘트를 다시 적분합니다. 최대 하중 잔차 '+Math.max(f.direct.maxForceResidual,f.sway.maxForceResidual).toExponential(2)+' kN, 모멘트 잔차 '+Math.max(f.direct.maxMomentResidual,f.sway.maxMomentResidual).toExponential(2)+' kN·m입니다.')+
 header(16,'기초 폭의 민감도','사용자 모델 변경 없음')+
 table(['기둥 위치','X 폭 (mm)','Y 길이 (mm)','확인 수','최저 압력','최소 이격 (mm)'],
  [f.sensitivity,f.shifted].filter(Boolean).map(b=>[b.offset?'양축 ±10 mm':'기초 중심',mm(b.B),mm(b.L),b.count,fixed(b.minFull,5),mm(b.gap)]))+
 note('두께와 Y 길이를 두고 X 폭을 25 mm씩 바꿔 두 해석에서 전면 압축이 유지되는 첫 치수를 찾았습니다. 위치 변동은 상부 반력에만 적용하는 시험 가정입니다. 기초판 자중은 바뀐 치수로 다시 계산했습니다.')+
 note('폭 변경만으로 철근 분포와 주근 간섭이 해결되지는 않습니다. 이 표의 치수는 배근·정착·펀칭전단·시공 공차와 지반 확인을 거친 채택안이 아닙니다.')+unit();
}

function footingAppendix(r){
 const b=footingRecord(r),w=r.foundation.witness;
 const n=w.options.find(x=>x.name==='nominal').results;
 return header('16.1','기초 단면과 배근 변경 시험','N002 · '+label35(w))+
 note('이 지점의 같은 반력을 유지하고 기초판의 치수와 배근만 변경했습니다. 원판에 대한 상부 축력·전단력·모멘트를 그대로 사용하고 치수에 맞게 기초 자중과 모멘트 팔을 다시 계산합니다.')+
 table(['안','치수 B × L × h (mm)','위치 X / Y (mm)','최소압 직접','최소압 확대','미충족 수 직접 / 확대'],
  w.options.slice(0,6).map((o,i)=>[i===0?'원안':i<=2?'폭만 변경':i===3?'배근 변경':'치수 변동',
   [o.W,o.L,o.H].join(' × '),o.x+' / '+o.y,fixed(o.results.direct.minFull,6),
   fixed(o.results.sway.minFull,6),o.results.direct.incomplete+' / '+o.results.sway.incomplete]))+
 note('폭만 바꾼 두 안은 기존 등간격 배근의 중앙대 분포가 미충족입니다. 원안의 부분 접촉과 아래 10개 수치 기준은 별도입니다. 합력 위치 비교에 지반 안정계수 판정은 포함되지 않습니다.')+
 header('16.2','3,765 × 3,175 × 593 mm 시험 배근','중앙대 자동 분포')+
 table(['구분','B방향 입력 간격','L방향 입력 간격','명목 수량 B / L','L 중앙대 수량'],[
  ['상부 D16','141.5 mm','220 mm','22 / 24','22개'],
  ['하부 D13','95 mm','110 mm','32 / 48','44개']])+
 note('피복 90 mm, 기둥 매입 400 mm. 명목 배근의 실제 철근 간격은 중앙대 분포에 따라 달라집니다. 치수 변경 후 생성한 하부 L 철근은 47개 또는 48개입니다.')+
 table(['검토비','N002 직접','N002 확대','3,765 세 조건¹','3,890 모서리²'],
  n.direct.checks.map((v,i)=>[foundationItems[v.key],fixed(v.ratio,7),fixed(n.sway.checks[i].ratio,7),b.maxRatios[i],b.corners.maxRatios[i]]))+
 note('¹ 명목 치수와 최소 압력, 최소 연장 여유 조건에서 1차·직접 2차·확대법으로 각각 6개소와 100개 조합을 검산한 '+fmt(b.checks)+'개 수치 항목의 저장 기록입니다. 위 지점은 이 계산서 생성 시 별도로 검산합니다.')+
 note('² 16.4절의 3,890 mm안은 32개 모서리 × 3가지 해석 × 100조합 × 6개소에서 10항목씩 '+fmt(b.corners.checks)+'회 검산한 최대비입니다. 압력 범위는 '+fmt(b.corners.minimumKPa,6)+' ~ '+fmt(b.corners.maximumKPa,6)+' kPa입니다. 모서리 사이의 연속 최댓값은 확인하지 않았습니다.')+
 note('3,765 mm안은 위치 양축 ±10 mm와 치수 ±5 mm의 모서리 '+fmt(b.pressureCases)+'건에서 최소 압력 '+b.minTrialKPa+' kPa, 최소 이격 '+b.minSpacingMm+' mm입니다. 배치 '+b.layouts+'건에서 중앙대 분포비는 최대 '+b.maxDistribution+'입니다. 시험 치수를 현장 허용오차로 채택할 수 없습니다.',true)+
 note('비교한 3,775 × 3,178 × 585 mm 안은 해당 범위에서 전면 접촉 상실 '+b.previous.lossOfContact+'건과 철근 간섭 '+b.previous.interference+'건이 있었습니다. 원본과 시험안 모두 별도 지반 검토가 필요합니다.');
}

function bandAppendix(r){
 const w=r.foundation.witness,q=w.options.find(o=>o.name==='balance'),data=q.split;
 const v=data.bottom.governing,b=footingRecord(r),z=b.balance;
 const corner=w.options.find(o=>o.name==='balanceContact'),x=corner.results.sway;
 const pair=(a,d=4)=>[a.top,a.bottom].map(f=>fmt(f.maxSide,d)).join(' / ');
 const options=w.options.filter(o=>o.split);
 const pitch=f=>fmt(f.pitchMin,2)+' ~ '+fmt(f.pitchMax,2);
 return header('16.3','중앙대와 양쪽 외측 철근량','치수 ±5 mm · 위치 ±10 mm')+
 note('L방향 상·하부 각각에 전체 최소량 0.002Bh를 가정했습니다. 중앙대에 2L/(B+L)을, 나머지는 좌우 폭에 비례해 배분한 추가 민감도입니다. 이 항목으로 기준 적합성을 확정하지 않습니다.')+
 table(['시험안 B × L × h (mm)','중앙대 분포 최대비','외측 한쪽 최대비 상 / 하','최소압¹ (kPa)','이격¹ (mm)'],
  options.map((o,i)=>{
   const p=[b,b.band,z][i];
   return [[o.W,o.L,o.H].join(' × '),p.maxDistribution,pair(o.split,5),p.minTrialKPa,p.minSpacingMm];
  }))+
 note('¹ 시험안마다 치수와 위치의 모서리 조합 57,600건을 별도 검산한 기록입니다. 외측은 좌우 편심으로 정한 242종에서 고정·재배치 각 1회, 면별 484회를 대조한 최댓값입니다.')+
 header('16.4','3,890 × 3,170 × 585 mm 시험 배근','단위 mm · 채택 보류')+
 bandPlot(data)+
 note('기둥 '+data.columnWidth+' × '+data.columnDepth+', 피복 '+data.cover+'. 회색은 B방향, 청록색은 L방향 중앙대, 주황색은 L방향 외측입니다. L방향 공칭 배치 간격은 상부 '+pitch(data.top)+', 하부 '+pitch(data.bottom)+'입니다.')+
 table(['검토비','정착','분포','두께','간격','전달','뚫림','휨','전단','철근','합력'],[
  ['N002 확대',...q.results.sway.checks.map(c=>fixed(c.ratio,4))],
  ['별도 검산²',...z.maxRatios.map(r=>fixed(r,4))]])+
 note('² 세 가지 치수·위치에서 1차·직접·확대 54,000항목의 최대입니다. N002는 '+label35(w)+'에서 명목 치수로 검산한 값입니다. 합력은 위치만 비교했습니다.')+
 header('16.5','최소 전면 접촉압 검산','N002 · 확대법')+
 table(['B × L × h (mm)','위치 X / Y','N (kN)','Mx (kN·m)','My (kN·m)','최소 / 최대 (kPa)'],
  [[[corner.W,corner.L,corner.H].join(' × '),corner.x+' / '+corner.y,fixed(x.N,5),fixed(x.Mx,5),fixed(x.My,5),
    fixed(x.minFull,6)+' / '+fixed(x.maxPressure,5)]])+
 note('전면 압축 가정에서 q = (N ± 6|Mx|/L ± 6|My|/B)/(BL)입니다. B, L은 m 단위이며, 최대압은 같은 조합과 같은 치수에서의 값입니다.')+
 note('외측 최대비 조건은 '+v.B+' × '+v.L+' × '+v.H+' mm, X 편심 '+v.x+' mm입니다. 하부 한쪽 소요량 '+fmt(v.demand,2)+' / 제공량 '+fmt(v.available,2)+' mm²입니다. 최소 배근 여유가 '+fmt(z.clearFixedMm,3)+' mm로 작아 시공성·지반 확인이 필요합니다.',true);
}

const metrics=(labels,rows)=>table(labels,rows).replace('<thead>','<colgroup><col style="width:48%"><col><col></colgroup><thead>');
function advanced(d){
 const {summary:t,geometryTrial:g}=d;
 const pairs=spec=>spec.map(([k,name])=>[name,...['direct','sway'].map(m=>fmt(t[m][k],6))]);
 return header(17,'내부 위치와 동시 단면력','기둥 및 보')+
 metrics(['항목','직접 2차','확대법'],pairs([
  ['points','모든 평가 횟수 (중복 포함)'],['intervals','최대 초과 위치 검토 수'],
  ['intervalIssues','초과 위치의 단면·공통 전단·비틀림 미충족'],
  ['maxCutSection','초과 위치의 최대 단면비'],['maxSection','평가 위치의 최대 단면비'],
  ['maxBeamShear','보 전단 최대비'],['maxBeamTorsion','보 비틀림 생략 최대비'],
  ['maxColumnShear','기둥 전단 최대비'],['maxColumnPitch','기둥 외곽 후프 간격 최대비'],
  ['maxColumnTorsion','기둥 비틀림 생략 최대비'],['elasticIssues','평가한 탄성력의 미충족 부재·조합 수']
 ]))+
 note('초과점 중 평형해가 여럿인 '+fmt(t.direct.multipleCuts)+' / '+fmt(t.sway.multipleCuts)+'곳에서 확인한 최소 내력을 적용했습니다. 초기 평형 오차 보정은 '+fmt(t.direct.recoveredCuts)+' / '+fmt(t.sway.recoveredCuts)+'곳입니다. 기둥 탄성 전단은 외곽 후프 2가닥과 Vc = 0을 가정했습니다.')+
 table(['구분','조합','부재','위치 (m)','N','My','Mz','단면비'],['direct','sway'].map(h=>{
  const v=t[h].at;return [mode[h],label35(v),v.memberId,fixed(v.x),fixed(v.N),fixed(v.My,6),fixed(v.Mz,6),fixed(v.section,6)];
 }))+
 header(18,'기둥 중간 극값과 추가 민감도','별도 확인')+
 metrics(['항목','직접 경로¹','확대 경로²'],pairs([
  ['axisInterior','단부를 넘는 내부 축별 극값'],['vectorInterior','단부를 넘는 내부 합성 극값'],
  ['maxGain','최대 내부 증가량 (kN·m)'],['maxWeightSection','자중 분포 보정 양단 최대 단면비'],
  ['mcOver','Mc가 1차 큰 단부값의 1.4배를 초과'],['mcOverByMinimum','이 중 최소편심 지배'],
  ['cornerTests','두 방향 부호 조합 민감도 시험 수'],['maxCorner','가정한 부호 조합 최대 단면비']
 ]))+
 note('각 경로의 양단력과 일정 축력을 사용해 국부 전단변형을 고려한 기둥 내부 극값을 계산합니다. 양단에서 기둥 자중의 절반을 가감하는 검토는 별도 민감도입니다.')+
 note('¹ Mc는 횡구속 가정의 1차 단부력으로 계산했습니다. ² 확대 경로는 전달된 축력과 단부력으로 Mc를 다시 평가했습니다. 두 축의 Mc에 ± 부호를 조합한 검토는 가상 민감도이며 실제 동시 단면력이나 전 구간 내력의 증명이 아닙니다.',true)+
 note('시험 횡보강 형상 상태  '+g.status+'   /   상세 식별값  '+g.scheduleHash.slice(0,20));
}
function detailing(d){
 const {summary:t,geometryTrial:g}=d;
 const pairs=spec=>spec.map(([k,name])=>[name,...['direct','sway'].map(m=>fmt(t[m][k],6))]);
 return header(19,'내진 횡보강과 접합부','KDS 14 20 80')+
 keyValues([
  ['원본 경계 침범',g.sourceCrossings+'면','부재 후프의 접합부 패널 침범'],
  ['시험 배치 형상',g.status,'원본 미적용, 공칭 치수만 확인'],
  ['보 단부',g.verifiedFaces+' / 42','첫 후프와 연속 배근의 위치'],
  ['기둥 및 접합부',g.verifiedColumns+' / 18, '+g.verifiedJoints+' / 18','교차타이 배치와 간섭'],
  ['이격 하한',mm(g.minBeamClearance)+' mm','패널 횡보강과 보 주근 사이']
 ])+note('원래 배치와 순경간 기준의 시험 배근을 분리했습니다. 교차타이의 기여는 원본 설계에 반영하지 않습니다. 계산상 이격과 현장 설치 가능성은 서로 다른 검토입니다.',true)+
 metrics(['검토 항목','직접 2차','확대법'],pairs([
  ['perimeterOver','외곽 2가닥의 예상강도 전단 초과 수'],['perimeterMax','외곽 2가닥 최대 검토비'],
  ['trialCount','시험 횡보강 검토 부재·조합'],['trialMissing','시험 횡보강 미계산 수'],['trialOver','시험 횡보강 초과 수'],
  ['trialMax','시험 횡보강과 비틀림 여유 최대비'],['jointCases','접합부 방향·조합 수'],
  ['jointRelation','보·기둥 강도관계 최대비'],['panelBound','패널 전단 상한비'],
  ['jointBoundOpen','충분조건을 만족하지 못한 접합부 방향·조합']
 ]))+
 note('보와 기둥의 양방향 예상 휨강도에 따른 전단력과 탄성 요구량 중 큰 값을 사용합니다. 패널은 측면 철근 전부의 인장력과 불리한 기둥 전단을 합한 상한을 비교합니다. 상한 초과만으로 실제 부호별 평형을 확정할 수 없습니다.')+
 header(20,'결정이 남은 항목','설계·제작 전용 금지')+
 keyValues([
  ['해석 방법','횡구속과 유효길이','지지조건과 1.4배 위치 판정의 적용성 확인'],
  ['접합부','실제 부호별 작용','슬래브의 휨강도 참여, 재료 등급과 내진 인증'],
  ['배근','시공 공차와 설치 순서','후프 형상, 주근과의 이격, 비틀림 상세'],
  ['지반','6개 지점 각각','사용하중·침하·지내력의 독립 자료 확인']
 ])+note('이 계산서에는 시험안 채택이나 제작 승인이 포함되어 있지 않습니다. 후속 검토에서 원본 식별값과 조합·부재·축·위치를 함께 대조하십시오.');
}

export function report35(r,d=null){
 bind35(r,d);
 const five=five35(r);
 const bodies=[front(r,d,five),stability(r,five),lengths(r,five),locations(r),...ends(r),actions(r,d),base(r)];
 if(r.trial==='R35')bodies.push(footingAppendix(r),bandAppendix(r));
 if(d)bodies.push(advanced(d),detailing(d));
 return {ok:true,template:DANB_TEMPLATE,title:'3층 RC 횡구속 검토 · '+names35[r.trial],
  sourceHash:r.sourceHash,pages:framePages(bodies,r.sourceHash),designTransferAllowed:false,
  engineeringQualification:'NOT_ESTABLISHED',fabricationApproved:false};
}
