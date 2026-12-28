import {DANB_TEMPLATE,cover,framePages,header,keyValues,note,table} from './reportKit.js';
import {plan38,elevation38,clearance38,chart38,framing38,profiles38,foundation38} from './rc38Draw.js';
import {aggregate38} from '../../design/rc31/rc38Aggregate.js';
import {read38} from '../../design/rc31/rc38Packet.js';
import {reference38} from '../../design/rc31/rc38Reference.js';

const f=(n,d=3)=>n.toFixed(d),num=n=>n.toLocaleString('en-US');
const routes=['direct','sway'],label=k=>k==='direct'?'직접 2차':'횡변위 확대';
const grid=(parts,widths=parts.map(()=>1))=>'<div style="display:grid;align-items:center;gap:14px;grid-template-columns:'+
 widths.map(n=>'minmax(0,'+n+'fr)').join(' ')+'">'+parts.map(v=>'<div>'+v+'</div>').join('')+'</div>';
const rows=(o,a,b)=>o.map(([txt,k])=>[txt,num(a[k].count),f(a[k].ratio,5),num(a[k].over),num(b[k].count),f(b[k].ratio,5),num(b[k].over)]);
const ratios=(t,list)=>table(['검토 항목','직접 수','최대비','초과','확대 수','최대비','초과'],rows(list,t.routes.direct,t.routes.sway));

function decision({geometry:g,scope:s,strength:t}){
 const a=s.trial.direct,c=g.cases.length;
 return cover({title:'3층 RC 골조 · 접합부 재배근과 2차 효과',badge:'검토용 · 설계 보류',
  project:'S-Structures  /  RC38',key:'비교안',value:'J37 → C38',
  big:[['골재 간격 충족',c+' / '+c,'곳','G20 · 공칭 치수'],['전 길이 1.4배 초과','692 → '+a.basic.over,'쌍','직접 2차 · 기본 18조합']],
  sub:[['최소 순간격',f(g.main.lower),'mm'],['요구 순간격',f(g.main.required),'mm'],['공칭 여유','+'+f(g.main.margin),'mm'],['지지면 초과',a.all.faceOver,'건'],['기둥선',6,'개']]})+
  header(1,'종합 판정','합성 검증 모델 · 2026.12.28')+
  grid([plan38(),keyValues([
   ['대상','고정 지점 6개, 기둥 18개, 강접 보 21개'],
   ['기둥','800 × 800 mm, 16-D25'],
   ['접합부','외곽 D22, 내부 D10 팔각·마름모 후프'],
   ['재료 가정','콘크리트 40 MPa, 주근 SD400S, 횡철근 SD500S'],
   ['상세','18곳 × 6단, 기둥·기초 포함 '+g.levels+'단'],
   ['재해석','자중과 지진중량 갱신, 100개 부호·편심 조건']
  ])],[.9,1.18])+
  header(2,'결론과 남은 검토','초과 부재·조합과 단면 강도를 구분')+
  table(['검토 항목','결과','판정 근거와 제한'],[
   ['골재 순간격','18곳 공칭 충족','각 철근 위치가 1 mm씩 불리하면 18곳 모두 미달'],
   ['1.4배 비교','내부 690쌍 초과','직접해 기둥 312쌍, 구속 보 378쌍. 순경간 초과 수 유지'],
   ['단면 강도',num(t.routes.direct.sections.count+t.routes.sway.sections.count)+'개 검산','선정한 위치에서 축력과 2축 휨의 동시 검토 실패 0건'],
   ['추가 응력',f(t.routes.sway.columnReserve.ratio,5)+' 초과','예상강도 전단과 탄성 비틀림을 결합한 보수적 검사'],
   ['접합부·기초','설계 보류','구속·정착 자격, 기초 하부근 연장, 지반 확인 필요']
  ])+
  keyValues([['주요 검산 위치','배근과 정착 2~4쪽 · 기준과 초과 추적 5~8쪽 · 강도와 기초 9~12쪽 · 외부 대조 13쪽'],
   ['자료 성격','기존 J37과 배근·강성을 바꾼 C38의 비교. 실제 공사명·설계자·지반 자료를 지정하지 않은 합성 예제']])+
  note('실제 현장 조건을 대입한 설계서로 사용할 수 없다. 이 검산에서 기존 경고를 재분류한 건수는 0건이다. 원본 입력 변경과 제작·설계 전송을 차단했다.',true);
}

