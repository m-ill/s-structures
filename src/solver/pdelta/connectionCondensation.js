import { MEMBER_ROTATIONAL_SPRING_DOFS } from '../../core/memberReleaseContract.js';
import { matMul, matTrans, matVec } from '../linear3dElement.js';
import { buildPartialFixityRecoveryTrace, condensePartialFixity } from '../partialFixity.js';
import { evaluateConstrainedTangentStability } from './stability.js';
import { connectionStabilityCorrections } from './beamColumnStability.js';

export const DIRECT_CONNECTION_VERSION = 'direct-combined-face-rotation-v1';
const keys = Object.entries(MEMBER_ROTATIONAL_SPRING_DOFS);
const approximation = 'PARTIAL_FIXITY_PRISMATIC_KG_APPROXIMATION';

// A moment release is the k=0 end of the same internal-rotation problem.
// Keep the internal variables until Ke, Kfoundation, Kg(N) and f0 are all present.
function connectionEntries(md) {
  const entries = new Map();
  for (const entry of md.partialFixity?.entries || []) {
    if (entries.has(entry.dof) && entries.get(entry.dof).stiffness !== entry.stiffness) return null;
    entries.set(entry.dof, entry);
  }
  for (const dof of md.rel) {
    if (entries.has(dof) && entries.get(dof).stiffness !== 0) return null;
    const key = keys.find(([, value]) => value === dof)?.[0];
    if (!key) return null;
    entries.set(dof, { key, dof, axis: key[1], end: key[2].toLowerCase(), stiffness: 0,
      stiffnessRatio: 0, fixityFactor: 0, binaryRelease: true });
  }
  return [...entries.values()].sort((a, b) => a.dof - b.dof);
}

// Schur condensation alone does not certify stability. An internal buckling
// mode can cross zero while the reduced tangent stays positive definite.
function checkInternalBlock(md, local, entries, tolerance) {
  const scale = entries.map(({ dof, stiffness }) =>
    Math.sqrt(Math.max(Math.abs(md.kl[dof][dof]), stiffness, Number.MIN_VALUE)));
  const block = entries.map(({ dof: row, stiffness }, i) => entries.map(({ dof: col }, j) =>
    (local[row][col] / scale[i]) / scale[j] + (i === j ? (stiffness / scale[i]) / scale[i] : 0)));
  if (block.some(row => row.some(v => !Number.isFinite(v)))) {
    return { stable: false, reason: 'NONFINITE_CONNECTION_BLOCK' };
  }
  return evaluateConstrainedTangentStability(block, entries.map((_, i) => i), {
    tolerance, referenceMatrix: entries.map((_, i) => entries.map((_, j) => Number(i === j))),
  });
}

export function condenseTangentConnections(assembly, geometric, memberIds, tolerance) {
  if (geometric.assemblyBasis === 'condensed-tangent-minus-condensed-elastic') {
    return { ok: false, reason: 'DIRECT_PDELTA_CONNECTIONS_ALREADY_CONDENSED' };
  }
  const members = Object.create(null), pending = [];
  const unitLoadCorrection = new Array(assembly.ndof).fill(0);
  for (const id of new Set(memberIds)) {
    const md = assembly.memData[id];
    const entries = md && connectionEntries(md);
    if (!entries?.length) return { ok: false, reason: 'DIRECT_PDELTA_CONNECTION_DOF_CONFLICT', memberId: id };
    const raw = geometric.memberData[id];
    const local = md.kl.map((row, i) => row.map((v, j) => v + (raw?.local[i][j] ?? 0)));
    const internal = checkInternalBlock(md, local, entries, tolerance);
    if (!internal.stable) return {
      ok: false, reason: 'DIRECT_PDELTA_CONNECTION_INSTABILITY', memberId: id, internal,
    };
    const application = condensePartialFixity(local, md.f0, { enabled: true, entries });
    if (!application.ok) return { ok: false, reason: application.reason, memberId: id };

    // The elastic assembly already contains C(Ke). Replace the raw Kg block
    // with C(Ke+Kg)-C(Ke), and the RHS -f0_e with the corresponding -f0_t.
    const transpose = matTrans(md.T);
    const delta = application.klC.map((row, i) => row.map((value, j) => value - md.klA[i][j]));
    const increment = matMul(transpose, matMul(delta, md.T));
    const correction = matVec(transpose, application.f0C.map((v, i) => md.f0A[i] - v));
    pending.push({ md, raw, increment, correction });
    members[id] = { application, internal, entries };
  }
  const stability = connectionStabilityCorrections(assembly, geometric, members, checkInternalBlock, tolerance);
  if (!stability.ok) return stability;

  // Commit only after all members have passed. No failed connection can
  // leave a hybrid of uncondensed and condensed geometric contributions.
  for (const { md, raw, increment, correction } of pending) {
    for (let i = 0; i < 12; i += 1) {
      const row = md.dof[i];
      unitLoadCorrection[row] += correction[i];
      for (let j = 0; j < 12; j += 1) {
        geometric.KG[row][md.dof[j]] += increment[i][j] - (raw?.global[i][j] ?? 0);
      }
    }
    if (raw) {
      raw.condensedGlobalIncrement = increment;
      if (raw.partialFixity) {
        Object.assign(raw.partialFixity, {
          method: DIRECT_CONNECTION_VERSION, geometricStiffnessCondensed: true, limitationCode: null,
        });
      }
    }
  }
  geometric.summary.partialFixityApproximationCount = geometric.rows
    .filter(row => row.partialFixity?.limitationCode === approximation).length;
  if (!geometric.summary.partialFixityApproximationCount) {
    geometric.summary.limitationCodes = geometric.summary.limitationCodes.filter(code => code !== approximation);
  }
  geometric.assemblyBasis = 'condensed-tangent-minus-condensed-elastic';
  return { ok: true, version: DIRECT_CONNECTION_VERSION, members, unitLoadCorrection, stability };
}

