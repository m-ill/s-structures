import { analyzeModel } from './elasticAnalysisWorkflow.js';
import {assertSupportedRcStiffness} from '../../core/rcStiffnessContract.js';
import { checkBucklingPreloadInput } from '../../core/bucklingPreload.js';
import { defaultCombos } from '../../solver/linear3dPost.js';
import { normalizePDeltaMethod } from '../../solver/pdelta/method.js';
import { analyzeDynamics } from '../../dynamics/modal.js';
import { compareBucklingForcePattern, estimateGlobalBucklingTrace } from '../../dynamics/globalBuckling.js';
import { runModalSuperpositionTha } from '../../dynamics/elasticCompleteness.js';
import { directHistoryFits, DYNAMIC_PACKET_LIMITS } from '../../dynamics/elasticDynamicInputs.js';
import { observeDirectRows, selectLinearThaPoint } from '../../dynamics/linearThaPoint.js';
import { linearThaResponsePeaks, linearThaResponsePoint } from '../../core/linearThaResponse.js';
import { rayleighCoefficients, rayleighModeRatio, runLinearDirectTha } from '../../dynamics/linearDirectIntegration.js';
import { createCanonicalAccelerationSeries } from '../../dynamics/groundMotionSeries.js';
import { resolvePrestress } from '../../dynamics/prestress.js';
import { responseSpectrumPayload } from './eigenCasePayload.js';
import {
  runNonlinearAnalysisCase,
  runNonlinearAnalysisCaseAsync,
} from '../../nonlinear/analysisRouter.js';

export const ANALYSIS_CASE_ENGINE_VERSION = 'p25-analysis-case-engine-v5-thermal-strain';
export { normalizePDeltaMethod as normalizeAnalysisPDeltaMethod };

const LINEAR_KINDS = new Set(['static', 'modal', 'responseSpectrum', 'buckling', 'linearTha']);

export function hasAnalysisCaseEngine(kind, nonlinearKinds = new Set()) {
  return LINEAR_KINDS.has(kind) || nonlinearKinds.has(kind);
}

export function executeAnalysisCase(model, analysisCase, settings, options = {}, nonlinearKinds = new Set()) {
  if(LINEAR_KINDS.has(analysisCase.kind))assertSupportedRcStiffness(model,analysisCase.settings,settings);
  if (nonlinearKinds.has(analysisCase.kind)) {
    return runNonlinearAnalysisCase(model, analysisCase, settings, options);
  }
  return executeLinearCase(model, analysisCase.kind, settings, options);
}

export async function executeAnalysisCaseAsync(model, analysisCase, settings, options = {}, nonlinearKinds = new Set()) {
  if(LINEAR_KINDS.has(analysisCase.kind))assertSupportedRcStiffness(model,analysisCase.settings,settings);
  if (nonlinearKinds.has(analysisCase.kind)) {
    return runNonlinearAnalysisCaseAsync(model, analysisCase, settings, options);
  }
  return executeLinearCase(model, analysisCase.kind, settings, options);
}

