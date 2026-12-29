import {DANB_TEMPLATE,cover,framePages,header as h,keyValues as kv,note,table as grid} from './reportKit.js';
import {jointDiagram39,beamDiagram39,raftDiagram39,elevations39,plans39,change39,barsPlot39,reach39} from './rc39Draw.js';
import {routes39,validate39} from '../../design/rc39/packet.js';
import {reference39} from '../../design/rc39/reference.js';

const f=(n,d=3)=>n.toFixed(d),num=n=>n.toLocaleString('en-US');
const {max,min,abs}=Math;
const warn=s=>note(s,true);
const group=(d,attr)=>routes39.map(k=>d.strength[k][attr]);
const name=k=>k==='direct'?'직접 2차':'횡변위 확대';
const id=p=>'N'+p.floor+p.nx+p.ny;
const limit=(d,g,k)=>max(...group(d,g).map(v=>v[k]));
const peak=(d,g)=>max(...group(d,g).map(v=>v.ratio));
const mm=v=>f(v*1000,2);
const where=t=>[t.member,t.axis,t.combo,(t.offset>0?'+':'')+t.offset*100+'%'].join(' / ');

function summary(d){
 const {before:b,after:a}=d.comparison.direct,c=d.cage.clearance,g=d.mat.geometry;
 const n=group(d,'sections').reduce((s,x)=>s+x.count,0);
 return cover({title:'3층 RC 골조 · 배근 공차와 2차 효과',badge:'검토용 · 설계 보류',
  project:'S-Structures  /  RC39',key:'검토 대상',value:'C38 → C39 합성 골조',
  big:[['접합부 순간격',d.cage.panels.length+' / 18','곳','G20 · 지그 및 결속 조건'],
   ['1.4배 초과',b.basic.over+' → '+a.basic.over,'쌍','직접 2차 · 기본 18조합']],
  sub:[['조립 최소',f(c.minimum),'mm'],['골재 요구',f(c.required),'mm'],['예상강도 합성비',f(limit(d,'column','stress')),'비'],
   ['하부근 여유',mm(g.bottom.deepestMargin),'mm'],['지반 검토','미확인','']]})+
  elevations39()+
  h(1,'판정 요약','공개 검산용 모델 · 2026.12.29')+
  grid(['검토 대상','계산 결과','적용 범위와 남은 조건'],[
   ['배근과 횡구속','조건부 충족','기둥 4-D29 + 12-D25, 기둥 조립체 내 ±1 mm, 보–횡근 ±5 mm'],
   ['보 정착','420개 끝 대조','직선 180개, 갈고리 120개, 관통 60쌍. 실측 반대면과 일치 필요'],
   ['부재 강도',num(n)+'개 위치','축력·2축 휨 초과 0건. 공칭 좌표의 별도 단면 검토'],
   ['전단·비틀림','계산 가정에 민감','예상강도 기준 전단과 비틀림 검토비 1 이하. 공칭 항복 감도에서 2·3층 초과'],
   ['2차 효과',a.basic.over+' / 702쌍 NG','변곡점 부근의 초과를 유지했다. 지지면과 단부에서는 초과가 없다.'],
   ['기초 하부근','전면기초 대안','독립기초 6곳 기각. 전면기초의 지지력·침하·대지 경계 확인 필요']
  ])+
  h(2,'계산서 사용 범위','전송 차단')+
  kv([['골조','39부재와 18접합부. 자중과 횡하중을 갱신한 100개 조합·편심 조건을 두 해석법으로 계산했다.'],
   ['변경 사항','3~6쪽 배근·정착, 7~9쪽 전단·강도, 10~11쪽 2차 효과, 12~13쪽 기초, 15~18쪽 대안·검측'],
   ['미확정 사항','기준의 적용판과 공식 해석, 현장 실측, 슬래브 참여, 지반 및 제작 상세는 독립 확인이 필요하다.']])+
  warn('설계·제작·시공 승인에 사용할 수 없다. 기존 입력에 적용한 보완은 없고 원장 판정을 임의로 바꾼 수는 0건이다. 각 대안과 감도에서 센 초과 수는 서로 중복될 수 있다.');
}

function model(d){
 const x=d.lengths;
 return h(3,'동일 골조의 재설계와 재해석','mm · MPa · kN')+
  kv([['위치와 지점','X방향 4,600 한 경간, Y방향 3,400 두 경간. 층고 3,600 / 3,000 / 3,000. 기둥 6열의 하단을 고정했다.'],
   ['재료와 단면','기둥 900 × 900, 콘크리트 40, 주근 SD400S, 횡근 SD500S. 휨강성은 기둥 0.70Ig, 보 0.35Ig를 적용하고 바닥 강막을 가정했다.'],
   ['분석 조건','고정·활·적설·풍·지진 하중의 양방향과 편심을 고려했다. 건물 고유의 설계 지진·풍·지반 조건은 입력하지 않았다.']])+
  grid(['높이','X보 폭 × 깊이','Y보 폭 × 깊이','보 순경간 X / Y','기둥 순높이'],
   d.dimensions.map(([b,h,w,z],i)=>[(i+1)+'층',b+' × '+h,w+' × '+z,'3,700 / 2,500',d.lowAxial[i].span]))+
  note('기둥 상부 120 연장과 층별 단면을 반영해 고정하중과 질량을 재계산했다. 거동 비교에는 동일한 절점, 지점, 부재와 조합 키를 썼다. 실제 슬래브 철근은 모델에 없다.')+
  h(4,'보강과 함께 확인한 기하 조건','KDS 14 20 80 4.4.1 · 4.5.1')+
  grid(['층','순높이 / 4','전체 인장근','가까운 4본 제외','같은 조건 +13','바깥 열 기준 +13'],
   d.lowAxial.map(z=>[z.floor,f(z.limit,2),f(z.all,4),f(z.nominal,4),f(z.other,4),f(z.outer,4)]))+
  note('오른쪽 네 열은 기둥을 저축력 휨부재로 검토할 때 4d / 순높이의 감도다. 전체 인장근 열은 도심 450에 13을 더했다. 가까운 4본을 빼면 d = 568.17이다. 전단에 유리한 깊이가 순경간 검토에 불리할 수 있다.')+
  kv([['축력 구분','Pu / (0.1 Ag fck) 최대 '+f(peak(d,'axialColumn'),5)+'. 4.5의 고축력 기둥 기준을 추가 검토했다. 4.4의 적용 조건과 1을 넘는 순경간비를 별도 확인해야 한다.'],
   ['보 길이','층별 배근에서 가장 먼 보 주근까지 13을 더한 깊이로 4d를 확인했다. Y보의 최소 여유는 1.4 mm다. 현장 치수 확인이 필요하다.'],
   ['횡이동','층·방향 '+num(x.storyDirections)+'개 중 Q 산정 '+num(x.observed)+'개, 미산정 '+num(x.undefinedQ)+'개. 산정 범위의 최대 Q는 '+f(x.qMax,6)+'이다.']])+
  barsPlot39('저축력 휨부재로 검토한 순높이',d.lowAxial.flatMap(t=>[
   [t.floor+'층  ·  450 + 13',t.all],[t.floor+'층  ·  568.17 + 13',t.other]]),'4d / 순높이')+
  warn('층 안정지수 하나로 비횡이동 골조를 선언하지 않았다. 횡구속 효과와 장주 예외를 근거로 2차 효과 검토를 생략하지 않았다.');
}

