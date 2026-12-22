import { nodesAtStoryLevel } from './storyLevels.js';
import { diaphragmNodeList } from './diaphragmContract.js';
import { optionalFiniteNumber, storyElevation } from './storyDerive.js';

export function diaphragmNodeIds(item, model) {
  const list = diaphragmNodeList(item);
  if ((item.type || 'rigid') !== 'rigid') return list ?? [];
  // Phase 13 stores only the slaves. Preserve duplicates for validation.
  if (item.masterNodeId != null) return [item.masterNodeId, ...(list ?? [])];
  if (list !== null) return list;

  let z = optionalFiniteNumber(item.z);
  if (item.storyId != null) {
    if (!Array.isArray(model?.stories)) return [];
    if (typeof item.storyId === 'string' ? !item.storyId.trim() : !Number.isFinite(item.storyId)) return [];
    const matches = model.stories.filter((row) => row?.id === item.storyId);
    if (matches.length !== 1) return [];
    const [story] = matches;
    if (story.nodeIds != null) return Array.isArray(story.nodeIds) ? story.nodeIds.slice() : [];
    z = storyElevation(story);
  }
  return z === null ? [] : nodesAtStoryLevel(model, z).map((node) => node.id);
}

export function diaphragmCenter(nodes) {
  const n = nodes.length || 1;
  return {
    x: nodes.reduce((sum, node) => sum + Number(node.x || 0), 0) / n,
    y: nodes.reduce((sum, node) => sum + Number(node.y || 0), 0) / n,
  };
}