function executeLinearCase(model, kind, settings, options) {
  if (kind === 'static') return runStatic(model, settings, options);
  if (kind === 'modal') {
    const prestress = resolvePrestress(model, settings);
    if (prestress.blocked) return prestress.blocked;
    return analyzeDynamics(model, {
      modalModeCount: settings.modalModeCount,
      massSource: settings.massSource,
      responseSpectrum: { enabled: false },
      ...prestress.options,
    });
  }
  if (kind === 'responseSpectrum') {
    const prestress = resolvePrestress(model, settings);
    if (prestress.blocked) return prestress.blocked;
    const dynamics = analyzeDynamics(model, {
      modalModeCount: settings.modalModeCount,
      massSource: settings.massSource,
      responseSpectrum: settings.spectrum,
      ...prestress.options,
    });
    return responseSpectrumPayload(dynamics,settings);
  }
  if (kind === 'buckling') {
    const basis = checkBucklingPreloadInput(settings);
    if (!basis.ok) return blockedPreload(basis.reason);
    if (settings.referenceAxialForces != null) {
      return compareBucklingForcePattern(model, settings);
    }
    const preloadResult = analyzeModel({
      ...model,
      analysisSettings: {
        ...(model.analysisSettings || {}),
        pDeltaMethod: 'off',
        includeGeometricStiffness: false,
      },
    });
    const preloadCombinationId = basis.preloadCombinationId
      || model.loadCombinations?.[0]?.id
      || null;
    const result = estimateGlobalBucklingTrace(model, {
      ...settings,
      preloadResult,
      preloadCombinationId,
      referenceAxialForces: null,
      results: null,
    });
    return {...result, preloadBasis:'current-model-first-order', comparisonOnly:false,
      ...(!result.ok ? {designBlocked:true, designBlockReason:result.reason} : {})};
  }
  if (kind === 'linearTha') {
    const blocked = (reason,detail,guidance) => blockedHistory(reason, settings, detail, guidance);
    if (!['x','y','z'].includes(settings.direction) || !['modal','direct'].includes(settings.integration)) {
      return blocked('DYNAMIC_HISTORY_METHOD_INVALID');
    }
    const limits = DYNAMIC_PACKET_LIMITS;
    const sourceSamples = settings.accelerations?.length;
    const targetDt = settings.targetDt ?? settings.dt;
    const steps = settings.dt * (sourceSamples - 1) / targetDt;
    const samples = Math.round(steps) + 1;
    if (sourceSamples > limits.samples || samples > limits.samples) {
      return blocked('DYNAMIC_HISTORY_BUDGET',{sourceSamples,samples,maxSamples:limits.samples},
        '원본과 보간 후의 표본 수는 각각 ' + limits.samples + '개까지 허용합니다. 시간 간격과 기록 길이를 확인하세요.');
    }
    if (!Number.isFinite(steps) || Math.abs(steps - Math.round(steps)) >= 1e-8 || samples < 2) {
      return blocked('LINEAR_THA_NONUNIFORM_TARGET_STEP');
    }
    if (settings.integration === 'direct' && model.nodes?.length > limits.directNodes) {
      return blocked('DYNAMIC_MODEL_BUDGET',{nodes:model.nodes.length,maxNodes:limits.directNodes},
        '직접적분은 최대 ' + limits.directNodes + '절점까지 지원합니다. 모드중첩의 적용 가능성을 확인하세요.');
    }
    const modal = analyzeDynamics(model, {
      modalModeCount: settings.modalModeCount,
      massSource: settings.massSource,
      responseSpectrum: { enabled: false },
    });
    if (!modal.ok || modal.designBlocked || !modal.modes?.length) {
      return blocked(modal.reason || modal.designBlockReason || modal.designBlockers?.[0] || 'DYNAMIC_MODES_UNAVAILABLE');
    }
    if (!(modal.mass?.total?.[['x','y','z'].indexOf(settings.direction)] > 0)) {
      return blocked('DYNAMIC_DIRECTIONAL_MASS_MISSING');
    }
    // Count actual retained modes and condensed mass DOFs before accessing
    // dynamicSystem, whose lazy getter expands sparse matrices to dense ones.
    if (settings.integration === 'modal' && modal.modes.length * samples > limits.modalSamples) {
      return blocked('DYNAMIC_HISTORY_BUDGET',{samples,modes:modal.modes.length,maxModalSamples:limits.modalSamples},
        '실제 계산 모드 수와 보간 후 표본 수의 곱이 ' + limits.modalSamples + '을 초과합니다.');
    }
    const activeDofs = modal.mass.modalDofCount;
    const fullDofs = model.nodes.length * 6;
    if (settings.integration === 'direct' && !directHistoryFits(activeDofs,fullDofs,samples)) {
      return blocked('DYNAMIC_DIRECT_BUDGET',{activeDofs,fullDofs,samples,maxActiveDofs:limits.directDofs,
        maxWork:limits.directWork,maxFullSamples:limits.directFullSamples},
        '직접적분 한도는 축소 자유도 ' + limits.directDofs + '개, 축소 자유도 제곱 × 표본 수 ' + limits.directWork
        + ', 전체 자유도 × 표본 수 ' + limits.directFullSamples + '입니다.');
    }
    const displacementUnit = model?.unitSystem?.internal?.length || model?.units?.length || 'm';
    const requestedTolerance = settings.energyTol ?? DYNAMIC_PACKET_LIMITS.energyTolerance;
    if (!Number.isFinite(requestedTolerance) || requestedTolerance < 0) {
      return blocked('DYNAMIC_HISTORY_ENERGY_TOLERANCE_INVALID');
    }
    const energyTolerance = Math.min(requestedTolerance, DYNAMIC_PACKET_LIMITS.energyTolerance);
    // The assembled coordinates index the canonical domain, which can differ
    // from the order in the editor and from numeric ordering of string IDs.
    const solverNodeIds = modal.analysisDomain.nodeIds;
    if (settings.integration === 'direct') {
      const system = modal.dynamicSystem;
      if (!system) return blocked('DIRECT_THA_DYNAMIC_SYSTEM_UNAVAILABLE');
      const integrationSystem = system.integration || system;
      const forceVector = integrationSystem.forceVectors?.[settings.direction];
      if (!forceVector) return blocked('DYNAMIC_HISTORY_METHOD_INVALID');
      const point = selectLinearThaPoint(solverNodeIds, modal.modes, settings.direction, displacementUnit, integrationSystem);
      if (!point) return blocked('DYNAMIC_DIRECTIONAL_MASS_MISSING');
      const direct = runLinearDirectTha({
        mass: integrationSystem.mass,
        stiffness: integrationSystem.stiffness,
        modes: (modal.modes || []).map((mode) => ({ ...mode, dynamicVector: integrationSystem.projectModeVector(mode) })),
        dampingRatio: settings.dampingRatio,
        dampingType: settings.dampingType || settings.damping?.type || 'rayleigh',
        modalDampingRatios: settings.modalDampingRatios || settings.damping?.ratios || null,
        forceVector,
        dt: settings.dt,
        accelerations: settings.accelerations,
        times: settings.times,
        targetDt: settings.targetDt,
        interpolation: settings.interpolation || 'linear',
        accelerationUnit: settings.accelerationUnit,
        accelerationScale: settings.accelerationScale,
        displacementUnit,
        energyTol: energyTolerance,
        recordId: settings.recordId,
        signal: options.signal ?? settings.signal,
        checkpointEvery: settings.checkpointEvery,
        onCheckpoint: options.onCheckpoint ?? settings.onCheckpoint,
        restart: settings.restart,
      });
      direct.direction = settings.direction;
      direct.modalBasis = { modeCount: modal.modes?.length || 0, stiffnessBasis: modal.provenance?.stiffnessBasis || null };
      if (!direct.ok || direct.status === 'cancelled') return direct;
      if (direct.damping?.type === 'modal') {
        if (!direct.damping.audit?.passed) return blocked('DYNAMIC_DAMPING_AUDIT_FAILED');
        if (modal.modes.length < activeDofs) direct.warnings = ['DYNAMIC_UNRETAINED_MODES_UNDAMPED'];
      }
      direct.designBlocked = true;
      direct.designBlockReason = 'FULL_STRUCTURAL_RESPONSE_RECOVERY_NOT_VERIFIED';
      return checkedHistory(observeDirectRows(direct, point, integrationSystem), requestedTolerance, solverNodeIds);
    }
    const series = createCanonicalAccelerationSeries(settings);
    const step = series.target.dt;
    if (!(step > 0) || series.times.some((t,i) => Math.abs(t - i * step) > 1e-10 * Math.max(step,t))) {
      return blocked('LINEAR_THA_NONUNIFORM_TARGET_STEP');
    }
    const rayleigh = settings.dampingType === 'rayleigh' ? rayleighCoefficients(modal.modes, settings.dampingRatio) : null;
    const result = runModalSuperpositionTha({
      modes: modal.modes || [],
      responsePoint: selectLinearThaPoint(solverNodeIds, modal.modes, settings.direction, displacementUnit),
      energyTolerance,
      direction: settings.direction,
      dampingRatio: settings.dampingRatio,
      modalDampingRatios: rayleigh && modal.modes.map((mode) => rayleighModeRatio(rayleigh,mode.omega)),
      dt: step,
      accelerations: series.accelerations,
      accelerationUnit: settings.accelerationUnit,
      accelerationScale: settings.accelerationScale,
      timeUnit: settings.timeUnit,
      displacementUnit,
      recordId: settings.recordId,
    });
    result.integration = 'modal';
    result.damping = {type:settings.dampingType, ratio:settings.dampingRatio, ...rayleigh};
    // With no participating mode the input can still be inspected. Do not
    // present zeros as a physical response for the missing modal direction.
    if (!result.responsePoint) {
      result.warnings = ['DYNAMIC_NO_PARTICIPATING_MODE'];
      result.designBlockReason = 'DYNAMIC_NO_PARTICIPATING_MODE';
    }
    Object.assign(result.record, {
      seriesHash:series.seriesHash, sourceSampleCount:series.source.sampleCount,
      sourceDt:series.source.dt, interpolation:series.interpolation,
    });
    return checkedHistory(result, requestedTolerance, solverNodeIds);
  }
  throw engineError('UNSUPPORTED_ANALYSIS_CASE', `Unsupported analysis case kind: ${kind}`);
}

