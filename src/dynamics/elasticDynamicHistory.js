import { cscDiagonal, cscMatVec, extractCscSubmatrix } from '../compute/sparse/matrix.js';
import { createElasticFactorSession } from '../compute/elastic/factorSession.js';
import { runLinearSdofTha } from './elasticCompleteness.js';
import { unitModalEnergyError } from './linearThaPoint.js';
import { rayleighCoefficients, rayleighModeRatio, runLinearDirectTha } from './linearDirectIntegration.js';
import { checkCancelled, directHistoryFits, DYNAMIC_PACKET_LIMITS, ensure } from './elasticDynamicInputs.js';
import { responseRow, sampleRecovery, unitModalResponses } from './elasticDynamicRecovery.js';

function auditEnergy(options, audit, basis) {
  const toleranceCeiling = DYNAMIC_PACKET_LIMITS.energyTolerance;
  const tolerance = Math.min(options.energyTol, toleranceCeiling);
  const qualified = audit.qualified !== false && Number.isFinite(audit.maxRelativeError) && audit.maxRelativeError <= tolerance;
  const energy = {
    ...audit, basis, tolerance, requestedTolerance: options.energyTol, toleranceCeiling,
    qualified, status: qualified ? 'passed' : 'failed',
  };
  ensure(qualified, 'DYNAMIC_HISTORY_ENERGY_FAILED', energy);
  return energy;
}

export function historyPacket(state) {
  const { options, channels } = state;
  const { directions: [direction], series, integration, offset, limit, dt, step } = options;
  const axis = ['x','y','z'].indexOf(direction);
  const last = Math.min(offset + limit, channels.length);
  const samples = series.accelerations.length;
  const selected = Array(last - offset).fill(null);
  const history = integration === 'direct' ? directHistory(state, axis) : modalHistory(state, axis);
  let governing = null;
  // Preserve the sign, station and sample of every peak independently. For a
  // joint check callers can ask for an exact step and a fixed station ratio.
  for (let i = step ?? 0; i < (step == null ? samples : step + 1); i++) {
    checkCancelled(options.signal);
    const sample = history.at(i);
    ensure(Number.isFinite(sample.baseReaction), 'DYNAMIC_HISTORY_BASE_NONFINITE');
    if (governing == null || Math.abs(sample.baseReaction) > Math.abs(governing.baseReaction)) {
      governing = { baseReaction: sample.baseReaction, step: i, time: i * dt };
    }
    for (let j = offset; j < last; j++) {
      const channel = channels[j];
      for (let p = 0; p < channel.positions.length; p++) {
        const value = sample.values[2 * j + p];
        ensure(Number.isFinite(value), 'DYNAMIC_HISTORY_RESULT_NONFINITE');
        const prev = selected[j - offset];
        if (!prev || Math.abs(value) > Math.abs(prev.value)) {
          selected[j - offset] = { p, value, step: i };
        }
      }
    }
  }
  const rows = selected.map(({p, value, step: i}, j) => responseRow(channels[offset + j], direction, p, value, {
    step: i, time: i * dt, magnitudeOnly: false,
  }));
  return {
    rows, warnings: history.warnings,
    cases: [{ ...state.participation[direction], ...governing, baseShear: Math.abs(governing.baseReaction) }],
    responseScope: step == null ? 'signed-peaks-at-independent-discrete-steps' : 'signed-selected-step',
    history: {
      integration, dampingType: options.dampingType, dampingRatio: options.dampingRatio,
      dt, recordId: series.recordId, sampleCount: samples, sourceSampleCount: series.source.sampleCount,
      duration: series.target.duration, seriesHash: series.seriesHash,
      sourceRecordHash: options.sourceRecordHash, normalizedRecordHash: options.normalizedRecordHash,
      timeUnit: series.timeUnit, targetDt: dt, interpolation: series.interpolation,
      accelerationUnit: options.accelerationUnit, accelerationScale: options.accelerationScale,
      unitConversionFactor: options.accelerationUnit === 'g' ? 9.80665 : 1,
      totalAccelerationScale: (options.accelerationUnit === 'g' ? 9.80665 : 1) * options.accelerationScale,
      inputDt: series.source.dt, accelerationOutputUnit: 'm/s2',
      selectedStep: step, selectedTime: step == null ? null : step * dt, stationRatio: options.stationRatio,
      energyTol: history.energy.tolerance, energy: history.energy, damping: history.damping,
      groundConstraintCorrection: history.groundConstraintCorrection ?? 'included-in-direct-acceleration',
      displacementReference: 'relative-to-ground',
      supportReference: 'support-on-structure-elastic-only-excludes-grounded-mass',
    },
  };
}

