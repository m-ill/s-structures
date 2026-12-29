// Independent DANB studies. Pages 7, 9 and 10 identify separate models.
// The reference analysis, quantities and approval state are frozen.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {C39} from '../../src/design/rc39/model.js';
import {reference39} from '../../src/design/rc39/reference.js';
import {validate39} from '../../src/design/rc39/packet.js';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {DANB_TEMPLATE,esc,cover,framePages,header as head,keyValues,note,table} from '../../src/report/danb/reportKit.js';
import {exportField39} from './rc39-field-ledger.mjs';
import {sheets40} from './rc40-report.mjs';
import {axes39} from './rc39-axes.mjs';
import {gridAudit39} from './rc39-grid.mjs';

const fixed=(x,n=2)=>{assert.ok(Number.isFinite(x));return x.toFixed(n)};
const kv=rows=>keyValues(rows).replaceAll('<td class="k">','<td class="k" style="width:23%">')
 .replaceAll('<td class="v">','<td class="v" style="width:77%;text-align:left">');
const entries=(caption,rows)=>note(caption)+table(['확인 항목','기준 또는 조건','실측 범위','근거·기기 번호'],
 rows.map(row=>[...row,'','']));
const num=x=>x.toLocaleString('en-US');
const flag=v=>note(v,true);
const hash=x=>createHash('sha256').update(x).digest('hex');
const ink='#16344b',muted='#446077',accent='#006b62',amber='#99451d',line='#b8cbd4';
const text=(x,y,v,anchor='middle',color=ink,size=13)=>
 '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+color+'" font-weight="600" font-size="'+size+'">'+esc(v)+'</text>';
const bar=(x,y,w,h,color)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+color+'"/>';
const chart=(height,label,body)=>'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+esc(label)+
 '" style="width:100%;display:block" viewBox="0 0 680 '+height+'">'+bar(0,0,680,height,'#f2f7f9')+body+'</svg>';

function endReview(s,d){
 const {basic:b,all:t}=s.summary[1];
 const bands=[['양축 근거','TWO_ROUTES','두 축에 단부 또는 층 지수 근거가 있다.'],
  ['감소 확인','DELTA_ONLY','Q가 없고 모멘트 크기가 5% 넘게 감소한 단부가 있다.'],
  ['횡이동 미소','QUIET','한 방향에서 횡이동에 따른 성분만 미소하다.'],
  ['미소점','TINY','같은 층·방향의 단부 중 1·2차 값이 모두 미소한 점이 있다.']];
 const groups=bands.map(([tag,k])=>[tag,b.collated[k]]);
 const comp=d.comparison.direct;
 return cover({title:'시공오차와 횡구속 · 추가 검산',badge:'대안별 검토 · 미채택',project:'C39  /  40 MPa 재설계는 11쪽부터',key:'검토 범위',value:'3층 RC 합성 골조',
  big:[['1.4배 초과',comp.before.basic.over+' → '+comp.after.basic.over,'쌍','직접 2차 · 기본 18조합'],
   ['기둥 추적',b.tracked,'쌍','보 '+comp.after.basic.beams+'쌍은 별도']],
  sub:[['5% 증가 초과',t.increasesOver5,'점'],['미소 단부',t.nearZero,'점'],['기본 구간',num(comp.after.basic.intervals),'개'],['구간 증가',comp.after.basic.intervals-comp.before.basic.intervals,'개'],['자동 면제','없음','']]})+
  head(1,'기둥에서 추가로 확인할 근거','KDS 14 20 20 · 4.4.1, 4.4.2, 4.4.5')+
  note('단위는 부재와 하중·편심 조건의 쌍이다. 기본 18조합은 전체 100조건에 포함된다. 미소점, 횡이동 미소, 감소 확인, 양축 근거 순으로 한 번씩만 집계했다. 보의 판정으로 확대하지 않는다.')+
  table(['기둥 분류','기본','전체','해당 부재가 속한 층의 두 방향'],bands.map(([label,k,txt])=>[label,b.collated[k],t.collated[k],txt]),false)+
  chart(70,'기본 조합 기둥 308쌍의 근거 구분',(()=>{
   let x=12,out='';
   for(const [i,[title,n]]of groups.entries()){
    if(!n)continue;
    const w=656*n/b.tracked;
    out+=bar(x,12,w-2,14,[accent,amber,'#35659b',amber][i])+text(x+w/2,50,title+' '+n+'쌍');
    x+=w;
   }
   return out;
  })())+
  head(2,'단부의 증가와 감소','기둥 18개 × 두 축 × 양단 × 100조건')+
  kv([['단부 5%','|M₂| − 1.05 |M₁|로 비교했다. 기본 '+num(b.ends)+'점, 전체 '+num(t.ends)+'점이다.'],
   ['미소점 분리','두 값이 모두 10⁻⁹ kN·m 이하인 '+t.nearZero+'점은 비율을 만들지 않았다. 나머지 '+num(t.ends-t.nearZero)+'점의 최대비는 '+fixed(t.maxRatio,6)+'이다.'],
   ['변화량 대조','|M₂ − M₁|이 1차 크기의 5%를 넘은 '+t.absoluteChangesOver5+'점은 전부 감소다. 이 중 '+t.absoluteChangesOver5WithoutQ+'점은 층전단력이 0에 가까워 Q가 미정이다.'],
   ['층·방향','600건 중 Q와 단부 근거가 함께 있는 '+t.both+'건, 단부만 있는 '+t.endsOnly+'건, 횡이동 모멘트가 미소한 '+t.unexcited+'건이다.']])+
  table(['모멘트 크기 비교','단부 수','미소점','최대 2차 / 1차','5% 초과 감소'],
   [b,t].map(e=>[e.base?'기본 18조합':'전체 100조건',num(e.ends),e.nearZero,fixed(e.maxRatio,6),e.absoluteChangesOver5]))+
  note('모멘트와 단부 수치는 8분할 값이다. 전체 구간의 1.4배 추적은 별도다. 기본 686쌍의 초과 구간은 1,140개로 이전보다 6개 늘었다. 1차 모멘트 영점 밖에서도 초과하는 비교점이 있다.')+
  flag('4·8·16분할에서 분류가 같았다. 횡구속 가정에서 세장비는 최대 '+fixed(t.maxBracedSlenderness,3)+'이지만 실제 구속조건과 1.4배 비교 위치의 공식 해석은 미확정이다. 부재 내부 초과를 해제하지 않는다.');
}

