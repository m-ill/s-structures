import {DANB_TEMPLATE,cover,framePages,header,keyValues,note,table} from './reportKit.js';
import {plan37,elevation37,frame37,faceBars37,gap37} from './rc37Diagrams.js';
import {read37} from '../../design/rc31/rc37Packet.js';
import {reference37} from '../../design/rc31/rc37Reference.js';

const fix=(v,d=3)=>v.toFixed(d);
const count=v=>v.toLocaleString('en-US');
const phase=v=>v?'B':'A';
const methods=['direct','sway'];
const label=k=>k==='direct'?'직접 2차':'횡변위 확대';
const models=s=>[['R35',s.original],['J37',s.proposed]];
const columns=(parts,widths=parts.map(()=>1))=>'<div style="display:grid;gap:14px;align-items:center;grid-template-columns:'+
 widths.map(x=>x+'fr').join(' ')+'">'+parts.map(x=>'<div style="min-width:0">'+x+'</div>').join('')+'</div>';
const wrap=(svg,caption)=>svg+'<div style="text-align:center;font-size:11px">'+caption+'</div>';

function decision({scope:s,joints:j,strength:t}){
 const a=s.original.direct,b=s.proposed.direct,p=j.summary;
 return cover({title:'3층 RC 골조 · 2차 효과와 접합부',badge:'검토용 · 설계 보류',
  project:'S-Structures  /  RC37',key:'비교안',value:'R35 → J37',
  big:[['전 길이 초과',a.basic.over+' → '+b.basic.over,'건','직접 2차 · 18조합'],
   ['지지면 초과',a.all.faceOver+' → '+b.all.faceOver,'건','직접 2차 · 100조건']],
  sub:[['기둥 초과',b.basic.columns,'쌍'],['구속 보 초과',b.basic.beams,'쌍'],
   ['패널 공칭량 충족',p.panels-p.specifiedNg+' / '+p.panels,'곳'],['전단 산입 CT',0,'가닥']]})+
  header(1,'설계 판단','고정 공개 예제 · 실구조물 적용 보류')+
  note('수정안에서 지지면 초과 4건을 해소했다. 부재 내부 692건은 남았다. 1차 모멘트가 0이 아닌 단면에서도 1.4배를 넘는다. 강도와 횡구속량 검산만으로 이 판정을 해제할 수 없다.',true)+
  columns([frame37('N111'),keyValues([
   ['골조','기둥 18개 · 강접 보 21개 · 고정 지점 6개'],
   ['보 단면','3층 Y방향 4개 높이 680 → 690 mm'],
   ['기둥·패널','675 × 675 mm · D13 후프와 연결철근'],
   ['재료 가정','콘크리트 40 MPa · 주근 SD400S · 횡철근 SD500S'],
   ['배치','기둥·패널 '+count(p.levels)+'단, 패널 '+p.panelLevels+'단 포함'],
   ['공칭량','양 방향 각각 633.5 mm² 제공 · 최대 소요 '+fix(p.peakRequiredMm2,2)+' mm²'],
   ['패널 전단','최대비 '+fix(t.routes.sway.panel.ratio,4)+' · N111 Y방향']
  ])],[1,2.1])+
  header(0,'경로별 결과','초과 단위와 모수 구분')+
  table(['경로','기본 초과 / 702쌍','전체 초과 / 3,900쌍','양단 / 15,600','면 / 15,600'],
   models(s).flatMap(([id,m])=>methods.map(k=>[id+' · '+label(k),m[k].basic.over,count(m[k].all.over),m[k].all.endOver,m[k].all.faceOver])))+
  note('기본 18조합을 포함해 100조건을 계산했다. 위 표의 양단·면은 부재마다 두 끝과 두 축을 센다. 서로 겹치는 결과를 합산하지 않는다.')+
  note('손대지 않은 R35와 별도 J37 배치표를 비교했다. 개별 철근 간격 제한을 직교부에 적용하면 20 mm 골재는 18곳 모두 미달이다. 재료시험, 설치, 타설, 슬래브 참여와 지반 확인이 남아 있다.');
}

