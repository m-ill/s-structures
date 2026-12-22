import { validateModel } from '../core/validation.js';
import { stableHash } from '../core/stableHash.js';
import { resolveCriterion } from '../core/analysisCriteria.js';
import { assertSupportedRcStiffness } from '../core/rcStiffnessContract.js';
import { createCanonicalAccelerationSeries } from './groundMotionSeries.js';
import { resolveDynamicMassSource } from './dynamicMassSource.js';

export const DYNAMIC_PACKET_LIMITS = Object.freeze({
  nodes: 600, members: 1200, constrainedNodes: 180, directNodes: 100, directDofs: 240,
  modes: 48, page: 360, samples: 20000, modalSamples: 240000,
  spectrumPoints: 2048, directWork: 60000000, directFullSamples: 3000000, modalWork: 60000000, energyTolerance: 1e-8,
});
export function directHistoryFits(activeDofs, fullDofs, samples) {
  const limits = DYNAMIC_PACKET_LIMITS;
  return activeDofs <= limits.directDofs && activeDofs * activeDofs * samples <= limits.directWork
    && fullDofs * samples <= limits.directFullSamples;
}
const axes = ['x', 'y', 'z'];
const object = (x) => x != null && typeof x === 'object' && !Array.isArray(x);
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const bounded = (x, min, max) => finite(x) && min <= x && x <= max;
const positive = (x) => finite(x) && x > 0;
const commonKeys = [
  'kind','signal','modalModeCount','massSourceId','massSource','stationRatio',
  'memberIds','linkIds','supportIds','nodeIds','offset','limit','rcStiffnessMode','stiffnessBasis',
];
const requestKeys = {
  responseSpectrum: new Set([...commonKeys, 'spectrum']),
  linearTha: new Set([...commonKeys,'direction','dt','accelerations','accelerationUnit',
    'accelerationScale','integration','dampingRatio','dampingType','step','targetDt',
    'times','recordId','timeUnit','interpolation','energyTol']),
};
const spectrumKeys = new Set(['enabled','directions','method','dampingRatio','scale',
  'points','minimumBaseShear','applyBaseShearScaling']);

function supportedKeys(source, keys) {
  const unexpected = Object.keys(source).filter((key) => !keys.has(key));
  ensure(!unexpected.length, 'DYNAMIC_ARGUMENT_UNSUPPORTED', unexpected.slice(0, 5));
}

export function ensure(condition, code, detail = null) {
  if (!condition) throw Object.assign(new Error(code), { code, detail });
}
export function checkCancelled(signal) {
  ensure(!signal?.aborted, 'DYNAMIC_CANCELLED');
}

function select(requested, available, code) {
  if (requested === undefined) return available;
  const known = new Set(available);
  ensure(Array.isArray(requested) && requested.length <= available.length
    && new Set(requested).size === requested.length && Array.from(requested).every((id) => known.has(id)), code);
  return requested;
}