function gaps({geometry:g}){
 const w=g.witness;
 return header(3,'접합부 18곳의 골재 치수에 따른 공칭 순간격','KDS 14 20 01 3.1.1(2)④ 다 · mm')+
  note('공칭 최대 골재 20 mm를 먼저 고정했다. G ≤ 0.75 c 조건에서 필요한 순간격 c는 80/3 mm다. 비교는 반올림 전의 값으로 한다. 의도한 결속점과 같은 철근의 폐쇄부는 지지·비중첩으로 분리했다.')+
  clearance38(g)+
  note('지배 예시  '+w.node+' · '+w.mark+'와 외곽 D22 후프 '+w.layer+'단. 중심 높이 '+f(w.a[0])+'와 '+f(w.b[0])+'의 차에서 두 반지름을 뺀 값이다. 단면은 중심 간 최단선에서 잰 거리만 나타낸다.')+
  table(['접합부','피치','주근끼리','보근·후프','인접 축부¹','최솟값','여유','공칭'],g.cases.map(t=>[
   t.id,f(t.pitch),f(t.minBars),f(t.beamGap),f(t.endGap),f(t.minimum),f(t.minimum-g.main.required),t.minimum>=g.main.required?'충족':'미달']))+
  note('¹ 패널 밖 기둥 축부 후프와 보 주근 사이의 축방향 하한. 주근 '+num(g.pairs)+'쌍, 보근 선분·후프 '+num(g.count)+'쌍을 검사했다. 곡선 거리는 양쪽 현의 오차 한계를 빼서 평가했다.')+
  keyValues([['다른 주근 / 같은 단 후프',f(g.other)+' / '+f(g.same)+' mm'],['인접 단 / 패널 경계',f(g.adjacentMin)+' / '+f(g.boundaryMin)+' mm']])+
  table(['공칭 치수','개별 위치 편차','순간격 하한','필요 순간격','여유 mm','간격 조건'],
   [[20,0],[20,.1],[20,1],[25,0]].map(([size,tol])=>{
    const q=aggregate38(g.main.lower,size,tol);
    return [size,tol,f(q.lower),f(q.required),f(q.margin),q.status==='OK'?'충족':'미달'];
   }))+
  note('편차는 양쪽이 각각 상대 철근 쪽으로 움직이는 가정이다. 허용 시공오차는 정하지 않았다. 리브와 결속선, 실제 배합·타설·다짐 및 진동기 접근은 별도 확인 대상이다.');
}

function layout({geometry:g}){
 const {contacts:c}=g;
 const seq=a=>a.map(t=>f(t,2)).join(' · ');
 return header(4,'층별 배근 기준면','X 보 밑면에서 높이 · mm')+
  grid(g.panels.map(p=>elevation38(p)))+
  table(['층','철근','층별 높이 좌표'],g.panels.flatMap(p=>[
   [p.floor,'후프 6단',seq(p.H)],['','X 보 5열',seq(p.X)],['','Y 보 5열',seq(p.Y)]]))+
  note('도해는 높이 비교용이다. 각 방향에서 바깥 두 열은 2-D16이다. X방향 안쪽 세 열은 각각 2-D13, Y방향은 아래부터 2-D10, 2-D10, 2-D13이다. 한 단의 세 후프는 경사 전이부가 있어 기준면과 실제 철근 위치가 다를 수 있다.')+
  header(5,'횡구속량과 지지 간격','KDS 14 20 80 4.5 및 4.6')+
  table(['층','패널 높이','피치 s','필요량 mm²','가정량 mm²','필요 / 가정'],g.panels.map(p=>[p.floor,p.h,f(p.pitch),f(p.requiredMm2,2),774.2,f(p.requiredMm2/774.2)]))+
  note('방향별 필요량은 40/500 × s × 697.8 × max[0.3(800²/720²−1), 0.09]로 구했다. 외곽 D22의 두 가닥만 유효하다고 가정한다. 내부 D10에는 전단·횡구속량 기여를 배정하지 않았다.')+
  keyValues([
   ['지지점의 현거리 가정','주근 간 투영 순간격 '+f(c.longitudinalClear)+' mm, 모서리까지 고려한 간격 한계 '+f(g.limit)+' mm'],
   ['같은 후프 경로 가정','최대 '+f(c.sameHoop)+' mm > 150 mm. 단일 경로 조건에서 미달'],
   ['마름모를 제외할 때','hₓ '+f(c.noDiamond)+' mm, 피치 한계 '+f(c.noDiamondLimit)+' mm로 패널 미달'],
   ['직교 투영','마름모 중심간격 '+f(c.middle)+' mm. 350 mm 제한의 적용 범위 미확정'],
   ['독립 검토 필요','겹침 구속의 동등성, 135° 경사 후프와 보·기둥 경계의 피치 연속성']
  ])+note('각 형상의 접촉 주근은 외곽 4개, 팔각 8개, 마름모 4개다. 동일 철근의 폐쇄부와 지지 접촉은 독립 철근 간 골재 검사에서 제외했다. 같은 후프 양 끝의 최소 순거리는 '+f(Math.min(...g.support.map(a=>a.closure)))+' mm다.',true);
}

