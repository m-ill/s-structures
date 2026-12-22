import { normalizeModalCombinationMethod } from '../../dynamics/modalCombination.js';
import { checkBucklingPreloadInput } from '../../core/bucklingPreload.js';
import { normalizePDeltaMethod } from '../../solver/pdelta/method.js';

export const ANALYSIS_CASE_SETTINGS_VERSION = 'p14-analysis-case-settings-v1';

/**
 * Normalize user-facing analysis case input at the product boundary.
 *
 * UI and agent adapters both call this module so the numerical backends never
 * leak into presentation code and both surfaces receive byte-identical input.
 */
export function normalizeProductAnalysisCaseSettings(kind, settings = {}, input = {}, analysisCase = {}) {
  const merged = { ...(settings || {}), ...(input || {}) };
  if (kind === 'static') {
    const pDeltaMethodExplicit = Object.prototype.hasOwnProperty.call(merged, 'pDeltaMethod')
      || Object.prototype.hasOwnProperty.call(merged, 'pDelta');
    const pDeltaMethod = normalizePDeltaMethod(merged.pDeltaMethod ?? merged.pDelta, { fallback: 'off' });
    const normalized = {
      comboId: merged.comboId || null,
      pDeltaMethod,
      pDelta: pDeltaMethod !== 'off',
      // A static case never implicitly executes modal/RSA preprocessing.
      responseSpectrum: { enabled: false },
    };
    Object.defineProperty(normalized, 'pDeltaMethodExplicit', { value: pDeltaMethodExplicit });
    return normalized;
  }
  if (kind === 'modal') {
    return {
      modalModeCount: dynamicModeCount(merged),
      massSource: dynamicMassSource(merged, analysisCase),
      prestressed: merged.prestressed === true || merged.gravityCombinationId != null,
      gravityCombinationId: merged.gravityCombinationId || merged.gravityComboId || null,
    };
  }
  if (kind === 'responseSpectrum') {
    const spectrum = merged.spectrum ?? {};
    requireDynamic(spectrum && typeof spectrum === 'object' && !Array.isArray(spectrum)
      && (spectrum.enabled === undefined || spectrum.enabled === true), 'DYNAMIC_SPECTRUM_REQUIRED');
    const requested = spectrum.method ?? merged.method ?? 'SRSS';
    const method = normalizeModalCombinationMethod(requested);
    requireDynamic(method !== 'SRSS' || String(requested).trim().toUpperCase() === 'SRSS', 'DYNAMIC_COMBINATION_UNSUPPORTED');
    const directions = spectrum.directions ?? merged.directions ?? ['x', 'y'];
    requireDynamic(Array.isArray(directions) && directions.length > 0 && new Set(directions).size === directions.length
      && directions.every((d) => ['x','y','z'].includes(d)), 'DYNAMIC_DIRECTIONS_INVALID');
    const dampingRatio = Number(spectrum.dampingRatio ?? merged.dampingRatio ?? 0.05);
    const scale = Number(spectrum.scale ?? merged.scale ?? 9.80665);
    requireDynamic(Number.isFinite(scale) && scale > 0 && dampingRatio >= 0 && dampingRatio <= 1, 'DYNAMIC_SPECTRUM_PARAMETERS_INVALID');
    const minimumBaseShear = spectrum.minimumBaseShear ?? merged.minimumBaseShear;
    const applyBaseShearScaling = spectrum.applyBaseShearScaling ?? merged.applyBaseShearScaling;
    return {
      modalModeCount: dynamicModeCount(merged),
      massSource: dynamicMassSource(merged, analysisCase),
      prestressed: merged.prestressed === true || merged.gravityCombinationId != null,
      gravityCombinationId: merged.gravityCombinationId || merged.gravityComboId || null,
      spectrum: {
        enabled: true,
        method, directions, dampingRatio, scale,
        points: spectrum.points ?? merged.points,
        ...(minimumBaseShear == null ? {} : {minimumBaseShear}),
        ...(applyBaseShearScaling == null ? {} : {applyBaseShearScaling}),
      },
    };
  }
  if (kind === 'buckling') {
    // Validate before projecting onto known keys. Retain a reason for the
    // case runner and worker so a failed input can never become a default run.
    const basis = checkBucklingPreloadInput(settings, input, { inputRefs:analysisCase.inputRefs });
    return {
      maxIterations: positiveInt(merged.maxIterations, 30),
      modeCount: positiveInt(merged.modeCount ?? merged.numberOfModes, 3),
      preloadCombinationId: basis.preloadCombinationId ?? null,
      ...(!basis.ok ? { bucklingInputError:basis.reason } : {}),
      preloadResult: merged.preloadResult ?? merged.preload ?? merged.axialForces ?? null,
      referenceAxialForces: merged.referenceAxialForces ?? null,
      results: merged.results ?? null,
    };
  }
  if (kind === 'linearTha') {
    const record = merged.record && typeof merged.record === 'object' ? merged.record : {};
    const integration = merged.integration ?? 'modal';
    const direction = merged.direction ?? 'x';
    const dampingRatio = Number(merged.dampingRatio ?? 0.05);
    const dampingType = merged.dampingType ?? merged.damping?.type ?? (integration === 'direct' ? 'rayleigh' : 'modal');
    const modalDampingRatios = merged.modalDampingRatios ?? merged.damping?.ratios ?? null;
    const dt = Number(merged.dt ?? record.dt ?? 0.02);
    const targetDt = merged.targetDt ?? record.targetDt ?? null;
    const times = merged.times ?? record.times ?? null;
    const accelerations = merged.accelerations ?? record.accelerations;
    const accelerationScale = Number(merged.accelerationScale ?? merged.scale ?? record.scale ?? 1);
    const timeUnit = merged.timeUnit ?? record.timeUnit ?? 's';
    const energyTol = merged.energyTol === undefined ? 1e-8 : merged.energyTol;
    requireDynamic(Number.isFinite(energyTol) && energyTol >= 0, 'DYNAMIC_HISTORY_ENERGY_TOLERANCE_INVALID');
    requireDynamic(['modal','direct'].includes(integration) && ['x','y','z'].includes(direction), 'DYNAMIC_HISTORY_METHOD_INVALID');
    requireDynamic(dampingRatio >= 0 && dampingRatio <= 1 && ['modal','rayleigh'].includes(dampingType)
      && (modalDampingRatios == null || (integration === 'direct' && dampingType === 'modal')), 'DYNAMIC_DAMPING_INVALID');
    requireDynamic(timeUnit === 's' && Number.isFinite(accelerationScale), 'DYNAMIC_ACCELERATION_UNITS_INVALID');
    requireDynamic(Number.isFinite(dt) && dt > 0 && (targetDt == null || (Number.isFinite(Number(targetDt)) && targetDt > 0)),
      'DYNAMIC_HISTORY_STEP_INVALID');
    requireDynamic(Array.isArray(accelerations) && accelerations.length > 1
      && Array.from(accelerations).every((v) => Number.isFinite(v) && Number.isFinite(v * accelerationScale)), 'DYNAMIC_GROUND_MOTION_INVALID');
    requireDynamic(times == null || (Array.isArray(times) && times.length === accelerations.length
      && Array.from(times).every((t,i) => Number.isFinite(t) && Math.abs(t - dt * i) <= 1e-10 * Math.max(dt,t))), 'DYNAMIC_HISTORY_TIME_INVALID');
    return {
      integration, direction, dampingRatio, dampingType, modalDampingRatios, dt, accelerationScale, timeUnit,
      modalModeCount: dynamicModeCount(merged),
      accelerations: accelerationArray(accelerations),
      times: times && accelerationArray(times),
      targetDt: targetDt == null ? null : Number(targetDt),
      interpolation: merged.interpolation || record.interpolation || 'linear',
      accelerationUnit: merged.accelerationUnit || record.accelerationUnit || record.unit || 'model',
      recordId: merged.recordId || record.id || (typeof merged.record === 'string' ? merged.record : null),
      massSource: dynamicMassSource(merged, analysisCase),
      energyTol,
      checkpointEvery: positiveInt(merged.checkpointEvery, 0),
      restart: merged.restart || null,
    };
  }
  if (kind === 'pushover') {
    const caseControl = analysisCase.control || {};
    const lateralPattern = analysisCase.inputRefs?.lateralPattern || {};
    return {
      ...merged,
      direction: merged.direction || caseControl.direction || lateralPattern.direction || '+x',
      controlNodeId: merged.controlNodeId || caseControl.nodeId || caseControl.controlNodeId || null,
      steps: positiveInt(merged.steps, 12),
      maxLoadFactor: finiteNumber(merged.maxLoadFactor, 1),
      referenceBaseShear: finiteNumber(merged.referenceBaseShear, 10),
      pattern: merged.pattern || lateralPattern.type || lateralPattern.pattern || 'triangular',
      control: merged.control || caseControl.type || 'load-factor',
      targetDisplacement: merged.targetDisplacement ?? caseControl.targetDisplacement,
      gravityCombinationId: merged.gravityCombinationId || analysisCase.inputRefs?.gravityCombinationId || null,
      plasticMomentScale: merged.plasticMomentScale,
      hingeDegradation: merged.hingeDegradation,
    };
  }
  if (kind === 'nlth') {
    const scale = finiteNumber(merged.scale ?? merged.record?.scale, 1);
    const accelerations = accelerationArray(merged.accelerations ?? merged.record?.accelerations);
    return {
      record: merged.record?.id || merged.record || null,
      scale,
      accelerations: accelerations.map((value) => value * scale),
      dt: finiteNumber(merged.dt ?? merged.record?.dt, 0.02),
      mass: finiteNumber(merged.mass, 1),
      stiffness: finiteNumber(merged.stiffness, 100),
      damping: finiteNumber(merged.damping, 0),
      yieldForce: merged.yieldForce,
      postYieldRatio: finiteNumber(merged.postYieldRatio, 0.02),
      tolerance: merged.tolerance,
      maxIterations: merged.maxIterations,
      energyJumpLimit: merged.energyJumpLimit,
    };
  }
  if (kind === 'nonlinearStatic' || kind === 'nonlinearTimeHistory') return { ...merged };
  return merged;
}

function requireDynamic(ok, code) {
  if (!ok) throw Object.assign(new Error(code), {code});
}

function dynamicModeCount(settings) {
  const value = Number(settings.modalModeCount ?? settings.modeCount ?? 12);
  requireDynamic(Number.isSafeInteger(value) && value > 0, 'DYNAMIC_MODE_COUNT_INVALID');
  return value;
}

function dynamicMassSource(settings, analysisCase) {
  const ids = [settings.massSourceId, analysisCase.massSourceId, analysisCase.inputRefs?.massSourceId]
    .filter((v) => v != null);
  requireDynamic(ids.every((id) => typeof id === 'string' && id.length > 0), 'DYNAMIC_MASS_SOURCE_INVALID');
  const source = settings.massSource;
  const linkedId = typeof source === 'string' ? source : source?.id;
  requireDynamic(new Set(ids).size <= 1 && (!ids.length || source == null || linkedId === ids[0]),
    'DYNAMIC_MASS_SOURCE_AMBIGUOUS');
  return source ?? ids[0] ?? null;
}

function positiveInt(value, fallback) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function finiteNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function accelerationArray(value) {
  return Array.isArray(value) ? value.map(Number) : [];
}