function joints(d){
 const {clearance:c,pitch:p,confinement:q}=d.cage;
 return h(5,'결속 위치와 횡구속 철근','첫 층 · mm')+jointDiagram39({floor:1})+
  note('기둥 각 면의 바깥 모서리 4본은 D29, 나머지 12본은 D25다. 원호가 만나는 점과 교차부를 포함해 후프와 연결철근을 교대로 배치한다. 의도한 접촉점은 실제 결속을 확인한다.')+
  grid(['관리 대상','검토값','요구 또는 상한','판정 전제'],[
   ['무접촉 구간',f(c.minimum),f(c.required),'G20 ≤ 순간격 × 0.75'],
   ['지그가 없는 ±5',f(c.independent5),f(c.required),'요구 미달'],
   ['기둥 피복',f(q.minCover),40,'기준 피복 45.25'],
   ['횡지지 간격 hx',f(q.hx),350,'직선부의 공통 투영'],
   ['가장 큰 피치',f(p.worst),f(q.pitchLimit),'패널·기둥 매입부 포함'],
   ['Ash 투영 면적',f(q.projectedMinimum),f(q.need),'중앙핀 포함 · mm²']
  ])+
  kv([['조립 공차','지그 내부 점별 ±1, 최종 공간 이동 5 이내를 동시에 충족한다. 지그 오차를 최종 한도에 추가하지 않는다.'],
   ['기둥 순높이','횡근 실측 피치 '+f(p.shaft)+' 이하, 첫 후프 '+f(p.first)+' ≤ '+f(p.halfPitch)+'이다. 기둥선마다 '+p.count+'단, 6열에 '+num(p.totalTies)+'개 횡근 조각을 배치한다.']])+
  barsPlot39('조립 오차와 허용 간격',[
   ['조립체 최소 간격',c.required/c.minimum],['접합부 패널 최소 간격',c.required/c.panel],
   ['독립 이동 ±5 시 조립체',c.required/c.independent5],['횡구속 철근 투영량',q.need/q.projectedMinimum]
  ],'요구 / 제공')+
  warn('조립체의 순간격 여유는 '+f(c.minimum-c.required)+' mm다. 공칭 리브나 굽힘 오차를 더 허용하는 값이 아니다. 측정 불확도를 포함해 간격과 정착을 확인하기 전에는 시공을 보류한다.');
}

function panels(d){
 const rows=d.cage.panels,fail=rows.reduce((a,p)=>a+p.independent5Failures,0);
 return h(6,'접합부 18곳의 간격과 전단 검토','mm · 비율은 대조한 두 방법의 최대')+
  plans39(rows)+change39()+
  note('축근과 횡근 열은 보 주근과의 공칭 간격이다. 두 철근이 각각 5 mm씩 접근한 조건에서 최솟값을 구했다. 기둥 조립체 내 결속과 패널 단간 증가 3 mm 이내는 별도다.')+
  grid(['절점','축근','횡근','각 ±5','남는 여유','X 전단비','Y 전단비','휨비'],rows.map(p=>{
   const pair=d.planes.filter(m=>m.node===id(p));
   return [id(p),f(p.nominalAxial,2),f(p.nominalTies,2),f(p.independent5,2),f(p.clear-d.cage.clearance.required,3),
    ...['X','Y'].map(a=>f(pair.find(z=>z.axis===a).shear,4)),f(max(...pair.map(t=>t.relation)),4)];
  }))+
  kv([['교차 검토','1층 보 주근 높이와 철근 열을 조정하고 패널 피치를 134에서 137.4 mm로 늘렸다. 보–횡근 21,600쌍의 간격 미달은 초안 364쌍에서 '+num(fail)+'쌍으로 줄었다.'],
   ['전단비','모든 보 철근의 1.25fy 인장력과 인접 기둥 전단력 상한을 더했다. 접합부 전단강도는 0.75√fck Aj, Aj = 900 × 900 mm²를 적용했다.'],
   ['휨비','같은 축력조건의 기둥 최소 설계휨강도 합에 대한 보 최대 설계휨강도 합의 1.2배다. 실제 슬래브 인장철근과 유효폭은 별도다.']])+
  warn('기하 검토에서 통과한 간격과 현장의 실제 정착·지지·구속 성능은 구별해야 한다. 결속이 풀리거나 실측 치수가 조건을 벗어나면 재설계한다.');
}

function beam(d){
 const {counts:c,beam:b,ends:e,integrity:i}=d.anchors;
 return h(7,'보 주근의 연속성과 기둥 안쪽 정착','KDS 14 20 52 · 14 20 80 4.6.4')+
  beamDiagram39({axis:'X',floor:1})+
  grid(['종류','끝 또는 쌍','요구 mm','가용 mm','최대비'],[
   ['D13 표준갈고리 90°',c.hook,e.hook],['D16 직선',c.straight,e.straight],['D16 관통 깊이',c.through+'쌍',e.through]
  ].map(([label,n,q])=>[label,n,f(q.required),f(q.available),f(q.ratio,4)]))+
  note('직선 D16은 상부철근 가정에서 내진 기본값의 3.5배를 적용한다. 구속 심부 밖의 길이는 1/1.6만 인정했다. 일반 인장 정착과 내진 정착의 큰 값을 사용하고 압축 정착은 따로 확인했다.')+
  kv([['상하부와 연속근','보 21개에서 두 면 모두 연속 4본을 검토했다. 바깥 2본만으로는 최소 철근량 검토비가 '+f(d.bounds.corner)+'이다. 변곡점 연장 길이는 '+f(i.extension,1)+' ≥ '+f(i.required,1)+' mm다.'],
   ['횡근과 지지','후프 '+num(c.hoops)+'조와 연결철근 '+num(c.crossTies)+'본. 조립 내부 ±2, 최종 이동 5 이내에서 최소 간격 '+f(b.minClearAt5)+', 피복 '+f(b.coverAt5)+', 최대 지지 간격 '+f(b.supportAt2)+' mm다.'],
   ['실측 기준','기둥 후프의 반대편 내면에 정지판을 맞춘다. 무관하게 끝을 ±5 이동하면 300개 끝에서 미도달 또는 초과가 가능하다.']])+
  barsPlot39('보 주근 정착과 연속성',[
   ['갈고리 길이',e.hook.ratio],['직선 길이',e.straight.ratio],['관통 깊이',e.through.ratio],
   ['연속 상하근 배근량',i.fraction],['변곡점 연장',i.required/i.extension]
  ])+
  warn('원본 직선 정보만으로는 일체성 검토가 NG다. 실제 굽힘 방향과 폐합 단차, 결속 상태, 리브 및 제작공차를 좌표표와 대조해야 한다. 같은 철근의 폐합 끝 사이 공칭 여유는 '+f(b.minClosure)+' mm다.');
}

