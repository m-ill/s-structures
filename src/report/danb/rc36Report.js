import {DANB_TEMPLATE,cover,framePages,header,keyValues,note,table} from './reportKit.js';
import {frameDiagram36,cageDiagram36,shearDiagram36} from './rc36Diagrams.js';
import {witness36} from './rc36Figure.js';
import {example36} from '../../ui/rc36/example.js';

const round=(x,p=4)=>Number(x.toFixed(p));
const models=['R35','R36'];
const label=['기준 상세안','R35','R36'];
const dataKeys=['detail',...models];
const pair=f=>models.map(f);
const name=k=>k==='direct'?'직접 2차':'횡이동 확대';
const both=(s,fn)=>fn(s.direct)+' / '+fn(s.sway);
const dims=(d,id)=>d[id].B+' × '+d[id].H;

function front(r){
 const d=r.paired.direct,t=r.ties36.d13;
 return cover({title:'3층 RC 골조 검산',badge:'검토 전용',project:'S-Structures · R36',key:'범위',value:'공개 예제 · 미채택',
  big:[['기준 내부 초과',d.detail.cases,'건','18개 조합, 702쌍'],['R36 내부 초과',d.R36.cases,'건','직접해 동일 위치']],
  sub:[['직접 단부 5%',r.R36.methods.direct.five,'건'],['확대 단부 5%',r.R36.methods.sway.five,'건'],
   ['D13 전단 초과',t.reserveNG,'건'],['구속 확인 필요',t.confinementWithCtOnly,'패널']]})+
  header(1,'설계 판단','100개 조합 · 직접해 / 확대법')+
  table(['골조','기둥 단부 5%','전체 단부 1.4배','내부 초과 구간','기초 부분 접촉'],
   pair(k=>{const m=r[k].methods;return [k,both(m,q=>q.five),both(m,q=>q.ends),both(m,q=>q.intervals),both(m,q=>q.partial)];}))+
  note('기둥 18개, 보 21개, 기초 6개. 기둥의 단부 증가율과 모든 부재의 내부 구간을 별도로 검토했다. 모델별 기둥 단부 7,200개와 전체 단부 15,600개가 대상이다.')+
  note('R36은 단부 5% 초과가 직접해에서 사라졌으나 내부 초과가 8건 늘었다. 8쪽의 ALT3는 692건 중 4건을 줄였지만 접합부 간섭과 기초 부분 접촉으로 채택을 보류했다.',true)+
  header(2,'보 단면 변경','R36 · 폭 × 높이 (mm)')+
  table(['층','X 외측 0','X 중앙','X 외측 2','Y 공통'],[1,2,3].map(i=>[i,
   ...[0,1,2].map(j=>dims(r.dimensions,'BX'+i+j)),dims(r.dimensions,'BY'+i+'00')]))+
  note('기둥 675 × 675 mm, 콘크리트 40 MPa. 양쪽 X보의 슬래브 아래 단면적을 같게 두고 자중과 지진력을 다시 만들었다. 양쪽 단면 2차모멘트는 다를 수 있다.')+
  header(3,'입력과 제한','KDS 14 20 20 · 4.4')+
  keyValues([['골조','강체 바닥판 · 고정 기초','기둥 0.70 Ig, 보 0.35 Ig, 기둥 8분할'],
   ['조합','18 + 16 + 42 + 24','기본, 편심, 추가, 추가 편심 순'],
   ['판정','상세 검토 필요','배근 제작, 지반 승인 및 자동 반영 보류']])+frameDiagram36()+
  note('왼쪽은 Y방향 입면, 오른쪽은 1층 보 평면이다. 부재 중심선 치수이며 기둥·보의 폭은 도식으로 표시했다.');
}