function params(options) {
  return {
    dt: options.dt, accelerations: options.series.accelerations, accelerationUnit: options.accelerationUnit,
    accelerationScale: options.accelerationScale, displacementUnit: 'm', recordId: options.series.recordId,
    dampingRatio: options.dampingRatio,
  };
}

// The ground influence vector r need not be admissible at an eccentrically
// restrained rigid floor. Project it using *all* massive reduced coordinates,
// independently of the retained modes. The difference is carried directly
// by restraints. Omitting it gives correct motions but incorrect reactions.
function groundConstraintResponse(state, axis) {
  const { constraintDomain: domain, system, mass } = state;
  if (!domain.applied) return null;
  const { massMatrix, map } = domain;
  const diagonal = cscDiagonal(massMatrix);
  const active = domain.system.free.filter((index) => diagonal[index] > 0);
  const rhs = new Float64Array(domain.system.ndof);
  for (let i = axis; i < mass.length; i += 6) {
    if (system.fixedDofs.has(i)) continue;
    for (const [column, coefficient] of map.rows[i]) rhs[column] += coefficient * mass[i];
  }
  const factor = createElasticFactorSession();
  let solved;
  try {
    solved = factor.solve(extractCscSubmatrix(massMatrix,active),active.map((i) => rhs[i]),
      {groupKey:'dynamic-ground-influence',componentKey:'active-mass',matrixClass:'spd'});
  } finally {
    factor.dispose();
  }
  ensure(solved.ok && solved.x.every(Number.isFinite), 'DYNAMIC_GROUND_PROJECTION_FAILED');
  const reduced = new Float64Array(domain.system.ndof);
  active.forEach((column,i) => { reduced[column] = solved.x[i]; });
  const projected = domain.expandVector(reduced);
  const correction = mass.map((m,i) => system.fixedDofs.has(i) ? 0 : m * (projected[i] - (i%6 === axis ? 1 : 0)));
  const max = (values) => values.reduce((largest,v) => Math.max(largest,Math.abs(v)),0);
  if (max(correction) <= 64 * Number.EPSILON * max(mass)) return null;
  return sampleRecovery(state,new Float64Array(system.ndof),correction);
}

function modalHistory(state, axis) {
  const { options, result, channels } = state;
  const { directions: [direction], offset, limit, dampingRatio } = options;
  const unit = unitModalResponses(state);
  const end = Math.min(offset + limit, channels.length) * 2;
  const rayleigh = options.dampingType === 'rayleigh' ? rayleighCoefficients(result.modes, dampingRatio) : null;
  const ground = groundConstraintResponse(state,axis);
  const acceleration = new Float64Array(options.series.accelerations.length);
  const transferCoefficients = [];
  let maxRelativeError = 0;
  const coordinates = result.modes.map((mode,index) => {
    checkCancelled(options.signal);
    const gamma = mode.participation[direction].gamma;
    const ratio = rayleigh ? rayleighModeRatio(rayleigh, mode.omega) : dampingRatio;
    const modal = runLinearSdofTha({ ...params(options), period: mode.period, dampingRatio: ratio });
    const history = new Float64Array(modal.rows.length);
    const velocity = unit[index].transfer && rayleigh?.stiffnessCoefficient ? new Float64Array(modal.rows.length) : null;
    transferCoefficients.push(velocity);
    maxRelativeError = Math.max(maxRelativeError, unitModalEnergyError(modal.rows, mode, ratio));
    for (let step = 0; step < history.length; step++) {
      const row = modal.rows[step];
      history[step] = row.displacement * gamma;
      if (index === 0) acceleration[step] = row.groundAcceleration;
      if (velocity) velocity[step] = row.velocity * gamma * rayleigh.stiffnessCoefficient;
    }
    return history;
  });
  const energy = auditEnergy(options, { maxRelativeError }, 'unit-modal-coordinate-midpoint-work');
  const values = new Float64Array(end);
  return {
    warnings: [],
    groundConstraintCorrection: ground ? 'mass-projected-ground-restraint-force' : 'none-required',
    energy,
    damping: { type: options.dampingType, ratio: dampingRatio,
      massCoefficient: rayleigh?.massCoefficient ?? null, stiffnessCoefficient: rayleigh?.stiffnessCoefficient ?? null },
    at(step) {
      values.fill(0, 2 * offset);
      let baseReaction = ground ? ground.total[axis] * acceleration[step] : 0;
      if (ground) for (let k = 2*offset; k < end; k++) values[k] = ground.values[k] * acceleration[step];
      for (let i = 0; i < coordinates.length; i++) {
        const q = coordinates[i][step];
        baseReaction += unit[i].total[axis] * q;
        for (let k = 2 * offset; k < end; k++) values[k] += unit[i].values[k] * q;
        if (transferCoefficients[i]) {
          const factor = transferCoefficients[i][step];
          baseReaction += unit[i].transfer.sum[axis] * factor;
          for (const [k,force] of unit[i].transfer.entries) if (k >= 2*offset && k < end) values[k] += force * factor;
        }
      }
      return { values, baseReaction };
    },
  };
}

