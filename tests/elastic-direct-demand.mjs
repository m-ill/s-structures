import assert from 'node:assert/strict';
import {
  analyzeModel, buildConnectionFoundationReport, buildDesignDemandPackage, buildResultPostprocessing, createCantileverTipLoad,
} from '../src/index.js';
import { designBoltGroup } from '../src/design/connection/bolt.js';
import { phase7DesignTransferDecision, phase7ModelHash, recordPhase7AnalysisAttempt } from '../src/ui/phase7AnalysisRecords.js';
import { VERIFICATION_MATRIX_RECORD_VERSION } from '../verification/framework/matrix/record.js';
import { adaptVerificationEvidenceForAnalysis } from '../verification/framework/analysisEvidenceAdapter.js';

function close(actual, expected, tol = 1e-10) {
  assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);
}

function model() {
  const m = createCantileverTipLoad().model;
  m.analysisSettings.pDeltaMethod = 'direct';
  m.analysisSettings.responseSpectrum.enabled = false;
  return m;
}

const m = model();
m.loads[0].P = 10;
for (const [id, P, dir] of [['H', 100, '+x'], ['L', 60, '+y']]) {
  m.loadCases.push({ id, name: id, type: 'live' });
  m.loads.push({ id, node: 'N2', type: 'nodal', P, dir, case: id });
}
m.loadCombinations = [
  { id: 'X', name: 'X', type: 'strength', factors: { D: 1, H: 1 } },
  { id: 'Y', name: 'Y', type: 'strength', factors: { D: 20, L: 1 } },
];
const a = analyzeModel(m);
assert.equal(a.ok, true);
const frozen = structuredClone(a);
const direct = a.pDelta.byCombo.X.result;
const demand = buildDesignDemandPackage(m, a, {
  resultSet: direct, analysisRunRecord: { id: 'test-run' },
  resultPostprocessing: { version: 'stale-first-order', memberStationForces: [], foundationReactions: [] },
});
assert.deepEqual(structuredClone(a), frozen);
assert.equal(demand.source.stage, 'final-converged');
assert.equal(demand.source.runRecordId, 'test-run');
assert.equal(demand.source.activeResultId, 'X');
assert.deepEqual(demand.source.combinations.map(row => [row.comboId, row.loadStep, row.loadFactor]), [['X', 4, 1]]);
const moment = direct.reactions.N1.rmy;
assert.ok(Math.abs(moment - a.byCombo.X.reactions.N1.rmy) > 1);
close(demand.foundations.N1.reactions.rmy.min, moment);
close(demand.members.M1.peaks.Mz.value, moment);
const post = buildResultPostprocessing(m, a);
assert.equal(post.source.concurrent, false);
close(post.memberStationForces[0].stations.find(row => row.comboId === 'X' && row.x === 0).Mz, moment);

// Independent maxima of two combinations would invent (100,60,200).
// All three simultaneous components of Y are (0,60,200), not those maxima.
const screen = buildConnectionFoundationReport(m, a);
const connection = screen.connectionRows[0], support = screen.foundationRows[0];
assert.equal(connection.comboId, 'Y');
assert.equal(connection.x, 0);
close(connection.demands.axial, 0);
close(connection.equivalentDemand, Math.hypot(60, 200) * (1 + 4 * 0.05));
const bolt = designBoltGroup(connection);
assert.equal(bolt.sources.tension.comboId, 'X');
assert.equal(bolt.sources.shear.comboId, 'Y');
close(bolt.summary.tension, 100);
close(bolt.summary.shear, Math.hypot(60, 200));
assert.equal(support.slidingComboId, 'X');
assert.equal(support.requiredAreaComboId, 'Y');
close(support.slidingRatio, 100 / (10 * 0.45));
close(support.requiredArea, 200 / 150);
close(support.governingCases.sliding.reaction.vertical, 10);
close(support.governingCases.bearing.reaction.horizontal, 60);
for (const damage of [
  a => { a.pDelta.ok = false; },
  a => { delete a.pDelta.byCombo.X; },
  a => { a.pDelta.byCombo.Y.result.combo.id = 'X'; },
  a => { a.pDelta.byCombo.X.convergence.finalLoadFactor = 0.5; },
  a => { a.designEligibility.eligible = false; },
]) {
  const damaged = structuredClone(a);
  damage(damaged);
  const blocked = buildDesignDemandPackage(m, damaged);
  assert.equal(blocked.designBlocked, true);
  assert.deepEqual(blocked.members, {});
  assert.deepEqual(buildConnectionFoundationReport(m, damaged).foundationRows, []);
}

const constrained = model();
constrained.nodes.push({ id: 'S', x: 4, y: 1, z: 0 });
constrained.loads[0].node = 'S';
constrained.constraints = [{ id: 'T', type: 'mpc', slave: { node: 'S', dof: 'uz' },
  terms: [{ node: 'N2', dof: 'uz', c: 1 }] }];
const analysis = analyzeModel(constrained);
assert.equal(analysis.ok, true);
assert.equal(analysis.design.demandPackage.source.combinations[0].supportReactionRecoveryVersion, 'elastic-support-reactions-v2');

// Exercise the UI's immutable-record gate with the existing synthetic
// verification adapter. The evidence is a test fixture only.
function transferDecision(payload) {
  const target = { model: () => constrained };
  const analysisCase = { id: 'DIRECT-TEST', kind: 'static', settings: {} };
  const modelHash = phase7ModelHash(constrained);
  const verificationEvidence = adaptVerificationEvidenceForAnalysis({
    modelHash, audit: { version: 'p7-m11-ui-verification-v1', ok: true, status: 'PASS', rows: [{
      version: VERIFICATION_MATRIX_RECORD_VERSION, caseId: analysisCase.id, tier: 'L1',
      name: 'Direct UI gate fixture', modelHash, referenceSource: 'synthetic-test',
      solverVersion: 'test', status: 'OK', relError: 0, tolerance: 1e-9,
    }] },
  }, { model: constrained, analysisCase });
  const { record } = recordPhase7AnalysisAttempt(target, constrained, analysisCase, {
    caseId: analysisCase.id, kind: 'static', status: 'ok', ok: true, payload, verificationEvidence,
  }, { attemptId: 'test' });
  assert.equal(record.qualification, 'verified');
  return phase7DesignTransferDecision(target, { record });
}
assert.equal(transferDecision(analysis).allowed, true);
for (const select of [a => a.byCombo.D_ONLY, a => a.pDelta.byCombo.D_ONLY.result]) {
  const archived = structuredClone(analysis);
  delete select(archived).summary.supportReactionRecoveryVersion;
  assert.equal(buildDesignDemandPackage(constrained, archived).code, 'ELASTIC_REANALYSIS_REQUIRED');
  assert.equal(transferDecision(archived).code, 'ELASTIC_REANALYSIS_REQUIRED');
}
console.log('Direct demand stage, concurrent actions and archived reaction rejection passed.');