function cageStudy(j,d){
 const both=[d.strength.direct,d.strength.sway],dense=both.flatMap(r=>r.dense.floors);
 const peak=(rows,k)=>Math.max(...rows.map(t=>t[k]));
 const over=(rows,k)=>num(rows.reduce((a,t)=>a+t[k],0));
 const cols=both.map(r=>r.column);
 assert.ok(both.every(x=>x.dense.depth===437&&!x.dense.applied&&!x.dense.qualified));
 assert.equal(over(dense,'combinedOver'),'4,800');
 const a=j.aggregate;
 const rows=j.depthCases.filter(r=>r.j<1.25);
 return head(3,'기둥 한 단의 이격과 조립 오차','KDS 14 20 01 · 3.1.1 / 14 20 50 · 4.2.2')+
  note('단위 mm. 기둥 900 × 900, 횡근 D16, 주근 4-D29 및 12-D25. 18개 접합부에 적용한 기본 가정은 골재 20과 지그 안의 각 점 이동 반경 j = 1이다. 최종 위치오차는 조립 오차까지 포함해 5 이내다.')+
  kv([['지배하는 두 철근','중앙 연결철근의 135° 꼬리 끝과 면 중간 연결철근 몸통이 '+fixed(j.controlling[0].angle,3)+'°로 만난다. 의도된 결속점은 제외했다.'],
   ['간격 하한',fixed(j.nominal,4)+' − 2 × 1 = '+fixed(j.nominal-2,4)+'이다. 두 점의 이동을 이미 반영했다.'],
   ['비교 기준','골재 조건 4G/3과 25 중 큰 값으로 비교한다. 비평행 철근까지 25를 적용한 것은 추가 가정이다.']])+
  chart(149,'골재 최대치에 따른 j 1 mm에서 간격 여유',text(15,23,'골재 최대치', 'start',muted)+text(655,23,'여유 mm','end',muted)+a.map((g,i)=>{
   const y=36+27*i;
   return text(16,y+12,'G'+g.G,'start')+bar(116,y,435,14,'#e2ebef')+
    bar(116,y,435*g.margin/2,14,i?accent:amber)+text(653,y+12,fixed(g.margin,4),'end',i?ink:amber);
  }).join(''))+
  table(['골재 G','4G/3','비교 하한','간격만 본 j 상한','j = 1 여유'],a.map(g=>
   [g.G,fixed(g.grain,3),fixed(g.blanket,3),fixed(g.clearanceOnlyLimit,4),fixed(g.margin,4)]))+
  head(4,'유효깊이가 먼저 달라지는 경계','축력 최소 '+fixed(j.least,5)+' kN')+
  note('공통 지그 오차를 바꿔 예상강도 인장근에서 d 하한 약 555.17을 입증하지 못하는 행을 셌다. 입증이 안 되는 행을 전단강도 초과로 단정할 수 없다.')+
  table(['j mm','인장 전환 경계 kN','하한 미입증 / 7,200행'],rows.map(v=>[fixed(v.j,3),fixed(v.P,5),v.unproved]))+
  kv([['C312 단면','MIN-EY-N, 편심 +5%, 직접해 X축에서 j = 1.035 → 1.036으로 바꾸면 인장근은 '+j.sections.map(s=>s.tensile).join(' → ')+'본, 인장근 도심은 '+j.sections.map(s=>fixed(s.d,2)).join(' → ')+'로 변한다.'],
   ['기준안 유지','G19로 바꾸는 가정에서 남는 이격은 '+fixed(a[1].margin,4)+'이나 지그를 풀 수 없다. 공급 배합, 입도, 강도, 다짐, 결속부 및 리브 외경을 확인해야 한다.']])+
  table(['기둥 가정','비교 항목','최대비','초과 행'],[
   ['예상강도 · 기존','전단·비틀림',fixed(peak(cols,'stress'),5),over(cols,'over')],
   ['d = 437 · 조밀','전단 단독',fixed(peak(dense,'ratio'),5),over(dense,'over')],
   ['d = 437 · 조밀','전단·비틀림',fixed(peak(dense,'combined'),5),over(dense,'combinedOver')]])+
  note('조밀안은 2·3층 순기둥을 각 33등분한 별도 계산이다. 단독 비교는 비틀림 문턱 적용과 연결철근 2지의 기여를 가정한다. 같은 7,200행의 비교 결과를 합산하지 않는다.')+
  entries('검측 기록용 빈칸 · 측정값에 기기 불확도와 가공·조립 오차를 포함한다.',[
   ['조립 지그 / 최종','점별 1 / 총 5 이내'],['패널 간격 증가','3 이내'],['G20 비접촉 순격','80/3 이상']])+
  flag('기둥 연결철근의 중앙 가닥은 전단에 산입하지 않았다. 외곽 폐합과 면 중간 두 가닥의 유효성, 횡구속 상세 인정 및 실제 시공 정밀도가 미확인이다.');
}

function hookStudy(t){
 const x=t.summary,w=t.counterexamples;
 const regions=[['1층 X 보 상·하',t.ranges.old],['그 밖의 보수안',t.ranges.retain],['그 밖의 확대안',t.ranges.wide]];
 const at=v=>171+32*(v-57);
 return head(5,'보 연결철근의 90° 자유단','KDS 14 20 50 · 4.1 / 14 20 80 · 4.4.3')+
  note('단위 mm. D10의 공칭 지름 9.53에 6을 곱한 '+fixed(w.sixDb)+'을 비교 하한으로 가정했다. 135° 꼬리는 80±5, 보 지그 내부 각 점 ±2, 최종 이동 5와 폐합부 상대 이동 1을 함께 유지한다.')+
  kv([['1층 X 보 1·3번',num(x.fixed)+'본은 57.7±0.3을 유지한다. 전이부가 가깝고 지그 안에서 확보되는 상한은 약 '+fixed(w.upperWithReserve,3)+'이다.'],
   ['그 밖의 2,814본','1층 X 보 2번 186본과 나머지 보 2,628본을 별도로 계산했다. 검토한 두 안 모두 자유단 직선부만 바꾼다.']])+
  chart(153,'90도 꼬리의 길이 범위',text(16,23,'측정 구간','start',muted)+
   text(at(w.sixDb),23,'6db','middle',amber)+text(657,23,'기준 길이 ± 오차','end',muted)+
   bar(at(w.sixDb)-1,30,2,111,amber)+regions.map(([name,[lo,v,hi]],i)=>{
    const y=45+i*39;
    return text(16,y+9,name,'start')+bar(at(lo),y,at(hi)-at(lo),11,i?accent:amber)+
     bar(at(v)-1,y-5,2,21,ink)+text(655,y+10,v+' ± '+Number(fixed(hi-v,1)),'end');
   }).join(''))+
  table(['대상','하한','상한','6db 초과 여유','총 길이 변화'],regions.map(([v,[a,,b]],i)=>
   [v,a,b,fixed(a-w.sixDb),i?'+'+fixed(t.addedLengthM[i-1],3)+' m':'유지']))+
  head(6,'교대 배치와 비접촉 이격','보 21개 · 횡보강 '+num(x.sets)+'단')+
  table(['보','단수','기존 유지 본수','변경 검토 본수','보수안 최소','확대안 최소'],t.cases.map(c=>
   [c.key,c.sets,c.fixed,c.sets*3-c.fixed,fixed(c.retainInside,3),fixed(c.inside,3)]))+
  note('X1은 1층 X 보를 뜻한다. 같은 단의 비접촉 이격 하한을 두 안에서 비교했다. 교대 방향과 마주 보는 인접 단, 폐합, 피복, 주근 지지 및 결속점 '+num(x.contactPoints)+'곳을 함께 검토했다.')+
  kv([['보수안','61.5±4에서 여섯 단면의 기존 이격 하한을 모두 유지한다. 63±5 확대안은 X2·X3에서 여유가 줄어든다.'],
   ['미달 반례','1층 X 보 상·하까지 68로 바꾸면 지그 오차 차감 전에도 '+fixed(w.free68,3)+'으로 골재 요구 26.667에 미달한다.']])+
  entries('검측 기록용 빈칸 · 아래 두 범위는 혼용 대안의 해당 그룹에만 적용한다.',[
   ['X1 상·하 372본','57.4~58.0'],['기타 2,814본','57.5~65.5'],['폐합부 상대 이동','1 이내']])+
  flag('보에서의 6db 적용과 갈고리 교대, 일면 슬래브 구속, 실제 가공·검측이 미확정이다. 측정 불확도를 포함해야 한다. 물량 변화가 생기므로 대안을 최종 골조에 적용할 경우 자중과 강도를 다시 계산한다.');
}