function blockedPreload(reason) {
  const message = reason === 'BUCKLING_LOAD_PATTERN_UNSUPPORTED'
    ? '하중의 일부를 고정하고 나머지만 증가시키는 해석은 지원하지 않습니다. 선행 하중조합 전체에 같은 좌굴계수가 적용됩니다.'
    : reason === 'BUCKLING_PRELOAD_COMBINATION_CONFLICT'
      ? '선행 하중조합을 하나만 지정하세요. 같은 하중조합을 가리키는 입력의 ID가 모두 일치해야 합니다.'
      : '저장된 축력·선행해석 결과를 제거하고 현재 모델의 선행 정적 하중조합을 선택해 다시 실행하세요.';
  return {ok:false, status:'blocked', reason, reasonCode:reason, designBlocked:true, designBlockReason:reason,
    modes:[], criticalLoadFactor:null, referenceCompression:[],
    guidance:{code:'SELECT_CURRENT_PRELOAD_COMBINATION',message}};
}

function checkedHistory(result, requestedTolerance, solverNodeIds) {
  Object.assign(result.energy, {requestedTolerance, toleranceCeiling:DYNAMIC_PACKET_LIMITS.energyTolerance,
    status:result.energy.qualified ? 'passed' : 'failed'});
  if (!result.energy.qualified) return {...blockedHistory('DYNAMIC_HISTORY_ENERGY_FAILED',result), energy:result.energy};
  if (result.responseScope !== 'ground-motion-only') {
    result.responseNodeIds = [...solverNodeIds];
    result.responsePeaks = linearThaResponsePeaks(result.rows);
    if (!linearThaResponsePoint(result)) return blockedHistory('DYNAMIC_HISTORY_RESULT_NONFINITE',result);
  }
  return result;
}

