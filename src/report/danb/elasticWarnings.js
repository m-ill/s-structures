import { appendTable, note } from './reportKit.js';

const labels = {
  BUCKLING_COMPARISON_ONLY:'비교용 축력으로 계산한 좌굴계수입니다. 실제 선행하중과 축력 분포를 따로 확인하세요.',
  ANALYSIS_DESIGN_BLOCKED:'해석 결과의 설계 전달이 차단되었습니다. 적용 조건과 해석 기록을 확인하세요.',
  MEMBER_RESULTS_INCOMPLETE:'일부 부재의 단면력 기록이 없습니다. 해당 부재의 해석과 출력 범위를 확인하세요.',
  TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED:'전단변형을 고려한 좌굴해석입니다. 압축 부재를 세분해 하중계수와 모드 형상이 수렴하는지 확인하세요.',
  TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED:'전단변형 부재에 기존 기하강성을 적용했습니다. 해석 절차의 고급해석에서 일관식 적용 조건을 확인하세요.',
  SUPPORT_REACTION_ILL_CONDITIONED:'구속식 때문에 지점 반력에서 수치 오차가 증폭될 수 있습니다. 계수와 지레팔 길이를 확인하세요.',
  CONSTRAINT_EXTERNAL_RESULTANT:'구속식에 외력이 남습니다. 순작용과 지점 반력을 구분하고 모델의 실제 구속 조건을 검토하세요.',
  SHELL_MODEL_MESH_CONVERGENCE_REQUIRED:'판·쉘 해석의 요소망 수렴 확인이 필요합니다.',
  SOLVER_CONDITION_WARN:'강성행렬의 조건수가 큽니다. 지점, 연결과 강성 차이를 확인하세요.',
  SOLVER_PIVOT_NEAR_SINGULAR:'작은 피벗이 감지되었습니다. 모델의 구속과 불안정 가능성을 확인하세요.',
  DYNAMIC_SRSS_CLOSE_MODES:'진동수가 가까운 모드가 있습니다. SRSS는 모드 간 상관성을 무시합니다. 감쇠비와 CQC 결과를 함께 검토하세요.',
  DYNAMIC_PARTICIPATING_MASS_LOW:'일부 방향의 누적 유효질량 참여율이 입력 기준보다 작습니다. 질량원과 모드 수를 검토하세요.',
  DYNAMIC_FEWER_MODES_THAN_REQUESTED:'요청한 모드 수보다 적은 모드가 사용되었습니다.',
  DYNAMIC_BASE_SHEAR_SCALING_DISABLED:'최소 밑면전단력에 미달한 방향이 있으나 보정이 꺼져 있습니다.',
  DYNAMIC_UNRETAINED_MODES_UNDAMPED:'모드 감쇠가 지정된 범위 밖의 모드에는 감쇠가 적용되지 않았습니다.',
  LOAD_CASE_UNUSED:'이번 해석의 조합에 쓰이지 않은 하중 케이스가 있습니다. 선택한 조합과 프로젝트 전체의 하중조합을 확인하세요.',
  EXCLUDED_UNCONNECTED_NODES:'미연결 절점이 해석에서 제외되었습니다. 제외 절점 표에서 ID를 확인하세요.',
  FREE_NODE:'연결되지 않은 절점이 있습니다. 부재와 구속 조건을 확인하세요.',
};
export function warningText(code) {
  return Object.hasOwn(labels,code) ? labels[code] : '해석 기록에서 이 항목의 적용 조건과 원인을 확인하세요.';
}
export function warningNote(codes) {
  if (!codes?.length) return '';
  return note('추가 검토 '+codes.length+'건 · '+(Object.hasOwn(labels,codes[0]) ? labels[codes[0]] : '검토 항목 표를 확인하세요.'),true);
}
export function warningTable(pages,no,codes) {
  if (!codes?.length) return no;
  appendTable(pages,++no,'추가 검토 항목','해석 범위와 주의사항',['항목','코드','검토 내용'],
    codes.map((code,i)=>[i+1,code,warningText(code)]),
    '해석의 수치 수렴, 모델의 적합성과 설계 전달 가능 여부는 별도로 확인합니다.');
  return no;
}
