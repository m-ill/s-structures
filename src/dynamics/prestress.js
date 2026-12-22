import { runSecondOrderPDelta } from '../solver/pdelta/secondOrder.js';
import { buildPDeltaTangentStiffness } from '../solver/pdelta/tangentStiffness.js';
import { buildExpandedAnalysisDomain } from '../solver/pdelta/analysisDomain.js';

// The worker and in-process case must use the same current gravity combination,
// never a matrix restored from a previously solved case.
export function resolvePrestress(model, settings) {
  if (settings.prestressed !== true && !settings.gravityCombinationId) return { options: {} };
  const combinationId = settings.gravityCombinationId;
  const matches = typeof combinationId === 'string' && combinationId.trim()
    ? (model.loadCombinations || []).filter(item => item.id === combinationId) : [];
  if (!matches.length) return { blocked: prestressBlocked('PRESTRESS_GRAVITY_COMBINATION_NOT_FOUND', combinationId) };
  if (matches.length !== 1) return { blocked: prestressBlocked('PRESTRESS_GRAVITY_COMBINATION_AMBIGUOUS', combinationId) };
  const [combination] = matches;
  if (combination.enabled === false) return { blocked: prestressBlocked('PRESTRESS_GRAVITY_COMBINATION_DISABLED', combinationId) };
  const factors = combination.factors || {};
  const domain = buildExpandedAnalysisDomain(model,factors,{domainAdapter:'direct-pdelta'});
  if (!domain.ok) return {blocked:prestressBlocked(domain.reason || 'CANONICAL_DOMAIN_INVALID',combinationId)};
  const direct = runSecondOrderPDelta(model, factors, {
    domain,
    loadSteps: settings.pDeltaLoadSteps,
    maxIterations: settings.maxIterations,
  });
  if (!direct.ok || !direct.converged || !direct.convergence?.converged
    || direct.convergence.finalLoadFactor!==1 || direct.stability?.stable!==true || !direct.result?.axialForces) {
    return { blocked: prestressBlocked(direct.reason || 'PRESTRESS_DIRECT_PDELTA_NOT_CONVERGED', combinationId, direct) };
  }
  const tangent = buildPDeltaTangentStiffness({...domain.solverModel,members:domain.members},
    {axialForces:direct.result.axialForces});
  if (!tangent.ok) return { blocked: prestressBlocked(tangent.reason || 'PRESTRESS_TANGENT_ASSEMBLY_FAILED', combinationId, direct) };
  return {
    options: {
      prestressed: true,
      stiffnessBasis: 'gravity-tangent-Kt',
      gravityCombinationId: combinationId,
      tangentStiffness: tangent.Kt,
      prestressTrace: { direct, tangent: tangent.summary },
    },
  };
}

function prestressBlocked(reason, gravityCombinationId, direct = null) {
  return {
    ok: false,
    status: 'blocked',
    stage: 'gravity-preload',
    reason,
    designBlocked: true,
    designBlockReason: reason,
    designTransferAllowed: false,
    designBlockers: [reason],
    provenance: { stiffnessBasis: null, gravityCombinationId },
    prestress: direct,
    modes: [],
    rsa: null,
  };
}
