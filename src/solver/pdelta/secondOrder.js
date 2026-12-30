import { resolveCriterion } from '../../core/analysisCriteria.js';
import { stableHash } from '../../core/stableHash.js';
import { matchesRigidDomain } from '../../core/rigidDiaphragmValidation.js';
import { memberRotationalSpringEntries } from '../../core/memberReleaseContract.js';
import { buildFixedEndLoad, fixedEndTraceRow } from '../../loads/fixedEnd/index.js';
import { axialForcesFromDisplacements, TIMOSHENKO_CONSISTENT_KG } from '../geometricStiffness.js';
import { buildFixedDofs, conditionMemberLocalSystem } from '../linear3dAssembly.js';
import {
  dirVec,
  matTrans,
  matVec,
  memberReleaseDofs,
  solveLinearDetailed,
} from '../linear3dElement.js';
import { buildEquilibriumSummary } from '../linear3dPost.js';
import {
  buildFoundationEndActionContract,
  evaluateStationEndClosure,
} from '../foundation/index.js';
import { recoverMemberResult, sectionCheck } from '../linear3dRecovery.js';
import { buildMemberOffsetRecoveryTrace } from '../memberOffsets.js';
import {geometricForceAt} from '../memberForceField.js';
import { collectPrescribedDofs, supportMotionIssue } from '../domain/supportConstraints.js';
import { recoverElasticLinkRecords } from '../link/elasticLinkRecords.js';
import { recoverConstraintReactions } from '../domain/constraintReactions.js';
import {
  DIRECT_CONNECTION_VERSION,
  faceAxialForces,
  geometricResistingForces,
  recoverConnectionTrace,
  tangentLoads,
} from './connectionCondensation.js';
import { buildExpandedAnalysisDomain } from './analysisDomain.js';
import { buildPDeltaSplitTrace } from './split.js';
import {
  PDELTA_STABILITY_VERSION,
  criticalLoadScaleSteps,
  evaluateConstrainedTangentStability,
} from './stability.js';
import { activeTrussSystem, buildPDeltaTangentStiffness, directShellIssue } from './tangentStiffness.js';
import { nextUnilateralState, unilateralConfig, unilateralIssue, unilateralTrace } from '../elastic/unilateral.js';
import {
  expandConstraintDisplacements,
  reduceConstraintMatrix,
  reduceConstraintVector,
} from '../domain/constraintSystem.js';
import { resolvePDeltaFirstOrderSeed } from './firstOrderSeed.js';
import { compareFirstSecondOrderMoments } from './momentComparison.js';
import { compactIsolatedCoordinates, constraintCoordinateKinds, directDiaphragmIssues, directMemoryAdmission } from './constraintContext.js';

export const PDELTA_SECOND_ORDER_VERSION = 'p6-m5-pdelta-second-order-v1';
export const PDELTA_DIRECT_PRODUCT_VERSION = 'p21-m3-direct-pdelta-product-v5';

const DIRECT_METHOD = 'geometric-stiffness-second-order-direct';
const ITERATION_METHOD = 'picard-fixed-point-updated-axial-stiffness';
const DISPLACEMENT_KEYS = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];
const SPRING_KEYS = ['kx', 'ky', 'kz', 'krx', 'kry', 'krz'];

export function runSecondOrderPDelta(model = {}, factors = null, options = {}) {
  const machine = runSecondOrderPDeltaMachine(model, factors, options);
  let state = machine.next();
  while (!state.done) {
    const request = state.value;
    if (request.progress) options.onProgress?.(request.progress);
    state = machine.next(request.progress ? undefined : solveCpuTangent(request));
  }
  return state.value;
}

export function runCooperativeCpuPDelta(model, factors, options = {}) {
  return runSecondOrderPDeltaAsync(model, factors, { ...options, tangentSolver: solveCpuTangent });
}

export async function runSecondOrderPDeltaAsync(model = {}, factors = null, options = {}) {
  if (typeof options.tangentSolver !== 'function') {
    throw Object.assign(new Error('An async Direct P-Delta tangent solver is required.'), { code: 'PDELTA_ASYNC_TANGENT_SOLVER_REQUIRED' });
  }
  const machine = runSecondOrderPDeltaMachine(model, factors, options);
  options.throwIfCancelled?.();
  let state = machine.next();
  while (!state.done) {
    const request = state.value;
    let response;
    if (request.progress) {
      options.onProgress?.(request.progress);
      await options.yieldControl?.();
    } else {
      response = await options.tangentSolver(request);
    }
    options.throwIfCancelled?.();
    state = machine.next(response);
  }
  return state.value;
}

