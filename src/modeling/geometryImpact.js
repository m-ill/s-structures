import { STORY_TOLERANCE } from '../core/storyLevels.js';

export const GEOMETRY_COLLECTIONS = Object.freeze(['nodes', 'members', 'stories', 'loads']);

const rowsById = (rows = []) => new Map(rows.map((row) => [row.id, row]));
const sorted = (values) => [...values].sort();
const point = (node) => [Number(node.x), Number(node.y), Number(node.z ?? 0)];

// Compare a candidate against existing nodes and earlier candidates. Search
// neighbouring cells too so a rounding boundary cannot conceal a coincidence.
export function coincidentNodes(existing, candidates) {
  const cells = new Map(), conflicts = [];
  const tolerance = STORY_TOLERANCE;
  const add = (node, check) => {
    const xyz = point(node);
    if (!xyz.every(Number.isFinite)) return;
    const [x, y, z] = xyz.map((v) => Math.floor(v / tolerance));
    if (check) {
      neighbours: for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
        for (const other of cells.get([x + dx, y + dy, z + dz].join()) || []) {
          if (Math.hypot(...xyz.map((v, i) => v - other.xyz[i])) <= tolerance) {
            conflicts.push({ code: 'DUPLICATE_NODE_COORDS', nodeIds: [other.id, node.id], target: node.id, coordinates: xyz });
            break neighbours;
          }
        }
      }
    }
    const key = [x, y, z].join();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ id: node.id, xyz });
  };
  for (const row of existing) add(row, false);
  for (const row of candidates) add(row, true);
  return conflicts;
}

export function changeIds(changes, operation) {
  const result = Object.fromEntries(GEOMETRY_COLLECTIONS.map((name) => [name, []]));
  for (const { op, collection, id } of changes) {
    if (op === operation) result[collection]?.push(id);
  }
  return result;
}

export function geometryImpact(before, after, changes) {
  const added = changeIds(changes, 'add'), deleted = changeIds(changes, 'remove'), updated = changeIds(changes, 'update');
  const touched = (key) => new Set([...added[key], ...deleted[key], ...updated[key]]);
  const nodeIds = touched('nodes'), memberIds = touched('members'), storyIds = touched('stories');
  const loadIds = touched('loads'), caseIds = new Set();
  const structural = changes.some((row) => row.collection !== 'loads');
  const connectedNodes = new Set(nodeIds);
  for (const model of [before, after]) {
    for (const node of model.nodes) if (storyIds.has(node.storyId)) nodeIds.add(node.id);
    for (const member of model.members) {
      if (nodeIds.has(member.n1) || nodeIds.has(member.n2) || storyIds.has(member.storyId ?? member.design?.storyId)) {
        memberIds.add(member.id);
      }
    }
    for (const load of model.loads) {
      if (!loadIds.has(load.id)) continue;
      if (load.node) connectedNodes.add(load.node);
      if (load.member) memberIds.add(load.member);
    }
  }
  for (const id of nodeIds) connectedNodes.add(id);
  for (const model of [before, after]) {
    for (const member of model.members) if (memberIds.has(member.id)) {
      connectedNodes.add(member.n1);
      connectedNodes.add(member.n2);
    }
    for (const load of model.loads) {
      if (!loadIds.has(load.id) && (!structural || (!memberIds.has(load.member) && !connectedNodes.has(load.node)))) continue;
      loadIds.add(load.id);
      const caseId = load.case || model.loadCases?.[0]?.id;
      if (caseId) caseIds.add(caseId);
    }
  }
  const endpoints = (m) => m ? { n1: m.n1, n2: m.n2 } : null;
  const support = (node) => node?.support ? {
    support: node.support, fix: node.fix ?? null, spring: node.spring ?? null, settlement: node.settlement ?? null,
  } : null;
  const pairs = (collection, ids, project) => {
    const a = rowsById(before[collection]), b = rowsById(after[collection]);
    return sorted(ids).map((id) => ({ id, before: project(a.get(id)), after: project(b.get(id)) }));
  };
  // Geometry or restraints may redistribute even loads on distant members.
  const combinations = (before.loadCombinations || []).filter((row) => structural
    || Object.entries(row.factors || {}).some(([id, factor]) => caseIds.has(id) && Number(factor) !== 0));
  const links = (before.links || []).filter((link) => connectedNodes.has(link.n1) || connectedNodes.has(link.n2));
  const joints = (before.designDetails?.connections || []).filter((joint) =>
    connectedNodes.has(joint.nodeId) || joint.memberIds?.some((id) => memberIds.has(id)));
  return {
    added, updated, deleted,
    affectedNodeIds: sorted(connectedNodes), affectedMemberIds: sorted(memberIds),
    connections: pairs('members', memberIds, endpoints),
    linkIds: links.map((row) => row.id), connectionIds: sorted(new Set(joints.map((row) => row.id))),
    supports: pairs('nodes', connectedNodes, support).filter((row) => row.before || row.after),
    loadIds: sorted(loadIds), loadCaseIds: sorted(caseIds), comboIds: combinations.map((row) => row.id),
    requiresReanalysis: changes.length > 0,
  };
}

