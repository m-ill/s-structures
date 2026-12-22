import { elasticDocumentHash } from './elasticDocumentHash.js';
import { normalizeGeneralConstraints, GENERAL_CONSTRAINT_DOF_KEYS } from './constraintDefinitions.js';
import { connectedConstraints } from '../solver/domain/constraintReactions.js';
import { buildFixedDofs, collectPrescribedDofs } from '../solver/domain/supportConstraints.js';
import { memberForceStations } from './memberForceStations.js';
import { resolveRigidDiaphragms } from './diaphragmGroups.js';
import { rigidDiaphragmIssues } from './rigidDiaphragmValidation.js';
import { SIGN_CONVENTION } from './signConvention.js';
import { stableHash } from './stableHash.js';
import { needsGeometricReanalysis } from './elasticPrestress.js';

// One packet describes exactly one solved combination and method. Its identity
// is issued by the host, never inferred from a label or the currently drawn envelope.
export const ELASTIC_PACKET_VERSION = 'sstructures.elastic.v1';
export const ELASTIC_CHANNELS = Object.freeze([
  'summary', 'supports', 'nodes', 'members', 'stations', 'shells', 'links', 'constraints', 'unilateral',
]);
export const ELASTIC_QUERY_CHANNELS = Object.freeze([...ELASTIC_CHANNELS, 'modes', 'shapes']);
const memberKeys = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'];
const reactionKeys = ['rx', 'ry', 'rz', 'rmx', 'rmy', 'rmz'];
const units = Object.freeze({
  length: 'm', translation: 'm', rotation: 'rad', force: 'kN', moment: 'kN.m',
  membrane: 'kN/m', bending: 'kN.m/m', transverseShear: 'kN/m',
});
export function elasticFailure(code) {
  return { ok: false, version: ELASTIC_PACKET_VERSION, code, designTransferAllowed: false };
}
function need(condition, code = 'ELASTIC_RESULT_INVALID') {
  if (!condition) throw Object.assign(new Error(code), { code });
}
function finite(value) {
  need(Number.isFinite(value), 'NONFINITE_ELASTIC_RESULT');
  return value;
}
function vector(value, n = 6) {
  need(Array.isArray(value) && value.length === n);
  // Array.map skips missing entries in a sparse JS array.
  return Array.from(value, finite);
}
const select = (obj, keys) => Object.fromEntries(keys.map(key => [key, finite(obj?.[key])]));

// A pre-v2 checkpoint could pass global equilibrium while booking a
// supported slave's entire reaction as an internal constraint action.
// Some archives omit the rows. Consult both the model and the independent
// first-order solver counts when a Direct result has no counts of its own.
export function needsSupportReactionReanalysis(model, row, linearSolver = null) {
  const actions = row?.constraintActions?.rows;
  const version = row?.summary?.supportReactionRecoveryVersion;
  if (Array.isArray(actions) && actions.length) {
    return version !== 'elastic-support-reactions-v2';
  }
  const hasConstraints = solver => solver?.generalConstraintCount > 0
    || solver?.generalConstraintEquationCount > 0 || solver?.diaphragmCount > 0;
  return !!(actions != null && !Array.isArray(actions) || version || hasConstraints(row?.solver)
    || hasConstraints(linearSolver) || model?.constraints?.length
    || (model?.diaphragms?.length && resolveRigidDiaphragms(model).length));
}

const DIRECT_SOLVER = 'geometric-stiffness-second-order-direct';

// A family can retain a first-order seed alongside a failed or partial Direct
// attempt. An equilibrium PASS alone cannot establish which one is published.
function verifyDirectRun(entry, row, comboId) {
  const ownSource = provenance => provenance?.comboId === comboId
    && provenance.routedMethod === 'direct' && provenance.solverMethod === DIRECT_SOLVER;
  need(entry.method === DIRECT_SOLVER && entry.requestedMethod === 'direct'
    && row.method === 'direct' && row.solverMethod === DIRECT_SOLVER
    && row.pDelta?.enabled === true && row.pDelta.method === 'direct' && row.pDelta.solverMethod === DIRECT_SOLVER
    && entry.combo?.id === comboId && row.combo?.id === comboId
    && ownSource(entry.provenance) && ownSource(row.provenance), 'DIRECT_PDELTA_SOURCE_MISMATCH');
  const count = entry.loadStepCount;
  const complete = state => state?.converged === true && state.loadStepCount === count
    && state.completedLoadSteps === count && state.finalLoadFactor === 1;
  need(entry.converged === true && entry.status === 'converged'
    && Number.isSafeInteger(count) && count > 0
    && [entry.convergence, row.convergence, row.pDelta.convergence].every(complete)
    && [entry.stability, row.stability, row.pDelta.stability].every(check => check?.stable === true)
    && row.recovery?.qualified === true, 'DIRECT_PDELTA_COMBINATION_UNQUALIFIED');
  if (entry.steps != null) {
    need(Array.isArray(entry.steps) && entry.steps.length === count, 'DIRECT_PDELTA_COMBINATION_UNQUALIFIED');
    let lambda = 0;
    for (const [i, step] of entry.steps.entries()) {
      need(step?.step === i + 1 && step.converged === true && Number.isFinite(step.lambda)
        && step.lambda > lambda && step.lambda <= 1, 'DIRECT_PDELTA_COMBINATION_UNQUALIFIED');
      lambda = step.lambda;
    }
    need(lambda === 1, 'DIRECT_PDELTA_COMBINATION_UNQUALIFIED');
  }
}

