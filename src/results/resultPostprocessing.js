import { buildFoundationReactionRows } from './foundationReactionRows.js';
import { buildMemberStationForceRows } from './memberStationRows.js';
import { RESULT_POST_LIMITATIONS } from './resultPostLimitations.js';
import { resultPostSummary } from './resultPostSummary.js';
import { RESULT_POSTPROCESSING_VERSION } from './resultUtils.js';
import { buildStoryResultRows } from './storyResultRows.js';
import { elasticDemandSources } from '../core/elasticDemandSources.js';

export function buildResultPostprocessing(model, analysis, options = {}) {
  const selected = elasticDemandSources(model, analysis, options);
  const projected = selected.direct || !selected.ok
    ? { ...analysis, byCombo: Object.fromEntries(selected.entries), envelope: null }
    : analysis;
  const storyResults = selected.ok ? buildStoryResultRows(model, projected, options) : [];
  const memberStationForces = selected.ok ? buildMemberStationForceRows(model, projected) : [];
  const foundationReactions = selected.ok ? buildFoundationReactionRows(model, projected) : [];
  return {
    version: RESULT_POSTPROCESSING_VERSION,
    ...(selected.source ? { source: selected.source } : {}),
    storyResults,
    memberStationForces,
    foundationReactions,
    summary: resultPostSummary(storyResults, memberStationForces, foundationReactions),
    limitations: RESULT_POST_LIMITATIONS,
  };
}
