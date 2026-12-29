// The same DANB print kit as the app. This annex has its own source
// and cage identities. Original findings remain in the first ten pages.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DANB_TEMPLATE,cover,framePages,header as h,note,table,keyValues} from '../../src/report/danb/reportKit.js';
import {verified40} from './rc40-proof.mjs';
import {contacts40} from './rc40-contacts.mjs';
import {planSVG,ratiosSVG,elevationSVG} from './rc40-drawing.mjs';

const flag=v=>note(v,true);
const n=x=>x.toLocaleString('en-US'),f=(x,k=3)=>{assert(Number.isFinite(x));return x.toFixed(k)};
const kv=rows=>keyValues(rows).replaceAll('<td class="k">','<td class="k" style="width:23%">')
 .replaceAll('<td class="v">','<td class="v" style="width:77%;text-align:left">');
const wide=(headers,rows)=>table(headers,rows).replace('<th>','<th style="width:36%">');
const title=(a,b)=>'<div class="rtitle"><div class="trow"><div class="t1">'+a+
 '</div><div class="kbadge">'+b+'</div></div></div>';
const joints=contacts40();
const chart=(a,b,i)=>'<div style="width:46%;text-align:center;font-size:13px;color:#18364a">'+
  planSVG(i,joints.phases[Number(i)].locations)+'<div style="padding-top:5px"><strong>'+a+'</strong> · '+b+'</div></div>';

function result(r){
 const a=r.checks,b=r.tests,t=r.oblique;
 return cover({title:'40 MPa 기둥 배근 재설계',badge:'C40  /  설계·제작 보류',project:'S-Structures  /  3층 RC 합성 골조',
  key:'검토 조건',value:'40 MPa 유지 · 배치오차 포함',
  big:[['주축 전단·비틀림',n(b.reference400.over)+' → '+b.candidate.over,'행','기둥 7,200행 · 조건부'],
   ['1.4배 전 길이 초과',r.counts[0][0],'쌍','직접 2차 · 기본 702쌍']],
  sub:[['주축 최대비',f(b.candidate.ratio,6),''],['보·후프 순격',f(r.layout.minimum,2),'mm'],['직교 고정',t.fixed.loss.over,'행'],['양축 비례',r.restart.over,'행'],['지반 확인','미완료','']]})+
  h(21,'무엇이 달라졌나','원안 C39 → 검산안 C40')+
  note('보·기둥·패널의 콘크리트 강도와 골조 치수, 하중, 고정 지점은 유지했다. 900각 기둥의 주근 16본을 재배치하고 D16 외곽 후프와 중앙 연결철근을 조정했다. 보 외곽 D13의 위치도 부재별 56건 조정했다.')+
  table(['순기둥','C39 초과','C40 초과','C39 최대비','C40 최대비','실측 간격 상한'],
   r.layout.ranges.map((v,i)=>[v.floor+'층',i?'2,400':'0','0',f(r.old[i],6),f(r.main[i],6),v.limit+' mm']))+
  ratiosSVG(r.old,r.main)+
  flag('주축 인장근 분류와 3가닥 유효 전단을 인정한 조건에서 4,800행이 해소됐다. 양축 예상휨강도 가정을 바꾸면 300행 또는 '+r.restart.over+'행이 초과한다. 각 시험의 초과 수는 합산하지 않는다.')+
  h(22,'재해석과 단면 검토','100조건 × 직접 2차·횡이동 증폭')+
  table(['검토 항목','검토 수','최대비','1 초과'],[
   ['기둥 축력·양축 휨','columns'],['보 단면','beams'],['기둥 전단·비틀림','columnShear'],
   ['보 전단·비틀림','beamShear'],['접합부 패널 전단','panel'],['기둥·보 휨강도 관계','hierarchy']
  ].map(([label,k])=>[label,n(a[k].rows),f(a[k].ratio,6),a[k].over]))+
  note('단면 '+n(a.sections.rows)+'곳에는 동시 작용력을 사용했다. 접합부 강도비는 패널 내 후프 상세의 적합성을 보증하지 않는다. 시공오차·횡구속·정착 검토는 다음 장에 이어진다.')+
  kv([['자료 범위','공개 자료에서 복원한 3층 합성 예제다. 실제 건물의 배근 측량이나 해당 부지 지반조사 자료는 없다.'],
   ['읽는 순서','배근 단면과 표고, 전단·비틀림, 양축 감도, 1.4배 적용 범위, 기초 정착 순이다. 한도 초과가 없는 주축 결과와 미확정 조건을 함께 검토한다.']])+
  note('골조 '+r.source.slice(0,20)+'…  /  공간 배근표 '+r.geometry.slice(0,20)+'…  /  원안과 구분된 계산용 모델이다.');
}