export function tangentLoads(tangent, scaledElasticLoads, lambda) {
  const correction = tangent.connections?.unitLoadCorrection;
  return correction ? scaledElasticLoads.map((v, i) => v + lambda * correction[i]) : scaledElasticLoads;
}

export function faceAxialForces(assembly, tangent, D, lambda, axialForces) {
  for (const [id, { application }] of Object.entries(tangent.connections?.members || {})) {
    const md = assembly.memData[id];
    const joint = matVec(md.T, md.dof.map(i => D[i]));
    const face = matVec(application.transformation, joint).map((v, i) => v + lambda * application.loadOffset[i]);
    const ends = [0, 6].map(i =>
      md.klStructural[i].reduce((sum, k, j) => sum + k * face[j], lambda * md.f0[i]));
    axialForces[id] = (ends[1] - ends[0]) / 2;
  }
  return axialForces;
}

export function recoverConnectionTrace(connection, md, joint, recovered) {
  const { application, internal } = connection;
  const trace = buildPartialFixityRecoveryTrace(
    { enabled: true, entries: application.entries, warnings: md.partialFixity?.warnings },
    application, joint, recovered.dl, recovered.equilibriumEnd,
  );
  const residuals = trace.rows.map((row, index) => {
    row.binaryRelease = application.entries[index].binaryRelease === true;
    row.elasticMemberEndMoment = recovered.elasticEnd[row.dof];
    row.geometricMemberEndMoment = recovered.geometricEnd[row.dof];
    row.foundationEndMoment = recovered.foundationEnd[row.dof];
    row.totalReportedEndMoment = recovered.end[row.dof];
    row.closureBasis = 'combined-elastic-geometric-foundation';
    row.geometricContributionAppliedToSpring = true;
    return Math.abs(row.closureResidual) / Math.max(1, Math.abs(row.memberEndMoment), Math.abs(row.springMoment));
  });
  recovered.connection = {
    ...trace, version: DIRECT_CONNECTION_VERSION, internalStable: internal.stable,
    maxRelativeClosureResidual: Math.max(0, ...residuals),
  };
  if (md.partialFixity?.enabled) {
    const rows = trace.rows.filter(row => !row.binaryRelease);
    recovered.partialFixity = { ...trace, rows,
      maxClosureResidual: Math.max(0, ...rows.map(row => Math.abs(row.closureResidual))),
    };
  }
}

// The equilibrium audit needs the physical member Kg * d_face including the
// fixed-end rotation offset. The assembled Schur increment alone omits it.
export function geometricResistingForces(assembly, geometric, memberResults) {
  const values = new Array(assembly.ndof).fill(0);
  for (const [id, md] of Object.entries(assembly.memData)) {
    const local = geometric.memberData[id]?.local;
    if (!local) continue;
    const force = matVec(matTrans(md.T), matVec(local, memberResults[id].dl));
    md.dof.forEach((dof, i) => { values[dof] += force[i]; });
  }
  return values;
}
