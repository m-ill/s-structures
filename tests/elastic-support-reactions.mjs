import assert from 'node:assert/strict';
import { analyzeModel, createCantileverUdl, createCantileverTipLoad } from '../src/index.js';
import {
  createCscFromTriplets, createElasticFactorSession, createSparsePattern, executeProductionElastic,
  prepareAnalysisContracts, validateSparsePattern,
} from '../src/compute/index.js';
import { analyzeAll } from '../src/solver/linear3dFirstOrder.js';
import { runSecondOrderPDelta } from '../src/solver/pdelta/secondOrder.js';
import { createP21MediumFixture } from './fixtures/p21-medium.js';
import { buildEquilibriumSummary } from '../src/solver/linear3dPost.js';
import { buildConstraintSystem } from '../src/solver/domain/constraintSystem.js';
import { grossReactionScales, recoverConstraintReactions } from '../src/solver/domain/constraintReactions.js';
import { jointConstraintActions } from '../src/design/connection/jointConstraintActions.js';

const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-9, a + ' != ' + b);
const fixed = (id, x = 4, z = -2) => ({ id, x, y: 0, z, support: 'fixed' });
const aux = (id, z) => ({
  id, x: 4, y: 0, z, support: 'custom', fix: [true, true, false, true, true, true],
});
const tie = (slave, master, c = 1) => ({
  id: 'tie-' + slave, type: 'mpc', slave: { node: slave, dof: 'uz' },
  terms: [{ node: master, dof: 'uz', c }], d: 0,
});
const load = (node, P, dir = '-z') => ({ id: 'load-' + node, type: 'nodal', node, case: 'D', P, dir });

function fixture(kind) {
  // E = 200e6 kN/m². EI = 3200 kN m², 3 EI/L³ = 150 kN/m.
  const m = createCantileverUdl({ L: 4, w: 3 }).model;
  m.sections[0].Iy = m.sections[0].Iz = 1.6e-5;
  m.analysisSettings.responseSpectrum.enabled = false;
  const b = fixed('B');
  m.nodes.push(b);
  m.constraints = [tie('N2', 'B')];
  if (kind === 'roller') {
    m.nodes.pop();
    m.constraints = [];
    m.nodes[1].support = 'roller';
  }
  if (['chain', 'shared'].includes(kind)) {
    m.nodes.push(aux('T', -1));
    m.constraints = [tie('T', 'B'), tie('N2', 'T')];
  }
  if (kind === 'shared') {
    m.nodes.push(aux('S', 1));
    m.constraints.push(tie('S', 'T'));
    m.loads.push(load('T', 3, '+z'), load('S', 8), load('B', 2));
  }
  if (kind === 'ratio') m.constraints = [tie('N2', 'B', 2)];
  if (kind === 'eccentric') b.x = 6;
  if (kind === 'offset') m.constraints[0].d = -0.01;
  if (kind === 'settlement') b.settlement = { uz: -0.01 };
  if (kind === 'prescribed') Object.assign(b, aux('B', -2), { prescribedDisplacement: { uz: -0.01 } });
  if (kind === 'spring' || kind === 'spring-prescribed') {
    b.support = 'spring';
    b.spring = { kx: 500, ky: 500, kz: 150, krx: 500, kry: 500, krz: 500 };
    if (kind === 'spring-prescribed') b.prescribedDisplacement = { uz: -0.01 };
  }
  if (kind === 'two') {
    b.x = 2;
    m.nodes.push(fixed('C', 6));
    m.constraints[0].terms = [{ node: 'B', dof: 'uz', c: 0.5 }, { node: 'C', dof: 'uz', c: 0.5 }];
  }
  if (kind === 'rigid') {
    m.nodes.pop();
    m.nodes.push({ id: 'S', x: 2, y: 3, z: 4 });
    m.constraints = [{ id: 'link', type: 'rigidLink', master: { node: 'N1' }, slave: { node: 'S' } }];
    m.loads = [load('S', 12)];
  }
  if (['floor', 'mixed', 'redundant'].includes(kind)) {
    m.nodes = [fixed('N1', 4, 0), { id: 'N2', x: 4, y: 0, z: 3 }, fixed('B', 0, 3)];
    m.loads = [load('N2', 10, '+y')];
    m.constraints = [];
    m.diaphragms = [{ id: 'D1', type: 'rigid', nodeIds: ['N2', 'B'] }];
    if (kind === 'mixed') {
      m.nodes[2].support = 'custom';
      m.nodes[2].fix = [false, false, true, true, true, false];
      m.nodes.push(fixed('C', -1, 3));
      m.constraints = [{ id: 'mm', type: 'masterSlave', slave: { node: 'B' }, master: { node: 'C' }, dofs: ['ux', 'uy', 'rz'] }];
    }
    if (kind === 'redundant') {
      m.nodes.push(fixed('C', -1, 3));
      m.diaphragms[0].nodeIds.push('C');
    }
  }
  return m;
}