function steel(r){
 const g=r.layout;
 return title('기둥 단면과 횡구속','C40  /  mm · mm²')+
  h(23,'두 높이의 D16을 겹쳐 본 단면','900 × 900  /  위쪽이 +Y')+
  '<div style="display:flex;justify-content:space-around;margin:10px 0">'+
   chart('홀수 단','기초 안쪽 최하단부터',false)+chart('짝수 단','중앙 갈고리 반전',true)+'</div>'+
  note('남색은 외곽 후프, 녹색은 중앙 연결근, 갈색은 안쪽 후프형 4개 조각이다. 검은 점은 주근이다. 중심 기준 아래 좌표를 90°씩 돌려 각 4본을 놓는다. 절곡 치수와 갈고리는 중심선 기준이다.')+
  note('흰 점은 기본 결속점, 노란 점은 추가로 닿는 8곳, 자주색 선은 90° 꼬리가 직교 몸통에 밀착한 구간이다. 당초 고정 위치가 선접촉에 포함된 곳은 선으로 표시했다.')+
  table(['주근','D29','D25 · 중앙','D25 · 안쪽','D22 · 안쪽'],[
   ['X, Y','350, 350','350, 0','253, 173','253, −173'],
   ['면적 / 본','642.4','506.7','506.7','387.1']])+
  h(24,'후프와 연결근의 분담','KDS 14 20 80 4.5.4 · 14 20 50 4.4.2')+
  table(['D16 구분','방향별 수','굽힘 각도','꼬리 길이','공칭 중심선 길이'],
   [['외곽','2','135° / 135°','100.5'],['안쪽','2','135° / 135°','96.5'],['중앙','1','90° / 135°','96.5']]
    .map((v,i)=>[...v,f(g.cuts[i],2)]))+
  note('주근 '+n(g.area)+' mm², 철근비 '+f(g.area/8100,5)+'%. 두 방향 후프 중심면은 각각 −7.95와 +7.95다. 중앙근 90° 끝은 매 단 교대한다. 16본의 횡지지는 공칭 형상 기준이다. 모든 굽힘부 밀착을 확인한다. 중앙 D25의 원호 경계 여유는 0.416에 불과해 안쪽 상대 이동을 0.4 이하로 실측한다.')+
  note('지그 오차 외에 실측 직선 꼬리는 95.5 이상, 굽힘 내면 반지름은 31.8 이상이어야 한다. 꼬리 감소량은 외곽 5, 안쪽과 중앙 1 이내다. 표의 길이는 검산용이다.')+
  table(['한 단의 접촉쌍','점접촉 합계','선접촉 합계','접근 구간 최대','공칭 관통'],
   [[g.knots+'쌍',n(r.contacts.points)+'곳',n(r.contacts.lines)+'곳',f(r.contacts.maxBand,2)+' mm','0']])+
  note('두 중심면의 간격은 15.9로 고정한다. 두 높이에 독립 ±1을 적용하면 2 mm 관통 반례가 생긴다. 공칭 접선은 평면 위치가 1 mm만 변해도 접촉이 없거나 두 접점으로 갈라질 수 있다.')+
  flag('전단에는 외곽 2지와 중앙 1지만 산입한다. 비틀림 횡근은 외곽만 쓴다. 종방향 비틀림 철근의 배분·정착, 안쪽 4개 조각의 겹침후프 인정과 외곽근 고정, 리브를 포함한 결속·가공을 확인해야 한다.');
}

