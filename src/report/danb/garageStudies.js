import {contents,n,pc,state,pg,pair} from './garageLayout.js';

const notes=r=>(r?.holds??[]).join(' · ')||'—';
const highLow=a=>a?.length===2?n(a[0],2)+' ~ '+n(a[1],2):'—';
const once=(a,key)=>[...new Map(a.map(q=>[q[key],q])).values()];
const force={positiveKNm:'정모멘트',negativeKNm:'부모멘트',shearKN:'전단'};
const value=x=>Number.isFinite(x)?x.toExponential(1):'—';
const support='모든 추가 대조는 원안 기준입니다. 주 해석·사용반력 합계·배근 후보·판정과 원표 검산 통계에 가산하지 않습니다.';
function spanPages(ctx,{spans:a,pins:p}){
  contents(ctx,14,'중심간 단순보와 골조의 적용 범위','원안 · 미채택 가정',
    ['형식','층','원표','대상','제외¹','산정 근거와 미확인 조건'],[13,8,9,8,11,51],
    a.map(s=>[s.detail,s.level,pg(s.page),s.count,
      s.excluded?[s.excluded.section,s.excluded.span,s.excluded.load,s.excluded.action].join('/'):'—',
      [s.basis,s.note,notes(s)].filter(Boolean).join(' ')]),
    support+' ¹ 제외는 단면 / 경간·폭 / 하중 / 해석 순입니다. 평면과 하중 구역이 맞는 배치만 함께 대조합니다.');
  contents(ctx,14,'단순보의 총단면 자중과 선하중','kN/m³ · kN/m² · kN/m',
    ['형식','b×h mm','L / B m','단위중량','고정 / 활','보 자중','고정 w','활 w','계수 w'],
    [13,14,12,10,12,9,10,10,10],a.filter(s=>s.loads).map(s=>{
      const z=s.loads;
      return [s.detail,s.widthMm+'×'+s.depthMm,pair(s.spanM,s.tributaryM),n(z.unitWeight,5),pair(z.deadKPa,z.liveKPa),
        n(z.bodyKNm,3),n(z.deadKNm,3),n(z.liveKNm,3),n(z.ultimateKNm,3)];
    }),'L은 중심간 경간, B는 전면 부담폭입니다. 비교용 선하중은 1.2(바닥 고정×B + 총단면 보 자중) + 1.6(활×B)입니다. 주 해석의 중복 체적과 개구부 공제는 유지합니다.');
  contents(ctx,14,'단순보 검산과 실제 골조 포락','kN·m · kN',
    ['형식','비교 항목','인쇄값','단순보','차이','현 중량¹','골조','위치','조합'],
    [11,18,9,11,9,10,10,13,9],a.flatMap(s=>(s.fields??[]).map(f=>[
      s.detail,f.label,n(f.printed,f.digits),n(f.computed,2),n(f.delta,3),n(f.project,2),n(f.frame,2),f.member,f.combo])),
    '단순보는 등분포 w의 정모멘트 3wL²/32, wL²/8과 전단 wL/2, wL/4를 대조합니다. 차이는 단순보 계산 − 원표입니다. ¹ 현 중량은 같은 가정에서 단위중량만 바꿉니다. 골조는 순경간 구간별 포락이며 설계면·경계 조건이 다릅니다.');
  contents(ctx,14,'비교 경간과 부모멘트','원표 · 골조',
    ['형식','원표 M−','골조 M−','일치 수¹','단위중량¹','경간별 대상 ID'],[13,12,12,11,13,39],
    a.map(s=>[s.detail,n(s.negativeKNm),n(s.frameNegativeKNm),s.matched+' / '+s.total,n(s.projectLoads?.unitWeight,4),(s.memberIds??[]).join(' · ')]),
    '¹ 일치 수는 단순보 가정의 인쇄 정밀도 대조만 집계합니다. 부모멘트와 처짐 및 동바리는 따로 확인해야 합니다. 오른쪽 단위중량은 원안의 kN/m³ 값입니다.');
  if(!p)return;
  contents(ctx,14,'양단 회전 조건을 바꾼 전체 골조 재해석','원안과 대안 · 비채택',
    ['근거','해제','기초 대조','제외','최대 잔차','판정과 한계'],[28,8,11,8,12,33],
    [[p.source,p.rows.length,p.compared,p.missing?.length,value(p.residual),notes(p)]],
    '표시한 보의 완성 단계 강축 단부 회전만 동시에 풀어 같은 하중으로 재해석합니다. 잔차는 전체 단계의 상대 평형 잔차입니다. 기초 대조에는 강체 분배로 최대 사용반력을 구할 수 있는 곳만 포함합니다.');
  contents(ctx,14,'회전 해제 전후의 검토면 포락','kN·m · kN',
    ['위치','형식','순경간 m','원 M+','대안 M+','원 M−','대안 M−','원 V','대안 V'],[14,12,10,12,12,10,10,10,10],
    p.rows.map(x=>[x.id,x.detail,n(x.clearM,3),...Object.keys(force).flatMap(k=>[n(x.before[k],2),n(x.after[k],2)])]),
    '각 구간의 양·음 모멘트와 전단력 절댓값 최대입니다. 해제한 위치와 검토면은 서로 다를 수 있습니다. 각 극값은 동시에 작용하는 하중 세트로 쓸 수 없습니다.');
  const distribution=ctx.result.studies.distribution??[];
  contents(ctx,14,'회전 해제안의 단순보 검산','시공 별도 · 원안 하중',
    ['형식','대조 수','최대 차이¹','범위와 미확인 사항'],[15,10,16,59],
    distribution.map(r=>[r.detail,r.rows.length,value(r.maxError),notes(r)]),
    '¹ 강도 조합의 양단 반력(kN) 및 구간 모멘트(kN·m)·전단(kN)과 각각 같은 단위로 계산한 독립식의 절대차 중 최댓값입니다. 원표와의 차이는 다음 표에서 구분합니다.');
  contents(ctx,14,'전면적 하중과 순경간 자중의 분리','m · kN/m · kN',
    ['위치','축간 L','순경간 c','단부 a','판 q','보 u','반력 R','골조 i','골조 j'],
    [16,9,10,9,12,11,11,11,11],
    distribution.flatMap(s=>s.rows.map(r=>[r.id,n(r.spanM,3),n(r.clearM,3),n(r.faceM,3),
      n(r.panelKNm,3),n(r.bodyKNm,3),n(r.reactionKN,3),...r.reactions.map(z=>n(z,3))])),
    '계수한 바닥 하중 q는 중심간 전 구간, 중복을 공제한 보 자중 u는 순경간 c에만 작용합니다. 좌우 대칭을 확인한 후 R = (qL + uc) / 2로 독립 검산합니다.');
  contents(ctx,14,'강도 조합의 원표 차이 분해','회전 자유 가정 · kN·m, kN',
    ['위치','항목','인쇄','표시차','하중차','위치차','수치차','해제안','총 차이'],
    [14,17,9,9,10,10,11,10,10],
    distribution.flatMap(s=>s.rows.flatMap(r=>r.fields.map(q=>[r.id,q.label,n(q.printed),n(q.grossDelta,3),
      n(q.weightDelta,3),n(q.locationDelta,3),value(q.frameDelta),n(q.pinned,3),n(q.delta,3)]))),
    '인쇄 → 가정한 총단면 등분포식 → 순자중과 실제 판 하중 → 기둥면과 순경간 검토 위치 → 회전 해제 골조의 순서로 바꿉니다. 총 차이는 해제안 − 인쇄값입니다. 수치차가 작아도 설계 경계조건은 미확정입니다.');
  const impacts=[...Object.entries(p.adjacent??{}).flatMap(([k,rows])=>rows.map(x=>['대상 밖 보',force[k],x])),
    ...(p.piles??[]).map(x=>['기초','최대 사용반력',x])];
  contents(ctx,14,'회전 해제에 따른 주변 부재력과 말뚝 반력 변화','최대 변화 5곳씩',
    ['구분','항목','위치','원안','대안','변화'],[18,20,17,15,15,15],
    impacts.map(([kind,title,x])=>[kind,title,x.id,n(x.from,2),n(x.to,2),n(x.delta,2)]),
    '모멘트는 kN·m, 전단력과 본당 사용반력은 kN입니다. 변화는 대안 − 원안입니다. 최대 반력의 말뚝 순번은 달라질 수 있습니다. 지점·접합부 조건 확인과 전 항목 재검토가 필요합니다.');
}
function strandPages(ctx,{strands:a}) {
  const entries=once(a,'detail');
  contents(ctx,14,'계산 상세와 강연선 배치가 다른 형식','원안 · 제작 확인 전',
    ['형식','계산','상세','도면 가닥수 × 높이 mm','도면 근거','확인 사항'],[13,8,8,18,25,28],
    entries.map(s=>{
      const q=ctx.g.strandStudies.find(x=>x.id===s.detail);
      const groups=(Array.isArray(q?.strands)?q.strands:[]).filter(t=>Number.isFinite(t?.count)&&Number.isFinite(t?.yMm)).map(t=>t.count+' × '+n(t.yMm)).join(' / ');
      return [s.detail,pg(s.page),pg(s.schedulePage),groups||'—',s.source,notes(s)];
    }),support+' 강선 높이는 제작 단면 하단 기준입니다. 수량 변경은 가닥당 긴장률·손실 가정만 유지한 별도 계산입니다.');
  contents(ctx,14,'강연선 배치별 긴장력과 전달길이','mm · kN',
    ['형식','입력','수량','지름','중심','긴장','도입','유효','전달길이'],[17,11,8,8,10,12,12,12,10],
    entries.flatMap(s=>[['계산',s.base],['도면',s.study]].map(([name,d])=>
      [s.detail,name,d?.count,n(d?.diameterMm,1),n(d?.bottomY,2),n(d?.pj),n(d?.pi),n(d?.pe),n(d?.transfer)])),
    '긴장·도입·유효는 해당 단면의 강선 전체 힘입니다. 정착구·피복·간섭·전달 구간, 제작 승인 도면과 시공 순서를 따로 확인합니다.');
  const rows=a.flatMap(s=>[['계산',s.base],['도면',s.study]].map(([name,d])=>[s,name,d]));
  contents(ctx,14,'강연선 배치별 시공·완성 강도','kN·m · kN',
    ['위치','입력','시공 M+','완성 M+','완성 M−','시공 V','완성 V','상태','NG 항목'],
    [15,8,11,11,10,10,10,9,16],rows.map(([s,name,d])=>[s.id,name,n(d?.erectionPositiveKNm),n(d?.positiveKNm),
      n(d?.negativeKNm),n(d?.erectionShearKN),n(d?.shearKN),state[d?.status??'NOT_CHECKED'],d?.ng?.join(' · ')||'—']),
    '기존 골조의 단계별 부재력과 강성을 유지한 단면 민감도입니다. 대안의 NG와 확인 항목은 주 판정에 더하지 않습니다. 누락된 상태는 미검토입니다.');
  contents(ctx,14,'강연선 배치별 연단응력','MPa · 압축 +',
    ['위치','입력','도입','시공 PC','사용 PC','덧침 상단 증분','전달 여유 mm'],
    [15,8,15,16,16,17,13],rows.map(([s,name,d])=>[s.id,name,highLow(d?.initialMPa),
      highLow(d?.erectionMPa),highLow(d?.serviceMPa),highLow(d?.castTopMPa),n(d?.transferMarginMm)]),
    '도입은 전달점과 중앙, 시공·사용은 1/4, 1/2, 3/4 위치 PC 상·하연의 최솟값과 최댓값입니다. 덧침 상연은 합성 후 증분입니다. 전 구간 응력 포락과 사용성 및 설계 변경 승인에는 별도 검토가 필요합니다.');
  contents(ctx,14,'강연선 대조의 전제와 제외 사유','위치별 보류',
    ['위치','형식','상태','적용·제외 조건'],[16,15,10,59],a.filter(s=>!s.study||s.changesCount||s.status==='NG').map(s=>
      [s.id,s.detail,state[s.status],notes(s)]),'도면 표기와 수량이 충돌하면 상세와 제작 검토가 끝날 때까지 채택하지 않습니다.');
}