function scope({scope:s}){
 const d=s.proposed.direct.basic,b=s.proposed.bracing;
 return header(2,'1.4배 판정의 대상과 비교 위치','KDS 14 20 20 · 4.4.1, 4.4.2')+
  note('이 예제에 고정한 KDS 14 20 20 적용판과 KDS 41 20 00의 준용 범위를 기준으로 정리했다. 사업별 적용판과 발주처의 판정 지침은 별도 확인이 필요하다.',true)+
  table(['근거','대상','이 예제의 처리'],[
   ['4.4.2(1)~(2)','압축부재·구속 보·기타 지지부재','2차 효과를 포함한 총모멘트와 탄성 1차 값을 비교'],
   ['4.4.2(3)~(4)','압축 기둥 18개','양단 사이 전 위치의 증대 효과와 두 주축의 구속조건 반영'],
   ['4.4.2(2), 4.4.7(5)','회전을 구속하는 강접 보 21개','양 끝 42개 연결을 확인하고 기둥 단부 확대의 영향도 검토'],
   ['14 20 10 4.3.7(2)','일체식 보','받침 전면 휨설계와 중심선 기준 골조 해석 위치를 구분'],
   ['기타 지지','고정 지점 6개','경계조건으로 모델링했다. 기초·지반의 적합 판정은 제외']
  ])+
  note('보 전 길이에 같은 축·위치의 비교를 적용한 것은 이 예제의 보수적 검사 규칙이다. 본문에 명시된 압축부재의 위치 규정을 모든 보에 동일하게 강제하는 공식 해석으로 단정하지 않는다.')+
  header(0,'비교식과 수치 오차','두 단계의 모멘트 단위 kN·m')+
  keyValues([
   ['비교 단위','같은 해석 경로, 부재, 하중조합, 편심, 국부 주축, 물리 단면 x'],
   ['초과량 Δ','|MⅡ(x)| − 1.4 × |MⅠ(x)|. MⅡ는 증분을 포함한 합계다.'],
   ['프로그램 판정','Δ > 10⁻⁹ × (1 + max(|MⅠ|, |MⅡ|)). 정확히 1.4배이면 초과하지 않는다.'],
   ['영점 부근','분모가 작으면 비를 표시하지 않는다. 1차 영점과 그 주변의 유한한 값을 각각 재계산한다.'],
   ['범위 밖','최소 편심값으로 분모 교체, 성분 합성비만 채택, 서로 다른 위치의 최댓값에 의한 면제']
  ])+
  header(0,'횡구속과 장주효과 생략','4.4.1, 4.4.5 · 별도 평가')+
  table(['가정·검사','J37 관측','해석'],[
   ['횡구속 가정 k = 1',count(b.bracedAssumptionShort)+' / 3,600 단주','세장비 한계 min(40, 34 − 12 M₁/M₂)'],
   ['비횡구속 k 추정',count(b.swayEstimateLong)+' / 3,600 장주','세장비 한계 22로 비교'],
   ['층 안정지수 Q',b.observed+' / '+b.storyDirections+' 산정','최대 '+fix(b.qMax,6)+' ≤ 0.05, 전단이 0인 '+b.undefinedQ+'개는 미정'],
   ['기둥 단부 증가 5%',s.proposed.direct.all.over5+' / '+s.proposed.sway.all.over5+' 초과','직접 / 확대. 1.4배 판정과 분리']
  ])+
  note('세장비 식의 M₁과 M₂는 작은 쪽과 큰 쪽의 단부모멘트다. 해석 차수를 뜻하는 MⅠ·MⅡ와 다르다. 별도 벽·가새를 가정하지 않았고 전 골조의 횡구속 및 장주효과 생략을 인정하지 않았다.')+
  note('기본 직접해의 초과 구간 '+count(d.intervals)+'개 중 1차 영점 포함 '+count(d.containZero)+'개, 1차가 유한한 비영점에서도 초과 '+count(d.finiteWitnesses)+'개다. 영점 예외에 대한 공식 회신은 확보되지 않았다.',true);
}

