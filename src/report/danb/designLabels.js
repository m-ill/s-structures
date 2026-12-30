import {designReason} from './designReasons.js';
export const label=(id)=>({
  CATALOG_PITCH_CONFLICT:'후보 범위에서 최소·최대 간격 충돌',CRACK_SPACING_NONPOSITIVE_LIMIT:'균열 간격 상한 0 이하',
  FLEXURAL_BAR_SPACING_EXCEEDED:'보 주근 간격 상한 초과',BEAM_SKIN_SPACING_EXCEEDED:'표피철근 간격 상한 초과',
  BEAM_SKIN_HALF_DEPTH_COVERAGE_REQUIRED:'양쪽 반높이 추가근 필요',BEAM_SKIN_POSITION_RESERVE:'측면근 위치 여유 부족',
  'rc-crack':'보 주근 균열 제어 간격',BEAM_CRACK_SPACING_NOT_SELECTED:'보 균열 제어 간격 별도',
  'rc-skin':'표피 철근',BEAM_SKIN_SPACING_REVIEW_REQUIRED:'표피 철근의 간격·응력 확인 필요',
  BEAM_SKIN_REINFORCEMENT_REQUIRED:'표피 철근 배치 필요',
  'rc-cover':'피복','rc-spacing':'철근 순간격','rc-ties':'외곽 띠 지름·간격','rc-axial-bound':'휨 동시 축력 상한비','rc-bend':'모서리 굽힘',
  'rc-reinforcement-ratio':'주근량·최소휨','rc-section-strength':'축력·양축 휨','rc-shear-y':'전단 Y',
  'rc-shear-z':'전단 Z','rc-torsion':'비틀림 한계','rc-beam-end-spacing':'보 단부 간격',
  'steel-axial':'축력','steel-flexure-z':'강축 휨','steel-flexure-y':'약축 휨','steel-shear-y':'전단 Y',
  'steel-shear-z':'전단 Z','steel-ltb-mcr':'탄성 횡좌굴','steel-interaction':'축력·휨 조합',
  'steel-slenderness':'세장비','steel-torsion':'강재 비틀림','steel-service':'사용 조합',
  'service-chord':'상대변위','service-support':'구간 지점 확인',movement:'최대변위',reserve:'목표 강도비',catalog:'후보 규격',group:'그룹 통일',
  NG:'불충족',NOT_CHECKED:'확인 필요',OK:'충족',N_A:'해당 없음',
  EVALUATED:'현황 검토',LOCKED:'잠금 유지',NO_LOCAL_GAIN:'현재 수요에서 추가 개선 없음',
  NO_GLOBAL_GAIN:'재검토 후 변경 보류',REPEATED_LAYOUT:'동일안 재방문',ITERATION_LIMIT:'반복 한도',
  CATALOG_NEARBY:'주변 후보 비교',CATALOG_COMPLETE:'지정 후보 전수 비교',CATALOG_UNRESOLVED:'지정 후보 중 충족안 없음',
  CATALOG_INCONCLUSIVE:'미검토 후보 있음',CATALOG_PARTIAL:'후보 계산 일부 보류',CATALOG_BUDGET:'추가 전수 비교 한도',
  SEARCH_LIMIT:'정밀검토 한도',PROPOSED:'후보 선정',NO_CANDIDATES:'후보 없음',
  BETTER_ALTERNATIVE:'다른 대안 우선',WEIGHT_NOT_REDUCED:'자중 감소 없음',
  DESIGN_COMPARISON_SCOPE:'골조의 단면 또는 배근 변경을 선택하세요.',
  PARTIAL:'일부 개선',RESOLVED:'범위 내 해소',LOWER_OBJECTIVE:'목표값 감소',
  NEW_PROBLEM:'새 문제 발생',WORSE_PROBLEM:'기존 문제 악화',NO_GAIN:'개선 없음',
  balanced:'물량 균형',cost:'입력 단가',steel:'강재·철근 중량',concrete:'콘크리트 체적',
  both:'단면·배근',section:'단면',reinforcement:'배근',evaluate:'입력 검토',
  native:'내장 자중 유지',add:'자중 추가',delta:'기준 하중에 차분',linear:'1차 탄성',direct:'직접 2차',
  fixed:'외부 설계력 고정',strength:'강도',service:'사용',point:'지점값',left:'좌',right:'우',
  beam:'보',column:'기둥',provided:'저장값',generated:'가정 배근',independent:'기존 상세와 별도 가정',schedule:'입력표',
  FIXED_ACTIONS:'제공한 위치의 설계력 고정',SUPERIMPOSED_DEAD_LOAD_REVIEW:'고정하중과 자중의 중복 확인',
  MANUAL_DEAD_LOAD_BASIS:'원래 고정하중에 자중 포함 가정',MASS_DEPENDENT_ACTIONS_FIXED:'질량 의존 횡하중 재산정 필요',
  SERVICE_COMBINATION_MISSING:'사용 조합 없음',MEMBER_WITHOUT_STRENGTH_RESPONSE:'강도 응답 0인 부재 확인',
  NON_DESIGN_MEMBERS_RETAINED:'비대상 부재 해석에 유지',LINKED_DETAIL_REVIEW:'기존 상세 연결 검토 필요',
  MINIMUM_TENSION_STRAIN_NOT_SATISFIED:'최소 인장변형률 미달',MAIN_BAR_INSIDE_TIE_BEND:'외곽철근 굽힘 간섭',
  CLEAR_SPACING_OR_AGGREGATE_LIMIT:'순간격·골재 한계',DEEP_MEMBER_REQUIRES_SEPARATE_RULE:'깊은 부재 검토 필요',
  INTERIOR_SHEAR_LEG_LAYOUT_REQUIRED:'내부 전단철근 상세 필요',TORSION_SHEAR_INTERACTION_REQUIRED:'전단·비틀림 조합검토 필요',
  BEAM_SKIN_REINFORCEMENT_REQUIRED:'표피철근 입력 필요',BEAM_SKIN_SPACING_REVIEW_REQUIRED:'표피철근 간격 확인',
  TIE_BEND_REGION_TOO_SMALL:'띠 굽힘 공간 부족',MINIMUM_FLEXURAL_STRENGTH:'최소 휨강도 미달',
  TORSION_REINFORCEMENT_DESIGN_REQUIRED:'비틀림 보강 검토 필요',TIE_SPACING_TOO_LARGE:'횡철근 간격 초과',
  SHEAR_REINFORCEMENT_SPACING_EXCEEDED:'전단근 간격 초과',MINIMUM_COVER_NOT_SATISFIED:'피복 부족',
  MINIMUM_SHEAR_REINFORCEMENT_NOT_SATISFIED:'최소 전단근 부족',SHEAR_CAPACITY_EXCEEDED:'전단내력 미달',
  SECTION_CAPACITY_EXCEEDED:'단면 강도 미달',GROUP_NOT_UNIFORM:'묶음 내 규격 차이',OUTSIDE_CATALOG:'지정 규격 밖',
  SUPPLIED_CUTS_ONLY:'제공 절단면 기준',FRAME_REANALYSIS_REQUIRED:'전체 재해석 필요',
  INTERMEDIATE_RESTRAINT_REVIEW:'중간 부분구속·탄성지점 검토 필요',
  DEFLECTION_LIMIT_NOT_SET:'상대변위 제약 미설정',MOVEMENT_LIMIT_NOT_SET:'전체 변위 제약 미설정',
  RC_STABILITY_AND_LONG_TERM:'장주·장기 검토 별도',ANCHORAGE_JOINTS_AND_FOUNDATIONS:'정착·접합부·기초 별도',
  STEEL_ALLOWABLE_PRELIMINARY:'강재 허용응력 예비 비교',BEAM_END_PITCH_NOT_SELECTED:'단부 간격 제약 미선택',
  BEAM_END_SPACING_EXCEEDED:'단부 후프 간격 초과',STEEL_TORSION_REVIEW:'비틀림 검토 필요',
}[id]??designReason(id)??id??'—');
export const dim=s=>s.material==='steel'?s.sectionId:s.b+' × '+s.h;
export const bars=s=>s.material==='steel'?s.shape+' · '+s.tw+'/'+s.tf:
  'D'+s.diameter+' · '+s.top+'/'+s.bottom+(s.side?' + '+s.side+'×2':'');