// Archived equilibrium totals cannot prove that the individual rows survived.
// Match identities against the input, once per document or selection. Never
// cache a verdict between reads of a mutable (possibly restored) result.
const isOneWay = m => ['tensionOnly', 'compressionOnly'].includes(m.behavior || m.type);
const hasReaction = n => !!n.support || n.prescribedDisplacement != null || n.prescribed != null;
const shellNodes = s => s.nodeIds ?? s.nodes?.map(n => n.id) ?? [];
const isRecord = x => x != null && typeof x === 'object' && !Array.isArray(x);
const validId = id => typeof id === 'string' && !!id.trim();
const matchesId = (item, key, id) => !Object.hasOwn(item, key) || item[key] === id;
const indexRows = (rows, code) => {
  need(Array.isArray(rows), code);
  const index = new Map();
  for (const item of rows) {
    need(validId(item?.id) && !index.has(item.id), code);
    index.set(item.id, item);
  }
  return index;
};

function expectedConstraints(model, rigid) {
  if (!model.constraints?.length && !rigid.length) return null;
  // fullDof follows the canonical solver order, not UI input order. Reuse
  // the solver's connected components for overlapping ties and diaphragms.
  const nodes = model.nodes.map(node => ({ node, key: node.id + ':' + stableHash(node) }))
    .sort((a, b) => a.key.localeCompare(b.key)).map(item => item.node);
  const fixed = buildFixedDofs(nodes);
  const general = normalizeGeneralConstraints(model.constraints || [], nodes, { fixedDofs: fixed });
  need(general.ok && collectPrescribedDofs(nodes, fixed).ok, 'CONSTRAINT_ACTION_ROW_INVALID');
  const groups = new Map();
  for (const group of connectedConstraints(nodes, rigid, general.equations)) {
    for (const dof of group.dofs) groups.set(dof, group.id);
  }
  return { nodes, fixed, groups };
}

function expectedRows(model) {
  need(model?.nodes?.length && Array.isArray(model.members), 'ELASTIC_MODEL_REQUIRED');
  const nodes = indexRows(model.nodes, 'DISPLACEMENT_ROWS_INVALID');
  const members = indexRows(model.members.filter(m => !m.generated), 'MEMBER_RESULTS_INCOMPLETE');
  const links = indexRows(model.links || [], 'LINK_RESULT_UNAVAILABLE');
  const shells = [
    ...(model.shells || []), ...(model.slabs || []).filter(item => item.type === 'shell'),
  ].map(s => ({ ...s, id: s.id.trim() }));
  const fem = indexRows(shells, 'SHELL_RESULT_UNAVAILABLE');
  for (const s of shells) {
    if (s.formulation == null || s.formulation === 'equivalent') fem.delete(s.id);
  }
  let supports = 0;
  for (const node of nodes.values()) if (hasReaction(node)) ++supports;
  const unilateral = model.members.filter(m => !m.generated && isOneWay(m));
  need(!rigidDiaphragmIssues(model).length, 'CONSTRAINT_ACTION_ROW_INVALID');
  const rigid = model.diaphragms?.length ? resolveRigidDiaphragms(model) : [];
  const constraints = expectedConstraints(model, rigid);
  return { nodes, supports, members, unilateral, links, shells, fem, rigid, constraints };
}

// The component-based linear solver omits wholly unused nodes. A load,
// restraint, element or kinematic link makes omission an error, even at zero.
function checkExcluded(model, expected, excluded) {
  const missing = new Set(excluded);
  const check = id => need(!missing.has(id), 'DISPLACEMENT_ROWS_INVALID');
  for (const node of model.nodes) {
    if (hasReaction(node) || node.settlement != null) check(node.id);
  }
  for (const edge of model.members) { check(edge.n1); check(edge.n2); }
  for (const edge of expected.links.values()) { check(edge.n1); check(edge.n2); }
  for (const panel of expected.shells) shellNodes(panel).forEach(check);
  for (const load of model.loads || []) check(load.node);
  for (const group of expected.rigid) group.nodeIds.forEach(check);
  for (const group of model.diaphragms || []) if (group.type === 'semiRigid') group.nodeIds?.forEach(check);
  for (const eq of model.constraints || []) {
    check(eq.slave?.node); check(eq.master?.node);
    for (const term of eq.terms || []) check(term.node);
  }
}

