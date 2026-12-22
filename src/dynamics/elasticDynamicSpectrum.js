import { reviewSpectrumSpacing } from '../core/spectrumSpacing.js';
import { stableHash } from '../core/stableHash.js';
import { buildBaseShearScaleTrace } from '../results/rsa/baseShearScale.js';
import { spectralAcceleration } from './modal.js';
import { combineModalScalars } from './modalCombination.js';
import { unitModalResponses, responseRow } from './elasticDynamicRecovery.js';
import { checkCancelled, ensure } from './elasticDynamicInputs.js';

export function spectrumPacket(state) {
  const { options, result, channels } = state;
  const { directions, dampingRatio, method, spectrum, offset, limit } = options;
  const unit = unitModalResponses(state);
  const combine = (values) => {
    ensure(values.every(Number.isFinite), 'DYNAMIC_MODAL_VALUE_INVALID');
    const scalar = combineModalScalars(result.modes.map((mode, i) => ({
      modeId: mode.id, period: mode.period, omega: mode.omega, value: values[i],
    })), {method, dampingRatio});
    ensure(scalar.modeCount === result.modes.length && Number.isFinite(scalar.value), 'DYNAMIC_MODAL_COMBINATION_INVALID');
    return scalar.value;
  };

  const rows = [], cases = [], warnings = [];
  const spacing=reviewSpectrumSpacing(result.modes,directions,method);
  if (spacing) warnings.push(spacing.code);
  for (const [index, direction] of directions.entries()) {
    checkCancelled(options.signal);
    const axis = ['x','y','z'].indexOf(direction);
    const modes = result.modes.map((mode, i) => {
      const { gamma, effectiveMass, massRatio } = mode.participation[direction];
      const sa = spectralAcceleration(mode.period, spectrum);
      const q = gamma * sa / mode.eigenvalue;
      const baseReaction = unit[i].total[axis] * q;
      const baseShear = effectiveMass * sa;
      ensure([q, sa, baseShear, baseReaction].every(Number.isFinite)
        && Math.abs(baseReaction + baseShear) <= 1e-7 * Math.max(1, baseShear),
      'DYNAMIC_MODAL_BASE_SHEAR_MISMATCH', { modeId: mode.id, direction });
      return { id: mode.id, period: mode.period, gamma, sa, q, massRatio, baseReaction, baseShear };
    });
    // Sum each signed modal reaction over all supports FIRST. Combining
    // magnitudes of individual support reactions would invent a larger force.
    const raw = combine(modes.map((entry) => entry.baseReaction));
    const minimum = spectrum.minimumBaseShear[direction] ?? 0;
    const trace = buildBaseShearScaleTrace({
      rsa: { method, combined: { [direction]: { method, baseShear: raw } } },
      directionMinima: { [direction]: minimum },
    });
    ensure(!trace.designBlocked, trace.rows[0]?.reason || 'DYNAMIC_BASE_SHEAR_UNAVAILABLE');
    const scaleFactor = options.applyBaseShearScaling ? trace.rows[0].scaleFactor : 1;
    ensure(Number.isFinite(scaleFactor) && scaleFactor >= 1 && Number.isFinite(raw * scaleFactor),
      'DYNAMIC_BASE_SHEAR_SCALE_INVALID');
    if (raw < minimum && !options.applyBaseShearScaling) warnings.push('DYNAMIC_BASE_SHEAR_SCALING_DISABLED');
    cases.push({
      ...state.participation[direction], modes, scaleFactor, beforeBaseShear: raw,
      minimumBaseShear: minimum, baseShear: raw * scaleFactor,
    });
    const start = index * channels.length;
    for (let j = Math.max(0, offset - start); j < Math.min(channels.length, offset + limit - start); j++) {
      checkCancelled(options.signal);
      const channel = channels[j];
      let peak;
      for (let p = 0; p < channel.positions.length; p++) {
        const modalValues = unit.map((sample, i) => sample.values[2 * j + p] * modes[i].q);
        const unscaled = combine(modalValues);
        if (!peak || unscaled > peak.unscaled) peak = { p, unscaled, modalValues };
      }
      rows.push(responseRow(channel, direction, peak.p, peak.unscaled * scaleFactor, {
        modalValues: peak.modalValues, scaleFactor, magnitudeOnly: true,
      }));
    }
  }
  return {
    rows, cases, warnings, responseScope: 'independent-direction-and-component-modal-magnitudes',
    spectrum: {
      ...(spacing ? {modeSpacingReview:spacing} : {}),
      dampingRatio, scale: spectrum.scale, ordinate: 'sa-times-scale', pointCount: spectrum.points.length,
      points: spectrum.points.map(({ period, sa }) => ({ period, sa })), pointsHash: stableHash(spectrum.points),
      inputUnit: 'g-ratio', accelerationUnit: 'm/s2', periodUnit: 's',
      baseShearScalingEnabled: options.applyBaseShearScaling,
      modalValues: 'signed-contributors-before-base-shear-scaling-in-mode-order',
    },
  };
}
