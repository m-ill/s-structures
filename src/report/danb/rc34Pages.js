import {header,note,keyValues,table} from './reportKit.js';
import {columnDrawing,beamDrawing,footingDrawing,intervalDrawing,panelMap,offsetPlan,contactCurve,contactPair,bandDrawing} from './rc34Figures.js';
import {createRc31Model} from '../../design/rc31/model.js';

const f=(n,k=4)=>Number.isFinite(n)?Number(n.toFixed(k)):'—';
const mm=(n,k=3)=>f(1000*n,k);
const peak=(rows,key)=>rows.reduce((a,b)=>a[key]>=b[key]?a:b);
const max=(rows,get)=>Math.max(...rows.map(get));
const title=(i,name,ref)=>header(i,name,'상세 후보 · '+ref);
const item=(name,r)=>[name,r.memberId,r.comboId,r.axis,mm(r.x),f(r.excess,6)];
const key=r=>r.memberId+' · '+r.comboId;

function decision(v){
 const s=v.summary,g=v.ledger.groups,p=s.pending,prev=s.previous,m=s.magnification;
 const zones=v.comparison.zones;
 const labels={memberStrength:'부재 강도 종합',columnService:'기둥 사용 종합',beamService:'보 사용 종합',
  baseStrength:'기초 강도 종합',baseService:'기초 사용 종합',externalGround:'지반·침하 개별'};
 return title(17,'추가 상세 후보의 판정','자동 채택 안 함')+
  keyValues([['선택안',v.baselineHash.slice(0,24)+' · 앞 장의 해석 모델 유지'],
   ['상세 후보',v.sourceHash.slice(0,24)+' · 1차·2차 각 21조합 재해석'],
   ['직접 2차',s.direct.NG+'건 NG · 미검토 '+s.direct.NOT_CHECKED+'건 · 위치별 판정 유지'],
   ['탄성 1차',s.linear.NG+'건 NG · 미검토 '+s.linear.NOT_CHECKED+'건 · 적용 조건 확인 필요'],
   ['설계 전달','차단 · 지반자료, 재료 및 해석 방법에 대한 독립 검토 필요']])+
  header(null,'입력 수정과 검산','단위 mm, MPa')+
  table(['변수','선택안','상세 후보'],[
   ['골조 콘크리트 / 기초 콘크리트','36 / 24','40 / 40'],
   ['기둥 / X보','660 × 660 / 260 × 840','동일'],
   ['Y보 / 순경간','260 × 700 / 2,740','260 × 680 / 2,740'],
   ['독립기초 폭 / 두께 / 묻힘','3,150 / 600 / 455','3,178 / 585 / 400'],
   ['보 순경간 ≤ 4h 추가 검토',prev.clearSpanReview,m.clearSpanReview],
   ['확대·구속보 검산이 연결된 NG',prev.linked,m.linked],
   ['초과 구간 합계 폭',mm(zones.totalWidth.previous),mm(zones.totalWidth.current)],
   ['가장 넓은 초과 구간',mm(zones.maximumWidth.previous),mm(zones.maximumWidth.current)]])+
  note(s.eccentric?'기본 18조합과 별도로 지진 편심 16조합에서 단부 '+s.eccentric.endExcess+'곳이 1.4배를 초과합니다. 29절에서 위치와 양쪽 모멘트를 확인합니다.':'총 초과 폭과 개별 최댓값이 서로 다르게 변합니다. 후보는 검산을 위한 대안이며 원래 선택 모델과 판정을 보존합니다.',true)+
  header(null,'원래 미검토 항목별 보충 계산','중복 없는 원행 기준')+
  table(['구분','원행','수치 근거 연결','외부 자료 대기'],[
   ...Object.entries(labels).map(([id,name])=>[name,g[id].source,g[id].computed,g[id].open]),
   ['합계',p.source,p.computed,p.open]])+
  note('수치 근거가 있는 '+p.computed+'건에 직접법 NG '+p.directNGIncluded+'건이 포함됩니다. 승인 상태로 변경한 항목은 '+p.reclassified+'건입니다. 기초 사용 종합 18건은 외부 검토 54건에 의존합니다.');
}

