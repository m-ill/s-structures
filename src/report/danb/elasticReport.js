import { DANB_TEMPLATE, header, note, number, keyValues, cover, table, appendTable, framePages } from './reportKit.js';
import { warningNote, warningTable } from './elasticWarnings.js';
import { deformationFigure } from './deformationFigure.js';

const memberKeys = ['N','Vy','Vz','Tq','My','Mz'];
const forceHead = ['Fx','Fy','Fz','Mx','My','Mz'];
const forces = row => memberKeys.map(k=>row[k]);
const axisText = axes => ['x','y','z'].map(k=>k+' ('+axes[k].map(number).join(', ')+')').join(' · ');
// Clean up binary round-off only for display. A member can have distinct
// probes around a point load as well as two section sides at the same x.
// Resolve collisions across both tables before formatting either one.
function stationLabels(rows) {
  const labels = new Map(), first = new Map();
  for (const {x} of rows) {
    if (!Number.isFinite(x)) throw new Error('REPORT_VALUE_NOT_FINITE');
    if (labels.has(x)) continue;
    const short = Number(x.toPrecision(12));
    const display = Math.abs(short - x) <= 4 * Number.EPSILON * Math.abs(x) ? short : x;
    if (first.has(display)) {
      const prior = first.get(display);
      labels.set(prior, String(prior));
      labels.set(x, String(x));
    } else {
      first.set(display,x);
      labels.set(x,String(display));
    }
  }
  return ({x,side}) => labels.get(x) + ({ left:'−', right:'+' }[side] || '');
}
const scope = '해석 결과 검토용입니다. 설계기준 적합성, 배근 및 구조안전 확인은 별도로 수행해야 합니다.';
const txt = value => String(value??'').slice(0,100);
function finish(title, doc, contents) {
  const sourceId = doc.source.sourceId;
  return {ok:true, template:DANB_TEMPLATE, title, sourceId, documentHash:doc.documentHash, designTransferAllowed:false,
    pages:framePages(contents,doc.documentHash || sourceId)};
}
function provenance(doc) {
  const s = doc.source;
  return note('모델 입력 '+s.modelInputHash) + (doc.documentHash ? note('계산 자료 '+doc.documentHash) : '') +
    note('조회 ID '+s.sourceId) +
    (s.analysisRunId ? note('해석 기록 '+s.analysisRunId) : '');
}
function staticCover(doc) {
  const { source, summary:s, tables:t } = doc;
  const eq = s.equilibrium, counts = s.counts;
  const factors = s.factors.map(({id,factor})=>number(factor)+' × '+id).join('  /  ');
  const resultants = [
    ['작용하중', ...eq.applied], ['지점·지반 반력', ...eq.reaction], ['구속 순작용', ...eq.constraints],
    ...(eq.geometric ? [['기하강성', ...eq.geometric]] : []), ['평형 잔차', ...eq.residual],
  ];
  const figure = deformationFigure(t.nodes,t.members);
  const title = cover({
    title:'탄성해석 계산서', badge:source.method==='direct'?'Direct P-Δ':'1차 선형',
    project:txt(doc.project), key:'하중조합', value:source.comboId,
    big:[['최대 절점 이동',number(s.maximum.magnitude * 1000),'mm',s.maximum.id],
      ['평형 검산',eq.status === 'PASS'?'통과':'확인 필요','',eq.warnings.length?'구속 작용 확인':'힘·모멘트']],
    sub:[['절점',counts.nodes],['골조 부재',counts.members],['지점',counts.supports],['판·쉘',counts.shells],['다이어프램',counts.diaphragms]],
  });
  return title + (figure?figure:'') + header(1,'해석 조건') +
    keyValues([
      ['해석 구분',source.method==='direct'?'2차 탄성해석':'1차 선형정적해석',source.caseId || '일반 해석'],
      ...(s.direct ? [['2차 수렴',s.direct.completedLoadSteps+' / '+s.direct.loadStepCount+' 단계',
        '최종 하중계수 '+number(s.direct.finalLoadFactor)+' · 안정성 검사 통과']] : []),
      ...(s.direct?.elasticGeometricStiffness ? [['기하강성', '전단변형 일관식 선택',
        'Timoshenko 적용 부재 '+s.direct.timoshenkoConsistentCount+'개']] : []),
      ['하중계수',factors.length>130?'하중조합표 참조':factors || '입력 참조',s.combinationType || ''],
      ['단위','m · kN · kN·m','절점 이동은 mm, 회전은 rad로 표기'],
      ['최대 이동 절점',s.maximum.id,'절점별 3축 이동벡터의 최대 크기 · 부재 내부 제외'],
    ]) + header(2,'전체 평형 검산','전역축 · kN, kN·m') +
    table(['구분',...forceHead],resultants) +
    note('기준점 ('+eq.referencePoint.map(number).join(', ')+') m　상대 잔차 '+number(eq.relativeError)+'　허용값 '+number(eq.tolerance)) +
    (eq.foundationIncludedInReaction.some(v=>v!==0)?note('지반 반력은 전체 반력에 한 번만 포함합니다.'):'') +
    (eq.geometric?note('평형 잔차 = 작용하중 + 지점·지반 반력 + 구속 순작용 − 기하강성 기여분(Kg·u).'):'') +
    warningNote(s.warnings) + note(scope,true) + provenance(doc);
}
export function staticElasticReport(doc) {
  if (!doc?.ok || !doc.tables || doc.designTransferAllowed !== false) throw new Error('REPORT_REQUIRED');
  const { tables:t, summary:s } = doc, pages = [staticCover(doc)];
  let no = warningTable(pages,2,s.warnings);
  const add = (title, ref, heads, rows, caption, pair) => {
    if (rows.length) appendTable(pages,++no,title,ref,heads,rows,caption,pair);
  };
  if (s.factors.map(({id,factor})=>number(factor)+' × '+id).join('  /  ').length > 130) {
    add('하중조합표',doc.source.comboId,['하중 케이스','계수'],s.factors.map(f=>[f.id,f.factor]),'검토한 단일 조합의 입력 계수입니다.');
  }
  add('지점 반력','전역축 · kN, kN·m',['절점',...forceHead],
    t.supports.map(r=>[r.id,r.rx,r.ry,r.rz,r.rmx,r.rmy,r.rmz]),
    '지점이 구조물에 가하는 반력입니다. 모멘트는 각 지점 기준입니다. 부재에 분포하는 지반 반력은 이 표에 포함하지 않습니다.');
  add('구속 전달력','전역축 · kN, kN·m',['그룹','절점','자유도','작용력','지점 분리','자체 평형','오차 증폭'],
    t.constraints.map(r=>[r.constraintGroup, r.nodeId, r.dof, r.force,
      r.supportCoupled ? (r.reactionSeparated?'분리':'확인 필요') : '해당 없음',
      r.selfEquilibrating == null?'—':r.selfEquilibrating?'예':'아니요',r.reactionAmplification ?? null]),
    '구속식이 각 자유도에 가한 작용력입니다. 지점 반력은 별도로 회복하며 이 표의 수치를 지점 반력에 더하지 않습니다.');
  add('인장·압축 전용 부재','마지막 수렴 상태',['부재','거동','적용 상태','반복 횟수','허용값 (kN)'],
    t.unilateral.map(r=>[r.id,r.behavior==='tensionOnly'?'인장 전용':'압축 전용',r.active?'활성':'비활성',r.iterationCount,r.tolerance]),
    '선택한 해석 차수와 하중조합의 최종 상태입니다. 비활성 부재의 단면력은 출력하지 않습니다.');
  add('해석 제외 절점','미연결 절점',['번호','절점 ID'],
    (s.excludedNodeIds || []).map((id,i)=>[i+1,id]),
    '구조체와 연결되지 않아 해석에서 제외된 절점입니다. 변위가 0이라는 뜻이 아닙니다. 부재와 지점 연결을 확인하세요.');
  add('절점 변위','전역축 · mm, rad',['절점','Ux','Uy','Uz','Rx','Ry','Rz','이동량'],
    t.nodes.map(r=>[r.id,1000*r.ux,1000*r.uy,1000*r.uz,r.rx,r.ry,r.rz,1000*r.magnitude]),
    '이동량은 세 방향 변위의 제곱합에 제곱근을 취한 값입니다.');
  add('부재 좌표계','전역축 기준 방향코사인',['부재','국부축','X','Y','Z'],
    t.members.flatMap(m=>['x','y','z'].map(k=>[m.id,k,...m.localAxes[k]])),
    '부재력과 단면력의 기준이 되는 국부 단위벡터입니다. x축은 유효 I단에서 유효 J단을 향합니다.',3);
  add('유효단 위치','전역 좌표 · m',['부재','절점','단부','X','Y','Z','유효길이'],
    t.members.flatMap(m=>[[m.id,m.from,'I',...m.flexibleStart,m.length],[m.id,m.to,'J',...m.flexibleEnd,m.length]]),
    '강역과 단부 편심을 고려한 해석 구간입니다. 단면력의 위치는 유효 I단에서 잰 거리입니다.',2);
  add('부재 단부력','국부축 · kN, kN·m',['부재','단부',...memberKeys],
    t.members.flatMap(m=>[[m.id,'I · '+m.from,...forces(m.start)], [m.id,'J · '+m.to,...forces(m.end)]]),
    'I에서 J로 향하는 부재 국부축을 기준으로 합니다. 축력은 인장이 양수이며, 절단면의 부호를 따릅니다.',2);
  const selectedPeaks = t.stations && t.members.find(m=>m.id === doc.memberId)?.absolutePeaks;
  const selectedLabel = t.stations && stationLabels([
    ...t.stations, ...(selectedPeaks ? memberKeys.map(k=>selectedPeaks[k]) : []),
  ]);
  add('부재별 성분 최대값','기록 위치 기준 · kN, kN·m',['부재','구분',...memberKeys],
    t.members.flatMap(m=>{
      const peaks = memberKeys.map(k=>m.absolutePeaks[k]);
      const label = selectedLabel && m.id === doc.memberId ? selectedLabel : stationLabels(peaks);
      return [[m.id,'부재력',...peaks.map(p=>p.value)], [m.id,'위치 (m)',...peaks.map(label)]];
    }),
    '성분별 절댓값 최대 위치와 부호 있는 값입니다. 0에 가까우면 수치 오차로 위치가 달라질 수 있습니다. 다른 위치의 최대값을 동시 작용력으로 쓰지 않습니다.',2);
  if (t.stations) add('선택 부재 상세',txt(doc.memberId),['번호','위치 (m)',...memberKeys],
    t.stations.map(r=>[r.index+1,selectedLabel(r),...forces(r)]),
    '국부축 '+axisText(doc.stationAxes)+'. 유효 I단에서 잰 거리이며 −와 +는 각각 불연속점의 좌측과 우측입니다. 단위는 kN, kN·m입니다.');
  add('탄성 링크력','링크 국부축 · kN, kN·m',['링크','I → J',...forceHead],
    t.links.map(r=>[r.id,r.from+' → '+r.to,...r.basicForce]),'링크의 기본 변형과 일에 대응하는 국부 기본력입니다. 전역축 단부력은 별도 표에 표시합니다.');
  add('링크 단부력','전역축 · kN, kN·m',['링크','단부',...forceHead],
    t.links.flatMap(r=>[[r.id,'I · '+r.from,...r.globalEndForce.slice(0,6)],[r.id,'J · '+r.to,...r.globalEndForce.slice(6)]]),
    '링크 기본력에 기본 변형 행렬의 전치를 곱한 요소 내력입니다. 전역 자유도 순서로 표시합니다.',2);
  add('링크 기본 변형','국부축 · mm, rad',['링크','δx','δy','δz','θx','θy','θz','에너지 (kN·m)'],
    t.links.map(r=>[r.id,...r.basicDeformation.map((v,i)=>i<3?1000*v:v),r.strainEnergy]),
    '단위 변환은 병진 성분에만 적용합니다. 에너지는 기본 변형과 기본력 내적의 절반입니다.');
  add('링크 좌표계','전역 성분',['링크','국부축 단위벡터'],
    t.links.map(r=>[r.id,axisText(r.localAxes)]),'국부축별 벡터의 세 성분은 전역 X, Y, Z 순서입니다.');
  add('판·쉘 단면력','요소 중심 · 국부축',['요소','Nx','Ny','Nxy','Mx','My','Mxy','Qx','Qy'],
    t.shells.map(r=>{
      const a = r.recovery?.status === 'AVAILABLE' ? r.recovery : r.membrane;
      return [r.id,...['Nx','Ny','Nxy','Mx','My','Mxy','Qx','Qy'].map(k=>a?.[k]??null)];
    }), 'N과 Q는 kN/m, M은 kN·m/m입니다. — 표시는 해당 요소의 성분 미지원 또는 미복원입니다. 설계 전 요소망 수렴을 별도로 검토합니다.');
  add('판·쉘 좌표계','단위벡터',['요소','형식','국부축과 복원 상태'],
    t.shells.map(r=>[r.id,r.formulation,r.recovery?.axes?axisText(r.recovery.axes):r.recovery?.reason || '별도 확인 필요']),
    '국부 z축은 판 법선입니다. 막력은 인장, 휨모멘트는 요소 국부 +z 면 인장이 양수입니다.');
  return finish('탄성해석 계산서 · '+doc.source.comboId, doc, pages);
}