function checkActions(actions, expected) {
  const valid = condition => need(condition, 'CONSTRAINT_ACTION_ROW_INVALID');
  const rows = actions?.rows ?? [];
  valid(Array.isArray(rows) && rows.length === (expected?.groups.size ?? 0));
  if (!rows.length) return;
  valid(actions.version === 'p25-constraint-actions-v1' && actions.units?.force === 'kN'
    && actions.units?.moment === 'kN.m' && !actions.recoveryFailure
    && actions.signConvention === 'force applied by constraint to structural DOF');
  const seen = new Set();
  for (const item of rows) {
    const dof = item?.fullDof;
    valid(expected.groups.has(dof) && !seen.has(dof)
      && item.constraintGroup === expected.groups.get(dof)
      && item.nodeId === expected.nodes[Math.floor(dof / 6)].id
      && item.dof === GENERAL_CONSTRAINT_DOF_KEYS[dof % 6]
      && item.supportCoupled === expected.fixed.has(dof));
    seen.add(dof);
    constraintAction(item);
  }
}

function checkUnilateral(row, expected) {
  const state = row.unilateral;
  const valid = condition => need(condition, 'UNILATERAL_STATE_REQUIRED');
  if (!expected.unilateral.length) {
    valid(!state?.enabled && !state?.inactiveMemberIds?.length && !state?.activeMemberIds?.length);
    return new Set();
  }
  valid(state?.enabled === true && state.converged === true && Number.isSafeInteger(state.iterationCount)
    && state.iterationCount > 0 && Number.isFinite(state.tolerance) && state.tolerance >= 0
    && Array.isArray(state.activeMemberIds) && Array.isArray(state.inactiveMemberIds)
    && state.activeMemberIds.length + state.inactiveMemberIds.length === expected.members.size);
  // activeMemberIds covers ordinary frame members as well as one-way trusses.
  const inactive = new Set(state.inactiveMemberIds), active = new Set(state.activeMemberIds);
  valid(inactive.size === state.inactiveMemberIds.length && active.size === state.activeMemberIds.length);
  for (const [id, m] of expected.members) {
    valid(inactive.has(id) ? !active.has(id) && isOneWay(m) : active.has(id));
  }
  const matches = (ids, expectedIds) => Array.isArray(ids) && ids.length === expectedIds.size
    && new Set(ids).size === ids.length && ids.every(id => expectedIds.has(id));
  if (row.recovery?.inactiveMemberIds != null) valid(matches(row.recovery.inactiveMemberIds, inactive));
  if (state.iterations != null) {
    valid(Array.isArray(state.iterations) && state.iterations.length === state.iterationCount);
    const last = state.iterations.at(-1);
    valid(last?.ok === true && matches(last.activeMemberIds, active) && matches(last.inactiveMemberIds, inactive)
      && Array.isArray(last.trials) && last.trials.length === expected.unilateral.length);
    const seen = new Set();
    for (const trial of last.trials) {
      const m = expected.members.get(trial?.memberId);
      valid(m && isOneWay(m) && !seen.has(m.id) && trial.behavior === (m.behavior || m.type)
        && trial.active === active.has(m.id) && Number.isFinite(trial.trialAxial));
      seen.add(m.id);
    }
  }
  return inactive;
}

function checkPanel(id, item, expected, disp) {
  const valid = test => need(test, 'SHELL_RESULT_UNAVAILABLE');
  const panel = expected.fem.get(id);
  valid(panel && item?.ok === true && matchesId(item, 'id', id) && matchesId(item, 'shellId', id)
    && item.formulation === (panel.formulation === 'fem' ? 'shell' : panel.formulation));
  const corners = shellNodes(panel);
  valid(corners.length === 4 && (item.nodeIds == null || (Array.isArray(item.nodeIds) && item.nodeIds.length === 4)));
  // Native shell rows are keyed by ID but need not repeat it inside the row.
  // Verify the reference point and recovered nodal order if available.
  const center = [0, 0, 0];
  if (item.displacement != null) valid(item.displacement.length === 24);
  for (let i = 0; i < 4; ++i) {
    const node = expected.nodes.get(corners[i]);
    valid(node && (item.nodeIds == null || item.nodeIds[i] === node.id));
    center[0] += node.x; center[1] += node.y; center[2] += node.z ?? 0;
    if (item.displacement != null) {
      for (let j = 0; j < 6; ++j) valid(item.displacement[6 * i + j] === disp[node.id][j]);
    }
  }
  if (item.elasticSection != null) {
    valid(center.every((total, i) => item.elasticSection.center?.[i] === total / 4));
  }
}