function comparison(v){
 const s=v.summary,ref=v.external,r=ref.candidate.reference,e=r.absoluteMax;
 const rows=v.cuts.detail.rows,cages=new Map(v.details.candidate.schedule.map(x=>[x.id,x]));
 const outside=rows.filter(z=>z.end<cages.get(z.memberId).start||z.start>cages.get(z.memberId).end);
 const inside=rows.filter(z=>z.start>=cages.get(z.memberId).start&&z.end<=cages.get(z.memberId).end);
 const p=peak(rows,'excess'),critical=[item('최대 초과',p),item('순경간',peak(inside,'excess'))];
 const b=s.cuts.trial,c=s.cuts.detail;
 const err=(label,k,unit)=>[label,unit,e[k].toExponential(3)];
 return title(18,'직접 2차 해석의 초과 위치','OpenSees '+ref.candidate.version)+
  note(ref.matched?'사전 독립 검산 기록과 선택안·후보의 해석 입력, 부재축, 부호별 극값, 초과 구간, 동시 단면력 및 지진 검토 최댓값을 대조했습니다.':
   '현재 입력이나 수치와 독립 검산 기록이 일치하지 않습니다. 아래 기록을 현재 결과에 적용하지 마십시오.',true)+
  keyValues([['비교 방식','3차원 Timoshenko 보 · 강체 바닥 · Linear 및 PDelta / geomNonlinear'],
   ['사전 검산 범위','모델별 1차·2차 21조합씩 · 24절점 · 6지점 · 39부재'],
   ['현재 실행','외부 해석기를 다시 실행하지 않음 · 기록 '+ref.candidate.receipt.slice(0,20)],
   ['비교 정밀도','원검산 힘·모멘트·구간 허용차 10⁻⁶ kN, kN·m, m · 기기 간 대조는 소수 4자리']])+
  table(['기록상 최대 절대차','단위','후보'],[
   err('지점 반력','supportForceKN','kN'),err('부재 단부모멘트','endMomentKNm','kN·m'),
   err('초과 구간 경계','intervalBoundaryM','m'),err('위치별 힘','cutForceKN','kN'),err('위치별 모멘트','cutMomentKNm','kN·m')])+
  header(null,'|M₂| − 1.4 |M₁|의 구간별 최댓값','KDS 14 20 20 4.4.2')+
  table(['구분','부재','조합','축','i단 거리 mm','초과 kN·m'],critical)+
  intervalDrawing(p,cages.get(p.memberId))+
  note('영점 포함 '+v.direct.stability.firstZeroIntervals+'구간 · 순경간 안 '+inside.length+'개, 접합부 안 '+outside.length+
   '개, 경계 걸침 '+(rows.length-inside.length-outside.length)+'개. 실제 부재 끝 초과 '+v.direct.stability.physicalEndIntervals+'개. 영점에서 분모를 바꾸거나 구간을 제외하지 않았습니다.')+
  table(['동시 단면력 검산','위치','네 조건 계산','충족','추가 순길이 검토'],[
   ['선택안',b.stations,b.computed,b.met,b.spanReview],['상세 후보',c.stations,c.computed,c.met,c.spanReview]])+
  note('최대 초과 위치별 수요비의 최댓값은 단면 '+f(c.section)+', 전단 '+f(c.shear)+', 비틀림 생략 한계 '+f(c.torsion)+'입니다. 해당 위치의 양축 휨과 축력을 함께 사용했습니다. 전체 길이의 직접법 판정과 별개입니다.');
}

function restraint(v){
 const sc=v.linear.screen,h=v.restraint.summary,e=v.energy.summary;
 const exceptions=v.restraint.rows.flatMap(r=>r.exceptions.map(p=>[r.comboId,p.id,r.axis,mm(p.x),f(Math.abs(p.first),6),
  f(Math.abs(p.second),6),r.q===null?'미정':f(r.q,6)]));
 return title(19,'횡구속 조건과 전체 골조 안정성','KDS 14 20 20 4.4.1, 4.4.5')+
  keyValues([['실제 층전단력','Q = Δ₀ ΣPᵤ / (Vᵤ lᶜ) · 해당 횡하중의 탄성 변위만 사용'],
   ['횡패턴 확인',h.observed+'개 Q 산정 · '+(h.axes-h.observed)+'개는 Vᵤ = 0으로 Q 미정'],
   ['세장비 상한','k = 1, 중심선 길이, r = 0.3h · 최대 '+f(sc.maxSlenderness)+' / 22'],
   ['적용 조건','Q가 산정되는 실제 풍·지진 패턴 및 횡구속 가정을 검토하는 예제']])+
  table(['층','방향','지배 패턴','산정 Q 최대','패턴 포락','Q 한계'],sc.floors.map(r=>
   [r.level,r.axis,r.pattern,f(r.maxQ,6),f(r.maxEnvelope,6),.05]))+
  note('포락은 같은 층·방향의 최대 Δ₀ / (|Vᵤ| lᶜ)에 각 조합의 ΣPᵤ를 곱했습니다. 전단력이 0인 행을 Q 합격으로 집계하지 않았습니다. 횡력 상쇄 및 별도 비틀림 패턴에는 적용할 수 없습니다.',true)+
  header(null,'기둥 단부모멘트 증가율 5% 초과','검사 '+h.ends+'개 중 '+h.exceptions+'개')+
  table(['조합','기둥','방향','위치 mm','1차 kN·m','2차 kN·m','Q'],exceptions)+
  note('증가율 조건에 따라 전체 골조를 횡구속으로 판단할 수 없습니다. 위 '+h.noShearExceptions+'개 무전단 예외는 해당 층의 횡패턴 근거에 대한 별도 검토가 필요합니다.')+
  header(null,'기하강성 민감도','고정된 축력으로 보조 검산')+
  keyValues([['방법','강체 바닥 구속 후 '+e.dofs+'자유도 · G u = ρ K u · 1차·2차 축력 '+e.solutions+'세트'],
   ['결과','최대 ρ = '+f(e.maxRho,8)+' · 1 / (1 − ρ) = '+f(e.maxAmplification,8)]])+
  note('부재당 한 요소를 사용한 탄성 에너지 노름의 증폭 상한입니다. 국부 모멘트나 단부 증가율의 상한으로 사용할 수 없습니다.');
}

