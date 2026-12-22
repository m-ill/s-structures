import { diaphragmCenter, diaphragmNodeIds } from './diaphragmGroupSource.js';

export function resolveRigidDiaphragms(model, nodes = model?.nodes || []) {
  const ids = new Set(nodes.map((node) => node.id));
  return (model?.diaphragms || [])
    .map((item, index) => item && (item.type || 'rigid') === 'rigid'
      ? buildGroup(item, index, model, ids) : null)
    .filter(Boolean);
}

function buildGroup(item, index, model, ids) {
  const nodeIds = diaphragmNodeIds(item, model);
  if (nodeIds.length < 2 || new Set(nodeIds).size !== nodeIds.length || nodeIds.some((id) => !ids.has(id))) return null;
  const nodes = (model?.nodes || []).filter((node) => nodeIds.includes(node.id));
  return {
    id: item.id || `DIA${index + 1}`,
    type: 'rigid',
    nodeIds,
    center: item.center || diaphragmCenter(nodes),
  };
}
