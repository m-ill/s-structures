import {DANB_TEMPLATE,cover,header,note,keyValues,table,appendTable,framePages} from './reportKit.js';
import {verifyDesign} from '../../design/engine/index.js';
import {dim,bars,ties,label,fmt,ratio,scopeLine,serviceReference,catalogTable} from './designLabels.js';
import {designTables,columnTables} from './designAudit.js';
import {appendSections} from './designShapes.js';

function firstPage(r) {
  const {before:a,after:b,settings:s}=r,initial=a.summary,final=b.summary;
  const act=b.analysis,fixed=r.mode==='fixed';
  const changed=(key,caption,unit)=>[caption,fmt(initial[key]),fmt(final[key]),
    fmt(final[key]-initial[key]),unit];
  const qty=[changed('concreteM3','콘크리트','m³'),changed('rebarKg','철근','kg'),changed('steelKg','강재','kg'),
    changed('objective',label(s.goal)+' 목표값',s.goal==='cost'?'원':s.goal==='steel'?'kg':s.goal==='concrete'?'m³':'지수')];
  const title='부재 단면·배근 검토';
  return cover({title,badge:fixed?'외부 설계력 · 위치별 검토':'탄성해석 · 설계 대안',
    project:String(r.name).slice(0,64),key:'입력 식별값',value:r.sourceHash.slice(0,16),
    big:[['선택 범위의 부재 검토',label(r.status),'',fixed?'원 모델 재해석 필요':'구조물 종합 판정 별도'],
      ['변경 부재',r.changed.length,'개','대상 '+final.members+'개 · '+r.groups.length+'개 그룹']],
    sub:[['불충족',final.ng,'건','전 '+initial.ng],['미검토',final.unchecked,'건','전 '+initial.unchecked],
      ['제외 부재',b.excluded.length,'개','해석에 유지'],['조합',act.comboIds.length,'개','입력 기준'],['검토 위치',act.stationCount,'행','부재력 위치별']]})+
    header(1,'검토 조건과 결과','예비 검토용')+keyValues([
      ['해석 방법',label(act.method),fixed?'고정 설계력 기준':'전체 계산 '+r.solves+'회 · 최종 독립 재계산 일치'],
      ['검토 방식',label(s.mode)+' · '+label(s.goal),'입력 출처 '+r.sourceSections.map(label).join(' / ')],
      ['탐색 종료',label(r.stop),r.catalogReview?'지정 '+r.catalogReview.total+'개 · 계산 '+r.catalogReview.checked+'개 · 충족 '+r.catalogReview.feasible+'개':r.truncated?'일부 후보 정밀검토 · 전역 최적성 미확정':'선언된 후보 범위 내 비교'],
      ['부재 단위',final.okMembers+'개 충족 · '+final.ngMembers+'개 불충족','미검토 포함 '+final.incompleteMembers+'개 · 중복 가능']
    ])+note(scopeLine(r),true)+
    header(2,'물량 비교','대상 부재에 한함')+table(['구분','입력안','검토안','증감','단위'],qty)+
    note('철근량은 직선 주근과 횡철근 추정량입니다. 정착·이음·별도 보조띠·가공 손실은 제외합니다. 가정 배근을 썼다면 입력 물량도 가정값입니다.')+
    note('불충족과 미검토 건수는 부재·검토항목·조합으로 구분합니다. 피복 등 고정 항목은 한 번 셉니다. 사용자가 선택한 항목 외의 필수 검토는 다음 장에 별도 표기합니다.')+
    (final.columnCount?note('기둥 '+final.columnCount+'개 중 외곽 띠만 가정한 횡지지 추가 확인 '+final.lateralReview+'개, 치수 미산정 '+final.lateralUnknown+'개. 저압축 P–M 적용에 따라 최소 변형률 미달을 참고로 전환한 기둥 '+final.conditionalColumns+'개, 부재·조합 '+final.conditionalCombinations+'건, 배치 '+final.conditionalStates+'개 상태입니다. 별도 확인은 위 미검토 건수에서 제외합니다.',true):'')+
    note('자동 설계 승인과 시공용 출력은 지원하지 않습니다. 설계자가 하중·적용 기준·배근 위치와 별도 검토 항목을 확인해야 합니다.',true);
}

