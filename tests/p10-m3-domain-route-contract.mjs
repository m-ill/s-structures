import assert from 'node:assert/strict';
import {
  PARTIAL_FIXITY_LIMITATION_CODES,
  analyzeDynamics,
  analyzeModel,
  analyzePDeltaCombinations,
  buildElementDescriptors,
  buildPDeltaTangentStiffness,
  createModel,
  estimateGlobalBucklingTrace,
  evaluateNonlinearIntegrationCapabilities,
  runSecondOrderPDelta,
} from '../src/index.js';
import { buildAnalysisDomainHashes, changedAnalysisDomainHashes } from '../src/core/analysisDomainHashes.js';
import { classifyElasticFactorGroups } from '../src/compute/elastic/factorGroups.js';

const E = 30e6;
const G = 12.5e6;
const L = 2.4;
const Iy = 0.00135;
const Iz = 0.0054;
const finite = routeModel({ ryI: (3 * E * Iy) / L, rzI: (6 * E * Iz) / L });
const absent = routeModel(null);
const zero = routeModel({ rzI: 0 });

const descriptorBuild = buildElementDescriptors(finite);
assert.equal(descriptorBuild.ok, true, JSON.stringify(descriptorBuild.errors));
const descriptor = descriptorBuild.descriptors[0];
assert.equal(descriptor.partialFixity.enabled, true);
assert.equal(descriptor.partialFixity.ok, true);
assert.equal(descriptor.partialFixity.method, 'internal-rotation-static-condensation');
assert.deepEqual(descriptor.partialFixity.dofs, [4, 5]);
assert.deepEqual(
  descriptor.partialFixity.entries.map(({ key, dof, end, axis, stiffnessRatio }) => ({ key, dof, end, axis, stiffnessRatio })),
  [
    { key: 'ryI', dof: 4, end: 'i', axis: 'y', stiffnessRatio: 3 },
    { key: 'rzI', dof: 5, end: 'i', axis: 'z', stiffnessRatio: 6 },
  ],
);
const absentDescriptor = buildElementDescriptors(absent).descriptors[0];
assert.equal(absentDescriptor.partialFixity.enabled, false);
assert.notEqual(descriptor.descriptorHash, absentDescriptor.descriptorHash, 'connection springs must participate in descriptor identity');

const absentHashes = buildAnalysisDomainHashes(absent);
const finiteHashes = buildAnalysisDomainHashes(finite);
assert.deepEqual(
  changedAnalysisDomainHashes(absentHashes, finiteHashes),
  ['constraintHash'],
  'partial fixity is a member-kinematic constraint-domain change',
);
assert.notEqual(
  classifyElasticFactorGroups(absent, absent.loadCombinations).baseStiffnessHash,
  classifyElasticFactorGroups(finite, finite.loadCombinations).baseStiffnessHash,
  'connection stiffness changes must invalidate factorization identity',
);

// The current corotational implementation does not own internal connection
// rotations.  It must reject the model during capability preflight rather
// than silently using the condensed linear response in a nonlinear solve.
const nonlinear = evaluateNonlinearIntegrationCapabilities(finite);
assert.equal(nonlinear.ok, false);
assert.ok(nonlinear.blocking.some((item) => (
  item.code === PARTIAL_FIXITY_LIMITATION_CODES.NONLINEAR_UNSUPPORTED
  && item.entityId === 'M1'
)));

// Global buckling likewise requires one shared Ke/Kg connection transform.
// Until implemented, the solver contract is explicitly fail-closed.
const buckling = estimateGlobalBucklingTrace(finite, { modeCount: 1 });
assert.equal(buckling.ok, false);
assert.equal(buckling.blocked, true);
assert.equal(buckling.reason, PARTIAL_FIXITY_LIMITATION_CODES.BUCKLING_UNSUPPORTED);
assert.deepEqual(buckling.domain.memberIds, ['M1']);
assert.equal(buckling.guidance.code, 'REMOVE_OR_IMPLEMENT_BUCKLING_PARTIAL_FIXITY');

// Direct P-Delta now condenses Ke+Kg and the fixed-end RHS together.
// The previous joint-rotation approximation must not survive in this route.
const pdelta = buildPDeltaTangentStiffness(finite, { axialForces: { M1: -100 } });
assert.equal(pdelta.ok, true, pdelta.reason);
assert.equal(pdelta.summary.partialFixityApproximationCount, 0);
assert.deepEqual(pdelta.summary.partialFixityMemberIds, ['M1']);
assert.deepEqual(pdelta.summary.condensedMemberIds, ['M1']);
assert.deepEqual(pdelta.summary.limitationCodes, []);
assert.equal(pdelta.designEligibility.eligible, true);
assert.equal(pdelta.designEligibility.status, 'qualified');
assert.equal(pdelta.geometric.memberData.M1.partialFixity.geometricStiffnessCondensed, true);