const eigenKinds = ['modal','buckling'];
const pct = value => value == null ? null : value * 100;
export function eigenElasticReport(doc) {
  if (!doc?.ok || doc.designTransferAllowed !== false || !eigenKinds.includes(doc.kind) ||
      doc.source?.method !== doc.kind || !doc.tables?.shapes?.length || !doc.tables?.modes?.length ||
      !doc.tables.modes.some(m=>m.mode===doc.mode) || !doc.tables.shapes.every(r=>r.mode===doc.mode)) {
    throw new Error('EIGEN_REPORT_REQUIRED');
  }
  const {source,summary:s,tables:{shapes,modes},mode} = doc;
  const modal = doc.kind==='modal';
  const selected = modes.find(m=>m.mode===mode);
  const title = modal?'고유진동해석 계산서':'선형 좌굴해석 계산서';
  const figure = deformationFigure(shapes.map(n=>({...n, id:n.nodeId, point:[n.x,n.y,n.z],
    magnitude:Math.hypot(n.ux,n.uy,n.uz)})),doc.geometry?.members || [],{relative:true});
  const notes = s.limitationCodes || [];
  const heading = cover({
    title, badge:modal?'고유모드':s.comparisonOnly?'비교용 축력':'좌굴하중계수',
    project:txt(doc.project), key:'해석 케이스', value:source.caseId,
    big:modal ? [['1차 고유주기',number(s.firstPeriod),'s'],['1차 진동수',number(s.firstFrequencyHz),'Hz']]
      : [['최소 양의 좌굴계수',number(s.criticalLoadFactor),'배'],['선행 압축 부재',s.compressionMemberCount,'개']],
    sub:[['절점',s.nodeCount],['요청 모드',s.requestedModeCount],['계산 모드',s.modeCount],['선택 모드',mode],
      modal?['선택 주기',number(selected.period),'s']:['선택 계수',number(selected.loadFactor),'배']],
  });
  const ref = '제'+mode+'모드 · 전역 XYZ';
  const norm = modal?'질량 정규화':'자유 성분의 최대 절댓값 1';
  const units = modal?'병진 1/√t · 회전 1/(m·√t)':'병진·회전 모두 정규화된 상대값';
  const basis = modal ? (s.comboId?'선행하중 포함':'탄성 강성') : (s.comparisonOnly?'비교용 축력':'선행하중 조합');
  const tension = s.includeTensionKg ? '인장 포함' : '인장 제외 '+s.excludedTensionMemberCount+'개';
  const kg = s.elasticGeometricStiffness ? '전단변형 일관식 선택' : '기본 기하강성';
  const applied = s.elasticGeometricStiffness ? '일관식 '+s.timoshenkoConsistentCount+'개 · ' : '';
  const metadata = keyValues([
    ['해석 기준',basis,s.comboId || '선행하중 조합 없음'],
    ...(s.geometricStiffnessFormulation ? [['기하강성',kg,applied+(modal?tension:'압축력만 반영')]] : []),
    ['모드 형상',norm,units],
    ['고유방정식 잔차',number(s.maximumEigenResidual),'최대 상대값 · 허용값 '+number(s.eigenResidualTolerance)],
    ...(modal ? [] : [['축력 가정',s.assumedZeroMemberCount+'개 부재','압축력 산정에서 0으로 가정']]),
  ]);
  const info = modal ? header(2,'유효질량 검토','전역축') + table(['항목','X','Y','Z'],[
    ['전체 질량 (t)',s.totalMassX,s.totalMassY,s.totalMassZ],
    ['누적 참여율 (%)',pct(s.cumulativeX),pct(s.cumulativeY),pct(s.cumulativeZ)]]) :
    note(s.comparisonOnly?'비교용 선행 축력에 대한 배율입니다. 실제 하중조합의 좌굴계수로 사용할 수 없습니다.':
      '선택한 선행하중 조합 전체에 같은 배율을 곱합니다. 일부 하중을 고정한 채 나머지만 증가시키는 조건과 초기 결함은 포함하지 않습니다.',true);
  const pages = [heading + figure + header(1,'해석 조건',ref) + metadata + info +
    note('모드 형상은 부호가 반전되어도 같은 모드를 나타냅니다. 실제 하중에 의한 변위로 해석할 수 없습니다.') +
    warningNote(notes) + note(scope,true) + provenance(doc)];
  let no = warningTable(pages,modal?2:1,notes);
  if (!modal && s.timoshenkoConsistentCount > 0) {
    const r = s.shearReview;
    if (!notes.includes('TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED') || !r ||
        !(r.criticalShearRatio >= 0 && r.criticalShearRatio <= r.highestShearRatio && r.highestShearRatio < 1)) {
      throw new Error('EIGEN_PRELOAD_UNQUALIFIED');
    }
    pages[pages.length-1] += header(++no,'전단강성 검토','λP/(GAₛ)') + keyValues([
      ['지배 부재',r.memberId,r.plane==='local-y'?'국부 y축 처짐':'국부 z축 처짐'],
      ['기준 압축력 P',number(r.compression)+' kN','전단강성 GAₛ = '+number(r.shearRigidity)+' kN'],
      ['1차 비율',number(r.criticalShearRatio),'최소 양의 좌굴계수 λ = '+number(r.criticalLoadFactor)],
      ['최대 비율',number(r.highestShearRatio),'출력 모드 중 최대 λ = '+number(modes.at(-1).loadFactor)],
    ]) + note('두 비율이 1 미만이어도 부재 분할 수에 따른 좌굴계수의 수렴을 별도로 검토해야 합니다.');
  }
  if (modal) {
    appendTable(pages,++no,'고유주기와 진동수','질량 정규화',
      ['모드','주기 (s)','진동수 (Hz)','각진동수 (rad/s)','고유치 (1/s²)','평형 잔차'],
      modes.map(m=>[m.mode,m.period,m.frequencyHz,m.omega,m.eigenvalue,m.residual]),
      '잔차는 무질량 자유도의 평형 검토값입니다. — 기호는 해당 값이 없는 경우입니다.');
    appendTable(pages,++no,'모드별 유효질량 참여율','%',
      ['모드','X','Y','Z','누적 X','누적 Y','누적 Z'],
      modes.map(m=>[m.mode,...[m.massRatioX,m.massRatioY,m.massRatioZ,m.cumulativeX,m.cumulativeY,m.cumulativeZ].map(pct)]),
      '각 방향의 전체 질량에 대한 비율입니다. 질량이 없는 방향은 — 기호로 표시합니다. 필요한 모드 수와 누적 참여율을 검토하세요.');
  } else {
    appendTable(pages,++no,'모드별 좌굴하중계수',s.comparisonOnly?'비교용 축력':s.comboId,
      ['모드','하중계수','고유방정식 잔차','수렴'],
      modes.map(m=>[m.mode,m.loadFactor,m.residual,m.converged?'예':'아니요']),
      '선행 축력의 분포와 부호가 유지되는 경우의 양의 하중계수입니다. 이 값을 설계 안전율로 사용할 수 없습니다.');
  }
  appendTable(pages,++no,'절점 좌표',ref,['절점','X (m)','Y (m)','Z (m)'],
    shapes.map(n=>[n.nodeId,n.x,n.y,n.z]),'모드 형상을 표시한 절점의 원래 좌표입니다.');
  appendTable(pages,++no,'모드 형상',ref,['절점','Ux','Uy','Uz','Rx','Ry','Rz'],
    shapes.map(n=>[n.nodeId,n.ux,n.uy,n.uz,n.rx,n.ry,n.rz]),norm+' · '+units+'입니다.');
  return finish(title+' · '+source.caseId+' · 제'+mode+'모드',doc,pages);
}