function magnification(v){
 const s=v.summary.magnification,t=v.summary.redistribution,rows=v.magnification.rows;
 const p=peak(rows.filter(r=>r.role==='column').flatMap(r=>['My','Mz'].map(axis=>
  ({...r.axes[axis],axis,id:r.memberId,combo:r.comboId,N:-r.sectionCheck.N}))),'delta');
 const b=t.peakTorsion;
 return title(20,'기둥 양축 확대와 보의 전달력','KDS 14 20 20 4.4.6')+
  header(null,'기둥의 확대계수 지배 사례',p.id+' · '+p.combo+' · '+p.axis)+
  keyValues([['축력과 모멘트','Pᵤ = '+f(p.N)+' kN · M₁ = '+f(p.M1)+' / M₂ = '+f(p.M2)+' kN·m'],
   ['최소 편심','e = 15 + 0.03h = 34.8 mm · M₂,min = '+f(p.minimum)+' kN·m'],
   ['임계축력','EI = 0.4 Eᶜ Ig / (1 + 1) = '+f(p.EI,2)+' kN·m² · Pc = π² EI / (klᵤ)² = '+f(p.Pc,2)+' kN'],
   ['확대계수','Cm = '+f(p.Cm)+' · δ = max[1, Cm / (1 − Pᵤ / 0.75Pc)] = '+f(p.delta,7)],
   ['확대 모멘트','Mc = δ max(M₂, M₂,min) = '+f(p.Mc,6)+' kN·m']])+
  note('기둥 사이에 횡분포하중이 없는 예제입니다. 단곡률은 양, 복곡률은 음으로 Cm = 0.6 + 0.4 M₁/M₂를 적용하고 최소 편심이 지배할 때 Cm을 1로 두었습니다.')+
  table(['기둥 검산','조합·부재','검토 횟수','최대 단면비'],[
   ['양축 동시 4부호',s.columns.cases,s.columns.sections,f(s.columns.maxRatio)],
   ['축력 양극값과 4부호',t.columnCases,t.columnCases*8,f(t.maxColumn)]])+
  note('기둥 '+s.axes+'축 중 최소 편심 지배 '+s.minimumControls+'축. 확대계수 자체가 1.4를 넘는 축은 '+s.amplificationNG+'개입니다. 최소 편심 포함 Mc가 원래 M₂의 1.4배를 넘는 축은 '+s.rawExcess+'개로 남습니다. 두 비교의 기준이 다릅니다.',true)+
  header(null,'절점 평형을 만족하는 전달력의 범위','탄성 민감도')+
  keyValues([['추가 작용','양단·양축 '+t.unitActions+'개 독립 단위 모멘트에 Mc − M₂ 적용 · 평형 전단 동반'],
   ['잔차','자유도 '+t.freeResidual.toExponential(2)+' · 지점 '+t.baseResidual.toExponential(2)+' kN 또는 kN·m'],
   ['기둥 축력 변화','최대 ±'+f(t.maxAxialChange)+' kN · 부재별 축력 상하단과 휨 4부호 검산'],
   ['보 검토','재분배 '+t.met+' / '+t.cases+'조합 · 단면비 최대 '+f(t.maxSection)+' · 반복 확대 제외'],
   ['비틀림 지배',key(b)+' · '+f(b.T)+' / '+f(b.threshold)+' kN·m = '+f(b.torsionRatio)]])+
  note('추가 모멘트 전량을 모든 인접 보에 중복 전가하면 비틀림 생략 기준을 넘는 사례가 '+t.duplicateTransferExceeded+'건입니다. 절점 평형을 맞춘 분배에서는 '+t.torsionExceeded+'건입니다. 두 경우 모두 적용 방식의 독립 검토가 필요합니다.');
}

function earthquake(v){
 const s=v.seismic.summary,rows=v.seismic.rows;
 const line=r=>[r.level,r.pattern,f(100*r.offset,0),r.IE,mm(r.designEdge),mm(r.allowance),f(r.driftRatioBound,5),f(r.edgeTheta,6)];
 const list=[1,2,3].flatMap(level=>[1,1.2,1.5].map(ie=>line(peak(rows.filter(r=>r.level===level&&r.IE===ie),'driftRatioBound'))));
 const released=v.external.sensitivity;
 return title(21,'지진 편심과 층간변위','KDS 41 17 00')+
  keyValues([['예제 하중','질량 D · 밑면전단력 0.15D = '+f(s.baseShear,3)+' kN · Pₓ = D + L + S'],
   ['검토 시나리오','X·Y 정역방향 × 편심 −5%, 0, +5% × 3층 = '+s.independentDrifts+'개 독립 변위'],
   ['설계 변위','Δ = Cd δₑ / Iᴇ · Cd = 5.5 · β = 1 · 횡력은 등급별로 동일하게 고정'],
   ['안정계수','θ = Pₓ Δ / (Vₓ h Cd) · 상한 min(0.25, 0.5 / βCd) = '+f(s.limit,6)],
   ['최대 θ','중심 '+f(s.maxTheta,6)+' · 모서리 '+f(s.maxEdgeTheta,6)+' · 0.1 생략조건도 별도 확인']])+
  header(null,'층별·중요도별 최대 변위비','2.2-1, 7.2-13~15, 8.2-1')+
  table(['층','패턴','편심 %','Iᴇ','Δ mm','한계 mm','비율','θ'],list)+
  note('허용층간변위는 Ⅱ 0.020h, Ⅰ 0.015h, 특 0.010h로 비교했습니다. 비율은 큰 쪽 모서리 변위에 1 / (1 − θ)를 추가 적용한 민감도입니다.')+
  keyValues([['한계 비교',s.scenarios+'개 중 변위 초과 '+s.driftAbove+'건 · 안정계수 초과 '+s.above+'건'],
   ['비틀림 민감도','최대 모서리 / 평균은 층간 '+f(s.maxDriftRatio)+', 층변위 '+f(s.maxFloorRatio)+' · 비교치 1.2'],
   ['적용 보류','위험도, 지반종류, 중요도 및 지진력저항시스템, 기타 비정형성 확인 필요']])+
  header(null,'강체 바닥 가정의 영향','OpenSees 별도 모델')+
  note('기존 모델은 각 층의 강체 바닥이 평면 내 이동을 구속합니다. 바닥 구속을 해제한 사전 비교에서 압축 '+released.compressionAbove1e_6KN+'건, 인장 '+released.tensionAbove1e_6KN+'건이 나타났습니다. 최대 축력 '+f(released.peak.compressionPositiveKN,3)+' kN · '+key(released.peak)+'입니다.',true)+
  note('실제 바닥 강성과 수집재의 하중 전달을 확인해야 합니다. 별도 모델의 부재력을 본 모델과 합산하지 않았습니다.');
}