function spans({scope:s}){
 const p=s.proposed.direct.basic;
 return header(3,'부재 내부와 접합부 면의 차이','단위 m, kN·m')+
  table(['모형·경로','조건','기둥','보','합계','순경간 포함','구간','성분 최댓값 초과'],
   models(s).flatMap(([id,m])=>methods.flatMap(k=>[['18',m[k].basic],['100',m[k].all]].map(([n,t])=>
    [id+' '+label(k),n,t.columns,t.beams,t.over,t.clear,count(t.intervals),t.peakOver]))))+
  note('같은 부재·조건에서 여러 축 또는 여러 구간이 초과해도 1건이다. 순경간 포함은 초과 중 패널 바깥과 겹치는 건수다. 최댓값 비교는 두 해석의 위치가 달라질 수 있어 진단값으로만 썼다.')+
  header(0,'지지면 4곳 재검산','전체 100조건 · Mz')+
  table(['부재','면','x','방향','R35 Ⅰ','R35 Ⅱ','J37 Ⅰ','J37 Ⅱ','J37 Δ'],
   methods.flatMap(k=>s.original[k].events.map(e=>{
    const a=s.proposed[k].rechecked.find(t=>['member','combo','side','axis','offset'].every(key=>t[key]===e[key]));
    return [e.member,e.side,e.x,k==='direct'?'직접':'확대',...[e.one,e.two,a.one,a.two,a.extra].map(v=>fix(v,6))];
   })))+
  note('i면은 K3_D1.2_WY0.5, j면은 K3_D1.2_WY-NEG0.5다. 모두 추가 조건의 2층 보이며 기본 18조합의 지지면 초과는 원안도 0건이다. 상층 보의 강성·자중 변경을 반영해 같은 단면을 다시 풀었다.')+
  wrap(faceBars37(s),'BY200 i면 · 같은 하중조건의 1.4배 한계와 총모멘트')+
  header(0,'영점에서 벗어난 순경간의 두 사례','J37 · MAX-EX-N · Mz')+
  table(['부재','구간 시작','끝','검산 x','MⅠ','MⅡ','|Ⅱ/Ⅰ|','Δ'],s.cuts.map(t=>
   [t.member,...[t.start,t.end,t.x,t.first,t.second,Math.abs(t.second/t.first),t.excess].map(v=>fix(v,6))]))+
  note('초과 경계는 성분별 다항식의 근을 구해 나눈다. 변곡점의 이동으로 짧은 초과 구간이 생긴다. 두 사례는 순경간 안의 비영점에서 같은 x를 비교했다.')+
  note('J37 기본 직접해의 '+p.over+'건 중 '+p.underResolved+'건은 양단을 포함한 등간격 9점 검사에서 놓친다. 합성 모멘트 비교로는 '+p.vector+'건이 남는다. 어느 진단으로도 692건을 지우지 않았다.',true);
}

function validation({scope:s,external:e}){
 const steps=s.mesh.steps;
 return header(4,'외부 해석기와 분할 검증','OpenSees '+e.versions[0]+' · SciPy '+e.versions[1])+
  note('기둥은 축력에 의한 기하강성을 반영하고 보는 등분포하중에 의한 곡률을 반영한다. 검산 경로는 기둥 0.70 Ig와 보 0.35 Ig를 사용했다. 일반 모델의 기본 강성 설정과 구분한다.')+
  table(['외부 비교','18조합 초과','구간','100조건 초과','구간','지지면','경계 차이 mm'],
   e.checks.map((t,i)=>[['R35 직접','J37 직접','J37 확대'][i],t.basic,count(t.intervals),count(t.over),count(t.fullIntervals),t.face,
    t.boundaryMm<1e-6?'0.000001 미만':fix(t.boundaryMm,6)]))+
  note('OpenSees의 분할 해와 SciPy의 독립 연속해를 대조했다. 경계 차이는 100조건 두 성분 중 큰 값이다. 직접해의 J37 단부·면·전장 최대 차이는 각각 '+
   e.checks[1].errors.endDirectKNm.toExponential(3)+' / '+fix(e.checks[1].errors.faceDirectKNm,7)+' / '+fix(e.checks[1].errors.wholeLengthDirectKNm,7)+' kN·m다.')+
  header(0,'기둥 분할 수와 초과 구간 이동','기본 18조합 · 직접 2차')+
  table(['요소','R35 쌍 / 구간','J37 쌍 / 구간','서로 겹친 쌍','J37 경계 이동 mm'],
   steps.map(t=>[t.n,...t.groups.map(g=>g.pairs+' / '+count(g.intervals)),t.overlapping,t.change?fix(t.change[1].edgeMm,6):'기준']))+
  note('경계 이동은 같은 골조를 직전 분할과 대조한 최댓값이다. 겹침은 두 골조의 동일 부재·조합에서 같은 축의 초과 구간이 일부라도 겹치는 경우다. 4→8분할에선 MAX-EY-N의 C300·C310, 8→16에선 ULS-G2의 C301·C311이 겹침에서 이격으로 바뀌었다.')+
  table(['두 해석기 대조','초과 쌍','양쪽 해법 겹침','양쪽 모두 분리','경계 민감'],
   e.overlap.map((a,i)=>[i?'100조건':'18조합',...a]))+
  header(0,'8분할과 연속해가 다른 4건','양수는 겹침 · 음수는 이격 · mm')+
  table(['조합','부재','4분할','8분할','16분할','32분할','연속해'],
   e.sensitive.map(t=>[t.key.split('|')[0],t.key.split('|')[2],...[...t.values,t.limit].map(v=>fix(v,6))]))+
  note('모두 편심 0의 Mz다. 기본 조합에 해당하는 ULS-G2 두 건은 8분할의 미세한 겹침이 16분할부터 이격으로 바뀐다. 두 모델 모두의 초과 자체는 유지된다.')+
  header(0,'해석 가정과 한계','직접해와 확대 결과를 중복 적용하지 않음')+
  note('직접해는 8분할 기둥의 절점 사이를 선형으로 보간한다. 횡변위 확대 경로는 부호를 유지한 단부 Mns + δs Ms를 전달하며 기둥 내부 Pδ와 δns까지 독립 완결한 해석으로 보지 않는다. 지속 횡하중은 없다고 가정했다.',true)+
  note('두 외부 해석기는 골조 응답을 대조한다. 배근·정착·단면강도와 타설 가능성은 외부 해석기 일치로 확인할 수 없다.');
}

