import { normalizeModalCombinationMethod } from '../../dynamics/modalCombination.js';

// Story recovery is atomic. Do not feed a partial set to a modal combiner, which
// may legitimately omit unavailable contributions in other diagnostic traces.
export class StoryRecoveryIssue extends Error {
  constructor(reason, direction, detail) {
    super(reason);
    this.direction = direction;
    this.detail = detail;
  }
}

function requireInput(ok, reason, direction, detail) {
  if (!ok) throw new StoryRecoveryIssue(reason, direction, detail);
}

const axes = ['x', 'y', 'z'];
const rotations = ['rx', 'ry', 'rz'];
const validId = (id) => typeof id === 'string' ? !!id.trim() : Number.isSafeInteger(id);
const positive = (v) => Number.isFinite(v) && v > 0;
const list = (rows) => Array.isArray(rows) && rows.length > 0;
const axisOf = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const uniqueSet = (a, b) => list(a) && a.length === b.size && new Set(a).size === a.length && Array.from(a).every((v) => b.has(v));
const failed = (row) => row?.ok === false || ['blocked', 'unsupported', 'failed', 'invalid', 'partial', 'stale'].includes(row?.status);

export function storyNodeMap(nodes = []) {
  requireInput(Array.isArray(nodes), 'RSA_STORY_MODEL_NODES_INVALID');
  const map = new Map();
  for (const node of nodes) {
    requireInput(validId(node?.id) && node.id !== 0 && !map.has(node.id), 'RSA_STORY_MODEL_NODE_ID_INVALID');
    requireInput(axes.every((key) => !Object.hasOwn(node, key) || Number.isFinite(node[key])),
      'RSA_STORY_MODEL_COORDINATE_INVALID', null, node.id);
    map.set(node.id, node);
  }
  return map;
}

function directionMap(rsa, expected) {
  requireInput(list(rsa.modal), 'RSA_MODAL_DIRECTIONS_UNAVAILABLE');
  const directions = new Map();
  for (const row of rsa.modal) {
    const key = axisOf(row?.direction);
    requireInput(axes.includes(key) && !directions.has(key), 'RSA_STORY_DIRECTION_INVALID', key);
    requireInput(row.provenance?.direction === undefined || axisOf(row.provenance.direction) === key,
      'RSA_STORY_DIRECTION_MISMATCH', key);
    requireInput(!failed(row) && list(row.responses)
      && (row.recoveryStatus === undefined || row.recoveryStatus === 'available'), 'RSA_NODAL_RESPONSE_RECOVERY_UNAVAILABLE', key);
    directions.set(key, row);
  }
  const review = rsa.review?.directionRows;
  if (review !== undefined) {
    requireInput(list(review), 'RSA_STORY_DIRECTION_MISMATCH');
    for (const row of review) {
      const key = axisOf(row?.direction);
      requireInput(directions.has(key), 'RSA_STORY_DIRECTION_MISMATCH', key);
      requireInput(row.responseCount === directions.get(key).responses.length, 'RSA_STORY_MODE_MISMATCH', key);
    }
  }
  const combined = new Map();
  if (rsa.combined !== undefined) {
    requireInput(rsa.combined && typeof rsa.combined === 'object' && !Array.isArray(rsa.combined),
      'RSA_STORY_DIRECTION_MISMATCH');
    for (const [name, row] of Object.entries(rsa.combined)) {
      const key = axisOf(name);
      requireInput(row && typeof row === 'object' && !Array.isArray(row) && !combined.has(key),
        'RSA_STORY_DIRECTION_MISMATCH', key);
      combined.set(key, row);
    }
  }
  for (const names of [rsa.directions, rsa.spectrum?.directions, rsa.provenance?.directions, expected,
    review?.map((row) => row.direction), rsa.combined === undefined ? undefined : [...combined.keys()]]) {
    if (names === undefined) continue;
    const keys = Array.isArray(names) ? Array.from(names, axisOf) : [];
    requireInput(uniqueSet(keys, directions), 'RSA_STORY_DIRECTION_MISMATCH',
      keys.find((key) => !directions.has(key)) || [...directions.keys()].find((key) => !keys.includes(key)));
  }
  return { directions, combined };
}