function shafts({geometry:g,strength:t}){
 const d=t.development;
 return header(6,'기둥 축부와 보의 횡철근','길이·간격·피복 mm')+
  table(['층','기둥 순높이','배치 단수','첫 단','끝 단','중심 간격'],g.columns.map(c=>[c.floor,c.length,c.n,c.start,c.end,f(c.s)]))+
  note('패널과 축부 30경계, 기초와 1층 6경계에서 직전·직후 단의 높이 차를 확인했다. 축부와 경계의 최대 간격 '+f(g.interfaceMax)+' mm를 기둥 전단 계산에 사용했다. 기초에는 상면 아래 68, 171, 274, 377, 480 mm로 연장했다.')+
  keyValues([['측면 피복','기둥 40, 보 최솟값 '+f(g.beamCover)],
   ['지붕 상면','기준면 위 '+g.roof.top+' mm, 보 상단 위 60 mm 돌출 가정'],
   ['지붕 끝피복','주근 '+f(g.roof.barCover)+' mm, 최상단 후프 '+f(g.roof.hoopCover)+' mm 이상']])+
  table(['층·방향','폭 × 춤','세트','피치','시작¹','끝¹','횡근끼리','최대 지지간격'],
   g.beams.map(v=>[v.floor+'F '+v.axis,v.B+' × '+v.H,v.n,f(v.s),v.first,f(v.last),f(v.least),f(v.maxSupport)]))+
  note('¹ 순경간 i, j면에서 첫·끝 후프까지 거리다. 연결철근은 후프에서 반 피치만큼 j방향으로 엇갈리며 끝 거리는 서로 바뀐다. 보 후프 '+num(g.beamHoops)+'개와 연결철근 '+num(g.crossTies)+'개, 135°·90° 끝을 교대한다. Y방향은 두 번째 경간 6개의 시작 위상을 반전해 1,242개 전이에서 방향 반복을 없앴다.')+
  header(7,'보 단부와 구조 일체성','KDS 14 20 50 4.7.1 · 52 4.1 · 80 4.6')+
  grid([framing38(1),note('평면에서 X 외곽 두 보와 Y 양쪽 연속 보가 테두리다. 주황색 X 보는 내부에 있다. 2층과 3층도 같은 평면이다. 파란색 방향에서 중앙 패널을 지나는 보근 10개씩이 양 경간에 걸쳐 연속한다.')])+
  table(['검산 대상','결과','판정 경계'],[
   ['직선·관통','직선 '+d.straightBars+'개, 관통 '+d.throughPairs+'쌍','단부 '+d.ends+'개, 관통 깊이 요구비 '+f(d.crossing)],
   ['직선 인장','필요 '+f(d.tension*1000)+' / 제공 '+f(d.available*1000),'최대비 '+f(d.ratio,5)+', 압축 '+f(d.compressionRatio,5)],
   ['90° 외향','간격 충족 0 / 120','선정한 수평 형상의 최소 간격 1.341 mm'],
   ['180° 반사','간격 충족 120 / 120','R87 · 환산 619.525 < 651.781 mm. 미채택'],
   ['확대머리','간격 충족 120 / 120','외곽 후프 이동 후 27.286 mm. 제품·구속 미입증']
  ])+
  note('불연속 D16 끝단 120개 중 테두리보는 96개, 내부보는 24개다. KDS 14 20 50 4.7.1의 (2)와 (5)를 구분해 일체성 상세를 확인해야 한다. 180°안과 확대머리안은 각각 별도 형상이며 C38에 반영하지 않았다. 직선 길이 검산으로 일체성 철근의 갈고리·확대머리 의무, 연속성과 내진 정착 자격까지 확정할 수 없다.',true);
}

function interpretation({scope:s}){
 return header(8,'1.4배 비교의 적용 범위','KDS 14 20 20 4.4.1 ~ 4.4.7')+
  note('공개 기준에서 확인한 내용과 프로그램의 비교 가정을 분리했다. 적용판은 KCSC에서 확인한 KDS 14 20 20의 2022.01.11 표시본이다. 문구 확인일은 2026.12.28이다.',true)+
  table(['기준','확인한 내용','이 검산의 처리'],[
   ['4.4.1(1)','압축부재의 세장비, 구속조건과 단부 모멘트에 따른 생략 검토','구속 가정에 따라 결과가 바뀌어 생략 보류'],
   ['4.4.2(1)','장주효과를 생략할 수 없을 때 2차 효과를 포함한 설계','압축 기둥 18개, 양단 강접 구속 보 21개 포함'],
   ['4.4.2(2)','2차 효과를 포함한 전체 모멘트와 탄성 1차 모멘트의 1.4배 비교','같은 부재·조합·편심·위치에서 비교'],
   ['4.4.2(3)·(4)','압축부재 양단 사이의 모든 위치 및 2축 휨 시 축별 구속 고려','보의 모든 성분에도 같은 위치 비교를 확장한 보수적 검사'],
   ['4.4.5(2)·(3)','기둥 단부 5% 증가와 층 안정지수 Q ≤ 0.05의 경로를 각각 검토','1.4배와 구분해 5%와 Q를 따로 기록'],
   ['4.4.7(5)','비횡구속 골조의 접합부 휨부재에 확대 단부 모멘트 반영','단부와 지지면을 따로 산출하고 내부 경고 유지']
  ])+
  header(9,'영점과 미확정 사항','소관 부처의 구체적 유권해석 미확인')+
  keyValues([
   ['수치 비교','E(x) = |MⅡ(x)| − 1.4 |MⅠ(x)|. 부호가 있는 두 모멘트를 함께 보존한다.'],
   ['영점','1차값이 0이면 나눗셈을 피한다. 양의 폭을 가진 연속 초과 구간과 1차값이 0이 아닌 내부 검산점을 제시한다.'],
   ['위치','KDS 14 20 10 4.3.7(2)의 일체식 보 받침부 전면 설계 선택은 별도 기록한다. 순경간 초과의 일괄 면제는 적용하지 않았다.'],
   ['미확정','모든 보의 비교 위치와 축, 반곡점 인접부의 예외 및 4.4.1 생략과 4.4.2(2)의 관계에 관한 개별 회신을 확인하지 못했다.'],
   ['2026년 자료','4월 9일 의견조회안에서 해당 문구를 대조했다. 학회의 10월 공지와 11월 해설집 소개를 확인했다. 최종 적용일·경과조치·해설 전문은 미확인이다.']
  ])+
  note('국가건설기준센터 공개 질의회신 안내에 따르면 유권해석은 소관 부처의 권한이다. 아래 '+s.trial.direct.basic.over+'쌍은 지정한 전 길이 검사에서 남은 초과다. 법적 부적합 건수나 파괴 부재 수로 확정하지 않았다.',true)+
  table(['자료','확인한 범위','결론'],[
   ['KCSC 3071','간격과 골재 치수 제한의 관계','모든 직교부에 적용되는 별도 규정은 미확인'],
   ['KCSC 6752','중간모멘트골조의 접합부 횡구속','본 검산의 특수골조 장주효과 생략 근거로 쓰지 않음'],
   ['2026 의견조회','해석 경간, 장주효과, 골재 문구 대조','최종 고시 원문과 사업 경과조치 확인 필요']])+
  note('골재 치수는 14 20 01의 2022.01.11 표시본을 적용했다. 골재를 고정하고 역산한 값을 독립 철근의 교차부에도 사용했다. 결속점이나 모든 교차부에 4/3배를 직접 요구하는 별도 조문으로 확정하지 않았다. 다짐에 의한 예외도 적용하지 않았다.')+
  note('대조 경로  KCSC 구조 설계기준 일람, 의견조회 9103, 공개 질의회신 3071·6752, 한국콘크리트학회 공지 6835. 원문 링크와 검색 범위는 RC38-official.md에 기록했다.');
}

