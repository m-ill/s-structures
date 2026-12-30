import {fmt,label,ratio,dim} from './designLabels.js';
import {deepTables,steelTables} from './designForceTables.js';

const count=s=>s.top+s.bottom+2*s.side;
const loc=w=>w?.at?.comboId??'—';
const strain=x=>fmt(x,8);
const groupState=g=>g.partialStep?'일부 개선':g.noGain?'목표값 동률':g.deferred?'한도':!g.conclusive?'최저 미확정':g.changed?'변경':
  g.initialEligible?'유지':'충족안 없음';
const key=s=>s.spec.kind==='column'&&s.spec.material==='rc';

export function columnTables(r){
  const c=r.columnReview;
  if(!c)return [];
  const desired=r.comparison?.chosen??r.settings.goal;
  const table=['기둥 단면·주근 수 탐색',c.scope==='fixed'?'고정 설계력 기준':'그룹별 골조 재해석',
    ['그룹','전체','상세 제외','전단 제외','휨 재사용','정밀','목표값 제외','보류','결과'],
    c.items.map(g=>[g.group,g.total,g.rejected,g.shearRejected,g.repeatRejected,g.checked,g.dominated,
      g.deferred+g.unavailable+g.unknown+g.frameBlocked,groupState(g)]),
    label(desired)+' 순으로 대조했습니다. 정밀은 P–M 조기 탈락을 포함합니다. 보류에는 정밀 검토 중 미판정도 포함됩니다. 휨 재사용은 같은 주근 배치로 띠 간격만 바뀐 후보에서 확인한 미달입니다. '+
    (c.scope==='fixed'?'선택한 목록과 입력 하중에서만 비교했습니다.':'다른 그룹은 해당 시점의 배치를 유지했습니다. 이후 재해석이나 전체 목록 비교로 최종안이 달라질 수 있습니다.')];
  const unknown=['더 낮은 목표값의 보류 후보','첫 사례 · ' +label(desired),
    ['그룹','후보 수','사유','조합','규격 mm','주근','첫 목표값'],
    c.items.flatMap(g=>(g.unknownReasons??[]).map(p=>[g.group,p.count,label(p.reason),p.comboId,dim(p.example),
      count(p.example)+'-D'+p.example.diameter,fmt(p.cost,6)])),
    '미달이 확인되지 않아도 검토가 끝나지 않은 후보는 채택하지 않습니다. 보류 후보가 있는 그룹은 목록 최저값을 확정하지 않습니다.'];
  const coverage=['기둥 탐색 범위와 추가 제한',c.previousStop?'앞 단계 · '+label(c.previousStop):'외부 설계력',
    ['그룹','자동 목록 축소','재해석','해석 실패','한도 보류','계산 보류','단면 미판정','골조 보류'],
    c.items.filter(g=>g.frames||g.failedFrames||g.hintsRemoved||!g.conclusive).map(g=>[g.group,
      g.hintsRemoved,g.frames,g.failedFrames,g.deferred,g.unavailable,g.unknown,g.frameBlocked]),
    '자동 목록 축소는 한도에 맞춰 제외한 자동 생성 조합 수입니다. 지정한 규격과 잠금은 그대로 유지합니다. 골조 보류는 다른 부재와 전체 변위, 목표값 등을 포함한 재비교에서 채택하지 못한 경우입니다.'];
  return [table,coverage,unknown].filter(t=>t[3].length);
}