function combinationMethod(name = 'SRSS') {
  const method = normalizeModalCombinationMethod(name);
  requireInput(typeof name === 'string' && (method !== 'SRSS' || name.trim().toUpperCase() === 'SRSS'),
    'RSA_STORY_COMBINATION_METHOD_INVALID');
  return method;
}

function directionScale(direction, options, rsa, blockers) {
  const trace = options.baseShearScaling ?? rsa.baseShearScaling;
  const rows = trace?.rows;
  requireInput(rows === undefined || Array.isArray(rows), 'RSA_STORY_SCALE_INVALID', direction);
  const matches = rows?.filter((row) => axisOf(row?.direction) === direction) || [];
  requireInput(matches.length <= 1 && (matches.length || !trace?.application?.resolved),
    'RSA_STORY_SCALE_INVALID', direction);
  const row = matches[0];
  requireInput(row?.scaleFactor === undefined || positive(row.scaleFactor) || (row.scaleFactor === null && row.designBlocked),
    'RSA_STORY_SCALE_INVALID', direction);
  const applied = row?.appliedScaleFactor;
  const factor = applied !== undefined ? applied
    : trace?.application?.enabled === false || !row || (row.scaleFactor === null && row.designBlocked) ? 1 : row.scaleFactor;
  requireInput(positive(factor) && (trace?.application?.enabled !== false || factor === 1),
    'RSA_STORY_SCALE_INVALID', direction);
  const direct = [options.rsaScaleFactors, options.scaleFactors].find((map) => map && Object.hasOwn(map, direction));
  if (!direct) return factor;
  requireInput(positive(direct[direction]), 'RSA_STORY_SCALE_INVALID', direction);
  if (direct[direction] !== factor) blockers.push('RSA_STORY_MANUAL_SCALE_REVIEW_REQUIRED');
  return direct[direction];
}

function triplet(row, field, names, optional, direction, label) {
  if (optional && !Object.hasOwn(row, field) && !names.some((key) => Object.hasOwn(row, key))) return null;
  const vector = Object.hasOwn(row, field) ? row[field] : names.map((key) => row[key]);
  requireInput(Array.isArray(vector) && vector.length === 3 && names.every((key, i) =>
    Number.isFinite(vector[i]) && (!Object.hasOwn(row, key) || row[key] === vector[i])),
  'RSA_STORY_NODAL_VECTOR_INVALID', direction, label);
  return vector;
}

function checkSource(source, direction, mode, analysisCaseId) {
  if (!source) return;
  requireInput((source.direction === undefined || axisOf(source.direction) === direction)
    && (source.modeId === undefined || source.modeId === mode)
    && (source.analysisCaseId == null || analysisCaseId == null || source.analysisCaseId === analysisCaseId),
  'RSA_STORY_SOURCE_MISMATCH', direction, mode);
}

function nodalRows(rows, field, context) {
  const { response, nodeIndex, direction, analysisCaseId } = context;
  const force = field !== 'nodalDisplacements';
  const raw = force ? response.inertiaForceVector : response.displacementVector;
  const byNode = force ? response.nodalInertiaForceByNode : response.nodalDisplacementByNode;
  const rotationByNode = force ? response.nodalInertiaMomentByNode : response.nodalRotationByNode;
  const mode = response.mode;
  requireInput(list(rows), 'RSA_NODAL_RESPONSE_RECOVERY_UNAVAILABLE', direction, mode);
  if (raw !== undefined) requireInput(Array.isArray(raw) && raw.length === nodeIndex.size * 6,
    'RSA_STORY_NODAL_VECTOR_INVALID', direction, mode);
  const result = new Map();
  for (const row of rows) {
    const id = row?.nodeId;
    const label = [mode, field, id].join(' ');
    requireInput(nodeIndex.has(id), 'RSA_STORY_NODE_UNKNOWN', direction, label);
    requireInput(!result.has(id), 'RSA_STORY_NODE_DUPLICATE', direction, label);
    checkSource(row, direction, mode, analysisCaseId);
    checkSource(row.provenance, direction, mode, analysisCaseId);
    const translation = triplet(row, 'vector', axes, false, direction, label);
    const rotation = triplet(row, 'rotation', rotations, true, direction, label);
    const offset = nodeIndex.get(id) * 6;
    for (const [values, map, start] of [[translation, byNode, offset], [rotation, rotationByNode, offset + 3]]) {
      if (!values && raw === undefined && map === undefined) continue;
      requireInput(values && (map === undefined || (Array.isArray(map?.[id]) && map[id].length === 3))
        && values.every((v, k) => (raw === undefined || raw[start + k] === v) && (map === undefined || map[id][k] === v)),
      'RSA_STORY_NODAL_VECTOR_MISMATCH', direction, label);
    }
    result.set(id, { translation, rotation });
  }
  if (result.size !== nodeIndex.size) {
    const id = [...nodeIndex.keys()].find((key) => !result.has(key));
    throw new StoryRecoveryIssue('RSA_STORY_NODE_MISSING', direction, [mode, field, id].join(' '));
  }
  return result;
}