function checkedRows(row, model, expected, direct) {
  const ids = (table, code) => {
    need(table == null || isRecord(table), code);
    return Object.keys(table || {});
  };
  const nodes = ids(row.disp, 'DISPLACEMENT_ROWS_INVALID');
  const supports = ids(row.reactions, 'SUPPORT_REACTION_ROWS_INVALID');
  const excluded = [];
  need(nodes.length > 0 && nodes.length <= expected.nodes.size, 'DISPLACEMENT_ROWS_INVALID');
  need(supports.length === expected.supports, 'SUPPORT_REACTION_ROWS_INVALID');
  for (const [id, n] of expected.nodes) {
    if (hasReaction(n)) {
      const r = row.reactions[id];
      need(Object.hasOwn(row.reactions, id) && isRecord(r) && matchesId(r, 'id', id) && matchesId(r, 'nodeId', id),
        'SUPPORT_REACTION_ROWS_INVALID');
      for (const key of reactionKeys) finite(r[key]);
    }
    if (!Object.hasOwn(row.disp, id)) {
      need(!direct, 'DISPLACEMENT_ROWS_INVALID');
      excluded.push(id);
      continue;
    }
    const d = row.disp[id];
    need(Array.isArray(d) && d.length === 6 && matchesId(d, 'id', id) && matchesId(d, 'nodeId', id),
      'DISPLACEMENT_ROWS_INVALID');
    for (let i = 0; i < 6; i++) finite(d[i]);
  }
  need(nodes.length + excluded.length === expected.nodes.size, 'DISPLACEMENT_ROWS_INVALID');
  if (excluded.length) checkExcluded(model, expected, excluded);
  checkActions(row.constraintActions, expected.constraints);
  const inactive = checkUnilateral(row, expected);
  const members = ids(row.memberResults, 'MEMBER_RESULTS_INCOMPLETE');
  need(members.length + inactive.size === expected.members.size, 'MEMBER_RESULTS_INCOMPLETE');
  for (const id of members) {
    const item = row.memberResults[id], m = expected.members.get(id);
    need(m && !inactive.has(id) && isRecord(item) && matchesId(item, 'memberId', id) && matchesId(item, 'id', id)
      && matchesId(item, 'n1', m.n1) && matchesId(item, 'n2', m.n2)
      && item.ax?.flexibleStart && matchesId(item.ax.flexibleStart, 'id', m.n1)
      && item.ax?.flexibleEnd && matchesId(item.ax.flexibleEnd, 'id', m.n2)
      && expected.nodes.has(m.n1) && expected.nodes.has(m.n2), 'MEMBER_RESULTS_INCOMPLETE');
  }
  const links = ids(row.linkResults, 'LINK_RESULT_UNAVAILABLE');
  need(links.length === expected.links.size, 'LINK_RESULT_UNAVAILABLE');
  for (const id of links) {
    const item = row.linkResults[id], edge = expected.links.get(id);
    need(edge && item?.id === id && item.ok === true && item.n1 === edge.n1 && item.n2 === edge.n2
      && expected.nodes.has(item.n1) && expected.nodes.has(item.n2), 'LINK_RESULT_UNAVAILABLE');
  }
  const shells = ids(row.shellResults, 'SHELL_RESULT_UNAVAILABLE');
  need(shells.length === expected.fem.size, 'SHELL_RESULT_UNAVAILABLE');
  for (const id of shells) checkPanel(id, row.shellResults[id], expected, row.disp);
  return { row, expected, excluded, inactive, nodes, supports, members, links, shells };
}