function boundaryPages(ctx,s){
  const a=s.variants??[],rows=a.filter(x=>x.positions?.length),title=(s.id||'경계')+' · '+pg(s.page);
  if(!a.length) {
    contents(ctx,14,'경계 대조 보류',title,['대상','확인 사항'],[20,80],[[s.id,notes(s)]]);
    return;
  }
  contents(ctx,14,'원표 지점에 대한 경계·하중 가정',title,
    ['대안','가정','직접 하중','경계와 외곽'],[12,26,30,32],
    a.map(r=>[r.id,r.label,r.source,[r.outlineSource,r.boundarySource,!r.positions&&notes(r)].filter(Boolean).join(' · ')||'기본 외곽 및 자유단']),
    (s.source??'근거 확인')+' '+support+' 경계점은 지지 가정입니다. 실제 말뚝 수량 및 인접 구조 범위에 합산하지 않습니다.');
  contents(ctx,14,'기초 경계 대안별 하중과 평형',title+' · kN',
    ['대안','면적 m²','골조','자중','직접','합계','원표점 반력','경계 반력','평형 잔차'],
    [10,11,11,11,11,11,12,11,12],rows.map(r=>[r.id,n(r.area,2),n(r.frameN),n(r.weight),n(r.directN),n(r.total),n(r.pileN),n(r.edgeN),value(r.equilibrium)]),
    '원표점 반력은 원표의 지점 배치로 현재 골조를 계산한 합계입니다. 기초 자중과 직접하중은 가정마다 한 번씩 반영합니다. 인접 동 범위가 겹치는 확장 외곽은 검산용입니다.');
  contents(ctx,14,'기초 경계 대안과 원표의 위치별 차이',title+' · D+L',
    ['대안','지점','경계점','점당 k','원표 합','평균차¹','유효 수','중앙값²','격자차'],
    [12,9,9,13,12,12,10,12,11],rows.map(r=>[r.id,r.points,r.edgePoints,n(r.k,0),n(r.observedN),
      n(r.meanAbs,2),r.relativeCount,pc(r.medianRelative,2),n(r.meshChange,2)]),
    '¹ 위치별 절대차 평균(kN). ² 인쇄값이 0이 아닌 지점의 절대 차이율 중앙값. 격자차는 세분망과 기본망의 반력 최대차(kN)입니다. 점당 강성(kN/m)이 같아도 경계점 수가 바뀌면 총강성이 달라집니다. 차이만으로 경계조건을 정할 수 없습니다.');
  const positions=new Map();
  for(const r of rows)for(const p of r.positions){
    const id=[p.x,p.y,p.printed].join('/');
    if(!positions.has(id))positions.set(id,{...p,list:[]});
    positions.get(id).list.push({id:r.id,value:p.computed});
  }
  contents(ctx,14,'같은 원표 지점에서의 대안별 범위',title+' · mm · kN',
    ['X','Y','인쇄','대안 수','최소','해당 안','최대','해당 안'],[15,15,12,10,13,11,13,11],
    [...positions.values()].map(p=>{
      const list=p.list.sort((a,b)=>a.value-b.value),lo=list[0],hi=list.at(-1);
      return [n(p.x),n(p.y),n(p.printed),list.length,n(lo.value,2),lo.id,n(hi.value,2),hi.id];
    }),'개별 위치별 범위입니다. 여러 대안의 극값을 합쳐 하나의 동시 반력으로 사용할 수 없습니다. 지점의 도면 개정과 강성·주변 구조 연속조건을 확인해야 합니다.');
}

export function diagnosticPages(ctx){
  const s=ctx.result.studies;
  if(!s||!(s.spans.length||s.pins||s.strands.length||s.boundary.length))return;
  ctx.start('원안 추가 대조 · 미채택');
  ctx.stack={};
  spanPages(ctx,s);
  ctx.stack={};
  strandPages(ctx,s);
  for(const t of s.boundary){ctx.stack={};boundaryPages(ctx,t);}
  delete ctx.stack;
}