function stability(r){
 const s=r.restraints;
 return header(4,'횡구속과 장주 판정','KDS 14 20 20 · 4.4.1, 4.4.5~7')+
  note('같은 조합·기둥·축·물리 단부에서 |M₂|와 1.05 |M₁|을 비교했다. 1차 값이 0에 가까운 경우도 절대 초과량으로 판정했다. 기둥 내부의 분할점은 물리 단부에서 제외했다.')+
  table(['모델','Q 산출','Q 미정','Q 최댓값','무여기','직접 최대비','확대 최대비'],
   pair(k=>{const q=r[k].stability,m=r[k].methods;return [k,q.qAvailable,q.qUnavailable,round(q.qMax,6),
    q.unexcited,round(m.direct.worst,6),round(m.sway.worst,6)];}))+
  note('Q = ΣPu Δ₀ / (Vu ℓc). 층전단력 Vu가 0인 방향은 Q 미정이다. 최대비는 비율을 계산할 수 있는 단부의 값이다. 무여기는 해당 층·방향의 횡이동 성분이 계산상 미소한 경우다.')+
  header(5,'R35의 층별 5% 초과','층·방향별 기둥 단부 1,200개')+
  table(['층','방향','Q 미정','무여기','직접','확대','k 상향 시 확대'],
   r.stories.map(q=>[q.story,q.direction,q.qUnavailable,q.unexcited,q.directFive,q.swayFive,q.trialFive]))+
  note('R35의 무여기 조건에서도 직접해 기둥축 '+s.unexcitedRootExceeds+'개에 1차 모멘트 영점 부근 초과가 남았다. 직접해와 확대법이 함께 5%를 넘은 단부는 '+s.commonFive+'개다.')+
  header(6,'유효길이의 영향','k ℓu / r')+
  table(['모델','k 범위','세장비 범위','비횡구속 장주축','구속 가정 단주축'],
   [s,r.trialDesign].map((g,i)=>[models[i],round(g.kMin,3)+' ~ '+round(g.kMax,3),
    round(g.slendernessMin,2)+' ~ '+round(g.slendernessMax,2),g.longSway,r[models[i]].stability.shortBraced]))+
  note('비횡구속은 22, 횡구속을 가정한 k = 1 경로는 min(40, 34 − 12 M₁/M₂)와 비교했다. 여기서 M₁/M₂는 단부 모멘트의 부호 있는 작은 값과 큰 값의 비다.')+
  note('R35의 가정 k를 동시 안정 한계에 맞춰 키운 민감도에서 확대법 5% 초과 '+s.trialFive+'건, 보 단부 1.4배 초과 '+s.trialEnds14+'건이 나타났다. 유효길이와 횡구속은 미확정이다.',true)+
  header(0,'직접해 5% 초과 단부 8개','R35 · 우발편심 0 · kN·m')+
  table(['조합','기둥','국부 축','단부','1차','직접 2차','증가율 (%)'],
   r.endExample.map(v=>[v.comboId,v.memberId,v.axis,v.end,v.first,v.second,round((v.ratio-1)*100,3)]))+
  note('8개 모두 해당 방향의 층전단력이 0이고, 고정 상태와 횡이동에 따른 단부 모멘트의 부호가 반대다. 작은 분모로 생기는 초과도 남겼다.');
}