function detailing(v){
 const d=v.details.candidate,s=d.summary,old=v.details.summary;
 const a=s.criticalClearance,c=d.shapes.find(r=>r.B===r.H);
 const bar=c.phases[0][0],offsets=d.placement.columnAndPanel;
 const rows=bar.hookAngles.map((angle,i)=>angle+'° 꼬리 '+mm(bar.tails[i])+' mm');
 return title(22,'기둥·접합부 교대 횡보강','조립 제안')+
  note('기둥 하단에서 위로 본 중심선 투영입니다. 오른쪽은 +Y, 위쪽은 +X, 양의 단차는 상향입니다. 후프는 짙은 남색, 연결철근은 단차 방향별로 표시했습니다. 철근 형상은 원래 해석 모델에 적용하지 않았습니다.',true)+
  columnDrawing(c)+
  table(['연결철근','주근 쌍','홀수단','짝수단','기존 단차 mm','제안 단차 mm'],
   c.phases[0].map((r,i)=>['CT'+(i+1),r.bars.join('–'),r.hookAngles.join('° / ')+'°',
    c.phases[1][i].hookAngles.join('° / ')+'°',mm(offsets.sourceOffsets[i]),mm(r.planeOffset)]))+
  keyValues([['기둥','660 × 660 mm · 16-D19 · 피복 '+mm(c.cover)+' mm · D10 후프'],
   ['갈고리',rows.join(' · ')+' · 매 단의 양 끝 교대'],
   ['후프·연결근',a.id+' '+a.mark+' 제'+(a.tieLevel+1)+'단 · 최소 이격 범위 '+mm(a.lowerBound)+'~'+mm(a.upperBound)+' mm'],
   ['검산 위치','굽힘 원호의 현 근사 · 연결근 양끝의 주근 접촉 '+s.hookContacts+'곳 확인'],
   ['제안 물량','후프 '+old.quantity.levels+' → '+s.quantity.levels+'단 · 연결근 '+s.quantity.ties+'개 · 중심선 기준 '+f(s.quantity.mass,1)+' kg']])+
  note('기둥 외곽 두 다리만으로 부족한 방향은 '+s.outerOnlyShortfalls+'개입니다. 세 다리의 연결철근을 추가 인정하는 가정에서 최대 소요비는 '+f(s.maxColumnNominalRatio)+'입니다. 내진 유효 다리 인정과 결속·타설 가능성은 확인이 필요합니다.');
}

function beams(v){
 const d=v.details.candidate,s=d.summary;
 const [x,y]=d.shapes.filter(a=>a.H!==a.B).sort((a,b)=>b.H-a.H);
 const critical=d.joints.reduce((a,b)=>a.beamClearanceLowerBound<=b.beamClearanceLowerBound?a:b).witness;
 const [beam,mark]=critical.bar.split(':B'),panel=d.schedule.find(v=>v.id===critical.id);
 const samples=['C100','C200','BX10',beam,critical.id].map(id=>d.schedule.find(v=>v.id===id));
 const cross=d.shapes.find(v=>v.shapeId===panel.shapeId),tie=cross.phases.flat().find(t=>t.mark===critical.mark);
 const layout=d.schedule.find(r=>r.id===beam),bar=d.shapes.find(r=>r.shapeId===layout.shapeId).bars[Number(mark)-1];
 const barZ=layout.origin[2]+bar.y*layout.axes.y[2]+bar.z*layout.axes.z[2]-panel.origin[2];
 const ctZ=critical.station+tie.planeOffset;
 const gap=Math.abs(barZ-ctZ)-(cross.diameter+bar.diameter)/2;
 return title(23,'보와 패널의 횡보강 배치','주근 D13 · 중심선 투영')+
  beamDrawing(x,y)+
  table(['대표 위치','시작 mm','끝 mm','첫 단 mm','마지막 mm','단수','간격 mm'],
   samples.map(r=>[r.id,mm(r.start),mm(r.end),mm(r.first),mm(r.last),r.count,mm(r.spacing)]))+
  note('보·기둥은 시작 절점, 접합부는 패널 하단을 기준으로 거리를 표시했습니다. 전체 57개 구간의 좌표와 형상은 별도 일람과 형상 파일에 있습니다.')+
  keyValues([['X보 / Y보','주근 '+x.bars.length+'개 / '+y.bars.length+'개 · 피복 '+mm(x.cover)+' / '+mm(y.cover)+' mm · 연결근 단차 +24 mm'],
   ['보 단부',s.verifiedFaces+'곳 · 첫 후프 중심 최대 '+mm(s.maxFirstHoop)+' mm · 굽힘 끝 포함 '+mm(s.maxHoopExtent)+' mm'],
   ['패널 전이','기둥과 패널 경계 '+s.panelInterfaces+'곳 · 경계 간격 최대 '+mm(s.maxColumnPanelPitch)+' mm'],
   ['중복 배근','원래 부재와 패널에 겹친 '+v.details.summary.quantity.levelsInPanels+'단을 상세 제안에서 분리'],
   ['근접 위치',critical.id+' · '+critical.bar+' / 패널 '+critical.mark+' · '+(critical.level+1)+'단'],
   ['패널·보 주근','이격 하한 '+mm(critical.lowerBound)+' mm · 배치 해시 '+d.scheduleHash.slice(0,16)]])+
  (Math.abs(gap-critical.lowerBound)<1e-7?note('패널 하단 기준 연결근 높이 '+mm(critical.station)+' + '+mm(tie.planeOffset)+' = '+mm(ctZ)+' mm, 보 '+mark+'번 주근 높이 '+mm(barZ)+' mm. 중심 사이 거리 '+mm(Math.abs(barZ-ctZ))+' mm에서 두 반지름의 합 '+mm((bar.diameter+cross.diameter)/2)+' mm를 뺐습니다.'):'')+
  note('평면상 겹쳐 보이는 철근은 높이 차를 포함한 3차원 거리로 검토했습니다. 가공과 배치 오차가 이격 여유를 소진할 수 있습니다. 제작 승인용 도면으로 사용할 수 없습니다.',true);
}