const releaseLimit = buildPDeltaTangentStiffness(zero, { axialForces: { M1: -100 } });
assert.equal(releaseLimit.ok, true, releaseLimit.reason);
assert.deepEqual(releaseLimit.releaseLimitMemberIds, ['M1']);
assert.equal(releaseLimit.connections.members.M1.application.klC[5][5], 0);
assert.equal(releaseLimit.connections.members.M1.application.f0C[5], 0);

const direct = runSecondOrderPDelta(finite, { D: 1 }, { loadSteps: 1 });
assert.equal(direct.ok, true, direct.reason);
assert.equal(direct.compatibility.status, 'supported');
assert.deepEqual(direct.compatibility.partialFixityMemberIds, ['M1']);
assert.equal(direct.designEligibility.eligible, true);
assert.equal(direct.designEligibility.status, 'qualified');
assert.deepEqual(direct.designEligibility.limitationCodes, []);
assert.equal(direct.result.memberResults.M1.partialFixity.enabled, true);
assert.ok(direct.result.memberResults.M1.partialFixity.maxClosureResidual <= 1e-10);
for (const row of direct.result.memberResults.M1.partialFixity.rows) {
  assert.equal(row.closureBasis, 'combined-elastic-geometric-foundation');
  assert.equal(row.geometricContributionAppliedToSpring, true);
  assert.equal(row.elasticMemberEndMoment + row.geometricMemberEndMoment, row.totalReportedEndMoment);
  assert.ok(Math.abs(row.springMoment - row.totalReportedEndMoment) < 1e-10);
}
const timoshenkoFinite = {
  ...finite,
  loads: [
    ...finite.loads,
    { id: 'AXIAL', type: 'nodal', node: 'N2', P: 100, dir: '-x', case: 'D' },
    { id: 'UDL', type: 'udl', member: 'M1', w: 2, direction: [0, -1, 0], coordinate: 'local', case: 'D' },
  ],
  analysisSettings: { ...finite.analysisSettings, shearDeformation: true },
};
const timoshenkoDirect = runSecondOrderPDelta(timoshenkoFinite, { D: 1 }, { loadSteps: 1 });
assert.equal(timoshenkoDirect.ok, true, timoshenkoDirect.reason);
assert.deepEqual(timoshenkoDirect.designEligibility.limitationCodes,
  ['TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED', 'CONNECTION_STABILITY_MESH_REFINEMENT_REQUIRED']);
assert.ok(timoshenkoDirect.stability.approximateMemberIds.length);
assert.ok(timoshenkoDirect.iterations.every(row =>
  row.tangent.limitationCodes.includes('TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED')
  && !row.tangent.limitationCodes.includes(PARTIAL_FIXITY_LIMITATION_CODES.PRISMATIC_KG_APPROXIMATION)));
assert.equal(timoshenkoDirect.result.recovery.connectionKinematics.geometric, 'recovered-member-face-rotation');
const trace = timoshenkoDirect.result.memberResults.M1.partialFixity;
assert.ok(trace.maxClosureResidual <= 1e-10);
assert.ok(trace.rows.some(row => Math.abs(row.geometricMemberEndMoment) > 1e-8));
const directCombinations = analyzePDeltaCombinations(
  finite,
  finite.loadCombinations,
  { pDeltaMethod: 'direct', loadSteps: 1 },
);
assert.equal(directCombinations.ok, true, directCombinations.reason);
assert.equal(directCombinations.designEligibility.status, 'qualified');
assert.deepEqual(directCombinations.designEligibility.limitationCodes, []);
assert.deepEqual(
  directCombinations.envelope.designEligibility,
  directCombinations.designEligibility,
);
assert.deepEqual(
  directCombinations.summary.limitationCodes,
  directCombinations.designEligibility.limitationCodes,
);

const directProduct = analyzeModel({
  ...finite,
  analysisSettings: {
    ...finite.analysisSettings,
    pDeltaMethod: 'direct',
    pDeltaLoadSteps: 1,
  },
});
assert.equal(directProduct.ok, true, directProduct.reason);
assert.equal(directProduct.designEligibility.status, 'qualified');
assert.deepEqual(directProduct.designEligibility.limitationCodes, []);
assert.deepEqual(directProduct.design.pDeltaTransfer, directProduct.pDelta.designEligibility);