function levels(r){
 const g=r.layout;
 return title('접합부 18곳과 시공오차','C40  /  표고 mm')+
  h(25,'기둥선당 130단의 시공 기준','D16 총 '+n(g.pieces)+'개 조각 · 6개 기둥선')+
  table(['순기둥','첫 중면','마지막 중면','단 수','균등 피치','오차 포함 최대','검산 상한'],
   g.ranges.map(t=>[t.floor+'층',t.L,t.U,t.n,f(t.pitch,4),f(t.actual,4),t.limit]))+
  note('기초 윗면을 0으로 한다. 순기둥 중간단 오차는 1층 ±4, 2·3층 ±3.5다. 첫 단은 32±1.5이며 나머지 양끝은 아래 접합부별 e를 적용한다. 지붕 상단의 추가 단은 10,001±3이다.')+
  table(['기준 표고','패널 끝 p','외부 q','e','먼 중심선 거리','전체 외측 여유','보·후프 순격'],
   g.ends.map((t,i)=>[[3600,6600,9600][i],[327.5,323.8,325.8][i],t.q,[.2,.5,.5][i],
    f(t.farPlane,2),f(t.wholeOut,2),f(g.result[i],2)]))+
  note('패널은 각 기준 표고에서 −p, −198.75, −66.25, +66.25, +198.75, +p다. 중간 네 단은 ±0.3이다. 지붕 최상단 +p만 +331.25±0.3으로 바꾼다. 패널 외부 첫 단은 ±q이며 지붕 위에는 적용하지 않는다.')+
  note('D13 보 주근의 절대 높이는 X / Y 순으로 277.95 / 265.25, 273.55 / 260.85, 274.85 / 262.15다. 편차는 e 이내, 내부 D16은 ±1이다. 보 X·Y근의 같은 층 교차 '+n(g.tied)+'곳은 밀착 결속하고 함께 높이를 이동한다. 두 후프 중심선은 보 면에서 50 이내다. 후프 전체를 보 면 밖에 두는 대안은 2·3층에서 미달한다.')+
  elevationSVG()+
  note('점은 보 주근의 높이다. 두 줄은 서로 맞닿는 X·Y방향 후프다. 세로 위치를 같은 축척으로 표시했고 가로 위치는 높이 구분을 위한 도식이다.')+
  h(26,'골재 순격과 조립 조건','G20  /  4 × 20 ÷ 3 = 26.667')+
  kv([['평면 위치','주근과 D16 경로는 공통 이동 ±1과 지그 내 반경 1 이내, 최종 X·Y 각각 ±2다. 최소 피복 40.05, 같은 축 상대차 2 이내를 실측한다.'],
   ['보와 기둥','보·축근 '+n(g.paired)+'쌍의 하한 '+f(g.axialBeam,2)+', 보·후프 '+n(g.checks)+'쌍의 하한 '+f(Math.min(...g.result),2)+'다. 독립 ±5를 허용하면 높이차 하한이 '+f(g.independent5,2)+'로 줄어든다.'],
   ['횡구속량','5지 투영 최대 간격 '+f(g.spacing,2)+', 축방향 한도 '+g.pitchLimit+', 패널 실측 상한 '+g.pitch+'. 폭 '+g.bc+' 기준 순기둥 필요 '+f(g.shaftNeed,2)+', 패널 필요 '+f(Math.max(...g.need),2)+' mm²다.'],
   ['안쪽 후프형','3지 투영 '+f(g.legs.full,2)+'만으로는 패널량이 부족하고 간격은 '+f(g.three,2)+'로 350을 넘는다. 5지 투영 '+f(g.legs.all,2)+'에 안쪽 후프를 산입하는 조건은 별도다. 인접 지지근 사선 순격은 최대 '+f(g.largestChord,2)+'다.']])+
  note('D16의 지그 편차는 가공과 설치를 합친 전 경로 한도다. 축별 ±1 조건에 꼬리 1 mm를 따로 더한 반례에서 같은 평면의 틈은 '+f(r.contacts.adverse.extraLength1Gap)+' mm로 미달한다.')+
  flag('순격은 지정 결속부를 제외한 값이다. 한 단에서 17쌍이 맞닿고 23개 점접촉과 길이 96.5인 선접촉 2곳이 생긴다. 150 이상 구간의 추가 지지와 밀착부의 타설성은 제작 전에 별도로 확인해야 한다.');
}