function counts({scope:s}){
 const {trial:c,baseline:b,changes:k}=s;
 const layers=routes.flatMap(m=>['basic','all'].map(t=>[m,t]));
 return header(10,'같은 부재·조건에서 비교한 1.4배 초과','부재 39개 × 18조합 또는 100조건')+
  note('기본 18조합은 원래 편심을 추가하지 않은 강도 조합이다. 전체 100조건은 기본 18조합을 포함한다. 두 해석법의 건수는 합산하지 않는다. 한 쌍 안에서 두 축 또는 여러 구간이 초과해도 한 번만 센다.')+
  table(['방법','범위','전체 쌍','J37','C38','기둥','구속 보','순경간','구간 수'],layers.map(([m,t])=>{
   const a=c[m][t];return [label(m),t==='basic'?'기본':'전체',num(a.pairs),num(b[m][t].over),num(a.over),num(a.columns),num(a.beams),num(a.clear),num(a.intervals)];
  }))+
  table(['방법','범위','겹침','위치 이동','해소','신규','양쪽 미초과'],layers.map(([m,t])=>{
   const a=k[m][t];return [label(m),t==='basic'?'기본':'전체',a.overlap,a.relocated,a.removed,a.added,a.clearBoth];
  }))+
  note('겹침은 같은 축에서 한 개 이상의 초과 구간이 양의 폭으로 겹치는 쌍이다. 직접 2차의 전체 100조건에서 새로 발생한 4쌍은 모두 C201·C211의 무편심 K5 계열이다. 원본 R35와 J37의 기본 초과는 각각 '+s.prior.direct.basic.over+'쌍이다.')+
  header(11,'해소 2쌍의 원인','C111 / MIN-EX-N · C101 / MIN-EX-P')+
  grid(['<h3>J37 · 이전</h3>'+chart38(s.example.removed),'<h3>C38 · 변경</h3>'+chart38(s.example.resolved)])+
  note('눈금은 각 그래프의 최대 절댓값에 맞췄다. 좁은 주황색 구간은 넓혀 표시했다. 실제 폭은 표 수치를 참조한다.')+
  table(['C111 Mz','1차 i단','1차 j단','2차 j단','양의 폭','순경간 초과'],[s.example.removed,s.example.resolved].map((row,i)=>{
   const a=row.fields.Mz;
   return [i?'C38':'J37',f(a.first[0]),f(a.first[1]),f(a.total.at(-1)),row.zones.length?f((row.zones[0].end-row.zones[0].start)*1000)+' mm':'없음','없음'];
  }))+
  table(['원인 분리용 가정','j단 중력','j단 횡하중','j단 합 kN·m','내부 영점'],[
   ['기존 강성 · 변경 하중','−21.543','+31.575','+10.032','유지'],
   ['변경 강성 · 기존 하중','−22.122','+7.652','−14.471','소멸']])+
  note('이전 C111의 영점은 i에서 3.394165 m로, 순경간 상단 3.195 m를 지난 패널 내부다. 변경 후 양단 부호가 같아져 해당 영점이 사라졌다. C101은 대칭이다. 감도 분석에서 두 쌍의 변화는 강성 재배치에 의해 재현됐다.',true)+
  note('기본 순경간 초과는 변경 전후 각각 690쌍이다. 이전 영점 위치만 다시 검사하면 위치가 바뀐 초과를 놓친다.');
}