function matStudy(g){
 const sel=g.conditional5,x=sel.mm,loc=v=>40+v*.82;
 const options=[['기존 ±3',g.reference],['기존 독립 ±5',g.old5],['조정 독립 ±4',g.independent4],['조정 독립 ±5',g.independent5],['조정 ±5 및 국부 관리',sel]];
 const v=g.unchanged.ratios;
 return head(7,'전면기초 수평 철근망의 배치 대안','9.70 × 11.90 × 0.84 m · D19')+
  note('독립기초 6곳은 하부근 연장비 1.545로 미달한다. 아래는 별도 전면기초안의 직선망으로 길이 단위는 mm다. 각 축선에서 양쪽으로 같은 거리에 놓고, 절대 위치 ±5와 국부 실측 조건을 동시에 확인한다.')+
  chart(129,'축선 한쪽의 조정 좌표와 인접 간격',bar(40,58,599,2,muted)+bar(39,34,2,47,ink)+text(40,24,'축선')+
   x.map((a,i)=>bar(loc(a)-4,44,8,31,i===5?muted:accent)+text(loc(a),27,a)).join('')+
   text((loc(x[0])+loc(x[1]))/2,99,'296 → 286~299')+
   text((loc(x[1])+loc(x[4]))/2,99,'69.5 × 3 → 각 66.5~79.5')+text(loc(720),99,'기존 유지'))+
  table(['비교안','최소 중심거리','최대 중심거리','1 m 창','하부 여유','상부 여유'],options.map(([k,o])=>
   [k,o.pitch,o.pitchMax,num(o.window),fixed(o.bottom.deepest),fixed(o.top.deepest)]))+
  note('끝오차 50과 더 깊은 철근층을 사용했다. 공통 최소 중심거리로 반간격을 구하므로 특정 하부 한 쌍이 달라져도 모든 상부가 실제로 미달한다는 뜻은 아니다. 조정 독립 ±4의 좌표는 그림과 다르다.')+
  head(8,'국부 간격과 하부근 연장','상·하부 직선망 294본 중 100본 위치 조정')+
  table(['방향','한 면 본수','위치 변경 본수','296 구간','69.5 구간','경계·반례'],sel.cuts.map(c=>
   [c.axis,c.lines,c.changed,c.upper,c.lower,c.witnesses]))+
  kv([['간격 검측','서로 다른 간격 80쌍을 확인한다. 6개 기둥에서 중복 관측하면 192곳이다. 전 길이의 직진성과 순격도 별도 확인한다.'],
   ['하부근','h + ld = 840 + '+fixed(sel.bottom.ld)+'이다. 보수적 가용 1,551에서 '+fixed(sel.bottom.deepest)+' 남는다. 상부 가용 1,531에서 '+fixed(sel.top.deepest)+' 남는다.'],
   ['고정 지점 반력',num(g.unchanged.placements)+'개 배치에서 국부 전단 '+fixed(v.stripShear,5)+', 뚫림 '+fixed(v.punching,5)+'이다. 지점 강성 변화는 반영하지 않았다.']])+
  note('X 방향 망은 Y축선 3개, Y 방향 망은 X축선 2개에서 거리를 잰다. 양면과 축선 양쪽을 포함한다. 수평 절대위치 ±5에 더해 아래 두 구간의 중심거리를 동시에 지켜야 한다. 조정 독립 ±4안은 96.4, 388.2, 459.7, 531.2, 602.7에서 검토했다.')+
  entries('검측 기록용 빈칸 · 위치, 중심거리 및 높이는 독립 항목이다.',[
   ['긴 구간 20쌍','286~299'],['짧은 구간 60쌍','66.5~79.5'],
   ['망·후프 높이','각 ±5'],['위험단면부터 연장','양단 h + ld 이상']])+
  flag('지반 지지력·침하·수압·지반과 골조의 상호작용은 미확인이다. 40 MPa 조밀안의 d = 437에서 2·3층 전단·비틀림 합성식 4,800행 초과는 그대로다. 통합 재해석과 검측 전에는 설계·제작·시공에 전송할 수 없다.');
}

// These are separate, unadopted experiments. No combination of the
// different changes has been qualified or sent to design or fabrication.
// The plotted polylines come from the same checked centre lines as
// the distance calculations. They are not a bending schedule.
function profileFigures(a,b){
 const path=(pts,X,Y,scale,color,w)=>{
  const coords=pts.map(([x,y])=>[fixed(X+scale*x),fixed(Y-scale*y)].join(',')).join(' ');
  return '<polyline points="'+coords+'" stroke="'+color+'" stroke-width="'+w+'" fill="none" stroke-linejoin="round" stroke-linecap="round"/>';
 };
 const [mid]=a.projection,[straight,bent]=b.projection;
 assert.ok(mid.length>50&&straight.length>20&&bent.length>80);
 return chart(218,'기둥 면 중간 철근과 1층 X보 연결철근 중심선 비교',
  text(15,23,'기둥 D16  /  면 중간','start',muted)+
  path(mid,224,80,.47,accent,5)+
  text(32,52,'135°','start',ink)+text(412,71,'90°','end',ink)+
  text(224,193,'두 원호 연결 · 끝 직선 96.4','middle',muted)+
  bar(443,16,1,186,line)+text(461,23,'1층 X보 D10  /  자유단','start',muted)+
  path(straight,392,103,.65,muted,3.2)+path(bent,517,103,.65,accent,3.2)+
  text(496,183,'기존 57.7')+text(618,183,'변경 61.5','middle',accent)+
  text(552,203,'기둥과 보의 축척이 다름','middle',muted,11));
}