function pick(source, payload, model, prepare = () => expectedRows(model)) {
  const { comboId, method } = source;
  need(typeof comboId === 'string' && comboId && !['ENV','ENVELOPE','PDELTA_ENVELOPE'].includes(comboId), 'SINGLE_COMBINATION_REQUIRED');
  need(['off', 'direct'].includes(method), 'ELASTIC_METHOD_UNSUPPORTED');
  const direct = method === 'direct';
  need(source.resultId == null || source.resultId === (direct ? 'PDELTA:' + comboId : comboId),
    'ELASTIC_SOURCE_MISMATCH');
  const family = direct ? payload?.pDelta : payload;
  need(payload?.ok && family?.ok && (!direct || family.method === 'direct'), 'ANALYSIS_NOT_COMPLETED');
  need(Object.hasOwn(family.byCombo || {}, comboId), 'COMBINATION_NOT_FOUND');
  const entry = family.byCombo[comboId];
  const row = direct ? entry?.result : entry;
  need(entry?.ok && row?.ok && !row.isEnvelope && (row.comboId ?? comboId) === comboId
    && (row.combo?.id ?? comboId) === comboId, 'COMBINATION_RESULT_UNAVAILABLE');
  if (direct) {
    verifyDirectRun(entry, row, comboId);
    need(!needsGeometricReanalysis(model ?? payload.model, entry), 'ELASTIC_REANALYSIS_REQUIRED');
  } else need(row.method !== 'direct' && row.solverMethod !== DIRECT_SOLVER && row.pDelta?.method !== 'direct'
    && row.provenance?.routedMethod !== 'direct', 'ELASTIC_METHOD_MISMATCH');
  const s = row.summary;
  if (row.unilateral?.enabled) need(row.unilateral.converged === true, 'UNILATERAL_NOT_CONVERGED');
  need(!needsSupportReactionReanalysis(model ?? payload.model, row, payload.byCombo?.[comboId]?.solver),
    'ELASTIC_REANALYSIS_REQUIRED');
  need(s?.equilibriumStatus === 'PASS' && s.equilibriumOk === true &&
    finite(s.equilibriumResidual) <= finite(s.equilibriumLimit), 'EQUILIBRIUM_NOT_VERIFIED');
  return checkedRows(row, model, prepare(), direct);
}
function equilibrium(row) {
  const s = row.summary;
  return {
    status: s.equilibriumStatus, version: s.equilibriumVersion,
    referencePoint: vector(s.referencePoint, 3),
    applied: vector(s.totalLoadResultant), reaction: vector(s.totalReactionResultant),
    constraints: vector(s.totalConstraintResultant),
    foundationIncludedInReaction: vector(s.totalFoundationReactionResultant),
    geometric: s.geometricStiffnessResultant ? vector(s.geometricStiffnessResultant) : null,
    residual: vector(s.residualResultant), relativeError: finite(s.equilibriumResidual),
    tolerance: finite(s.equilibriumLimit),
    warnings: [...new Set((s.constraintWarnings || []).map(w => typeof w === 'string' ? w : w.code))],
  };
}
function translations(disp) {
  const values = vector(disp);
  const [ux, uy, uz, rx, ry, rz] = values;
  return { ux, uy, uz, rx, ry, rz, magnitude: finite(Math.hypot(ux, uy, uz)) };
}
function station(m, i) {
  need(m.xs?.length && i >= 0 && i < m.xs.length);
  const side = m.stationSides?.[i] ?? 'point';
  need(['left', 'right', 'point'].includes(side));
  return { index: i, x: finite(m.xs[i]), side,
    ...Object.fromEntries(memberKeys.map(k => [k, finite(m[k]?.[i])])) };
}
function peak(m, key) {
  need(m.xs?.length && m[key]?.length === m.xs.length, 'MEMBER_FORCE_DATA_INVALID');
  let at = 0;
  for (let i = 0; i < m.xs.length; ++i) {
    if (Math.abs(finite(m[key][i])) > Math.abs(m[key][at])) at = i;
  }
  return { index: at, x: finite(m.xs[at]), side: m.stationSides?.[at] ?? 'point', value: m[key][at] };
}
// The flexible member can be offset from both node locations. Its solved axes
// and face coordinates are the reference for every station and peak location.
function memberGeometry(id, row) {
  const valid = condition => need(condition, 'MEMBER_FORCE_DATA_INVALID');
  valid((row?.memberId == null || row.memberId === id) && Number.isFinite(row?.L) && row.L > 0
    && Array.isArray(row.xs) && row.xs.length > 1);
  const axes = localAxes(row.ax);
  const coordinates = point => vector([point?.x, point?.y, point?.z === undefined ? 0 : point.z], 3);
  const flexibleStart = coordinates(row.ax.flexibleStart);
  const flexibleEnd = coordinates(row.ax.flexibleEnd);
  const tolerance = 1e-9 * Math.max(1, row.L);
  for (let i = 0; i < 3; ++i) {
    valid(Math.abs(flexibleEnd[i] - flexibleStart[i] - row.L * axes.x[i]) <= tolerance);
  }
  valid(Math.abs(row.xs[0]) <= tolerance && Math.abs(row.xs.at(-1) - row.L) <= tolerance);
  return { localAxes: axes, flexibleStart, flexibleEnd };
}
function member(id, row, modelMember) {
  need(modelMember, 'MEMBER_FORCE_DATA_INVALID');
  const geometry = memberGeometry(id, row);
  need(row.stationSides == null || (Array.isArray(row.stationSides) && row.stationSides.length === row.xs.length),
    'MEMBER_FORCE_DATA_INVALID');
  for (const [index, x] of row.xs.entries()) {
    const side = row.stationSides?.[index] ?? 'point';
    const prior = row.xs[index - 1];
    need(Number.isFinite(x) && ['point', 'left', 'right'].includes(side)
      && (!index || x > prior || (x === prior && row.stationSides?.[index - 1] === 'left' && side === 'right')),
    'MEMBER_FORCE_DATA_INVALID');
  }
  return { id, from: modelMember.n1, to: modelMember.n2, material: modelMember.matId, section: modelMember.secId,
    ...geometry, length: finite(row.L), stationCount: row.xs.length, start: station(row, 0), end: station(row, row.xs.length - 1),
    // Independent maxima are not a force vector.
    absolutePeaks: Object.fromEntries(memberKeys.map(key => [key, peak(row, key)])) };
}
function localAxes(frame) {
  const x = vector(frame?.x, 3), y = vector(frame?.y, 3), z = vector(frame?.z, 3);
  const xy = x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const tolerance = 1e-8;
  need([x, y, z].every(v => Math.abs(Math.hypot(...v) - 1) <= tolerance)
    && Math.abs(xy) <= tolerance && cross.every((v, i) => Math.abs(v - z[i]) <= tolerance),
  'ELASTIC_RESULT_AXES_INVALID');
  return { x, y, z };
}