function development(d){
 const o=d.columns,[small,big]=o.groups,c=d.cage.confinement;
 return h(8,'6개 기둥선의 상·하단 정착','직선 이형철근 · mm')+
  note('상단은 더 얕은 직교보의 아래 면에서 기둥 끝까지, 하단은 기둥과 기초판의 접합면에서 잰다. 기둥선마다 16본을 연속으로 두고 기둥의 중간 이음은 가정하지 않았다.')+
  grid(['종류','전체 본수','최소 c','인장 ld','압축 길이','하단 여유','지붕 여유'],o.groups.map(b=>
   [b.designation,b.count,f(b.c),f(b.ld),f(b.compression),f(b.baseMargin),f(b.roofMargin)]))+
  kv([['일반 인장','KDS 14 20 52 식 (4.1-2). 코팅 없음, 크기계수 1, Ktr = 0, c / db 상한 2.5. Ø28.6에서 0.9 × 28.6 × 400 / (√40 × 2.5) = '+f(big.ld)+'이다.'],
   ['하단 매입','705 − 50 = '+o.baseMin+'이다. 총오차를 ±40으로 관리하면 최단 665에서 D29 여유가 '+f(big.measured40Margin)+'이다. 추가 시공오차를 별도로 더할 수 없다.'],
   ['지붕부','높이 120 연장, 끝 피복 45, 끝 오차 ±3. 가용 '+o.roofMin+', 기준 전장 '+num(o.stock)+'이다. 상부 횡근을 지나 '+f(d.cage.pitch.rodOverrun,1)+' 이상 연장된다.'],
   ['상대 위치','기둥 중심에서 D29 네 모서리 좌표는 ±326.6이다. 1단의 접촉과 비접촉을 구별하고 연결철근 양끝을 교대로 설치한다.']])+
  reach39([['기초 · 끝 오차 50',o.baseMin,big.ld],['기초 · 끝 오차 40',665,big.ld],
   ['기초 · 1.25배 요구',o.baseMin,big.ld*1.25],['지붕 · 끝 오차 3',o.roofMin,big.ld],['지붕 · 보 정착식 감도',o.roofMin,big.beamRuleSensitivity]])+
  h(9,'추가 정착 길이와 배근량의 감도','mm · 적용 범위 확인 필요')+
  grid(['강화 가정','D25 여유','D29 여유','검토 위치'],[
   ['1.25 × ld',f(small.extendedBaseMargin),f(big.extendedBaseMargin),'기초 매입'],
   ['1.25 × ld',f(small.extendedRoofMargin),f(big.extendedRoofMargin),'지붕 끝'],
   ['2.5 × 내진 기본길이',f(small.beamRuleMargin),f(big.beamRuleMargin),'보 조건을 지붕에 가정']
  ])+
  note('기둥 주근 면적 '+num(c.area)+' mm², 비율 '+f(c.area/8100,4)+'%이다. 기초 정착은 KDS 14 20 80 4.9.2의 접합면 인장 정착을 검토했다.')+
  warn('추가 가정에서 음수는 미달이다. 해당 내진 조건이 적용되는 경우 단순 공차 관리만으로 해결되지 않는다. 기초와 최상층의 정착 상세, 구속 심부, 기계적 정착 필요 여부를 재검토해야 한다.');
}

function shear(d){
 const t=d.strength,c=t.sway.column.at;
 const cell=(label,k,n=4)=>[label,...routes39.flatMap(a=>['column','beam'].map(m=>f(t[a][m][k],n)))];
 return h(10,'전단 및 비틀림의 동시 검토','KDS 14 20 22 4.3 · 4.4 · 4.5')+
  grid(['검토 항목','직접 기둥','직접 보','확대 기둥','확대 보'],[
   cell('개별 검토 수','count',0),cell('상한 Ve (kN)','maxVe',2),cell('최소 d (mm)','minD',2),
   cell('탄성 V와 T','elastic'),cell('비틀림 문턱 대비','threshold'),cell('상한 Ve와 T','stress',5),
   cell('철근 전단·비틀림 합','flow',5),cell('외곽 한 쌍 비틀림','pair'),
   cell('잔여 전단강도 대비','residual',5),cell('간격','spacing'),cell('전체 최대','ratio',5)
  ])+
  note('단면마다 Vc = 0, φ = 0.75, θ = 45°를 썼다. 기둥 전단은 바깥 두 다리와 전 깊이에 걸친 두 연결철근의 투영량만 쓴다. 비틀림에는 바깥 폐쇄 쌍만 쓴다. 중앙핀은 전단에 반영하지 않았다.')+
  h(11,'기둥 합성응력의 지배 위치','횡변위 확대 · '+c.member+' '+c.axis)+
  kv([['조합과 부재력',where(c)+'. Pu = '+f(c.Pu)+' kN, Vu = '+f(c.analysis)+' kN, T = '+f(c.T)+' kN·m.'],
   ['전단력','공칭 위치 예상강도에서 '+f(c.nominalVe)+' kN. 위치 오차를 고려한 양단 모멘트 상한 합 '+f(c.upperSum)+' kN·m를 순높이 2.28 m로 나누면 '+f(c.Ve)+' kN이다.'],
   ['실측 조건','유효깊이 ≥ '+f(c.d)+' mm, 폐합 면적 ≥ '+f(c.S,1)+' mm², 둘레 ≤ '+f(c.p)+' mm, 피치 ≤ 100 mm를 모두 요구한다. 비틀린 경로는 별도 실측한다.'],
   ['계산','τ = |T| p / (1.7 S²) = '+f(c.tau,5)+' MPa. √[(Ve / bd)² + τ²] / (0.75 × 2√40 / 3) = '+f(t.sway.column.stress,6)+'.'],
   ['횡근 분담','Av = '+f(c.Av)+' mm² 중 전단에 '+f(c.VSteel)+', 비틀림에 2 × '+f(c.At)+' mm²가 필요하다. 잔여 전단강도는 '+f(c.net)+' kN이다.']])+
  barsPlot39('기둥 전단과 비틀림  ·  두 해석법의 최대',[
   ['외곽만 전단에 기여',limit(d,'column','closedOnly')],['전 깊이 4지의 철근량',limit(d,'column','flow')],
   ['합성응력',limit(d,'column','stress')],['탄성 V와 T',limit(d,'column','elastic')]
  ])+
  warn('전단에 외곽 두 다리만 인정하면 철근량비가 '+f(limit(d,'column','closedOnly'),4)+'까지 올라간다. 연결철근 정착 확인이 필요하다. 전단과 탄성 비틀림의 동시 검토는 소성 재분배 시 최대 토크의 증명이 아니다.');
}

