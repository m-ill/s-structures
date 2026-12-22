import { diaphragmNodeIds } from './diaphragmGroupSource.js';
import { diaphragmNumber } from './diaphragmContract.js';
import { resolveRigidDiaphragms } from './diaphragmGroups.js';
import { stableHash } from './stableHash.js';

// Keep the original Direct planarity check for every analysis using this MPC.
// A story may be found by its elevation, but actual constraint points must
// still be on the same plane. In particular, missing coordinates are not 0.
export const RIGID_PLANE_TOLERANCE = 1e-8;
const finite = value => diaphragmNumber(value) !== null;

const messages = {
  DIAPHRAGM_DUPLICATE_ID: '다이어프램 ID가 중복되었습니다.',
  DIAPHRAGM_INVALID_NODES: '강체 바닥의 주 절점과 종속 절점 또는 층 지정을 확인하세요. 서로 다른 유효 절점이 두 개 이상 필요합니다.',
  DIAPHRAGM_NONPLANAR: '강체 바닥의 절점 높이가 서로 다릅니다.',
  DIAPHRAGM_INVALID_CENTER: '강체 바닥 중심의 X, Y 좌표를 확인하세요.',
  DIAPHRAGM_OVERLAP: '한 절점을 두 강체 바닥에 동시에 지정할 수 없습니다.',
};

// Check the requested set before the display resolver drops unresolved nodes.
// It is unsafe to solve a smaller group or treat the diaphragm as absent.
export function rigidDiaphragmIssues(model = {}) {
  const requested = model.diaphragms || [];
  if (!requested.length) return [];
  const nodes = new Map((model.nodes || []).map(node => [node.id, node]));
  const owners = new Map(), seen = new Set(), issues = [];
  function add(code, diaphragmId, affected = {}) {
    issues.push({ code, diaphragmId, message: messages[code], ...affected });
  }
  for (const [i, group] of requested.entries()) {
    if ((group?.type || 'rigid') !== 'rigid') continue;
    const id = group?.id || 'DIA' + (i + 1);
    if (seen.has(id)) add('DIAPHRAGM_DUPLICATE_ID', id);
    seen.add(id);
    const ids = group ? diaphragmNodeIds(group, model) : [];
    const points = ids.map(key => nodes.get(key));
    if (ids.length < 2 || new Set(ids).size !== ids.length ||
        points.some(node => !node || !['x','y','z'].every(key => finite(node[key])))) {
      add('DIAPHRAGM_INVALID_NODES', id);
      continue;
    }
    if (points.some(node => Math.abs(Number(node.z) - Number(points[0].z)) > RIGID_PLANE_TOLERANCE)) {
      add('DIAPHRAGM_NONPLANAR', id);
    }
    if (group.center != null && !['x','y'].every(key => finite(group.center[key]))) {
      add('DIAPHRAGM_INVALID_CENTER', id);
    }
    for (const nodeId of ids) {
      if (owners.has(nodeId)) {
        add('DIAPHRAGM_OVERLAP', id, { nodeId, diaphragmIds: [owners.get(nodeId), id] });
      } else owners.set(nodeId, id);
    }
  }
  return issues;
}

// Models with an implicit selection or separately stored master have changed
// constraint semantics. Bind those results to the selected IDs, not just
// the story label. A plain, fully enumerated floor keeps its existing key.
export function rigidSelectionIdentity(model) {
  const selected = (Array.isArray(model?.diaphragms) ? model.diaphragms : [])
    .filter(item => item && (item.type || 'rigid') === 'rigid' &&
      (!item.type || item.masterNodeId != null || !Array.isArray(item.nodeIds)))
    .map(item => ({ id: item.id ?? null, nodeIds: diaphragmNodeIds(item, model) }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return selected.length ? { version: 'rigid-selection-v2', selected } : null;
}

// The transformation acts in solver DOF order. Equal floor counts do not
// establish that the same points, centers or rows were used in a cached solve.
export function rigidConstraintHash(nodes, groups) {
  if (!groups.length) return null;
  const assigned = new Set(groups.flatMap(group => group.nodeIds));
  return stableHash({
    groups: groups.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))),
    order: nodes.map(n => assigned.has(n.id) ? [n.id, n.x, n.y, n.z] : [n.id]),
  });
}

export function matchesRigidDomain(model, domain) {
  const floors = (model.diaphragms || []).filter(d => d && (d.type || 'rigid') === 'rigid');
  if (floors.length !== (domain.constraint?.diaphragmCount ?? 0)) return false;
  if (!floors.length) return true;
  if (rigidDiaphragmIssues(model).length) return false;
  const byId = new Map(model.nodes.map(node => [node.id, node]));
  const nodes = domain.nodes.map(node => byId.get(node.id));
  if (nodes.length !== byId.size || nodes.includes(undefined)) return false;
  const groups = resolveRigidDiaphragms({ ...model, nodes });
  return domain.constraint.rigidConstraintHash === rigidConstraintHash(nodes, groups);
}