function shear(r){
 const {depth:d,critical:c,tests:q}=r;
 const values=[['원안 · 400 평형','reference400'],['재설계 · 주축','candidate'],['평형 구간 세분','refinedRatio'],
  ['총 깊이 1 더 차감','depthMinusOne'],['각 층 상한 +3','pitchPlusThree'],['각 층 상한 +4','pitchPlusFour'],
  ['순높이 10 감소','clearMinusTen'],['지그 없는 ±5 반례','freeShiftRatio'],['외곽 2지만 유효','outerOnly'],['유효깊이 437 고정','fixed437']];
 return title('전단·비틀림 계산 근거','C40  /  7,200행')+
  h(27,'인장근 도심과 예상휨강도','KDS 14 20 22 · 14 20 80 4.5.5')+
  note('면에서 100인 외곽 3본과 197부터 시작하는 13본을 구분했다. 한 축의 변형률 평면에서 인장 한계 400과 500 MPa를 모두 검사했다. 철근의 공칭면적을 사용하고 압축 철근의 응력 크기는 400 MPa 이내로 두었다.')+
  kv([['계수축력','압축 '+d.axialKN.map(v=>f(v)).join(' ~ ')+' kN이다. 바깥 3본 중 하나가 인장일 수 있는 상한 '+f(d.fy400Guard)+' kN을 넘는다. 두 방향에서 각각 인장 13본을 사용했다.'],
   ['유효깊이 d','공칭 '+f(d.d,4)+'에서 위치오차 포함 총 13을 빼고 더한다. 하한 '+f(d.dlo,4)+', 상한 '+f(d.dhi,4)+' mm다. 3층 순높이와 4d의 최소 차는 '+f(d.fourDReserve)+' mm다.'],
   ['횡근 저항','Vc = 0, φ = 0.75, fyt = 500 MPa, Av = 590 mm². 폐합 중심선 면적은 590,000 mm² 이상, 둘레는 3,200 mm 이하로 보수 평가했다. 외곽 2지에서 비틀림 몫을 먼저 차감한다.']])+
  h(28,'지배 행의 수요와 한계',c.id+' · '+c.axis+' · 횡이동 증폭 · 편심 +5%')+
  note(c.combo+'  /  P = '+f(c.P)+' kN, T = '+f(c.T,4)+' kN·m. 양단 예상휨강도 상한 합을 순높이로 나눈 값과 해석 전단력 중 큰 값을 적용했다. 보의 전달 한계로 줄이지 않았다.')+
  table(['Mpr 상한 / 단','해석 전단','Ve 설계전단','합성 응력비','횡근 합산비','잔여 전단비'],[
   [f(c.Mpr)+' kN·m',f(c.Vu)+' kN',f(c.Ve)+' kN',f(c.stress,6),f(c.flow,6),f(c.residual,6)]])+
  note('필요 d = '+f(c.dReq,4)+' mm, 여유 '+f(d.dReserve,4)+' mm. 철근량과 간격으로 역산한 층별 간격 상한은 '+d.sMax.map(v=>f(v,2)).join(' / ')+' mm다. 단면 응력은 횡근 수 증대만으로 줄어들지 않는다.')+
  kv([['설계전단력','Ve = max(Vu, 2Mpr / L) = max('+f(c.Vu)+', 2 × '+f(c.Mpr)+' / '+f(c.L,2)+') kN. 모멘트는 축력 평형을 이용한 절편 상한이다.'],
   ['단면 응력비','τ = |T| p / (1.7 S²). 합성 응력 √[(Ve / 900d)² + τ²]를 0.75 × 2√40 / 3으로 나눈다. 단위는 N, mm, MPa로 환산한다.'],
   ['비틀림 분담','한 가닥 소요량 At = |T| s / (1.7 φ fyt S). 전단 소요량 Ve s / (φ fyt d)에 2At를 더해 Av와 비교한다. 전단철근 강도 상한, 최소량과 간격도 함께 확인한다.']])+
  note('공칭 복합경로의 폐합 면적은 '+n(+r.layout.Aoh.toFixed(2))+' mm², 둘레는 '+f(r.layout.ph,2)+' mm다. 전 구간 벗어남과 변형을 실측해야 한다. 각 후프의 설계 단면적은 198.6 mm²이고 전단에 인정한 세 가닥의 투영 하한은 '+f(r.layout.legs.full,3)+' mm²다.')+
  h(29,'같은 작용력에 대한 감도','각 시험 7,200행 · 단위 mm')+
  table(['조건','초과','최대비','조건','초과','최대비'],values.slice(0,5).map((_,i)=>
   [values[i],values[i+5]].flatMap(([label,k])=>[label,n(q[k].over),f(q[k].ratio,6)])))+
  flag('원안의 400 MPa 평형과 재설계의 400 MPa 평형에 같은 총오차를 적용했다. 437 고정은 모든 인장근을 다시 가정한 대조다. 새 위치와 도심이 성립하지 않으면 0행을 적용할 수 없다.');
}