function sensitivity(d){
 const t=group(d,'transfer'),alt=d.supplement;
 const peaks=k=>t[0][k].map((_,i)=>max(...t.map(a=>a[k][i].ratio)));
 const row=(title,k)=>[title,...peaks(k).map(v=>f(v,5)),num(t.reduce((s,r)=>s+r[k].reduce((a,b)=>a+b.over,0),0))];
 const p=d.strength.sway.column.at;
 const z=alt.extra.sway;
 return h(12,'인장철근 도심에 따른 기둥 전단 감도','기둥 18개 × 2축 × 100조건 × 2방법')+
  note('예상휨강도 Mpr는 인장 항복 500 MPa로 계산한다. KDS 14 20 22 1.5에서 d는 압축연단부터 종방향 인장철근 중심까지의 거리다. 인장근 분류에 사용할 응력 상태를 달리해 다시 계산했다.')+
  grid(['방법','1층 최대','2층 최대','3층 최대','초과 행'],[
   row('공칭 400 MPa로 분류','fy400'),row('위 도심에서 13 차감','minus13'),row('일괄 d = 437 mm','allSteel'),
   row('437 + 접합부 전달 상한','joint'),row('추가로 역전단 ≤ 15 kN 가정','reversalTrial')
  ])+
  note('앞 표의 각 행은 대안이다. 2층의 초과 2,400행을 1.4배 판정 686쌍에 합산하지 않는다. 15 kN은 가정일 뿐이며, 확인되지 않은 전달 제한을 원장에 적용하지 않았다.')+
  barsPlot39('2층 검토 가정에 따른 차이',[
   ['예상강도 도심과 공차',limit(d,'column','ratio')],['공칭 도심과 공차',peaks('minus13')[1]],
   ['접합부 전달 상한',peaks('joint')[1]],['역전단 제한 가정',peaks('reversalTrial')[1]]])+
  h(13,'위치 오차와 이웃 기둥의 영향','KDS 14 20 80 4.5.5(1) 추가 비교')+
  kv([['인장근 전이','500 MPa 평형에서 가장 가까운 4본 중 하나가 인장으로 바뀔 축력의 상한은 '+f(p.criticalPu)+' kN이다. Pu 최솟값과의 여유는 '+f(min(...group(d,'column').map(v=>v.minMargin)))+' kN에 그친다.'],
   ['위치 조건','총 이동 5와 단면 내 상대 위치차 2를 함께 제한한다. 4와 2로 줄이면 축력 여유는 '+f(min(...t.map(q=>q.controlledMargin)))+' kN이다. 철근 중심이 다르면 재검토한다.'],
   ['단면 평형','각 부호에서 z = x₀ + 5/9 mm로 잡았다. 콘크리트 모멘트는 17 B z², 각 철근은 Ai × max[400(z − xi + 5), 500(xi + 5 − z)]로 제한하고 P(H/2 − z)를 더했다.'],
   ['상하층 평형','양단 모멘트와 접합부의 연결보 강도 및 해석 전단 하한을 동시에 고려했다. 역방향 전단을 허용하면 3층은 1 이하이나 2층은 남는다.'],
   ['역방향 전단','탄성 역전단은 방법별 '+t[0].reversed+'행, 최대 '+f(max(...t.map(v=>v.peakReverseKN)))+' kN이다. 2층 충족에 필요한 3층 역전단 상한은 보·기둥에 위치 오차를 반영할 때 '+f(min(...t.map(v=>v.minimumReverseKN)))+' kN이다.'],
   ['독립 검산','기둥 위치 독립 ±5와 d 차감 13을 적용한 별도 전달 검토에서 2층 '+(z.after[1]*2)+'행 초과. 외곽 4본을 ±4로 제한한 경우 최대 '+f(max(...z.jig4,...alt.extra.direct.jig4),5)+'이다.']])+
  warn('탄성 역전단 관측값은 소성 상태의 상한이 아니다. 400 MPa 분류에서 2층 대안을 채택하거나 저축력 부재의 유효깊이 적용 기준을 확정하기 전까지 전단 설계는 보류한다.');
}

function sections(d){
 const t=d.strength,p=t.sway.panelPeak,q=d.supplement.examples,b=d.anchors.integrity;
 const row=(text,k)=>[text,...routes39.flatMap(m=>{
  const v=t[m][k];return [num(v.count),f(v.ratio,5),v.failures??v.over];
 })];
 return h(14,'같은 위치에서 검토한 부재 내력','축력·2축 휨 · 해석법별 최댓값')+
  grid(['구분','직접 수','최대비','초과','확대 수','최대비','초과'],[
   row('기둥','columns'),row('보','beams'),row('전체 단면','sections'),row('접합부 면','atFaces'),
   row('1.4배 지배점','critical'),row('영점 밖 내부점','nonzero'),row('접합부 전단','panel'),row('강기둥 비교','hierarchy'),
   row('기둥 탄성 합력','biaxialColumn')])+
  note('위치는 각 기둥 분할점, 보 끝과 극값, 접합부 면, 초과 구간 지배점 및 영점 밖 내부점이다. 항목 사이에 같은 위치가 포함된다. 공칭 배근의 축력·2축 휨 상관 검토이며 전 길이 내력의 하한을 보증하지 않는다.')+
  kv([['접합부 지배',p.node+' '+p.axis+'에서 보 인장력 '+f(p.allBars,1)+'과 기둥 전단 상한 '+f(p.adjacent,1)+'의 합 '+f(p.demand,1)+' kN. 전단강도 '+f(p.capacity,1)+' kN 대비 '+f(t.sway.panel.ratio,5)+'이다.'],
   ['보 주근 일부만 고려','연속근의 정·부 휨강도를 별도 계산했다. 부모멘트 검토비 '+f(b.negative.negative.ratio,4)+', 정모멘트 검토비 '+f(b.positive.positive.ratio,4)+'이다.']])+
  barsPlot39('단면·접합부 검토비',[
   ['기둥 단면',peak(d,'columns')],['보 단면',peak(d,'beams')],['접합부 전단',peak(d,'panel')],
   ['강기둥 비교',peak(d,'hierarchy')],['보 연속근 · 부모멘트',b.negative.negative.ratio],['보 연속근 · 정모멘트',b.positive.positive.ratio]])+
  h(15,'배근을 바꾼 단면 검산','C39 해석력을 고정한 반례')+
  grid(['가정','합성응력비','초과 행','전부 인장인 행'],[
   ['초기 D25 위치','old25'],['동일 위치의 전부 D25','same25'],['전부 D25 · 5 mm 이동','shift25'],
   ['D29 혼용 · 독립 이동 예','free5']
  ].map(([v,k])=>[v,f(q[k].stress,5),num(q[k].over),num(q[k].allTensile)]))+
  warn('단면 민감도는 동일한 힘을 가한 검산이다. 이 결과만으로 변경한 건물의 자중·강성·내력을 승인하지 않는다. 현장 설계에는 실제 철근 위치와 연속성, 하중 및 구속 상세를 반영해 다시 해석해야 한다.');
}

function counts(d){
 const a=d.comparison;
 const rows=routes39.flatMap(m=>['basic','all'].map(k=>{
  const {before,after,change}=a[m],b=change[k];
  return [name(m),k==='basic'?'기본 18':'전체 100',num(before[k].over),b.removed,b.added,num(after[k].over),num(after[k].clear)];
 }));
 const outcomes=routes39.map(m=>{
  const r=a[m].after.all;
  return [name(m),num(r.pairs),num(r.intervals),num(r.containZero),num(r.finiteWitnesses),num(r.underResolved)];
 });
 return h(16,'1.4배 초과의 변경 이력','KDS 14 20 20 4.4.2 · 확대효과')+
  note('두 주축의 같은 좌표에서 |M₂|와 1.4 |M₁|을 비교한다. M₂는 2차 효과를 포함한 전체 모멘트다. 한 축, 한 구간이라도 초과한 부재·조합·편심 한 쌍을 한 번만 센다. 전체 조건은 기본 18개를 포함한다.')+
  grid(['경로','범위','C38','해소','신규','C39','순경간 내'],rows)+
  kv([['기본 직접해','기본 702쌍에서 C101의 MAX-EX-N, MIN-EX-N과 C111의 MAX-EX-P, MIN-EX-P가 해소됐다. 이 네 쌍은 다른 위치에도 초과가 없다.'],
   ['초과 유지','기본 직접해 '+a.direct.change.basic.kept+'쌍 중 같은 축의 구간이 겹치는 쌍은 '+a.direct.change.basic.overlap+'개, 초과 위치가 달라진 쌍은 '+a.direct.change.basic.relocated+'개다.'],
   ['확대법','기본에서 12쌍씩 사라지고 생겼다. 전체 100조건에서는 '+a.sway.change.all.removed+'쌍 해소와 '+a.sway.change.all.added+'쌍 신규가 함께 발생했다.']])+
  grid(['기본 18조합','보 초과','기둥 초과','두 축 성분별 수¹','합성벡터 비교','전체 쌍'],
   routes39.flatMap(m=>['before','after'].map(k=>{
    const v=a[m][k].basic;
    return [(k==='before'?'C38 ':'C39 ')+name(m),v.beams,v.columns,v.overAxes,v.vector,v.pairs];
   })))+
  note('¹ 한 부재에서 두 축이 모두 초과하면 성분별 수는 2로 계산한다. 합성벡터는 비교용이다. 주축별 기준을 바꾸지 않았다.')+
  grid(['C38에서 C39로 해소된 쌍','변경 후 양상'],a.direct.change.changed.map(v=>[v.id,'해당 부재·조합·편심에서 전 길이 초과 없음']))+
  h(17,'부재 단부와 지지면만 검토했을 때','전체 100조건')+
  grid(['경로','전 쌍','축별 구간','영점 포함','영점 밖 초과','8등분 누락 쌍'],outcomes)+
  grid(['경로','단부 초과 / 수','면 초과 / 수','기둥 단부 5%','지지면 최대비'],routes39.map(m=>{
   const r=a[m].after.all;
   return [name(m),r.endOver+' / '+num(r.ends),r.faceOver+' / '+num(r.faces),r.over5+' / '+num(r.columnEnds),f(r.highestFace.ratio,5)];
  }))+
  note('몸체의 중간 지점도 추적한다. 각 해석법에서 단부와 지지면을 별도로 15,600개씩 대조했으며, 단부·면의 통과로 순경간 초과를 지우지 않았다.')+
  warn('KDS의 적용 부재와 비교 위치, 변곡점 처리에 관한 소관 부처의 공식 회신은 확보하지 못했다. 보를 포함한 전 길이 성분별 검토는 이 프로그램의 보수적인 조사 범위다.');
}