function joints(v,model){
 const s=v.joints.summary,an=s.anchorage,m=s.panel;
 const p=v.joints.joints.find(x=>x.node===m.node&&x.axis===m.axis).panel;
 const g=v.joints.joints.find(x=>x.node===s.columnBeam.node&&x.axis===s.columnBeam.axis).relation;
 const group=[s.beamX,s.beamY,s.column];
 return title(24,'내진 전단과 접합부 검산','KDS 14 20 80 4.4~4.6')+
  note('예상 휨강도는 인장측 1.25fy와 강도감소계수 1을 사용했습니다. 순경간의 양단 예상강도, 중력 반력, 해석 전단을 비교하고 횡철근 내력 검산에서 콘크리트 기여를 0으로 두었습니다.')+
  table(['부재','축','조합','Ve kN','ϕVs kN','강도비','지배 항목','최대비'],
   group.map(r=>[r.member,r.axis,r.combo,f(r.Ve,2),f(r.capacity,2),f(r.strengthRatio,5),
    {strength:'강도',spacing:'간격',combined:'전단·비틀림'}[r.governing],f(r.ratio,5)]))+
  keyValues([['검토 수','부재 '+s.memberCases+'개 방향·조합 중 지진 '+s.earthquakeCases+'개 · 패널 '+s.panelCases+'개'],
   ['다리 인정 전후','외곽만 사용 시 초과 '+s.perimeterExceeded+'건 · 연결근 포함 제안 초과 '+s.candidateExceeded+'건'],
   ['기둥 축력','최대 '+f(s.maximumPu,2)+' kN · 0.1 Ag fck = '+f(s.axialLimit,2)+' kN'],
   ['기둥·보 검토','축력 기준 해당 '+s.thresholdCases+'건 · 슬래브 주근 제외 민감도만 제시'],
   ['내력비 사례',s.columnBeam.node+' '+s.columnBeam.axis+' · 1.2 × '+f(g.beam,2)+' / '+f(g.column,2)+' = '+f(g.ratio)]])+
  panelMap(v.joints.joints,model)+
  header(null,'패널 전단 상한',m.node+' · '+m.axis+'방향')+
  table(['인접 보','인장 면적 mm²','모든 철근 mm²','인장 kN','전 철근 kN'],
   p.steel.map(x=>[x.member,f(x.tensionArea*1e6,1),f(x.allArea*1e6,1),f(x.force,2),f(x.allForce,2)]))+
  keyValues([['상한 조합','모든 철근 '+f(p.allForce,2)+' + 인접 전단 '+f(p.adjacent,2)+' = '+f(p.envelope,2)+' kN'],
   ['패널','면적 '+f(p.area,4)+' m² · '+f(p.envelope,2)+' / '+f(p.capacity,2)+' kN = '+f(p.ratio,6)],
   ['정착 검토',an.ends+'단부 · 직선 정착 '+an.straightBars+'단부 · 관통 철근 '+an.throughPairs+'쌍'],
   ...(v.option?[['심부 도달',an.noShorteningEnds+'단부의 단축 여유 0 mm · 인장 정착 여유 최소 '+mm(an.minDevelopmentSurplus)+' mm']]:[]),
   ['정착 최대비','인장 '+f(an.tension.ratio)+' · 압축 '+f(an.compression.compressionRatio)+' · 관통 '+f(an.crossing.ratio)]])+
  note('패널 양쪽을 합친 전단 여유 '+f(p.capacity-p.envelope,3)+' kN은 다른 조건 고정 시의 값입니다. 슬래브 참여, 강기둥·약보 적용과 내진 강재 성적서를 확인해야 합니다.',true);
}

function bases(v,foot){
 const a=v.base.assembly,s=v.summary.foundation;
 return title(25,'독립기초의 배근과 정착','동일 형상 6개')+
  footingDrawing(foot,a)+
  table(['배근층','방향','가닥','깊이 mm','최소 이격 mm','정착 소요 mm','확보 mm'],
   a.layers.map(r=>[r.face==='bottom'?'하부':'상부',r.axis,r.count,mm(r.depth),mm(r.minClear),mm(r.required),mm(r.available)]))+
  note('깊이는 상면 기준입니다. 기둥 주근 묻힘 길이와 철근망 사이 간격을 분리해 검토했습니다. 각 방향에서 철근 중심 위치를 사용해 배치와 유효깊이를 계산했습니다.')+
  keyValues([['형상','정방형 · 피복 '+mm(foot.cover)+' mm · 독립기초 사이 '+s.planPairs+'쌍 검토'],
   ['검토 범위','강도 '+s.strength+'건 / 사용 '+s.service+'건 · 기둥력 전달과 뚫림 전단 추가 검산'],
   ['기둥 주근','묻힘 '+mm(foot.columnEmbedmentLength)+' mm · 직선 정착 소요 '+
    f(1000*foot.columnEmbedmentLength-a.limits.barEnd.limitsMm.columnDevelopment,3)+' mm · 여유 '+
    f(a.limits.barEnd.limitsMm.columnDevelopment,3)+' mm'],
   ['보강근 정착','모든 망의 소요 길이 / 확보 길이 최댓값 '+f(a.anchorageRatio)]])+
  note('그림은 예제 한 곳의 공칭 배치입니다. 실제 지반, 노출 조건, 이음·정착 상세, 굴착 및 철근 조립 공차의 독립 확인이 필요합니다.',true);
}