function* runSecondOrderPDeltaMachine(model = {}, factors = null, options = {}) {
  const admission = directMemoryAdmission(model, options);
  if (!admission.ok) return failedDirectResult('DIRECT_PDELTA_MEMORY_BUDGET', { status: 'blocked', admission });
  const diaphragmIssues = directDiaphragmIssues(model);
  if (diaphragmIssues.length) return failedDirectResult(diaphragmIssues[0].code, { status: 'blocked', diaphragmIssues });
  const domain = options.domain || buildExpandedAnalysisDomain(model, factors, { ...options, domainAdapter: 'direct-pdelta' });
  if (!domain.ok && domain.reason === 'PRESCRIBED_DISPLACEMENT_INVALID') {
    const invalid = directCompatibility(model, domain);
    if (!invalid.supported) return blockedDirectResult(invalid, domain);
  }
  if (!domain.ok) return failedDirectResult(domain.reason || 'CANONICAL_DOMAIN_INVALID', {
    domain,
    message: 'The canonical analysis domain is invalid.',
    status: 'blocked',
  });
  // A supplied domain can predate a change of geometry policy, section or
  // member override. An opted-in result must correspond to this source model.
  if (options.domain || options.canonicalBase) {
    if (!matchesRigidDomain(model, domain)) {
      return failedDirectResult('DIRECT_DIAPHRAGM_DOMAIN_MISMATCH', { domain, status: 'blocked' });
    }
    const requested = model.analysisSettings || {};
    const supplied = domain.solverModel?.analysisSettings || {};
    const key = 'elasticGeometricStiffness';
    if (Object.hasOwn(requested,key) !== Object.hasOwn(supplied,key)
      || (Object.hasOwn(requested,key) && (requested[key] !== supplied[key]
        || domain.sourceModelHash !== stableHash(model)))) {
      return failedDirectResult('TIMOSHENKO_KG_SETTING_INVALID', {
        domain, status:'blocked', message:'Rebuild the analysis domain with the current member and shear settings.',
      });
    }
  }
  const compatibility = directCompatibility(model, domain);
  if (!compatibility.supported) return blockedDirectResult(compatibility, domain);
  yield { progress: { stage: 'direct-pdelta-domain' } };

  const linear = resolvePDeltaFirstOrderSeed(model, factors, options);
  if (!linear.ok) {
    return failedDirectResult(linear.reason || 'LINEAR_FAILED', {
      linear,
      compatibility,
      domain,
      message: 'The first-order seed analysis failed.',
    });
  }
  yield { progress: { stage: 'direct-pdelta-seed' } };

  const directModel = { ...domain.solverModel, members: domain.members };
  const unilateral = unilateralConfig(directModel);
  if (unilateral && !linear.unilateral?.converged) {
    return failedDirectResult('DIRECT_PDELTA_UNILATERAL_SEED_REQUIRED', {
      linear, compatibility, domain, status: 'blocked',
      message: 'A converged first-order active set is required for this combination.',
    });
  }
  let activeSet = unilateral ? activeTrussSystem(directModel, new Set()) : null;
  const sourceConstraint = domain.constraint?.diaphragmCount || domain.constraint?.generalConstraintCount ? domain.constraint : null;
  const seedTangent = buildPDeltaTangentStiffness(directModel, { axialForces: {}, constraint: sourceConstraint, activeSet });
  if (!seedTangent.ok) {
    return failedDirectResult(seedTangent.reason || 'TANGENT_ASSEMBLY_FAILED', {
      ...(Object.hasOwn(directModel.analysisSettings || {}, 'elasticGeometricStiffness')
        && seedTangent.designEligibility?.status === 'blocked' ? { status: 'blocked' } : {}),
      linear,
      tangent: seedTangent,
      compatibility,
      domain,
      message: 'The direct tangent stiffness could not be assembled.',
    });
  }

  const criteria = directCriteria(model, options);
  const loadStepCount = Math.max(1, Math.trunc(Number(options.loadSteps ?? options.pDeltaLoadSteps) || 4));
  const assembly = seedTangent.assembly;
  const loadState = buildFactoredLoadState(domain, assembly);
  if (!loadState.ok) {
    return failedDirectResult(loadState.reason || 'PARTIAL_FIXITY_LOAD_CONDENSATION_FAILED', {
      linear,
      compatibility,
      domain,
      tangent: seedTangent,
      memberId: loadState.memberId || null,
      message: 'The factored member-load vector could not be conditioned for the connection springs.',
    });
  }
  const compact = compactIsolatedCoordinates(seedTangent, loadState.F);
  if (!compact.ok) return failedDirectResult(compact.reason, {
    status: 'blocked', linear, compatibility, domain, message: `A load acts on the isolated coordinate ${compact.key}.`,
  });
  const constraint = compact.constraint;
  if (compact.matrix) {
    seedTangent.constraint = constraint;
    seedTangent.constrainedKt = compact.matrix;
    seedTangent.constrainedFreeDofs = compact.matrix.map((_, i) => i);
  }
  const prescribed = buildPrescribedDisplacementState(domain.nodes, assembly);
  if (!prescribed.ok) {
    return failedDirectResult(prescribed.reason, {
      linear,
      compatibility,
      domain,
      tangent: seedTangent,
      message: prescribed.message,
      status: 'blocked',
    });
  }

  const characteristicLength = modelCharacteristicLength(domain);
  const linearD = displacementVector(domain.nodes, linear, assembly);
  if (unilateral) {
    const inactive = new Set(linear.unilateral.inactiveMemberIds);
    const ids = new Set(unilateral.members.map(m => m.id));
    if ([...inactive].some(id => !ids.has(id))) return failedDirectResult('DIRECT_PDELTA_UNILATERAL_SEED_INVALID', {
      linear, compatibility, domain, status: 'blocked',
    });
    activeSet = activeTrussSystem(directModel, inactive);
    if (!activeSet.ok) return failedDirectResult('UNILATERAL_MECHANISM', {
      linear, compatibility, domain, status: 'unstable', message: activeSet.reason,
    });
  }
  // Rebuild the seed transform after applying the factored fixed-end loads.
  // Otherwise affine end rotations would be missing from the axial seed.
  const loadedSeed = seedTangent.connections || activeSet?.inactiveMemberIds.size
    ? buildPDeltaTangentStiffness(directModel, { assembly, constraint, activeSet, axialForces: {}, stabilityTolerance: criteria.stabilityTolerance })
    : seedTangent;
  if (!loadedSeed.ok) return tangentFailure(loadedSeed, 'seed', 0, 0);
  const referenceAxialForces = faceAxialForces(
    assembly, loadedSeed, linearD, 1, axialForcesFromDisplacements(assembly, linearD),
  );
  for (const id of activeSet?.inactiveMemberIds || []) referenceAxialForces[id] = 0;
  // A proportional axial-force scan is invalid across a change of activity.
  // Still test positive definiteness at every actual trial and update.
  const critical = unilateral ? {
    status: 'not-available', reason: 'UNILATERAL_ACTIVE_SET_LOAD_DEPENDENT',
    criticalLoadFactor: null, demandToCriticalRatio: null, loadFactorMargin: null,
  } : yield* estimateCriticalStability(
    directModel,
    assembly,
    referenceAxialForces,
    criteria,
    tangentMatrix(seedTangent),
    constraint,
  );
  const initialStability = evaluateConstrainedTangentStability(tangentMatrix(loadedSeed), tangentFreeDofs(loadedSeed, assembly), {
    tolerance: criteria.stabilityTolerance,
    referenceMatrix: tangentMatrix(seedTangent),
    dofKinds: constraint ? constraintCoordinateKinds(constraint) : null,
  });
  if (!initialStability.stable) {
    return failedDirectResult('ELASTIC_TANGENT_NOT_POSITIVE_DEFINITE', {
      linear,
      compatibility,
      domain,
      tangent: seedTangent,
      status: 'unstable',
      message: 'The constrained elastic tangent is not positive definite.',
      stability: { status: 'unstable', initial: initialStability, critical },
    });
  }

  let currentD = new Array(linearD.length).fill(0);
  let currentAxial = {};
  let finalTangent = loadedSeed;
  let finalStability = initialStability;
  let finalDiagnostics = null;
  let finalCandidate = null;
  let finalF = new Array(loadState.F.length).fill(0);
  let finalLoadFactor = 0;
  let converged = true;
  let reason = 'CONVERGED';
  let instability = null;
  const steps = [];

  for (let step = 1; step <= loadStepCount; step += 1) {
    const lambda = step / loadStepCount;
    const targetF = loadState.F.map((value) => value * lambda);
    const targetDc = prescribed.values.map((value) => value * lambda);
    let stepConverged = false;
    let setChanges = 0;
    const iterations = [];

    for (let iteration = 1; iteration <= criteria.maxIter; iteration += 1) {
      yield { progress: { stage: 'direct-pdelta-iteration', step, stepCount: loadStepCount,
        iteration, maxIterations: criteria.maxIter } };
      const axialForces = iteration === 1 && !Object.keys(currentAxial).length
        ? scaleAxialForces(referenceAxialForces, lambda)
        : currentAxial;
      // An accepted update is the next trial at the same axial forces. This
      // reuse is local to the current solve and never crosses combinations.
      const reuseUpdated = axialForces === finalTangent.axialForces;
      const tangent = reuseUpdated ? finalTangent : buildPDeltaTangentStiffness(directModel, {
        assembly,
        constraint,
        activeSet,
        axialForces,
        stabilityTolerance: criteria.stabilityTolerance,
        includeTensionKg: criteria.includeTensionKg,
      });
      if (!tangent.ok) return tangentFailure(tangent, 'trial', step, iteration);
      const trialStability = reuseUpdated ? finalStability : evaluateConstrainedTangentStability(tangentMatrix(tangent), tangentFreeDofs(tangent, assembly), {
        tolerance: criteria.stabilityTolerance,
        referenceMatrix: tangentMatrix(seedTangent),
        dofKinds: constraint ? constraintCoordinateKinds(constraint) : null,
      });
      if (!trialStability.stable) {
        converged = false;
        reason = 'TANGENT_INSTABILITY';
        instability = { stage: 'trial', step, iteration, lambda, ...trialStability };
        finalTangent = tangent;
        iterations.push({
          iteration,
          ok: false,
          status: 'unstable',
          reason,
          lambda,
          stability: trialStability,
        });
        break;
      }

      const solved = yield {
        K: tangent.Kt,
        constrainedKt: tangent.constrainedKt,
        F: tangentLoads(tangent, targetF, lambda),
        Dc: targetDc,
        free: assembly.free,
        fixedDofs: assembly.fixedDofs,
        model: directModel,
        constraint,
        step,
        iteration,
        lambda,
      };
      if (!solved.ok) {
        converged = false;
        reason = solved.reason || 'TANGENT_SOLVE_FAILED';
        iterations.push({
          iteration,
          ok: false,
          status: 'failed',
          reason,
          lambda,
          diagnostics: solved.diagnostics,
          stability: trialStability,
        });
        break;
      }

      const nextD = solved.D;
      const nextAxial = faceAxialForces(assembly, tangent, nextD, lambda,
        axialForcesFromDisplacements(assembly, nextD, { fixedEndScale: lambda }));
      const update = unilateral && nextUnilateralState(unilateral, activeSet.inactiveMemberIds, nextAxial);
      if (update && !update.ok) return failedDirectResult(update.reason, {
        linear, compatibility, domain, memberId: update.memberId,
      });
      if (update?.changed) {
        setChanges += 1;
        activeSet = activeTrussSystem(directModel, update.next);
        if (!activeSet.ok) return failedDirectResult('UNILATERAL_MECHANISM', {
          linear, compatibility, domain, status: 'unstable', message: activeSet.reason,
        });
      }
      for (const id of activeSet?.inactiveMemberIds || []) nextAxial[id] = 0;
      const updatedTangent = buildPDeltaTangentStiffness(directModel, {
        assembly,
        constraint,
        activeSet,
        axialForces: nextAxial,
        stabilityTolerance: criteria.stabilityTolerance,
        includeTensionKg: criteria.includeTensionKg,
      });
      if (!updatedTangent.ok) return tangentFailure(updatedTangent, 'updated', step, iteration);
      const updatedF = tangentLoads(updatedTangent, targetF, lambda);
      const updatedStability = evaluateConstrainedTangentStability(tangentMatrix(updatedTangent), tangentFreeDofs(updatedTangent, assembly), {
        tolerance: criteria.stabilityTolerance,
        referenceMatrix: tangentMatrix(seedTangent),
        dofKinds: constraint ? constraintCoordinateKinds(constraint) : null,
      });
      const incrementNorms = scaledIncrementNorms(nextD, currentD, assembly.free, characteristicLength);
      const residualNorms = updatedTangent.constraint
        ? constrainedResidualNorms(updatedTangent.constraint, updatedTangent.Kt, nextD, updatedF)
        : scaledResidualNorms(updatedTangent.Kt, nextD, updatedF, assembly.free);
      const convergenceNorms = {
        translationIncrement: incrementNorms.translationIncrement,
        rotationIncrement: incrementNorms.rotationIncrement,
        forceResidual: residualNorms.forceResidual,
        momentResidual: residualNorms.momentResidual,
        dimensions: {
          ...incrementNorms.dimensions,
          ...residualNorms.dimensions,
        },
      };
      let iterationConverged = !update?.changed
        && convergenceNorms.translationIncrement <= criteria.translationIncrement
        && convergenceNorms.rotationIncrement <= criteria.rotationIncrement
        && convergenceNorms.forceResidual <= criteria.forceResidual
        && convergenceNorms.momentResidual <= criteria.momentResidual;

      // A small normalized free residual may still leave an appreciable
      // moment about the global origin. Use remaining iterations if the
      // independent final check fails and the axial forces are still moving.
      let recoveryRetry = null;
      if (iterationConverged && updatedStability.stable && step === loadStepCount
        && iteration < criteria.maxIter && Object.keys(nextAxial).some(id => nextAxial[id] !== axialForces[id])) {
        const candidate = buildDirectResult({
          model, domain, assembly, D: nextD, axialForces: nextAxial, F: updatedF,
          loadState, tangent: updatedTangent, convergence: { finalLoadFactor: lambda },
          stability: null, criteria, diagnostics: solved.diagnostics,
        });
        if (candidate.recovery.qualified) finalCandidate = candidate;
        else {
          recoveryRetry = candidate.recovery.reason;
          iterationConverged = false;
        }
      }
      iterations.push({
        iteration,
        ok: updatedStability.stable,
        status: updatedStability.stable ? (iterationConverged ? 'converged' : 'iterating') : 'unstable',
        lambda,
        ...(update ? { unilateral: update.trace } : {}),
        ...(recoveryRetry ? { recoveryRetry } : {}),
        convergenceNorms,
        convergenceScales: {
          translation: incrementNorms.translationScale,
          rotation: incrementNorms.rotationScale,
          force: residualNorms.forceScale,
          moment: residualNorms.momentScale,
        },
        maxDisplacement: maxTranslationalDisplacement(domain.nodes, nextD, assembly),
        maxLateralDisplacement: maxLateralDisplacement(domain.nodes, nextD, assembly),
        maxVerticalDisplacement: maxVerticalDisplacement(domain.nodes, nextD, assembly),
        stability: updatedStability,
        tangent: {
          ...(updatedTangent.summary.elasticGeometricStiffness ? {
            elasticGeometricStiffness: updatedTangent.summary.elasticGeometricStiffness,
          } : {}),
          geometricMemberCount: updatedTangent.summary.geometricMemberCount,
          compressionMemberCount: updatedTangent.summary.compressionMemberCount,
          maxAbsAxialForce: updatedTangent.summary.maxAbsAxialForce,
          limitationCodes: updatedTangent.summary.limitationCodes || [],
        },
      });
      currentD = nextD;
      currentAxial = nextAxial;
      finalTangent = updatedTangent;
      finalStability = updatedStability;
      finalDiagnostics = solved.diagnostics;
      finalF = updatedF;
      finalLoadFactor = lambda;

      if (!updatedStability.stable) {
        converged = false;
        reason = 'TANGENT_INSTABILITY';
        instability = { stage: 'updated', step, iteration, lambda, ...updatedStability };
        break;
      }
      if (update?.changed && setChanges >= unilateral.maxIterations) {
        converged = false;
        reason = 'UNILATERAL_NOT_CONVERGED';
        Object.assign(iterations.at(-1), { status: 'failed', ok: false, reason });
        break;
      }
      if (iterationConverged) {
        stepConverged = true;
        break;
      }
    }

    steps.push({
      step,
      lambda,
      converged: stepConverged,
      status: instability ? 'unstable' : stepConverged ? 'converged' : 'failed',
      iterations,
    });
    if (!stepConverged) {
      converged = false;
      if (reason === 'CONVERGED') reason = 'MAX_ITERATIONS';
      break;
    }
  }

  const finalIteration = steps.at(-1)?.iterations?.at(-1) || null;
  function tangentFailure(tangent, stage, step, iteration) {
    const unstable = tangent.reason === 'DIRECT_PDELTA_CONNECTION_INSTABILITY';
    return failedDirectResult(tangent.reason, {
      linear, compatibility, domain, status: unstable ? 'unstable' : 'failed',
      tangent: { reason: tangent.reason, memberId: tangent.memberId, stage, step, iteration },
      stability: { status: unstable ? 'unstable' : 'not-qualified', stable: false,
        internal: tangent.internal, memberId: tangent.memberId },
      message: tangent.internal?.basis && tangent.internal?.reason === 'FIXED_END_INTERIOR_MODE'
        ? 'A member has reached its fixed-end internal buckling load.'
        : 'An internal end rotation could not be stably condensed.',
    });
  }
  const stability = {
    version: PDELTA_STABILITY_VERSION,
    ...(finalTangent.summary?.stabilityBasis ? { basis: finalTangent.summary.stabilityBasis,
      approximateMemberIds: finalTangent.summary.approximateStabilityMemberIds } : {}),
    status: instability ? 'unstable' : converged ? 'stable' : 'not-qualified',
    stable: !instability && converged,
    tolerance: criteria.stabilityTolerance,
    initial: initialStability,
    final: finalIteration?.stability || initialStability,
    instability,
    critical,
  };
  const convergence = {
    converged,
    reason,
    iterationMethod: ITERATION_METHOD,
    solverClass: 'total-displacement-fixed-point',
    newtonRaphson: false,
    criteria,
    loadStepCount,
    completedLoadSteps: steps.filter((step) => step.converged).length,
    iterationCount: steps.reduce((sum, step) => sum + step.iterations.length, 0),
    finalLoadFactor,
    finalNorms: finalIteration?.convergenceNorms || null,
  };
  const result = finalCandidate || buildDirectResult({
    model,
    domain,
    assembly,
    D: currentD,
    axialForces: currentAxial,
    F: finalF,
    loadState,
    tangent: finalTangent,
    convergence,
    stability,
    criteria,
    diagnostics: finalDiagnostics,
  });
  const qualified = converged && stability.stable && result.recovery.qualified;
  result.convergence = convergence;
  result.stability = stability;
  result.ok = qualified;
  result.anyOk = qualified;
  if (unilateral) {
    const trials = steps.flatMap(row => row.iterations.map(iter => ({
      step: row.step, lambda: row.lambda, iteration: iter.iteration, ok: iter.ok, ...iter.unilateral,
    })));
    result.unilateral = { ...unilateralTrace(unilateral, activeSet.inactiveMemberIds, trials, converged),
      iterationLimitScope: 'active-set-solves-per-load-step' };
  }
  result.pDelta = {
    enabled: true,
    method: 'direct',
    ...(finalTangent.summary.elasticGeometricStiffness ? {
      elasticGeometricStiffness: finalTangent.summary.elasticGeometricStiffness,
    } : {}),
    solverMethod: DIRECT_METHOD,
    iterationMethod: ITERATION_METHOD,
    convergence,
    stability,
  };

  const limitationCodes = Array.from(new Set([
    ...(compatibility.limitationCodes || []),
    ...(seedTangent.summary?.limitationCodes || []),
    ...(finalTangent.summary?.limitationCodes || []),
  ]));
  const finalCompatibility = {
    ...compatibility,
    status: limitationCodes.length ? 'supported-with-limitation' : 'supported',
    limitationCodes,
  };
  const amplificationTrace = translationalAmplification(domain.nodes, assembly, linearD, currentD);
  result.firstOrderMomentComparison=compareFirstSecondOrderMoments(linear,result);
  const designEligibility = directDesignEligibility(converged, stability, result.recovery, finalCompatibility);
  const provenance = { ...directProvenance(domain, loadState), limitationCodes };
  result.pDelta.limitationCodes = limitationCodes;
  result.provenance = provenance;
  result.designEligibility = designEligibility;
  result.analysisDomain = domain.adapterIdentity || null;

  return {
    version: PDELTA_SECOND_ORDER_VERSION,
    productVersion: PDELTA_DIRECT_PRODUCT_VERSION,
    ok: qualified,
    converged,
    status: instability ? 'unstable' : qualified ? 'converged' : 'failed',
    reason: converged && !qualified ? designEligibility.reason || 'DIRECT_PDELTA_RECOVERY_NOT_QUALIFIED' : reason,
    method: DIRECT_METHOD,
    iterationMethod: ITERATION_METHOD,
    algorithm: 'load-step Picard fixed-point iteration with updated member axial geometric stiffness',
    ...(finalTangent.summary.elasticGeometricStiffness ? { tangent: finalTangent.summary } : {}),
    newtonRaphson: false,
    criteria,
    loadStepCount,
    linear,
    result,
    ...(unilateral ? { unilateral: result.unilateral } : {}),
    amplification: amplificationTrace.value,
    amplificationTrace,
    steps,
    iterations: steps.flatMap((step) => step.iterations.map((iteration) => ({ step: step.step, ...iteration }))),
    convergence,
    stability,
    compatibility: finalCompatibility,
    prescribedDisplacements: prescribed.trace,
    designEligibility,
    provenance,
    analysisDomain: domain.adapterIdentity || null,
    split: buildPDeltaSplitTrace(model, linear, result),
    notes: [
      'Direct analysis assembles Kt = Ke + Kg(N) with the project tension-positive axial sign convention.',
      'The constrained free tangent must remain positive definite at every trial and updated iteration.',
      'Reactions and member stations use the same elastic-plus-geometric member end-force formulation.',
      ...(limitationCodes.length ? [`Solver limitations: ${limitationCodes.join(', ')}.`] : []),
      'Legacy equivalent-load iteration is a separate diagnostic method and is not used by this route.',
    ],
  };
}