function tilt(r){
 const v=r.oblique;
 return title('양축 휨과 유효깊이의 감도','C40  /  적용 범위 미확정')+
  h(30,'주축 결과를 적용할 수 있는 범위','KDS 14 20 20 4.5 · 14 20 22 1.5')+
  note('실제 동시 부재력에 대한 기둥 축력·양축 휨의 단면 검토 '+n(r.checks.columns.rows)+'건은 최대비 '+f(r.checks.columns.ratio,6)+'다. 아래 표는 예상휨강도를 산정할 때 모멘트 방향을 바꾸고 전단용 인장근 도심을 다시 찾은 별도 시험이다.')+
  kv([['회전 중립축','최종 X·Y 각 ±2, 직교 모멘트 0에서 압축 분류 여유는 0.5 mm 초과다. 직교 성분을 ±4.53 kN·m로 넓혀도 0.1 mm를 넘는다. 해당 범위에 평형이 존재하면 성립하는 분류 조건이다.'],
   ['범위 밖','단부 7,200곳 중 '+n(r.tilt.outside)+'곳은 실제 양축 성분이 모두 4.53 kN·m를 넘는다. 이 범위까지 구간 증명을 연장하지 않았다.'],
   ['시공오차','KDS 14 20 50 표 4.2-1의 배치오차를 참고해 총 13 mm를 차감한 감도다. 이동 후 도심에서 같은 이동량을 두 번 빼지 않는다.']])+
  h(31,'예상휨 방향을 바꾼 수치 시험','단일 초기값 144,000회 · 조합별 토크 유지')+
  table(['전단용 도심 가정','공칭 초과','공칭 최대비','−13 초과','−13 최대비'],[
    ['큰 축 · 직교 고정','majorFixed'],['큰 축 · 전체 +2 이동','majorMove2'],['각 축 · 직교 고정','fixed'],
    ['동일 500 평형 · 고정','fixed500'],['두 축 비율 유지','scaled'],['동일 500 평형 · 비례','scaled500']
   ].map(([label,k])=>[label,v[k].nom.over,f(v[k].nom.peak,6),v[k].loss.over,f(v[k].loss.peak,6)]))+
  note('위 두 행은 큰 성분 방향을 선택한 단부 7,200곳이다. +2 행의 공칭 열은 이동 직후 실제 도심, −13 열은 이동으로 달라진 인장근 구성의 공칭 도심에서 총 13을 뺀 결과다.')+
  note('나머지 각 시험은 7,200행이다. 직교 고정은 반대 축의 해석 끝모멘트를 고정했고, 비례는 양단 각각의 모멘트 비를 유지했다. 500 평형은 예상강도와 같은 상태에서만 도심을 구했다. 그 외에는 400과 500 중 작은 d를 썼다.')+
  h(null,'철근 도심 분류가 달라진 경우','7,200개 비교 단위')+
  table(['감도','도심 감소','단면 응력 초과¹','해석상의 차이'],[
   ['큰 축에 +2 이동',v.majorMove2.lower,v.majorMove2.loss.stress,'외곽 D29가 인장으로 바뀜'],
   ['두 축의 직교 고정',n(v.fixed.lower),v.fixed.loss.stress,'각 축에서 반대 모멘트를 고정'],
   ['두 축의 비율 유지',n(v.scaled.lower),v.scaled.loss.stress,'두 성분을 함께 확대']])+
  note('¹ 총 깊이 차감 13 mm 기준이다. 모든 평형 표본을 다시 적분해 잔차를 확인했다. 이 값들은 한 모델에 서로 다른 작용 방향을 가정한 결과다. 주축으로 검토한 전단 7,200행에 새 부재로 더하지 않는다.')+
  note('단일 초기값의 양축 비례 730행 중 횡철근 합산비도 1을 넘는 것은 10행이다. 시공허용오차를 정할 때 단면 응력과 철근량을 각각 확인해야 한다.')+
  flag('직교 고정 '+v.fixed.loss.stress+'행과 양축 비례 '+v.scaled.loss.stress+'행 모두 합성 단면 응력이 초과한다. 이 가정이 설계에 적용된다면 후프 간격만 좁혀서는 해결되지 않는다. 초기값을 달리하면 비례 확대에서 4행이 늘어난다. 다음 쪽에 세 초기값을 비교했다.');
}

