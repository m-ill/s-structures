import { stableHash } from '../core/stableHash.js';
import { diaphragmNumber } from '../core/diaphragmContract.js';
import { diaphragmNodeIds } from '../core/diaphragmGroupSource.js';
import { RIGID_PLANE_TOLERANCE } from '../core/rigidDiaphragmValidation.js';
import { STORY_TOLERANCE } from '../core/storyLevels.js';
import { applyModelChangeSet } from './transaction.js';

export const PHASE13_PRACTICAL_EDITORS_VERSION = 'p13-m5-practical-editors-v2';

const EDITABLE_FIELDS = Object.freeze({
  members: new Set(['matId', 'secId', 'role', 'localAxis', 'releases', 'offsets', 'insertionPoint', 'rigidFactor', 'partialFixity', 'panelZone', 'tapered']),
  nodes: new Set(['support', 'spring', 'settlement', 'prescribedDisplacement', 'storyId']),
  stories: new Set(['name', 'elevation', 'z', 'height', 'locked', 'visible']),
  diaphragms: new Set(['name', 'type', 'masterNodeId', 'nodeIds', 'storyId']),
});

function tableEditPlan(model, input) {
  const collection = String(input.collection || '');
  const rows = model[collection];
  const errors = [];
  const fields = Object.hasOwn(EDITABLE_FIELDS, collection) ? EDITABLE_FIELDS[collection] : null;
  if (!Array.isArray(rows) || !fields) errors.push({ code: 'EDITOR_COLLECTION_UNSUPPORTED', collection });
  const ids = new Set(Array.isArray(input.ids) ? input.ids.map(String) : []);
  const patch = clone(input.patch || {});
  if (!ids.size) errors.push({ code: 'EDITOR_SELECTION_REQUIRED' });
  if (Object.keys(patch).some((key) => ['id', 'version'].includes(key))) errors.push({ code: 'EDITOR_IMMUTABLE_FIELD', fields: Object.keys(patch) });
  const unsupportedFields = Object.keys(patch).filter((key) => !fields?.has(key));
  if (unsupportedFields.length) errors.push({ code: 'EDITOR_FIELD_UNSUPPORTED', fields: unsupportedFields });
  if (containsNonFinite(patch)) errors.push({ code: 'EDITOR_NON_FINITE_VALUE' });
  const missing = [...ids].filter((id) => !Array.isArray(rows) || !rows.some((row) => row?.id === id));
  if (missing.length) errors.push({ code: 'EDITOR_OBJECT_NOT_FOUND', ids: missing });
  if (collection === 'diaphragms') {
    if (Object.hasOwn(patch, 'masterNodeId') && patch.masterNodeId == null) errors.push({ code: 'DIAPHRAGM_MASTER_MISSING' });
    if (Object.hasOwn(patch, 'nodeIds') && !Array.isArray(patch.nodeIds)) errors.push({ code: 'DIAPHRAGM_INVALID_NODES' });
    if (Object.hasOwn(patch, 'type') && patch.type !== 'rigid') errors.push({ code: 'DIAPHRAGM_EDIT_UNSUPPORTED' });
  }
  const changes = errors.length ? [] : [...ids].map((id) => ({ op: 'update', collection, id, patch }));
  return { selection: { collection, ids: [...ids] }, patch, changes, errors };
}

export function previewPhase13TableEdit(model, input = {}) {
  const { selection, patch, changes, errors } = tableEditPlan(model, input);
  if (changes.length && affectsDiaphragms(model, changes)) {
    errors.push(...applyModelChangeSet(model, changes, editorValidation(model, changes)).errors);
  }
  return deepFreeze({
    version: PHASE13_PRACTICAL_EDITORS_VERSION,
    status: errors.length ? 'blocked' : 'ready',
    sourceHash: stableHash(model).slice(0, 24),
    selection,
    patch,
    changes: errors.length ? [] : changes,
    errors,
  });
}

export function applyPhase13TableEdit(model, preview, options = {}) {
  const plan = preview?.status === 'ready' && tableEditPlan(model, { ...preview.selection, patch: preview.patch });
  if (!plan || plan.errors.length || preview.sourceHash !== stableHash(model).slice(0, 24)
      || !Array.isArray(preview.changes) || stableHash(plan.changes) !== stableHash(preview.changes)) {
    return { ok: false, changed: false, model, errors: [{ code: 'EDITOR_PREVIEW_BLOCKED_OR_STALE' }] };
  }
  return applyModelChangeSet(model, { id: 'p13-table-edit', name: `Edit ${plan.selection.collection}`, changes: plan.changes }, editorValidation(model, plan.changes, options.validate));
}