function directCriteria(model, options) {
  const eU = positive(resolveCriterion(model, 'pdelta.eU'), options.tolerance, options.pDeltaTolerance, 1e-6);
  const eR = positive(resolveCriterion(model, 'pdelta.eR'), options.residualTolerance, options.pDeltaResidualTolerance, 1e-6);
  return {
    eU,
    eR,
    translationIncrement: positive(options.translationTolerance, options.pDeltaTranslationTolerance, eU),
    rotationIncrement: positive(options.rotationTolerance, options.pDeltaRotationTolerance, eU),
    forceResidual: positive(options.forceResidualTolerance, options.pDeltaForceResidualTolerance, eR),
    momentResidual: positive(options.momentResidualTolerance, options.pDeltaMomentResidualTolerance, eR),
    stabilityTolerance: positive(options.stabilityTolerance, options.pDeltaStabilityTolerance, 1e-9),
    closureTolerance: positive(options.closureTolerance, options.pDeltaClosureTolerance, 1e-7),
    maxIter: Math.max(1, Math.trunc(positive(
      resolveCriterion(model, 'pdelta.maxIter'),
      options.maxIterations,
      options.pDeltaMaxIterations,
      20,
    ))),
    includeTensionKg: resolveCriterion(model, 'pdelta.includeTensionKg', true) !== false,
  };
}

