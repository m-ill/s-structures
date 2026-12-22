import { formatLinearThaPeak, linearThaResponsePoint } from '../core/linearThaResponse.js';

export const LINEAR_THA_REPORT_VERSION = 'p14-m2-linear-tha-report-v1';

export function buildLinearThaReport(analysisResults = {}, model = null) {
  const rows = Object.entries(analysisResults || {}).map(([caseId, record]) => normalize(caseId, record, model)).filter(Boolean);
  return {
    version: LINEAR_THA_REPORT_VERSION,
    caseCount: rows.length,
    completedCount: rows.filter((row) => row.status === 'available' || row.status === 'ok').length,
    cancelledCount: rows.filter((row) => row.status === 'cancelled').length,
    rows,
    limitations: ['TH1 frozen-input qualification and commercial cross-solver comparison are not implied by this report.'],
  };
}

function normalize(caseId, record, model) {
  if (record?.kind && record.kind !== 'linearTha') return null;
  const payload = record?.payload || record?.result || record;
  const method = String(payload?.method || '');
  if (record?.kind !== 'linearTha' && !method.includes('time') && !method.includes('tha') && payload?.integration == null) return null;
  const item = model?.analysisCases?.find(row => row.id === caseId);
  const mismatch = (record?.caseId && record.caseId !== caseId) || (item && item.kind !== 'linearTha');
  const stopped = mismatch ? 'stale' : ['stale','failed','cancelled','blocked','running','interrupted','unsupported']
    .find(status => status === item?.status || status === record?.status || status === payload?.status);
  const responsePoint = stopped ? null : linearThaResponsePoint(payload,model);
  const maxDisplacement = responsePoint ? payload.maxDisplacement : null;
  return {
    caseId,
    status: stopped || (responsePoint ? payload.status || record?.status : 'review-required'),
    integration: payload.integration || null,
    dampingType: payload.damping?.type || (payload.rayleigh ? 'rayleigh' : null),
    sampleCount: payload.record?.sampleCount || payload.rows?.length || 0,
    dt: payload.rows?.length > 1 ? payload.rows[1].time - payload.rows[0].time : null,
    responsePoint,
    maxDisplacement,
    formattedPeak: formatLinearThaPeak(responsePoint, maxDisplacement),
    energyError: stopped ? null : payload.energy?.maxRelativeError ?? null,
    energyQualified: stopped ? null : payload.energy?.qualified ?? null,
    runHash: payload.runHash || null,
    seriesHash: payload.record?.seriesHash || null,
    partialPublish: payload.partialPublish ?? null,
    designBlocked: true,
  };
}