function bars({joints:j}){
 const p=j.proof,r=j.summary;
 return header(5,'패널 횡구속 상세와 갈고리 배치','KDS 14 20 80 · 1.5, 4.5.4, 4.6.2')+
  columns([0,1].map(i=>wrap(plan37(p,i),i?'B형 · 첫 번호 90° / 뒤 번호 135°':'A형 · 첫 번호 135° / 뒤 번호 90°')))+
  note('후프는 남색, CT1~3은 청록색, CT4~6은 주황색이다. 주근 번호와 중심선 투영은 계산 형상에서 가져왔다. 단위 mm. 조립도는 배치 검토용이며 절곡가공도 승인을 대신하지 않는다.')+
  table(['연결철근','외곽 주근 쌍','중심선 A / B','높이차','A형 순서','B형 순서'],
   p.phases[0].paths.map((t,i)=>{
    const f=p.phases[1].paths[i],hooks=x=>x.hookAtFirst+'° / '+x.hookAtSecond+'°';
    return [t.mark,t.barPair.replace(':',' ↔ '),(i<3?'z ':'y ')+fix(t.bodyMm,2)+' / '+fix(f.bodyMm,2),t.offsetMm,hooks(t),hooks(f)];
   }))+
  header(0,'명목 상세와 연속성','기둥 6열 · 접합부 포함')+
  keyValues([
   ['기둥 주근','16-D19 · 피복 40 · 주근 지름 19.1 · 주근 최소 순간격 '+fix(r.minimumMainClearMm)],
   ['폐쇄후프 D13','135° / 135° · 폐쇄 단차 '+p.closureMm+' · 모서리 '+p.corner],
   ['내면 반지름','표준갈고리 2db = '+p.hookInsideMm+' · 몸체 중간 굽힘 3db = '+p.bodyInsideMm],
   ['연결철근 D13','양단 여장 6db = 76.2 · 내면 지름 50.8 · 매단 135°와 90°의 끝을 교대'],
   ['교대와 접촉',count(r.levels)+'단 × 6개 × 2끝 = '+count(r.contacts)+'회 접촉. 인접 '+count(r.checkedIntervals)+'간격에서 '+count(r.alternateEndsChecked)+'회 교대 확인'],
   ['지지','둘레 지지 순간격 최대 '+fix(r.maxSupportedMm)+' ≤ 150 · hx '+fix(r.hxMm)+' ≤ 350']
  ])+
  note('갈고리가 외곽 축철근에 걸리는 경로와 같은 굵기·간격을 검사했다. 실제 고정과 재료 성적이 확인될 때에만 이 상세를 사용할 수 있다. 전단 저항에는 연결철근을 넣지 않았다.',true);
}