function* estimateCriticalStability(model, assembly, referenceAxialForces, criteria, referenceMatrix, constraint) {
  const { stabilityTolerance: tolerance, includeTensionKg } = criteria;
  const compressionByMember = Object.fromEntries(Object.entries(referenceAxialForces)
    .filter(([, value]) => Number(value) < 0)
    .map(([memberId, value]) => [memberId, -Number(value)]));
  const referenceCompression = Math.max(0, ...Object.values(compressionByMember));
  const critical = yield* criticalLoadScaleSteps((scale) => buildPDeltaTangentStiffness(model, {
    assembly,
    constraint,
    axialForces: scaleAxialForces(referenceAxialForces, scale),
    stabilityTolerance: tolerance,
    includeTensionKg,
  }), constraint ? Array.from({ length: constraint.reducedDofCount }, (_, i) => i) : assembly.free, {
    tolerance,
    referenceCompression,
    hasInternalDofs: Object.values(assembly.memData).some(md => md.rel.length || md.partialFixity?.enabled
      || (model.analysisSettings?.elasticGeometricStiffness === TIMOSHENKO_CONSISTENT_KG && md.timoshenko?.enabled)),
    referenceMatrix,
    dofKinds: constraint ? constraintCoordinateKinds(constraint) : null,
  });
  const criticalLoadFactor = Number(critical.criticalLoadFactor);
  return {
    ...critical,
    ...(includeTensionKg === false ? { includeTensionKg: false } : {}),
    referenceAxialForces,
    referenceCompressionByMember: compressionByMember,
    referenceCompression,
    demandLoadFactor: 1,
    demandToCriticalRatio: Number.isFinite(criticalLoadFactor) && criticalLoadFactor > 0
      ? 1 / criticalLoadFactor
      : null,
    loadFactorMargin: Number.isFinite(criticalLoadFactor)
      ? criticalLoadFactor - 1
      : null,
  };
}

function buildFactoredLoadState(domain, assembly) {
  const F = new Array(assembly.ndof).fill(0);
  const nodalExternal = new Array(assembly.ndof).fill(0);
  for (const md of Object.values(assembly.memData || {})) {
    md.f0 = md.initialFixedEnd ? [...md.initialFixedEnd] : new Array(12).fill(0);
    md.fixedEndLoads = [];
  }

  for (const load of domain.loads) {
    if (load.type === 'nodal') {
      if (assembly.idx[load.node] == null || !Number.isFinite(Number(load.P))) continue;
      const direction = dirVec(load);
      const base = assembly.idx[load.node] * 6;
      for (let index = 0; index < 3; index += 1) {
        const value = direction[index] * Number(load.P);
        F[base + index] += value;
        nodalExternal[base + index] += value;
      }
      continue;
    }
    if (load.type === 'nmoment') {
      if (assembly.idx[load.node] == null || !Number.isFinite(Number(load.M))) continue;
      const direction=resolveMomentDirection(load);
      if(!direction.ok)throw Object.assign(new Error(direction.reason),{code:direction.reason,loadId:load.id});
      direction.global.forEach((v,k)=>{const dof=assembly.idx[load.node]*6+3+k,value=v*Number(load.M);F[dof]+=value;nodalExternal[dof]+=value;});
      continue;
    }
    const md = assembly.memData?.[load.member];
    if (!md) continue;
    const fixedEnd = buildFixedEndLoad(load, md.ax, md);
    if (!fixedEnd) continue;
    md.fixedEndLoads.push(fixedEndTraceRow(fixedEnd));
    for (let i = 0; i < 12; i += 1) md.f0[i] += fixedEnd.q0[i];
  }

  for (const [memberId, md] of Object.entries(assembly.memData || {})) {
    const conditioned = conditionMemberLocalSystem(md, memberId);
    if (!conditioned.ok) return conditioned;
    const equivalent = matVec(matTrans(md.T), conditioned.f0A).map((value) => -value);
    for (let i = 0; i < 12; i += 1) F[md.dof[i]] += equivalent[i];
  }
  addSpringSettlementLoads(domain.nodes, assembly.idx, F);
  return {
    ok: true,
    F,
    nodalExternal,
    loadCount: domain.loads.length,
    nonzeroDofCount: F.filter((value) => Math.abs(value) > 1e-14).length,
  };
}

function addSpringSettlementLoads(nodes, idx, F) {
  for (const node of nodes) {
    if (node.support !== 'spring') continue;
    const base = idx[node.id] * 6;
    SPRING_KEYS.forEach((key, index) => {
      const stiffness = Number(node.spring?.[key] || 0);
      const imposed = Number(node.settlement?.[key] ?? node.settlement?.[DISPLACEMENT_KEYS[index]] ?? 0);
      if (stiffness > 0 && Number.isFinite(imposed)) F[base + index] += stiffness * imposed;
    });
  }
}

function buildPrescribedDisplacementState(nodes, assembly) {
  const prescribed = collectPrescribedDofs(nodes);
  if (!prescribed.ok) {
    const issue = prescribed.errors[0];
    return { ok: false, reason: issue.code, message: issue.message };
  }
  const values = new Array(assembly.ndof).fill(0);
  const dofs = [];
  for (const { nodeId, component: dof, fullDof: globalDof, value, source } of prescribed.entries) {
    if (!assembly.fixedDofs.has(globalDof)) return {
      ok: false, reason: 'PRESCRIBED_DOF_NOT_RESTRAINED',
      message: `Cannot apply prescribed displacement at unrestrained DOF ${nodeId}.${dof}.`,
    };
    values[globalDof] = value;
    dofs.push({ nodeId, dof, globalDof, value, ...(source === 'prescribed' ? { source } : {}) });
  }
  return {
    ok: true,
    values,
    trace: {
      method: 'partitioned-Kff-Df-equals-Ff-minus-Kfc-Dc',
      count: dofs.length,
      dofs,
      springSettlementMethod: 'equivalent-spring-load-with-recovered-spring-reaction',
    },
  };
}
function solveCpuTangent({ K, F, Dc, free, fixedDofs, model, constraint, lambda, constrainedKt }) {
  const system = partitionedSystem(K, F, Dc, free, fixedDofs, constraint, lambda, constrainedKt);
  if (!system.free.length) return assemblePartitionedTangentSolution(system, [], null);
  const settings = model.analysisSettings || {};
  const solved = solveLinearDetailed(system.Kff, system.Ff, {
    criteriaModel: model,
    labels: constraint ? constraint.reducedDofs.map(row => row.key) : system.free.map((dof) => `dof:${dof}`),
    solver: settings.solver || settings.linearSolver,
    sparse: settings.useSparseSolver,
    sparseThreshold: settings.sparseThreshold,
  });
  if (!solved.ok) return { ok: false, reason: solved.reason, diagnostics: solved.diagnostics };
  return assemblePartitionedTangentSolution(system, solved.x, solved.diagnostics);
}

export function buildPartitionedTangentSystem(K, F, Dc, free, fixedDofs, constraint = null, lambda = 1) {
  return partitionedSystem(K, F, Dc, free, fixedDofs, constraint, lambda);
}

function partitionedSystem(K, F, Dc, free, fixedDofs, constraint, lambda, constrainedKt) {
  if (constraint) {
    const staged = { ...constraint, prescribed: constraint.prescribed.map(value => value * lambda) };
    const offset = matVec(K, staged.prescribed);
    return Object.freeze({
      Kff: constrainedKt || reduceConstraintMatrix(constraint, K),
      Ff: reduceConstraintVector(constraint, F.map((value, i) => value - offset[i])),
      free: Array.from({ length: constraint.reducedDofCount }, (_, i) => i),
      Dc: staged.prescribed, constraint: staged,
    });
  }
  const freeDofs = Array.from(free || [], Number);
  const constrained = [...(fixedDofs || [])].filter((dof) => Math.abs(Dc[dof] || 0) > 0);
  const Kff = freeDofs.map((i) => freeDofs.map((j) => K[i][j]));
  const Ff = freeDofs.map((i) => F[i] - constrained.reduce(
    (sum, dof) => sum + K[i][dof] * Dc[dof],
    0,
  ));
  return Object.freeze({
    Kff,
    Ff: Object.freeze(Ff),
    Dc: Object.freeze(Array.from(Dc || [], Number)),
    free: Object.freeze(freeDofs),
    constrained: Object.freeze(constrained),
  });
}