export function readDynamicRequest(model, input) {
  ensure(object(input) && ['responseSpectrum', 'linearTha'].includes(input.kind), 'DYNAMIC_KIND_INVALID');
  checkCancelled(input.signal);
  const limits = DYNAMIC_PACKET_LIMITS;
  ensure(Array.isArray(model?.nodes) && Array.isArray(model?.members), 'DYNAMIC_MODEL_REQUIRED');
  const constrained = model.diaphragms?.length || model.constraints?.length;
  const direct = input.kind === 'linearTha' && input.integration === 'direct';
  const maxNodes = direct ? limits.directNodes : constrained ? limits.constrainedNodes : limits.nodes;
  ensure(model.nodes.length <= maxNodes && model.members.length + (model.links?.length || 0) <= limits.members,
    'DYNAMIC_MODEL_BUDGET', { maxNodes, maxMembers: limits.members });
  ensure(!model.shells?.length && !model.plates?.length && !model.wallEquivalents?.length
    && !model.slabs?.some((s) => ['shell','plate'].includes(s.type)), 'DYNAMIC_SHELL_RECOVERY_UNSUPPORTED');
  const validation = validateModel(model);
  ensure(validation.ok, 'DYNAMIC_MODEL_INVALID', validation.errors.slice(0, 6).map(({code, target}) => ({code, target})));
  assertSupportedRcStiffness(model, input);
  for (const units of [model.units, model.unitSystem?.internal].filter(Boolean)) {
    ensure(units.length === 'm' && units.force === 'kN' && units.moment === 'kN.m'
      && (!units.mass || units.mass === 't'), 'DYNAMIC_MODEL_UNITS_UNSUPPORTED');
  }
  for (const source of [model.analysisSettings || {}, input]) {
    ensure(!(source.prestressed || source.gravityCombinationId || source.tangentStiffness)
      && (!source.stiffnessBasis || source.stiffnessBasis === 'elastic-Ke'), 'DYNAMIC_PRESTRESS_UNSUPPORTED');
  }
  supportedKeys(input, requestKeys[input.kind]);
  ensure(!model.diaphragms?.some((d) => !['rigid', 'none'].includes(d.type)), 'DYNAMIC_DIAPHRAGM_UNSUPPORTED');
  ensure(!model.zeroLengthPmmHinges?.length && !model.pmmHinges?.length && !model.members.some((m) =>
    m.nonlinearSectionId || m.hinges?.length || m.hingeI || m.hingeJ || m.nonlinear?.hinges?.length
      || m.nonlinear?.formulation === 'distributed-plasticity'),
    'DYNAMIC_NONLINEAR_ELEMENT_UNSUPPORTED');
  ensure(model.members.every((m) => ['frame','truss'].includes(m.type || 'frame')
    && ['frame','truss'].includes(m.behavior || 'frame')), 'DYNAMIC_MEMBER_TYPE_UNSUPPORTED');
  ensure(!model.nodes.some((n) => n.prescribed || n.prescribedDisplacement || Object.values(n.settlement || {}).some(Number))
    && !model.constraints?.some((c) => Number(c.d || 0) !== 0), 'DYNAMIC_IMPOSED_DISPLACEMENT_UNSUPPORTED');
  const settings = model.analysisSettings || {};
  const modalModeCount = input.modalModeCount ?? settings.modalModeCount ?? 6;
  ensure(Number.isInteger(modalModeCount) && bounded(modalModeCount, 1, limits.modes), 'DYNAMIC_MODE_COUNT_INVALID');
  const memberIds = select(input.memberIds, model.members.map((m) => m.id), 'DYNAMIC_MEMBER_SELECTION_INVALID');
  const linkIds = select(input.linkIds === undefined && input.memberIds !== undefined ? [] : input.linkIds,
    (model.links || []).map((link) => link.id), 'DYNAMIC_LINK_SELECTION_INVALID');
  const supportIds = select(input.supportIds, model.nodes.filter((n) => n.support).map((n) => n.id), 'DYNAMIC_SUPPORT_SELECTION_INVALID');
  const nodeIds = select(input.nodeIds ?? [], model.nodes.map((n) => n.id), 'DYNAMIC_NODE_SELECTION_INVALID');
  const channels = (memberIds.length + linkIds.length + supportIds.length + nodeIds.length) * 6;
  ensure(channels > 0, 'DYNAMIC_SELECTION_EMPTY');
  const offset = input.offset ?? 0, limit = input.limit ?? 120;
  ensure(Number.isSafeInteger(offset) && offset >= 0 && Number.isInteger(limit) && bounded(limit, 1, limits.page), 'DYNAMIC_PAGE_INVALID');
  if (input.stationRatio != null) ensure(bounded(input.stationRatio, 0, 1), 'DYNAMIC_STATION_RATIO_INVALID');
  const massSource = resolveDynamicMassSource(model, input);
  const massMin = resolveCriterion(model, 'rsa.massMin', 0.9);
  const options = input.kind === 'responseSpectrum'
    ? readSpectrum(model, input)
    : readTimeHistory(input, modalModeCount, channels);
  ensure(offset < channels * options.directions.length, 'DYNAMIC_PAGE_OUT_OF_RANGE');
  return {
    ...options, kind: input.kind, modalModeCount, massSource, massMin,
    memberIds, linkIds, supportIds, nodeIds, offset, limit,
    stationRatio: input.stationRatio ?? null, signal: input.signal,
    modelWarnings: [...new Set(validation.warnings.map((row) => row.code))].slice(0, 20),
  };
}

function readSpectrum(model, input) {
  const settings = model.analysisSettings || {};
  const supplied = input.spectrum === undefined ? settings.responseSpectrum : input.spectrum;
  ensure(object(supplied) && (supplied.enabled === undefined || supplied.enabled === true), 'DYNAMIC_SPECTRUM_REQUIRED');
  supportedKeys(supplied, spectrumKeys);
  const { points, directions = ['x','y'], method = 'SRSS', dampingRatio = 0.05, scale = 9.80665 } = supplied;
  ensure(['SRSS', 'CQC'].includes(method), 'DYNAMIC_COMBINATION_UNSUPPORTED');
  ensure(Array.isArray(directions) && directions.length && directions.length <= 3 && Array.from(directions).every((d) => axes.includes(d))
    && new Set(directions).size === directions.length, 'DYNAMIC_DIRECTIONS_INVALID');
  ensure(positive(scale) && bounded(dampingRatio, 0, 1), 'DYNAMIC_SPECTRUM_PARAMETERS_INVALID');
  ensure(Array.isArray(points) && points.length >= 1 && points.length <= DYNAMIC_PACKET_LIMITS.spectrumPoints
    && Array.from(points).every((p, i) => object(p) && Object.keys(p).length === 2
      && finite(p.period) && p.period >= 0 && finite(p.sa) && p.sa >= 0 && finite(p.sa * scale)
      && (!i || p.period > points[i - 1].period)), 'DYNAMIC_SPECTRUM_POINTS_INVALID');
  const minima = [settings.rsa?.minimumBaseShear, supplied.minimumBaseShear].filter((entry) => entry != null);
  ensure(minima.every((m) => object(m) && Object.entries(m).every(([key, value]) =>
    axes.includes(key) && finite(value) && value >= 0)), 'DYNAMIC_MINIMUM_BASE_SHEAR_INVALID');
  const minimum = Object.assign({}, ...minima);
  const criterion = resolveCriterion(model, 'rsa.applyBaseShearScaling', true);
  const applyBaseShearScaling = supplied.applyBaseShearScaling ?? criterion;
  ensure(typeof applyBaseShearScaling === 'boolean' && (applyBaseShearScaling === criterion
    || !Object.values(minimum).some((v) => v > 0)), 'DYNAMIC_SCALING_POLICY_CONFLICT');
  return {
    method, directions, dampingRatio, applyBaseShearScaling,
    spectrum: { points, scale, method, dampingRatio, directions, minimumBaseShear: minimum },
  };
}

