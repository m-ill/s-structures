import { resolveElasticLinkProperty } from '../../core/elasticLinkProperty.js';
import { buildElasticLink6dofMatrix, recoverElasticLink6dofResponse } from './elasticLink6dof.js';

// Share the exact link axes, shear offsets and six stiffnesses across the
// component (first-order), matrix (modal/Direct) and result-recovery routes.
export function buildElasticLinkRecords(links, properties, nodeMap, idx) {
  const registry = new Map((Array.isArray(properties) ? properties : []).map(item => [item?.id, item]));
  const ids = new Set();
  const records = [];
  for (const link of links || []) {
    const id = typeof link?.id === 'string' ? link.id.trim() : '';
    const failure = (reason, extra = {}) => ({ ok: false, reason, linkId: id || null, ...extra });
    if (!id) return failure('ELASTIC_LINK_ID_REQUIRED');
    if (ids.has(id)) return failure('ELASTIC_LINK_ID_DUPLICATE');
    ids.add(id);
    if (!Object.hasOwn(nodeMap, link.n1) || !Object.hasOwn(nodeMap, link.n2)) {
      return failure('ELASTIC_LINK_NODE_REFERENCE_MISSING',
        { nodeId: !Object.hasOwn(nodeMap, link.n1) ? link.n1 : link.n2 });
    }
    const resolved = resolveElasticLinkProperty(link, registry);
    if (!resolved.ok) return failure(resolved.reason, { message: resolved.message });
    let built;
    try {
      built = buildElasticLink6dofMatrix({
        nodeI: nodeMap[link.n1], nodeJ: nodeMap[link.n2], ...resolved.input,
      });
    } catch (error) {
      return failure(error?.code || 'ELASTIC_LINK_PROPERTY_INVALID', { message: error?.message || null });
    }
    if (!built.ok) return failure(built.reason, { message: built.message });
    const dof = [link.n1, link.n2].flatMap(node => Array.from({ length: 6 }, (_, i) => idx[node] * 6 + i));
    records.push({ id, n1: link.n1, n2: link.n2, propertyId: resolved.propertyId, dof, built });
  }
  return { ok: true, records };
}

export function recoverElasticLinkRecords(records, D) {
  return Object.fromEntries(records.map(({ id, n1, n2, propertyId, dof, built }) => {
    const response = recoverElasticLink6dofResponse({ built, displacement: dof.map(i => D[i]) });
    return [id, {
      ...response, id, n1, n2, propertyId, frame: built.frame, shearDist: built.basic.shearDist,
      analysisMethod: 'linear-elastic-6dof', geometricStiffnessApplied: false,
    }];
  }));
}

// Separate component extrema with source IDs; never imply simultaneous forces.
export function mergeLinkExtrema(envelope, links, comboId) {
  if (!links) return;
  const cases = envelope.linkExtrema ||= Object.create(null);
  for (const [id, link] of Object.entries(links)) {
    const row = cases[id] ||= { n1: link.n1, n2: link.n2, concurrent: false,
      basicForce: [], basicDeformation: [], globalEndForce: [] };
    for (const key of ['basicForce', 'basicDeformation', 'globalEndForce']) {
      link[key].forEach((value, i) => {
        const range = row[key][i] ||= {};
        if (!range.min || value < range.min.value) range.min = { value, comboId };
        if (!range.max || value > range.max.value) range.max = { value, comboId };
      });
    }
  }
}