export function assemblePartitionedTangentSolution(system, solution, diagnostics = null) {
  const x = Array.from(solution || [], Number);
  if (x.length !== system.free.length || x.some((value) => !Number.isFinite(value))) {
    return { ok: false, reason: 'PDELTA_TANGENT_SOLUTION_INVALID', diagnostics };
  }
  if (system.constraint) return { ok: true, x, D: expandConstraintDisplacements(system.constraint, x),
    constraintCoordinates: x, constraint: system.constraint, diagnostics };
  const D = Array.from(system.Dc);
  system.free.forEach((dof, index) => {
    D[dof] = x[index] || 0;
  });
  return { ok: true, x, D, diagnostics };
}

function buildDirectResult({
  model,
  domain,
  assembly,
  D,
  axialForces,
  F,
  loadState,
  tangent,
  convergence,
  stability,
  criteria,
  diagnostics,
}) {
  const disp = Object.fromEntries(domain.nodes.map((node) => {
    const base = assembly.idx[node.id] * 6;
    return [node.id, D.slice(base, base + 6)];
  }));
  const memberResults = {};
  const foundationResults = {};
  const allMemberResults = {};
  const missingMemberIds = [];
  const inactiveMemberIds = new Set(tangent.inactiveMemberIds);
  const stationCount = Math.max(21, model.analysisSettings?.memberStations | 0 || 21);
  for (const member of domain.members) {
    if (inactiveMemberIds.has(member.id)) continue;
    const md = assembly.memData?.[member.id];
    if (!md) {
      if (!member.generated) missingMemberIds.push(member.id);
      continue;
    }
    const recovered = recoverConsistentMemberResult(
      member,
      md,
      D,
      domain.loads,
      stationCount,
      tangent.geometric.memberData?.[member.id],
      tangent.connections?.members[member.id],
    );
    allMemberResults[member.id] = recovered;
    if (!member.generated) {
      memberResults[member.id] = recovered;
      if (recovered.foundation) foundationResults[member.id] = recovered.foundation;
    }
  }

  const linkResults = recoverElasticLinkRecords(assembly.linkData, D);
  const reactionState = buildConsistentReactionState(
    domain,
    assembly,
    D,
    allMemberResults,
    loadState.nodalExternal.map((value) => value * convergence.finalLoadFactor),
    criteria.closureTolerance,
    linkResults,
  );
  const connectionFailures = Object.entries(allMemberResults)
    .filter(([, row]) => row.connection && !(row.connection.maxRelativeClosureResidual <= criteria.closureTolerance))
    .map(([id]) => id);
  const recoveryQualified = missingMemberIds.length === 0 && reactionState.closure.qualified && !connectionFailures.length;
  const recovery = {
    qualified: recoveryQualified,
    status: recoveryQualified ? 'qualified' : 'blocked',
    method: 'consistent-elastic-plus-geometric-member-end-force-recovery',
    resistingForceEquation: tangent.connections
      ? 'q_total = (Ke_raw + Kg_raw(N)) * d_member_face + f0_raw'
      : 'q_total = (Ke_local + Kg_local(N)) * d_local + f0_local',
    equilibriumForceEquation: tangent.connections
      ? 'q_equilibrium = q_total + Kf * d_member_face'
      : 'q_equilibrium = (Ke_local + Kg_local(N) + Kf) * d_local + f0_local',
    connectionKinematics: tangent.connections
      ? { version: DIRECT_CONNECTION_VERSION, elastic: 'recovered-member-face-rotation',
          geometric: 'recovered-member-face-rotation', failedMemberIds: connectionFailures }
      : null,
    memberCount: Object.keys(memberResults).length,
    generatedMemberCount: Object.keys(allMemberResults).length - Object.keys(memberResults).length,
    reactionNodeCount: Object.keys(reactionState.reactions).length,
    missingMemberIds,
    ...(tangent.inactiveMemberIds ? { inactiveMemberIds: tangent.inactiveMemberIds } : {}),
    elementNodeClosure: reactionState.closure,
  };
  const out = {
    ok: recovery.qualified,
    anyOk: recovery.qualified,
    disp,
    reactions: reactionState.reactions,
    constraintActions: reactionState.constraintActions,
    memberResults,
    foundationResults,
    ...(assembly.linkData.length ? { linkResults } : {}),
    axialForces,
    recovery,
    convergence,
    stability,
    resistingForces: {
      method: recovery.method,
      memberNodal: reactionState.memberNodal,
      nodalExternal: reactionState.nodalExternal,
      reactionVector: reactionState.reactionVector,
      constraintForces: reactionState.constraintForces,
      closureResidual: reactionState.closureResidual,
    },
    unstableMembers: new Set(),
    dmax: maxTranslationalDisplacement(domain.nodes, D, assembly),
    maxRatio: 0,
    ngCount: 0,
    okCount: 0,
    solver: directSolverSummary(tangent, D, F, assembly.free, diagnostics),
    elasticExpansion: domain.expansion.trace,
    semiRigidDiaphragm: domain.semiRigid,
    shellFrameAssembly: domain.shellAssembly,
    analysisDomain: domain.adapterIdentity || null,
  };
  for (const memberResult of Object.values(memberResults)) {
    out.dmax = Math.max(out.dmax, memberResult.dmaxM || 0);
    out.maxRatio = Math.max(out.maxRatio, memberResult.check?.ratio || 0);
    if (memberResult.check?.ok) out.okCount += 1;
    else out.ngCount += 1;
  }
  const geometricForces = tangent.connections
    ? geometricResistingForces(assembly, tangent.geometric, allMemberResults)
    : null;
  out.summary = buildDirectEquilibriumSummary(domain, out, tangent.geometric.KG, D, model, geometricForces);
  recovery.globalEquilibriumQualified = out.summary.equilibriumOk === true;
  recovery.qualified = recovery.qualified && recovery.globalEquilibriumQualified;
  recovery.status = recovery.qualified ? 'qualified' : 'blocked';
  if (connectionFailures.length) recovery.reason = 'DIRECT_PDELTA_CONNECTION_CLOSURE_FAILED';
  else if (!reactionState.closure.qualified) recovery.reason = reactionState.closure.reason || 'DIRECT_PDELTA_ELEMENT_NODE_CLOSURE_FAILED';
  else if (!recovery.globalEquilibriumQualified) recovery.reason = 'DIRECT_PDELTA_GLOBAL_EQUILIBRIUM_FAILED';
  return out;
}

