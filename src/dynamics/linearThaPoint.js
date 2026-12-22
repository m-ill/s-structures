import { LINEAR_THA_POINT_VERSION } from '../core/linearThaResponse.js';
import { createElasticFactorSession } from '../compute/elastic/factorSession.js';

const axes = ['x', 'y', 'z'];

// Select once, before looking at the motion. The static modal flexibility
// score avoids display-scale vectors, cancellation between modes, and changing
// the measured node or component as each sample arrives.
export function selectLinearThaPoint(solverNodeIds, modes, direction, displacementUnit, direct = null) {
  const axis = axes.indexOf(direction);
  let selection = 'maximum-absolute-modal-flexibility-sum';
  let best = -1, largest = 0;
  for (let i = 0; i < solverNodeIds.length; i++) {
    let score = 0;
    for (const mode of modes) {
      const participation = mode.participation[direction];
      if (!(participation.massRatio > 1e-12)) continue;
      score += Math.abs(mode.vector[i * 6 + axis] * participation.gamma) / mode.eigenvalue;
    }
    if (score > largest) { best = i; largest = score; }
  }
  if (best < 0 && direct) {
    // Direct integration can excite DOFs outside the selected modal basis.
    // Find a responding physical DOF even when all retained modes are orthogonal.
    const factor = createElasticFactorSession();
    let solved;
    try {
      solved = factor.solve(direct.mass, direct.forceVectors[direction], {
        groupKey:'linear-tha-influence', componentKey:'active-mass', matrixClass:'spd',
      });
    } finally {
      factor.dispose();
    }
    if (!solved.ok) throw Object.assign(new Error('DYNAMIC_GROUND_PROJECTION_FAILED'), {code:'DYNAMIC_GROUND_PROJECTION_FAILED'});
    const influence = direct.expandVector(solved.x);
    selection = 'direct-active-excitation-component';
    for (let i = 0; i < solverNodeIds.length; i++) {
      const score = Math.abs(influence[i * 6 + axis]);
      if (score > largest) { best = i; largest = score; }
    }
  }
  if (best < 0) return null;
  return {
    version: LINEAR_THA_POINT_VERSION, nodeId: solverNodeIds[best],
    direction, component: 'u' + direction, basis: 'relative-to-ground',
    selection, displacementUnit, dof: best * 6 + axis,
  };
}

export function unitModalEnergyError(rows, mode, ratio) {
  let work = 0, loss = 0, maxRelativeError = 0;
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1], row = rows[i];
    const du = row.displacement - prev.displacement;
    work -= 0.5 * (row.groundAcceleration + prev.groundAcceleration) * du;
    loss += ratio * mode.omega * (row.velocity + prev.velocity) * du;
    const energy = 0.5 * (row.velocity ** 2 + mode.eigenvalue * row.displacement ** 2);
    const error = Math.abs(energy + loss - work) / Math.max(1, energy, Math.abs(work));
    maxRelativeError = Math.max(maxRelativeError, error);
  }
  return maxRelativeError;
}

export function observeModalRow(modal, coefficients, step, dt) {
  let displacement = 0, velocity = 0, acceleration = 0;
  for (let j = 0; j < modal.length; j++) {
    const row = modal[j].trace.rows[step];
    displacement += row.displacement * coefficients[j];
    velocity += row.velocity * coefficients[j];
    acceleration += row.acceleration * coefficients[j];
  }
  const groundAcceleration = modal[0].trace.rows[step].groundAcceleration;
  return {
    step, time: step * dt, groundAcceleration,
    displacement, response: { displacement, velocity, acceleration, absoluteAcceleration:acceleration+groundAcceleration },
  };
}

export function observeDirectRows(result, point, direct) {
  result.responsePoint = point;
  result.units.absoluteAcceleration = result.units.relativeAcceleration;
  result.responseScope = 'fixed-relative-node-component';
  let peak = 0;
  result.rows = result.rows.map(row => {
    const fullDisplacement = direct.expandVector(row.displacement);
    const displacement = fullDisplacement[point.dof];
    const acceleration = direct.expandVector(row.acceleration)[point.dof];
    peak = Math.max(peak, Math.abs(displacement));
    return {
      ...row, fullDisplacement,
      response: {
        displacement,
        velocity: direct.expandVector(row.velocity)[point.dof],
        acceleration, absoluteAcceleration:acceleration+row.groundAcceleration,
      },
    };
  });
  result.maxDisplacement = peak;
  result.finalState = result.rows.at(-1) || null;
  return result;
}