function positions(r){
 const d=r.paired.direct,w=r.witness;
 return header(7,'내부 초과 구간 전수 비교','기본 강도조합 18개 · 직접 2차')+
  table(['모델','부재·조합','기둥 / 보','축','구간','순경간 포함','합성도 초과'],
   dataKeys.map((k,i)=>{const q=d[k];return [label[i],q.cases,q.columns+' / '+(q.cases-q.columns),q.axes,q.intervals,q.spanCases,q.vectorCases];}))+
  note('같은 부재와 조합에서 여러 축과 구간이 겹쳐도 1건으로 센다. 모든 초과 구간에 해당 축의 1차 영점이 있다. 합성은 √(My² + Mz²)를 비교한 민감도이며 축별 판정을 바꾸지 않는다.')+
  header(8,'시작 절점과 좌표를 고정한 대조','겹침 길이 > 0')+
  table(['변경안','겹치는 쌍','순경간 양쪽','기준점 재초과','역방향 재초과','양쪽 최대점 누락'],
   [d.to35,d.to36].map((v,i)=>[models[i],v.shared,v.bothClear,v.fromDetail,v.fromTrial,v.missed]))+
  note('각 안에서 가장 큰 초과량이 생긴 한 점을 반대편 안에서 재검사했다. 두 방향 모두 이 점을 검사해도 실제 공통 구간을 놓치는 쌍이 마지막 열이다.')+
  header(9,'첫 번째 초과 구간 확대도',w.combo+' · '+w.member+' · '+w.axis)+witness36(w)+
  table(['모델','구간 시작 (mm)','초과 최대점 (mm)','구간 끝 (mm)','둘째 구간 최대점 (mm)'],
   w.cells.map(([a,b],i)=>[label[i],round(a.start,3),round(a.x,3),round(a.end,3),round(b.x,3)]))+
  note('선 위의 흰 점은 첫 구간 안의 최대 초과점이다. 이 부재에서 가장 큰 초과량은 둘째 구간에 있다. 두 모델의 둘째 구간이 서로 떨어져 있어도 첫 구간 일부는 겹친다.',true)+
  header(0,'구간을 찾는 방법','길이 m · 모멘트 kN·m')+
  keyValues([['판정식','|M₂| − 1.4 |M₁| > ε','ε = 10⁻⁹ (1 + max(|M₁|, |M₂|))'],
   ['기둥','분할점 사이에서 선형','단부와 같은 부호 체계로 복원'],
   ['보','등분포하중을 포함한 2차식','구간 안의 영점, 극점과 경계 확인'],
   ['겹침','같은 축의 열린구간 교집합','한 점만 닿으면 길이는 0']])+
  note('구간 CSV에는 원모델 식별값, 하중조합, 부재, 축과 물리 좌표를 함께 기록한다. 합성모멘트 비교에는 축별 결과를 대체할 수 있는 적합 판정을 부여하지 않았다.');
}

function cage(r){
 const t=r.ties36,p=t.d13.panelConfinement;
 return header(10,'연결철근 양단과 주근 접촉','KDS 14 20 50, 52, 80')+
  note('D13 폐쇄후프와 연결철근 6개, D19 주근 16개, 피복 40 mm를 가정했다. 연속된 두 단에서 135° 갈고리 쪽을 바꾸고 양쪽 주근에 실제로 접하는지 검사했다. 방향은 국부 좌표 기준이다.')+
  table(['표식','방향','첫 단 135°','다음 단 135°','중심 이동 (mm)','꼬리 (mm)','내면 반경 (mm)'],
   t.hooks.map(h=>[h.label,h.axis,'B'+h.bars[h.angles.indexOf(135)],'B'+h.bars[h.angles.indexOf(90)],h.offset,h.tailMm,h.radiusMm]))+
  note('한 연결철근은 135°와 90° 양단을 갖는다. R36은 '+t.d13.levels.toLocaleString('ko-KR')+'단, 접촉 검사 '+t.d13.hookContacts.toLocaleString('ko-KR')+'점이다. 기둥 주근은 최대 '+round(t.changes.maxMainShiftMm,3)+' mm 이동하고 보 주근의 정착단이 '+t.changes.beamShorteningMm+' mm 짧아진 형상으로 재검사했다.')+
  header(11,'평행 철근과 교차부 검토','기둥 18 · 패널 18 · 경계 30')+
  table(['모델','층별 기둥 단수','기둥 최대 간격','최소 간섭 여유','평행부 하한','횡철근 질량'],
   [r.ties35,r.ties36].map((q,i)=>[models[i],q.counts.join(' / '),round(q.d13.pitchMm,3)+' mm',
    round(q.d13.minGapMm,3)+' mm',round(q.aggregate.parallelLowerMm,3)+' mm',round(q.d13.massKg/1000,3)+' t']))+
  note('표는 구간 내부 하한이다. 기둥·패널 경계까지 포함하면 R36의 최솟값은 26.695 mm로 20 mm 골재의 비교치 26.667 mm와 매우 가깝다. 배치 오차와 교차부의 실제 다짐·유동을 확인해야 한다.')+
  header(12,'접합부 횡구속 철근량','R36 · 패널 실제 최대 간격 '+p.maxPitchMm+' mm')+
  table(['방향별 연결철근','가정 면적 (mm²)','한계 간격 (mm)','최대 소요 / 제공량','미충족 패널'],
   p.scenarios.map(q=>[q.crossTieLegs+'가닥',q.areaMm2,round(q.limitMm,3),round(q.maxRatio),q.panelNG]))+
  note('표의 철근량비는 간격비와 구분한다. 연결철근을 제외하면 18개 패널 모두 부족하다. 한 방향에 1가닥 이상을 인정한 값은 해당 정착과 구속 자격을 인정할 때만 성립한다. 형상 검사는 실제 고정 성능이나 재료 성적을 입증하지 않는다.',true)+
  cageDiagram36(t)+note('C201의 주근 중심과 연결 관계. 굽힘과 갈고리는 생략한 개념도이며 제작용 상세도가 아니다.');
}