export const ties=s=>s.material==='steel'?'—':(s.legs??2)+'-D'+s.tie+' @'+s.spacing;
export const fmt=(x,n=3)=>Number.isFinite(x)?String(+x.toFixed(n)):'—';
export const ratio=x=>Number.isFinite(x)&&x>1&&x<1.00005?'>1.0000':fmt(x,4);
export const scopeLine=r=>r.mode==='fixed'?'제공한 강도 설계력과 위치만 비교했습니다. 변경 후 자중·강성·변위는 원 모델에서 다시 계산해야 합니다.':
  '선택한 정적 조합의 전단면 탄성해석입니다. 변경안에서 강성·자중을 갱신하고 최종 배치를 원 모델에서 다시 계산했습니다.'+
  (r.settings.refineNearby&&!r.catalogReview?' 주변 비교는 사용성 설정, 제외 부재와 가변 그룹 수를 확인해야 하므로 생략했습니다.':'');

export const serviceReference=basis=>({
  'gravity-chord':'수직 · 양단 현','gravity-support':'수직 · 연결단',
  'horizontal-support':'수평 · 연결단','horizontal-chord':'수평 · 양단 현',
  'horizontal-mixed':'수평 · 축별 구속','gravity-envelope':'수직 · 보수 포락',
  'horizontal-envelope':'수평 · 보수 포락'
}[basis]??'별도 확인');

export function catalogTable(r) {
  const v=r.catalogReview;
  if(!v)return null;
  const domain=v.scope==='nearby'?'허용 규격 중 일부만 비교했습니다. ':'';
  const outcome=r.stop==='CATALOG_BUDGET'?'추가 전수 비교의 해석량 한도를 넘어 반복 탐색 결과를 유지했습니다.':
    (v.replaced?'반복 탐색안을 변경했습니다. 변경 전 불충족 '+v.previousNg+'건, 미검토 '+v.previousUnchecked+'건.':
      '반복 탐색 결과를 유지했습니다.')+
    ' 같은 단면의 배근안은 부재력을 공유합니다. 후보 수는 불충족을 미검토보다 먼저 집계합니다.'+
    (v.unchecked?' 미검토 후보를 포함한 최저값은 미확정입니다.':'')+
    (v.failedAnalyses?' 해석 실패 '+v.failedAnalyses+'회.':'')+
    (v.errors?' 계산 보류 첫 사유 '+v.firstError+'.':'');
  return {head:['전체 조합','단면 조합','계산','충족','불충족','미검토','계산 보류','추가 해석'],
    values:[v.total,v.geometries,v.checked,v.feasible,v.ng,v.unchecked,v.total-v.checked,v.solves],
    caption:'반복 종료 · '+label(v.previousStop)+'. '+domain+outcome};
}