function gridFigures(m){
 const ring=(x,y,r,fill)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="#fff" stroke-width="1"/>';
 const circles=(axis,origin)=>{
  const toX=x=>origin+x*.392,toY=z=>56+.18*z;
  let result=bar(origin,56,296,151,'#e1eaef')+bar(origin,48,1,164,ink);
  for(const [k,x] of m.mesh.entries()){
   const X=toX(x);
   result+=bar(X,54,.8,153,line);
   for(const y of m.levels[axis][0])result+=ring(X,toY(y),k<2?4.9:5.8,accent);
   if(k===2||k===3)for(const y of m.levels[axis][1])result+=ring(X,toY(y),5.8,amber);
  }
  return result+text(origin,26,axis+'방향 망','start')+
   text(origin+296,26,'단면 개념도','end',muted,11)+
   text(origin+3,46,'축선','start',muted,11)+text(origin+282,46,'상면','end',muted,11)+
   text(origin+296,226,'하면 840','end',muted,11);
 };
 return chart(264,'전면기초의 양방향 철근 중심과 복층 위치',
  circles('X',20)+circles('Y',363)+ring(33,244,6,accent)+text(46,249,'주망 중심','start',muted)+
  ring(152,244,6,amber)+text(166,249,'추가층 중심','start',muted)+text(658,249,'가로·세로 축척과 철근 지름은 다름','end',muted,12));
}

function gradeBars(b){
 const items=[['둘 다 완화',b.baseOver],['피치 제한',b.freeOver],['축근 위치 제한',b.pitchOver],['둘 다 제한',b.over]];
 return chart(149,'2층 기둥 2,400행의 최대 피치와 위치오차에 따른 초과 수',
  text(16,23,'2층 시공 조건','start',muted)+text(656,23,'초과 / 2,400행','end',muted)+
  items.map(([label,n],i)=>{
   const y=35+27*i;
   return text(16,y+13,label,'start')+bar(148,y,418,14,'#e2ebef')+
    bar(148,y,418*n/264,14,i===0?amber:muted)+text(654,y+12,n+'행','end',n?amber:accent);
  }).join(''));
}

function shapeStudy(a,b){
 const h=b.primary;
 const margin=Math.min(...a.phases.map(r=>r.margin));
 assert.equal(a.panels.pairs,21600);
 assert.equal(h.changedShape,372);
 assert.equal(h.total,3186);
 assert.ok(margin>1&&margin<1.06&&h.minInside>27);
 return head(9,'기둥 D16의 굽힘 형상 변경','골재 20 mm 유지 · 별도 대안')+
  note('한 단의 철근 위치 오차는 점마다 1 mm, 최종 이동은 5 mm 이내다. 보와 기둥의 축근은 유지했다. 면 중간 연결철근의 굽힘부마다 두 원호가 접선 방향으로 이어진다. 단위 mm.')+
  table(['연결철근 위치','90° 끝 중심선 반지름','135° 끝 중심선 반지름','끝 직선 공칭'],[
   ['면 중간','175 → 56.5','72 → 146','96.4'],
   ['면 중앙','72.5','45','96.4']])+
  profileFigures(a,b)+
  kv([['기둥 내부','기존 이격 여유 '+fixed(a.priorMargin,4)+'에서 135° 끝 전 길이를 포함한 '+fixed(margin,4)+'로 증가한다. 90° 꼬리는 전 길이 맞댐이 필요하다.'],
   ['패널 전체','보와 횡근 '+num(a.panels.pairs)+'쌍, 보와 축근을 포함한 최소 간격 '+fixed(a.panels.overall)+'이다. 남는 여유는 '+fixed(a.panels.overall-a.required,4)+'다.'],
   ['가공 확인',num(a.count)+'단에서 D16 중심선 길이가 '+fixed(a.changeM,3)+' m 늘어난다. 굽힘 시작부에서 주근이 실제로 지지되는지 측정한다.']])+
  head(10,'보 연결철근 90° 끝길이 통일 시험','D10 · 1층 X보 상·하부 '+num(h.changedShape)+'본')+
  note('3쪽의 짧은 꼬리가 필요한 부분만 몸통에 반지름 34의 역원호 두 개와 직선 10을 적용했다. 자유단을 안쪽으로 50° 기울인 경우다. 기존 결속점 유지가 전제다.')+
  table(['전체 '+num(h.total)+'본','내부 최소','인접 최소','피복 최소','중심선 길이 증가'],[h,b.wider].map(v=>
   [v.range[1]+'±'+(v.range[2]-v.range[1]),fixed(v.minInside,3),fixed(v.minAdjacent,3),fixed(v.minCover,3),fixed(v.extraMetres,3)+' m']))+
  table(['이격 반례','몸통 직선','상부 순격 상한','하부 순격 상한','요구 26.667'],b.bad.slice(0,3).map(v=>
   [v.theta+'°',v.leg,fixed(v.topUpper,3),fixed(v.bottomUpper,3),v.topUpper<a.required?'상부 미달':'하부 미달']))+
  note('90° 끝 직선 길이가 65.5일 때 지그 양쪽의 2씩을 뺀 거리 상한이다. 변경안은 10의 직선을 두 원호로 몸통에 연결한다. 그림의 중심선은 이격 계산에 사용한 좌표다.')+
  flag('몸통의 편심이 커지고 후프와의 맞댐이 선에서 점으로 바뀐다. 48°·54° 또는 직선 11의 검사에서 이격이 부족했다. 형상 검사만으로 정착, 구속력과 전단 기여를 인정하지 않는다.')+
  entries('모형 제작 후 각 대안을 따로 기록한다.',[['기둥 전장 맞댐','꼬리 · 주근 접촉'],['보 연결철근','각도 · 역굽힘 · 지지']])+
  flag('두 반지름의 가공성, 표준갈고리 인정과 실제 리브 이격은 미확인이다. 두 변경안을 함께 적용해 검증하지 않았다.');
}