function restart(r){
 const p=r.restart,v=r.oblique;
 return title('추가 평형해와 접합부 힘 전달','C40  /  비교용 상한')+
  h(32,'중립축 초기값을 바꾼 재검산','입력 고정 · 기준값과 ±5 mm')+
  note('압축블록이 철근 위치를 지날 때 치환 콘크리트의 차감 항이 달라진다. 같은 축력과 두 모멘트 조건에도 서로 다른 평형해가 나올 수 있다. 직교 고정과 양축 비례 시험에서 초기 중립축 깊이를 세 가지로 바꿔 풀었다.')+
  table(['평형 계산','추가 해','도심 변경','2층 초과','3층 초과','전체 초과','최대비'],
   [[n(p.attempts),n(p.extraRoots),p.changedDepth,p.floors[1],p.floors[2],p.over,f(p.peak,6)]])+
  kv([['추가된 4행','직접 2차 X축, 조건 52의 C200·C210 및 조건 57의 C202·C212다. d 하한이 535.278에서 494.271 mm로 바뀌며 비가 0.945349에서 1.023780으로 높아졌다.'],
   ['지배 행','2층 C201 · X · 직접 2차 · 조건 53이다. 설계전단력 1,460.613 kN과 한계 1,406.720 kN의 차이는 53.894 kN이다. 단면 응력이 지배한다.'],
   ['중복 방지','세 초기값의 '+p.over+'행은 첫 시험 '+v.scaled.loss.over+'행을 포함한다. 모두 단면 응력이 초과하고 '+p.flow+'행은 횡근량도 초과한다. 세 가지 시작점으로 모든 평형해가 보장되지는 않는다.']])+
  h(null,'주근을 더 옮기는 대안','위치·여유 mm · 주축과 양축의 같은 조건 비교')+
  table(['모서리 / 중앙','주축 최대비','유효깊이 여유','중앙 순격 여유','양축 초과','양축 최대비'],
   r.alternatives.slice(0,2).map(t=>[t.a+' / '+t.m,f(t.principal,6),f(t.dReserve),f(t.centerReserve),t.over,f(t.ratio,6)]))+
  note('두 번째 안은 양축 초과가 줄어도 지배비가 커진다. 중앙 순격의 수치 여유는 0.034 미만이고 압축열 분류의 축력 여유는 0.040 kN 미만이다. 전체 접합부를 검증한 배근으로 채택하지 않았다.')+
  h(33,'보의 예상휨강도로 전달력을 제한할 때','KDS 14 20 80 4.5.5(1) · 조건부')+
  note('보 4,200행과 기둥 7,200행의 작용력을 대조했다. 보 면의 예상강도와 전단, 직교보 탄성 토크를 고려한다. 상하 기둥 모멘트의 상쇄를 허용하고 전달력을 반씩 나누지 않았다. 해석 계수전단력은 항상 하한으로 남긴다.')+
  table(['도심 가정','전달 제한 전','지진 조합만 제한','모든 조건에 가정','잔여 중 지진'],
   r.transfer.map((j,i)=>[i?'양축 비례':'직교 고정',j.before.reduce((a,b)=>a+b),j.quakeOnly,j.after.reduce((a,b)=>a+b),j.quake]))+
  note('모든 조건에 가정하면 양축 비례에서 3층 384행은 한도 안으로 들어온다. 2층 X축 350행은 그대로다. 이 중 248행은 비지진 조건이다. 지진 조합만 제한하면 전체 598행이 남는다.')+
  note('저축력 예제의 최대 압축력은 '+f(r.depth.axialKN[1],2)+' kN으로 0.1Ag fck = 3,240 kN보다 작다. 4.4와 4.5 적용 구분, 슬래브 유효철근, 직교보의 소성 비틀림, 접합부 항복기구는 확정하지 않았다.')+
  flag('이 계산은 방향별 평형 표본과 가정한 전달경로의 비교다. 접합부 상한을 설계에 채택하거나 734행을 350행으로 재분류하지 않는다. 1.4배 검토에도 적용하지 않는다.');
}

