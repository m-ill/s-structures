// Show the same corrective action for saved cases and a fresh report query.
// Solver diagnostics stay in the machine-readable response.
const messages = {
  PRESTRESS_GRAVITY_COMBINATION_DISABLED:'선행 중력하중 조합이 꺼져 있습니다. 사용 중인 하중조합을 선택하세요.',
  PRESTRESS_GRAVITY_COMBINATION_AMBIGUOUS:'선행 중력하중 조합 ID가 중복되었습니다. 조합 ID를 구분하고 다시 실행하세요.',
  BUCKLING_PRELOAD_MODEL_MISMATCH:'현재 모델이나 하중 조건이 선행해석과 다릅니다. 같은 입력에서 선행해석을 다시 실행하세요.',
  BUCKLING_REFERENCE_COMBINATION_CONFLICT:'비교용 축력과 실제 조합을 동시에 지정할 수 없습니다. 선행하중 기준을 하나만 선택하세요.',
  BUCKLING_LOAD_PATTERN_UNSUPPORTED:'좌굴 배율은 선택한 조합 전체에 적용됩니다. 일부 하중만 고정하고 나머지를 늘리는 방식은 지원하지 않습니다.',
  BUCKLING_PRELOAD_COMBINATION_CONFLICT:'좌굴 선행하중에 서로 다른 조합이 지정됐습니다. 사용할 조합 하나를 선택해 저장하세요.',
  DYNAMIC_DIRECTIONAL_MASS_MISSING:'해당 방향에 자유 질량이 없습니다. 질량원, 방향과 구속 조건을 확인하세요.',
  DYNAMIC_MASS_PARTICIPATION_INVALID:'방향별 유효질량 참여율을 확인할 수 없습니다. 질량원과 모드 해석 결과를 검토하세요.',
  DYNAMIC_NO_PARTICIPATING_MODE:'해당 방향에 참여하는 모드가 없습니다. 모드 수를 늘리고 구속 조건을 확인하세요.',
  DYNAMIC_PARTICIPATION_NEGLIGIBLE:'선택한 모드의 방향별 질량 참여율이 수치 판정 한계 이하입니다. 모드 수와 가진 방향을 확인하세요.',
  DYNAMIC_DAMPING_AUDIT_FAILED:'감쇠 검산이 통과되지 않았습니다. 선택한 감쇠 방식과 고유진동수를 확인하세요.',
  DYNAMIC_DIRECT_BUDGET:'직접적분의 자유도 수 또는 계산량 한도를 넘었습니다. 모델 크기와 기록 길이를 확인하세요.',
  DYNAMIC_HISTORY_BUDGET:'시간이력 계산량 한도를 넘었습니다. 기록 길이와 선택 모드 수를 확인하세요.',
  DYNAMIC_MODES_UNAVAILABLE:'고유모드를 계산할 수 없습니다. 질량원과 구속 조건을 확인하세요.',
  DYNAMIC_SPECTRUM_POINTS_INVALID:'스펙트럼 주기는 오름차순으로, 가속도는 0 이상으로 입력하세요.',
  DYNAMIC_SHELL_RECOVERY_UNSUPPORTED:'판·쉘을 포함하는 모델은 동적 응답 계산서의 복원 범위에 들어 있지 않습니다.',
  DYNAMIC_UNILATERAL_MEMBER_UNSUPPORTED:'인장·압축 전용 부재가 있는 모델의 동적 응답 복원은 지원하지 않습니다.',
  DYNAMIC_DISTRIBUTED_FOUNDATION_UNSUPPORTED:'분포 지반스프링의 동적 응답 복원은 지원하지 않습니다.',
  DYNAMIC_EQUILIBRIUM_FAILED:'동적 평형 검산이 통과되지 않았습니다. 모델과 해석 기록을 확인하세요.',
  DYNAMIC_SELECTION_EMPTY:'선택 범위에 결과 행이 없습니다. 검토할 부재나 지점 등 출력 대상을 확인하세요.',
  DYNAMIC_CANCELLED:'동적 응답 계산을 중단했습니다.',
};
export function elasticMessage(code, detail) {
  if (code==='DYNAMIC_MODEL_BUDGET' && Number.isSafeInteger(detail?.maxNodes) && Number.isSafeInteger(detail?.maxMembers)) {
    return '이 조건에서 동적 응답 계산서는 절점 '+detail.maxNodes+'개, 부재와 링크 합계 '+detail.maxMembers+'개까지 지원합니다.';
  }
  if (!Object.hasOwn(messages,code)) return '';
  const direction=['x','y','z'].includes(detail) ? detail.toUpperCase()+' 방향 · ' : '';
  return direction+messages[code];
}
