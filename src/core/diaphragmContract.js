import { optionalFiniteNumber } from './storyDerive.js';

export { optionalFiniteNumber as diaphragmNumber };
export const DIAPHRAGM_VERSION = 'p2-t11-rigid-diaphragm';
export const DIAPHRAGM_TYPES = ['rigid', 'semiRigid'];

export function normalizeDiaphragms(items = []) {
  return Array.isArray(items) ? items.map(normalizeDiaphragm) : [];
}

// A null list leaves the choice to the story or level. A supplied empty
// list is an incomplete assignment and must not select a different source.
export function diaphragmNodeList(item) {
  const list = item.nodeIds ?? ((item.type || 'rigid') === 'rigid' ? item.slaveNodeIds : null);
  if (list == null) return null;
  return Array.isArray(list) ? list.slice() : [];
}

export function normalizeDiaphragm(item = {}, index = 0) {
  const type = item.type || 'rigid';
  return {
    id: item.id || `DIA${index + 1}`,
    type,
    storyId: item.storyId ?? null,
    z: optionalFiniteNumber(item.z),
    ...(type === 'rigid' && item.masterNodeId != null && { masterNodeId: item.masterNodeId }),
    nodeIds: diaphragmNodeList(item),
    center: item.center || null,
    matId: item.matId || null,
    inPlaneStiffness: optionalFiniteNumber(item.inPlaneStiffness),
  };
}
