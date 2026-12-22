// Independent stability check for a model with rotationally released ends.
// The solution still uses the consistent cubic element. At compression P,
// EI v'''' + P v'' = 0 with prescribed end translations and rotations
// gives the exact slope-deflection matrix EI/L * [[S,C],[C,S]] about
// the displaced chord. A single cubic element alone overestimates Pcr.
import { matMul, matTrans } from '../linear3dElement.js';
import { condensePartialFixity } from '../partialFixity.js';

export const CONNECTION_STABILITY_BASIS = 'beam-column-chord-rotation-stability-v1';
const planes = [
  { inertia: 'Iz', indices: [1, 5, 7, 11], sign: 1 },
  { inertia: 'Iy', indices: [2, 4, 8, 10], sign: -1 },
];

function stabilityFunctions(z) {
  // z=P L²/(EI). Divide all three series by z² to avoid cancellation near
  // zero. The first omitted powers for |z|<1 are smaller than roundoff.
  if (Math.abs(z) < 1) {
    let S = 0, C = 0, denominator = 0, term = 1 / 6;
    for (let n = 2; n <= 11; ++n) {
      S += (2 * n - 2) * term;
      C += term;
      denominator += (2 * n - 2) * term / (2 * n);
      term *= -z / (2 * n * (2 * n + 1));
    }
    return [S / denominator, C / denominator];
  }
  const b = Math.sqrt(Math.abs(z));
  if (z > 0) {
    const s = Math.sin(b), c = Math.cos(b);
    const denominator = 2 * (1 - c) - b * s;
    return [b * (s - b * c) / denominator, b * (b - s) / denominator];
  }
  const t = Math.tanh(b), sech = 2 * Math.exp(-b) / (1 + Math.exp(-2 * b));
  const denominator = 2 * (sech - 1) + b * t;
  return [b * (b - t) / denominator, b * (t - b * sech) / denominator];
}

function correctedMemberBlock(md, raw, tolerance) {
  const L = md.ax.L, compression = -raw.axialForce;
  const local = md.kl.map((row, i) => row.map((v, j) => v + raw.local[i][j]));
  for (const { inertia, indices, sign } of planes) {
    const EI = md.material.E * md.section[inertia];
    const z = compression * L ** 2 / EI;
    if (!Number.isFinite(z)) return { stable: false, reason: 'INVALID_BEAM_COLUMN_STIFFNESS', inertia };
    // Beyond this pole a zero end-translation AND zero end-rotation mode
    // has already buckled. No joint or connection spring can restrain it.
    if (z >= 4 * Math.PI ** 2 * (1 - tolerance)) return {
      stable: false, reason: 'FIXED_END_INTERIOR_MODE', inertia, normalizedCompression: z,
    };
    const [S, C] = stabilityFunctions(z);
    const ds = (S - (4 - 2 * z / 15)) * EI / L;
    const dc = (C - (2 + z / 30)) * EI / L;
    const a = [sign / L, 1, -sign / L, 0];
    const b = [sign / L, 0, -sign / L, 1];
    for (const [i, row] of indices.entries()) for (const [j, col] of indices.entries()) {
      local[row][col] += ds * (a[i] * a[j] + b[i] * b[j]) + dc * (a[i] * b[j] + b[i] * a[j]);
    }
  }
  return { stable: true, local };
}

export function connectionStabilityCorrections(assembly, geometric, members, checkInternalBlock, tolerance = 1e-9) {
  const changes = [], approximatedMemberIds = [];
  for (const [memberId, raw] of Object.entries(geometric.memberData)) {
    if (raw.behavior !== 'frame' || !raw.axialForce) continue;
    const md = assembly.memData[memberId];
    const connection = members[memberId];
    if (md.taper || md.timoshenko?.enabled || md.foundation?.active) {
      // The constant EI differential equation does not represent these
      // elements. Do not certify a coarse compressed segment near buckling.
      approximatedMemberIds.push(memberId);
      const EI = md.material.E * Math.min(md.section.Iy, md.section.Iz);
      const z = -raw.axialForce * md.ax.L ** 2 / EI;
      if (z >= Math.PI ** 2 * (1 - tolerance)) return {
        ok: false, reason: 'DIRECT_PDELTA_CONNECTION_REFINEMENT_REQUIRED', memberId,
        internal: { stable: false, reason: 'NONPRISMATIC_OR_SHEAR_OR_FOUNDATION', normalizedCompression: z },
      };
      continue;
    }
    const exact = correctedMemberBlock(md, raw, tolerance);
    if (!exact.stable) return { ok: false, reason: 'DIRECT_PDELTA_CONNECTION_INSTABILITY', memberId, internal: exact };
    let exactK = exact.local;
    if (connection) {
      const { entries } = connection;
      const internal = checkInternalBlock(md, exactK, entries, tolerance);
      if (!internal.stable) return {
        ok: false, reason: 'DIRECT_PDELTA_CONNECTION_INSTABILITY', memberId,
        internal: { ...internal, basis: CONNECTION_STABILITY_BASIS },
      };
      const reduced = condensePartialFixity(exactK, md.f0, { enabled: true, entries });
      if (!reduced.ok) return { ok: false, reason: reduced.reason, memberId };
      exactK = reduced.klC;
    }
    const delta = exactK.map((row, i) => row.map((v, j) =>
      v - (connection ? connection.application.klC[i][j] : md.kl[i][j] + raw.local[i][j])));
    changes.push({ dofs: md.dof, delta: matMul(matTrans(md.T), matMul(delta, md.T)) });
  }
  return { ok: true, changes, approximatedMemberIds, basis: CONNECTION_STABILITY_BASIS };
}

export function applyStabilityCorrections(Kt, corrections) {
  if (!corrections?.changes?.length) return null;
  const checked = Kt.map(row => row.slice());
  for (const { dofs, delta } of corrections.changes) {
    dofs.forEach((row, i) => dofs.forEach((col, j) => { checked[row][col] += delta[i][j]; }));
  }
  return checked;
}