function intervals({scope:s,extra:e}){
 const r=s.example.current,z=r.zones[1],w=z.witness;
 return header(12,'1차 영점 주변의 연속 초과','BX11 · Mz · 편심 −5%')+
  note('K5_D1.2_EX-NEG_L_S0.2 · 직접 2차. 그림은 두 번째 구간을 확대했다. 1차와 전체 2차 모멘트를 부호와 함께 비교하며 주황색은 |MⅡ| > 1.4 |MⅠ|인 영역이다.')+
  chart38(r,'Mz',z,w.x)+
  table(['위치','i단 거리 m','1차 kN·m','2차 kN·m','초과량 kN·m'],[
   ['1차 영점',f(z.x,7),f(z.before,7),f(z.after,7),f(z.amount,7)],
   ['비영점',f(w.x,7),f(w.first,7),f(w.second,7),f(w.excess,7)]])+
  note('이 보의 첫 번째 구간은 순경간에 있으며 두 번째는 지지부에 있다. 확대 구간의 숫자는 저장한 검산점의 값이고 그래프는 표시용 근사선이다.')+
  table(['방법 · 전체','구간','영점 포함','비영점 재확인','길이 합 m','최대 초과 kN·m'],routes.map(k=>{
   const a=s.trial[k].all;
   return [label(k),num(a.intervals),num(a.containZero),num(a.finiteWitnesses),f(s.changes[k].length,6),f(a.peak,6)];
  }))+
  header(13,'분할 및 강성 민감도','설계 재료값 유지 · 별도 수치 실험')+
  table(['E와 G 배율','기본 직접','전체 직접','길이 합 m','최대 초과 kN·m'],e.scales.map(([k,a,b,l,p])=>[k,a,b,f(l,6),f(p,6)]))+
  note('4·8·16분할에서 기본 690쌍과 전체 3,842쌍의 식별자가 같았다. 전 구간 경계의 최대 이동은 4→8분할 0.021021 mm, 8→16분할 0.002845 mm였다. 강성 배율을 높이면 초과 폭이 줄어도 이번 실험의 초과 쌍 수는 유지된다.',true);
}

function sway({extra:e,scope:s}){
 const {q,limits:o}=e;
 return header(14,'하중 갱신과 횡구속 가정','강체 바닥 · 지점 고정 · 8분할')+
  table(['층','높이 m','X 보 mm','Y 보 mm','층 중량 kN','수평력 kN'],e.loads.floors.map(r=>[r.i,r.z,r.dims.slice(0,2).join(' × '),r.dims.slice(2).join(' × '),f(r.D),f(r.E)]))+
  keyValues([
   ['지진중량 kN',f(e.before.dead)+' → '+f(e.loads.dead),'고정 지점 사하중 '+f(e.loads.base)+' kN 제외'],
   ['가정 기저전단 kN',f(e.before.baseShear)+' → '+f(e.loads.baseShear),'모델 검산용 하중 패턴 유지'],
   ['유효강성','기둥 0.70 Ig, 보 0.35 Ig','Ec 30,008 MPa · 전단변형 반영'],
   ['해석 경로','직접 2차 · 식 (4.4-8) EI 기반 확대법','식 (4.4-14) 확대계수와 (4.4-12) 단부 적용']
  ])+
  header(15,'기둥 단부 증가율과 안정지수','KDS 14 20 20 4.4.5 및 4.4.6')+
  table(['방법 · 전체','기둥 단부 5% 초과','전 부재 단부 1.4배','전 부재 면 1.4배'],routes.map(k=>{
   const a=s.trial[k].all;
   return [label(k),a.over5+' / 7,200',a.endOver+' / '+num(a.ends),a.faceOver+' / '+num(a.ends)];
  }))+
  note('층·방향 '+q.rows+'건 중 Q 산정 '+q.known+'건, 최대 '+f(q.max,7)+'이다. 미정의 '+q.undefined+'건 중 비가력·무변위 '+q.unexcited+'건이 있다. Q 미정의를 0으로 채우지 않았다. 직접해의 기둥 단부 최대 크기비는 '+f(e.peak,6)+'이다.')+
  table(['가정','유효길이계수 k','세장비 범위','단주 가정'],[
   ['구속','1.000',o.braced.map(v=>f(v)).join(' ~ '),num(o.k1Short)+' / 3,600'],
   ['비구속 추정',o.k.map(v=>f(v)).join(' ~ '),o.sway.map(v=>f(v)).join(' ~ '),o.swayShort+' / 3,600']
  ])+
  note('구속 가정에서 단부비가 미정인 '+o.ratioUndefined+'건에는 세장비 한계의 보수적 하한 22를 썼다. 기둥 외 횡저항계의 강성이나 실제 구속조건을 확인하지 않았다. 단주 생략을 적용하지 않았다.')+
  table(['독립 민감도','기둥 단부 5%','전 부재 단부 1.4배','전 부재 면 1.4배'],[
   ['식 (4.4-7) EI 대안',e.ei7,0,0],...e.stiffer.map((a,i)=>['기둥 EI +1% · '+label(routes[i]),a.over5,a.endOver,a.faceOver])])+
  table(['5% 단부 크기 비교 · 기둥','기록 방식'],[
   ['세장비와 확대계수','(4.4-7), (4.4-8)로 각각 EI 대조. 지속하중과 횡변위 가정을 구분했다.'],
   ['비율 미정의','무편심 대칭 조건의 영점대 264개는 비율을 부여하지 않았다.'],
   ['부호 반전','직접해 0개, (4.4-8) EI 기반 확대법 12개. 크기 증가와 부호 반전을 분리했다.']])+
  note('직접해와 식 (4.4-8) EI 기반 확대법의 공칭 단부값이 조건 이내여도 대안과 강성 편차에서 초과가 재발한다. 보의 순경간 경고와 내부 모멘트는 별도 유지한다.',true);
}