function levels({joints:j}){
 const floors=[1,2,3].map(k=>j.panels.find(p=>p.floor===k)),r=j.summary;
 return header(6,'각 층 패널의 12단 위치','하단을 0으로 측정 · mm')+
  columns(floors.map(p=>wrap(elevation37(p),p.floor+'층 · A형 시작 예시')))+
  note('진한 선은 외곽후프 기준면, 위·아래 선은 직교하는 연결철근이다. N201·N211·N301·N311은 B형으로 시작한다. 나머지 14곳은 A형으로 시작한다. 매단 A와 B가 바뀐다.')+
  table(['층','높이','1~6단 기준면','7~12단 기준면','최대 간격'],
   floors.map(p=>[p.floor,p.lengthMm,p.positionsMm.slice(0,6).join(' · '),p.positionsMm.slice(6).join(' · '),p.pitchMm]))+
  header(0,'간격 산정과 검토 위치','기둥·패널의 연속 배치')+
  keyValues([
   ['상·하단','첫 기준면 28, 끝 기준면은 상단에서 28. 연결철근 중심까지 최소 12.4, 표면까지 6.05'],
   ['경계','기둥과 패널의 연결 '+r.interfaceCount+'곳. 경계 간격 최대 '+fix(r.maxInterfaceMm)+'이며 연결철근도 같은 간격'],
   ['간격 제한','hx = '+fix(r.hxMm)+', sx = 100 + (350 − hx) / 3을 100~150으로 제한하여 150'],
   ['적용 한계','min(675 / 4, 6 × 19.1, 150) = 114.6. 최대 '+r.maxPitchMm+' ≤ 114.6'],
   ['층별 배치','접합부마다 보 2~3개가 만난다. 보 폭과 접속 면수 조건에 따라 4면 구속에 따른 감량을 적용하지 않았다.']
  ])+
  note('비균등 배치에서는 각 단 위아래 간격 중 큰 값을 그 단의 소요량에 썼다. 기둥과의 경계도 포함한다. 6.05 mm는 가상의 패널 경계까지 거리이며 외부 콘크리트 피복이 아니다.',true);
}

function checks({joints:j,strength:r}){
 const p=j.summary;
 return header(7,'접합부 18곳의 횡구속량과 패널 전단','공칭 치수 조건부 · 양축 36개')+
  note('표의 소요량은 한 방향의 Aₛₕ 최댓값이다. X와 Y의 소요량 및 적용량은 같다. 전단비는 100조건과 두 경로에서 방향별로 구한 상한이다. 각 위치의 첫 단을 A 또는 B로 표시했다.')+
  table(['패널','연결 보','첫 단','s mm','소요 mm²','구속비','전단 X','전단 Y','보 여유 mm'],
   j.panels.map(t=>{
    const planes=r.bounds.filter(k=>k.node===t.id);
    return [t.id,t.beams.length,phase(t.firstPhase),t.pitchMm,fix(t.requiredMm2,2),fix(t.ratio,4),
     ...['X','Y'].map(a=>fix(planes.find(v=>v.axis===a).shear,4)),fix(t.beamGapMm)];
   }))+
  header(0,'방향별 철근량 검산','KDS 14 20 80 · 식 (4.5-3), (4.5-4)')+
  note('횡철근 외곽으로 산정한 Ach = 595², 전체 Ag = 675² mm²이다. hc는 구속보강철근 중심 간 거리 595 − 12.7 = 582.3 mm다. α = s × hc × 40 / 500으로 두고 두 식 중 큰 값을 적용한다.')+
  table(['층','s 최대','0.3 α (Ag / Ach − 1)','0.09 α','외곽 2가닥','CT 3가닥 포함'],
   [1,2,3].map(k=>{const t=j.panels.find(x=>x.floor===k);return [k,t.pitchMm,fix(t.eq3,3),fix(t.eq4,3),'253.4 · 부족','633.5 · 충족'];}))+
  note('외곽 두 가닥만 산입하면 '+p.outerOnlyNg+'곳 모두 부족하다. 계산 상세의 동일 간격 D13 연결철근 3가닥을 더하면 방향마다 5 × 126.7 = 633.5 mm²다. 소요 / 제공 최대 '+fix(p.peakRatio,5)+'다.',true)+
  note('보 여유는 해당 패널에서 보 주근과 횡철근 사이의 공칭 최소 이격이다. 216단, 보 주근과의 경로 '+count(p.beamPairs)+'쌍을 검사했다. 현장 고정과 직교 철근 사이의 콘크리트 충전은 별도 확인해야 한다.');
}

