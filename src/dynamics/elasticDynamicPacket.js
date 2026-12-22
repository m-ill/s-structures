import { stableHash } from '../core/stableHash.js';
import { checkCancelled, readDynamicRequest } from './elasticDynamicInputs.js';
import { PACKET_UNITS, prepareRecovery } from './elasticDynamicRecovery.js';
import { spectrumPacket } from './elasticDynamicSpectrum.js';
import { historyPacket } from './elasticDynamicHistory.js';

export { DYNAMIC_PACKET_LIMITS } from './elasticDynamicInputs.js';
export const ELASTIC_DYNAMIC_PACKET_VERSION = 'elastic-dynamic-packet-v1';

const contract = Object.freeze({
  version: ELASTIC_DYNAMIC_PACKET_VERSION,
  units: PACKET_UNITS,
  designTransferAllowed: false,
  concurrent: false,
  partialPublish: false,
});

/**
 * Bounded, read-only analysis output for the report and machine interfaces.
 * SRSS/CQC rows are magnitudes, while history peaks can occur at different
 * instants or cuts. Neither object is a signed concurrent design load case.
 */
export function buildElasticDynamicPacket(model, input = {}) {
  return buildPacket(model, input, false);
}

// Only the print worker asks for this larger window. It still runs one
// solve and applies the same input, work, memory and time guards. Public
// callers and WebMCP retain their own, smaller row budgets.
export function buildElasticDynamicDocument(model, input = {}) {
  return buildPacket(model, input, true);
}
function buildPacket(model, input, document) {
  const kind = ['responseSpectrum','linearTha'].includes(input?.kind) ? input.kind : null;
  try {
    const options = readDynamicRequest(model, input);
    if (document) options.limit = 1200;
    const state = prepareRecovery(model, options);
    const payload = kind === 'responseSpectrum' ? spectrumPacket(state) : historyPacket(state);
    const { rows, warnings, cases, ...details } = payload;
    checkCancelled(options.signal);
    const { result } = state;
    const { offset, limit, directions } = options;
    const total = state.channels.length * directions.length;
    const lowMass = cases.filter((item) => item.participatingMassRatio + 1e-10 < options.massMin);
    if (lowMass.length && options.integration !== 'direct') warnings.push('DYNAMIC_PARTICIPATING_MASS_LOW');
    if (result.modes.length < options.modalModeCount) warnings.push('DYNAMIC_FEWER_MODES_THAN_REQUESTED');
    const { signal, offset: _offset, limit: _limit, ...analysisInputs } = options;
    const binding = {
      version: contract.version, modelHash: stableHash(model), optionsHash: stableHash(analysisInputs),
      domainHash: result.analysisDomain.domainHash,
    };
    const summary = {
      method: options.method, directions, rowCount: total,
      memberCount: options.memberIds.length, linkCount: options.linkIds.length,
      linkAction: options.linkIds.length ? 'local-basic-force' : null,
      supportCount: options.supportIds.length, nodeCount: options.nodeIds.length,
      modeCount: result.modes.length, sampleCount: options.series?.accelerations.length ?? null,
      periods: result.modes.map((mode) => mode.period), modes: result.modes.map((m) => m.id),
      residualCorrections: result.modes.filter((mode) => mode.residualRecovery.refinement).map((mode) => mode.id),
      massSource: options.massSource?.id ?? (options.massSource ? 'explicit' : 'node-and-member-mass'),
      massSourceKind: result.mass.source, massRatioCriterion: options.massMin,
      massParticipationBelowCriterion: lowMass.map((c) => c.direction),
      stationRatio: options.stationRatio, cases, ...details,
      maxEquilibriumResidual: state.maxEquilibriumResidual,
      maxForceResidual: state.maxForceResidual, maxMomentResidual: state.maxMomentResidual,
      maxReducedResidual: state.maxReducedResidual,
      equilibriumBasis: options.integration === 'direct' ? 'signed-evaluated-steps' : 'signed-unit-modes',
    };
    const page = {offset, limit, total, nextOffset: offset + rows.length < total ? offset + rows.length : null};
    return {
      ...contract, kind, ok: true, status: 'available', reason: null, blockers: [],
      warnings: [...new Set(warnings)], modelWarnings: options.modelWarnings,
      binding: { ...binding, analysisId: stableHash(binding) }, summary, rows, page,
    };
  } catch (error) {
    const reason = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(error.code)
      ? error.code : 'DYNAMIC_PACKET_FAILED';
    return {
      ...contract, kind, ok: false, status: reason === 'DYNAMIC_CANCELLED' ? 'cancelled' : 'blocked',
      reason, blockers: [reason], detail: error?.detail ?? null, warnings: [], modelWarnings: [],
      binding: null, summary: null, page: null, rows: [],
    };
  }
}