function sections({strength:t,geometry:g}){
 const a=t.routes.direct,b=t.routes.sway;
 return header(16,'동일 위치의 단면 강도','축력 및 2축 휨 · 두 해석법')+
  note('1차 및 전체 2차의 조합·편심·위치·축을 맞춰 비교했다. 축력과 2축 휨은 해당 단면에서 함께 작용시키고 비틀림과 전단은 별도 식으로 검토했다. 표의 부분집합은 서로 겹치므로 합산하지 않는다.')+
  ratios(t,[['전체 단면','sections'],['기둥','columns'],['보','beams'],['지지면','atFaces'],['초과점','critical'],['비영점','nonzero'],['기본 초과점','atBasicCritical']])+
  note('단면 검산 총 '+num(a.sections.count+b.sections.count)+'건에서 강도와 연성에 따른 실패는 '+(a.sections.failures+b.sections.failures)+'건이다. 선정된 위치의 결과이며 이 검토로 1.4배 경고를 해제하지 않았다.',true)+
  header(17,'보의 양면 철근과 최소량','KDS 14 20 20 · 80 4.4')+
  profiles38(g)+
  note('동일한 폭·춤 축척으로 배근 중심을 표시했다. 철근 기호는 확대했고 갈고리와 연결철근은 생략했다.')+
  table(['대표 보','아래 As','아래 d','아래 소요','위 As','위 d','위 소요','최대비'],t.bars.map(m=>{
   const [a,b]=m.groups;
   return [m.id,f(a.area,2),f(a.d,2),f(a.minArea,2),f(b.area,2),f(b.d,2),f(b.minArea,2),f(Math.max(a.ratio,b.ratio),5)];
  }))+
  note('각 면에 가까운 두 열 4개를 가정한 1.4 b_w d / f_y다. 단위는 면적 mm²와 깊이 mm다. 축력 0의 단축 공칭 평형에서 선택한 철근의 인장 변형률을 확인했다. 한 면에 쓴 철근을 다른 면에 중복 산입하지 않았다.')+
  keyValues([
   ['21개 보 · 42개 면','4개 가정 최대비 '+f(t.area,6),'모서리 2개만 인정하면 '+f(t.corners,6)],
   ['3층 Y 하면','소요 538.987, 제공 539.860 mm²','유효깊이 여유 약 0.917 mm'],
   ['휨 최소강도 / 상세 상한',f(t.minimum,5)+' / '+f(t.bound,5),'슬래브 참여와 겹침이음 효과 제외']
  ])+note('측면 철근을 면별 최소량에 산입하는 조건과 인장 영역, 양 끝 정착·연속성을 별도로 입증해야 한다. 수치 충족은 해당 배근의 승인 근거로 충분하지 않다.',true);
}

function shear({strength:t}){
 return header(18,'전단과 비틀림의 두 가지 비교','KDS 14 20 22 4.3 ~ 4.5 · 80 4.5.5')+
  note('같은 하중에서 구한 계수전단력 Vu와 비틀림 Tu를 먼저 확인했다. 기둥 양단의 예상 휨강도로 구한 Ve와 탄성 Tu를 함께 넣은 민감도 검사는 다른 작용 상태를 결합한다. 두 결과를 각각 보존한다.',true)+
  ratios(t,[['기둥 140 mm 가정','sensitivity'],['기둥 104 mm','columnShear'],['보 2가닥','beamShear'],
   ['비틀림 생략 한계','torsion'],['기둥 Vu·Tu','elasticColumn'],['보 Vu·Tu','elasticBeam'],
   ['기둥 합벡터 참고','biaxialColumn'],['횡철근량 Ve·Tu','steelFlow'],['기둥 추가 검토','columnReserve'],['보 추가 검토','beamReserve']])+
  header(19,'추가 검토의 초과 원인','콘크리트 단면응력')+
  keyValues([
   ['가정','Vc = 0, φ = 0.75, 외곽 2가닥. 내부 후프·연결철근, 슬래브 참여 및 연결보에 의한 전단 상한 저감은 산입하지 않았다.'],
   ['전단강도','Vs = Av fyt d / s. 철근량·최대 전단강도 및 간격을 함께 확인했다. 기둥의 140 mm 비교는 축부의 간격을 바꾼 별도 가정이다.'],
   ['추가 응력비','√[(Ve / bw d)² + (Tu ph / 1.7 Aoh²)²] / (φ · 2√fck / 3). 일관된 단위를 사용하고 기둥은 800각, d는 498.440 mm로 계산했다.'],
   ['같은 초과 1,940건','방법별 1층 0건, 2층 1,152건, 3층 788건. 기본 18조합 중 324건. T를 0으로 두어도 같은 수가 남는다.'],
   ['상세 한계','철근량은 가정한 범위에서 충족한다. 경사 전이부의 폐쇄띠 자격, 실제 Aoh와 ph, 정착·구속을 확인해야 한다.']
  ])+
  table(['기둥 · 각 해석법','검토 수','추가 응력 초과','간격 적용 mm'],[
   ['1층',1200,0,'100.806 · 경계 최대 103'],
   ['2층',1200,1152,'100.405 · 경계 최대 103.583'],
   ['3층',1200,788,'99.738 · 경계 최대 104']])+
  note('간격만 줄여도 단면응력식은 변하지 않는다. 확대해의 다른 값을 고정한 역산 경계는 d ≥ 522.952 mm 또는 Ve ≤ 1,260.887 kN이다. 단면 변경 시 하중과 강성을 갱신하고 다시 해석한다.')+
  note('축력 범위 37.099 ~ 566.659 kN을 4,097점으로 검산했다. 이 대칭 단면의 예상 휨강도는 1,350.484 ~ 1,500.845 kN·m 범위에서 증가했다. 단면을 바꾸면 같은 경향을 전제할 수 없다.');
}