function stack({joints:j,strength:t,cages:b}){
 const order=[1,2,3].flatMap(f=>['X','Y'].map(axis=>t.beams.find(v=>v.member.startsWith('B'+axis+f))));
 return header(8,'기둥과 보의 횡철근 배치표','단위 mm · 기준면 간격')+
  table(['기둥','순높이','단수','첫 단','첫 거리','내부 s','경계 포함 s','소요 mm²','구속비'],
   j.columns.map(x=>[x.id,x.lengthMm,x.count,phase(x.firstPhase),fix(x.firstMm),fix(x.internalPitchMm),fix(x.pitchMm),fix(x.requiredMm2,2),fix(x.ratio,4)]))+
  note('기둥은 순높이 L의 하단부터 (i − 0.5) × L / 단수에 배치한다. i는 1부터 시작한다. 첫 거리와 마지막 거리는 같다. C201과 C211은 39단이며 그 위 패널부터 갈고리의 시작 순서가 바뀐다.')+
  header(0,'보 21개의 D10 후프와 연결철근','X보 각 층 3개 · Y보 각 층 4개')+
  table(['예시','B × H','순경간','d 상한','4d 상한','단수','간격','CT / 단'],
   order.map(v=>[v.member,v.Bmm+' × '+v.Hmm,v.clearMm,fix(v.depthBoundMm,2),fix(v.depthBoundMm*4,2),v.n,fix(v.pitchMm),v.member[1]==='X'?4:3]))+
  note('첫 단 29, 끝 단 22, CT 높이차 −21.5를 적용한다. 내부 간격은 (순경간 − 51) / (단수 − 1)이다. 각 보의 순경간을 가장 먼 주근 중심까지의 깊이 4배와 비교했다.')+
  note('보 '+b.cages+'개에 후프 '+count(b.hoopPlanes)+'단과 연결철근 '+count(b.crossTies)+'개를 배치했다. 보 끝 '+b.completeInside50+'곳에서 첫 조립체가 50 이내에 들어가며 최대 범위는 '+fix(b.maxSetExtentMM)+'다. 보 주근 지지 순간격의 최댓값은 '+fix(b.maxSupportedClearMM)+'다.',true)+
  note('균등 간격만 저장하는 해석 입력에는 비균등 패널 높이와 중간 굽힘이 모두 들어 있지 않다. 앞의 위치표와 이 배치표를 같은 상세로 사용해야 한다.');
}

function placement({joints:j,strength:t,cages:b}){
 const a=j.summary,v=a.aggregate,w=a.closestOuter,x=a.crossings,m=t.development;
 return header(9,'정착과 철근 사이의 실제 경로','공칭 지름 기준 · mm')+
  keyValues([
   ['주근 재배치','기둥 3·8번 z = −4. 3층 Y보 높이 증가와 표준갈고리·몸체 굽힘을 반영해 모서리를 재배치했다.'],
   ['갈고리·몸체','D10 보 후프 내면 반지름 19.06 / 28.59. D13 기둥 후프 25.4 / 38.1'],
   ['보 주근 정착','직선 '+m.straight+'개 최대비 '+fix(m.straightRatio,5)+' · 관통 '+m.through+'개 최대비 '+fix(m.throughRatio,5)],
   ['배근 경로',count(m.pairs)+'쌍 · 주근 최소 순간격 '+fix(m.clearMm)+' · 패널 횡철근과 보 주근 '+fix(a.minBeamGapMm)],
   ['국부 여유','같은 후프 양 끝 '+fix(j.proof.outerHookGapMm)+' · 보 조립체와 패널 경계 여유 '+fix(b.panelGapMM)]
  ])+
  header(0,'평행 경로와 직교 교차부','20 mm 골재 · 분리 검토')+
  table(['검토 위치','결과 mm','해석'],[
   ['평행 직선부',fix(v.straightClearMm),'4 / 3 × 20 = '+fix(v.requiredMm)+'와 비교'],
   ['평행 경로의 보수적 하한',fix(v.allParallelLowerMm),'여유 '+fix(v.allParallelLowerMm-v.requiredMm)+' · 공차 미반영'],
   ['CT 같은 단 직교',fix(x.sameLevelMm),'31.2 − 12.7'],
   ['CT 기둥 인접 단',fix(x.columnAdjacentMm),'C201·C211에서 '+fix(w.pitchMm)+' − 31.2 − 12.7'],
   ['CT 패널 인접 단',fix(x.panelAdjacentMm),'패널 내부 가장 좁은 인접 단'],
   ['CT 경계 인접 단',fix(x.interfaceAdjacentMm),'기둥과 패널 사이 30곳']
  ])+
  gap37(a)+
  note('KDS 14 20 01 3.1.1(2)④ 다의 개별 철근 제한을 직교부에도 적용하면 20 mm 골재는 패널 '+x.screen.panelsBelow+'곳 모두 미달이다. 패널 같은 단 '+count(x.screen.panelSameBelow)+'쌍과 인접 단 '+count(x.screen.panelAdjacentBelow)+'쌍이 26.667 mm에 못 미친다. 무공극 다짐 예외는 적용하지 않았다.',true)+
  note('한 간격에서 두 교차부의 여유 합은 s − 2db다. 양쪽 모두 26.667 이상이려면 s ≥ '+fix(x.screen.pitchNeededMm)+'이다. '+x.screen.panelIntervals+'개 중 '+x.screen.offsetAloneInsufficient+'개는 연결철근 높이차만 조정해 해결할 수 없다. 평행 철근 배치와 별개의 골재 검토다.')+
  header(0,'인접 외곽후프만의 이동 민감도','각 단이 서로를 향해 이동하는 가정')+
  table(['각 단 이동','간격 하한','간격 상한','4/3 × 20 비교'],[w,...w.sensitivity].map(row=>
   [row.eachMm,fix(row.lowMm,6),fix(row.highMm,6),row.lowMm>=v.requiredMm?'이 경로 충족':'이 경로 미달']))+
  note('공간 굽힘을 π/240 이하의 각도로 분할하고 선분 거리의 양쪽에 근사 오차를 더하거나 뺐다. 각 0.1 mm 접근 시 넓게 잡은 하한만으로는 판정할 수 없어 후프 경로를 다시 계산했다. 0.33 mm는 민감도 시험값이며 현장 허용오차가 아니다.')+
  note('명목 D13 외곽후프만 남기면 패널 구속량이 부족하다. 보 주근을 유지하며 패널 198개 간격마다 외곽후프 또는 내후프를 더하는 대안도 배치·간섭 조건을 동시에 만족하지 않아 채택하지 않았다.');
}