// Some legacy collections have no referential-integrity check in validateModel.
// No inferred remapping, cascade deletion, node merging or member reversal.
export function geometryReferenceErrors(before, after, changes) {
  const errors = [];
  const nodes = rowsById(after.nodes), members = rowsById(after.members), stories = rowsById(after.stories);
  const oldMembers = rowsById(before.members);
  const removed = changeIds(changes, 'remove');
  for (const item of changes) {
    if (item.op === 'remove') continue;
    if (item.collection === 'stories') {
      const story = stories.get(item.id);
      if (story.nodeIds?.some((id) => !nodes.has(id))) errors.push({ code: 'INVALID_STORY_NODES', target: item.id });
      if (story.z != null && story.elevation != null && Math.abs(story.z - story.elevation) > STORY_TOLERANCE) {
        errors.push({ code: 'STORY_ELEVATION_CONFLICT', target: item.id });
      }
    }
    const row = item.collection === 'members' ? members.get(item.id) : item.collection === 'nodes' ? nodes.get(item.id) : null;
    const storyId = row?.storyId ?? row?.design?.storyId;
    if (storyId && !stories.has(storyId) && (item.op === 'add' || item.patch?.storyId)) {
      errors.push({ code: 'MISSING_STORY', target: item.id, storyId });
    }
    if (item.collection !== 'members' || item.op !== 'update') continue;
    const old = oldMembers.get(item.id);
    if (old && old.n1 === row.n2 && old.n2 === row.n1) errors.push({ code: 'MEMBER_REVERSAL', target: item.id });
  }
  if (removed.stories.length) {
    const changedStories = new Set(removed.stories);
    for (const row of [...after.nodes, ...after.members, ...(after.diaphragms || [])]) {
      const storyId = row.storyId ?? row.design?.storyId;
      if (changedStories.has(storyId) && !stories.has(storyId)) errors.push({ code: 'MISSING_STORY', target: row.id, storyId });
    }
  }
  for (const id of removed.members) {
    if (members.has(id)) continue;
    if (Object.hasOwn(after.designParams?.members || {}, id)) errors.push({ code: 'MEMBER_DESIGN_IN_USE', target: id });
    if (after.wallEquivalents?.some((row) => row.memberId === id)) errors.push({ code: 'WALL_MEMBER_IN_USE', target: id });
  }
  const deletedNodes = new Set(removed.nodes.filter((id) => !nodes.has(id)));
  for (const name of ['stories', 'diaphragms', 'walls', 'plates', 'slabs', 'slabPanels', 'shells']) {
    for (const row of after[name] || []) {
      const refs = [row.masterNodeId, ...(row.nodeIds || row.nodes || row.corners || [row.n1, row.n2, row.n3, row.n4])];
      const missing = refs.filter((id) => typeof id === 'string' && deletedNodes.has(id));
      if (missing.length) errors.push({ code: 'NODE_IN_USE', collection: name, target: row.id, nodeIds: missing });
    }
  }
  return errors;
}
