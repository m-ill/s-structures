import { getStoryLevels, nodesAtStoryLevel, STORY_TOLERANCE } from './storyLevels.js';

export function optionalFiniteNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function storyElevation(story) {
  return optionalFiniteNumber(story.z) ?? optionalFiniteNumber(story.elevation) ?? optionalFiniteNumber(story.topZ);
}

export function deriveStories(model) {
  const info = getStoryLevels(model);
  const saved = Array.isArray(model?.stories) ? model.stories : [];
  const levels = info.storyTops.map((topZ) => ({
    topZ,
    nodeIds: nodesAtStoryLevel(model, topZ).map((node) => node.id).filter(Boolean),
  }));
  const reserved = matchStories(levels, saved);
  let spare = levels.length + 1;
  const rows = [];
  let baseZ = info.baseZ;
  for (const [i, { topZ, nodeIds, prior = {} }] of levels.entries()) {
    let id = prior.id || `ST${i + 1}`;
    while (!prior.id && reserved.has(id)) id = `ST${spare++}`;
    reserved.add(id);
    rows.push({
      id,
      name: prior.name || `Story ${i + 1}`,
      index: i + 1,
      baseZ,
      topZ,
      height: round(topZ - baseZ),
      nodeIds,
      diaphragm: prior.diaphragm || null,
    });
    baseZ = topZ;
  }
  return rows;
}

function matchStories(levels, saved) {
  const reserved = new Set(), duplicate = new Set();
  for (const row of saved) {
    if (!row?.id) continue;
    if (reserved.has(row.id)) duplicate.add(row.id);
    reserved.add(row.id);
  }
  let positions;
  const moved = [], indexed = [], legacy = [];
  for (const [i, row] of saved.entries()) {
    if (!row || typeof row !== 'object' || duplicate.has(row.id)) continue;
    const z = storyElevation(row);
    if (z !== null) {
      const level = levels.find((item) => Math.abs(item.topZ - z) <= STORY_TOLERANCE);
      if (level) level.prior ??= row;
      else if (row.z == null && row.elevation == null && Array.isArray(row.nodeIds)) {
        // Geometry edits may move the nodes of a previously derived storey.
        // Reuse that identity only when the surviving nodes still agree.
        positions ??= new Map(levels.flatMap((level, j) => level.nodeIds.map((id) => [id, j])));
        const owners = new Set(row.nodeIds.map((id) => positions.get(id)).filter((j) => j != null));
        if (owners.size === 1) moved.push([owners.values().next().value, row]);
      }
    } else if (!('z' in row || 'elevation' in row || 'topZ' in row)) {
      const index = optionalFiniteNumber(row.index);
      if (Number.isInteger(index)) indexed.push([index - 1, row]);
      else legacy.push([i, row]);
    }
  }
  // Explicit elevations claim their levels before any lower priority match.
  for (const [i, row] of [...moved, ...indexed, ...legacy]) {
    if (levels[i]) levels[i].prior ??= row;
  }
  return reserved;
}

function round(value) {
  return Number(Number(value).toFixed(6));
}