export function previewPhase13StoryGeneration(model, levels = []) {
  const sorted = levels.map((row, index) => ({
    id: String(row.id || `S${index + 1}`),
    name: row.name || row.id || `Story ${index + 1}`,
    elevation: Number(row.elevation ?? row.z),
    z: Number(row.elevation ?? row.z),
  })).sort((a, b) => a.elevation - b.elevation);
  const errors = [];
  if (sorted.some((row) => !Number.isFinite(row.elevation))) errors.push({ code: 'STORY_ELEVATION_INVALID' });
  if (new Set(sorted.map((row) => row.id)).size !== sorted.length) errors.push({ code: 'STORY_ID_DUPLICATE' });
  if (sorted.some((row, index) => index && row.elevation <= sorted[index - 1].elevation)) errors.push({ code: 'STORY_ELEVATION_ORDER_INVALID' });
  const stories = sorted.map((row, index) => ({ ...row, height: index ? row.elevation - sorted[index - 1].elevation : row.elevation }));
  const changes = errors.length ? [] : diff(model.stories || [], stories, 'stories');
  if (changes.length && affectsDiaphragms(model, changes)) {
    errors.push(...applyModelChangeSet(model, changes, editorValidation(model, changes)).errors);
  }
  return deepFreeze({
    version: 'p13-m5-story-generation-v1',
    status: errors.length ? 'blocked' : 'ready',
    sourceHash: stableHash(model).slice(0, 24),
    errors,
    stories,
    changes: errors.length ? [] : changes,
  });
}

export function applyPhase13StoryGeneration(model, preview, options = {}) {
  if (preview?.status !== 'ready' || preview.sourceHash !== stableHash(model).slice(0, 24)) {
    return { ok: false, changed: false, model, errors: [{ code: 'STORY_PREVIEW_BLOCKED_OR_STALE' }] };
  }
  return applyModelChangeSet(model, { id: 'p13-story-generation', name: 'Generate stories', changes: preview.changes }, editorValidation(model, preview.changes, options.validate));
}

function affectsDiaphragms(model, changes) {
  return changes.some(({ collection, patch }) => collection === 'diaphragms' || (model.diaphragms?.length && (
    (collection === 'nodes' && Object.hasOwn(patch || {}, 'storyId')) ||
    (collection === 'stories' && (!patch || Object.hasOwn(patch, 'z') || Object.hasOwn(patch, 'elevation')))
  )));
}

// The transaction validator also runs on apply. A caller's own validation
// augments the editor rules and cannot bypass them.
function editorValidation(model, changes, validate) {
  if (!affectsDiaphragms(model, changes)) return { validate };
  return {
    validate(next) {
      const check = checkDiaphragms(next, model, changes);
      if (!check.ok) return { ok: false, errors: check.issues };
      return validate?.(next) ?? { ok: true };
    },
  };
}

function uniqueIndex(rows) {
  const index = new Map();
  for (const row of rows) if (row) index.set(row.id, index.has(row.id) ? null : row);
  return index;
}

const validId = value => typeof value === 'string' && !!value && value.trim() === value;
const editorId = value => typeof value === 'string' ? value.trim() : '';
const validRef = value => validId(value) || Number.isFinite(value);
const editorRef = value => Number.isFinite(value) ? value : editorId(value);

export function validatePhase13Diaphragms(model = {}) {
  return checkDiaphragms(model);
}

