import { stableHash } from '../core/stableHash.js';
import { DESIGN_INPUT_UNITS, fail, finiteJson, object, stageDesignInputCommand } from './designInputCommands.js';
import { GEOMETRY_COLLECTIONS } from './geometryImpact.js';

const fields = {
  nodes: ['x', 'y', 'z', 'storyId', 'support', 'fix', 'spring', 'settlement'],
  members: ['n1', 'n2', 'storyId'],
  stories: ['name', 'index', 'elevation', 'z', 'baseZ', 'topZ', 'height', 'nodeIds'],
  loads: ['node', 'member'],
};
const creationFields = {
  nodes: ['grid', 'mass', 'origin'],
  members: ['type', 'role', 'matId', 'secId', 'design', 'releases', 'localAxis', 'origin'],
  stories: [],
};

function checkId(id) {
  if (typeof id !== 'string' || !id || id !== id.trim() || id.length > 128 || /[\x00-\x1f<>'"\\]/.test(id)
    || Object.hasOwn(Object.prototype, id) || id === 'prototype') fail('IDENTIFIER_REQUIRED');
}

function checkMember(row) {
  for (const key of ['n1', 'n2', 'matId', 'secId']) checkId(row[key]);
  if (row.design != null) {
    object(row.design, ['role', 'storyId', 'gridX', 'gridY', 'span']);
    if (row.design.storyId != null) checkId(row.design.storyId);
  }
  if (row.localAxis != null) {
    const { refVector, roll, strongAxis } = row.localAxis;
    object(row.localAxis, ['refVector', 'roll', 'strongAxis']);
    if ((roll != null && !Number.isFinite(roll)) || (strongAxis != null && !['y', 'z'].includes(strongAxis))
      || (refVector != null && (!Array.isArray(refVector) || refVector.length !== 3
        || !refVector.every(Number.isFinite) || Math.hypot(...refVector) < 1e-9))) fail('INVALID_LOCAL_AXIS');
  }
}

function checkStory(row, add) {
  if (add && !Number.isFinite(row.elevation ?? row.z ?? row.topZ)) fail('STORY_ELEVATION_INVALID');
  for (const key of ['elevation', 'z', 'baseZ', 'topZ', 'height', 'index']) {
    if (key in row && !Number.isFinite(row[key])) fail('STORY_ELEVATION_INVALID');
  }
  if (row.nodeIds != null) {
    if (!Array.isArray(row.nodeIds) || new Set(row.nodeIds).size !== row.nodeIds.length) fail('INVALID_STORY_NODES');
    row.nodeIds.forEach(checkId);
  }
}

// Use the existing design input contract for units, directions and ranges.
// Resolve references after all changes are staged, independent of batch order.
export function validateAddedLoads(next, changes) {
  const added = changes.filter((row) => row.collection === 'loads' && row.op === 'add');
  if (!added.length) return;
  const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
  const nodes = byId(next.nodes), members = byId(next.members), loads = byId(next.loads);
  for (const change of added) {
    const value = loads.get(change.id);
    const scratch = {
      nodes: nodes.has(value.node) ? [nodes.get(value.node)] : [],
      members: members.has(value.member) ? [members.get(value.member)] : [],
      loadCases: next.loadCases, loads: [],
    };
    stageDesignInputCommand(scratch, { type: 'load', mode: 'create', value }, {}, []);
    Object.assign(value, scratch.loads[0]);
    change.value = value;
  }
}

function normalizeChange(input, model) {
  const { collection, op } = input || {};
  if (!GEOMETRY_COLLECTIONS.includes(collection) || !['add', 'update', 'remove'].includes(op)) fail('UNSUPPORTED_CHANGE');
  const add = op === 'add', key = add ? 'value' : 'patch';
  object(input, ['collection', 'op', 'id', ...(op === 'remove' ? [] : [key])]);
  const id = input.id ?? (add && input.value?.id);
  checkId(id);
  if (op === 'remove') return { collection, op, id };
  const row = input[key];
  if (!row || typeof row !== 'object' || Array.isArray(row) || !Object.keys(row).length) fail('CHANGE_VALUE_REQUIRED');
  if ('id' in row && (!add || row.id !== id)) fail('ID_MISMATCH');
  if (collection === 'loads') {
    if (!add) {
      // Re-route the existing load without changing its magnitude or provenance.
      object(row, fields.loads);
      const target = 'node' in row ? 'node' : 'member';
      if (Object.keys(row).length !== 1 || !model.loads.some((load) => load.id === id && load[target])) fail('LOAD_TARGET_MISMATCH');
      checkId(row[target]);
    }
    return { collection, op, id, [key]: row };
  }
  object(row, add ? [...fields[collection], 'id', ...creationFields[collection]] : fields[collection]);
  for (const field of ['storyId', 'n1', 'n2']) if (field in row && row[field] != null) checkId(row[field]);
  if (collection === 'nodes') {
    for (const axis of ['x', 'y', 'z']) {
      if ((axis in row || (add && axis !== 'z')) && !Number.isFinite(row[axis])) fail('BAD_NODE_COORDS');
    }
  } else if (collection === 'members' && add) checkMember(row);
  else if (collection === 'stories') checkStory(row, add);
  return { collection, op, id, [key]: row };
}

// Arrays are additive, including on a populated project. Deletion and edits
// always require explicit targets and cannot be implied by a missing row.
export function geometryChanges(model, request) {
  finiteJson(request);
  object(request, ['requestId', 'units', 'inputHash', 'sessionId', 'modelId', 'changes', ...GEOMETRY_COLLECTIONS]);
  if (typeof request.requestId !== 'string' || !request.requestId.trim() || request.requestId.length > 128) fail('REQUEST_ID_REQUIRED');
  if (stableHash(request.units ?? null) !== stableHash(DESIGN_INPUT_UNITS)
    || stableHash(model.units ?? null) !== stableHash(DESIGN_INPUT_UNITS)) fail('UNITS_MISMATCH');
  if (JSON.stringify(request).length > 1024 * 1024) fail('REQUEST_TOO_LARGE');
  if ('changes' in request && GEOMETRY_COLLECTIONS.some((key) => key in request)) fail('AMBIGUOUS_CHANGES');
  const raw = 'changes' in request ? request.changes : GEOMETRY_COLLECTIONS.flatMap((collection) => {
    if (!(collection in request)) return [];
    if (!Array.isArray(request[collection])) fail('ARRAY_REQUIRED', { collection });
    return request[collection].map((value) => ({ collection, op: 'add', value }));
  });
  if (!Array.isArray(raw) || !raw.length || raw.length > 10000) fail('CHANGE_COUNT_INVALID');
  const seen = new Set();
  return raw.map((row) => {
    const change = normalizeChange(row, model);
    const key = change.collection + ':' + change.id;
    if (seen.has(key)) fail('DUPLICATE_TARGET', { id: change.id, collection: change.collection });
    seen.add(key);
    return change;
  });
}