function panelStrength({strength:t,geometry:g}){
 const r=t.routes.direct;
 return header(20,'접합부별 전단과 기둥·보 강도 관계','18곳 × 2방향 × 100조건 × 2경로')+
  note('표는 각 접합부·방향에서 200개 상태를 대조한 최대비다. 다른 조건의 최대 전단과 최대 휨을 한 하중 상태로 간주하지 않는다. 앞의 골재 검토와 강도 검토는 구분한다.')+
  grid([1,2,3].map(framing38))+
  note('X 간격은 4,600 mm, Y 간격은 각 3,400 mm다. 각 층에서 Y 중앙의 두 접합부가 연속 보의 관통 위치다.')+
  table(['접합부','X 전단비','Y 전단비','X 강도비','Y 강도비','직선 수','최대 정착비'],g.cases.map(p=>{
   const q=k=>t.planes.find(v=>v[0]===p.id&&v[1]===k),x=q('X'),y=q('Y');
   return [p.id,f(x[2],5),f(y[2],5),f(x[3],5),f(y[3],5),p.straight,f(p.anchorage,5)];
  }))+
  keyValues([
   ['패널 전단','접합 보의 해당 방향 전 주근력 1.25 fy As와 인접 기둥 전단의 불리한 합'],
   ['비교 저항','0.75 × 1.0 × √40 × 0.8² × 1,000 = 3,035.787 kN'],
   ['기둥·보 강도','1.2 ΣMb / ΣMc의 상한을 모든 위치에서 비교. 직접해 최대 '+f(r.hierarchy.ratio,6)],
   ['축력 조건','0.1 Ag fck에 대한 압축력 최대비 '+f(r.axialColumn.ratio,6)+' · 직접해']
  ])+
  note('전단 저항은 지정한 유효면적과 구속 상세의 성립을 가정한 수치다. 교차보 정착, 슬래브 기여, 실제 접합부 춤과 기둥 내력 배분을 확인하기 전까지 설계 판정을 보류한다.',true);
}

function foundations({scope:s,geometry:g}){
 const b=g.base,k=s.foundation;
 return header(21,'기초 6개와 기둥 정착','3,178 × 3,178 × 790 mm · 고정 지점 가정')+
  keyValues([
   ['기둥 D25','기초 내 소요 '+f(b.required)+' mm, 제공 '+b.embedment+' mm','상부 소요 '+f(b.above)+' mm, 제공 600 mm'],
   ['지붕과 기둥','지붕 길이 비교 '+b.roofLength+' mm','무이음 길이 '+num(b.stockLength)+' / 12,000 mm 가정'],
   ['기존 상부망','균일 D16 격자 최소 '+f(b.original)+' mm','주근과 중첩되어 배치 기각'],
   ['별도 상부망','D25 · 각 방향 12개 비균일 배치','최대 피치 '+b.spacing+' mm, 깊이 119.5 / 222.5 mm'],
   ['하부망','D13 @75 · 피복 90 mm','직교 간격 27.3 mm, 평균 d '+f(b.d,2)+' mm']
  ])+
  note('비균일 상부망은 중심에서 양쪽 90, 403 mm 후 양 끝까지 4등분했다. 주근과 '+f(b.minimumColumn)+' mm, 기둥 후프와 '+f(b.minimumHoop)+' mm, 전체 최소 '+f(b.minGap)+' mm다. 균일 배치·상향력·정착과 상세 강도는 미검토로 유지했다.')+
  header(22,'하부근의 연장 부족','KDS 14 20 22 4.11.2 · 70 4.2.2.2')+
  foundation38(b)+
  note('위험단면까지의 거리와 유효깊이를 나타낸 개념도다. 두 방향 하부망은 평균 깊이에 표시했다. 점선 바깥에서 철근 끝까지의 가용 길이를 잰다.')+
  table(['대상','산출식 mm','결과'],[
   ['위험단면 밖 필요 길이','h + ld = 790 + '+b.ld,'1,090.000'],
   ['가용 길이','(3,178 − 800 − '+f(b.d,2)+') / 2 − 90',f(b.available)],
   ['요구 / 가용','1,090 / '+f(b.available),f(b.extensionRatio,5)+' · NG']
  ])+note('2방향 전단에서 이 주인장철근을 고려할 때의 연장 조건이다. 펀칭 전단응력비와 구분한다. 하부근의 부족 길이는 '+f(1090-b.available)+' mm다.',true)+
  header(23,'지점 반력과 부분접촉','강도 조합 · 지반 자료 미확보')+
  table(['방법','조건 수','부분접촉','전면 가정 최저 kPa','최저 접촉률','최대 kPa'],routes.map(m=>{
   const v=k[m];return [label(m),v.count,v.partial,f(v.minFull),f(100*v.minAreaRatio,2)+'%',f(v.maxPressure)];
  }))+
  note('지점 사하중과 기초 자중을 더하고 기초 저면에서 편심을 산정했다. X 폭만 25 mm씩 늘리면 전면접촉이 되는 첫 폭은 중심 '+f(k.centered)+' m, 위치 오차 10 mm 포함 '+f(k.shifted)+' m다. 철근과 강성을 다시 설계한 채택안은 없다.')+
  note('동일 건물에 대한 지반조사·허용지지력·침하 자료가 없다. 다른 건물의 지내력을 대입하지 않았다. 이 결과로 허용지지력이나 지반 안전을 판정할 수 없다.',true);
}

