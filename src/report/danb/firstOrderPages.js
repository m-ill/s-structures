import {detailMargins,marginNotes} from '../../design/rc31/detailMargins.js';
import {header,note,keyValues,table} from './reportKit.js';
import {validateFirstOrder,requireLiveStudy} from '../../design/rc31/linearWorkflow.js';
import {openItems} from '../../design/rc31/openItems.js';

const fixed=(v,n=6)=>v==null?'산정 불가':v.toFixed(n);
const n=(run,key)=>run.summary.byCheck[key]?.ng??0;

export function firstOrderPages(packet,study,label){
 requireLiveStudy(study);
 validateFirstOrder(packet,study);
 const selected=packet.selected,linear=study[selected],direct=packet[selected];
 const mode=selected==='trial'?'보완안':'초기안',sc=linear.screen,b=study.before,t=study.trial;
 const ref=linear.referenceAudit;
 const floor=sc.diaphragms.reduce((a,b)=>a.maxForce>=b.maxForce?a:b);
 const {counts,groups,causes}=openItems(direct),other=openItems(linear);
 const lines=groups.map(g=>[label(g.checkId),g.count,g.ng,g.methodReview,g.incomplete,
  other.groups.find(v=>v.checkId===g.checkId)?.count??0]);
 const result=run=>run.screen?.eligible?'조건 충족':'검토 필요';
 const observed=sc.stories.filter(r=>r.q!==null);
 const governing=observed.reduce((a,b)=>a.q>=b.q?a:b);
 const row=c=>[c.level+'층',c.axis,c.pattern,fixed(c.maxQ),fixed(c.maxEnvelope),fixed(c.flexibility*1e6,4)];
 const check=(name,run)=>[name,run.summary.total,run.summary.counts.OK,run.summary.counts.N_A,
  run.summary.counts.NG,run.summary.incomplete,n(run,'rc-stability')];
 return [
  header(14,'1차 해석 적용 조건',mode+' · KDS 14 20 20:2022')+
  keyValues([['검토 범위',mode+' · 고정 지점 6개, 강체바닥 3개, 보 0.35 Ig, 기둥 0.70 Ig'],
   ['횡구속 가정','4.4.5(3)  Q = ΣPu × Δ₀ / (|Vu| × ℓc) ≤ 0.05  · 해당 축의 횡하중만 별도 해석'],
   ['층별 표본',sc.observed+'개에서 Q 산정 · 나머지 '+sc.undefinedQ+'개는 횡전단이 없어 Q 산정 불가'],
   ['최대 Q',governing.level+'층 '+governing.axis+' · '+governing.comboId+' · '+fixed(governing.q,8)],
   ['산정값','ΣPu '+fixed(governing.sumPu,3)+' kN · |Vu| '+fixed(Math.abs(governing.shear),3)+' kN · Δ₀ '+fixed(governing.drift*1000,5)+' mm · ℓc '+governing.height.toFixed(2)+' m']])+
  header(null,'층별 안정지수와 별도 포락값','강도 18개 조합')+
  table(['층','방향','지배 횡력','최대 Q','포락 최댓값','유연도 × 10⁶'],sc.floors.map(row))+
  note('유연도는 이 예제에서 적용한 각 방향의 지진·풍하중 패턴별 Δ₀/(|Vu| × ℓc) 중 최댓값입니다. 조합별 ΣPu를 곱해 별도 포락값을 구합니다. 횡전단이 없는 경우 Q를 대신할 수 없으며 다른 하중 분포는 포함하지 않습니다.')+
  header(null,'기둥 18개 양축 장주효과','4.4.1 및 4.4.6(5)')+
  table(['모델','최대 Q','최대 포락값','최대 kℓu/r','검토 한계','판정'],[b,t].map((run,i)=>
   [i?'보완안':'초기안',fixed(run.screen.maxQ),fixed(run.screen.maxEnvelope),fixed(run.screen.maxSlenderness,3),22,result(run)]))+
  note('횡구속 가정 시 k = 1, r = 0.3h를 사용했습니다. 순길이의 상한으로 절점 중심간 거리를 사용하고 양단 모멘트비에 따른 허용 세장비의 하한 22를 적용합니다. 기둥·보 모두 2차 모멘트 검토 결과를 별도로 유지합니다.',true)+
  header(null,'기초 접촉과 보 양단의 여유','추가 확인 · 종합판정 별도')+
  keyValues(marginNotes(detailMargins(packet,study))),
  header(15,'1차 해석과 2차 해석의 비교','동일 배근·동일 하중')+
  table(['해석','전체','OK','해당 없음','NG','미완료','안정성 NG'],[
   check('초기 2차',packet.before),check('보완 2차',packet.trial),check('초기 1차',b),check('보완 1차',t)])+
  note('원안과 보완안에서 각각 강도 18개·사용 3개 조합을 별도로 해석했습니다. 1차 해석은 횡하중 8개와 중력 성분 3개의 추가 해석으로 중첩을 확인했습니다. 같은 조합·같은 항목을 두 경로에서 비교하므로 건수를 합산하지 않습니다.')+
  header(null,'1차 해석의 보완 전후','수치 비교')+
  keyValues([['설계 검토','부재 39개, 접합부 18곳, 기초 6곳 · 조합별 810행'],
   ['보완 전후','NG → OK '+study.comparison.resolved.length+'건 · 잔여 NG 및 실패 '+study.comparison.remaining.length+'건 · 악화 '+study.comparison.regressions.length+'건'],
   ['평형 잔차',mode+'의 21개 조합 중 최대 '+linear.equilibrium.maxImbalanceKN.toExponential(3)+' kN'],
   ['1차 모멘트 대조',ref.comparisons+'회 · 영점 '+ref.roots+'개 · 최대 차이 '+ref.maxDifference.toExponential(3)+' kN·m'],
   ['기둥 단부','4.4.5(2) 5% 초과 '+ref.aboveFivePercent+' / '+ref.columnEnds+'개 · 횡구속 판정은 4.4.5(3) 적용'],
   ['중력만의 변위','강도 조합별 중력 성분의 최대 층간변위 '+fixed(1000*Math.max(...sc.stories.map(r=>r.gravityDrift)),6)+' mm'],
   ['강체바닥','보 축력 절댓값 최대 '+sc.maxBeamAxial.toExponential(3)+' kN · 강막 가정에 따른 수치 영점'],
   ['바닥 구속력',floor.level+'층 '+floor.comboId+' 최대 '+fixed(floor.maxForce,3)+' kN · 막 전단 및 수집재 설계 별도 미검토'],
   ['지반 확인','1차 반력별 검토를 따로 작성 · 외부 확인 '+linear.summary.independentGround+'건'],
   ['결과 식별',study.digest.slice(0,32)]])+
  header(null,'두 해석의 사용 범위','설계 전달 차단')+
  note('1차 검토의 조건이 충족되어도 KDS 14 20 20 4.4.2(2)의 위치별 2차 모멘트 초과 '+n(direct,'rc-stability')+'건은 그대로 남습니다. 1차 경로만으로 설계 적합성을 승인할 수 없습니다.',true)+
  note('실제 지반의 회전, 비틀림과 편심, 활하중 재하 배치, 강막·수집재 전달력, 내진 요구사항과 사용성 장기효과는 추가 확인해야 합니다. 상기 미완료 수는 모델에 등록된 검토 행만 포함합니다.'),
  header(16,'종합판정이 보류된 원인',mode+' · 2차 해석 기준')+
  keyValues([['종합판정','부재 '+counts.member+'건 · 기초 '+counts.footing+'건 · 원인 연결 '+causes.length+'건'],
    ['외부 확인','지반·침하 '+direct.summary.independentGround+'건 · 종합판정과 별도로 표시'],
    ['해석 방법','수치가 OK여도 계산법이나 기준 적용 근거를 추가로 검토할 수 있습니다.']])+
  table(['원인 검토','2차 연결','NG','방법 검토','미완료','1차 연결'],lines)+
  note('한 종합판정에 원인이 여러 개 있을 수 있습니다. NG, 방법 검토, 미완료는 2차 연결 행의 속성이며 서로 겹칠 수 있습니다. 1차 연결은 같은 원인의 별도 1차 경로 건수입니다.')+
  note('부재·기초별 연결은 review-causes.csv, 조합별 하중·층간변위는 storey-stability.csv에서 확인합니다. 접합부의 개별 검토와 설계 전체의 자격 확인은 이 종합판정 집계 범위 밖입니다.',true)
 ];
}