function readMode(context) {
  const { response, direction, analysisCaseId } = context;
  const { mode, period, omega, recoveryStatus } = response;
  requireInput(!failed(response) && (recoveryStatus === undefined || recoveryStatus === 'available'),
    'RSA_NODAL_RESPONSE_RECOVERY_UNAVAILABLE', direction, mode);
  requireInput(positive(period) && positive(2 * Math.PI / period) && (omega === undefined || positive(omega)),
    'RSA_STORY_PERIOD_INVALID', direction, mode);
  requireInput(response.provenance?.spectrumPeriod === undefined || response.provenance.spectrumPeriod === period,
    'RSA_STORY_PERIOD_MISMATCH', direction, mode);
  checkSource(response, direction, mode, analysisCaseId);
  checkSource(response.provenance, direction, mode, analysisCaseId);
  const displacement = nodalRows(response.nodalDisplacements, 'nodalDisplacements', context);
  // P7 also serializes a legacy alias. A present but truncated primary array
  // cannot be repaired by silently selecting a second copy.
  const force = nodalRows(Object.hasOwn(response, 'nodalInertiaForces') ? response.nodalInertiaForces
    : response.inertiaForces, 'nodalInertiaForces', context);
  if (response.inertiaForces !== undefined && response.nodalInertiaForces !== undefined
    && response.inertiaForces !== response.nodalInertiaForces) {
    const alias = nodalRows(response.inertiaForces, 'inertiaForces', context);
    for (const [id, row] of force) {
      const other = alias.get(id);
      requireInput(row.translation.every((v, i) => v === other.translation[i])
        && (row.rotation ? row.rotation.every((v, i) => v === other.rotation?.[i]) : !other.rotation),
      'RSA_STORY_NODAL_VECTOR_MISMATCH', direction, mode);
    }
  }
  return { response, displacement, force };
}