async function compare(model, verify) {
  model.analysisSettings.pDeltaMethod = 'direct';
  const { result } = await executeProductionElastic({ model, computeTarget: 'cpu' });
  assert.equal(result.ok, true, JSON.stringify(result.validation.errors));
  assert.equal(result.designEligibility.eligible, true);
  const direct = result.pDelta.byCombo.D_ONLY;
  assert.equal(direct.ok, true, direct.reason);
  assert.equal(direct.result.recovery.elementNodeClosure.qualified, true);
  for (const set of [result.byCombo.D_ONLY, direct.result]) {
    assert.equal(set.summary.equilibriumStatus, 'PASS');
    assert.equal(set.summary.supportReactionRecoveryVersion,
      model.constraints?.length || model.diaphragms?.length ? 'elastic-support-reactions-v2' : undefined);
    set.summary.residualResultant.forEach(value => close(value, 0));
    verify(set);
  }
}

// Independent balance of a propped cantilever. R_B = 3wL/8 + k * prescribedUz.
// The half-stiffness series response is 2.25 kN with a 150 kN/m spring.
for (const [kind, left, right, my, uz] of [
  ['roller', 7.5, 4.5, -6, 0], ['one', 7.5, 4.5, -6, 0], ['chain', 7.5, 4.5, -6, 0],
  ['offset', 9, 3, -12, -0.01], ['settlement', 9, 3, -12, -0.01],
  ['prescribed', 9, 3, -12, -0.01], ['spring', 9.75, 2.25, -15, -0.015],
  ['spring-prescribed', 9, 3, -12, -0.01], ['two', 7.5, 2.25, -6, 0],
]) {
  await compare(fixture(kind), r => {
    close(r.reactions.N1.rz, left);
    close((r.reactions.B ?? r.reactions.N2).rz, right);
    if (kind === 'two') close(r.reactions.C.rz, 2.25);
    close(r.reactions.N1.rmy, my);
    close(r.disp.N2[2], uz);
    close(r.summary.totalReaction[2], 12);
    close(r.summary.totalReactionMoment[1], -24);
    r.summary.totalConstraintResultant.forEach(v => close(v, 0));
    assert.equal(r.summary.constraintWarnings, undefined);
  });
}

for (const sparse of [false, true]) {
  const m = fixture('shared');
  m.analysisSettings.useSparseSolver = sparse;
  if (sparse) m.constraints.reverse();
  const verify = r => {
    close(r.reactions.N1.rz, 7.5);
    close(r.reactions.B.rz, 11.5);
    close(r.summary.totalReaction[2], 19);
    const rows = r.constraintActions.rows;
    assert.equal(new Set(rows.map(row => row.constraintGroup)).size, 1);
    assert.equal(new Set(rows.map(row => row.nodeId)).size, 4);
    close(rows.find(row => row.nodeId === 'B').force, -9.5);
    const joint = jointConstraintActions(m, 'B', r);
    assert.equal(joint.status, 'OK');
    close(joint.global[2] + r.reactions.B.rz - 2, 0);
  };
  const linear = analyzeModel(m).byCombo.D_ONLY;
  assert.equal(linear.solver.sparse.sparseAttemptedCount, sparse ? 1 : 0);
  verify(linear);
  await compare(m, verify);
}