function capacity({strength:r}){
 const a=r.routes.direct,b=r.routes.sway,f=b.panel.at,u=a.columnShear.at;
 const groups=[['sections','선택 단면 합계'],['columns','기둥 단면'],['beams','보 단면'],['atFaces','접합부 면 등'],['critical','초과 구간 지배점'],['nonzero','비영점 확인점'],['atBasicCritical','기본 조합 지배점']];
 const tab=(groups,failed)=>table(['항목','직접 수','최대비','직접 '+failed,'확대 수','최대비','확대 '+failed],groups.map(([k,name])=>
  [name,...[a,b].flatMap(t=>[count(t[k].count),fix(t[k].ratio,6),t[k].failures??t[k].over])]));
 return header(10,'선택 단면과 전단 검산','J37 · 100조건 · 부재 단면강도')+
  tab(groups,'NG')+
  note('구속단과 면, 기둥 분할점, 보 모멘트 극값, 성분별 초과 지배점 및 비영점 표본에 대해 동시에 발생한 N·My·Mz를 사용했다. 중복 단면은 같은 부재·조건에서 한 번만 계산한다. 하위 항목은 겹치며, 전 길이의 연속 강도를 보증하지 않는다.')+
  note('강도비 외에 최소 인장변형률에 의한 NG도 집계했다. 비틀림은 부재의 같은 하중 상태에서 별도로 확인했으며 N·My·Mz와 T의 완전 상호작용 해석은 수행하지 않았다.')+
  header(0,'내진 전단과 접합부 비교','KDS 14 20 22 및 14 20 80')+
  tab([['columnShear','기둥 전단·여유'],['beamShear','보 전단·여유'],['sensitivity','기둥 s+5, d−5'],['torsion','비틀림 생략 한계'],['panel','패널 전단 상한'],['hierarchy','기둥·보 강도 비교']],'초과')+
  note('부재 전단은 외곽후프 두 가닥만 적용하고 콘크리트 Vc와 연결철근 Vs의 산입값을 0으로 뒀다. 비틀림에 남기는 철근량과 최대강도·간격 조건도 반영했다. 부재 전단과 패널 전단은 서로 다른 검토다.')+
  keyValues([
   ['기둥 지배',u.member+' '+u.axis+' · Ve '+fix(u.Ve)+' kN · s '+fix(u.pitchMm)+' · d '+fix(u.dMm)+' mm'],
   ['기둥 민감도','간격 +5, 깊이 −5 mm 동시 가정 최대비 '+fix(a.sensitivity.ratio,6)+' · 실제 공차의 허용 판정은 보류'],
   ['패널 지배',f.node+' '+f.axis+' · 보 철근 '+fix(f.allBars)+' + 인접 '+fix(f.adjacent)+' = '+fix(f.demand)+' kN'],
   ['패널 저항','0.75 × 1.0 × √40 × 0.675² × 1,000 = '+fix(f.capacity)+' kN · 최대비 '+fix(b.panel.ratio,6)]
  ])+
  note('패널은 보 철근력에 인접 전단의 상한을 더했다. 기둥 축력 적용 문턱을 넘은 경우는 0건으로, 1.2배 기둥·보 모멘트 비교는 참고용이다. 슬래브 참여와 접합부 전체 승인 여부는 미확정이다.',true);
}