function shear(r){
 const t=r.ties36.d13;
 const data=[r.ties35,r.ties36];
 return header(13,'기둥 전단과 비틀림','KDS 14 20 22, 80 · R36')+
  note('콘크리트 전단기여 Vc = 0. 외곽 D13 후프의 양쪽 단면적 Av = 253.4 mm²만 사용했다. 연결철근 전단 반영은 0가닥이다. 탄성해석과 예상 휨강도에 따른 전단력 중 큰 값을 쓴다.')+
  table(['모델','지배 기둥','탄성 (kN)','소요 Ve (kN)','d (mm)','φVs (kN)','공제 후 (kN)'],
   data.map((s,i)=>{const g=s.governing;return [models[i],g.member+' '+g.axis,...[g.analysisKN,g.veKN,g.dMm,g.capacityKN,g.remainingKN].map(x=>round(x,3))];}))+
  note('표는 비틀림용 철근 면적을 먼저 뺀 검토비의 지배점이다. φ = 0.75, fyt = 500 MPa, Vs = Av fyt d / s. 가닥당 비틀림용 면적은 R35와 R36에서 각각 '+
   data.map(q=>round(q.governing.reserveAtMm2,4)).join(', ')+' mm²이다.')+
  header(14,'가닥 수와 간격의 영향','각 행 7,200회')+
  table(['모델','간격 (mm)','가정 가닥','최대 전단비','공제 후 최대','전단 초과','공제 후 초과'],
   data.flatMap((q,i)=>q.variants.filter(v=>['70x4','72x4','D13','D13+2','D13+5'].includes(v.id)).map(v=>
    [models[i],round(v.pitchMm,3),v.legs,round(v.maxShear,5),round(v.maxReserve,5),v.shearNG,v.reserveNG])))+
  note('위의 70·72 mm 두 행은 D10을 4가닥으로 인정할 경우의 비교다. 나머지는 D13 2가닥이다. 간격 증가는 전단 계산만 바꾼 민감도 시험이다.')+
  header(15,'2층 C201·C211 대안','단부 교대 배치 재검토')+
  note('R36의 기본 38단에서 두 기둥만 39단으로 늘린 뒤 위층의 갈고리 방향을 뒤집고 후프 폐쇄 단차를 15.2 mm로 조정한 추가 시험안이다. 주근 위치와 경계 간섭도 다시 확인했다.')+
  note('39단의 공제 후 최대비는 공칭 0.8974, 5 mm 가산 시 0.9776 미만이다. 가산 시에는 18기둥 모두 외곽 두 가닥만으로 횡구속량이 부족하다. 38단의 '+round(t.maxReserve,5)+'와 별도로 보존하며 시공 허용오차를 승인하지 않는다.',true)+
  shearDiagram36()+note('가로축은 비틀림 선공제 후 전단 검토비다. 39단의 교대 방향 변경은 N201·N211, C301·C311, N301·N311까지 이어진다.');
}

