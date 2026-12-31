export const terms={
 'rc-deep-shear':'깊은 보 전단','rc-deep-lateral-stability':'깊은 보 횡안정','rc-deep-web-anchorage':'깊은 보 복부근 정착',
 'steel-axial':'강재 축력','steel-flexure-z':'휨 Mz','steel-flexure-y':'휨 My','steel-shear-y':'전단 Vy','steel-shear-z':'전단 Vz',
 'steel-interaction':'축력·휨 조합','steel-ltb-mcr':'탄성 횡비틀림 좌굴','steel-slenderness':'세장비',
 'steel-torsion':'비틀림','steel-torsion-combined':'비틀림 조합','steel-torsion-strength':'비틀림 강도','steel-torsion-strength-combined':'비틀림 강도 조합',
 'steel-torsion-yield':'비틀림 항복','steel-torsion-shear':'비틀림 전단','steel-torsion-buckling':'비틀림 좌굴',
 'steel-torsion-boundary':'비틀림 경계','steel-torsion-stability':'비틀림 안정','steel-torsion-fabrication':'제작법','steel-torsion-interval':'검토 구간',
 'joint-other-materials':'강재·이종 재료 접합',
 'rc-section-strength':'축력과 2축 휨','rc-shear-y':'전단 Vy','rc-shear-z':'전단 Vz','rc-torsion':'비틀림','rc-stability':'장주·2차 효과','rc-spacing':'철근 간격','rc-cover':'피복','rc-reinforcement-ratio':'최소·최대 철근','rc-confinement':'횡구속과 면 철근','rc-anchorage':'정착·재료 길이','rc-splices':'이음','rc-deflection':'처짐','rc-serviceability':'사용성','rc-code-compliance':'부재 종합',
 'joint-equilibrium':'절점 평형','joint-probable-forces':'보 예상 철근력','joint-shear':'접합부 전단','joint-confinement':'접합부 횡구속','joint-hoop-detail':'후프 상세','joint-bar-congestion':'철근 간섭','joint-member-strength-ratio':'기둥·보 강도비','joint-anchorage':'접합부 정착','joint-stiffness':'접합부 강성',
 'foundation-bearing':'지지력','foundation-ground-review':'독립 지반 검토','foundation-sliding':'활동','foundation-overturning':'합력 위치','foundation-flexure':'기초 휨','foundation-one-way-shear':'일방향 전단','foundation-punching':'뚫림전단·연장','foundation-reinforcement':'최소 철근','foundation-spacing':'철근 간격','foundation-depth':'유효깊이','foundation-distribution':'철근 배분','foundation-anchorage':'기초 정착','foundation-column-transfer':'기둥 접합면 전달','foundation-settlement':'침하','foundation-differential-settlement':'부등침하','foundation-plan-clearance':'기초 사이 간격','foundation-code-compliance':'기초 종합','foundation-footprint-fit':'기초 외곽','steel-detail-review':'강구조 연결 상세','material-test-evidence':'재료 근거'
};
export const display={'NG':'NG','OK':'충족','N_A':'비해당','NOT_CHECKED':'미검토','WARN':'주의','FAILED':'오류'};
export const fmt=(v,n=2)=>Number.isFinite(v)?(Math.abs(v)<.5*10**(-n)?0:v).toFixed(n):'—';

export const methods={off:'1차 탄성',direct:'직접 2차',kds:'유효강성 직접 2차 · 분할 수렴'};
export const purposes={strength:'강도',service:'사용'};
export const groups={concrete:'RC 부재',connection:'접합부',foundation:'기초',steel:'강재',materials:'재료'};
export const strategies={review:'원안 검토',manual:'설계자 지정 변경',repair:'자동 보완',economy:'물량 최적화',seed:'초기 단면·배근 선정'};
export const kinds={member:'부재',connection:'접합부',foundation:'기초',splice:'이음',anchorage:'정착'};
export const decisions={LOAD_REVIEW:'하중 변경 별도 검토',PARTIAL_IMPROVEMENT:'변경 후 불충족 잔여',
 REVIEW_WITH_OPEN_ITEMS:'변경안 검토 중 · 확인 항목 잔여',REVIEWED:'검토용 원안',NO_CANDIDATE:'적용할 후보 없음',HOLD_REGRESSION:'불리한 변화로 채택 보류',
 HOLD_METHOD:'검토법 확인 전 채택 보류',HOLD_INPUT:'조건 재확인 필요',NO_VERIFIED_GAIN:'개선 확인 전',REVIEW_CANDIDATE:'변경안 검토 가능'};