// An arbitrary constraint can impose a net force/couple. Neither is part of
// the physical support reaction, even when both apply to the same DOF.
for (const [kind, support, net, moment] of [['ratio', 9, -4.5, 18], ['eccentric', 4.5, 0, 9]]) {
  await compare(fixture(kind), r => {
    close(r.reactions.B.rz, support);
    close(r.summary.totalReaction[2], 7.5 + support);
    close(r.summary.totalConstraintResultant[2], net);
    close(r.summary.totalConstraintResultant[4], moment);
    assert.equal(r.summary.constraintWarnings[0].code, 'CONSTRAINT_EXTERNAL_RESULTANT');
    close(r.summary.constraintWarnings[0].resultant[4], moment);
  });
}

await compare(fixture('rigid'), r => {
  close(r.reactions.N1.rz, 12);
  close(r.reactions.N1.rmx, 36);
  close(r.reactions.N1.rmy, -24);
  assert.equal(r.summary.constraintWarnings, undefined);
});
for (const kind of ['floor', 'mixed']) {
  const model = fixture(kind);
  const support = kind === 'floor' ? 'B' : 'C';
  await compare(model, r => {
    close(r.reactions[support].ry, -10);
    close(r.reactions[support].rmz, support === 'B' ? -40 : -50);
    const action = jointConstraintActions(model, support, r);
    assert.equal(action.status, 'OK');
    close(action.global[1], 10);
    close(action.global[5] + r.reactions[support].rmz, 0);
    assert.equal(r.summary.constraintWarnings, undefined);
  });
}

// A loaded tie-only node has five unused coordinates. They do not provide
// stiffness and must not manufacture reactions or destabilize the active DOF.
for (const master of ['N1', 'N2']) {
  const model = createCantileverTipLoad().model;
  const x = master === 'N1' ? 0 : 4;
  model.nodes.push({ id: 'S', x, y: 0, z: 1 }, { id: 'T', x, y: 0, z: 2 });
  model.constraints = [tie('T', master), tie('S', 'T')];
  model.loads[0].node = 'S';
  await compare(model, r => {
    close(r.reactions.N1.rz, 12);
    close(r.reactions.N1.rmy, -12 * x);
    close(r.disp.S[2], r.disp[master][2]);
    close(r.disp.N2[2], master === 'N1' ? 0 : -0.0128);
  });
}

// All fixed ends require reaction recovery even without a factorization.
// Imposing δ on end 2 adds 12EIδ/L³ to R2 and 6EIδ/L² to both My.
for (const uz of [0, -0.01]) {
  const m = fixture('roller');
  m.nodes[1].support = 'fixed';
  if (uz) m.nodes[1].prescribedDisplacement = { uz };
  const { sparsePattern, domain } = prepareAnalysisContracts(m);
  assert.equal(domain.metadata.counts.activeDof, 0);
  assert.equal(validateSparsePattern(sparsePattern).ok, true);
  assert.deepEqual([sparsePattern.rowCount, sparsePattern.colCount, sparsePattern.nnz], [0, 0, 0]);
  assert.deepEqual([...sparsePattern.pointers], [0]);
  assert.equal(sparsePattern.indices.length, 0);
  assert.equal(sparsePattern.scatter.length, 144);
  assert.ok(sparsePattern.scatter.every(slot => slot === -1));
  assert.throws(() => createSparsePattern(sparsePattern), { code: 'SPARSE_DIMENSION_INVALID' });
  await compare(m, r => {
    close(r.disp.N2[2], uz);
    close(r.reactions.N1.rz, 6 - 600 * uz);
    close(r.reactions.N2.rz, 6 + 600 * uz);
    close(r.reactions.N1.rmy, -4 + 1200 * uz);
    close(r.reactions.N2.rmy, 4 + 1200 * uz);
  });
}
const empty = { ...fixture('roller'), nodes: [], members: [], loads: [] };
assert.throws(() => prepareAnalysisContracts(empty), { code: 'SPARSE_DIMENSION_INVALID' });

