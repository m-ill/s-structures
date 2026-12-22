import { buildRsaStoryResponse } from './rsaResponse.js';

export const STORY_SHEAR_TRACE_VERSION = 'p6-m4-story-shear-trace-v1';
export const STORY_SHEAR_RSA_VERSION = 'p7-m9-rsa-story-shear-v1';

export function buildStoryShearTrace(model, analysis, options = {}) {
  const response = buildRsaStoryResponse(model, analysis, options);
  const rows = response.rows.map((row) => {
    const before = row.provenance?.scaling?.beforeValue || {};
    const beforeStoryShear = Math.hypot(before.cumulativeShearX, before.cumulativeShearY);
    return {
    responseId: row.responseId,
    comboId: row.comboId,
    analysisCaseId: row.analysisCaseId,
    direction: row.direction,
    responseMethod: row.responseMethod,
    story: row.story,
    storyId: row.storyId,
    z: row.z,
    height: row.height,
    forceX: row.forceX,
    forceY: row.forceY,
    forceZ: row.forceZ,
    torsionCenter: row.torsionCenter,
    floorTorsionMz: row.floorTorsionMz,
    storyShearX: row.cumulativeShearX,
    storyShearY: row.cumulativeShearY,
    storyShearZ: row.cumulativeShearZ,
    storyShear: Math.hypot(row.cumulativeShearX, row.cumulativeShearY),
    sectionResultants: row.sectionResultants,
    storyTorsionMz: row.storyTorsionMz,
    torsionMz: row.storyTorsionMz,
    scaleFactor: row.scaleFactor,
    dimensions: {
      z: 'length',
      height: 'length',
      forceX: 'force',
      forceY: 'force',
      forceZ: 'force',
      torsionCenter: 'length',
      floorTorsionMz: 'moment',
      storyShearX: 'force',
      storyShearY: 'force',
      storyShearZ: 'force',
      storyShear: 'force',
      storyTorsionMz: 'moment',
      scaleFactor: 'dimensionless',
    },
    units: response.units,
    provenance: withDerivedScalingValues(row.provenance, {
      storyShearX: before.cumulativeShearX,
      storyShearY: before.cumulativeShearY,
      storyShearZ: before.cumulativeShearZ,
      storyShear: beforeStoryShear,
      storyTorsionMz: before.storyTorsionMz,
      torsionMz: before.storyTorsionMz,
    }),
  };
  });
  return {
    version: STORY_SHEAR_TRACE_VERSION,
    recoveryVersion: STORY_SHEAR_RSA_VERSION,
    sourceVersion: response.version,
    source: 'rsa-modal-nodal-inertia-force',
    status: response.status,
    designBlocked: response.designBlocked,
    reason: response.reason,
    responseMethod: response.responseMethod,
    dimensions: response.dimensions,
    units: response.units,
    provenance: response.provenance,
    warnings: response.warnings,
    blockedDirections: response.blockedDirections,
    sectionResultants: response.sectionResultants,
    rows,
    summary: {
      rowCount: rows.length,
      storyCount: response.summary.storyCount,
      directionCount: response.summary.directionCount,
      maxStoryShear: rows.length ? Math.max(...rows.map((row) => row.storyShear)) : null,
      maxStoryTorsion: rows.length ? Math.max(...rows.map((row) => Math.abs(row.storyTorsionMz))) : null,
      comboIds: [...new Set(rows.map((row) => row.comboId))],
      responseIds: [...new Set(rows.map((row) => row.responseId))],
      staticReferenceCount: 0,
      status: response.status,
    },
  };
}

function withDerivedScalingValues(provenance, beforeValues) {
  const scaling = provenance?.scaling;
  if (!scaling) return provenance;
  return {
    ...provenance,
    scaling: {
      ...scaling,
      values: {
        ...(scaling.values || {}),
        ...Object.fromEntries(Object.entries(beforeValues).map(([key, beforeValue]) => [key, {
          scaled: scaling.scaled,
          scaleFactor: scaling.scaleFactor,
          beforeValue,
        }])),
      },
    },
  };
}