function recoverConsistentMemberResult(member, md, D, loads, stationCount, geometricData, connection) {
  // Prevent the elastic recovery helper from separately condensing a hinge
  // already represented by the combined tangent's face transformation.
  const recoveryData = connection
    ? { ...md, rel: [], partialFixityApplication: connection.application }
    : md;
  const recovered = recoverMemberResult(member, recoveryData, D, loads, stationCount);
  if (geometricData?.timoshenko?.geometricStiffness?.formulation === TIMOSHENKO_CONSISTENT_KG) {
    recovered.timoshenko = geometricData.timoshenko;
  }
  const elasticEnd = (recovered.structuralEnd || recovered.end).slice();
  const jointLocalDisplacement = matVec(md.T, md.dof.map((dof) => Number(D[dof]) || 0));
  const geometricEnd = geometricData?.local
    ? matVec(geometricData.local, connection ? recovered.dl : jointLocalDisplacement)
    : new Array(12).fill(0);
  const totalEnd = elasticEnd.map((value, index) => value + geometricEnd[index]);
  const endActionContract = buildFoundationEndActionContract({
    foundation: md.foundation,
    localDisplacements: recovered.dl,
    structuralEnd: totalEnd,
    structuralEquation: 'Ks*d+f0_external+Kg*d',
  });
  const foundationEnd = endActionContract.foundationEnd;
  const equilibriumEnd = endActionContract.equilibriumEnd;
  const quantities = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'];
  const elasticStations = Object.fromEntries(quantities.map((key) => [key, recovered[key].slice()]));
  const elasticConstitutiveStations = Object.fromEntries(quantities.map((key) => [
    key,
    (recovered.constitutiveStations?.[key] || recovered[key]).slice(),
  ]));
  const geometricStations = geometricStationContributions(geometricEnd, recovered.xs, recovered.L);
  for (const key of quantities) {
    recovered[key] = elasticStations[key].map((value, index) => value + geometricStations[key][index]);
  }
  recovered.elasticEnd = elasticEnd;
  recovered.geometricEnd = geometricEnd;
  recovered.forceRecoveryInput={...recovered.forceRecoveryInput,version:'member-force-recovery-v2-geometric',geometricEndForces:[...geometricEnd]};
  recovered.structuralEnd = endActionContract.structuralEnd;
  recovered.foundationEnd = foundationEnd;
  recovered.end = totalEnd;
  recovered.secondOrderEnd = totalEnd;
  recovered.equilibriumEnd = equilibriumEnd;
  recovered.endActionContract = endActionContract;
  recovered.elasticStations = elasticStations;
  recovered.geometricStations = geometricStations;
  recovered.constitutiveStations = {
    xs: recovered.xs,
    ...Object.fromEntries(quantities.map((key) => [
      key,
      elasticConstitutiveStations[key].map((value, index) => value + geometricStations[key][index]),
    ])),
  };
  recovered.equilibriumStations = {
    xs: recovered.xs,
    ...Object.fromEntries(quantities.map((key) => [key, recovered[key]])),
  };
  recovered.constitutiveStationEndClosure = evaluateStationEndClosure(
    recovered.structuralEnd,
    recovered.constitutiveStations,
    { basis: 'secondOrderStructuralEnd', spanLoads: recovered.forceRecoveryInput.spanLoads },
  );
  recovered.stationEndClosure = evaluateStationEndClosure(
    equilibriumEnd,
    recovered.equilibriumStations,
    { basis: 'secondOrderEquilibriumEnd', spanLoads: recovered.forceRecoveryInput.spanLoads },
  );
  recovered.globalEnd = matVec(matTrans(md.T), totalEnd);
  if (md.offsetKinematics?.applied) recovered.offset = buildMemberOffsetRecoveryTrace(md.offsetKinematics, totalEnd);
  recovered.globalEquilibriumEnd = matVec(matTrans(md.T), equilibriumEnd);
  recovered.recoveryMethod = 'elastic-shared-recovery-plus-end-consistent-geometric-recovery';
  recovered.matrixOwnership = {
    ...(recovered.matrixOwnership || {}),
    structuralEndForce: 'klStructural*d+f0External+kg*d',
    foundationEndForce: recovered.foundation ? 'klFoundation*d' : 'zero',
    equilibriumEndForce: 'structuralEnd+foundationEnd',
    stationRecoveryStart: 'secondOrderEquilibriumEnd',
  };
  recovered.geometricRecoveryKinematics = connection
    ? 'combined-tangent-member-face-displacement'
    : 'member-joint-local-displacement';
  if (connection) {
    recovered.matrixOwnership.releaseRecovery = 'klTotal+kg';
    recoverConnectionTrace(connection, md, jointLocalDisplacement, recovered);
  }
  recovered.Nmax = maxAbsValues(recovered.N);
  recovered.Vymax = maxAbsValues(recovered.Vy);
  recovered.Vzmax = maxAbsValues(recovered.Vz);
  recovered.Tmax = maxAbsValues(recovered.Tq);
  recovered.Mymax = maxAbsValues(recovered.My);
  recovered.Mzmax = maxAbsValues(recovered.Mz);
  recovered.check = sectionCheck(md.section, md.material, recovered, recovered.L);
  recovered.geometricStationEndClosure = geometricStationEndClosure(geometricEnd, geometricStations);
  return recovered;
}

function geometricStationContributions(end, xs, L) {
  const rows=Array.from(xs,x=>geometricForceAt(end,L,x));
  return Object.fromEntries(['N','Vy','Vz','Tq','My','Mz'].map(key=>[key,rows.map(r=>r[key])]));
}

function geometricStationEndClosure(end, stations) {
  const expected = {
    N: [-end[0], end[6]],
    Vy: [-end[1], end[7]],
    Vz: [-end[2], end[8]],
    Tq: [-end[3], end[9]],
    My: [end[4], -end[10]],
    Mz: [-end[5], end[11]],
  };
  const residuals = {};
  let maximumResidual = 0;
  for (const [key, values] of Object.entries(stations)) {
    residuals[key] = [values[0] - expected[key][0], values.at(-1) - expected[key][1]];
    maximumResidual = Math.max(maximumResidual, ...residuals[key].map(Math.abs));
  }
  return { ok: maximumResidual <= 1e-12, maximumResidual, residuals };
}

function buildConsistentReactionState(domain, assembly, D, allMemberResults, nodalExternal, tolerance, linkResults) {
  const memberNodal = new Array(assembly.ndof).fill(0);
  const gross = Float64Array.from(nodalExternal, Math.abs);
  let peakEndForce = 0, peakEndMoment = 0;
  function addInternal(dof, force) {
    memberNodal[dof] += force;
    gross[dof] += Math.abs(force);
    if (dof % 6 < 3) peakEndForce = Math.max(peakEndForce, Math.abs(force));
    else peakEndMoment = Math.max(peakEndMoment, Math.abs(force));
  }
  for (const [memberId, result] of Object.entries(allMemberResults)) {
    const md = assembly.memData[memberId];
    const equilibriumEnd = result.globalEquilibriumEnd || result.globalEnd;
    if (!md || !equilibriumEnd) continue;
    for (let index = 0; index < 12; index += 1) addInternal(md.dof[index], equilibriumEnd[index]);
  }
  for (const { id, dof } of assembly.linkData) {
    const force = linkResults[id].globalEndForce;
    dof.forEach((index, i) => addInternal(index, force[i]));
  }
  const restrained = buildFixedDofs(domain.nodes);
  const prescribed = collectPrescribedDofs(domain.nodes, restrained);
  const reactions = {};
  const reactionVector = new Array(assembly.ndof).fill(0);
  const constraintForces = new Array(assembly.ndof).fill(0);
  // memberNodal excludes the node springs. Subtract their physical reactions
  // before decomposing the residual, then report each spring exactly once.
  for (const [i, node] of domain.nodes.entries()) {
    if (node.support !== 'spring') continue;
    const base = 6 * i;
    const values = springReactionValues(node, D.slice(base, base + 6));
    values.forEach((value, j) => {
      reactionVector[base + j] = value;
      gross[base + j] += Math.abs(value);
    });
  }
  const separation = prescribed.ok ? recoverConstraintReactions({
    nodes: domain.nodes,
    residual: memberNodal.map((value, i) => value - nodalExternal[i] - reactionVector[i]),
    gross,
    fixedDofs: restrained,
    constraint: domain.constraint,
    rigidDiaphragms: domain.rigidDiaphragms,
    tolerance,
  }) : { ok: false, reason: prescribed.errors[0].code };
  const constraintActions = separation.ok
    ? separation.constraintActions
    : { rows: [], recoveryFailure: separation.reason };
  const hasActions = constraintActions.rows.length > 0;
  if (separation.ok) {
    for (const [dof, value] of separation.overrides) reactionVector[dof] += value;
    for (const row of constraintActions.rows) constraintForces[row.fullDof] = row.force;
    for (const [i, node] of domain.nodes.entries()) {
      const base = i * 6;
      if (!node.support && !DISPLACEMENT_KEYS.some((_, j) => restrained.has(base + j))) continue;
      reactions[node.id] = reactionObject(reactionVector.slice(base, base + 6));
    }
  }
  const closureResidual = memberNodal.map((value, dof) => (
    value - nodalExternal[dof] - reactionVector[dof] - constraintForces[dof]
  ));
  const forceIndices = closureResidual.map((_value, dof) => dof).filter((dof) => dof % 6 < 3);
  const momentIndices = closureResidual.map((_value, dof) => dof).filter((dof) => dof % 6 >= 3);
  // Adjacent element end moments can almost exactly cancel at every joint
  // of a continuous beam. Keep the unassembled end-action scale for each
  // dimension without accumulating a larger allowance on a finer mesh.
  const forceScale = Math.max(
    1, peakEndForce,
    vectorNorm(forceIndices.map((dof) => memberNodal[dof])),
    vectorNorm(forceIndices.map((dof) => nodalExternal[dof])),
    vectorNorm(forceIndices.map((dof) => reactionVector[dof])),
  );
  const momentScale = Math.max(
    1, peakEndMoment,
    vectorNorm(momentIndices.map((dof) => memberNodal[dof])),
    vectorNorm(momentIndices.map((dof) => nodalExternal[dof])),
    vectorNorm(momentIndices.map((dof) => reactionVector[dof])),
  );
  const forceResidualNorm = vectorNorm(forceIndices.map((dof) => closureResidual[dof])) / forceScale;
  const momentResidualNorm = vectorNorm(momentIndices.map((dof) => closureResidual[dof])) / momentScale;
  const constraintWork = domain.constraint && hasActions
    ? reduceConstraintVector(domain.constraint, constraintForces) : [];
  const coordinateKinds = constraintWork.length ? constraintCoordinateKinds(domain.constraint) : [];
  const constraintWorkResidual = Math.max(
    vectorNorm(constraintWork.filter((_, i) => coordinateKinds[i] === 'translation')) / forceScale,
    vectorNorm(constraintWork.filter((_, i) => coordinateKinds[i] === 'rotation')) / momentScale,
  );
  const qualified = separation.ok && forceResidualNorm <= tolerance && momentResidualNorm <= tolerance
    && constraintWorkResidual <= tolerance;
  const closure = {
    version: 'p7-m8-element-node-closure-v1',
    method: hasActions
      ? 'assembled-member-forces-minus-nodal-loads-minus-reactions-minus-constraint-forces'
      : 'assembled-total-member-end-forces-minus-nodal-loads-minus-reactions',
    qualified,
    status: qualified ? 'PASS' : 'FAIL',
    ...(!separation.ok ? { reason: separation.reason } : {}),
    tolerance,
    forceResidualNorm,
    momentResidualNorm,
    forceScale,
    momentScale,
    maximumForceResidual: Math.max(0, ...forceIndices.map((dof) => Math.abs(closureResidual[dof]))),
    maximumMomentResidual: Math.max(0, ...momentIndices.map((dof) => Math.abs(closureResidual[dof]))),
    ...(hasActions ? { constraintWorkResidual, reactionRecovery: separation.trace } : {}),
  };
  return { reactions, reactionVector, memberNodal, nodalExternal, constraintForces, constraintActions, closureResidual, closure };
}
function tangentMatrix(tangent) {
  return tangent.stabilityKt || tangent.constrainedKt || tangent.Kt;
}