// Complete restraint can also be introduced by the kinematic transformation.
for (const sparse of [false, true]) {
  const m = fixture('roller');
  m.analysisSettings.useSparseSolver = sparse;
  delete m.nodes[1].support;
  m.constraints = [{ id: 'rigid', type: 'rigidLink', master: { node: 'N1' }, slave: { node: 'N2' } }];
  await compare(m, r => {
    close(r.reactions.N1.rz, 12);
    close(r.reactions.N1.rmy, -24);
    assert.equal(r.reactions.N2, undefined);
    r.disp.N2.forEach(value => close(value, 0));
  });
}

// Two disconnected components both have a component-local DOF 2.
// Their merged actions use distinct, globally ordered DOF numbers.
{
  const m = fixture('chain');
  const other = id => 'A-' + id;
  m.nodes.push(...m.nodes.map(n => ({ ...n, id: other(n.id), y: 5 })));
  m.members.push(...m.members.map(e => ({ ...e, id: other(e.id), n1: other(e.n1), n2: other(e.n2) })));
  m.loads.push(...m.loads.map(l => ({ ...l, id: other(l.id), member: other(l.member) })));
  m.constraints.push(tie('A-N2', 'A-T'), tie('A-T', 'A-B'));
  await compare(m, r => {
    close(r.reactions.B.rz, 4.5);
    close(r.reactions['A-B'].rz, 4.5);
    const rows = r.constraintActions.rows;
    assert.equal(new Set(rows.map(row => row.fullDof)).size, 6);
    assert.equal(new Set(rows.map(row => row.constraintGroup)).size, 2);
    assert.equal(rows.find(row => row.nodeId === 'B').fullDof, 26);
  });
}

// A prescribed slave can control a free master. Its reaction is
// (P + 3EI/L³ × uz/c) / c. A tiny c amplifies a small master error.
for (const [c, uz] of [[2, 0.01], [1e-6, 0]]) {
  const m = createCantileverTipLoad().model;
  m.nodes.push({ ...aux('S', 1), prescribedDisplacement: { uz } });
  m.constraints = [tie('S', 'N2', c)];
  m.loads = [load('N2', 1e-6)];
  await compare(m, r => {
    close(r.disp.N2[2], uz / c);
    close(r.reactions.S.rz, (1e-6 + 937.5 * uz / c) / c);
    const warning = r.summary.constraintWarnings.find(w => w.code === 'SUPPORT_REACTION_ILL_CONDITIONED');
    if (c === 2) assert.equal(warning, undefined);
    else {
      assert.equal(warning.nodeId, 'S');
      assert.equal(warning.dof, 'uz');
      close(warning.reactionAmplification, 1000001);
    }
  });
}

const redundant = fixture('redundant');
redundant.analysisSettings.pDeltaMethod = 'direct';
const blocked = analyzeModel(redundant);
assert.equal(blocked.ok, false);
assert.equal(blocked.designEligibility.eligible, false);
assert.equal(blocked.byCombo.D_ONLY.failedComponents[0].reason, 'SUPPORT_REACTION_NOT_UNIQUE');
assert.equal(blocked.byCombo.D_ONLY.reactions.B, undefined);