function readTimeHistory(input, modeCount, channels) {
  const { integration = 'modal', direction, dt, accelerations, dampingRatio = 0.05, accelerationUnit, accelerationScale = 1 } = input;
  const dampingType = input.dampingType ?? (integration === 'direct' ? 'rayleigh' : 'modal');
  const limits = DYNAMIC_PACKET_LIMITS;
  ensure(['modal', 'direct'].includes(integration) && axes.includes(direction), 'DYNAMIC_HISTORY_METHOD_INVALID');
  const energyTol = input.energyTol === undefined ? limits.energyTolerance : input.energyTol;
  ensure(finite(energyTol) && energyTol >= 0, 'DYNAMIC_HISTORY_ENERGY_TOLERANCE_INVALID');
  ensure(['modal', 'rayleigh'].includes(dampingType)
    && bounded(dampingRatio, 0, 1), 'DYNAMIC_DAMPING_INVALID');
  ensure(['g', 'm/s2', 'm/s^2', 'm/s²', 'model'].includes(accelerationUnit)
    && finite(accelerationScale) && (input.timeUnit === undefined || input.timeUnit === 's'), 'DYNAMIC_ACCELERATION_UNITS_INVALID');
  const totalScale = accelerationScale * (accelerationUnit === 'g' ? 9.80665 : 1);
  ensure(input.recordId == null || (typeof input.recordId === 'string' && input.recordId.trim().length > 0 && input.recordId.length <= 256),
    'DYNAMIC_RECORD_ID_INVALID');
  ensure(input.interpolation === undefined || input.interpolation === 'linear', 'GROUND_MOTION_INTERPOLATION_UNSUPPORTED');
  ensure(Array.isArray(accelerations) && accelerations.length > 1 && accelerations.length <= limits.samples
    && Array.from(accelerations).every((a) => finite(a) && finite(a * totalScale)) && positive(dt), 'DYNAMIC_GROUND_MOTION_INVALID');
  if (input.times != null) ensure(Array.isArray(input.times) && input.times.length === accelerations.length
    && Array.from(input.times).every((t,i) => finite(t) && Math.abs(t - dt * i) <= 1e-10 * Math.max(dt, t)), 'DYNAMIC_HISTORY_TIME_INVALID');
  const targetDt = input.targetDt ?? dt;
  const count = dt * (accelerations.length - 1) / targetDt;
  ensure(positive(targetDt) && positive(4 / targetDt / targetDt) && Number.isFinite(count) && Math.abs(count - Math.round(count)) < 1e-8
    && count >= 1 && Math.round(count) < limits.samples, 'DYNAMIC_HISTORY_STEP_INVALID');
  const series = createCanonicalAccelerationSeries({ accelerations, dt, targetDt, accelerationUnit, recordId: input.recordId, interpolation: input.interpolation });
  // Preserve both the complete input and the physically applied time grid.
  // Coarsening can discard samples that must still distinguish the source.
  const physicalHash = (samples, interval) => stableHash({
    timeUnit: 's', accelerationUnit: 'm/s2', dt: interval,
    accelerations: samples.map(value => value * totalScale),
  });
  const sourceRecordHash = physicalHash(accelerations, dt);
  const normalizedRecordHash = targetDt === dt ? sourceRecordHash : physicalHash(series.accelerations, targetDt);
  const steps = series.accelerations.length;
  ensure(steps === Math.round(count) + 1 && series.times.every((t, i) => Math.abs(t - i * targetDt) <= 1e-10 * Math.max(1, t)),
    'DYNAMIC_HISTORY_STEP_INVALID');
  if (integration === 'modal') {
    ensure(steps * modeCount <= limits.modalSamples && channels * steps * modeCount <= limits.modalWork, 'DYNAMIC_HISTORY_BUDGET');
  }
  if (input.step != null) ensure(Number.isInteger(input.step) && bounded(input.step, 0, steps - 1), 'DYNAMIC_STEP_OUT_OF_RANGE');
  return {
    integration, method: integration === 'modal' ? 'modal-newmark' : 'direct-newmark',
    directions: [direction], dampingType, dampingRatio, energyTol, sourceRecordHash, normalizedRecordHash,
    series, dt: targetDt, accelerationUnit, accelerationScale, step: input.step ?? null,
  };
}