function tangentFreeDofs(tangent, assembly) {
  return tangent.constrainedFreeDofs || assembly.free;
}

function springReactionValues(node, displacement) {
  return SPRING_KEYS.map((key, index) => {
    const imposed = Number(node.settlement?.[key] ?? node.settlement?.[DISPLACEMENT_KEYS[index]] ?? 0);
    return -Number(node.spring?.[key] || 0) * ((displacement[index] || 0) - (Number.isFinite(imposed) ? imposed : 0));
  });
}

function reactionObject(values) {
  return {
    rx: values[0],
    ry: values[1],
    rz: values[2],
    rmx: values[3],
    rmy: values[4],
    rmz: values[5],
  };
}

function buildDirectEquilibriumSummary(domain, out, KG, D, criteriaModel = {}, geometricForces = null) {
  const base = buildEquilibriumSummary(domain.nodes, domain.members, domain.loads, out, {
    equilibriumLimit: resolveCriterion(criteriaModel, 'audit.equilibriumRelative', 1e-8),
  });
  if (!Array.isArray(base.forceResidual) || !Array.isArray(base.momentResidual) || !Array.isArray(KG)) {
    return { ...base, equilibriumMethod: 'shared-static-audit-no-geometric-correction' };
  }
  const geometric = nodalResultant(domain.nodes, geometricForces || matVec(KG, D));
  const forceResidual = subtract3(base.forceResidual, geometric.force);
  const momentResidual = subtract3(base.momentResidual, geometric.moment);
  const forceScale = Math.max(base.forceScale || 1, maxAbs3(geometric.force));
  const momentScale = Math.max(base.momentScale || 1, maxAbs3(geometric.moment));
  const forceResidualNorm = maxAbs3(forceResidual) / forceScale;
  const momentResidualNorm = maxAbs3(momentResidual) / momentScale;
  const equilibriumResidual = Math.max(forceResidualNorm, momentResidualNorm);
  const equilibriumLimit = Number(base.equilibriumLimit) || 1e-8;
  const independentFailure = base.equilibriumFailureReason && base.equilibriumFailureReason !== 'EQUILIBRIUM_LIMIT_EXCEEDED' ? base.equilibriumFailureReason : null;
  const equilibriumStatus = !independentFailure && forceResidualNorm <= equilibriumLimit && momentResidualNorm <= equilibriumLimit
    ? 'PASS'
    : 'FAIL';
  return {
    ...base,
    equilibriumVersion: 'p25-direct-geometric-resultant-equilibrium-v3-constraints',
    equilibriumMethod: 'independent-global-resultant-audit-with-assembled-KG-u-correction',
    uncorrectedResidualResultant: base.residualResultant,
    uncorrectedEquilibriumResidual: base.equilibriumResidual,
    geometricStiffnessForceResultant: geometric.force,
    geometricStiffnessMomentResultant: geometric.moment,
    geometricStiffnessResultant: [...geometric.force, ...geometric.moment],
    forceResidual,
    momentResidual,
    residualResultant: [...forceResidual, ...momentResidual],
    forceScale,
    momentScale,
    forceResidualNorm,
    momentResidualNorm,
    forceEquilibriumResidual: forceResidualNorm,
    momentEquilibriumResidual: momentResidualNorm,
    equilibriumResidual,
    equilibriumStatus,
    equilibriumOk: equilibriumStatus === 'PASS',
    designBlocked: equilibriumStatus !== 'PASS',
    equilibriumFailureReason: equilibriumStatus === 'PASS' ? null : independentFailure || 'EQUILIBRIUM_LIMIT_EXCEEDED',
  };
}

function nodalResultant(nodes, values) {
  const force = [0, 0, 0];
  const moment = [0, 0, 0];
  nodes.forEach((node, index) => {
    const base = index * 6;
    const nodalForce = values.slice(base, base + 3);
    const nodalCouple = values.slice(base + 3, base + 6);
    const point = [Number(node.x) || 0, Number(node.y) || 0, Number(node.z) || 0];
    add3Into(force, nodalForce);
    add3Into(moment, cross3(point, nodalForce));
    add3Into(moment, nodalCouple);
  });
  return { force, moment };
}

function directCompatibility(model, domain) {
  const releaseMemberIds = domain.members
    .filter((member) => memberReleaseDofs(member).length > 0)
    .map((member) => member.id);
  const rigidDiaphragmIds = (domain.rigidDiaphragms || []).map(item => item.id);
  const unilateralMemberIds = domain.members
    .filter((member) => ['tensionOnly', 'compressionOnly'].includes(member.behavior || member.type))
    .map((member) => member.id);
  const prescribedIssues = domain.nodes.map(supportMotionIssue).filter(Boolean);
  const partialFixityRows = domain.members
    .map((member) => ({ memberId: member.id, entries: memberRotationalSpringEntries(member) }))
    .filter((row) => row.entries.length);
  const partialFixityMemberIds = partialFixityRows.map((row) => row.memberId);
  const partialFixityReleaseLimitMemberIds = partialFixityRows
    .filter((row) => row.entries.some((entry) => entry.stiffness === 0))
    .map((row) => row.memberId);
  const blockers = [];
  const shellIssue = directShellIssue({ ...domain.solverModel, members: domain.members });
  if (shellIssue) blockers.push(shellIssue);
  const loadIssue = unilateralIssue(unilateralConfig(domain.solverModel), domain);
  if (loadIssue) blockers.push(loadIssue);
  blockers.push(...prescribedIssues);
  const limitationCodes = domain.links?.length ? ['ELASTIC_LINK_LINEAR_STIFFNESS_ONLY'] : [];
  if (unilateralMemberIds.length) limitationCodes.push('UNILATERAL_ACTIVE_SET_LOAD_DEPENDENT');
  if (domain.shellAssembly?.equivalentShellCount) limitationCodes.push('EQUIVALENT_SHELL_GLOBAL_RESPONSE_ONLY');
  return {
    supported: blockers.length === 0,
    status: blockers.length ? 'blocked' : limitationCodes.length ? 'supported-with-limitation' : 'supported',
    blockers,
    releaseMemberIds,
    rigidDiaphragmIds,
    unilateralMemberIds,
    partialFixityMemberIds,
    partialFixityReleaseLimitMemberIds,
    limitationCodes,
    prescribedIssues,
    expandedDomain: {
      version: domain.version,
      memberCount: domain.members.length,
      generatedMemberCount: domain.generatedMemberIds.length,
      loadCount: domain.loads.length,
    },
  };
}

function blockedDirectResult(compatibility, domain) {
  const blocker = compatibility.blockers[0];
  return failedDirectResult(blocker.code, {
    compatibility,
    domain,
    message: blocker.message,
    status: 'blocked',
  });
}

function failedDirectResult(reason, details = {}) {
  const designEligibility = {
    eligible: false,
    status: 'blocked',
    reason,
    message: details.message || 'Direct P-Delta did not produce a qualified result.',
  };
  return {
    version: PDELTA_SECOND_ORDER_VERSION,
    productVersion: PDELTA_DIRECT_PRODUCT_VERSION,
    ok: false,
    converged: false,
    reason,
    status: details.status || 'failed',
    method: DIRECT_METHOD,
    iterationMethod: ITERATION_METHOD,
    linear: details.linear || null,
    tangent: details.tangent || null,
    result: null,
    iterations: [],
    steps: [],
    convergence: {
      converged: false,
      reason,
      iterationMethod: ITERATION_METHOD,
      solverClass: 'total-displacement-fixed-point',
      newtonRaphson: false,
      loadStepCount: 0,
      completedLoadSteps: 0,
      iterationCount: 0,
    },
    stability: details.stability || null,
    compatibility: details.compatibility || null,
    admission: details.admission || null,
    diaphragmIssues: details.diaphragmIssues || [],
    designEligibility,
    provenance: directProvenance(details.domain),
    analysisDomain: details.domain?.adapterIdentity || null,
  };
}