export function elasticCaseReport(doc) {
  return eigenKinds.includes(doc?.kind) ? eigenElasticReport(doc) : staticElasticReport(doc);
}

export function elasticReportPage(document, {page=1}={}) {
  if (!document?.ok) return document;
  const report = elasticCaseReport(document);
  if (!Number.isSafeInteger(page) || page<1 || page>report.pages.length) return {ok:false,code:'INVALID_PAGE',designTransferAllowed:false};
  return { ok:true, source:document.source, documentHash:document.documentHash, title:report.title, template:report.template,
    page, pageCount:report.pages.length, html:report.pages[page-1], designTransferAllowed:false };
}

export function dynamicElasticReport(packet, project = '') {
  if (!packet?.ok || packet.concurrent !== false || packet.designTransferAllowed !== false ||
      !packet.binding?.analysisId || packet.source?.sourceId !== packet.binding.analysisId) {
    throw new Error('DYNAMIC_REPORT_REQUIRED');
  }
  const {summary:s, rows, page} = packet;
  const rsa = packet.kind === 'responseSpectrum', options = rsa ? s.spectrum : s.history;
  const title = rsa ? '응답스펙트럼해석 계산서' : '선형 시간이력해석 계산서';
  const warnings=[...new Set([...(packet.warnings || []),...(packet.modelWarnings || [])])];
  const fixedStep=!rsa && options.selectedStep!=null;
  const slice = (page.offset+1)+'–'+(page.offset+rows.length)+' / '+page.total+'행';
  const byMass = s.cases.map(c => [c.direction.toUpperCase(), c.totalMass, c.participatingMassRatio*100,
    ...(rsa ? [c.beforeBaseShear,c.scaleFactor] : [c.step,c.time]), c.baseShear]);
  const section = cover({
    title, badge:rsa ? s.method : s.method==='direct-newmark' ? '직접적분':'모드중첩',
    project:txt(project), key:'질량원', value:s.massSource,
    big:[['해석 모드',s.modeCount,'개'],['평형 상대 잔차',number(s.maxEquilibriumResidual),'']],
    sub:[['방향',s.directions.join(' · ').toUpperCase()],['검토 부재',s.memberCount],['검토 지점',s.supportCount],
      ['검토 절점',s.nodeCount],['응답 수',s.rowCount]],
  })+header(1,'해석 조건')+keyValues([
    ['해석 케이스',packet.source.caseId || '직접 입력',rsa ? s.method : options.integration==='direct'?'직접적분':'모드중첩'],
    ['감쇠비',number(options.dampingRatio*100)+' %',rsa?'스펙트럼':options.dampingType==='rayleigh'?'Rayleigh 감쇠':'모드 감쇠'],
    ...(s.memberCount ? [['부재 위치',s.stationRatio==null?'양단 중 절댓값 최대':'유효 I단 기준 '+number(s.stationRatio*100)+' %',
      s.stationRatio==null?'부재 내부 최대는 별도 검토':'유효길이에 대한 비율']] : []),
    ...(rsa ? [
      ['스펙트럼',options.pointCount+'개 지점','가속도 비율 × 배율'],
      ['가속도 배율',number(options.scale),'m/s²'],
    ] : [
      ['시간 간격',number(options.dt)+' s',options.sampleCount+'개 시점'],
      ['기록 길이',number(options.duration)+' s',txt(options.recordId || '직접 입력')],
      ['시점 선택',fixedStep?'제 '+options.selectedStep+'번 · '+number(options.selectedTime)+' s':'성분별 절댓값 최대',
        fixedStep?'첫 번째 표본은 0번':'기록된 시점 기준'],
      ['입력 가속도',options.accelerationUnit,'입력 배율 '+number(options.accelerationScale)],
    ]),
    ...(s.linkCount ? [['탄성 링크',s.linkCount+'개','링크 국부축 기준']] : []),
    ['출력 범위',slice,page.total===rows.length?'전체 응답':'지정 범위만 수록'],
  ])+header(2,'방향별 응답',rsa?'질량 t · 전단력 kN':'질량 t · 시간 s · 전단력 kN')+
    table(['방향','총 질량','참여율 (%)',...(rsa?['조정 전','보정계수']:['순번','시각']),'밑면전단력'],byMass)+
    note(rsa?'방향별 조합 결과는 각 성분의 크기입니다. 부호가 있는 동시 작용력으로 사용할 수 없습니다.':
      (fixedStep?'선택한 시점의 부호를 유지합니다. ':'응답별 지배 시점은 서로 다를 수 있습니다. ')+
      '절점 변위는 지반 기준 상대 변위이며 지점에 직접 지정한 질량의 관성력은 반력에 포함하지 않습니다.',true)+
    note('질량참여율 비교 기준 '+number(s.massRatioCriterion*100)+' % · 평형 검산은 '+
      (s.equilibriumBasis==='signed-unit-modes'?'부호가 있는 단위 모드별로 수행합니다.':'평가한 시점별로 수행합니다.'))+
    warningNote(warnings) + note(scope,true)+provenance(packet);
  const pages = [section];
  let no = warningTable(pages,2,warnings);
  if (rsa) {
    const spacing=options.modeSpacingReview;
    if (spacing) appendTable(pages,++no,'근접 모드 검토','SRSS · 방향별 최소 간격',
      ['방향','첫째 모드','둘째 모드','진동수 차이 (%)'],
      spacing.closest.map(p=>[p.direction.toUpperCase(),p.firstMode,p.secondMode,100*p.relativeGap]),
      '두 진동수의 차이를 낮은 쪽 진동수로 나눈 값입니다. '+number(100*spacing.frequencyGapLimit)+'% 이하는 비교를 권하는 알림입니다. 조합법은 입력한 SRSS를 유지합니다.');
    appendTable(pages,++no,'스펙트럼 입력','주기 s · 가속도 m/s²',['번호','주기 (s)','입력 Sa','Sa × 배율'],
      options.points.map((r,i)=>[i+1,r.period,r.sa,r.sa*options.scale]),'입력점 식별값 '+options.pointsHash);
    appendTable(pages,++no,'모드별 응답','보정 전 · 질량 t, 가속도 m/s², 힘 kN',
      ['방향','모드','주기 (s)','참여계수','유효질량','참여율 (%)','가속도','밑면전단력'],
      s.cases.flatMap(c=>c.modes.map(m=>[c.direction.toUpperCase(),m.id,m.period,m.gamma,c.totalMass*m.massRatio,
        m.massRatio*100,m.sa,m.baseShear])),
      '표의 모드별 밑면전단력은 유효질량과 스펙트럼 가속도의 곱입니다. 방향별로 모드 조합 후 보정합니다.');
    appendTable(pages,++no,'밑면전단력 보정','kN',['방향','보정 전','설정 최소값','적용 배율','보정 후'],
      s.cases.map(c=>[c.direction.toUpperCase(),c.beforeBaseShear,c.minimumBaseShear,c.scaleFactor,c.baseShear]),
      options.baseShearScalingEnabled?'입력한 방향별 최소 밑면전단력에 따라 보정했습니다.':'밑면전단력 보정이 꺼져 있습니다.');
  } else {
    const energy = options.energy;
    pages.push(header(++no,'지반운동과 수치 검산','시간 s · 가속도 m/s²')+keyValues([
      ['입력 기록',options.recordId || '직접 입력',options.sourceSampleCount+'개 표본'],
      ['입력 간격',number(options.inputDt)+' s','적분 간격 '+number(options.dt)+' s'],
      ['시점 변환',options.inputDt===options.dt?'원래 간격':'선형 보간','길이 '+number(options.duration)+' s'],
      ['가속도 환산',number(options.unitConversionFactor),'입력 배율 포함 '+number(options.totalAccelerationScale)],
      ['에너지 검산',energy.qualified?'통과':'확인 필요','최대 상대 오차 '+number(energy.maxRelativeError)],
      ['에너지 허용값',number(energy.tolerance),'요청값 '+number(energy.requestedTolerance)],
      ['밑면 반력',number(s.cases[0].baseReaction)+' kN','선택 또는 지배 시점의 부호 있는 합력'],
    ])+note('원본 기록 '+options.sourceRecordHash)+note('적분 입력 '+options.normalizedRecordHash)+
      note('에너지 검산은 '+(options.integration==='direct'?'축소 자유도':'모드별 좌표')+'에서 중점법으로 계산한 일을 기준으로 합니다.')+
      note('상세 파형을 재현하려면 원본 가속도와 입력 단위·간격을 함께 보관하세요.',true));
    appendTable(pages,++no,'고유주기','초',['모드','주기 (s)'],s.periods.map((v,i)=>[s.modes[i]||i+1,v]),
      options.integration==='direct'?'직접적분의 감쇠 설정과 질량참여율 점검에 이용한 모드입니다.':'모드중첩에 이용한 모드입니다.');
  }
  const peakPosition=s.memberCount>0 && s.stationRatio==null;
  const peakTime=!rsa && !fixedStep;
  const peakNote=peakPosition || peakTime
    ? ' 0에 가까우면 수치 오차로 최대값의 '+(peakTime ? peakPosition?'위치나 시점이':'시점이' : '위치가')+' 달라질 수 있습니다.'
    : '';
  appendTable(pages,++no,'응답 성분',slice,['방향','종류','대상','성분','위치 (m)','값','단위',rsa?'보정계수':'시각 (s)'],
    rows.map(r=>[r.direction.toUpperCase(),({support:'지점',member:'부재',node:'절점',link:'링크'})[r.entityType],r.entityId,
      r.component,r.position,r.value,r.unit,rsa?r.scaleFactor:r.time]),
    '부재·링크는 국부축, 절점·지점은 전역축 기준입니다. '+(rsa?'SRSS 및 CQC 값은 부호가 없는 크기입니다.':'값은 표시 시점의 부호를 유지합니다.')+
    peakNote);
  return finish(title,packet,pages);
}