const shellGroups = { N: ['Nx', 'Ny', 'Nxy'], M: ['Mx', 'My', 'Mxy'], Q: ['Qx', 'Qy'] };
const shellUnits = { N: units.membrane, M: units.bending, Q: units.transverseShear };
function shellSection(row) {
  const s = row.elasticSection;
  if (s == null) return null; // Earlier membrane results carry only resultants.
  const valid = condition => need(condition, 'SHELL_SECTION_INVALID');
  valid(s.status === 'AVAILABLE' && s.designTransferAllowed === false && s.reason === null);
  valid(s.location === 'center' && finite(s.xi) === 0 && finite(s.eta) === 0);
  valid(typeof s.qualification === 'string'
    && (s.qualificationReason === null || typeof s.qualificationReason === 'string'));
  const result = {
    status: s.status, reason: null, location: s.location, xi: s.xi, eta: s.eta,
    center: vector(s.center, 3), axes: localAxes(s.axes), units: { ...shellUnits },
    unavailableReasons: {}, qualification: s.qualification, qualificationReason: s.qualificationReason,
    designTransferAllowed: false,
  };
  for (const [group, keys] of Object.entries(shellGroups)) {
    valid(s.units?.[group] === shellUnits[group]);
    const missing = group === 'N' ? row.formulation === 'plate' : row.formulation === 'membrane';
    if (missing) {
      const reason = s.unavailableReasons?.[group];
      valid(typeof reason === 'string' && reason.length > 0 && keys.every(k => s[k] === null));
      result.unavailableReasons[group] = reason;
      for (const key of keys) result[key] = null;
    } else {
      valid(s.unavailableReasons?.[group] == null);
      Object.assign(result, select(s, keys));
    }
  }
  return result;
}

function shell(id, row) {
  need(row?.ok === true, 'SHELL_RESULT_UNAVAILABLE');
  const forms = { membrane: 'QM6-EAS', plate: 'MITC4', shell: 'QM6-EAS+MITC4' };
  need(Object.hasOwn(forms, row.formulation) && forms[row.formulation] === row.elementFormulation,
    'SHELL_SECTION_INVALID');
  const recovery = shellSection(row);
  const membrane = row.resultants ? select(row.resultants, shellGroups.N) : null;
  if (membrane && recovery) {
    need(shellGroups.N.every(k => membrane[k] === recovery[k]), 'SHELL_SECTION_INVALID');
  }
  return { id, formulation: row.formulation, elementFormulation: row.elementFormulation,
    membrane, recovery, reviewRequired: true };
}

function link(id, row) {
  need(row?.ok === true && row.id === id && row.frame?.ok === true, 'LINK_RESULT_UNAVAILABLE');
  return { id, from: row.n1, to: row.n2, basicDeformation: vector(row.basicDeformation),
    basicForce: vector(row.basicForce), globalEndForce: vector(row.globalEndForce, 12),
    strainEnergy: finite(row.strainEnergy), localAxes: localAxes(row.frame) };
}