export const reasons={
 JOINT_HOOP_AREA_INSUFFICIENT:'횡구속 후프 단면적 부족',JOINT_TRANSVERSE_LONGITUDINAL_COLLISION:'횡보강근과 주근 간섭',
 SPECIAL_FRAME_BEAM_MINIMUM_FACE_STEEL:'보 상·하부 최소 철근량 부족',
 DEEP_STABILITY_AND_DETAIL:'깊은 보의 횡안정·정착 및 상세 확인 필요',
 DEEP_FLEXURAL_PATH_REVIEW:'순경간 조건에 따라 휨의 비선형 변형률 또는 스트럿·타이 하중 경로 확인 필요',
 DEEP_POINT_ZONE_REVIEW:'지지부 근처 집중하중의 작용면과 국부 전달 경로 확인 필요',
 KDS_SHEAR_CLEAR_LENGTH_REQUIRED:'순경간과 양단 지지면 위치 확인 필요',
 PROJECT_DEEP_BOUNDARY_CONFLICT:'입력한 순경간과 지지면 위치 불일치',
 DESIGN_ASSUMPTIONS_CHANGED:'이전 검토 이후 부재 형상 변경. 순경간과 하중 근거 확인 필요',
 DEEP_MEMBER_REQUIRES_SEPARATE_RULE:'깊은 보는 일반 보 전단과 별도 검토',
 STEEL_TORSION_INPUT_REQUIRED:'뒤틀림·제작법 등 비틀림 조건 입력 필요',STEEL_CAPACITY_REQUIRED:'강재 내력 근거 확인',
 STEEL_TORSION_OTHER_SECTION:'다른 단면의 검토 항목',STEEL_NO_TORSION_DEMAND:'비틀림 수요 없음',
 STEEL_TORSION_REVIEW_NOT_TRIGGERED:'해당 비틀림 추가 검토 조건 없음',STEEL_PURE_TORQUE:'순수 비틀림',
 JOINT_OTHER_MATERIALS_REQUIRED:'강재·이종 재료 접합부의 연결 상세와 내력 확인 필요',
 REQUIRED_KDS_CHECKS_INCOMPLETE:'개별 항목과 적용 조항 확인 필요',
 REQUIRED_KDS_CHECK_FAILED:'하위 항목의 불충족 검토 필요',
 DIRECT_MOMENT_AMPLIFICATION_LIMIT_EXCEEDED:'동일 위치 2차 모멘트 비교 초과 · 적용 범위 확인',
 DIRECT_LOCAL_STABILITY_SEPARATION_REQUIRED:'국부 안정성 분리 확인 필요',
 MATCHING_FRAME_SERVICE_SOURCES_REQUIRED:'동일 강성 조건의 사용조합과 기준조합 확인',
 BRACED_COLUMN_CLASSIFICATION_AND_REFERENCE_REQUIRED:'기둥의 횡구속 분류와 근거 필요',
 INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED:'독립 지반 검토서 필요',
 GEOTECHNICAL_SETTLEMENT_REVIEW_PENDING:'침하 산정법과 지층 상수 확인',
 DIFFERENTIAL_METHOD_REVIEW_PENDING:'인접 기초 부등침하 검토법 확인',
 CHECK_CRITERION_NOT_SATISFIED:'검토 조건 미충족',
 CHECK_REQUIRES_STRENGTH_COMBINATION:'강도조합 대상',CHECK_REQUIRES_SERVICE_COMBINATION:'사용조합 대상',
 COMBINATION_PURPOSE_REQUIRED:'하중조합의 용도 구분 필요',
 MISSING_CONNECTION_DETAILS:'접합부 상세 입력 필요',MISSING_FOUNDATION_GEOMETRY:'기초 치수와 지반 입력 필요',
 PROJECT_PROFILE_REQUIRED:'하중·기준 검토 범위 지정 필요',PROFILE_LOAD_REVIEW_STALE:'하중 변경 후 설계 범위 재확인',
 PROJECT_PURPOSE_REQUIRED:'강도·사용조합과 용도 확인',PROJECT_ADDITIONAL_CASES:'별도 해석 케이스 확인',
 PROJECT_NODE_REVIEW:'구속·연결 절점의 평형 대조 필요',PROJECT_LOAD_REVIEW:'일부 하중은 합력의 별도 대조 필요',
 STEEL_CONNECTION_DETAIL_REVIEW:'강재 부재·접합 상세 별도 검토',
 JOINT_LONGITUDINAL_BAR_CLEARANCE_NOT_SATISFIED:'접합부 주근 순간격 부족',
 FOOTING_MINIMUM_STEEL_AREA_INSUFFICIENT:'기초 최소 철근량 부족',
 NO_COMPRESSION_DEMAND:'압축력 없음',EXPLICIT_NO_LAP_DECLARATION:'겹침이음 없음',
 TORSION_NEGLECTED_BY_KDS_THRESHOLD:'비틀림 생략 한계 내',
 'COMPRESSION_RESULTANT_POSITION_ONLY; CODE_STABILITY_FACTORS_PENDING':'합력 위치 검토 · 안정계수 확인 필요'
};
export const label=(map,k)=>Object.hasOwn(map,k)?map[k]:String(k??'—');
export const explain=r=>r.message||label(reasons,r.reason??r.code);
export const fmtRatio=r=>Number.isFinite(r)?fmt(r,3):'—';
export const mm=v=>Number.isFinite(v)?String(Number((v*1000).toFixed(2))):'—';
export const expression=c=>Object.entries(c.factors).filter(([,v])=>v!==0).map(([k,v],i)=>
 (v<0?' − ':i?' + ':'')+(Math.abs(v)===1?'':Math.abs(v)+'·')+k).join('').trim();