function assumptions(r){
  const {settings:s,after:{analysis:a,rows}}=r, w=a.selfWeight;
  const rc=rows.some(x=>x.spec.material==='rc'),steel=rows.some(x=>x.spec.material==='steel');
  const price=s.prices;
  return header(null,'계산 조건과 적용 범위','S-Structures · '+r.version)+
    keyValues([
      ['단위','길이·위치 m, 단면·피복·배치 mm, 응력 MPa, 힘 kN, 모멘트 kN·m'],
      ['하중과 축','동일 조합과 위치의 부호를 보존합니다. 축력은 인장 양수, 국부 y가 단면 높이, z가 폭입니다.'],
      ['자중',w?label(w.mode)+' · '+w.caseId+' · 대상 부재 '+fmt(w.beforeKN)+' → '+fmt(w.afterKN)+' kN':'고정력 검토 · 자중 갱신 없음'],
      ...(w?.mode==='delta'?[['차분 기준','RC '+(w.unitWeightKNm3==null?'모델 밀도':fmt(w.unitWeightKNm3)+' kN/m³')+
        ' · 보 슬래브 제외 '+fmt(w.beamSlabMm)+' mm · 기둥 '+(w.columnWeight==='lumped'?'양단 분배':'등분포')+
        ' · 기존 자중 포함 가정']]:[]),
      ['최대 변위',w?fmt(a.maxDisplacementMm)+' mm · 사용 조합 '+fmt(a.maxServiceDisplacementMm)+' mm':'모델 미제공'],
      ['사용성 제약',w?['상대변위 '+(s.deflectionLimit?'L/'+s.deflectionLimit:'미설정'),
        '사용조합 전체 변위 '+(s.maxMovementMm?s.maxMovementMm+' mm':'미설정')].join(' · '):'원 모델에서 별도 검토'],
      ['최적화 조건','목표 강도비 '+s.target+' · 단면 증분 '+s.step+' mm · 그룹당 RC 정밀 후보 '+s.maxTrials+(s.fixedColumnTrials?'개 / 기둥 '+s.fixedColumnTrials:'')+'개 · 최대 '+s.maxIterations+'회'],
      ['목표 함수',s.goal==='balanced'?'입력 대비 콘크리트 체적과 금속 중량의 비율을 같은 비중으로 평균합니다.':
        s.goal==='cost'?'단가 가정 · 콘크리트 '+price.concrete+' 원/m³, 철근 '+price.rebar+' 원/kg, 강재 '+price.steel+' 원/kg':
          label(s.goal)+'을 먼저 줄인 뒤 나머지 물량을 비교합니다.'],
      ['결과 식별값',r.proof]
    ])+
    header(null,'해석 및 설계자가 확인할 항목')+
    (rc?note('RC 직사각형 · 보통중량 실내 가정, 한 면 한 줄의 동일 지름 주근과 외곽 띠를 검토합니다. 단면과 주근 지름을 바꾸면 중심 좌표를 다시 산정합니다. 시공 여유는 피복·철근 간격·띠 간격과 안쪽 이동에 반영합니다. 모든 비대칭 오차를 포함하지 않습니다.',true)+
      note('축력·양축 휨은 KDS 14 20 20(2022), 강도감소계수는 KDS 14 20 10, 전단과 비틀림 한계는 KDS 14 20 22(2022), 피복·간격은 KDS 14 20 50 적용 항목을 사용했습니다. 휨 강도비는 동일 축력에서 산정하며 축력 상한비를 추가로 비교합니다. RC 비틀림 한계 초과 시 보강이 필요합니다.')+
      note(s.beamEndSpacing?'보 단부 후프의 간격 상한을 전 구간에 적용했습니다. KDS 14 20 80의 구조시스템 적용성, 첫 후프 위치와 내진 상세는 별도입니다.':'내진 단부 후프 간격 추가 제약을 사용하지 않았습니다.')+
      note(s.crackEnvironment?'보 주근·표피철근 간격 · KDS 14 20 20 4.2.3, 응력 2fy/3, '+
        (s.crackEnvironment==='dry'?'건조환경':'그 외 환경')+' 가정. 양 측면 전 높이 균등 배치와 시공 여유를 적용했습니다.':
        '보의 균열 제어 간격을 검토하지 않았습니다. 노출 환경을 확인하세요.')+
      note('별도 확인 · 횡구속과 장주 판정, 2차효과 증폭 한계, 균열폭 및 장기 처짐, 정착·이음과 보조띠, 접합부, 기초와 지반, 그 밖의 불연속 구역. 깊은 보 전단은 KDS 14 20 22 및 24의 적용 항목과 선언한 하중 경로로 검토합니다. 순경간이 없으면 부재 길이를 사용합니다.'): '')+
    (steel?note('강재 · 사용 조합은 허용응력 예비 비교입니다. 비틀림 강도조합은 KDS 14 31 10(2024) 4.4.3의 적용 항목을 별도로 확인합니다. 강종·지지 길이·뒴 경계·제작·좌굴·접합부와 최종 강도는 별도 검토합니다.',true):'')+
    note('모델 하중 생성, 현장 조건과 지진 질량 갱신은 별도 확인합니다. 부재 상대변위는 사용 조합의 변형 형상 표본입니다. 표의 수치는 반올림하고 판정에는 원래 값을 사용합니다.')+
    note('기준 원문 · 국가건설기준센터 www.kcsc.re.kr · 적용 판본과 해당 사업의 요구사항은 발행 전에 다시 확인하세요.');
}