function evidence({scope:s,geometry:g,external:e}){
 return header(24,'외부 해석기 대조','100조건 · 동일 비교 축과 위치')+
  keyValues([
   ['독립 계산','OpenSeesPy '+e.solverVersions.opensees+' · SciPy '+e.solverVersions.scipy,'동일한 검증용 입력에서 각각 해석'],
   ['작용력','해석기별 '+num(e.rawEndAndReactionCount)+'개','1차·직접 2차·확대의 단부 모멘트와 지점 반력'],
   ['경계 대조','직접 '+num(e.intervals.direct)+'구간, 확대 '+num(e.intervals.sway)+'구간','식별자와 양의 폭 교집합 확인'],
   ['검증 범위','부호를 포함한 내력과 반력, 초과 구간 경계','KDS 유권해석과 철근 제작 자격은 미포함']
  ])+
  table(['비교','단부 kN·m','반력 kN','직접 경계 mm','확대 경계 mm'],e.errors.map(([n,m,p,d,a],i)=>[
   ['OpenSees / 앱','SciPy / 앱','두 외부 해석기'][i],m.toExponential(3),p.toExponential(3),(1000*d).toExponential(3),(1000*a).toExponential(3)]))+
  note('수치는 원시 해석의 최대 절대차다. 단부·반력은 직접해다. 저장소의 압축 검증 자료는 작용력 10⁻¹⁰, 경계 10⁻¹¹ m 단위로 반올림했다. CI에서는 외부 해석 기록을 복원해 새로 계산한 앱 결과와 비교한다.')+
  header(25,'검토의 추적과 제한','SHA-256 앞 20자리')+
  table(['자료','식별값','내용'],[
   ['원본 R35',s.r35.slice(0,20),'이전 검증 기준 골조'],
   ['J37',s.j37.slice(0,20),'직전 3층 RC 시험안'],
   ['C38',s.source.slice(0,20),'단면·강성·자중·배근 입력'],
   ['배치표',g.schedule.slice(0,20),'기준 높이·위상·철근 경로'],
   ['직접 검토',s.changes.direct.identity.slice(0,20),'기존 쌍과 위치별 초과의 대응'],
   ['외부 해석',e.archive.slice(0,20),'재검산용 해석 기록'],
   ['단비 계산서',reference38.digest.slice(0,20),'검증 수치 묶음']
  ])+
  table(['내보내기','범위','용도'],[
   ['부재별 원장','기본 1,404행 또는 전체 7,800행','언제 경고가 생기고 사라졌는지 대조'],
   ['초과 구간','두 형상의 모든 축별 시작·끝과 내부점','영점을 지나 연속된 초과 확인'],
   ['단부·지지면','같은 위치의 1차·전체 2차와 차이','비교 위치의 영향을 별도 검토'],
   ['배근 좌표','주근과 후프의 기준점, 원호와 교대 방향','형상 검산과 독립 거리 계산']])+
  keyValues([['검산 경계','두 주축 성분과 단부 내력, 반력 기준. 공개 압축 기록은 변형도 전체와 합성벡터의 구간을 포함하지 않는다.'],
   ['재검산 식별','열람 시 수치 묶음의 해시를 확인한다. 원장의 변경 전후 쌍은 같은 부재·조합·편심 키로 연결한다.']])+
  note('앱의 C38 검토 화면에서 패널별 좌표, 변경 전후 부재 원장, 초과 구간과 지지면 검토를 별도 저장할 수 있다. 보충 자료는 저장소 docs/elastic/RC38.md에 정리했다.')+
  note('시공 전 확인 사항은 사업 적용판과 공식 해석, 배근 구속·정착·제작 공차, 부재 강도 가정, 기초 배근·지반 조건이다. 시험 결과는 설계 및 시공 승인에 사용할 수 없다.',true);
}

export function report38(){
 const d=read38();
 const content=[decision,gaps,layout,shafts,interpretation,counts,intervals,sway,sections,shear,
  panelStrength,foundations,evidence].map(fn=>fn(d));
 return {ok:true,title:'3층 RC 골조 · 접합부 재배근과 2차 효과 / RC38',template:DANB_TEMPLATE,
  sourceHash:d.source,reviewHash:reference38.digest,pages:framePages(content,d.source),
  status:'REVIEW_REQUIRED',designTransferAllowed:false,fabricationApproved:false,
  groundVerified:false,engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0};
}