function zero(d){
 const {example:q,mesh}=d.supplement,z=q.zone,w=z.witness;
 const locate=x=>84+570*(x-z.start)/(z.end-z.start);
 const graph='<svg role="img" aria-label="초과 구간 안에서 1차 모멘트 영점과 별도 검토점" viewBox="0 0 744 148" style="display:block;width:100%">'+
  '<rect x="84" y="48" width="570" height="32" fill="#f8e0d6"/><path d="M24 64H720" stroke="#374962" stroke-width="1.5"/>'+
  [[z.start,'구간 시작',29],[w.x,'영점 밖 검토',111],[z.x,'1차 영점',29],[z.end,'구간 끝',111]].map(([x,n,y])=>
   '<g transform="translate('+locate(x)+' 0)"><path d="M0 41V89" stroke="#924728"/><circle cy="64" r="5" fill="#924728"/>'+
   '<text text-anchor="middle" y="'+y+'" font-size="14" fill="#172f48">'+n+' '+mm(x)+'</text></g>').join('')+
  '<text x="716" y="138" font-size="12" text-anchor="end">i단에서 잰 거리 (mm)</text></svg>';
 return h(18,'영점 밖에서도 남는 초과의 예','직접 2차 · '+q.member+' / '+q.combo+' / '+z.axis)+
  note('붉은 범위는 모멘트의 크기가 기준을 초과하는 위치다. 아래 비교는 좌표와 모멘트의 반올림 전 수치로 계산한다.')+graph+
  grid(['검토점','거리 mm','M₁ (kN·m)','M₂ (kN·m)','절댓값 차이¹','단면비'],[
   ['영점 밖',mm(w.x),f(w.first,6),f(w.second,6),f(w.excess,6),f(w.capacityRatio,7)],
   ['1차 영점',mm(z.x),f(z.before,6),f(z.after,6),f(z.amount,6),f(z.capacityRatio,7)]])+
  note('¹ |M₂| − 1.4 |M₁|. 영점에서 비율을 만들지 않았다. 별도 내부점의 모멘트비는 '+f(abs(w.second/w.first),4)+'이며 단면 강도 검사와 다른 판정이다.')+
  h(19,'분할 간격과 강성을 바꾼 재계산','하중과 좌표 고정')+
  kv([['분할 수','기둥을 4·8·16등분했다. 분할점 사이의 단면력 함수에서 근을 추적하고 보에는 등분포하중의 2차항을 포함했다.'],
   ['강성 변화','E와 G를 같은 비율로 1·2·4·8·16·32배 바꾼 가상 조건까지 '+mesh.runs+'회 계산했다. 부재별 단면을 제안하는 실험은 아니다.'],
   ['공통 초과','기본 '+mesh.pairs+'쌍과 전체 '+num(mesh.zones)+'구간에서 1차 모멘트가 0이 아닌 공통 내부점을 확인했다. 구간의 크기가 작아져도 초과가 다시 나타났다.'],
   ['수치 한계','기울기 상한을 이용해 확인한 가장 작은 공통 하한은 '+f(mesh.minCertifiedNM,4)+' nm다. 실제 균열 폭이나 시공 치수로 해석할 수 없다.']])+
  grid(['하중 해석','주요 지지면','위치','1차 모멘트','전체 모멘트','비율'],
   routes39.flatMap(k=>['basic','all'].map(z=>{
    const v=d.comparison[k].after[z].highestFace;
    return [name(k)+(z==='all'?' 전체':' 기본'),v.member+' '+v.axis,v.side,f(v.one,6),f(v.two,6),f(v.ratio,5)];
   })))+
  note('지지면 최대비와 중간 구간의 최대 초과점은 서로 다른 위치다. 단위는 kN·m이고 i, j는 부재의 시작과 끝을 뜻한다.')+
  warn('힘이 작은 구간을 임의로 제외하거나 1차 모멘트에 임의 하한을 넣지 않았다. 절대 초과량과 단면 검토비, 위치를 함께 읽어야 한다.');
}

function mat(d){
 const m=d.mat,g=m.geometry,r=m.reference,p=g.placement;
 return h(20,'독립기초 기각과 전면기초 대안','KDS 14 20 22 4.11.2 · mm')+
  raftDiagram39(m)+
  grid(['검토 기준','ld','h + ld','가용','평균 깊이 여유','최심층 여유'],[
   ['하부근',g.bottom],['상부근',g.top]].map(([title,b])=>
    [title,mm(b.ld),mm(b.required),mm(b.available),mm(b.margin),mm(b.deepestMargin)]))+
  note('하부 두 층은 상면에서 605와 685, 상부 두 층은 115와 255 위치다. 기둥군 이동 10과 깊이 13, 끝 후퇴 50을 검토했다. 평균 깊이와 가장 먼 철근을 구분했다.')+
  kv([['기존 독립기초',r.extensionCount+'곳 모두 연장 검토비 '+f(r.extension,5)+'로 미달했다. 재해석 반력 1,200개 중 '+r.partial+'개에 부분 접촉이 발생했다.'],
   ['망의 실제 간격','수평 위치 ±3, 높이와 기둥근 ±5에서 보수적인 순간격은 '+mm(p.jig3Gap)+', D29와 순격은 '+mm(p.gap29)+'다. 두 방향 하부망을 피하도록 축근을 배치한다.'],
   ['조건 이탈','망 위치를 각각 ±5까지 허용하면 순격 '+mm(p.clear5)+', 최대 피치 '+mm(p.pitch5)+'다. 수직 위치에 13까지 허용할 때 간격 하한도 '+mm(p.clear13)+'으로 미달한다.']])+
  grid(['방향','한 면 본수','상부 깊이','하부 깊이','기준 길이','간격 최대¹'],g.layers.map(w=>
   [w.axis,w.count,mm(w.top),mm(w.bottom),mm(w.cut),mm(w.pitch+2*p.horizontal)]))+
  note('¹ 하부 두 방향의 교차 지점과 기둥 축근을 평면상으로도 분리했다. 철근 위치 오차로 늘어나는 간격 6 mm를 포함한다.')+
  barsPlot39('전면기초 검토비',[['하부근 연장',m.checks.bottomExtension],['상부근 연장',m.checks.topExtension],['D29 정착',m.checks.columnDevelopment]])+
  warn('전면기초는 같은 고정지점 반력을 받아 검토한 별도 대안이다. 입력에 남아 있는 6개 독립기초를 자동으로 교체하지 않았다. 지반과의 상호작용 및 철근의 실제 제작·시공 순서를 확인해야 한다.');
}