const chain = fixture('chain');
const base = analyzeModel(chain).byCombo.D_ONLY;
const audit = r => buildEquilibriumSummary(chain.nodes, chain.members, chain.loads, r);
const missing = structuredClone(base);
missing.reactions.B.rz = 0;
assert.equal(audit(missing).equilibriumStatus, 'FAIL');
const fabricated = structuredClone(missing);
fabricated.constraintActions.rows.find(row => row.nodeId === 'B').force = 0;
assert.equal(audit(fabricated).equilibriumFailureReason, 'CONSTRAINT_ACTION_CLOSURE_FAILED');
const old = structuredClone(base);
delete old.constraintActions.rows.find(row => row.nodeId === 'B').reactionSeparated;
assert.equal(audit(old).equilibriumFailureReason, 'CONSTRAINT_ACTION_ROW_INVALID');
assert.equal(audit(old).supportReactionRecoveryVersion, undefined);
const duplicate = structuredClone(base);
duplicate.constraintActions.rows.push(duplicate.constraintActions.rows[0]);
assert.equal(audit(duplicate).equilibriumFailureReason, 'CONSTRAINT_ACTION_ROW_INVALID');
const invalid = structuredClone(base);
invalid.constraintActions.rows[0] = null;
assert.equal(audit(invalid).equilibriumFailureReason, 'CONSTRAINT_ACTION_ROW_INVALID');

// Incompatible virtual work must never be reclassified as a tie action.
const nodes = [fixed('A'), { id: 'B', x: 4, y: 0, z: 0 }, { id: 'C', x: 4, y: 0, z: 1 }];
const constraint = buildConstraintSystem(nodes, [], { constraints: [tie('C', 'B')] });
const input = { nodes, constraint, fixedDofs: new Set([0, 1, 2, 3, 4, 5]), residual: Array(18).fill(0) };
input.residual[14] = 12;
assert.equal(recoverConstraintReactions(input).reason, 'REDUCED_REACTION_RECOVERY_RESIDUAL');
input.residual[8] = -12;
assert.equal(recoverConstraintReactions(input).ok, true);
input.residual[8] = NaN;
assert.equal(recoverConstraintReactions(input).reason, 'NONFINITE_REACTION_COMPONENT');

const transfer = (equations, values) => {
  const contract = buildConstraintSystem(nodes, [], { constraints: equations });
  const residual = Array(18).fill(0);
  values.forEach((v, i) => { residual[6 * i + 2] = v; });
  return recoverConstraintReactions({ ...input, constraint: contract, residual });
};
close(transfer([tie('C', 'A', 2)], [5, 0, -10]).overrides.get(2), -15);
const scaled = [tie('B', 'A', 3), tie('C', 'B', 2)];
for (const rows of [scaled, [...scaled].reverse()]) close(transfer(rows, [0, 1, 1]).overrides.get(2), 9);

// A corrupt constraint object with no count and no equations cannot be
// treated as an unconstrained system. A genuine sparse identity can.
input.residual.fill(0);
const truncated = { ...constraint };
delete truncated.generalConstraintEquations;
delete truncated.generalConstraintEquationCount;
assert.equal(recoverConstraintReactions({ ...input, constraint: truncated }).reason, 'REACTION_CONSTRAINT_EQUATIONS_MISSING');
const uncoupled = buildConstraintSystem(nodes, [], { sparseThreshold: 1 });
assert.equal(uncoupled.storage, 'sparse-rows');
assert.equal(recoverConstraintReactions({ ...input, constraint: uncoupled }).ok, true);

// Gross magnitudes bound floating-point cancellation. They must never
// turn an unbalanced small load, or a lost 0.01 kN load, into a pass.
const dense = [[1e7, -1e7], [0, 4]];
const csc = { format: 'csc', colCount: 2, colPtr: [0, 1, 3], rowIdx: [0, 0, 1], values: [1e7, -1e7, 4] };
for (const K of [dense, csc]) assert.deepEqual([...grossReactionScales(K, [1, 1], [0, -4])], [2e7, 8]);
const gross = new Float64Array(18);
input.residual[8] = 5e-9;
assert.equal(recoverConstraintReactions(input).reason, 'REDUCED_REACTION_RECOVERY_RESIDUAL');
gross[8] = 2e7;
input.residual[8] = 2e-8;
assert.equal(recoverConstraintReactions({ ...input, gross }).ok, true);
input.residual[8] = 0.01;
assert.equal(recoverConstraintReactions({ ...input, gross }).reason, 'REDUCED_REACTION_RECOVERY_RESIDUAL');
gross[8] = Infinity;
assert.equal(recoverConstraintReactions({ ...input, gross }).reason, 'REACTION_GROSS_SCALE_INVALID');