function limits(r){
 const {columns:x,beams:y}=r.scope,u=r.excess;
 return title('1.4배 적용 범위와 해석 대조','C40  /  자동 면제 없음')+
  h(34,'직접 2차 기본 조합의 부재·조합 쌍','KDS 14 20 20 4.4.1 · 4.4.2(2)')+
  note('공개 기준의 압축부재, 구속 보와 기타 지지부재를 확인했다. 1차와 2차의 같은 위치·축에서 절댓값을 비교하고 단면력 부호를 따로 보존했다. 변곡점 또는 작은 분모를 제외하거나 단부만으로 판정하는 공식 근거를 확인하지 못했다.')+
  wide(['근거 구분 · 중복 제외','기둥','보','합계'],
   ['같은 층·방향에 미소 단부 있음','Q 미정 · 횡이동 단부 성분 미소','Q 미정 · 단부 5% 근거만 있음','관련 방향에 Q와 단부 근거 모두 있음']
   .map((v,i)=>[v,x.routes[i],y.routes[i],x.routes[i]+y.routes[i]]).concat([['합계',x.total,y.total,x.total+y.total]]))+
  note('4·8·16분할을 각각 대조했다. 기둥에서 My만 32쌍, Mz만 88쌍, 두 축 188쌍이고 보 378쌍은 모두 Mz다. My 초과가 접합부 안에만 있는 28쌍도 순높이 안의 Mz가 초과한다. 순길이만 검사해도 686쌍이다.')+
  table(['검사 방법','기본 / 702','전체 / 3,900','전체 구간','단부','지지면','기둥 단부 5%'],
   r.counts.map((row,i)=>[i?'횡이동 증폭':'직접 2차',...row.map(n)]))+
  note('비횡구속 세장비 추정에서 22 이하인 C101·C111의 My를 가정상 제외해도 해당 8쌍은 Mz가 초과한다. 횡구속은 확인하지 않았다. 대표 단면 확대 탐색도 1차 부호 전환 선별에 한정했다.')+
  h(null,'순길이 안의 유한한 초과 지점','x는 부재 i단 기준 m · 모멘트 kN·m')+
  wide(['부재 · 조합','축','x','1차 M₁','2차 M₂','|M₂| − 1.4|M₁|'],
   r.witness.map(w=>[w.id+' · '+w.combo,w.axis,f(w.x,6),f(w.first,6),f(w.second,6),f(w.excess,6)]))+
  note('기본 '+r.finite+'쌍 모두에서 1차 값이 0이 아닌 초과 지점을 찾았다. 예를 들어 C311의 초과 구간은 i단에서 2.358509~2.379410 m이다. 해당 구간의 차이가 작더라도 비교에서 빼지 않았다.')+
  note('16분할 순길이 '+n(u.zones)+'구간을 확인했다. 최대 차이는 C301과 C311에서 '+f(u.peak,6)+' kN·m다. 0.05 이상 '+u.bins[0]+'쌍은 두 외부 해석기에서도 같았다. 0.05는 검토 순서에만 쓴다.')+
  h(35,'외부 해석기와 원장 검증','OpenSees 3.8.0 · SciPy 1.17.0')+
  kv([['동일 입력','100조건, 39부재의 양단 6성분을 1차·직접 2차·횡이동 증폭에서 해석기별 140,400개 대조했다. 별도로 부호 있는 수치 '+n(r.numbers)+'개를 기존 원장과 대조했다.'],
   ['직접 2차 차이','두 외부 해석기와 앱 사이의 단부 모멘트 차이는 7.89 × 10⁻⁸ kN·m, 1.4배 구간 경계 차이는 1.82 × 10⁻⁶ m 이내다. 단면 내력 인증 범위는 포함하지 않는다.']])+
  note('외부 해석기의 직접 2차 최대 차이는 Vy 1.61 × 10⁻⁸ kN, Vz 8.60 × 10⁻⁹ kN, T 9.02 × 10⁻¹⁰ kN·m 이내다. 이는 전체 재실행 결과다. 온라인 시험은 저장한 원장과의 대조를 포함한다.')+
  flag('686쌍은 보수적인 전 길이 비교 결과다. 개별 부재 686개로 세지 않는다. 적용판과 비교 위치에 대한 소관 부처 해석을 확인하기 전까지 판정을 유지한다.');
}