function constraintAction(value) {
  const amplification = value?.reactionAmplification == null ? null : finite(value.reactionAmplification);
  need(typeof value?.supportCoupled === 'boolean' && typeof value.selfEquilibrating === 'boolean'
    && typeof value.constraintGroup === 'string' && value.constraintGroup
    && (!value.supportCoupled || value.reactionSeparated === true)
    && (amplification === null || (value.supportCoupled && amplification >= 1)),
  'CONSTRAINT_ACTION_ROW_INVALID');
  return { nodeId: value.nodeId, dof: value.dof, force: finite(value.force),
    supportCoupled: value.supportCoupled, reactionSeparated: value.reactionSeparated === true,
    reactionAmplification: amplification, selfEquilibrating: value.selfEquilibrating, constraintGroup: value.constraintGroup };
}
function pageOf(view, model, channel, offset, limit) {
  const { row, expected, inactive } = view;
  const source = { supports: row.reactions, nodes: row.disp, members: row.memberResults,
    shells: row.shellResults, links: row.linkResults }[channel];
  const data = channel === 'unilateral' ? expected.unilateral :
    channel === 'constraints' ? row.constraintActions?.rows || [] :
    channel === 'members' ? (model.members.length === view.members.length ? model.members
      : model.members.filter(m => !m.generated && !inactive.has(m.id))) : view[channel];
  const rows = data.slice(offset, offset + limit).map(item => {
    if (channel === 'unilateral') return {
      id: item.id, from: item.n1, to: item.n2, behavior: item.behavior || item.type,
      active: !inactive.has(item.id), iterationCount: row.unilateral.iterationCount,
      tolerance: row.unilateral.tolerance, toleranceUnit: 'kN',
    };
    if (channel === 'constraints') return constraintAction(item);
    if (channel === 'members') return member(item.id, source[item.id], item);
    if (channel === 'supports') return { id: item, ...select(source[item], reactionKeys) };
    if (channel === 'nodes') return { id: item, ...translations(source[item]) };
    if (channel === 'shells') return shell(item, source[item]);
    return link(item, source[item]);
  });
  const total = data.length;
  return { rows, page: { offset, limit, total, nextOffset: offset + rows.length < total ? offset + rows.length : null } };
}
function summary(view, model, payload, source, document) {
  const { row, inactive, excluded } = view;
  let maximum = null;
  for (const id of view.nodes) {
    const disp = row.disp[id];
    const magnitude = finite(Math.hypot(disp[0], disp[1], disp[2]));
    if (!maximum || magnitude > maximum.magnitude) maximum = { id, magnitude };
  }
  need(maximum, 'DISPLACEMENTS_REQUIRED');
  Object.assign(maximum, translations(row.disp[maximum.id]));
  const eq = equilibrium(row);
  const factors = Object.entries(row.combo?.factors || {}).map(([id, factor]) => ({ id, factor: finite(factor) }));
  const entry = source.method === 'direct' ? payload.pDelta.byCombo[source.comboId] : null;
  const flags = new Set();
  for (const group of [
    eq.warnings, payload.shellFemQualification?.blockers, payload.validation?.warnings,
    row.warnings, row.solver?.warnings, row.summary.warnings,
    entry?.compatibility?.limitationCodes, entry?.designEligibility?.limitationCodes,
    row.provenance?.limitationCodes, row.pDelta?.limitationCodes,
  ]) {
    if (!Array.isArray(group)) continue;
    for (const warning of group) {
      if (warning?.comboId != null && warning.comboId !== source.comboId) continue;
      const code = typeof warning === 'string' ? warning : warning?.code;
      if (typeof code === 'string' && code.trim()) flags.add(code);
    }
  }
  if (row.summary.designBlocked) flags.add('ANALYSIS_DESIGN_BLOCKED');
  if (excluded.length) flags.add('EXCLUDED_UNCONNECTED_NODES');
  return {
    name: row.combo?.name ?? row.combo?.id ?? null, combinationType: row.combo?.type ?? null, factors,
    ...(entry ? { direct: {
      solverMethod: row.solverMethod, converged: entry.converged, stable: entry.stability.stable,
      completedLoadSteps: entry.convergence.completedLoadSteps, loadStepCount: entry.loadStepCount,
      finalLoadFactor: entry.convergence.finalLoadFactor,
      ...(entry.tangent?.elasticGeometricStiffness ? {
        elasticGeometricStiffness: entry.tangent.elasticGeometricStiffness,
        timoshenkoConsistentCount: entry.tangent.timoshenkoConsistentCount,
      } : {}),
    } } : {}),
    supportReactionRecoveryVersion: row.summary.supportReactionRecoveryVersion ?? null,
    counts: { nodes: view.nodes.length, supports: view.supports.length, members: view.members.length,
      shells: view.shells.length, links: view.links.length, unilateral: view.expected.unilateral.length,
      inactive: inactive.size, constraints: row.constraintActions?.rows?.length || 0,
      diaphragms: model.diaphragms?.length || 0, excludedNodes: excluded.length },
    excludedNodeIds: document ? excluded : excluded.slice(0, 25),
    maximum, equilibrium: eq, warnings: [...flags],
  };
}
function project(view, model, payload, source, channel, memberId, offset, limit, document = false) {
  const base = { ok: true, version: ELASTIC_PACKET_VERSION, source: { ...source }, channel,
    units: { ...units }, globalAxes: 'XYZ', globalAxisDirections: { ...SIGN_CONVENTION.globalAxes },
    memberAxes: 'local-i-to-j', axialPositive: 'tension',
    stationOrigin: 'flexible-i', signConvention: 'solver-native', designTransferAllowed: false };
  if (channel === 'summary') return { ...base, summary: summary(view, model, payload, source, document) };
  if (channel === 'stations') {
    const item = view.expected.members.get(memberId);
    need(item, 'MEMBER_NOT_FOUND');
    need(!view.inactive.has(memberId), 'INACTIVE_MEMBER');
    const data = memberForceStations(payload, { memberId, comboId: source.comboId, offset, limit }, source.method === 'direct');
    need(data.ok, data.code);
    return { ...base, memberId, from: item.n1, to: item.n2, ...memberGeometry(memberId, view.row.memberResults[memberId]),
      length: data.length, rows: data.stations, page: { offset, limit, total: data.total,
        nextOffset: data.truncated ? offset + data.stations.length : null } };
  }
  return { ...base, ...pageOf(view, model, channel, offset, limit) };
}