function contact(d){
 const m=d.mat,g=m.geometry,c=m.checks,t=m.loads;
 return h(21,'전면기초 지압과 단면 검산','9.70 × 11.90 × 0.84 m')+
  grid(['검토 항목','값','의미'],[
   ['하중과 편심',num(t.placements)+'개 상태','100조건 × 2방법 × 중심·모서리 5위치'],
   ['접촉압 범위',f(t.minGrossKPa,2)+' ~ '+f(t.maxGrossKPa,2)+' kPa','강체·평면 지압 가정의 계수값'],
   ['필요 마찰계수',f(t.requiredFriction,4),'실제 지반 마찰은 미확인'],
   ['X / Y 휨비',f(c.flexureX,4)+' / '+f(c.flexureY,4),'판 단위폭 정적 평형'],
   ['일방향 / 띠 전단',f(c.oneWay,4)+' / '+f(c.stripShear,4),'지지영역과 불리한 절단면 검사'],
   ['2방향 전단',f(c.punching,4),'기둥 둘레 모멘트 전달 포함'],
   ['접합면 철근',f(c.postSteel,4),'2축 모멘트·전단·비틀림'],
   ['단위폭 배근 분포',f(c.metreStrip,5),'1 m 구간별 최솟값 · 위치오차에 민감']
  ])+
  h(22,'사용하중과 별도 판 해석','지반 자료 미확보')+
  grid(['사용조합','평가방법','지압 kPa','철근응력 MPa','균열모멘트 대비'],m.service.map(v=>
   [v.key,v.method==='direct'?'직접 2차':'1차',f(v.maxGrossKPa,3),f(v.steelMPa,2),f(v.grossRatio,4)]))+
  grid(['Ritz 분할','휨강성 배수','최대비','검토 수'],d.supplement.plate.map(t=>[t.n,f(t.factor,2),f(t.peak,5),'각 200상태']))+
  note('위 독립 판 해석은 동일한 평면 반력장의 휨을 비교한다. 정적 허용 응력장과 판의 국부값은 가정이 다르다. 11.90 m 정방형 대안의 계산 최대비는 '+f(m.square.maximum,5)+'다.')+
  barsPlot39('전면기초 상세와 전단',[['일방향 전단',c.oneWay],['띠 전단',c.stripShear],['2방향 전단',c.punching],['단위폭 배근 분포',c.metreStrip],['배근 간격',c.slabPitch]])+
  warn('기준면의 허용 지내력, 침하, 부력, 활동, 경계, 사용 균열폭과 지반 스프링을 확인하지 못했다. 다른 건물의 지내력은 대입하지 않았다.');
}

function evidence(d){
 const e=d.external,r=e.againstJS;
 const exp=x=>x.toExponential(3);
 return h(23,'독립 해석 기록과 검산 범위','원본 입력과 부호를 유지한 대조')+
  note('두 해석기는 C39와 같은 합성 모델과 100개 조합·편심을 사용했다. 공개 기록에는 각 해석기마다 단부 모멘트와 지점 반력 '+num(e.rawEndAndReactionCount)+'개, 초과 구간 경계의 압축 잔차와 검증값을 저장했다.')+
  grid(['해석기','경로','단부차 kN·m','반력차 kN','반력모멘트차 kN·m','경계차 mm'],
   ['opensees','scipy'].flatMap(k=>['first',...routes39].map(path=>{
    const m=r[k].ends[path];
    return [(k==='scipy'?'SciPy ':'OpenSeesPy ')+e.solverVersions[k],path==='first'?'1차':name(path),
     exp(m.endKNm),exp(m.supportKN),exp(m.supportKNm),path==='first'?'해당 없음':exp(1000*r[k].boundsM[path])];
   })))+
  kv([['동일 위치 확인','직접 2차 '+num(e.intervals.direct)+'구간, 횡변위 확대 '+num(e.intervals.sway)+'구간이 대응한다. 최대 차이는 각 해석기와 앱 사이의 절댓값이다.'],
   ['입력 SHA-256',d.source],['외부 기록 SHA-256',e.sha256],
   ['검산 파일','verification/evidence/rc39/solvers.json. 독립 해석기 실행과 저장된 외부 계산값 재검증을 구별한다.']])+
  h(24,'채택 전에 필요한 확인','해석 검산 · 현장 검토 분리')+
  grid(['항목','확인할 내용'],[
   ['기준 적용','KDS 14 20 20 4.4.2 해석과 변곡점, 저축력 부재의 순경간·유효깊이, 지진상세 적용판'],
   ['접합부','실측 피복, 후프 폐합, 지그 공차, 표준갈고리 방향, 지지와 연결철근 전단 기여'],
   ['전단 및 비틀림','2층 상쇄 가능 범위, 2축 소성 상태, 슬래브 참여와 종방향 비틀림 철근 필요성'],
   ['기초','경계·지반 검토서, 실제 반력값과 지반 연성, 상하부망 배치, 매입 및 사용성']
  ])+
  kv([['기준 원문','국가건설기준센터 KDS 14 20 01, 20, 22, 50, 52, 70, 80 및 KCS 14 20 11. 조항별 출처와 계산 가정은 저장소 docs/elastic/RC39.md에 수록했다.'],
   ['해석 원장','검토 화면에서 두 해석법의 부재·조합별 원장과 축별 구간을 다시 계산할 수 있다. 시공·제작 지시용 자료로 사용하지 않는다.'],
   ['검토 기록','부재의 계산 결과는 해당 설계 가정에만 적용된다. 원본 모델, 좌표표, 특별 상세 조건과 해석 절차를 함께 보관한다.']])+
  warn('이 계산서는 합성 예제의 검토 기록이다. 프로그램의 회귀시험 통과가 구조기준 적합이나 안전성을 보증하지 않는다. 설계·제작·시공 전송을 차단했다.');
}