function bearing(v,foot){
 const w=v.base,b=w.assembly,s=w.summary,l=b.limits,c=l.contact;
 const governing=w.rows.find(r=>r.entityId===c.entityId&&r.comboId===c.comboId);
 const strength=w.rows.filter(r=>r.punching),service=w.rows.filter(r=>r.service);
 const lower=(data,t)=>Math.min(...data.rows.map(r=>r.qMin-12*r.columnN*t/1000/foot.B**3));
 const limits=[['평면 이동','position','상부망 간섭'],['깊이 변동','depth','피복'],['망 단축·기둥근 변동','barEnd','뚫림 연장']];
 const large=b.scenarios[1];
 return title(26,'기초 접지와 허용 여유','공차별 민감도')+
  header(null,'지배 반력과 편심 여유',c.entityId.slice(11)+' · '+c.comboId)+
  keyValues([['총 축력 N','기둥력 P = '+f(governing.columnN,3)+' kN · 기초 자중 포함 N = '+f(governing.N,3)+' kN'],
   ['편심 모멘트','Mx = '+f(governing.mx,3)+' / My = '+f(governing.my,3)+' kN·m'],
   ['접지 경계','B = '+foot.B+' m · t = 1,000 (NB / 6 − |Mx| − |My|) / (2P) = '+f(c.perAxisMm,4)+' mm'],
   ['한계 비교','한 축으로만 이동 '+f(c.oneAxisMm,3)+' mm · 원형 반경 '+f(c.radiusMm,3)+' mm']])+
  table(['최소 압력 kPa','정중앙','각 축 10 mm','각 축 15 mm','동시 경계 mm'],[['1차',v.linearBase],['2차',w]].map(
   ([name,r])=>[name,f(lower(r,0),5),f(lower(r,10),5),f(lower(r,15),5),f(r.summary.contactLimitMm,4)]))+
  contactCurve(v,foot.B)+
  note('정방형 기초에서 두 축에 동시에 불리한 편심을 준 결과입니다. 0은 전면 압축의 경계입니다. 음수는 전면 접촉식을 연장한 값이므로 부분 접촉 재해석이 필요합니다.',true)+
  header(null,'가정한 공차와 기하 경계','다른 공차는 가정값에 고정')+
  table(['변수','가정 mm','경계 mm','잔여 mm','지배 조건'],limits.map(([name,k,why])=>
   [name,l.trialMm[k],f(l[k].limitMm,3),f(l[k].reserveMm,3),why]))+
  note('표의 단부 변동은 철근망 단축과 기둥 주근 양방향 변동에 한합니다. 철근망을 '+l.trialMm.barEnd+' mm 연장하면 단부 피복은 '+mm(foot.cover)+' → '+(mm(foot.cover)-l.trialMm.barEnd)+' mm로 가정한 '+b.assumedEarthCoverMm+' mm보다 작아집니다. 실제 노출 조건과 거푸집 공차도 별도로 확인해야 합니다.')+
  note('철근 단부 변동 '+large.endMm+' mm에서는 하부망 교차 '+f(large.marginsMm.bottomCrossing,3)+' mm, 뚫림 연장 '+f(large.marginsMm.punchingExtension,3)+' mm입니다. 두 조건 모두 부족합니다. 표의 한계들을 동시에 적용할 수 없습니다.')+
  keyValues([['기초 강도',s.strengthBoundsMet+' / '+s.strength+'건 확인 · 접지와 구조 검산 한정'],
   ['뚫림 전단','전단비 '+f(max(strength,r=>r.punching.shearRatio))+' · 상호작용 '+f(max(strength,r=>r.punching.interaction))+
    ' · 철근 연장 포함 '+f(max(strength,r=>r.punching.ratio))],
   ['기둥력 전달','최대비 '+f(max(strength,r=>r.transfer.ratio))+' · 평면 10·깊이 13 mm의 뚫림 전단비 '+f(b.maxShearBounds.punching)],
   ['사용하중','가정 지지력 비 '+f(max(service,r=>r.service.bearing))+' · 활동 상한비 '+f(max(service,r=>r.service.slidingBound))]])+
  note('계산된 경계는 현장 허용오차를 정하는 값이 아닙니다. 토층, 지하수위, 지내력 및 침하 근거는 6개 기초별 지반 검토 요청 파일과 대조하십시오.');
}