function directHistory(state, axis) {
  const { result, options, system, mass } = state;
  const { signal, dampingType, directions: [direction] } = options;
  const n = result.mass.modalDofCount;
  const samples = options.series.accelerations.length;
  const limits = DYNAMIC_PACKET_LIMITS;
  ensure(directHistoryFits(n,system.ndof,samples), 'DYNAMIC_DIRECT_BUDGET', { activeDofs: n, samples });
  const integration = result.dynamicSystem.integration;
  checkCancelled(signal);
  const run = runLinearDirectTha({
    ...params(options),
    mass: integration.mass, stiffness: integration.stiffness, signal, dampingType,
    modes: result.modes.map((mode) => ({ ...mode, dynamicVector: integration.projectModeVector(mode) })),
    forceVector: integration.forceVectors[direction], energyTol: Math.min(options.energyTol, limits.energyTolerance),
  });
  checkCancelled(signal);
  ensure(run.ok && run.rows.length === samples, run.reason || 'DYNAMIC_DIRECT_FAILED');
  const energy = auditEnergy(options, run.energy, 'direct-reduced-coordinate-midpoint-work');
  if (dampingType === 'modal') ensure(run.damping.audit?.passed, 'DYNAMIC_DAMPING_AUDIT_FAILED');
  const warnings = dampingType === 'modal' && result.modes.length < n ? ['DYNAMIC_UNRETAINED_MODES_UNDAMPED'] : [];

  function dampingForce(velocity) {
    if (dampingType === 'rayleigh') {
      const kv = cscMatVec(system.K, velocity);
      return kv.map((force, i) => run.damping.massCoefficient * mass[i] * velocity[i] + run.damping.stiffnessCoefficient * force);
    }
    const forces = new Float64Array(system.ndof);
    for (const mode of result.modes) {
      const projected = velocity.reduce((sum, v, i) => sum + mode.vector[i] * mass[i] * v, 0);
      const factor = 2 * options.dampingRatio * mode.omega * projected;
      for (let i = 0; i < forces.length; i++) forces[i] += factor * mass[i] * mode.vector[i];
    }
    return forces;
  }

  return {
    warnings,
    energy,
    damping: {
      type: dampingType, ratio: options.dampingRatio,
      massCoefficient: run.damping.massCoefficient ?? null,
      stiffnessCoefficient: run.damping.stiffnessCoefficient ?? null,
    },
    at(step) {
      const row = run.rows[step];
      const u = integration.expandVector(row.displacement);
      const v = integration.expandVector(row.velocity);
      const a = integration.expandVector(row.acceleration);
      const damping = dampingForce(v);
      // Uniform ground acceleration. The dynamic mass vector at the free
      // coordinates is the same one assembled in the eigenproblem. Report
      // the elastic support action; damping is an effective nodal load.
      const effective = mass.map((m, i) => system.fixedDofs.has(i) ? 0
        : -m * (a[i] + (i % 6 === axis ? row.groundAcceleration : 0)) - damping[i]);
      const sample = sampleRecovery(state, u, effective);
      return { values: sample.values, baseReaction: sample.total[axis] };
    },
  };
}