function diaphragm(d){
 const a=d.supplement.diaphragm;
 const extra=d.cage.confinement.area-.01*900*900;
 return h(25,'보와 기둥이 함께 변형되는 조건의 추가 검산','별도 하중 경로 · d = 437 mm')+
  note('8쪽의 정적 전달 상한에서 2층 초과가 남아 18개 절점의 수직평형과 강막 3개의 회전·평행이동을 추가했다. 각 조합의 Pu와 횡하중을 고정하고 탄성 기둥과 보의 비틀림강성을 함께 고려했다.')+
  grid(['위치','전단 상한 kN','비틀림 kN·m','합성비','2축 상한비','간격 포함¹'],a.map((v,i)=>
   [(i+1)+'층',f(v.shear),f(v.twist),f(v.stress,5),f(v.stressXY,5),f(v.ratio,5)]))+
  note('¹ 부재별·축별 상한과 피치 100 mm에 대한 검토다. 여기서의 비틀림은 기존 탄성해의 토크와 다르다. 층별 표의 최대값이 같은 상태에서 동시에 발생한다는 뜻은 아니다.')+
  barsPlot39('전단·비틀림 단면과 횡근 검토',[
   ['2층 · 정적 전달 상한',max(...group(d,'transfer').map(t=>t.joint[1].ratio))],
   ...a.map((t,i)=>[(i+1)+'층 · 강막과 변형 적합',t.ratio])])+
  h(26,'비틀림철근의 남은 검토','KDS 14 20 22 4.4.1 · 4.5.2(4)')+
  grid(['위치','보 토크 상한 kN·m','기둥 추가 종근 mm²','축휨 모멘트 합 상한 kN·m'],a.map((t,i)=>
   [(i+1)+'층',f(t.beamTwist,2),f(t.addLongitudinal,1),f(t.columnMoment,2)]))+
  kv([['상한 비교','이 가정에서 2층 2,400행의 전단·비틀림 단면 및 횡근 초과는 0행이다. 그러나 보와 기둥의 토크 상한이 무시 문턱을 초과하므로 원래 판정에 반영하지 않았다.'],
   ['종근 중복 금지','예를 들어 1%를 전부 다른 역할에 남겨 두면 기둥 철근 여유는 '+num(extra)+' mm²다. 2층 비틀림 상한에 필요한 추가 종근 '+num(Math.ceil(a[1].addLongitudinal))+' mm²를 충족한다고 볼 수 없다. 실제 동시 축력·휨·비틀림과 상세를 다시 확인해야 한다.'],
   ['독립 대조','보 양끝 휨의 허용영역과 층별 수직평형을 별도로 검토했다. 단면 항복 비교에는 축휨 전용 탄성환산단면을 사용했다.']])+
  warn('강막, 고정 축력, 외력과 기둥 탄성 유지를 가정한 조건부 계산이다. 균열 후의 비틀림 재분배, 소성 상태와 종방향 정착 성능은 확정할 수 없다.');
}

function dense(d){
 const rows=group(d,'dense'),q=rows[0],old=d.cage.pitch;
 const maxRow=(i,k)=>max(...rows.map(r=>r.floors[i][k]));
 const count=k=>num(rows.reduce((total,r)=>total+r.floors.reduce((s,v)=>s+v[k],0),0));
 return h(27,'순기둥 횡근을 좁힌 대안','동일 부재력 · 층별 2,400행 · d = 437 mm')+
  note('인장근 분류에 불리한 깊이를 적용했다. 전단력은 양단 예상휨강도의 상한으로 유지했다. 접합부 강도로 전단력을 줄이지 않았다. 2·3층은 각 26구간에서 33구간으로 조정했다.')+
  grid(['위치','구간 수','공칭 s mm','검측 상한¹','Ve kN','φVs kN','전단비','합성비'],q.floors.map((t,i)=>
   [t.floor+'층',t.intervals,f(t.nominal),f(t.s),f(maxRow(i,'Ve'),2),f(t.capacity,2),f(maxRow(i,'ratio'),5),f(maxRow(i,'combined'),5)]))+
  note('¹ 각 단 위치 ±5 mm를 포함하며 표는 반올림했다. Vc = 0, 유효 Av = 794.3805 mm², fyt = 500 MPa. φVs는 전단철근량과 4.3.4(9) 상한 중 작은 값이다. 전단비에는 최소량과 간격을 포함했다.')+
  barsPlot39('2층 · 유효깊이와 계산 조건을 고정한 비교',[
   ['전단 단독 · 33구간',maxRow(1,'ratio')],['전단과 비틀림 합성',maxRow(1,'combined')],
   ['전단 단독 · 외곽 2지만',maxRow(1,'outer')],['비틀림 무시 한계 대비',maxRow(1,'threshold')]])+
  h(28,'같은 철근에서 두 판정이 다른 이유','KDS 14 20 22 4.3 · 4.4.1 · 4.5.1')+
  kv([['전단 단독','동시 탄성 토크가 식 (4.4-3)의 무시 한계 미만이다. 이 절차가 인정되면 초과는 '+count('oldOver')+' → '+count('over')+'행이다. 4가닥의 정착과 전단 기여를 전제로 한다.'],
   ['합성식 유지','식 (4.5-1)을 유지하면 단면에 걸리는 합성응력은 횡근을 좁혀도 변하지 않는다. 초과 '+count('combinedOver')+'행을 유지했다. 15쪽의 다른 하중 경로에는 무시 한계를 적용할 수 없다.'],
   ['공간 검토','D16 '+num(old.totalTies)+' → '+num(q.total)+'본. 2층 갈고리 교대 순서가 뒤집혀 패널 18곳을 다시 검사했다. 단간 '+f(q.between,2)+', 패널 '+f(q.panels,2)+', 조립체 최소 '+f(q.gap)+' mm다.'],
   ['보류 사항','외곽 두 가닥만 인정하면 '+count('outerOver')+'행이 미달한다. 4가닥 정착, 슬래브 인접부와 기구별 토크를 확인한다.']])+
  grid(['2층 구간 수','한계 s mm','전단비','철근 분담비','전단 초과 행','추가 질량 kg'],d.supplement.spacing.map(t=>
   [t.n,f(t.s),f(t.shear,5),f(t.flow,5),num(t.ng),num(t.addedKg)]))+
  note('추가 질량은 2·3층을 같은 수로 분할할 때의 전체 증분이다. 32구간도 전단량을 충족하지만 철근 분담비의 여유가 작아 33구간을 검토했다. D16 이론 질량 1.56 kg/m를 썼다.')+
  note('KDS 41 20 00 4.3.2의 기둥 단부와 같은 상세가 간격까지 포함하는지는 미확정이다. 패널 공칭 137.4·138 mm를 유지했다. 중앙 연결철근의 구속 기여가 빠지면 Ash가 부족하다.')+
  warn('고정된 단면력의 추가 검산이다. 변경 물량에 따른 자중과 실제 시공성은 다시 검토해야 한다. 입력이나 원장의 판정을 자동으로 변경하지 않는다.');
}