function limits({scope:s,joints:j,strength:t,sameFrame:f,external:e}){
 return header(11,'설계 이관 전에 남은 확인','KDS 검토 예제 · 적용 및 제작 승인 보류')+
  note('1.4배 전 길이 검사 692건이 남아 있다. 계산 가능한 상세 검산을 마쳤더라도 이 예제는 구조계산 완료본으로 사용할 수 없다.',true)+
  table(['분야','확인한 범위','추가로 필요한 근거'],[
   ['설계 기준','예제 적용판과 KCSC 보관 본문','사업별 적용 시점과 개정판, 영점 부근의 판정 근거'],
   ['2차 효과','축별 위치·지지면·확대 비교','횡구속 근거, 유효길이, 실제 하중과 지점·슬래브 조건'],
   ['후프·CT','명목 외곽 주근 접촉과 교대','철근 성적서, 마디·가공오차, 조립 후 실제 고정'],
   ['기둥 첫 단','기준면은 s/2 이내','기초 윗면과 슬래브 최하단근 기준의 실제 위치, 3차원 끝단 검토'],
   ['충전과 다짐','보수적 개별 철근 검사에서 20 mm 골재 미달','배근·배합 조정 또는 무공극 다짐 실증과 책임기술자 판단'],
   ['기초와 지반','아래의 고정단 반력 예비 비교','해당 대지 지반조사, 지내력·침하와 부분 접촉 허용 여부']
  ])+
  note('첫 띠철근은 기준면과 실제 굽힘 위치를 구분했다. 예를 들어 C100은 기초 윗면에서 기준면까지 28.527 mm, 먼 연결철근 중심까지 44.127 mm다. KDS 14 20 50 4.4.2의 실제 기초·슬래브 기준 위치 확인이 남는다.')+
  header(0,'기초 접촉 검토','100조건 × 6개 지점 · 압력 kPa')+
  table(['모형','경로','부분 접촉','최소 접촉률 %','최대 압력','전면 가정 최솟값'],
   models(s).flatMap(([id,m])=>methods.map(k=>{
    const v=m.contact[k];
    return [id,label(k),v.partial+' / '+v.count,fix(v.minAreaRatio*100,3),fix(v.maxPressure),fix(v.minFull)];
   })))+
  note('이 모델의 지반 검토서를 확보하지 못했다. 다른 건물의 소요 지내력을 사용하지 않았다. 기초 반력과 접촉을 계산한 값만 표시하며 지반 안전 판정은 유보한다.')+
  header(0,'예제에 사용한 기준','건축물 KDS 41 20 00 준용 검토')+
  note('KDS 14 20 20(2022) 4.4와 KDS 14 20 80(2021) 4.5~4.6의 보관 본문을 사용했다. 접합부는 특수모멘트골조 조건을 가정했다. 해당 프로젝트의 적용판, 구조시스템 분류와 개정에 따른 경과조치는 확정하지 않았다.')+
  header(0,'계산 자료 식별','SHA-256 · 앞 20자')+
  table(['대상','식별값','검증 범위'],[
   ['R35',s.original.source.slice(0,20),'원안, 강성·하중 유지 대조 기준'],
   ['R35_D13',f.source.slice(0,20),'원안 크기를 유지한 별도 횡철근 검토'],
   ['J37',s.proposed.source.slice(0,20),'높이와 배근을 수정한 시험 골조'],
   ['기둥·패널 배치',j.schedule.slice(0,20),'위치·갈고리 순서·주근 쌍 및 굽힘'],
   ['해석기 비교',e.sha256.cross.slice(0,20),'OpenSees, SciPy 구간 교집합'],
   ['종합 검토',reference37.digest.slice(0,20),'보 상세, 배근, 단면강도와 해석 근거']
  ])+
  note('프로그램 검증과 구조설계 승인을 구분한다. 검산 화면에서 부재·조합별 원장, 초과 구간, 지지면 비교와 전체 층별 배근표를 다시 계산할 수 있다. 원안에서 합격으로 전환한 판정은 0건이다.');
}

export function report37(){
 const data=read37();
 const content=[decision,scope,spans,validation,bars,levels,checks,stack,placement,capacity,limits].map(f=>f(data));
 return {ok:true,title:'3층 RC 골조 · 2차 효과와 접합부 / RC37',template:DANB_TEMPLATE,
  sourceHash:data.joints.source,reviewHash:reference37.digest,pages:framePages(content,data.joints.source),
  status:'REVIEW_REQUIRED',designTransferAllowed:false,fabricationApproved:false,
  groundVerified:false,engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0};
}