function base(r){
 const b=r.base,a=r.layout.anchorage;
 return title('정착과 전면기초의 검토 조건','C40  /  현장 확인 전')+
  h(36,'주근 96본과 보 정착','KDS 14 20 52 4.1 · 14 20 80 4.6.4')+
  table(['기둥근','좌표','일반 인장 ld','기초 여유','지붕 여유','1.25ld 기초 여유'],
   r.vertical.map(v=>[v.bar,v.x+', '+v.y,f(v.tension,2),f(v.baseMargin,2),f(v.roofMargin,2),f(v.base125,2)]))+
  note('축근 단부는 기초 −705±25, 지붕은 기준 표고 위 452.5±3이다. 안쪽 D25와 D22의 짝 중심간격은 전 길이 110 이상이다. 단부 ±50이면 D25가 12.69 mm 부족하다. 정착길이를 1.25배로 늘린 경우에도 부족하므로 특수정착 적용성을 확인해야 한다.')+
  note('보의 D13 갈고리 120개, D16 직선 180개, 관통 60개를 확인했다. 인장·압축·관통 최대비는 '+[a.tension,a.compression,a.through].map(v=>f(v,5)).join(' / ')+'다. 갈고리 꼬리 158±5의 최소 여유는 '+f(a.tail,1)+' mm다.')+
  h(37,'고정단 반력을 사용한 두께 840 전면판','지점 반력 1,200개 · 안별 1,000배치')+
  table(['크기 m','휨 X','휨 Y','띠전단','뚫림','총접지압¹','사용압¹'],
   b.plates.map(p=>[p.B+' × '+p.L,f(p.flexureX,4),f(p.flexureY,4),f(p.stripShear,4),f(p.punching,4),f(p.maxGrossKPa,2),f(p.service,2)]))+
  note('¹ kPa 단위 수요다. 지지력으로 사용하지 않는다. 기둥과 기초의 접합면 철근 분담 최대비는 '+f(b.post,5)+'다. D16 중면 깊이는 '+b.levels.map((v,i)=>v+'±'+b.errors[i]).join(', ')+', D19 망은 '+b.mesh.join(', ')+'에 ±5다.')+
  note('D19와 기둥근 수평 순격 '+f(b.clear,2)+', D16과 수직 순격 '+f(b.cross,2)+' mm다. 기초면 양쪽 첫 후프의 외면 거리는 최대 '+f(b.whole,1)+'다. 단부 피복 '+b.endCover+'±25일 때 h + ld 연장 여유는 하부 '+f(b.margin[0])+', 상부 '+f(b.margin[1])+' mm다. ±50이면 상부가 '+f(-b.top50)+' mm 부족하다.')+
  kv([['수평망 기준','기둥 중심 양쪽의 D19 조정 위치는 55, 118, 410, 480, 550, 720 mm다. 망 평면은 ±1, 기둥군과 전면판의 상대 이동은 각 축 ±10 mm로 두었다.'],
   ['단위폭 검토','모든 1 m 구간에 6본 이상을 배치했다. 최소 유효깊이 592 / 672 mm, 휨강도 340.090 / 386.847 kN·m/m다. 총접지압과 사용압은 별도 하중조건이다.'],
   ['독립 대조','판의 휨에 관한 Ritz 해 최대비는 직사각형 '+f(b.plates[0].ritz,5)+', 정사각형 '+f(b.plates[1].ritz,5)+'다. 균등배근과 유효폭 배분은 추가 확인이 필요하다.']])+
  h(38,'설계 전환 전 확인란','서명과 실측 기록 필요')+
  wide(['확인 사항','조치·근거 번호','담당 / 일자'],[
   ['유효깊이·1.4배 해석·프로젝트 적용 기준','',''],['겹침후프·실측·묶음·피복·지붕 정착','',''],['지반 지지력·침하·판 상호작용·균열','','']])+
  flag('실제 건물의 지반자료와 제작 검측값이 없다. 전면판은 독립기초의 대안 검토다. 계산 결과를 시공용 설계도서로 이관하지 않는다.');
}

export function sheets40(){
 const r=verified40();
 const content=[result,steel,levels,shear,tilt,restart,limits,base].map(fn=>fn(r));
 const joined=content.join('');
 assert.doesNotMatch(joined,/NaN|undefined|Infinity|file:\/\//);
 for(const word of ['4,800 → 0','0.997272','686','300행','730행','734행','350행','66,224','21,600','설계·제작 보류'])assert(joined.includes(word),word);
 return {content,id:r.source,geometry:r.geometry};
}
export function report40(){
 const {content,id,geometry}=sheets40(),pages=framePages(content,id);
 return {ok:true,template:DANB_TEMPLATE,title:'40 MPa 기둥 배근 재설계 / C40 단비 계산서',pages,
  sourceHash:id,geometry,contentHash:createHash('sha256').update(pages.join('')).digest('hex'),
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',designTransferAllowed:false,
  fabricationApproved:false,adopted:false,groundVerified:false};
}
