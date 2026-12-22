import { needsSupportReactionReanalysis } from './elasticResultPacket.js';
import { needsGeometricReanalysis } from './elasticPrestress.js';

// A stored run may contain both the original linear solves and the updated
// Direct solves. Neither family may import pre-fix constraint reactions.
export function requiresElasticReanalysis(model, analysis) {
  const linear = Object.entries(analysis?.byCombo || {});
  const direct = Object.entries(analysis?.pDelta?.byCombo || {});
  if (!linear.length && !direct.length) return needsSupportReactionReanalysis(model, analysis);
  return linear.some(([, row]) => needsSupportReactionReanalysis(model, row))
    || direct.some(([id, run]) => needsSupportReactionReanalysis(model, run?.result, analysis.byCombo?.[id]?.solver)
      || (analysis.pDelta.method === 'direct' && run?.ok && needsGeometricReanalysis(model, run)));
}

export function elasticDemandSources(model, analysis, options = {}) {
  const pDelta = analysis?.pDelta;
  const direct = pDelta?.method === 'direct' || analysis?.pDeltaMethod === 'direct';
  const selected = options.resultSet?.combo?.id;
  const blocked = code => ({ ok: false, code, direct, entries: [], source: {
    activeResultId: null, method: direct ? 'direct' : 'off', designBlocked: true, code,
  } });
  if (requiresElasticReanalysis(model, analysis)) return blocked('ELASTIC_REANALYSIS_REQUIRED');
  if (!direct) {
    const entries = Object.entries(analysis?.byCombo || {}).filter(([id, result]) =>
      (!selected || selected === id) && result?.ok && !result.isEnvelope && result.anyOk !== false);
    return { ok: true, direct, entries };
  }
  // A failed or incomplete Direct route has no first-order design fallback.
  if (analysis?.ok !== true || pDelta?.ok !== true || pDelta.method !== 'direct'
    || pDelta.designEligibility?.eligible !== true || analysis.designEligibility?.eligible === false
    || analysis.combinationCompleteness?.allComplete === false || options.resultSet?.designBlocked
    || analysis.shellFemQualification?.designTransferAllowed === false) {
    return blocked('DIRECT_PDELTA_DESIGN_SOURCE_BLOCKED');
  }
  const expected = analysis.combos?.map(combo => combo.id) || Object.keys(analysis.byCombo || {});
  const runs = pDelta.byCombo || {};
  if (!expected.length || expected.length !== Object.keys(runs).length || new Set(expected).size !== expected.length) {
    return blocked('DIRECT_PDELTA_COMBINATIONS_INCOMPLETE');
  }
  const combinations = [], entries = [];
  for (const comboId of expected) {
    const run = runs[comboId];
    const row = run?.result;
    const step = run?.convergence;
    if (!run?.ok || !run.converged || !run.designEligibility?.eligible || !run.stability?.stable
      || !row?.ok || row.isEnvelope || !row.recovery?.qualified || row.summary?.equilibriumOk !== true
      || run.combo?.id !== comboId || run.provenance?.comboId !== comboId || row.combo?.id !== comboId
      || row.provenance?.comboId !== comboId || row.method !== 'direct'
      || !step?.converged || step.completedLoadSteps !== step.loadStepCount || step.finalLoadFactor !== 1
      || (row.unilateral?.enabled && !row.unilateral.converged)) {
      return blocked('DIRECT_PDELTA_COMBINATION_UNQUALIFIED');
    }
    if (selected && comboId !== selected) continue;
    entries.push([comboId, row]);
    combinations.push({
      comboId, solverVersion: run.version, loadStep: step.completedLoadSteps, loadFactor: step.finalLoadFactor,
      ...(row.unilateral?.enabled ? { inactiveMemberIds: row.unilateral.inactiveMemberIds.slice() } : {}),
      ...(row.summary.supportReactionRecoveryVersion
        ? { supportReactionRecoveryVersion: row.summary.supportReactionRecoveryVersion } : {}),
    });
  }
  if (!entries.length) return blocked('DIRECT_PDELTA_COMBINATION_UNAVAILABLE');
  return { ok: true, direct, entries, source: {
    activeResultId: selected || 'PDELTA_ENVELOPE', method: 'direct',
    resultFamily: 'pDelta.byCombo', stage: 'final-converged', concurrent: false, combinations,
    ...(options.analysisRunRecord?.id ? { runRecordId: options.analysisRunRecord.id } : {}),
  } };
}