const rsaModel = createModel();
rsaModel.analysisSettings = {
  ...rsaModel.analysisSettings,
  shearDeformation: false,
  modalModeCount: 4,
  memberStations: 21,
  responseSpectrum: {
    enabled: true,
    method: 'SRSS',
    directions: ['y'],
    dampingRatio: 0.05,
    scale: 1,
    points: [{ period: 0, sa: 1 }, { period: 10, sa: 1 }],
  },
};
rsaModel.nodes = [
  { id: 'N1', x: 0, y: 0, z: 0, support: 'fixed' },
  { id: 'N2', x: 0, y: 0, z: 4, support: null, mass: [10, 10, 0] },
];
rsaModel.members = [{
  id: 'M1',
  type: 'frame',
  n1: 'N1',
  n2: 'N2',
  matId: 'steel',
  secId: 'h300',
  localAxis: { roll: 0, strongAxis: 'z' },
  releases: { i: 'rigid', j: 'rigid', spring: { ryI: 1000 } },
}];
rsaModel.loads = [];
const dynamics = analyzeDynamics(rsaModel);
assert.equal(dynamics.ok, true, dynamics.reason);
assert.equal(dynamics.rsa.designBlocked, false);
assert.equal(dynamics.rsa.memberForces.qualified, true);
assert.equal(dynamics.rsa.memberForces.checks.partialFixityChecksPassed, true);
const combinedRsaMember = dynamics.rsa.memberForces.byDirection.y.byMember.M1;
assert.equal(combinedRsaMember.partialFixity.enabled, true);
assert.equal(
  combinedRsaMember.partialFixity.combinedClosure,
  'not-applicable-to-unsigned-modal-combination',
);
assert.equal(combinedRsaMember.partialFixity.baseShearScalingApplied, false);
const modalPartialFixity = dynamics.rsa.modal
  .flatMap((row) => row.responses)
  .map((response) => response.memberForceRecovery.byMember.M1.partialFixity)
  .filter((row) => row?.enabled);
assert.ok(modalPartialFixity.length > 0);
assert.ok(modalPartialFixity.every((row) => row.maxClosureResidual <= 1e-10));
assert.ok(modalPartialFixity.some((trace) => (
  trace.rows.some((row) => Math.abs(row.springMoment) > 1e-9)
)), 'RSA closure must be exercised by a nonzero modal spring moment');

const directReleaseLimit = runSecondOrderPDelta(zero, { D: 1 }, { loadSteps: 1 });
assert.equal(directReleaseLimit.ok, false);
// Zero stiffness at the support of this cantilever creates a mechanism.
assert.equal(directReleaseLimit.designEligibility.eligible, false);
assert.equal(directReleaseLimit.result, null);
assert.ok(directReleaseLimit.linear?.failedComponents?.length > 0);
assert.deepEqual(directReleaseLimit.compatibility.partialFixityReleaseLimitMemberIds, ['M1']);

console.log(JSON.stringify({
  ok: true,
  version: 'p10-m3-domain-route-contract',
  descriptorHash: descriptor.descriptorHash,
  changedDomains: changedAnalysisDomainHashes(absentHashes, finiteHashes),
  nonlinear: nonlinear.blocking.map((item) => item.code),
  buckling: buckling.reason,
  pdelta: pdelta.designEligibility,
  releaseLimit: releaseLimit.reason,
  direct: direct.compatibility.status,
  aggregateDesign: directCombinations.designEligibility,
  productDesign: directProduct.designEligibility,
  timoshenkoDirectLimitations: timoshenkoDirect.designEligibility.limitationCodes,
  rsaPartialFixityQualified: dynamics.rsa.memberForces.checks.partialFixityChecksPassed,
  directReleaseLimit: directReleaseLimit.reason,
}, null, 2));

function routeModel(springs) {
  const releases = { i: 'rigid', j: 'rigid' };
  if (springs !== null) releases.spring = { ...springs };
  return createModel({
    materials: [{
      id: 'MAT', version: 1, name: 'M3 route material', E: E / 1000, G: G / 1000,
      Fy: 300, Fu: 400, density: 0, allow: { fb: 200, ft: 200, fc: 200, fv: 120 },
    }],
    sections: [{
      id: 'SEC', version: 1, name: 'M3 route section', type: 'GENERAL',
      A: 0.18, Ay: 0.15, Az: 0.12, Iy, Iz, J: 0.0037, Zy: 0.009, Zz: 0.018,
    }],
    nodes: [
      { id: 'N1', x: 0, y: 0, z: 0, support: 'fixed' },
      { id: 'N2', x: L, y: 0, z: 0, support: null },
    ],
    members: [{
      id: 'M1', type: 'frame', n1: 'N1', n2: 'N2', matId: 'MAT', secId: 'SEC',
      localAxis: { roll: 0, strongAxis: 'z' }, releases,
    }],
    loads: [{ id: 'P', type: 'nodal', node: 'N2', P: 10, dir: '-y', case: 'D' }],
    loadCases: [{ id: 'D', name: 'M3 route load', type: 'dead' }],
    loadCombinations: [{ id: 'C1', name: '1.0D', type: 'strength', factors: { D: 1 } }],
    analysisSettings: { shearDeformation: false, validateBeforeSolve: true },
  });
}