function pressureReview(v){
 const {centralNominal:a,central:b,nominal:c,total:d}=v.pressure.summary;
 const o=v.option,r=o.summary;
 const index=v.pressure.rows.findIndex(u=>u.areaRatio===d.area.areaRatio);
 const x=v.pressure.rows[index],row=(label,y)=>[label,y.rows,y.partial,f(y.minimum.trialMinKPa),
  f(y.area.areaRatio*100,3),f(y.maximum.qMaxKPa,3)];
 return title(27,'허용응력 조합과 부분 접촉','KDS 41 12 00 1.7.2 · 41 19 00')+
  note('고정 지점의 탄성 1차 반력으로 식 1.7-8~15를 구성했습니다. 기초 자중에 D 계수를 적용했습니다. 상부구조 반력만 중첩하며 2차 결과는 중첩하지 않습니다.')+
  table(['항목','예제 적용 범위'],[
   ['중력 4조합','D, D + L, D + S, D + 0.75 (L + S)'],
   ['횡력 24조합','A = 0.65W 또는 0.7E · D + A, D + 0.75 (L + S + A), 0.6D + A'],
   ['추가 24조합','지진 작용점 ±5% · X / Y 방향 정·역 · 전도 감경 없음'],
   ['위치 가정','각 기초 중앙과 양축 ±10 mm의 네 조합 · 합계 5곳']])+
  header(null,'접지 비교','압력 kPa · 면적비 %')+
  table(['3,178 mm 정방형','계산','부분 접촉','전면식 최소','압축 면적비 최저','재평형 최대'],[
   row('28조합 · 중앙',a),row('28조합 · 위치 5곳',b),
   row('52조합 · 중앙',c),row('52조합 · 위치 5곳',d)])+
  note('각 행은 범위별 누계입니다. 음수는 전면 접촉식의 한계입니다. 압축 전용 q = max(0, a + bx + cy)를 적용해 수직력과 양축 모멘트 평형을 회복하고 삼각형 적분으로 재확인했습니다.')+
  header(null,'최소 접촉 면적비 조건',x.node+' · '+x.comboId+' · '+x.dxMm+' / '+x.dyMm+' mm')+
  contactPair(v,index)+
  keyValues([['상세 후보','N '+f(x.N,2)+' kN · Mx '+f(x.Mx,2)+' / My '+f(x.My,2)+' kN·m · 압축 면적 '+f(x.areaM2,4)+' m²'],
   ['확폭 후 전체',r.rows+'건 중 부분 접촉 '+r.partial+'건 · '+f(r.minimum.qMinKPa,3)+' ~ '+f(r.maximum.qMaxKPa,3)+' kPa'],
   ['최대 압력 위치',r.maximum.node+' · '+r.maximum.comboId+' · 위치 '+r.maximum.dxMm+' / '+r.maximum.dyMm+' mm']])+
  note('강체 기초의 평면 압력장 가정입니다. 토층과 강성, 되메움, 수압, 연직·직교 지진 조합과 실제 부지 하중은 확인 전입니다. 최대 압력을 지반 허용값으로 사용할 수 없습니다.',true);
}

function rectangular(v){
 const o=v.option,s=o.summary,p=o.proposal,t=o.risks,e=t.extension;
 const groups=o.checks.flatMap(c=>Object.values(c.records));
 const ratio=k=>f(max(groups,g=>g.maxima[k].ratio),5);
 const old=t.former.filter(r=>r.intersects).length,now=t.regenerated.filter(r=>r.intersects).length;
 return title(28,'직사각형 독립기초 검토안','원본 유지 · 미채택')+
  keyValues([['폭 탐색','전면 접촉을 만족한 첫 10 mm 단위 폭 '+p.uniform.widthMm+' mm · 기존 균등 배근 분포비 '+f(p.uniform.ratio)],
   ['상세 대안','X '+s.widthMm+' × Y 3,178 × 두께 585 mm · 6개 합계 콘크리트 +'+f(s.volumeChangeM3,3)+' m³'],
   ['모델 조건','기초 상단 고정 · 골조 반력 동일 · 기초 자중과 단면, 배근을 다시 계산']])+
  bandDrawing(p)+
  table(['배근','철근','합계','중앙대','최소 피치 mm','최대 피치 mm','기둥근 이격 mm'],p.placement.mats.map(a=>[
   (a.face==='top'?'상부 ':'하부 ')+(a.axis==='B'?'X':'Y'),a.bar,a.count,a.band??'해당 없음',mm(a.minimumSpacing),
   mm(a.maximumSpacing),a.clear===null?'높이 분리':mm(a.clear)]))+
  note('상부 Y방향 D19의 최대 간격 입력 '+t.formerSpacingMm+' → '+t.inputSpacingMm+' mm. 공칭 28개 좌표는 동일합니다. 기둥 위치 네 조합을 재생성한 결과 간섭 '+old+' → '+now+'건입니다.')+
  header(null,'계수하중으로 다시 계산한 항목','KDS 14 20 70 · 22 · 52')+
  keyValues([['검토 범위','강도 18 + 지진 편심 추가 16조합 · 1차와 2차 별도 해석 × 6기초 × 5곳'],
   ['수치 충족',s.checked+' / '+s.expected+'건 · 하중별 10항목 한정 · 기초 사이 순이격 최소 '+f(s.gapAtOffsetMm,1)+' mm'],
   ['검산 최대비','휨 '+ratio('flexure')+' · 전단 '+ratio('one-way-shear')+' · 뚫림 '+ratio('punching')+' · 기둥력 '+ratio('column-transfer')],
   ['배근 최대비','분포 '+ratio('distribution')+' · 보강량 '+ratio('reinforcement')+' · 정착 '+ratio('anchorage')+' · 순간격 '+ratio('spacing')]])+
  note('하부 Y방향 최대 간격 '+e.previousInputMm+' → '+e.bottomSpacingMm+' mm, '+e.previousCount+' → '+e.bottomCount+'개. 위치 10, 깊이 13, 단부 25 mm와 이웃 철근 각 2.5 mm 접근 시 뚫림 철근 연장 여유 '+f(e.previousAtTwoPointFiveMm,3)+' → '+f(e.atTwoPointFiveMm,3)+' mm입니다. 단부 50 mm이면 '+f(e.atEndFiftyMm,3)+' mm입니다.',true)+
  note('간격·폭·편심 변경 시 배근을 다시 확인합니다. 공차와 지반 허용값, 부지 적합성, 굴착 및 지반과의 상호작용이 확인되지 않아 시공용으로 채택하지 않습니다.');
}