// The medium Direct seed passes the global ICCG norm but fails the independent
// transverse diaphragm balance. Solve the identical system once by sparse LDLT.
const medium = createP21MediumFixture();
const factors = medium.loadCombinations[0].factors;
const residualReason = 'REDUCED_REACTION_RECOVERY_RESIDUAL';
function solveMedium(options) {
  const factorSession = createElasticFactorSession({
    iccgThreshold: 256, iccgTolerance: 1e-10, trueResidualTolerance: 1e-8, ...options,
  });
  try {
    return analyzeAll(medium, factors, { factorSession, factorGroupKey: 'medium' });
  } finally {
    assert.equal(factorSession.dispose().backend.allocationBalanced, true);
  }
}
const direct = runSecondOrderPDelta(medium, factors);
assert.equal(direct.converged, true, direct.reason);
assert.equal(direct.result.recovery.elementNodeClosure.qualified, true);
assert.equal(direct.result.summary.equilibriumStatus, 'PASS');
[-100, 0, 10000].forEach((v, i) => close(direct.result.summary.totalReaction[i], v));
const seed = direct.linear;
assert.deepEqual(seed.solver.executionMethods, ['scaled-sparse-ldlt']);
assert.equal(seed.solver.sparse.fallbackCount, 1);
assert.deepEqual(seed.solver.sparse.fallbackReasons, [residualReason]);
assert.ok(seed.solver.sparse.residualAudits[0].trueRelativeResidual <= 1e-8);
const reference = solveMedium({ iccgThreshold: 10000 });
assert.equal(reference.ok, true);
assert.equal(reference.solver.sparse.fallbackCount, 0);
for (const key of ['disp', 'reactions', 'memberResults', 'constraintActions']) {
  assert.deepEqual(seed[key], reference[key], key);
}
for (const [options, reason, attempted] of [
  [{ fallback: 'none' }, residualReason, false],
  [{ maxBytes: 1 }, 'MEMORY_BUDGET_EXCEEDED', true],
]) {
  const denied = solveMedium(options);
  assert.equal(denied.ok, false);
  const failure = denied.failedComponents[0];
  assert.equal(failure.reason, reason);
  assert.equal(failure.solver.sparse.fallback, attempted);
  assert.equal(failure.solver.sparse.fallbackSucceeded, false);
  assert.equal(failure.solver.sparse.denseConversionCount, 0);
  if (attempted) assert.equal(failure.solver.sparse.fallbackReason, residualReason);
}

// Neither an invalid recovery nor a second failed balance can yield a solution.
for (const [reason, attempts] of [['NONFINITE_REACTION_COMPONENT', 0], [residualReason, 1]]) {
  const session = createElasticFactorSession({ iccgThreshold: 1 });
  let checks = 0;
  const result = session.solve(createCscFromTriplets(2, 2, [[0, 0, 2], [1, 1, 4]]), [2, 8], {
    groupKey: 'balance', componentKey: 'test',
    auditConstraintResidual(x) {
      checks += 1;
      close(x[0], 1);
      close(x[1], 2);
      return { ok: false, reason };
    },
  });
  const { backend } = session.dispose();
  assert.equal(result.ok, false);
  assert.equal(result.x, null);
  assert.equal(result.reason, reason);
  assert.equal(checks, 1 + attempts);
  assert.equal(backend.spdPolicy.fallbackCount, attempts);
  assert.equal(backend.spdPolicy.fallbackSuccessCount, 0);
  assert.equal(backend.allocationBalanced, true);
}

console.log('PASS support reactions and independent constraint closure for linear and Direct CPU analyses');
