import { buildRsaStoryResponse } from './rsaResponse.js';

export const STORY_DRIFT_TRACE_VERSION = 'p6-m4-story-drift-trace-v1';
export const STORY_DRIFT_RSA_VERSION = 'p7-m9-rsa-story-drift-v1';

export function buildStoryDriftTrace(model, analysis, options = {}) {
  let response = buildRsaStoryResponse(model, analysis, options);
  const driftLimitRatio = positive(options.driftLimitRatio, 1 / 200);
  const warnRatio = positive(options.warnRatio, 0.8);
  const invalidCriteria = !driftLimitRatio || !warnRatio || !Number.isFinite(1 / driftLimitRatio)
    || !Number.isFinite(driftLimitRatio * warnRatio) || response.rows.some((row) =>
      !Number.isFinite(row.driftRatio / driftLimitRatio)
      || !Number.isFinite(row.provenance.scaling.beforeValue.driftRatio / driftLimitRatio));
  if (response.status === 'available' && invalidCriteria) {
    const reason = 'RSA_STORY_DRIFT_CRITERIA_INVALID';
    response = { ...response, status: 'unsupported', designBlocked: true, reason,
      warnings: [reason], rows: [], summary: { ...response.summary, directionCount: 0 } };
  }
  const rows = response.rows.map((row) => {
    const demandToLimit = row.driftRatio / driftLimitRatio;
    const beforeDriftRatio = row.provenance?.scaling?.beforeValue?.driftRatio ?? row.driftRatio;
    const beforeDemandToLimit = beforeDriftRatio / driftLimitRatio;
    return {
      responseId: row.responseId,
      comboId: row.comboId,
      analysisCaseId: row.analysisCaseId,
      direction: row.direction,
      responseMethod: row.responseMethod,
      story: row.story,
      storyId: row.storyId,
      lowerZ: row.lowerZ,
      upperZ: row.upperZ,
      height: row.height,
      lowerNode: row.lowerNode,
      upperNode: row.upperNode,
      driftX: row.driftX,
      driftY: row.driftY,
      driftZ: row.driftZ,
      drift: row.drift,
      driftRatio: row.driftRatio,
      limitRatio: driftLimitRatio,
      demandToLimit,
      status: driftStatus(row.driftRatio, driftLimitRatio, warnRatio),
      scaleFactor: row.scaleFactor,
      dimensions: {
        lowerZ: 'length',
        upperZ: 'length',
        height: 'length',
        driftX: 'length',
        driftY: 'length',
        driftZ: 'length',
        drift: 'length',
        driftRatio: 'dimensionless',
        limitRatio: 'dimensionless',
        demandToLimit: 'dimensionless',
        scaleFactor: 'dimensionless',
      },
      units: response.units,
      provenance: withDerivedScalingValues(row.provenance, {
        demandToLimit: beforeDemandToLimit,
      }),
    };
  });
  const governing = rows.reduce((best, row) => (!best || row.driftRatio > best.driftRatio ? row : best), null);
  return {
    version: STORY_DRIFT_TRACE_VERSION,
    recoveryVersion: STORY_DRIFT_RSA_VERSION,
    sourceVersion: response.version,
    source: 'rsa-modal-nodal-displacement',
    status: response.status,
    resultStatus: response.status,
    designBlocked: response.designBlocked,
    reason: response.reason,
    responseMethod: response.responseMethod,
    criteria: {
      driftLimitRatio,
      warnRatio,
      limitText: invalidCriteria ? null : `H/${Math.round(1 / driftLimitRatio)}`,
    },
    dimensions: response.dimensions,
    units: response.units,
    provenance: response.provenance,
    warnings: response.warnings,
    blockedDirections: response.blockedDirections,
    rows,
    summary: {
      storyCount: response.summary.storyCount,
      comboCount: response.summary.directionCount,
      directionCount: response.summary.directionCount,
      rowCount: rows.length,
      maxDrift: rows.length ? Math.max(...rows.map((row) => row.drift)) : null,
      maxDriftRatio: governing?.driftRatio ?? null,
      governing,
      staticReferenceCount: 0,
      status: governing ? driftStatus(governing.driftRatio, driftLimitRatio, warnRatio) : response.status,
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

function driftStatus(driftRatio, limitRatio, warnRatio) {
  if (!(limitRatio > 0)) return 'NA';
  if (driftRatio > limitRatio) return 'NG';
  if (driftRatio > limitRatio * warnRatio) return 'WARN';
  return 'OK';
}

function positive(value, fallback) {
  if (value === undefined) return fallback;
  return Number.isFinite(value) && value > 0 ? value : null;
}
