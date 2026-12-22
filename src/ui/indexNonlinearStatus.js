export function nonlinearStopMessage(job) {
  if (!job || !['failed', 'blocked', 'cancelled'].includes(job.status)) return '';
  const summary = job.resultSummary || {};
  const reason = summary.terminationReason || job.error?.code;
  const parts = [];
  if (job.status === 'cancelled') {
    parts.push('실행을 취소했습니다.');
  } else if (reason?.startsWith('MINIMUM_DISPLACEMENT_STEP')) {
    parts.push('최소 변위 증분까지 줄여도 평형을 만족하지 못했습니다. 수렴 이력과 힌지 설정을 확인하세요.');
  } else if (reason === 'DYNAMIC_MINIMUM_DT_REACHED') {
    parts.push('최소 시간간격까지 줄여도 해가 수렴하지 않았습니다. 수렴 이력과 시간간격 설정을 확인하세요.');
  } else if (reason === 'DAMPING_MATRIX_NONSYMMETRIC') {
    parts.push('감쇠행렬이 대칭성 검사를 통과하지 못했습니다. 단부 힌지와 Rayleigh 계수, 초기강성 기준을 확인하세요.');
  } else {
    parts.push(job.error?.message || job.progressMessage || '실행에 실패했습니다.');
  }
  if (reason && !parts.includes(reason)) parts.push(reason);
  if (Number.isFinite(summary.maxControlDisplacement)) {
    parts.push('도달 제어변위 ' + Number((1000 * summary.maxControlDisplacement).toPrecision(6)) + ' mm');
  }
  if (Number.isInteger(summary.rejectedStepCount)) parts.push('거절한 증분 ' + summary.rejectedStepCount + '회');
  if (job.resultAvailable) parts.push('해석이 끝나기 전까지의 기록입니다.');
  return parts.join(' · ');
}