function alternatives(d){
 const {material:m,thick:q,fullInterval:wide,credit95:loss}=d.supplement;
 const b=d.anchors.beam,i=b.inspection;
 return h(29,'가공 및 조립 한계','보 D10 · KDS 14 20 50 4.1 및 14 20 80 4.4.3')+
  grid(['검측 위치','공칭 mm','끝별 실측 한계 mm','검토 조건'],[
   ['후프·연결철근 135°',i.tail135[1],i.tail135[0]+' ~ '+i.tail135[2],'최단에서 접촉, 최장에서 간격 확인'],
   ['연결철근 90°',i.tail90[1],i.tail90[0]+' ~ '+f(i.tail90[2],1),'6db = 57.18 · 한쪽 슬래브 구속 별도'],
   ['폐합부 축 단차',i.closureOffset,'대향점 상대변위 ≤ '+i.closureRelative,'명목 순여유 하한 '+f(b.minClosure)+' · 리브 확인']
  ])+
  note('1층 X보 주근 2열을 중심에서 ±58.5 mm에 맞추고 후프를 접선 원호로 연결했다. R40과 R33.355의 역곡선, R40 두 개로 된 복귀부를 썼다. 복귀부를 갈고리보다 10 mm 먼저 끝내 자체 간섭을 피했다. 시험 절곡과 실측이 필요하다.')+
  kv([['폐합부','두 끝만 대조하면 초안의 굽힘부 간섭을 놓친다. 후프 전체 경로의 선분과 원호를 검사하고 1 mm 상대변위 이후에도 양의 간격을 요구했다. 공칭 지름 기준이며 리브 실측 전에는 보류한다.'],
   ['의도한 접촉','조립 지그의 ±2 mm와 총변위 5 mm를 동시에 제한한다. 보 연결철근은 후프와 주근에 결속한다. 한쪽 면만 슬래브로 구속될 때는 90° 단부를 그쪽에 두는 규정을 별도로 확인한다.']])+
  barsPlot39('보 전단 간격과 유효 면적의 감도',[
   ['보 검토 최대',limit(d,'beam','ratio')],['전 구간에 최장 간격 적용',wide.ratio],
   ['같은 간격에서 면적 95%',loss.ratio]])+
  note('보 전체에 국소 최장 간격 '+f(b.localPitch,2)+' mm를 가정하면 초과 '+wide.over+'행이다. 여기에 유효 전단철근량 95%를 가정하면 '+loss.over+'행이 초과한다. 실제 감액률은 확인되지 않았다.')+
  h(30,'재료 변경과 횡구속','기둥 fck 70 MPa 가정 · d = 437 mm')+
  grid(['2층 33구간','고정 축력 재평형','최대 검토비','허용 s mm','초과 행'],[
   ['공칭 위치','휨강도 재계산',f(m.all,5),f(m.minPitch),m.overNom],
   ['좌표 ±5 mm','상한 적용',f(m.upAll,5),f(m.minUpperPitch),m.overBox]
  ])+
  note('현 배근에서 70 MPa의 횡구속 피치 상한은 '+f(m.smax,2)+' mm다. 141 mm 패널의 요구량은 '+f(m.panel,2)+' mm²로 증가한다. 강성·질량과 지점 반력은 고정했다. 재료만 변경해 적용할 수 없다.')+
  h(31,'기초 두께와 매입 연장','D13·D16 혼합망 · 6단 후프 · mm')+
  grid(['두께','D29 매입','하단 여유¹','망 연장 여유²','직사각 판³','정사각 판³'],q.map(v=>
   [v.h,v.e29,f(v.tip29,2),f(v.margin50,2),f(v.rectangle,5),f(v.square,5)]))+
  note('¹ D29는 총오차 ±25, 1.25배 인장 길이 감도다. ² 망 끝 ±50에서 상·하부 중 작은 값이다. ³ 비율은 고정단 반력으로 계산한 판 모멘트 검산값이다. 기존 5단을 유지하면 간격이 '+f(q[0].oldHoopGap,2)+' mm다.')+
  warn('6단으로 바꿔도 후프 아래 비구속 길이 '+q[0].tail+'~'+q[1].tail+' mm와 상부 D29의 추가 요구 길이 '+f(-q[0].above29,2)+' mm가 남는다. 실제 구속, 이음과 지반 조건을 확인하기 전까지 두 안 모두 보류한다.');
}

function survey(d){
 const b=d.columns.groups[1],e=d.anchors.ends.straight;
 const r=d.mat.geometry;
 return h(32,'정착 길이와 피복의 현장 검측 조건','조립 전 가공 치수와 완료 후 치수 분리')+
  note('D29 하단의 기준은 기초 접합면이다. 가공·조립·면 위치·계측 불확도를 포함한 총오차가 길이와 피복에 미치는 영향을 양쪽 경계에서 확인한다. 기준 매입 705 mm, 전면기초 두께 840 mm다.')+
  grid(['총오차 mm','최단 매입','최장 매입','최소 하단 피복','일반 정착 여유','1.25배 감도 여유'],[0,25,40,50].map(x=>
   ['±'+x,705-x,705+x,135-x,f(705-x-b.ld,2),f(705-x-1.25*b.ld,2)]))+
  note('최소 피복과 최단 매입은 서로 반대 방향 오차에서 생긴다. ±25는 검측 목표이며 ±40·±50은 길이 감도다. 단부 분류와 피복 한도, 특히 하단 거푸집까지의 순거리 허용오차는 별도 확인한다.')+
  h(33,'현장 확인 전까지 보류할 항목','KDS 14 20 50 4.2.1 · 52 4.1 · 80 4.6.4 및 4.9.2')+
  grid(['부위','검측 기준과 이탈 시 조치'],[
   ['기둥 D29','6개소 24본. 총오차 ±25이면 일반 정착 여유 '+f(b.measured25Margin,2)+' mm다. 1.25배 요구 시 직선 길이는 피복 75를 남겨도 '+f(1.25*b.ld-765,2)+' mm 부족하다.'],
   ['보 D16','반대쪽 후프 내면에 일치시키고 구속부 밖 길이를 줄여 평가한다. 최저 '+f(e.available,2)+' mm, 요구 '+f(e.required,2)+' mm다. 1.25배 가정에서는 '+f(1.25*e.required-e.available,2)+' mm 부족하다.'],
   ['보 D13','갈고리 꼬리 158 mm에서 길이 부족 5 mm까지 고려한다. 남은 153 mm와 요구 152.4 mm의 차이는 0.6 mm다. 굽힘과 끝의 피복을 각각 확인한다.'],
   ['접합부','D16 연결철근 직선부는 실측 95.4 mm 이상이어야 한다. 골재 여유 '+f(d.cage.clearance.minimum-d.cage.clearance.required)+' mm에 리브·조립·판독 오차를 포함한다. 부족하면 재검토한다.'],
   ['기초망','수평 ±3 mm와 높이 ±5 mm. 최심층 연장 최소 여유는 하부 '+mm(r.bottom.deepestMargin)+' mm, 상부 '+mm(r.top.deepestMargin)+' mm다. 축근과의 교차를 검측한다.']
  ])+
  h(34,'검측 기록란','검토용 예시 · 측정값이 없는 칸은 미확인')+
  grid(['측정 항목','검토 조건','위치와 실측 범위','측정 불확도','재검토 사항'],[
   ['기둥 조립체','내부 ±1 · 최종 5 이내'],['패널 횡근','위치 ±5 · 상대 피치 +3 이하'],
   ['보 후프','폐합 단차 11 · 상대변위 ≤ 1'],['보 연결철근','90° 57.7 ±0.3 · 135° 80 ±5'],
   ['보 단부','반대면 일치와 꼬리 길이'],['기둥선 6개','매입 705 ±25 · 끝 피복'],
   ['전면기초망','배치와 두 방향 끝 위치']
  ].map(v=>[...v,'','','']))+
  kv([['18곳 확인','패널 단간 공칭 137.4 / 138에 허용 증가 3을 더한 값과 각 위치 ±5를 모두 확인한다. 90° 되돌림의 선접촉, 135° 쪽 접선, 리브를 포함한 결속부 간격을 실측한다.'],
   ['하부근 확인','전면기초는 별도 대안이다. 굽힘 길이나 정착길이를 두 번 산입하지 않고 기둥면에서 d/2 떨어진 위험단면부터 양단의 실제 직선 연장을 확인한다.']])+
  note('단위 mm. 검측일과 적용 도면, 기기 교정값, 부재·철근 번호별 측정값과 사진은 별도 기록한다. 측정 오차를 포함한 범위가 경계를 넘으면 해당 상세를 다시 검토한다.')+
  warn('1.25배는 추가적인 길이 감도다. 예상휨강도용 강재 응력을 모든 정착식의 의무값으로 적용하지 않았다. 현장 측량과 적용 기준 확인 전에는 시공을 승인할 수 없다.');
}

export function report39(){
 const d=validate39(reference39);
 const content=[summary,model,joints,panels,beam,development,shear,sensitivity,sections,counts,zero,mat,contact,evidence,diaphragm,dense,alternatives,survey].map(fn=>fn(d));
 return {ok:true,title:'3층 RC 골조 · 배근 공차와 2차 효과 / RC39',template:DANB_TEMPLATE,
  sourceHash:d.source,reviewHash:reference39.digest,pages:framePages(content,d.source),
  status:'REVIEW_REQUIRED',designTransferAllowed:false,fabricationApproved:false,
  groundVerified:false,engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0};
}