export function prepareStoryRecovery(model, analysis, rsa, options, nodeById) {
  const dynamics = analysis?.dynamics || (analysis?.rsa === rsa ? analysis : null);
  requireInput(!failed(dynamics) && !failed(rsa)
    && (rsa.nodalRecovery?.status === undefined || rsa.nodalRecovery.status === 'available'),
  'RSA_NODAL_RESPONSE_RECOVERY_UNAVAILABLE');
  const method = combinationMethod(rsa.method);
  const dampingRatio = rsa.spectrum?.dampingRatio === undefined ? 0.05 : rsa.spectrum.dampingRatio;
  requireInput(Number.isFinite(dampingRatio) && dampingRatio >= 0 && dampingRatio <= 1, 'RSA_STORY_DAMPING_INVALID');
  const expected = options.directions ?? (!rsa.review && !rsa.provenance?.analysisCaseId
    ? model.analysisSettings?.responseSpectrum?.directions : undefined);
  const { directions, combined } = directionMap(rsa, expected);
  // Solver domain order can differ from the original editor model. The
  // standalone RSA packet serializes its rows in that same solver order.
  const order = dynamics?.analysisDomain?.nodeIds ?? rsa.analysisDomain?.nodeIds
    ?? (rsa.recoveryVersion && Array.isArray(rsa.modal[0].responses[0]?.nodalDisplacements)
      ? rsa.modal[0].responses[0].nodalDisplacements.map((row) => row?.nodeId) : [...nodeById.keys()]);
  requireInput(uniqueSet(order, nodeById), 'RSA_STORY_DOMAIN_NODE_MISMATCH');
  const nodeIndex = new Map(order.map((id, i) => [id, i]));
  const analysisCaseId = rsa.provenance?.analysisCaseId;
  requireInput(!options.analysisCaseId || !analysisCaseId || options.analysisCaseId === analysisCaseId,
    'RSA_STORY_SOURCE_MISMATCH');
  const periods = new Map();
  const output = [];
  const blockers = [];
  if (dynamics?.modes !== undefined) requireInput(list(dynamics.modes), 'RSA_STORY_MODE_MISMATCH');
  for (const mode of dynamics?.modes || []) {
    if (mode?.period !== undefined) periods.set(mode.id, mode.period);
  }
  for (const [direction, row] of directions) {
    const { responses } = row;
    const selected = combined.get(direction);
    const trace = selected?.combinationTrace;
    requireInput(!failed(selected) && (selected?.provenance?.direction === undefined
      || axisOf(selected.provenance.direction) === direction), 'RSA_STORY_DIRECTION_MISMATCH', direction);
    for (const name of [selected?.method, selected?.responseMethod, trace?.method, rsa.provenance?.responseMethod]) {
      requireInput(name === undefined || combinationMethod(name) === method, 'RSA_STORY_COMBINATION_METHOD_INVALID', direction);
    }
    requireInput(trace?.dampingRatio === undefined || trace.dampingRatio === dampingRatio,
      'RSA_STORY_DAMPING_INVALID', direction);
    const ids = new Set();
    for (const response of responses) {
      requireInput(validId(response?.mode) && !ids.has(response.mode), 'RSA_STORY_MODE_INVALID', direction);
      ids.add(response.mode);
      requireInput(!periods.has(response.mode) || periods.get(response.mode) === response.period,
        'RSA_STORY_PERIOD_MISMATCH', direction, response.mode);
      periods.set(response.mode, response.period);
    }
    for (const declared of [output[0]?.modeIds, dynamics?.modes?.map((mode) => mode?.id),
      rsa.provenance?.modeIds, rsa.modeIds, row.provenance?.modeIds, selected?.provenance?.modeIds,
      trace?.displacement?.modeIds, trace?.baseShear?.modeIds]) {
      requireInput(declared === undefined || uniqueSet(declared, ids), 'RSA_STORY_MODE_MISMATCH', direction);
    }
    for (const count of [rsa.modeCount, row.modeCount, trace?.displacement?.modeCount, trace?.baseShear?.modeCount]) {
      requireInput(count === undefined || count === ids.size, 'RSA_STORY_MODE_MISMATCH', direction);
    }
    const responseMaps = responses.map((response) => readMode({ response, nodeIndex, direction, analysisCaseId }));
    const scaleFactor = directionScale(direction, options, rsa, blockers);
    output.push({ direction, responses, modeIds: [...ids], responseMaps, scaleFactor });
  }
  const blocked = (item) => item?.designBlocked === true || item?.designEligibility?.eligible === false
    || item?.designTransferQualification?.eligible === false || item?.designTransferQualification?.status === 'blocked';
  if ([analysis, dynamics, rsa, rsa.nodalRecovery, rsa.memberForces, rsa.baseShearScaling,
    options.baseShearScaling].some(blocked) || rsa.status === 'preliminary' || rsa.review?.status === 'review-required') {
    blockers.push('RSA_STORY_UPSTREAM_DESIGN_BLOCKED');
  } else if (rsa.designBlocked !== false || rsa.designTransferQualification?.eligible !== true
    || rsa.designTransferQualification.status !== 'qualified') {
    blockers.push('RSA_STORY_DESIGN_QUALIFICATION_UNAVAILABLE');
  }
  return { method, dampingRatio, directions: output, blockers };
}