function strength(r){
 const counts=[['columns','기둥 양단'],['beams','보 단면·전단'],['intervals','내부 최대점'],['original','기준 최대점']];
 return header(16,'동시 단면력과 강도','R36 · D13 후프 적용, D19 주근 위치 재적합')+
  table(['검토 위치','해석','검사수','최대 검토비','강도 초과','위치 1.4배 초과'],
   counts.flatMap(([id,n])=>['direct','sway'].map(k=>{
    const v=r.strength[k][id];
    return [n,name(k),v.n,round(v.max,6),v.ng,id==='columns'||id==='beams'?'별도 집계':v.over14];
   })))+
  note('기둥은 양단을 한 쌍으로, 보는 조합·부재별로 센다. 보는 휨, 전단 및 비틀림 기준값을 포함한다. 내부 최대점과 기준 최대점은 같은 단면에서 축력과 양축 휨을 동시에 대입한 결과다.')+
  note('기준 692점 중 변경 후 같은 점에서 직접해 '+r.strength.direct.original.over14+'개가 다시 1.4배를 초과했다. 다른 점을 포함한 구간 전체의 초과는 사라지지 않았다. 강도 검토를 1.4배 제한의 면제로 쓰지 않는다.',true)+
  header(17,'기초 접촉 재검토','고정단 반력 · 각 방법 600건')+
  table(['모델','해석','부분 접촉','전면 가정 최저 (kPa)','시험 폭 (m)','10 mm 편차 (m)'],
   models.flatMap(k=>['direct','sway'].map(m=>[k,name(m),r[k].methods[m].partial,
    round(r[k].methods[m].minFull),r[k].centeredWidth,r[k].adverseWidth])))+
  note('기초 3.178 m 정방형, 두께 0.585 m가 기준이다. 전면 가정의 음수는 접촉 손실 신호다. 무인장 접촉을 다시 풀고 X 폭만 25 mm씩 늘린 두 방법 공통 시험 폭을 표시했다.')+
  note('시험 폭은 지내력과 침하, 편심, 펀칭 및 변경 기초의 철근 상세를 모두 확인한 치수가 아니다. 6개 지점의 독립 지반 근거가 없어 지반 확인을 보류한다.',true)+
  header(0,'원기초의 무인장 접촉','강도조합 반력 · 사용하중과 구분')+
  table(['모델','경로','최소 접촉 면적비 (%)','최대 압력 (kPa)'],
   models.flatMap(k=>['direct','sway'].map(m=>{const v=r[k].methods[m];
    return [k,name(m),round(v.minAreaRatio*100,3),round(v.maxPressure,3)];})))+
  keyValues([['R35 지배','N012 · MIN-EY-N','편심 +5%, 전면 가정 최저 압력'],
   ['R36 지배','N002 · MIN-EY-N','편심 −5%, 전면 가정 최저 압력'],
   ['모델 한계','기초면 인장 저항 제외','지반 스프링과 구조물의 상호작용 미반영']])+
  note('최대 압력과 최소 접촉 면적비는 각각 불리한 값을 따로 산출했다. 두 값이 한 조합의 한 지점에서 함께 생긴다고 가정하지 않는다.');
}