function directDesignEligibility(converged, stability, recovery, compatibility = null) {
  if (stability.status === 'unstable') {
    return {
      eligible: false,
      status: 'blocked',
      reason: 'DIRECT_PDELTA_TANGENT_INSTABILITY',
      message: 'The constrained tangent lost positive definiteness before the full load was completed.',
    };
  }
  if (!converged) {
    return {
      eligible: false,
      status: 'blocked',
      reason: 'DIRECT_PDELTA_NOT_CONVERGED',
      message: 'Direct P-Delta did not converge for the full factored combination.',
    };
  }
  if (!recovery.qualified) {
    return {
      eligible: false,
      status: 'blocked',
      reason: recovery.reason || 'DIRECT_PDELTA_RECOVERY_NOT_QUALIFIED',
      message: 'Element-node closure or global equilibrium did not qualify.',
    };
  }
  const limitationCodes = Array.from(new Set(compatibility?.limitationCodes || []));
  return {
    eligible: true,
    status: limitationCodes.length ? 'qualified-with-limitation' : 'qualified',
    reason: null,
    limitationCodes,
    source: 'direct-pdelta-recovered-result',
  };
}

function directProvenance(domain, loadState = null) {
  return {
    requestedMethod: 'direct',
    routedMethod: 'direct',
    solver: 'runSecondOrderPDelta',
    solverMethod: DIRECT_METHOD,
    iterationMethod: ITERATION_METHOD,
    solverVersion: PDELTA_SECOND_ORDER_VERSION,
    productVersion: PDELTA_DIRECT_PRODUCT_VERSION,
    analysisDomainVersion: domain?.version || null,
    canonicalDomain: domain?.adapterIdentity || null,
    loadVectorSource: loadState ? 'expanded-factored-load-domain' : null,
    recovery: 'consistent-elastic-plus-geometric-member-end-force-recovery',
  };
}

function scaledIncrementNorms(next, previous, free, characteristicLength) {
  const translation = free.filter((dof) => dof % 6 < 3);
  const rotation = free.filter((dof) => dof % 6 >= 3);
  const translationDelta = vectorNorm(translation.map((dof) => (next[dof] || 0) - (previous[dof] || 0)));
  const rotationDelta = vectorNorm(rotation.map((dof) => (next[dof] || 0) - (previous[dof] || 0)));
  const translationScale = Math.max(
    characteristicLength * 1e-12,
    vectorNorm(translation.map((dof) => next[dof] || 0)),
    vectorNorm(translation.map((dof) => previous[dof] || 0)),
  );
  const rotationScale = Math.max(
    1e-12,
    vectorNorm(rotation.map((dof) => next[dof] || 0)),
    vectorNorm(rotation.map((dof) => previous[dof] || 0)),
  );
  return {
    translationIncrement: translationDelta / translationScale,
    rotationIncrement: rotationDelta / rotationScale,
    translationScale,
    rotationScale,
    dimensions: {
      translationIncrement: 'length/length',
      rotationIncrement: 'rotation/rotation',
    },
  };
}

function scaledResidualNorms(K, D, F, free) {
  const resisting = matVec(K, D);
  const residual = resisting.map((value, index) => value - F[index]);
  const force = free.filter((dof) => dof % 6 < 3);
  const moment = free.filter((dof) => dof % 6 >= 3);
  const forceScale = Math.max(
    1,
    vectorNorm(force.map((dof) => F[dof] || 0)),
    vectorNorm(force.map((dof) => resisting[dof] || 0)),
  );
  const momentScale = Math.max(
    1,
    vectorNorm(moment.map((dof) => F[dof] || 0)),
    vectorNorm(moment.map((dof) => resisting[dof] || 0)),
  );
  return {
    forceResidual: vectorNorm(force.map((dof) => residual[dof] || 0)) / forceScale,
    momentResidual: vectorNorm(moment.map((dof) => residual[dof] || 0)) / momentScale,
    forceScale,
    momentScale,
    dimensions: {
      forceResidual: 'force/force',
      momentResidual: 'moment/moment',
    },
  };
}

function translationalAmplification(nodes, assembly, firstOrder, secondOrder) {
  const candidates = [];
  let referenceScale = 0;
  for (const node of nodes) {
    const base = assembly.idx[node.id] * 6;
    for (let component = 0; component < 3; component += 1) {
      referenceScale = Math.max(referenceScale, Math.abs(Number(firstOrder[base + component]) || 0));
    }
  }
  const floor = Math.max(1e-15, referenceScale * 1e-10);
  for (const node of nodes) {
    const base = assembly.idx[node.id] * 6;
    for (let component = 0; component < 3; component += 1) {
      const first = Number(firstOrder[base + component]) || 0;
      const second = Number(secondOrder[base + component]) || 0;
      if (Math.abs(first) <= floor) continue;
      candidates.push({
        nodeId: node.id,
        component: DISPLACEMENT_KEYS[component],
        firstOrder: first,
        secondOrder: second,
        ratio: Math.abs(second) / Math.abs(first),
      });
    }
  }
  const governing = candidates.reduce((best, row) => (
    !best || row.ratio > best.ratio ? row : best
  ), null);
  return {
    method: 'maximum-translational-component-ratio',
    value: governing?.ratio ?? 1,
    governing,
    referenceScale,
    candidateCount: candidates.length,
    excludesRotations: true,
  };
}

function displacementVector(nodes, result, assembly) {
  const D = new Array(assembly.ndof || nodes.length * 6).fill(0);
  for (const node of nodes) {
    const base = assembly.idx[node.id] * 6;
    const d = result.disp?.[node.id] || [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6; i += 1) D[base + i] = Number(d[i]) || 0;
  }
  return D;
}

function modelCharacteristicLength(domain) {
  return Math.max(1e-9, ...Object.values(domain.solverModel?.members || domain.members).map((member) => {
    const a = domain.nodes.find((node) => node.id === member.n1);
    const b = domain.nodes.find((node) => node.id === member.n2);
    return a && b ? Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0)) : 0;
  }));
}

function maxTranslationalDisplacement(nodes, D, assembly) {
  return Math.max(0, ...nodes.map((node) => {
    const base = assembly.idx[node.id] * 6;
    return Math.hypot(D[base] || 0, D[base + 1] || 0, D[base + 2] || 0);
  }));
}

function maxLateralDisplacement(nodes, D, assembly) {
  return Math.max(0, ...nodes.map((node) => {
    const base = assembly.idx[node.id] * 6;
    return Math.hypot(D[base] || 0, D[base + 1] || 0);
  }));
}

function maxVerticalDisplacement(nodes, D, assembly) {
  return Math.max(0, ...nodes.map((node) => {
    const base = assembly.idx[node.id] * 6;
    return Math.abs(D[base + 2] || 0);
  }));
}

function directSolverSummary(tangent, D, F, free, diagnostics) {
  const K = tangent.Kt;
  const residuals = tangent.constraint
    ? constrainedResidualNorms(tangent.constraint, K, D, F)
    : scaledResidualNorms(K, D, F, free);
  return {
    type: 'pdelta-direct-geometric-tangent',
    ...(tangent.constraint?.isolatedKeys ? { isolatedCoordinates: tangent.constraint.isolatedKeys } : {}),
    method: DIRECT_METHOD,
    iterationMethod: ITERATION_METHOD,
    forceResidualNorm: residuals.forceResidual,
    momentResidualNorm: residuals.momentResidual,
    forceScale: residuals.forceScale,
    momentScale: residuals.momentScale,
    diagnostics,
  };
}

function constrainedResidualNorms(constraint, K, D, F) {
  const residual = K.map((row, rowIndex) => (
    row.reduce((sum, value, column) => sum + value * D[column], 0) - F[rowIndex]
  ));
  const reducedResidual = reduceConstraintVector(constraint, residual);
  const reducedLoad = reduceConstraintVector(constraint, F);
  const kinds = constraintCoordinateKinds(constraint);
  const norm = (values, kind) => vectorNorm(values.filter((_, i) => kinds[i] === kind));
  const forceScale = Math.max(1, norm(reducedLoad, 'translation'));
  const momentScale = Math.max(1, norm(reducedLoad, 'rotation'));
  return {
    forceResidual: norm(reducedResidual, 'translation') / forceScale,
    momentResidual: norm(reducedResidual, 'rotation') / momentScale,
    forceScale,
    momentScale,
  };
}

function scaleAxialForces(forces, scale) {
  return Object.fromEntries(Object.entries(forces).map(([memberId, value]) => [memberId, value * scale]));
}

function vectorNorm(values) {
  return Math.hypot(...values.map((value) => Number(value) || 0));
}

function maxAbsValues(values) {
  return Math.max(0, ...values.map((value) => Math.abs(Number(value) || 0)));
}

function subtract3(a, b) {
  return [0, 1, 2].map((index) => (Number(a[index]) || 0) - (Number(b[index]) || 0));
}

function add3Into(target, values) {
  for (let index = 0; index < 3; index += 1) target[index] += Number(values[index]) || 0;
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function maxAbs3(values) {
  return Math.max(0, ...values.map((value) => Math.abs(Number(value) || 0)));
}

function positive(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0) return number;
  }
  return 1;
}
import {resolveMomentDirection} from '../../loads/momentDirection.js';