function stackedStudy(m){
 const q=m.grid,r=m.replayed,t=m.sensitivity;
 assert.equal(q.paired,40);
 assert.equal(r.cuts,10000);
 assert.equal(r.punchChecks,6000);
 assert.equal(m.groundVerified,false);
 const lo=Math.min(...q.stats.map(v=>v.least));
 return head(11,'기초망 수평 위치를 각각 ±5 mm로 관리하는 대안','혼합 복층 · 별도 검토')+
  note('9.70 × 11.90 × 0.84 m 전면기초의 4쪽 국부 피치 80쌍 조건을 없애고 대신 두 선에 같은 방향 철근을 한 단 더 둔다. 기둥 축선에서 양쪽으로 측정한다. 골재 20, 수평 각 ±5, 단부 ±50을 가정했다. 길이 단위 mm.')+
  table(['축선에서 거리','철근','추가층','필수 확인'],[
   [String(m.mesh[0]),'D16','없음','기둥 D25와의 순격'],[String(m.mesh[1]),'D13','없음','기둥 D29와의 순격'],
   [m.mesh.slice(2,4).join(' · '),'D19','각 1단','상하 같은 연직면'],
   [m.mesh.slice(4).join(' · '),'D19','없음','인접 간격 · 피복']])+
  gridFigures(m)+
  kv([['철근량','D19 '+q.inventory.D19.count+'본을 유지하고 D13과 D16을 각 20본씩 더한다. 추가 질량은 '+fixed(q.addedKg)+' kg이다.'],
   ['폭 1 m당 면적','최소 '+num(lo)+' mm²로 요구 1,680 mm² 이상이다. 추가층을 빼면 중앙에서 1,223.6 mm²로 부족하다.']])+
  table(['방향','주망 상·하 깊이','추가층 상·하 깊이','수직 정렬','최소 휨강도 kN·m/m'],q.stats.map(v=>
   [v.axis,...m.levels[v.axis].map(a=>a.join(' / ')),'별도 검측',fixed(v.strength,3)]))+
  note('깊이는 상면에서 잰다. 수직 정렬 여부와 높이 ±5는 별도 조건이다. 기둥과의 하한은 D25 옆 '+fixed(q.postGap.D25)+', D29 옆 '+fixed(q.postGap.D29)+'이다.')+
  head(12,'기초 상·하부근의 끝 연장','확보 길이 − 두께 840 − 정착길이')+
  table(['종류','위치','확보 길이','정착길이','남는 길이'],q.ld.map(v=>
   [v.bar,v.top?'상부':'하부',fixed(v.U),fixed(v.length,3),fixed(v.margin,3)]))+
  note('고정지점의 동시 반력 '+num(r.placements)+'배치, '+num(r.cuts)+'개 절단 및 뚫림 '+num(r.punchChecks)+'건을 확인했다. 최대비는 국부 전단 '+fixed(r.stripShear,5)+', 뚫림 '+fixed(r.punching,5)+'이다.')+
  flag('상부 D19의 한계는 수평 ±'+fixed(t.eExtension,3)+' 부근이다. ±5.2이면 상부가 '+fixed(-t.topAt52,3)+' 부족하고 1 m 최소 철근량도 미달한다. 복층 정렬 '+q.paired+'쌍을 따로 확인해야 한다.')+
  flag('재료량과 층수가 늘고 여유가 작다. 기존 독립기초 6곳은 연장 미달이다. 지반, 침하와 기초 강성에 따른 반력 변화는 검증하지 않았다.');
}

function gradeStudy(v){
 const b=v.stories[1],c=v.cage;
 assert.equal(v.basis,C39);
 assert.deepEqual(v.stories.map(t=>t.over),[0,0,0]);
 assert.deepEqual([b.baseOver,b.freeOver,b.pitchOver],[264,56,96]);
 assert.ok(!v.adopted&&!v.designTransferAllowed&&!v.fabricationApproved&&!v.sourceRowsReclassified);
 return head(13,'콘크리트 강도를 구간별로 달리한 재해석','미채택 · 기둥 7,200행')+
  note('40 MPa 기준안의 d = 437 mm 추가 비교에서 4,800행이 초과했다. 보와 1층 기둥은 49.5 MPa, 상부 기둥은 69.2 MPa로 바꿔 같은 100조건을 다시 해석했다. 골조망과 하중은 고정했다. 단면 강도와 예상 휨강도는 새 축력과 재료로 다시 계산했다.')+
  table(['기둥','강도 MPa','피치 상한','축근 위치','전단력 kN','최대비','초과'],v.stories.map(r=>
   [r.story+'층',r.fc,r.s,'±'+r.delta,fixed(r.force,2),fixed(r.peak,5),r.over+' / '+num(r.rows)]))+
  note('길이 단위 mm. 유효깊이 437, 콘크리트 전단 기여 0, 예상 인장강도 1.25fy, 전단 4지와 비틀림 외곽 2지를 가정했다. 비틀림 무시 규정으로 합성 검사를 빼지 않았다. 2·3층은 순기둥을 각 33등분한다.')+
  gradeBars(b)+
  kv([['2층 조건 영향','위치 ±5와 피치 80.0455에서 '+b.baseOver+'행 초과다. 피치만 제한하면 '+b.freeOver+'행, 위치만 제한하면 '+b.pitchOver+'행, 함께 지키면 '+b.over+'행이다.'],
   ['패널 횡구속','패널 49.5 MPa, 5지, 실측 심부 폭 '+c.width+' 이하, 피치 139 이하일 때 요구량 비 '+fixed(c.panels,5)+'다. 140이면 '+fixed(c.widerPanelPitch,5)+', 69.2 MPa로 검토하면 '+fixed(c.higherGradePanel,5)+'로 초과한다.']])+
  table(['한 번에 한 조건만 변경','해당 기둥','초과','비교 범위'],[
   ['d 437 → 436', '2층',b.side.depthOver+'행','기존 전단 수요 유지'],
   ['순길이 2,280 → 2,274','2층',b.side.shortOver+'행','축력·휨 상한 유지'],
   ['위험단면 저항만 49.5 MPa','2·3층',num(b.side.edgeOver+v.stories[2].side.edgeOver)+'행','최대 '+fixed(b.side.edgePeak,5)],
   ['저항과 휨 모두 49.5 MPa','2·3층',num(b.side.lowOver+v.stories[2].side.lowOver)+'행','최대 '+fixed(b.side.lowPeak,5)]])+
  note('2층 C211의 최소 전단 여유는 '+fixed(b.side.minReserve,3)+' kN이다. 상부 기둥과 패널 양쪽 재료의 휨 상한 중 큰 값을 사용했다. 각 방향 3지만 인정하면 총 7,200행이 초과한다.')+
  note('선요소의 강성은 층 절점 사이에서 일정하다. 기초 매입부 40 MPa, 패널 49.5 MPa는 별도 상세 가정이다. 강도 전환부의 실제 길이와 강성, 첫 후프 위치, 양단 항복 때의 비틀림 재분배는 검증하지 않았다.')+
  head(14,'다른 판정의 악화 여부','단부와 지지면 · 1.4배 추적값 별도')+
  table(['해석','기본 702쌍','전체 3,900쌍','전체 단부 초과','기둥 단부 5% 초과'],[v.direct,v.sway].map(([base,all],i)=>
   [i?'횡변위 확대':'직접 2차',base.over,num(all.over),all.endOver+'점',all.over5+'점']))+
  flag('원안에서 0이었던 전체 단부·5% 선별에 초과가 생긴다. 직접 2차의 기본 686쌍은 유지된다. 전단 결과만으로 모델을 교체하거나 원안의 초과를 삭제하지 않는다.')+
  note('별도 해석 모델 '+v.source.slice(0,20)+'…  /  해석기별 단부·반력·구간 경계 77,528개를 대조했다. 철근의 적합 판정은 대조 범위 밖이다.')+
  flag('강도 공급, 접합부 배합 구분과 하중 전달, 피치·축근의 동시 실측, 추가 자중과 재설계 전체가 미확인이다. 5~7쪽은 독립된 검토이며 설계·제작·시공 승인을 보류한다.');
}