function limits(r){
 const s=r.offset,a=s.sample;
 return header(18,'편심 중간값에서의 민감도','R36 · 설계 조합 수와 별도')+
  note('지진력 조합 20개에 대해 두 방향의 편심 한계 사이에서 탄성 1차 모멘트의 부호가 바뀌는 지점을 찾았다. 2차 응답은 하중을 옮긴 뒤 매번 다시 계산했다.')+
  table(['표적','조합','단부','5% 초과','1.4배 초과','최대 |M₂| (kN·m)'],
   [s.zero,s.rounded].map((q,i)=>[i?'1 mm 반올림':'1차 영점',q.combinations,q.targets,q.five,q.over14,q.maxAbs]))+
  keyValues([['검산 위치',a.combo+' · '+a.member,a.axis+'축 '+a.end+'단, 편심 '+a.offsetMM+' mm'],
   ['모멘트',a.firstKNm+' → '+a.secondKNm+' kN·m','1차와 직접 2차, 동일 단부'],
   ['분모','절대 초과량으로 계산','1차 모멘트가 0이면 비율 미정']])+
  note('영점 주변을 의도적으로 선택했다. 이 결과의 초과 비율은 실제 발생 확률이 아니다. 기준 100개 조합과 합치지 않는다.',true)+
  header(19,'독립 해석 대조','OpenSees · SciPy')+
  table(['확인 범위','건수','대조 대상'],[
   ['기준 상세안과 R35','3,728구간','성분과 합성, 위치와 경계'],
   ['R36','1,886구간','같은 좌표, 기본 18조합'],
   ['R36 편심 중간값','400표적','5% 및 1.4배 초과 위치']
  ])+
  note('기본 18조합의 집중자중 해석에서 최대 경계 차이는 0.0055 mm 이내였다. R35 분포자중 합성 초과는 18조합에서 같고 100조합에서는 2쌍 늘었다. 해석 일치만으로 설계를 승인하지 않는다.')+
  header(20,'검토 이력','검토용 입력 식별값 앞 16자리')+
  keyValues(Object.entries(r.sourceHash).map(([key,v],i)=>[[...label,'R36 D13'][i],v.slice(0,16),'전체 값은 검산 JSON 참조']))+
  note('부지 하중, 슬래브 기여, 고정 조건과 유효길이, 내진 재료 성적, 연결철근의 실제 정착과 구속, 지반 근거를 확인하기 전에는 설계·제작에 사용하지 않는다.')+
  header(0,'별도로 검토한 대칭안 R36S','수치 비교만 유지')+
  keyValues([['단부 검토','두 방법 5% 초과 0건','직접 2차 내부 초과는 기본 692건 유지'],
   ['X방향 보','폭 390 mm, 피복 117 mm','기존과 다른 배근이 필요해 채택 보류'],
   ['상세','접합부 18곳 미충족','보면 16곳, 배근표 8건 미충족'],
   ['자중 분포','경계 위치 오차','8분할 0.0996 → 64분할 0.0016 mm']])+
  note('대칭안은 횡구속 증명이나 원안 승인에 쓰지 않는다. 위 편심 시험의 대상은 R36이며, 4~6쪽의 D13 후프를 대칭안에 적용하지 않았다.',true);
}

