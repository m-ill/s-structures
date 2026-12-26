// Compact appendix to the R36 DANB report. Same templates and offline fonts.
// The reviewed data is generated from separate checks and never a live book.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {DANB_TEMPLATE,cover,header,table,keyValues,note,framePages} from '../../src/report/danb/reportKit.js';
import {fit36,fitHash,fitSchedule} from './rc36-fit-model.mjs';

const ink='#123249',grey='#597184',line='#b9cbd3',green='#116d64',orange='#a84a21';
const svg=(height,label,s)=>`<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}" viewBox="0 0 680 ${height}" style="width:100%;display:block">${s}</svg>`;
const rect=(x,y,w,h,color)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${color}"/>`;
const text=(x,y,t,n=12,c=ink,a='start')=>`<text x="${x}" y="${y}" font-size="${n}" fill="${c}" text-anchor="${a}">${t}</text>`;
const path=(d,c,w=1)=>`<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const f=(v,n=3)=>v.toFixed(n);
const pair=(r,fn)=>[fn(r.methods.direct),fn(r.methods.sway)];
const paths=['직접 2차','횡이동 확대'];
function review(r){
 const {R35:a,ALT3:b,ALT4:c,changed}=r.comparison.partitions;
 const n=t=>t.columns.both+t.columns.single;
 const row=(t,name)=>[name,t.beams.one+t.beams.two,n(t),t.columns.both,t.span,t.sampled.length];
 return cover({title:'3층 RC 배근 재검산',badge:'미채택',project:'S-Structures · FIT36',key:'비교',value:'R36 계산서 별책',
  big:[['원안 내부 초과',r.comparison.memberCases,'건','R35 · 기본 18조합'],['배근 대안 초과',r.methods.direct.basicPairs,'건','직접해 · 702쌍']],
  sub:[['보 지지면',r.beams.faces,'면'],['보 CT 겹침',r.beams.ctClashes,'쌍'],['구속 보류',r.columns.secondStorey.outerOnlyPanelNg,'곳'],
   ['단부 5% 초과',r.methods.direct.column5.over,'건'],['부분 접촉',16,'회'],['원안 반영',0,'건']]})+
  header(1,'692건 추적','같은 축 · 같은 위치 · 1.4배')+
  table(['골조','보 초과','기둥 초과','기둥 양축','순경간 포함','8등분점만 검사'],[row(a,'R35'),row(b,'ALT3 / FIT36'),row(c,'ALT4 · 기각')])+
  note('보 378쌍에서 모두 1차 모멘트가 0인 위치에 2차 모멘트가 남는다. FIT36 기둥은 26개 축에서 초과가 사라졌으나 '+changed+'쌍은 다른 축이 초과한다. 단순 8등분점 검사로 바꾸면 대부분을 놓친다.')+
  note('FIT36 기둥 C101·C201의 MIN-EX-P와 C111·C211의 MIN-EX-N에서만 두 축의 초과가 사라졌다. 이 네 쌍에 ±5% 편심을 준 8조건에서는 모두 My 초과가 남았다.',true)+
  header(2,'FIT36의 100조건 재검산','KDS 14 20 20 · 4.4')+
  table(['방법','기본 702쌍','전체 3,900쌍','기둥 단부 5%','전체 단부 1.4배'],pair(r,t=>
   [t===r.methods.direct?paths[0]:paths[1],t.basicPairs,t.pairs,t.column5.over+' / 7,200',t.end.over+' / 15,600']))+
  note('가력점, 구조 단면, 질량과 지점은 ALT3와 같다. 보 주근 위치와 기둥 띠철근을 바꾸고 강도는 다시 계산했다. 횡구속 조건과 장주효과 생략은 승인하지 않았다.')+
  header(3,'대안에서 바뀐 부분','상세와 해석 입력 분리')+
  keyValues([['1층 보','옆면 주근 48개 이동','단면치수와 철근 개수·지름 유지'],
   ['보 연결철근','21개 보 양단 42면','접합부 안쪽 횡보강과 분리'],
   ['기둥 횡보강','D13, 56 / 40 / 38단','2층 기둥 6개에 각 2단 추가'],
   ['기초 접촉','경로별 16 / 600회 부분 접촉','현장 지반 정수와 지지력 확인 전']])+
  note('검산용 예제다. 원본 NG와 미검토 상태를 유지하며 편집 중인 설계나 제작용 배근표에 적용하지 않는다.',true)+
  header(0,'686건 단면안을 기각한 이유','ALT4 · 동일한 하중 조합')+
  table(['골조','기본 직접 / 확대','전체 직접 / 확대','기둥 단부 5%','기초 부분 접촉'],[
   ['R35','692 / 474','3,868 / 2,824','8 / 50','8 / 8'],
   ['FIT36','688 / 454','3,844 / 2,744','16 / 24','16 / 16'],
   ['ALT4','686 / 504','3,836 / 2,932','64 / 76','16 / 20']])+
  note('ALT4는 X보 행별로 단면을 달리하고 자중과 지진력을 다시 계산했다. C301·C311의 MAX-EX-P·N 두 건도 사라졌으나, 확대법 초과가 188건 늘고 18곳에서 후프량 부족과 철근 간섭이 확인됐다.');
}

function elevation(r){
 const model=fit36(),h=x=>299-.405*x;
 const levels=r.columns.stories[0].levelsMm;
 let s=rect(38,h(650),342,650*.405,'#f0f6f7');
 s+=text(48,21,'1층 패널 입면',14,ink)+text(375,21,'하단 기준 · mm',12,grey,'end');
 for(const a of [0,650])s+=path('M38 '+h(a)+'h342',grey,1.5)+text(29,h(a)+4,a,11,grey,'end');
 for(const [id,x,c,align]of [['BX10',115,green,'end'],['BY100',295,orange,'start']]){
  const bars=model.designDetails.reinforcement.find(d=>d.memberId===id).bars;
  const rows=[...new Set(bars.map(t=>t.y*1000+325))].sort((a,b)=>a-b);
  for(const v of rows){
   s+=dot(x,h(v),4.2,c)+dot(x+15,h(v),4.2,c);
   s+=text(x+(align==='end'?-10:25),h(v)+4,f(v,1),11,c,align);
  }
 }
 for(const a of levels){
  s+=path('M147 '+h(a)+'H276',ink,1.8);
  for(const v of [a-14,a+14])s+=path('M159 '+h(v)+'H266',grey,.9);
 }
 s+=text(92,319,'X보 주근',12,green,'middle')+text(211,319,'후프와 CT',12,ink,'middle')+text(325,319,'Y보 주근',12,orange,'middle');
 const y=v=>262-(v-456)*2.72;
 s+=text(406,21,'6단 교차부 확대',14)+text(406,42,'단면 높이 493 mm 부근',12,grey);
 for(const [z,name,c]of [[521.349638529,'Y보 상부근',orange],[507,'CT +14',grey],[493,'외곽후프',ink],[479,'CT −14',grey],[465,'X보 측면근',green]]){
  const pos=y(z);
  s+=rect(415,pos-6.35*2.72,70,12.7*2.72,c)+text(497,pos+4,name,12,c)+text(661,pos+4,f(z,2),12,ink,'end');
 }
 s+=text(412,286,'중심 간격 14.0 − 철근 지름 12.7',12,grey);
 s+=text(412,309,'표면 여유 1.30 mm',15,orange);
 return svg(328,'1층 보 주근과 패널 횡보강의 상대 높이',s);
}
function detailing(r){
 const b=r.beams,d=r.columns.secondStorey,stories=r.columns.stories;
 return header(4,'1층 주근과 횡철근의 간섭','상대 높이 도식 · 제작도 아님')+
  elevation(r)+note('왼쪽은 주근 한 쌍의 실제 높이와 후프 8단을 나란히 그렸다. 수평 위치와 굵기는 도식이다. 오른쪽은 철근 지름을 높이 방향 축척에 반영한 투영이다.')+
  table(['보 방향','국부 y 좌표 (mm)','측면근 수','CT 오프셋 (mm)'],[
   ['1층 X','−152.5, −55, 42.5, 140','3 × 8','−11, −21.5, −11, −21.5'],
   ['1층 Y','−96, 1.5, 99','4 × 6','−21.5, −11, −21.5'],
   ['2·3층','기존 주근 유지','14개 보','각 가닥 −21.5']])+
  note('주근 12,654쌍의 최소 이격 '+f(r.longitudinal.leastMM)+' mm, 검산 기준 '+f(r.longitudinal.requiredMM)+' mm. 직선정착 336건과 관통 60건의 최대 검토비는 '+f(r.anchorage.straightRatio)+'와 '+f(r.anchorage.throughRatio)+'다.')+
  header(5,'조립과 경계','연결철근 전단 기여 0')+
  table(['검산','수량','판정 범위'],[
   ['보 양단',b.faces+'면 · 1,078단','후프·연결철근 세트 끝 최대 48.265 mm'],
   ['연결철근 간섭','1층 884 → '+b.ctClashes+'쌍','보 전체 3,792개, 갈고리 접촉 7,584건'],
   ['기둥과 패널',d.levels+'단 · '+d.interfaces+'곳 전이','교대 및 동일 피치 불일치 '+d.mismatches+'건'],
   ['패널·보 철근','29,568쌍','층별 하한 '+stories.map(t=>f(t.minBeamGapMm,2)).join(' / ')+' mm']])+
  header(0,'기둥과 패널 연결부','패널 하단부터 후프 중심까지 · mm')+
  table(['층','패널 높이','단수','후프 중심 높이'],stories.map(t=>[t.level,[650,810,825][t.level-1],t.levelsMm.length,t.levelsMm.join(' · ')]))
   .replace('<thead>','<colgroup><col style="width:7%"><col style="width:15%"><col style="width:9%"><col style="width:69%"></colgroup><thead>')+
  note('기둥과 패널에서 CT1~3은 후프보다 14 mm 위, CT4~6은 14 mm 아래에 둔다. 135°·90° 갈고리를 단마다 교대한다. 패널 경계에서 첫 단과 끝 단을 각각 28.5 mm 안쪽에 둔다.')+
  note('1층 보 주근을 유지한 채 후프와 CT 위치만 바꾸면 여유 상한이 1.388 mm 미만이다. 양쪽 각 1 mm를 가정하면 간섭을 배제할 수 없다. 마디 외경과 시공 순서를 포함한 실물 검토가 필요하다.',true);
}

function reserves(r){
 const a=r.stress.slice(0,5),b=r.stress.slice(5,10),rows=r.columns.stories;
 const baseline=.94,maximum=1.018;
 const at=v=>62+(v-baseline)/(maximum-baseline)*514;
 let s=text(6,19,'유효깊이 감소',11,grey)+text(166,19,'2층 38단',12,orange)+text(241,19,'2층 40단',12,green)+
  text(at(1),18,'한계 1.0',12,ink,'middle')+text(669,19,'최대 검토비',11,grey,'end');
 for(const x of [.95,.96,.97,.98,.99,1,1.01])s+=path('M'+at(x)+' 32V180',x===1?ink:line,x===1?1.6:.65)+text(at(x),197,f(x,2),11,grey,'middle');
 for(const [i,t]of a.entries()){
  const y=47+30*i,u=b[i].ratio;
  s+=text(6,y+4,t.loss+' mm',11,ink)+path('M'+at(u)+' '+y+'H'+at(t.ratio),line,2)+
   dot(at(u),y,4.5,green)+dot(at(t.ratio),y,4.5,orange)+text(610,y+4,f(t.ratio,4),11,orange,'middle')+
   text(658,y+4,f(u,4),11,green,'middle');
 }
 return header(6,'기둥 전단과 동시 비틀림','KDS 14 20 22 · 4.3~4.5')+
  note('콘크리트와 연결철근의 전단 기여를 모두 0으로 두고 D13 외곽 후프 두 가닥을 사용했다. 두 경로의 각 기둥·축·하중조건에서 전단과 동시 비틀림을 계산했다.')+
  table(['구분','1층','2층','3층','직접 최대','확대 최대'],[
   ['기존 순구간','56단','38단','38단',...pair(r,v=>f(v.column.ratio,6))],
   ['2층 보강','56단','40단','38단',...pair(r,v=>f(v.denser.ratio,6))],
   ['피치 (mm)',...rows.map(t=>f(t.columnPitchMm)),'3,600회','3,600회']])+
  header(7,'후프 간격을 5 mm 늘린 시험','각 조건 7,200회')+
  svg(206,'간격과 유효깊이 오차를 가정한 전단 검토비',s)+
  table(['유효깊이 감소',...a.map(t=>t.loss+' mm')],[['38단 초과',...a.map(t=>t.over)],['40단 초과',...b.map(t=>t.over)]])+
  note('각 해석의 축력·전단력·비틀림을 유지한 내력 민감도다. 유효깊이가 실제로 변할 때의 소성모멘트와 작용력 변화는 포함하지 않았다. −5 mm에서 보강안 최대는 '+f(b[4].ratio,6)+'이다.')+
  header(8,'횡구속량은 별도 검토','KDS 14 20 80 · 4.5.4 및 4.6.2')+
  table(['패널','최대 피치 (mm)','방향별 소요 (mm²)','외곽 (mm²)','더 필요한 CT'],rows.map(v=>
   [v.level+'층',f(v.pitchMm,1),f(v.requiredMm2,1),'253.4',v.extraCtPerAxis+'가닥 / 방향']))+
  keyValues([['구속 소요면적','4.19256 × 피치(mm)','감량 없는 방향별 면적, D13 한 가닥 126.7 mm²'],
   ['주근 접촉','기둥·패널 11,952회','D13 갈고리 연장 76.2 mm 이상, 안쪽 반지름 25.4 mm 이상'],
   ['기둥 전이','30곳에서 불일치 0','모든 단과 경계에서 CT 방향과 간격을 확인'],
   ['형상 여유','평행면 하한 '+f(r.columns.secondStorey.allParallelMm)+' mm','이 기준으로 일반 CT 교차부의 시공 여유를 보증할 수 없음']])+
  note('기둥 순구간의 외곽 후프 두 가닥은 단면적 253.4 mm²로, 2층 보강 후 소요량 237.93 mm² 이상이다. 피치가 5 mm 늘면 소요량은 258.89 mm²로 증가한다.')+
  note('외곽만 인정하면 최대 60.440 mm다. 기둥 순구간도 피치를 5 mm 늘리면 18개 모두 이 값을 넘는다. 전단 검토만으로 구속 자격을 부여할 수 없다.',true);
}

function conclusions(r){
 const d=r.methods.direct,s=r.methods.sway;
 const ratio=(name,get,n)=>[name,f(get(d),6),f(get(s),6),n];
 return header(9,'옆면 주근 이동 후 재해석','KDS 14 20 20 및 14 20 80')+
  table(['검토비','직접 2차','횡이동 확대','경로당 범위'],[
   ratio('기둥 양단 단면',v=>v.sections.column,'1,800쌍'),
   ratio('보 휨 극값',v=>v.sections.beam,'5,932위치'),
   ratio('보 전단·비틀림',v=>v.beam.ratio,'2,100쌍'),
   ratio('강기둥·약보 비교',v=>v.flexure.ratio,'36면 × 100조건'),
   ratio('접합부 전단 상한',v=>v.panel.ratio,'36면 × 100조건'),
   ratio('초과점 단면',v=>v.points.ratio,'6,444 / 3,876점')])+
  note('강기둥 검산은 1.2 × 보 설계강도 합을 기둥 설계강도 합으로 나눴다. 축력 적용 문턱을 넘은 경우는 없지만 두 부호의 보수적 비교도 남겼다. 슬래브 철근은 고려하지 않았다.')+
  note('접합부는 보의 모든 주근에 1.25fy를 적용하고 기둥 전단이 불리하게 더해지는 경우를 비교했다. 별도의 패널 구속 증가는 인정하지 않았다. 초과점 단면 검토비가 작아도 1.4배 초과는 유지한다.',true)+
  header(10,'외부 해석 대조','OpenSees 3.8.0 · SciPy 1.17.0')+
  table(['경로','축별 구간','합성 포함 구간','최대 경계차 (mm)'],pair(r,t=>[
   t===d?paths[0]:paths[1],t.points.count,t.includingVectorIntervals,t.solverBoundaryMm.toExponential(4)]))+
  note('두 해석기로 바뀐 입력 100조건을 다시 계산했다. 같은 해석기에서 ALT3와 비교한 부재력·반력 및 구간 수치가 일치했다. 합성 모멘트 구간은 진단에만 사용했다.')+
  header(0,'횡구속 조건에 따른 세장비','KDS 14 20 20 · 4.4')+
  table(['모델','정의된 Q 최댓값','Q 미정·5% 초과','구속 k=1','비구속 k 추정'],['R35','FIT36','ALT4'].map(k=>{
   const {summary:s,details}=r.limits[k],span=v=>v.map(x=>f(x,2)).join(' ~ ');
   return [k,f(s.maxQ,6),details.reduce((n,t)=>n+t.withoutQOverFive,0),span(s.braced),span(s.sway)];
  }))+
  note('모델마다 600개 층·방향·조건 중 264개에서 Q를 계산했다. 층전단력이 0인 336개는 미정이다. FIT36은 층전단력이 0이어도 120개 조건에서 수평하중 해의 층간변위가 남았다.')+
  note('각 모델의 3,600개 기둥축에서 구속을 가정하면 생략 한계 이내이고 비구속 가정에서는 모두 22를 넘었다. 추정 k는 접합부 강성비를 사용한 비교값으로 설계용으로 확정하지 않았다.')+
  table(['FIT36','1층','2층','3층','가정'],['X','Y'].map(direction=>{
   const t=r.limits.FIT36.details.filter(v=>v.direction===direction);
   return [direction+'방향 비지지길이',...t.map(v=>f(v.clear[0]*1000,1)),'해당 방향 보춤 · mm'];
  }))+
  note('같은 층에서도 서로 다른 방향의 보춤을 구분했다. 비지지길이를 양축 모두에 가장 깊은 보춤으로 계산하면 R35에서 한계 22에 대한 분류가 200개 축·조건에서 달라진다.')+
  header(11,'설계 이관 전 확인할 항목','보류 상태 유지')+
  keyValues([['횡구속과 장주','축별 적용 조건','유효길이와 층별 구속, 1.4배 검토 위치 확정'],
   ['횡철근','간격과 정착','실제 갈고리 고정, 내진 자격, 공차와 조립 순서'],
   ['기초','지반 보고서 필요','부분 접촉, 지지력, 침하와 반력별 독립 검산'],
   ['기록','입력 '+fitHash.slice(0,12),'기둥·패널 배치 '+fitSchedule.slice(0,16)]])+
  note('이 문서는 시험용 별책이다. 현장 조건과 독립 검토가 확인될 때까지 구조설계 승인 및 제작 전달을 보류한다.',true);
}

export function fitReport(){
 const r=JSON.parse(readFileSync(new URL('../../verification/evidence/rc36/fit-review.json',import.meta.url)));
 assert.equal(r.analysisModel,fitHash);assert.equal(r.transverseSchedule,fitSchedule);
 assert.deepEqual([r.status,r.designTransferAllowed,r.fabricationApproved,r.groundVerified],
  ['REVIEW_REQUIRED',false,false,false]);
 const pages=framePages([review,detailing,reserves,conclusions].map(fn=>fn(r)),fitHash);
 assert.doesNotMatch(pages.join(''),/NaN|undefined|Infinity/);
 return {ok:true,title:'3층 RC 배근 재검산 · FIT36',template:DANB_TEMPLATE,pages,sourceHash:fitHash,
  status:r.status,designTransferAllowed:false,fabricationApproved:false,groundVerified:false,
  engineeringQualification:'NOT_ESTABLISHED'};
}
if(import.meta.main){
 assert.deepEqual(process.argv.slice(2),['--check']);
 const report=fitReport();assert.equal(report.pages.length,4);
 console.log(JSON.stringify({ok:true,template:report.template,pages:report.pages.length,status:report.status}));
}