function blockedHistory(reason, settings, detail, guidance) {
  return {
    ok:false, status:'blocked', reason, rows:[], designBlocked:true,
    ...(detail ? {detail} : {}),
    ...(guidance ? {guidance:{code:reason,message:guidance}} : {}),
    integration:settings.integration, direction:settings.direction,
    designBlockReason:reason, review:{status:'review-required',missing:[reason]},
  };
}

function runStatic(model, settings, options) {
  const modelMethod = normalizePDeltaMethod(model?.analysisSettings?.pDeltaMethod, {
    legacyEnabled: model?.analysisSettings?.includeGeometricStiffness === true,
  });
  const pDeltaMethod = settings.pDeltaMethodExplicit ? settings.pDeltaMethod : modelMethod;
  settings.pDeltaMethod = pDeltaMethod;
  settings.pDelta = pDeltaMethod !== 'off';
  const availableCombos = model?.loadCombinations?.length ? model.loadCombinations : defaultCombos(model || {});
  const selectedCombo = settings.comboId
    ? availableCombos.find((combo) => combo.id === settings.comboId)
    : null;
  if (settings.comboId && !selectedCombo) {
    return {
      ok: false,
      reason: 'STATIC_COMBINATION_NOT_FOUND',
      pDeltaMethod,
      byCombo: {},
      envelope: null,
      selection: {
        requestedComboId: settings.comboId,
        selectedComboId: null,
        availableComboIds: availableCombos.map((combo) => combo.id),
      },
      methodTrace: {
        analysisCase: {
          requestedPDeltaMethod: pDeltaMethod,
          routedPDeltaMethod: pDeltaMethod,
        },
      },
    };
  }
  const target = {
    ...(model || {}),
    loadCombinations: selectedCombo ? [selectedCombo] : (model?.loadCombinations || []),
    analysisSettings: {
      ...((model || {}).analysisSettings || {}),
      pDeltaMethod,
      includeGeometricStiffness: pDeltaMethod !== 'off',
      responseSpectrum: { enabled: false },
    },
  };
  const payload = options.bridge?.analyzeModel
    ? options.bridge.analyzeModel(target)
    : analyzeModel(target);
  if (payload && typeof payload === 'object') {
    payload.selection = {
      requestedComboId: settings.comboId,
      selectedComboId: selectedCombo?.id || null,
      availableComboIds: availableCombos.map((combo) => combo.id),
    };
    payload.methodTrace = {
      ...(payload.methodTrace || {}),
      analysisCase: {
        requestedPDeltaMethod: pDeltaMethod,
        routedPDeltaMethod: payload.pDelta?.method || payload.pDeltaMethod || 'off',
        requestedComboId: settings.comboId,
        selectedComboId: selectedCombo?.id || null,
      },
    };
  }
  return payload;
}

function engineError(code, message) {
  return Object.assign(new Error(message), { code });
}