function checkDiaphragms(model, previous = {}, changes = []) {
  const rows = model.diaphragms || [];
  const nodes = uniqueIndex(rows.length ? model.nodes || [] : []);
  const stories = uniqueIndex(model.stories || []);
  const byNode = new Map();
  for (const story of stories.values()) {
    if (!Array.isArray(story?.nodeIds)) continue;
    for (const id of story.nodeIds) byNode.set(id, byNode.has(id) ? null : story.id);
  }
  const prior = uniqueIndex(previous.diaphragms || []);
  const edited = new Set(changes.filter(change => change.collection === 'diaphragms').map(change => change.id));
  const assignments = new Map();
  const graph = new Map();
  const seen = new Set();
  const issues = [];
  for (const item of rows) {
    const row = item || {};
    const diaphragmId = typeof row.id === 'string' ? row.id : null;
    const add = (code, details = {}) => issues.push({ code, diaphragmId, ...details });
    if (!validId(diaphragmId)) add('DIAPHRAGM_ID_REQUIRED');
    else if (seen.has(diaphragmId)) add('DIAPHRAGM_DUPLICATE_ID');
    seen.add(diaphragmId);

    const type = row.type ?? 'rigid';
    const master = row.masterNodeId;
    const old = prior.get(diaphragmId);
    if (edited.has(diaphragmId)) {
      if (type !== 'rigid' || (old?.type ?? 'rigid') !== 'rigid' ||
          (row.inPlaneStiffness != null && row.inPlaneStiffness !== old?.inPlaneStiffness)) add('DIAPHRAGM_EDIT_UNSUPPORTED');
      if (old?.masterNodeId != null && master == null) add('DIAPHRAGM_MASTER_MISSING');
    }
    if (!['rigid', 'semiRigid'].includes(type) || (type === 'semiRigid' && master != null)) add('DIAPHRAGM_TYPE_UNSUPPORTED');
    if (type === 'semiRigid' && !(diaphragmNumber(row.inPlaneStiffness) > 0)) add('DIAPHRAGM_STIFFNESS_INVALID');
    if (row.center != null && ['x', 'y'].some(key => diaphragmNumber(row.center[key]) == null)) add('DIAPHRAGM_INVALID_CENTER');

    const ids = diaphragmNodeIds(row, model);
    if (ids.length < 2) add(master != null ? 'DIAPHRAGM_SLAVES_REQUIRED' : 'DIAPHRAGM_INVALID_NODES');
    const members = new Set();
    for (const [i, id] of ids.entries()) {
      const nodeId = validRef(id) ? id : null;
      const isMaster = master != null && i === 0;
      if (nodeId == null || !nodes.get(id)) add(isMaster ? 'DIAPHRAGM_MASTER_MISSING' : 'DIAPHRAGM_NODE_MISSING', { nodeId });
      if (nodeId == null) continue;
      if (!isMaster && id === master) add('DIAPHRAGM_MASTER_IS_SLAVE', { nodeId });
      else if (members.has(id)) add('DIAPHRAGM_NODE_DUPLICATE', { nodeId });
      if (members.has(id)) continue;
      members.add(id);
      if (assignments.has(id)) add('DIAPHRAGM_NODE_OVERLAP', { nodeId, otherId: assignments.get(id) });
      else assignments.set(id, diaphragmId);
      if (!isMaster && validRef(master)) graph.set(id, master);
    }
    checkStory(row, [...members].map(id => nodes.get(id)).filter(Boolean), stories, byNode, add);
  }
  const visited = new Set();
  for (const start of graph.keys()) {
    const path = new Set();
    let current = start;
    while (graph.has(current) && !visited.has(current)) {
      if (path.has(current)) { issues.push({ code: 'DIAPHRAGM_ASSIGNMENT_CYCLE', nodeId: current }); break; }
      path.add(current);
      current = graph.get(current);
    }
    for (const id of path) visited.add(id);
  }
  return deepFreeze({ version: 'p13-m5-diaphragm-validation-v1', ok: !issues.length, status: issues.length ? 'blocked' : 'ready', issues, assignedNodeCount: assignments.size });
}