function heightStudy(h){
 const {original:o,dense:d,shifted:r,added:a}=h;
 const z=h.sameFaceLimit[1];
 const series=[o,d,r,a];
 for(const s of series)assert.equal(s.deepest.ends,30);
 assert.equal(h.basis,C39);
 assert.equal(a.localY.sameStationOver,30);
 assert.ok(z.reserve<0&&!h.adopted&&!h.fabricationApproved&&!h.designTransferAllowed&&!h.sourceRowsReclassified);
 const triple=v=>v.map(n=>fixed(n,2)).join(' / ');
 const cases=[0,1,2].map(i=>a.joints[i*6]);
 const x=v=>150+v*5.3;
 return head(15,'첫 후프까지 거리와 보 면 선택','단위 mm · 저축력 휨부재 적용 가정')+
  note('접합부 18곳의 아래 기둥 18단부와 위 기둥 12단부를 검사했다. 순기둥 방향으로 첫 단의 X·Y 철근 중심이 모두 50 이내인지를 비교한다. 기초 매입부와 옥상 말단은 따로 검사한다.')+
  table(['기둥선별 배치','순기둥 분할 수','오차 포함 피치 상한','공칭 초과','오차 포함 초과'],series.map((s,i)=>
   [['기준 110단','조밀 124단','조정 124단','조정 127단'][i],s.pitch.intervals.join(' / '),triple(s.pitch.upper),
    s.deepest.nominalPlanesOver+' / 60',s.deepest.worstPlanesOver+' / 60']))+
  note('분할과 피치 순서는 1·2·3층이다. 초과는 깊은 보 면에서 개별 평면을 세었다. 조정 124단은 공칭 피치 상한을 넘는다. 127단은 층별로 한 구간씩 추가해 6개 기둥선에 D16이 180본 더 필요하다.')+
  chart(208,'조정 127단에서 보 면에 따른 첫 단 두 철근 중심의 최대거리',
   text(16,24,'조정 127단','start',muted)+bar(168,12,18,12,accent)+text(194,23,'깊은 X보 면','start')+
   bar(305,12,18,12,amber)+text(331,23,'얕은 Y보 면','start')+text(655,24,'중심선 mm','end',muted)+
   cases.map((p,i)=>{
    const y=54+i*45,t=p.deepest.below.sameStation,u=p.localY.below.sameStation;
    return text(18,y+15,(i+1)+'층 하단','start')+
     bar(150,y-3,t*5.3,11,accent)+bar(150,y+12,u*5.3,11,amber)+
     text(650,y+6,fixed(t),'end',accent)+text(650,y+23,fixed(u),'end',amber);
   }).join('')+bar(x(50)-1,42,2,131,ink)+text(x(50),194,'비교값 50'))+
  kv([['두 평면이 같은 단','깊은 면은 30곳 중 '+a.deepest.sameStationOver+'곳 초과다. 얕은 면은 '+a.localY.sameStationOver+'곳이 초과한다. 각 방향에 대응하는 보 면에서만 재도 '+a.matched.endsOver+'곳이 50을 넘는다.'],
   ['1층 간격','외곽 패널의 중면 간격 60.1에서 철근 두 단과 양쪽 0.7씩을 빼면 '+fixed(a.pitch.minimumClear)+'이다. ±5씩이면 '+fixed(a.pitch.independent5.minimumClear)+'까지 줄고 보와 후프도 '+a.independent5BeamPairsBelow+'쌍이 미달한다.']])+
  head(16,'높이만 바꿔서는 부족한 경우','2층 하단 · 기존 보 주근 위치 유지')+
  table(['패널 끝 최소 거리','첫 단 최대 거리','필요 중면 간격','공차 0에서 부족'],[
   [fixed(z.outside,3),fixed(z.firstMax),fixed(31.8+h.required,3),fixed(-z.reserve,3)]])+
  note('패널 끝과 첫 단 중면은 보 중심에서 잰다. 해당 패널 끝을 생략하면 다음 간격은 최소 '+fixed(z.withoutEnd,3)+'이다. 7쪽의 패널 139 조건도 지키려면 보 주근 또는 교차 순서를 다시 검토해야 한다.')+
  entries('보 면과 해당 철근 중심을 같은 기준에서 기록한다.',[['첫 후프 X·Y','보별 면에서 50 이내'],['얕은 보 면','같은 단 여부 및 거리']])+
  flag('KDS 14 20 80의 부재 분류와 첫 후프 기준면은 미확정이다. 패널 속의 철근을 순기둥 첫 후프로 자동 산입하지 않았다. 9쪽은 주근도 옮긴 별도 검산이다.');
}