function columnDetail(r,indices){
  const columns=indices.filter(i=>key(r.after.rows[i]));
  const a=columns.map(i=>[r.before.rows[i],r.after.rows[i]]);
  const policy=r.settings.columnStrain==='combined'?'압축 기둥 P–M 선택 · 조건부':'저압축 보수 적용';
  const layout=['기둥 주근 수와 철근량','상하 각 면에 모서리 포함',
    ['기둥','단면 mm 전 → 후','주근 수 전 → 후','상 / 하 / 측면당','호칭','철근비 %','철근 kg 전 → 후'],
    a.map(([before,after])=>{
      const x=before.spec,y=after.spec;
      const detail=after.checks.find(c=>c.id==='rc-reinforcement-ratio');
      return [after.id,dim(x)+' → '+dim(y),count(x)+' → '+count(y),[y.top,y.bottom,y.side].join(' / '),
        'D'+x.diameter+' → D'+y.diameter,fmt(detail?.providedRatio*100,3),
        fmt(before.quantities.rebarKg,2)+' → '+fmt(after.quantities.rebarKg,2)];
    }),'총 주근 수 = 상부 + 하부 + 2 × 측면 중간근. 보조띠, 철근 이음 및 손실을 제외한 추정량입니다. 주근별 횡지지 위치와 정착, 장주 및 골조 안정은 별도로 확인하세요.'];
  const overview=['최소 인장변형률 적용 범위',policy,
    ['기둥','단계','최대 Pu','0.1 fck Ag','경로','적용 / 미달','참고 / 전환','순축력','미산정'],
    a.flatMap(pair=>pair.map(({id,strainAudit:u},k)=>u?[id,k?'검토':'입력',fmt(u.maxPuKN,2),fmt(u.limitKN,2),
      u.combined?'P–M':'보수',u.required+' / '+u.failed,u.reference+' / '+u.formerFailures,u.axial,u.unresolved]:
      [id,k?'검토':'입력','—','—','미산정','—','—','—','—'])),
    'KDS 14 20 20 4.1.2(5) · 압축 Pu 단위 kN. 공칭과 안쪽 배치를 따로 셉니다. 전환은 저압축에서 종전 변형률 제한에 미달해 이번에 참고로 구분한 상태 수입니다. 내력 증가를 뜻하지 않습니다. '+
    'P–M 선택 시 입력안과 검토안 모두 압축 경계 이상인 조합이 있어야 합니다. 프로그램의 추가 조건이며 기준의 기둥 정의와 구분합니다. 순휨·인장은 제한을 유지합니다.',2];
  const lateral=['주근 횡지지 추가 확인','KDS 14 20 50 · 4.4.2(3)③',
    ['기둥','상 / 하 / 측면','상부 mm','하부 mm','측면 mm','최대 순거리 범위 mm','상세 확인 사유'],
    a.flatMap(([,row])=>{
      const u=row.columnLateral;
      if(!u)return [];
      const face=name=>u.faces.find(f=>f.face===name);
      const cells=['top','bottom','side'].map(face);
      return [[row.id,cells.map(f=>f?.bars??'—').join(' / '),...cells.map(f=>fmt(f?.clearMm,2)),
        fmt(u.maxClearLowerMm,2)+' – '+fmt(u.maxClearUpperMm,2),u.reasons.map(label).join(' · ')||'배근도 확인']];
    }),'모서리만 지지된 외곽 띠를 가정합니다. 면별 개수에는 양쪽 모서리를 포함합니다. 표의 순거리는 이웃한 두 지지근 사이이며 공차 ±2배의 범위도 병기합니다. 모서리 4근인 경우를 포함해 추가 확인 대상을 선별하며 보조띠와 내진 상세는 별도 설계합니다.'];
  return [layout,lateral,overview];
}

function strainTable(rows) {
  const lines=[];
  for(const row of rows){
    const u=row.strainAudit;
    if(!u)continue;
    for(const [title,w] of [['적용',u.governing],['참고',u.governingReference],['전환',u.governingFormer]]){
      if(!w)continue;
      const state=w.at.state==='inward'?'안쪽':'공칭';
      lines.push([row.id,title,loc(w),state,fmt(w.puKN,3),strain(w.tensionStrain),
        strain(w.minStrain),fmt(w.phi,5),ratio(w.forceRatio),label(w.reason)]);
    }
  }
  return ['최외단 순인장변형률 지배 위치','검토안 · KDS 14 20 20 / 10',
    ['부재','구분','조합','배치','Pu kN','εt 최소','εmin','φ','강도비','구분 근거'],lines,
    '프리스트레스를 가하지 않은 휨부재의 εmin은 fy ≤ 400 MPa일 때 0.004, 그 외 2fy/Es입니다. 인장지배 한계와 구분합니다. 참고행의 εmin은 대조용이며 전환은 참고행의 일부입니다. 다중 평형해의 εt 최솟값과 내력 지배해의 φ가 서로 다른 해에서 나올 수 있습니다.',
    1,[8,6,13,6,10,13,11,8,9,16]];
}

// The same structured tables drive the interactive detail view and print.
// The renderer of each surface owns escaping of all user-originating text.
export function designTables(r,index=null){
  const ids=index===null?r.after.rows.map((_,i)=>i):[index];
  const rows=ids.map(i=>r.after.rows[i]);
  const checks=rows.flatMap(row=>row.checks.map(c=>({row,c})));
  return [...columnDetail(r,ids),strainTable(rows),...deepTables(checks),...steelTables(checks)]
    .filter(t=>t[3].length);
}