export function projectElasticResult(model, payload, source, query = {}) {
  try {
    const { channel = 'summary', offset = 0, limit = 20, memberId } = query;
    need(ELASTIC_CHANNELS.includes(channel), 'INVALID_CHANNEL');
    need(Number.isSafeInteger(offset) && offset >= 0 && Number.isSafeInteger(limit) && limit > 0 && limit <= 25, 'INVALID_PAGE');
    return project(pick(source, payload, model), model, payload, source, channel, memberId, offset, limit);
  } catch (error) { return elasticFailure(error.code || 'ELASTIC_RESULT_INVALID'); }
}

export function staticCandidates(payload, origin, model) {
  if (!payload || typeof payload !== 'object') return [];
  const sources = [];
  model ??= payload.model;
  let expected;
  const prepare = () => expected ??= expectedRows(model);
  for (const method of ['off', 'direct']) {
    const family = method === 'off' ? payload : payload.pDelta;
    if (!family?.byCombo || (method === 'direct' && family.method !== 'direct')) continue;
    for (const comboId of Object.keys(family.byCombo)) {
      const source = { ...origin, method, comboId, resultId: method === 'direct' ? 'PDELTA:' + comboId : comboId };
      try {
        pick(source, payload, model, prepare);
        sources.push({ ...source, available: true });
      } catch (err) {
        sources.push({ ...source, available: false, code: err.code || 'ELASTIC_RESULT_INVALID' });
      }
    }
  }
  return sources;
}

// Project once at the retention boundary. Never clone the complete solver
// object (or a checkpoint) merely to prepare a small paper report.
export function projectElasticDocument(model, payload, source, query = {}) {
  try {
    const view = pick(source, payload, model);
    const { memberId } = query;
    const header = project(view, model, payload, source, 'summary', memberId, 0, 25, true);
    const counts = header.summary.counts;
    need(counts.nodes + counts.excludedNodes + counts.supports + counts.members * 2 + counts.shells
      + counts.links + counts.constraints + counts.unilateral <= 3000, 'REPORT_SCOPE_TOO_LARGE');
    const document = { ...header, project: String(model.projectName || model.meta?.name || model.name || ''),
      memberId: memberId ?? null, tables: {} };
    for (const channel of ['supports', 'nodes', 'members', 'shells', 'links', 'constraints', 'unilateral']) {
      document.tables[channel] = pageOf(view, model, channel, 0, counts[channel]).rows;
    }
    if (memberId != null) {
      const rows = [];
      let offset = 0;
      do {
        const batch = project(view, model, payload, source, 'stations', memberId, offset, 25);
        need(batch.page.total <= 3000, 'REPORT_SCOPE_TOO_LARGE');
        document.stationAxes = batch.localAxes;
        rows.push(...batch.rows);
        offset = batch.page.nextOffset;
      } while (offset != null);
      document.tables.stations = rows;
    }
    for (const row of document.tables.nodes) {
      const n = view.expected.nodes.get(row.id);
      if (n && [n.x,n.y,n.z].every(Number.isFinite)) row.point = [n.x,n.y,n.z];
    }
    document.documentHash = elasticDocumentHash(document);
    return document;
  } catch (error) { return elasticFailure(error.code || 'ELASTIC_RESULT_INVALID'); }
}