function pairStudy(h,hooks,r){
 const a=h.paired,t=h.g19,f=a.bounds[2];
 for(const v of [r,hooks]){
  assert.equal(v.basis,C39);
  assert.equal(v.adopted,false);
  assert.equal(v.sourceRowsReclassified,0);
  assert.equal(v.fabricationApproved,false);
  assert.equal(v.designTransferAllowed,false);
 }
 assert.deepEqual(r.shifts,a.bounds.map(u=>u.move));
 assert.deepEqual(r.errors,a.bounds.map(u=>u.e));
 assert.equal(r.checks.sections.rows,66224);
 assert.ok(Object.values(r.checks).every(v=>v.over===0));
 const g=r.groups;
 for(const s of hooks.sections){
  const group=g.find(t=>t.id.startsWith('B'+s.axis+s.f));
  assert.ok(Math.abs(group.S-s.S)<1e-6&&Math.abs(group.p-s.p)<1e-6);
  assert.ok(Math.abs(s.outer-a.bounds[s.f-1][s.axis.toLowerCase()])<1e-6);
 }
 const row=(x,v,k,w,col)=>bar(x,v,w,4,col)+text(x+w+8,v+6,k,'start',col,12);
 const x=p=>32+(p-255)*3.38;
 return head(17,'두 보 면의 첫 후프와 주근을 함께 조정','40 MPa · G20 · 별도 127단')+
  note('직교하는 보의 상·하 D13 결속쌍을 함께 옮겼다. X보만 이동하면 '+a.onlyXPenetrations+'쌍이 겹친다. 표는 층 보 중심에서 아래로 잰 거리다. 3층 위쪽은 기존 345와 415를 유지한다. 단위 mm.')+
  table(['층','외곽 X / Y','패널 끝 p','첫 단 q','표고 한도','깊은 면','얕은 면'],a.bounds.map((u,i)=>{
   const j=a.joints[6*i];
   return [i+1,fixed(u.x)+' / '+fixed(u.y),u.p,u.q,'±'+u.e,fixed(j.deepest.below.sameStation),fixed(j.localY.below.sameStation)];
  }))+
  chart(156,'3층 하단 기둥 방향으로 본 보 면과 첫 단의 두 후프 중심',
   text(18,22,'3층 하단 · 보 중심에서 아래 방향','start',muted)+
   bar(x(345),40,x(377.5)-x(345),86,'#d9e7ea')+
   bar(x(345),40,2,76,muted)+bar(x(377.5),40,2,76,muted)+
   bar(28,80,502,2,line)+
   [f.y,f.x].map(v=>'<circle cx="'+x(v)+'" cy="81" r="8" fill="'+ink+'"/>').join('')+
   bar(x(f.p)-3,60,6,42,accent)+bar(x(f.q-7.95)-3,60,6,42,amber)+bar(x(f.q+7.95)-3,60,6,42,amber)+
   text(66,55,'D13 결속쌍')+text(x(f.p),52,'p 325.8','middle',accent,12)+
   text(x(345),136,'Y면 345')+text(x(377.5),136,'X면 377.5')+
   text(x(f.q),48,'첫 단 중심 2개','middle',amber,12)+
   row(527,63,'378.30',12,amber)+row(527,93,'394.20',12,amber))+
  note('첫 단 양방향 중심은 50 이내다. 1층은 외곽 D13, 패널 양끝과 첫 단의 표고를 ±0.2로 제한했다. 독립 ±5로 풀면 보와 후프 '+a.independent5BeamPairsBelow+'쌍이 미달한다. 공차는 실측 불확도를 포함한다.')+
  flag('철근 외경 전체를 순기둥 안에 두면 2층에서 '+fixed(-a.bounds[1].fullBarOutside)+', 3층에서 '+fixed(-f.fullBarOutside)+' 부족하다. 보 면은 움직이지 않는다고 가정했다. 현장 적용과 최초 후프 인정 여부를 확인해야 한다.')+
  head(18,'바뀐 보 주근 '+hooks.totalChanges+'본의 단면 재검산','100조건 · 직접해 및 횡변위 확대')+
  table(['검토 항목','수량','최대비','비교 전제'],[
   ['축력·휨',num(r.checks.sections.rows),fixed(r.checks.sections.ratio,5),'같은 단면 위치에서 동시 비교'],
   ['보 전단·비틀림',num(r.checks.beamShear.rows),fixed(r.checks.beamShear.ratio,5),'후프 2지 · Vc = 0'],
   ['보 최장 피치',num(r.checks.sensitivity.rows),fixed(r.checks.sensitivity.ratio,5),'국부 피치를 전 길이에 적용'],
   ['접합부 전단',num(r.checks.panel.rows),fixed(r.checks.panel.ratio,5),'보 전체 철근과 기둥 전단 상한']])+
  kv([['보 정착','갈고리 '+hooks.hooked+'개, 직선 '+hooks.straight+'개, 관통 '+hooks.through+'쌍이다. 인장 '+fixed(hooks.tension,5)+', 압축 '+fixed(hooks.compression,5)+', 관통 '+fixed(hooks.throughRatio,5)+'다. 꼬리 여유는 '+fixed(hooks.tail)+'다.'],
   ['골재 19 별도','중간 단 등 표고를 다시 바꾼 안은 ±0.65에서 얕은 면 '+fixed(t.localY.peakSame)+', 단간 이격 '+fixed(t.pitch.minimumClear)+'이다. 골재 20에는 미달한다.']])+
  note('별도 모델 '+r.source.slice(0,20)+'…  /  부재 자중과 하중을 유지했다. 직접해 기본 '+r.counts[0][0]+'쌍, 전체 '+num(r.counts[0][1])+'쌍이다. 기둥 d = 437의 4,800행과 7쪽의 재료 변경안을 합쳐 판정하지 않았다.')+
  flag('중심선과 단면 조건의 계산 결과다. 슬래브, 결속 접촉, 추가 철근 중량, 현장 형상과 지반은 미확인이다. 설계·제작·시공 승인을 보류한다.');
}