function eccentricFrame(v){
 const e=v.summary.eccentric,s=v.summary.restraint,n=v.direct.stability;
 const above=v.baseSeismic.rows.flatMap(({comboId,offset,axes})=>axes.flatMap(({memberId,axis,ends})=>
  ends.filter(p=>p.overLimit).map(p=>[comboId,(offset>0?'+':'')+100*offset+'%',memberId,
   axis+' '+p.end,f(p.first,6),f(p.second,6),f(p.ratio,5)])));
 return title(29,'지진 편심과 기둥 단부모멘트','KDS 14 20 20 4.4.2 및 4.4.5')+
  keyValues([['해석 범위','추가 16조합 · 기초 검토와 같은 골조에서 1차와 직접 2차를 각각 해석'],
   ['편심 가정','예제의 층별 지진력 유지 · X하중은 Y로 ±360 mm, Y하중은 X로 ±250 mm 이동'],
   ['하중 조합','양축·정역·두 중력조합·두 편심 위치 · 기본 조합과 분리 집계']])+
  header(null,'위치별 1.4배 한계와 기둥 단부 5% 검사','강도 조합')+
  table(['확인 항목','기본 18조합','편심 추가 16조합'],[
   ['초과 / 전체',n.memberCases+' / 702',e.ng+' / '+e.cases],
   ['구간 / 영점 포함',n.intervals+' / '+n.firstZeroIntervals,e.intervals+' / '+e.zeroes],
   ['단부 1.4배 초과',n.ends.length+'곳',e.endExcess+'곳'],
   ['단부 5% 초과',s.exceptions+' / '+s.ends,e.overFive+' / '+e.columnEnds]])+
  header(null,'단부 1.4배 초과 위치','i 하단, j 상단 · kN·m · 절댓값 배율')+
  table(['조합','편심','부재','축·단','1차','2차','배율'],above.slice(0,8))+
  header(null,'기둥 단부별 최대 배율','평면 개념도 · 주황색은 한계 초과')+
  offsetPlan(above)+
  note('부호 반전 '+e.signReversals+'곳과 절댓값 증가를 구분합니다. 1차 영점 이동으로 설명되지 않는 단부 초과입니다. 편심 골조 CSV에 '+e.axes+'축의 양단 모멘트를 실었습니다.',true)+
  note('5% 검사는 기둥의 횡구속 가정에 쓰는 별도 조건입니다. 지진력과 강성, 질량 분포, 지반 및 실제 부지 조건을 확인해야 합니다. 기초의 강도 검토가 골조 승인을 대신할 수 없습니다.');
}

function service(v){
 const s=v.service.summary,rows=v.service.rows;
 const worst=rows.filter(r=>r.sustained).sort((a,b)=>Math.max(b.direct.crack.widthBoundMm,b.linear.crack.widthBoundMm)-
  Math.max(a.direct.crack.widthBoundMm,a.linear.crack.widthBoundMm)).slice(0,5);
 const limits=v.ledger.depths;
 const data=['D-ONLY','SLS-DL','SLS-G'].map(id=>{
  const list=rows.filter(r=>r.comboId===id);
  return [id,list.length,...['linear','direct'].map(k=>f(max(list,r=>r[k].chord.boundMm),6)),
   f(max(list,r=>r.direct.increment.boundMm),6),f(max(list,r=>r.direct.shorteningMm),6)];
 });
 return title(v.summary.eccentric?30:v.option?29:27,'사용성 및 검토 인계','KDS 14 20 30')+
  header(null,'기둥 변형 상한','단위 mm')+
  table(['사용 조합','기둥','1차 현변형','2차 현변형','2차 D 차분','2차 축단축'],data)+
  note('기둥 0.70 Ig, 보 0.35 Ig와 전단변형을 반영했습니다. 양단을 잇는 현에서의 상대변형과 D 조합 대비 순간 증가분을 구했습니다. 기둥의 허용 변형은 별도로 정해야 합니다.')+
  header(null,'지속 조합의 균열폭 상한','D-ONLY · 큰 값 5개')+
  table(['기둥','1차 mm','2차 mm','2차 지배 위치 mm','가정 한계 mm'],worst.map(r=>
   [r.memberId,f(r.linear.crack.widthBoundMm,6),f(r.direct.crack.widthBoundMm,6),
    mm(r.direct.crack.xM),r.direct.crack.dryLimitMm]))+
  keyValues([['기둥 사용성',s.computed+'건 변형 · '+s.sustained+'건 지속 균열 · 한계와 적용 방법은 확인 필요'],
   ['지속하중 가정','D 단독 · 건조 가정 · '+worst[0].direct.crack.stations+'단면 · 유효 인장강도 '+worst[0].direct.crack.assumedTensileMPa+' MPa · 계수 1.7'],
   ['보 처짐',limits.filter(r=>r.met).length+'개 보 · 보통중량, fy 400 MPa, L / 16 두께비 최대 '+f(max(limits,r=>r.ratio))],
   ['사용성 미확정','비구조재 영향, 장기하중 분율, 크리프·수축과 온도, 환경 및 이축 균열 투영']])+
  header(null,'확인해야 할 자료와 재검토 조건','설계 전달 차단')+
  table(['대상','필요한 확인'],[
   ['2차 해석','영점 부근 1.4배 판정, 횡구속 경로 및 무전단 예외의 독립 검토'],
   ['골조·바닥','설계 지진력, 슬래브 참여, 강체 바닥 구속과 힘 전달 경로'],
   ['배근·접합부','내진용 강재 성적서, 갈고리·연결근 인정과 시공 공차'],
   ['기초·지반','설계 반력별 지반보고서, 침하와 부등침하, 접촉·노출 조건']])+
  note('계산 결과와 미검토 원인을 부재·조합별 파일로 제공합니다. 입력 또는 상세가 달라지면 해석과 검산을 다시 수행해야 합니다. 이 계산서는 예제의 독립 검토용입니다.',true);
}

export function rc34Pages(v){
 const model=createRc31Model(v.proposed),foot=model.designDetails.foundations[0];
 return [decision(v),comparison(v),restraint(v),magnification(v),earthquake(v),detailing(v),
  beams(v),joints(v,model),bases(v,foot),bearing(v,foot),...(v.option?[pressureReview(v),rectangular(v)]:[]),
  ...(v.summary.eccentric?[eccentricFrame(v)]:[]),service(v)];
}
