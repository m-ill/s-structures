const messages={
 PROJECT_CHECK_IN_REVISION:'현재 개정에는 해당 검토가 없습니다. 변경안을 선택해 확인하세요.',
 PROJECT_MEMBER_LOCKED:'기존 설계에서 잠긴 부재나 항목입니다. 해당 잠금을 유지해야 합니다.',
 DESIGN_LOCK_INVALID:'기존 설계의 부재별 잠금 조건을 확인하세요.',
 PROJECT_FRAME_REQUIRED:'현재 모델에 골조 부재가 없습니다. 모델을 입력하거나 예제나 파일을 선택하세요.',
 PROJECT_INVALID_MODEL:'모델의 연결, 단면·재료, 해석 조건을 확인하세요.',
 PROJECT_ANALYSIS_INPUT:'구조해석 전 모델 검증에 실패했습니다.',
 PROJECT_ANALYSIS_BUDGET:'현재 모델의 예상 해석 메모리가 허용량을 초과합니다.',
 PROJECT_ANALYSIS_METHOD:'지원하는 1차 또는 직접 2차 해석법을 선택하세요.',
 PROJECT_DIRECT_REQUIRED:'강성·분할 반복은 직접 2차 설정이 필요합니다.',
 PROJECT_ACTIONS_REQUIRED:'활성 하중조합과 외력을 입력하세요.',
 PROJECT_FACTORS:'활성 하중과 조합계수를 확인하세요.',
 PROJECT_CONTEXT:'설계 조건은 항목마다 600자 이하로 입력하세요.',
 PROJECT_PENDING_EDITS:'직접 변경한 값이 있습니다. 직접 지정으로 먼저 검토하거나 단면·배근에서 변경을 지우세요.',
 PROJECT_FLOOR_INPUT:'층별 표고·면적·하중과 질량 참여율을 확인하세요.',
 PROJECT_DEAD_PRESSURE_BASIS:'총량과 부가 하중 중 한 기준으로 면압을 입력하세요.',
 PROJECT_STIFFNESS_INCOMPLETE:'강성·분할 반복에서 수렴 조건을 충족하지 못했습니다.',
 PROJECT_CHANGE_INPUT:'단면·배근에서 변경할 값을 먼저 지정하세요.',
 PROJECT_CHANGE_TARGET:'변경 대상이 중복되거나 현재 모델에 없습니다.',
 PROJECT_CHANGE_LIMIT:'변경 대상 수는 1~1000의 정수로 입력하세요.',
 PROJECT_EXISTING_DETAILS_PROTECTED:'기존 상세가 있습니다. 초기 설계 대신 보완이나 직접 지정을 사용하세요.',
 PROJECT_WEIGHT_POLICY_REQUIRED:'초기 설계를 위해 자중 처리 근거가 필요합니다. 층하중 재산정이나 단면·배근 입력 파일을 사용하세요.',
 PROJECT_LOAD_FIELD:'층별 산정 입력의 필드 이름을 확인하세요.',
 PROJECT_LOAD_SOURCE_MISMATCH:'원래 산정값과 기존 하중이 다릅니다. 원래의 면적·자중과 외력을 확인하세요.',
 PROJECT_LOAD_SOURCE_INCOMPLETE:'받아온 하중 중 원래 산정 근거와 맞지 않는 부분이 있습니다.',
 PROJECT_LOAD_SCOPE_CHANGED:'하중 재산정 중 기존 패턴을 제외할 수 없습니다.',
 PROJECT_LATERAL_CASE_REQUIRED:'입력한 횡력에 해당하는 하중 패턴이 필요합니다.',
 PROJECT_LATERAL_INPUT:'횡력 계수와 폭을 확인하세요.',
 PROJECT_NO_ACTION:'작용이 없는 조합입니다. 하중을 확인하세요.',
 PROJECT_UNCHANGED:'달라진 값이 없습니다. 변경 조건을 확인하세요.',
 FRAME_WEIGHT_REQUIRED:'기존 부재 설계에서 자중 적용 방식을 먼저 지정하세요.',
 FRAME_BASE_WEIGHT_INSUFFICIENT:'고정하중이 기준 자중보다 작습니다. 부재 자중의 포함 범위를 확인하세요.',
 FRAME_WEIGHT_BASIS:'자중 보정에 필요한 기준 단면과 보·기둥 길이를 확인하세요.',
 FRAME_DEAD_CASE_REQUIRED:'자중에 대응하는 활성 고정하중 케이스가 필요합니다.',
 FRAME_GRAVITY_COMBO_REQUIRED:'고정하중에 양의 계수를 적용한 조합이 필요합니다.',
 FRAME_WEIGHT_CASE_MISMATCH:'자중과 고정하중의 케이스가 다릅니다.',
 FRAME_COMBO_TYPE_REQUIRED:'기존 설계의 조합별 강도·사용 구분을 확인하세요.',
 PROJECT_DEEP_BOUNDARY_CONFLICT:'보의 순경간 입력과 지지면 위치가 다릅니다.',
 DESIGN_ASSUMPTIONS_CHANGED:'단면·경간이 기존 검토 당시와 다릅니다. 하중과 배근의 산정 근거를 다시 확인하세요.',
 FRAME_WEIGHT_CONFLICT:'모델의 자동 자중과 하중처리 조건이 충돌합니다.',
 FRAME_WEIGHT_DUPLICATE_CANDIDATE:'자중 중복 가능성이 있습니다. 기존 부재 하중을 확인하세요.',
 PROJECT_SOURCE_CHANGED:'원본이 바뀌었습니다. 현재 모델을 다시 불러오세요.',
 PROJECT_BOOK_CHANGED:'개정 사본의 모델 또는 입력 기록이 달라졌습니다.',
 PROJECT_REPLAY_CHANGED:'다시 계산한 결과가 저장한 검토와 일치하지 않습니다. 입력 파일로 새 검토를 시작하세요.',
 PROJECT_REVIEW_REQUIRED:'먼저 이 창에서 설계 검토를 실행하세요.',
 PROJECT_BASIS_PENDING:'세부 산정 입력을 적용하거나 변경을 취소하세요.',
 PROJECT_LOAD_INPUT:'하중 산정 입력의 형식과 수치를 확인하세요.'
};
export function problem(e){
 const code=e.code||e.message,detail=e.detail??e.details;
 const why=messages[code]?messages[code]+' ('+code+')':code||'조건을 확인하세요.';
 return why+(detail!=null?' · '+String(typeof detail==='object'?JSON.stringify(detail):detail).slice(0,240):'');
}
export function progressText({stage,pass,index,total,item}){
 const prefix={base:'원안',loads:'하중 수정안',trial:'변경안',retry:'단면 유지 대안'}[pass];
 const phase={references:'원표와 독립 계산 대조',panels:'바닥판·벽체 검토',members:'보·기둥 설계',joints:'거치·접합부 검토',foundations:'기초·말뚝 반력 검토',loads:'하중 산정',analysis:'해석',geometry:'상세 형상 대조',checks:'부재·접합부·기초 검토',
  planning:'단면·배근 탐색',seed:'초기 배근 선정',bind:'원안·개정 대조와 검증'}[stage];
 return [prefix,phase,total?Math.min(index+1,total)+' / '+total:'',item].filter(Boolean).join(' · ');
}