export const area=m=>m?.bars?.reduce((a,b)=>a+b.area*1e6,0);
export const mark=r=>r?(r.status==='OK'&&r.incomplete?'일부 미검토':label(display,r.status)+(r.methodReviewRequired?' *':'')):'—';
export function bars(region){
 const groups=new Map();
 for(const b of region?.bars||[]){
  const key=b.designation||('Ø'+mm(b.diameter));
  groups.set(key,(groups.get(key)||0)+1);
 }
 return [...groups].map(([k,n])=>n+'-'+k).join(' + ')||'미입력';
}
export function detailText(kind,t){
 if(kind==='member'){
  const B=t.B??t.b,H=t.H??t.h;
  const count=t.yCount?'면 '+t.yCount+' / '+t.zCount:t.topCount?'상 '+t.topCount+' · 하 '+t.bottomCount:
   t.top?'상 '+t.top+' · 하 '+t.bottom:'';
  const dia=t.barSize??t.diameter;
  return [B&&H?B+'×'+H:t.sectionId,count,dia?'D'+dia:'',t.sideBarSize?'측 D'+t.sideBarSize:''].filter(Boolean).join(' · ');
 }
 const pair=(x,y)=>[x,y].map(mm).join('×');
 if(kind==='foundation')return '기둥 '+pair(t.columnWidth,t.columnDepth)+' · 상 '+[t.topSpacingB,t.topSpacingL].join('/')+' · 하 '+[t.bottomSpacingB,t.bottomSpacingL].join('/');
 if(kind==='connection')return pair(t.jointWidth,t.jointDepth)+' · v'+t.version;
 if(kind==='anchorage')return ['시단 '+mm(t.startExtension),'종단 '+mm(t.endExtension),'v'+t.version].join(' · ');
 return 'v'+t.version;
}