function alternatives(r){
 const models=Object.entries(r.alternatives),t=r.alternatives.ALT3;
 const row=([k,q])=>[k,both(q.basis,v=>v.component.to),both(q.all,v=>v.component.to),
  both(q.all,v=>v.five),both(q.all,v=>v.ends),both(q.partial,v=>v)];
 return header(21,'보 단면 변경과 재해석','기존 R35 기준 · 직접해 / 확대법')+
  table(['시험안','기본 18조합','전체 100조건','기둥 단부 5%','전체 단부 1.4배','기초 부분 접촉'],
   [['R35','692 / 474','3868 / 2824','8 / 50','0 / 0','8 / 8'],...models.map(row)])+
  note('앞 두 열은 부재·조합별 1.4배 초과 건수다. ALT3를 R35와 비교하면 기본 직접 4건, 전체 직접 24건과 확대 80건이 줄었다. 각 경로의 결과를 더하지 않는다.')+
  header(22,'ALT3의 단면과 초과 위치','보 폭 × 춤 (mm) · 675 mm 기둥 유지')+
  table(['모델','X보 1층','2층','3층','Y보 1층','2층','3층'],[
   ['ALT715','BX11 260 × 715','유지','유지','유지','유지','유지'],
   ['ALT2','262 × 650','274 × 835','260 × 810','266 × 630','266 × 665','266 × 680'],
   ['ALT3','261 × 650','271 × 810','264 × 825','260 × 510','260 × 655','264 × 675']])+
  note('ALT715는 BX11만 변경했다. 모든 안에서 보 자중, 층별 지진중량과 가력값을 다시 계산했다. ALT3에서 기본 688건의 조합·부재가 일치해도 같은 축에서 초과 위치가 겹치는 경우는 78건이다.')+
  header(23,'기본 18조합에서 사라진 초과','ALT3 직접해 · 기둥 양단 Mz (kN·m)')+
  table(['조합','기둥','R35 위치','1차 i','1차 j','2차 i','2차 j'],
   t.changes.map(c=>[c.comboId,c.memberId,c.R35.clear?'순경간':'j단 패널',...c.trialMz.map(m=>round(m,5))]))+
  note('두 축을 전 길이에 걸쳐 비교한 결과다. 네 건 중 원래 순경간에 있던 두 건과 접합부 안에 있던 두 건을 구분했다. 합성 모멘트는 별도 진단값이다.')+
  header(24,'설계 판단과 검증 한계','예제 전용 · 설계 미반영')+
  keyValues([
   ['ALT715','확대 단부 14건 초과','N101·N111은 11단으로 기존 짝수단 검토 불가'],
   ['ALT2','1층 보 주근 48쌍 겹침','직접 단부 5% 초과가 8건에서 28건으로 증가'],
   ['ALT3','직선정착 336건·관통 60건 충족','1층 D13 연결철근 간섭과 횡구속 검토 필요'],
   ['ALT3 기초','직접·확대 각 16회 부분 접촉','전면 접촉 폭 '+t.centeredWidth+' m, 10 mm 편차 '+t.adverseWidth+' m'],
   ['독립 검산','OpenSees · SciPy','ALT3 직접 10,130구간, 확대 6,206구간 대조']
  ])+
  header(0,'ALT3의 부재 강도와 배근','기둥 1,800쌍 · 보 2,100쌍 / 경로')+
  table(['방법','기둥 단면 최대','보 단면 최대','보 전단 최대','초과 부재·조건'],[
   ['직접 2차','0.267264','0.863450','0.498498',0],
   ['횡이동 확대','0.268096','0.864516','0.498272',0]])+
  note('ALT2의 1층 주근 겹침은 사라졌으나 ALT3의 기존 상세 검토에서 접합부 12곳과 보 지지면 14개가 미충족이다. 보 주근 정착과 연결철근의 실제 고정은 별도 검토 대상이다.')+
  note('접합부 조립·횡구속과 기초를 승인하지 않았다. 폭은 자중을 갱신한 접촉 민감도 값이다. 원래 692건 중 설계 판정을 변경한 항목은 없다.',true)+
  note(models.map(([tag,x])=>tag+' '+x.sourceHash.slice(0,16)).join('   /   '));
}

export function report36(){
 const r=example36;
 return {ok:true,title:'3층 RC 골조 검산 · R36',template:DANB_TEMPLATE,sourceHash:r.sourceHash.R36,
  pages:framePages([front,stability,positions,cage,shear,strength,limits,alternatives].map(f=>f(r)),r.sourceHash.R36),
  status:'REVIEW_REQUIRED',designTransferAllowed:false,fabricationApproved:false,
  groundVerified:false,engineeringQualification:'NOT_ESTABLISHED'};
}
