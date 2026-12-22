import { elasticDemandSources } from '../core/elasticDemandSources.js';
import { buildDesignDemandPackage } from './designDemandPackage.js';
import { demandPackageHeader } from './designDemandTraceAttach.js';

export const CONNECTION_FOUNDATION_VERSION = 'm41-connection-foundation';

export function buildConnectionFoundationReport(model, analysis, options = {}) {
  const selected = elasticDemandSources(model, analysis, options);
  const demandPackage = selected.ok && !selected.direct && options.demandPackage
    ? options.demandPackage : buildDesignDemandPackage(model, analysis, options);
  const assumptions = {
    allowableBearing: finite(options.allowableBearing, model?.foundationParams?.allowableBearing, 150),
    frictionCoefficient: finite(options.frictionCoefficient, model?.foundationParams?.frictionCoefficient, 0.45),
    nominalConnectionCapacity: finite(options.nominalConnectionCapacity, model?.connectionParams?.nominalCapacity, 250),
  };
  const connectionRows = buildConnectionRows(model, selected.entries, assumptions);
  const foundationRows = buildFoundationRows(model, selected.entries, assumptions);
  return {
    version: CONNECTION_FOUNDATION_VERSION,
    designTransferAllowed: false,
    ...(selected.ok ? {} : { code: selected.code, designBlocked: true }),
    summary: {
      connectionCount: connectionRows.length,
      foundationCount: foundationRows.length,
      maxConnectionUtilization: connectionRows.reduce((max, row) => Math.max(max, row.utilization), 0),
      maxBearingRatio: foundationRows.reduce((max, row) => Math.max(max, row.bearingRatio), 0),
      maxSlidingRatio: foundationRows.reduce((max, row) => Math.max(max, row.slidingRatio), 0),
      warningCount: [...connectionRows, ...foundationRows].filter((row) => row.status !== 'OK').length,
    },
    connectionRows,
    foundationRows,
    demandPackage: demandPackageHeader(demandPackage),
    assumptions,
    limitations: [
      'Each preliminary connection check uses concurrent forces at one station of one solved combination.',
      'Foundation rows are preliminary bearing/sliding screens based on support reactions.',
      'Soil report, settlement, uplift anchorage, punching, reinforcement, and constructability checks remain project-specific work.',
    ],
  };
}

function buildConnectionRows(model, entries, assumptions) {
  const rows = [];
  for (const member of model?.members || []) {
    let governing, tension, shear;
    for (const [comboId, result] of entries) {
      const forces = result.memberResults?.[member.id];
      if (!forces?.xs) continue;
      for (let i = 0; i < forces.xs.length; i += 1) {
        const x = forces.xs[i];
        const values = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'].map(key => forces[key]?.[i]);
        if (!Number.isFinite(x) || !values.every(Number.isFinite)) continue;
        const [axial, shearY, shearZ, torsion, momentY, momentZ] = values;
        const equivalentDemand = Math.hypot(axial, shearY, shearZ) + Math.hypot(momentY, momentZ) * 0.05;
        const candidate = { comboId, station: i, x, concurrent: true, equivalentDemand,
          demands: { axial, shearY, shearZ, torsion, momentY, momentZ } };
        if (!governing || equivalentDemand > governing.equivalentDemand) governing = candidate;
        if (!tension || axial > tension.demands.axial) tension = candidate;
        if (!shear || Math.hypot(shearY, shearZ) > Math.hypot(shear.demands.shearY, shear.demands.shearZ)) shear = candidate;
      }
    }
    if (!governing) continue;
    const capacity = assumptions.nominalConnectionCapacity;
    const utilization = capacity > 0 ? governing.equivalentDemand / capacity : null;
    rows.push({
      memberId: member.id, n1: member.n1, n2: member.n2,
      materialId: member.matId || null, sectionId: member.secId || null,
      ...governing, governingCases: { shear, tension }, utilization,
      status: utilization == null ? 'NOT_CHECKED' : statusForRatio(utilization),
      action: utilization == null || utilization > 1
        ? 'Connection capacity must be explicitly designed.'
        : 'Carry forces to bolt/weld/plate design.',
    });
  }
  return rows;
}

function buildFoundationRows(model, entries, { allowableBearing, frictionCoefficient }) {
  const rows = [];
  const supports = (model?.nodes || []).filter(node => node.support || node.prescribed || node.prescribedDisplacement);
  for (const node of supports) {
    let bearing, sliding, uplift;
    for (const [comboId, result] of entries) {
      const r = result.reactions?.[node.id];
      if (!r || !['rx', 'ry', 'rz', 'rmx', 'rmy', 'rmz'].every(key => Number.isFinite(r[key]))) continue;
      const vertical = Math.max(0, r.rz);
      const horizontal = Math.hypot(r.rx, r.ry);
      const moment = Math.hypot(r.rmx, r.rmy, r.rmz);
      const resistance = vertical * frictionCoefficient;
      const slidingRatio = resistance > 0 ? horizontal / resistance : horizontal > 0 ? null : 0;
      const row = { comboId, reaction: { ...r, vertical, horizontal, moment }, concurrent: true,
        requiredArea: allowableBearing > 0 ? vertical / allowableBearing : null, slidingRatio };
      if (!bearing || vertical > bearing.reaction.vertical) bearing = row;
      if (!sliding || (slidingRatio ?? Infinity) > (sliding.slidingRatio ?? Infinity)) sliding = row;
      if (r.rz < 0 && (!uplift || r.rz < uplift.reaction.rz)) uplift = row;
    }
    if (!bearing) continue;
    // Keep each governing tuple intact. Peak compression, loss of contact
    // and sliding need not occur under the same combination.
    const { requiredArea } = bearing;
    const { slidingRatio } = sliding;
    const critical = uplift || (slidingRatio == null || slidingRatio > 0.8 ? sliding : bearing);
    const status = uplift || slidingRatio == null || slidingRatio > 1 ? 'NG'
      : requiredArea == null ? 'NOT_CHECKED' : slidingRatio > 0.8 ? 'WARN' : 'OK';
    rows.push({
      nodeId: node.id, support: node.support || 'prescribed', comboId: critical.comboId,
      reaction: critical.reaction, governingCases: { bearing, sliding, uplift: uplift || null },
      allowableBearing, requiredArea, requiredAreaComboId: bearing.comboId,
      equivalentSquareSize: requiredArea == null ? null : Math.sqrt(requiredArea),
      slidingRatio, slidingComboId: sliding.comboId, bearingRatio: requiredArea > 0 ? 1 : 0,
      uplift: !!uplift, status,
      action: uplift ? 'Check uplift anchorage and footing weight.'
        : slidingRatio == null || slidingRatio > 1 ? 'Check lateral resistance and compression contact.'
          : requiredArea == null ? 'Provide positive allowable bearing pressure.'
            : 'Carry reactions to footing and geotechnical design.',
    });
  }
  return rows;
}

function statusForRatio(ratio) {
  if (ratio > 1) return 'NG';
  if (ratio > 0.8) return 'WARN';
  return 'OK';
}

function finite(...values) {
  for (const value of values) {
    if (value == null || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return 0;
}