function checkStory(row, points, stories, byNode, add) {
  // A reference-only editor model may omit all coordinates and the story catalog.
  const hasPlan = points.some(node => 'x' in node || 'y' in node);
  const located = hasPlan || points.some(node => 'z' in node);
  let storyId = row.storyId;
  let firstZ;
  for (const node of points) {
    const nodeId = node.id;
    if (byNode.get(nodeId) === null) add('DIAPHRAGM_STORY_OVERLAP', { nodeId });
    for (const label of [node.storyId, byNode.get(nodeId)]) {
      if (label == null) continue;
      storyId ??= label;
      if (label !== storyId) add('DIAPHRAGM_STORY_MISMATCH', { nodeId });
    }
    if (!located) continue;
    const z = diaphragmNumber(node.z);
    if (z == null || (hasPlan && ['x', 'y'].some(key => diaphragmNumber(node[key]) == null))) {
      add('DIAPHRAGM_INVALID_NODES', { nodeId });
      continue;
    }
    firstZ ??= z;
    if (Math.abs(z - firstZ) > RIGID_PLANE_TOLERANCE) add('DIAPHRAGM_NONPLANAR', { nodeId });
  }
  const story = stories.get(storyId);
  if (storyId != null && (!validRef(storyId) || (!story && (stories.size || (located && row.storyId != null))))) {
    add('DIAPHRAGM_STORY_MISSING', { storyId: validRef(storyId) ? storyId : null });
  }
  if (story?.nodeIds != null && points.some(node => byNode.get(node.id) !== storyId)) add('DIAPHRAGM_STORY_MISMATCH', { storyId });
  // Imported v2 records may have stored 0 for an unused level. Check z
  // only when it was actually used to resolve the group. Always check the
  // selected points and their story, including on a table edit.
  const selectsZ = row.nodeIds == null && row.slaveNodeIds == null && row.masterNodeId == null && row.storyId == null;
  const elevations = [selectsZ ? row.z : null, story?.z, story?.elevation, story?.topZ].filter(value => value != null);
  if (elevations.some(value => diaphragmNumber(value) == null ||
    (firstZ != null && Math.abs(Number(value) - firstZ) > STORY_TOLERANCE))) add('DIAPHRAGM_STORY_MISMATCH');
}

function diaphragmEditPlan(model, input) {
  const id = editorId(input.id);
  const rows = model.diaphragms || [];
  const existing = rows.find(row => row?.id === id);
  const list = input.nodeIds ?? input.slaveNodeIds;
  const value = {
    ...clone(existing),
    id,
    name: String(input.name || existing?.name || id),
    type: input.type == null ? 'rigid' : String(input.type),
    masterNodeId: editorRef(input.masterNodeId),
    nodeIds: Array.isArray(list) ? list.map(editorRef) : [],
    storyId: input.storyId == null ? existing?.storyId ?? null : editorRef(input.storyId),
  };
  delete value.slaveNodeIds;
  if (input.z != null) value.z = clone(input.z);
  if (input.inPlaneStiffness != null) value.inPlaneStiffness = clone(input.inPlaneStiffness);
  const changes = [{ op: existing ? 'replace' : 'add', collection: 'diaphragms', id, value }];
  return { value, changes, existing };
}

export function previewPhase13DiaphragmAssignment(model = {}, input = {}) {
  const { value, changes, existing } = diaphragmEditPlan(model, input);
  const rows = model.diaphragms || [];
  const diaphragms = existing ? rows.map(row => row === existing ? value : row) : [...rows, value];
  const validation = checkDiaphragms({ ...model, diaphragms }, model, changes);
  return deepFreeze({
    version: 'p13-m5-diaphragm-preview-v1',
    status: validation.status,
    sourceHash: stableHash(model).slice(0, 24),
    value,
    changes: validation.ok ? changes : [],
    errors: validation.issues,
    validation,
  });
}

export function applyPhase13DiaphragmAssignment(model, preview) {
  const plan = preview?.value && diaphragmEditPlan(model, preview.value);
  if (preview?.status !== 'ready' || preview.sourceHash !== stableHash(model).slice(0, 24)
      || !plan || preview.changes?.length !== 1 || stableHash(plan.changes) !== stableHash(preview.changes)) {
    return { ok: false, changed: false, model, errors: [{ code: 'DIAPHRAGM_PREVIEW_BLOCKED_OR_STALE' }] };
  }
  return applyModelChangeSet(model, { id: 'p13-diaphragm-assignment', name: 'Assign diaphragm', changes: plan.changes }, editorValidation(model, plan.changes));
}

export function buildPhase13EditorSelection(type, ids = [], source = 'table') {
  return Object.freeze({ version: 'p13-m5-editor-selection-v1', type: String(type), ids: [...new Set(ids.map(String))], source });
}

function diff(before, after, collection) {
  const a = new Map(before.map((row) => [row.id, row]));
  const b = new Map(after.map((row) => [row.id, row]));
  const changes = [];
  for (const [id] of a) if (!b.has(id)) changes.push({ op: 'remove', collection, id });
  for (const [id, row] of b) changes.push(a.has(id) ? { op: 'replace', collection, id, value: row } : { op: 'add', collection, id, value: row });
  return changes;
}

function containsNonFinite(value) {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (Array.isArray(value)) return value.some(containsNonFinite);
  if (value && typeof value === 'object') return Object.values(value).some(containsNonFinite);
  return false;
}

function clone(value) {
  return value == null ? value : (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}