export function designReport(input) {
  const r=verifyDesign(input),pages=[firstPage(r),assumptions(r)];
  const {before,after}=r;
  // Keep dense numeric rows clear of the fixed DANB footer. Adjacent short
  // notes/ledgers share a sheet, but member pairs are always kept together.
  let spare=0;
  const add=(n,t,ref,head,rows,desc,group=1,widths=null)=>{
    if(!rows.length)return;
    const parts=[];
    appendTable(parts,n,t,ref,head,rows,desc,group,head.length>=9?28:32,widths);
    const lines=rows.reduce((s,row)=>s+Math.max(1,...row.map((v,i)=>Math.ceil(
      (String(v??'').replace(/[^ -~]/g,'xx').length*(widths?Math.max(head.length,100/widths[i]):head.length))/85))),0);
    const required=lines+6;
    if(parts.length===1&&required<=spare){
      pages[pages.length-1]+=parts[0];spare-=required;
    }else{
      pages.push(...parts);spare=parts.length===1?Math.max(0,34-required):0;
    }
  };
  const layouts=after.rows.flatMap((row,i)=>[before.rows[i],row].map((a,j)=>[
    a.id,j?'검토':'입력',dim(a.spec),bars(a.spec),ties(a.spec),ratio(a.forceRatio),a.status==='OK'&&a.strainAudit?.formerFailures?'조건부 충족':label(a.status)]));
  add(3,'부재별 단면 및 배근','mm',['부재','구분','규격','주근 또는 형강','횡철근','강도비','검토'],layouts,
    '주근은 D호칭 · 상부/하부 + 한쪽 측면×2, 횡철근은 다리 수·D호칭·간격입니다. 강재는 형상과 복부/플랜지 두께입니다. 강도비 외에 배치와 상세 조건도 확인하세요.',2);
  appendSections(pages,r);
  spare=0;
  const rows=after.rows;
  add(5,'재료·배치 입력','m · mm · MPa',['부재','그룹','종류','부재 길이','강도','피복','골재','여유','출처'],rows.map(({id,group,spec:s})=>
    [id,group,label(s.kind),fmt(s.length),s.material==='rc'?[s.fc,s.fy,s.fyt].join('/'):s.fy,fmt(s.cover,2),
      fmt(s.aggregate,2),fmt(s.tolerance,2),label(s.basis)]),'강도는 RC의 콘크리트 / 주근 / 횡철근, 강재의 항복강도 순서입니다. 설치 제품과 재료 성적서는 별도 확인합니다.');
  add(null,'부재별 물량','검토안',['부재','피복 전 → 후 mm','콘크리트 m³','철근 kg','강재 kg','설계력 수'],
    rows.map((r,i)=>[r.id,r.spec.material==='rc'?fmt(before.rows[i].spec.cover,2)+' → '+fmt(r.spec.cover,2):'—',
      fmt(r.quantities.concreteM3),fmt(r.quantities.rebarKg),fmt(r.quantities.steelKg),r.actionCount]),
    '철근은 공칭 단위중량, 강재는 등록 단면적·재료 밀도와 부재 길이를 사용했습니다.');
  add(6,'부재별 지배 검토','검토안',['부재','검토 항목','조합','위치 m','소요','한계','단위','비율','상태'],
    rows.flatMap(r=>r.checks.map(c=>[r.id,label(c.id),c.at?.comboId??'—',fmt(c.at?.x),fmt(c.demand,5),fmt(c.capacity,5),c.unit,ratio(c.ratio),label(c.status)])),
    '항목별로 불충족 또는 미검토 행을 우선합니다. 변형률·간격이 지배할 때는 해당 소요와 한계를 표시합니다. 검토할 강도·상세 입력이 없으면 빈값으로 둡니다.',
    1,[11,16,12,9,13,13,7,9,10]);
  add(null,'연속 측정 구간','직선 분할 부재의 사용성',['부재','조합','양단 절점','구간 m','측정 기준','부재 위치 m','상대변위 mm','한계 mm'],
    rows.flatMap(r=>r.checks.filter(c=>c.id==='service-chord'&&c.at?.span).map(c=>{
      const {comboId,span,basis,x}=c.at;
      return [r.id,comboId,span.n1+' – '+span.n2,fmt(span.length),serviceReference(basis),fmt(x),fmt(c.demand,5),fmt(c.capacity,5)];
    })),'한 직선의 분할 부재는 지점 사이 전체 길이로 한계를 계산합니다. 위치는 각 부재의 시작점 기준이며 절점이 공유되면 양쪽 부재에 같은 값이 표시될 수 있습니다.');
  spare=0;
  for(const args of designTables(r))add(null,...args);
  add(7,'지배 단면의 동시 설계력','kN · kN·m',['부재','항목','조합','위치 m','N','Vy','Vz','T','My','Mz'],
    rows.flatMap(r=>r.checks.filter(c=>Number.isFinite(c.at?.N)).map(c=>[r.id,label(c.id),c.at.comboId,
      fmt(c.at.x),...['N','Vy','Vz','T','My','Mz'].map(k=>fmt(c.at[k]))])),
    '절단면의 부재 국부축 기준입니다. 원 자료에서 별도 포락으로 제공한 값은 조합을 분리하며 같은 위치의 동시력으로 합치지 않습니다.');
  add(8,'평형과 변위','전단면 탄성해석',['조합','구분','위치 수','평형 잔차','최대변위 mm','상대변위 mm','지배 부재'],
    after.analysis.combinations.map(c=>[c.comboId,label(c.comboType),c.stationCount,c.equilibriumResidual.toExponential(3),fmt(c.maxDisplacementMm),
      fmt(c.maxServiceDeflectionMm),c.deflectionMemberId]),'지점반력과 하중의 평형은 해석기 기준으로 확인합니다. 상대변위는 사용 조합에서 산정합니다.');
  add(null,'전체 변위 제약','사용 조합',['조합','변위 mm','한계 mm','비율','상태'],
    after.projectChecks.map(c=>[c.at?.comboId,fmt(c.demand),fmt(c.capacity),ratio(c.ratio),label(c.status)]),'사용자가 정한 최대변위 한계입니다.');
  if(!after.problems.length)add(9,'검토 범위 요약','검토안',['부재 수','항목 내 충족','미검토 포함','전체 설계 승인'],[[after.summary.members,after.summary.okMembers,after.summary.incompleteMembers,'별도 검토']],scopeLine(r));
  add(9,'불충족 및 확인 필요 항목','검토안',['부재','항목','조합','상태','비율','사유'],
    after.problems.map(p=>[p.memberId,label(p.id),p.comboId,label(p.status),ratio(p.ratio),label(p.reason)]),
    '불충족과 별도로 입력 및 상세가 부족해 계산하지 못한 항목을 기록합니다.');
  const notes=[...after.excluded.map(e=>[e.id,e.reason]),...after.analysis.warnings.map(c=>['해석',label(c)]),
    ...rows.filter(r=>r.links.length).map(r=>[r.id,'연결된 상세 · '+r.links.join(', ')])];
  add(null,'제외 범위와 주의사항','모델 입력',['대상','내용'],notes,'대상에서 제외된 부재도 원 모델의 해석에는 유지됩니다.');
  add(null,'최소·최대 중심 간격 충돌','후보 규격 한정',
    ['그룹','조합 수','주근','띠','피복 mm','최소 mm','최대 mm','부족 mm'],
    (r.conflicts??[]).map(c=>[c.group,c.pairs,'D'+c.diameter,'D'+c.tie,fmt(c.cover),fmt(c.low),fmt(c.high),fmt(c.gap)]),
    '실내 최소 피복과 배치 여유를 반영한 모든 주근·띠 조합에서 허용 구간이 없습니다. 차이가 가장 작은 조합을 표시합니다. 입력한 환경, 철근응력과 별도 균열 검증 가능성을 확인하세요.');
  const cp=r.comparison;
  if(cp)add(10,'목표별 대안 교차검토',label(cp.requested)+' 기준',
    ['탐색 기준','콘크리트 m³','철근 kg','강재 kg','목표값 '+({balanced:'지수',concrete:'m³',steel:'kg',cost:'원'})[cp.requested],'불충족','미검토','선택'],
    cp.trials.map(t=>[label(t.goal),fmt(t.summary.concreteM3,3),fmt(t.summary.rebarKg),fmt(t.summary.steelKg),
      fmt(t.summary.objective,5),t.summary.ng,t.summary.unchecked,t.selected?(t.eligible?'선택':'지정 목표 유지'):t.eligible?'비교':'보류']),
    '동일한 입력과 한도로 탐색한 전체 배치를 요청 목표로 다시 평가합니다. 적격 대안이 없으면 지정한 탐색 경로를 유지합니다. 다음 표는 선택된 '+label(cp.chosen)+' 탐색의 기록입니다.');
  add(cp?null:10,'탐색 기록','후보 수',['회차','그룹','열거','비용 제외','정밀','변경 후보','자중 시도/대상','상태'],
    r.history.flatMap(h=>h.search.map(s=>[h.iteration,s.group,s.enumerated,s.dominated,s.exact,s.eligible,(s.weightTried??0)+'/'+(s.weightEligible??0),label(s.reason)])),
    '선별 점수는 검토 순서만 정합니다. 자중 감소 후보는 각 회차에서 최대 2개까지 전체 재해석합니다. 전역 최적성은 확인하지 않았습니다.');
  add(null,'자중 감소 후보 재해석','전체 골조',['회차','그룹','단면 mm','기존력 기준','재해석 후','자중 증감 kN','결정'],
    r.history.flatMap(h=>h.attempts.filter(a=>a.phase==='weight').map(a=>[
      h.iteration,a.groups[0],a.change.b+'×'+a.change.h,fmt(a.localPeak,5),fmt(a.actualPeak,5),
      fmt(a.deltaKN,4),a.accept?'채택':label(a.reason)])),
    '축력·휨비와 목표 강도비에 대한 비율 중 큰 값을 비교합니다. 실제 채택은 전체 재해석 후 부재, 상세와 사용성 검토에 따릅니다.');
  add(null,'변경안 재검토',cp?label(cp.chosen)+' 경로':'전체 범위',['회차','그룹','결정','사유','관련 부재','관련 항목','목표값'],
    r.history.flatMap(h=>h.attempts.flatMap(a=>a.groups.map(g=>[h.iteration,g+(a.phase==='weight'?' · 자중':''),a.accept?'채택':'보류',label(a.reason),
      a.problem?.memberId,label(a.problem?.id),fmt(a.objective,5)]))),
    '새로운 불충족, 미검토 또는 기존 문제의 악화가 있으면 해당 변경 묶음을 되돌립니다.');
  for(const args of columnTables(r))add(null,...args);
  const review=catalogTable(r);
  if(review)add(null,'지정 후보 전체 골조 대조',label(r.stop),review.head,[review.values],review.caption);
  return {ok:true,template:DANB_TEMPLATE,title:'단면·배근 검토 계산서',sourceId:r.proof,
    designTransferAllowed:false,pages:framePages(pages,r.proof)};
}