function raisedStudy(v,prior){
 const c=v.cage,[a,b,t]=v.stories;
 assert.equal(v.basis,C39);
 assert.equal(v.schema,'C39-raised-strength-1');
 assert.ok(v.source!==prior.source&&!v.adopted&&!v.designTransferAllowed&&!v.fabricationApproved&&!v.sourceRowsReclassified);
 assert.deepEqual([a.s,b.s,t.s],[98,78.5,80]);
 assert.ok(v.stories.every(r=>r.fc===69.2&&r.over===0&&r.d===437));
 const results=[prior.direct,v.direct,prior.sway,v.sway];
 const cap=139*c.maxPanel/69.2,x=z=>178+(z-97)*135;
 return head(19,'보와 기둥의 강도를 같이 올린 재해석','미채택 · 기둥선당 124단')+
  note('7쪽의 보와 1층 기둥도 69.2 MPa로 바꾸고 1층 후프 피치를 98 mm 이내로 제한했다. 패널은 49.5 MPa, 기초 매입부는 40 MPa다. 9쪽의 보망 이동은 적용하지 않았다. 길이 단위 mm.')+
  table(['부재','피치 상한','축근 위치','횡구속비','전단력 kN','합성 등 최대비','초과'],v.stories.map((r,i)=>
   [r.story+'층',r.s,'±'+r.delta,fixed(c.shafts[i],5),fixed(r.force,2),fixed(r.peak,5),r.over+' / '+num(r.rows)]))+
  note('d = 437, Vc = 0, 예상 인장강도 1.25fy, 전단 4지와 비틀림 외곽 2지를 적용했다. 횡구속에는 중앙 연결철근을 포함한 5지를 가정했다. 2층의 최소 전단 여유는 '+fixed(b.side.minReserve,3)+' kN이다.')+
  chart(129,'1층 후프 단별 위치오차에 따른 최장 피치와 횡구속량 한계',
   text(16,22,'1층 단별 표고','start',muted)+text(x(cap)-10,22,'횡구속량 한계 '+fixed(cap),'end',muted,12)+
   text(654,22,'피치 상한','end',muted)+
   [[4,c.firstAt4],[5,c.firstAt5]].map(([e,s],i)=>{
    const y=37+i*34,color=i?amber:accent;
    return text(16,y+14,'각 ±'+e,'start')+bar(x(97),y,405,15,'#e2ebef')+
     bar(x(97),y,x(s)-x(97),15,color)+text(654,y+13,fixed(s,3),'end',color);
   }).join('')+bar(x(cap)-1,28,2,66,ink)+[97,98,99,100].map(n=>text(x(n),113,n+'','middle',muted,12)).join(''))+
  kv([['1층 피치','표고를 각 ±4로 제한하면 '+fixed(c.firstAt4,3)+' 이하다. 각 ±5에서 횡구속량 요구비 '+fixed(c.firstRatio5,5)+', 100에서는 '+fixed(c.firstAt100,5)+'로 초과한다.'],
   ['패널의 영향','피치 139에서 49.5 MPa를 쓰면 요구비 '+fixed(c.panels,5)+', 69.2 MPa를 쓰면 '+fixed(c.higherGradePanel,5)+'다. 2·3층 전단 위험단면의 내력을 49.5 MPa로 산정하면 '+num(b.side.edgeOver+t.side.edgeOver)+'행 초과다.']])+
  head(20,'단부 초과와 전체 길이 초과의 구분','기본 18조합 및 전체 100조건')+
  table(['해석','대안','전 길이 기본','전 길이 전체','단부 초과','기둥 5% 초과'],results.map(([p,q],i)=>
   [i<2?'직접 2차':'횡변위 확대',i%2?'10쪽':'7쪽',p.over,num(q.over),q.endOver+'점',q.over5+'점']))+
  flag('단부와 기둥 5% 초과는 없어졌다. 전 길이 초과는 7쪽보다 늘었고 직접 2차 기본 686쌍은 그대로다. 2층 d를 436으로 줄이면 '+b.side.depthOver+'행, 순높이를 6 줄이면 '+b.side.shortOver+'행이 초과한다.')+
  note('별도 모델 '+v.source.slice(0,20)+'…  /  OpenSees와 SciPy에서 각각 77,744개를 대조했다. 부재의 강성은 절점 사이에서 일정하다. 패널 강도 경계와 지점의 실제 강성은 반영하지 않았다.')+
  flag('재료 공급, 경계부의 강도와 시공 순서, 첫 후프, 보 강도와 정착, 접합부 및 기초의 재설계는 남는다. 원안의 설계·제작 이관은 계속 보류한다.');
}

const run=(file,...args)=>{
 const script=fileURLToPath(new URL(file,import.meta.url));
 const cwd=fileURLToPath(new URL('../../',import.meta.url));
 return JSON.parse(execFileSync(process.execPath,['--no-maglev','--single-threaded-gc',script,...args],
  {cwd,encoding:'utf8',maxBuffer:1024*1024,windowsHide:true}));
};
export function field39(dir,actionFile,out=null){
 const d=validate39(reference39);
 const read=k=>readFileSync(join(dir,k+'.json'),'utf8');
 const model=extractProductModel(read('test-book'));
 const g=gridAudit39(model,JSON.parse(read('native')));
 const j=run('rc39-jig.mjs',resolve(actionFile)),t=run('rc39-tail.mjs'),a=axes39({rows:!!out});
 const arcs=run('rc39-arcs.mjs'),bowed=run('rc39-bowed.mjs');
 const mixed=run('rc39-mixed.mjs',resolve(dir)),grades=run('rc39-grades.mjs');
 for(const data of [a,g,j,t,arcs,bowed,mixed]){
  assert.equal(data.source,C39);
  assert.equal(data.designTransferAllowed,false);
  assert.equal(data.sourceRowsReclassified,0);
  assert.equal(data.adopted,false);
  assert.equal(data.fabricationApproved,false);
 }
 assert.ok(!a.waiverApplied&&!a.bracingVerified&&!g.groundVerified);
 assert.equal(a.summary[1].basic.tracked,d.comparison.direct.after.basic.columns);
 assert.equal(a.summary[1].all.tracked,d.comparison.direct.after.all.columns);
 const h=run('rc39-heights.mjs'),hooks=run('rc39-hook-levels.mjs');
 const relocated=JSON.parse(readFileSync(new URL('../../verification/evidence/rc39/relocated.json',import.meta.url)));
 const raised=run('rc39-grades.mjs','--raised');
 const content=[endReview(a,d),cageStudy(j,d),hookStudy(t),matStudy(g),
  shapeStudy(arcs,bowed),stackedStudy(mixed),gradeStudy(grades),heightStudy(h),pairStudy(h,hooks,relocated),raisedStudy(raised,grades)];
 const appendix=sheets40();
 assert.equal(content.length,10);
 const pages=framePages([...content,...appendix.content],C39,{from:content.length,sourceId:appendix.id});
 assert.equal(pages.length,18);
 const body=pages.join('');
 assert.doesNotMatch(body,/NaN|undefined|Infinity|file:\/\//);
 for(const txt of ['미채택','4,800행','1.4265','0.0931','61.5±4','7,200점','308','211.38','41.50','80쌍','1.0561','526.33','2.429','0.99774','77,528','2.183','49.75','66,224','0.86484','7.65','0.99773','77,744','97.736','1.00210'])assert.ok(body.includes(txt),txt);
 const report={ok:true,template:DANB_TEMPLATE,title:'시공오차와 횡구속 · C39 및 C40 단비 부록',pages,
  sourceHash:C39,trial40Hash:appendix.id,scheduleHash:appendix.geometry,alternativeHash:grades.source,shiftedModelHash:relocated.source,raisedModelHash:raised.source,
  reviewHash:reference39.digest,contentHash:hash(body),adopted:false,
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0,
  designTransferAllowed:false,fabricationApproved:false,groundVerified:false};
 if(out)exportField39(out,model,report,t,g,a,j);
 return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [book,actions,mode,out,...rest]=process.argv.slice(2);
 assert.ok(book&&actions&&!rest.length&&(mode==='--ledger'?out:out===undefined&&(!mode||mode==='--check')),'BOOK_DIRECTORY ACTIONS_RAW_JSON [--check | --ledger NEW_DIRECTORY]');
 const {pages,...summary}=field39(book,actions,out);
 if(mode==='--check'){
  const pdf=readFileSync(new URL('../../reports/rc39/rc39-field.pdf',import.meta.url));
  assert.ok(pdf.length<1024**2&&pdf.toString('ascii',0,5)==='%PDF-');
  assert.equal(hash(pdf),'35fb84137e0764df8bf64ed91337b528d1180dbe825d0716d807cba2ff466b8f');
  assert.equal(summary.contentHash,'600214a13e265a33a57e7567686bc92f7c965b2afda5bb1d0dd9b2c7cf0bdf2b');
 }
 console.log(JSON.stringify({...summary,pages:pages.length}));
}
