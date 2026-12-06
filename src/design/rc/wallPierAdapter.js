import { detailRcWall } from './wall.js';

// The existing detailing curve spans pure compression to zero axial force.
function checkSection(d, wallSpec, material) {
  const base = { cutId: d.cutId, comboId: d.comboId, source: d.source, P: d.P, V: d.V, M: d.M, meshHash: d.meshHash };
  if (![d.P, d.V, d.M, d.width, d.thickness, material?.fc, material?.fy].every(Number.isFinite)
    || Math.min(d.width, d.thickness, material.fc, material.fy) <= 0) {
    return { ...base, status: 'NOT_CHECKED', reason: 'INVALID_WALL_DESIGN_INPUT' };
  }
  const detail = detailRcWall({
    ...wallSpec, id: d.regionId, section: { width: d.width, thickness: d.thickness },
    N: d.P, V: d.V, M: d.M, material
  }, wallSpec);
  const points = detail.pm.curve.points;
  const axialRatio = Math.abs(d.P) / points[0].axial;
  const shearRatio = detail.shear.ratio;
  const segment = points.findIndex((p, i) => i > 0 && d.P >= p.axial && d.P <= points[i - 1].axial);
  let momentCapacity = null;
  if (segment > 0) {
    const a = points[segment - 1], b = points[segment];
    momentCapacity = b.moment + (a.moment - b.moment) * (d.P - b.axial) / (a.axial - b.axial);
  }
  const momentRatio = momentCapacity > 0 ? Math.abs(d.M) / momentCapacity : null;
  const failed = detail.status === 'NG' || (d.P >= 0 && (axialRatio > 1 || Math.abs(d.M) > momentCapacity));
  const outsideCurve = d.P < 0;
  const verified = Number.isFinite(d.equilibriumRelativeError) && d.equilibriumRelativeError <= 1e-8
    && Number.isFinite(d.stressVsNodalDiffPct) && d.stressVsNodalDiffPct <= 2;
  const status = failed ? 'NG' : outsideCurve || detail.boundary.required || !verified ? 'NOT_CHECKED' : 'OK';
  return {
    ...base, axialRatio: outsideCurve ? null : axialRatio, shearRatio, momentRatio, momentCapacity,
    boundaryRequired: detail.boundary.required, status,
    reason: outsideCurve ? 'PM_CURVE_EXCLUDES_TENSION' : detail.boundary.required ? 'BOUNDARY_DETAIL_REQUIRED'
      : !verified ? 'SECTION_FORCE_REVIEW_REQUIRED' : null,
    utilization: Math.max(outsideCurve ? 0 : axialRatio, shearRatio, momentRatio ?? 0)
  };
}

export function reviewWallPiersFromSectionDemands({ demands, wallSpec = {}, material }) {
  const byPier = new Map(), rank = { OK: 0, NOT_CHECKED: 1, NG: 2 };
  for (const d of demands.filter(row => row.regionKind === 'Pier' && row.cutAxis !== 'x')) {
    if (!byPier.has(d.regionId)) byPier.set(d.regionId, []);
    byPier.get(d.regionId).push(checkSection(d, wallSpec, material));
  }
  const piers = Array.from(byPier, ([regionId, sections]) => {
    const governingSection = sections.reduce((a, b) => rank[b.status] > rank[a.status]
      || (b.status === a.status && (b.utilization ?? 0) > (a.utilization ?? 0)) ? b : a);
    return {
      regionId, status: governingSection.status, axialRatio: governingSection.axialRatio ?? null,
      shearRatio: governingSection.shearRatio ?? null, governingSection, sections, designTransferAllowed: false
    };
  });
  const summary = { OK: 0, NG: 0, NOT_CHECKED: 0 };
  for (const p of piers) summary[p.status]++;
  return { piers, summary, designTransferAllowed: false, transferReason: 'SHELL_MODEL_MESH_CONVERGENCE_REQUIRED' };
}
