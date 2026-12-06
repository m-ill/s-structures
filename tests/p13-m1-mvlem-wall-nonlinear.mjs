import assert from 'node:assert/strict';
import { stableHash } from '../src/core/stableHash.js';
import { buildCanonicalAnalysisDomain } from '../src/solver/domain/canonicalDomain.js';
import { createEquilibriumAssembler } from '../src/nonlinear/equilibrium/assembler.js';
import { createDenseReferenceBackend } from '../src/nonlinear/equilibrium/referenceBackends.js';
import { buildHingedFrame3dEntries } from '../src/nonlinear/elements/hingedFrame3d.js';
import {
  MVLEM_WALL_3D_STATE_VERSION,
  MVLEM_WALL_3D_VERSION,
  createMvlemWall3dKernel,
  resolveMvlemWallSection,
  validateMvlemWallSection,
} from '../src/nonlinear/elements/mvlemWall3d.js';
import { evaluateNonlinearIntegrationCapabilities } from '../src/nonlinear/integration/capabilityMatrix.js';
import { recoverIntegratedNonlinearState } from '../src/nonlinear/integration/resultRecovery.js';
import { runProductionPushover } from '../src/nonlinear/pushover/productionPushover.js';
import { runProductionNlth } from '../src/nonlinear/dynamics/productionNlth.js';
import { preflightProductionNonlinearCase } from '../src/nonlinear/product/preflight.js';

const E_CONCRETE = 25e9;
const G_CONCRETE = E_CONCRETE / (2 * (1 + 0.2));
const E_STEEL = 200e9;

const elastic = verifyElasticAnalyticStiffness();
const tangent = verifyFiniteDifferenceTangent();
const rollback = await verifyCommitRollback();
const routing = verifyRoutingCapabilityPreflight();
const pushover = await verifyMonotonicPushover();
const nlth = await verifyCyclicNlth();

console.log(JSON.stringify({
  ok: true,
  verificationIds: ['NL-MVLEM-01', 'NL-MVLEM-02', 'NL-MVLEM-03', 'NL-MVLEM-04', 'NL-MVLEM-05', 'NL-MVLEM-06'],
  version: MVLEM_WALL_3D_VERSION,
  elastic,
  tangent,
  rollback,
  routing,
  pushover,
  nlth,
}, null, 2));

// NL-MVLEM-01: elastic axial EA/h, in-plane flexure EI/h with rotation centre c,
// shear GA_s/h and the elastic out-of-plane/torsion block match closed forms.
function verifyElasticAnalyticStiffness() {
  const rows = [];
  for (const c of [0.4, 0.5]) {
    const spec = unitWallSpec({ c, shear: { model: 'elastic', G: G_CONCRETE } });
    const { descriptor } = singleWallDomain(spec, 3);
    const kernel = createMvlemWall3dKernel(descriptor);
    const section = kernel.section;
    const h = section.height;
    const zero = evaluate(kernel, new Array(12).fill(0));
    const K = toLocalMatrix(zero.tangentGlobal, descriptor.geometry.axes);
    const EA = sum(section.fibers.map((fiber) => modulus(section, fiber) * fiber.area)) / 1000;
    const EI = sum(section.fibers.map((fiber) => modulus(section, fiber) * fiber.area * fiber.y ** 2)) / 1000;
    const ks = G_CONCRETE * section.shear.area / 1000 / h;
    const expected = [
      ['axial K[0][0]=EA/h', K[0][0], EA / h],
      ['axial K[0][6]=-EA/h', K[0][6], -EA / h],
      ['shear K[1][1]=GAs/h', K[1][1], ks],
      ['coupling K[1][5]=ks*c*h', K[1][5], ks * c * h],
      ['flexure K[5][5]=EI/h+ks(ch)^2', K[5][5], EI / h + ks * (c * h) ** 2],
      ['flexure K[11][11]=EI/h+ks((1-c)h)^2', K[11][11], EI / h + ks * ((1 - c) * h) ** 2],
      ['flexure K[5][11]=-EI/h+ks c(1-c)h^2', K[5][11], -EI / h + ks * c * (1 - c) * h ** 2],
      ['out-of-plane K[2][2]=12EI/h^3', K[2][2], 12 * section.outOfPlane.EI / h ** 3],
      ['out-of-plane K[4][4]=4EI/h', K[4][4], 4 * section.outOfPlane.EI / h],
      ['torsion K[3][3]=GJ/h', K[3][3], section.outOfPlane.GJ / h],
    ];
    for (const [label, actual, target] of expected) {
      assert.ok(relative(actual, target) < 1e-12, `${label} (c=${c}) actual ${actual} expected ${target}`);
    }
    // Cantilever closed forms: tip load P -> delta = P/ks + P(1-c)^2 h^3/EI;
    // tip moment M -> theta = M h/EI, delta = (1-c) h theta.
    const top = [6, 7, 8, 9, 10, 11];
    const Kjj = top.map((i) => top.map((j) => K[i][j]));
    const P = 100;
    const loadP = solve(Kjj, [0, P, 0, 0, 0, 0]);
    const deltaP = P / ks + P * (1 - c) ** 2 * h ** 3 / EI;
    assert.ok(relative(loadP[1], deltaP) < 1e-10, `cantilever shear+flexure ${loadP[1]} vs ${deltaP}`);
    const M = 50;
    const loadM = solve(Kjj, [0, 0, 0, 0, 0, M]);
    assert.ok(relative(loadM[5], M * h / EI) < 1e-10, 'tip rotation under tip moment');
    assert.ok(relative(loadM[1], (1 - c) * h * M * h / EI) < 1e-10, 'tip translation from concentrated rotation at c*h');
    // Rigid-body modes produce no force.
    const rigid = evaluate(kernel, rigidRotationGlobal(descriptor, 0.01)).resistingForceGlobal;
    assert.ok(maxAbs(rigid) < 1e-9 * Math.max(1, maxAbs(zero.tangentGlobal.flat())), 'rigid rotation is stress-free');
    assert.equal(zero.diagnostics.tangentSymmetryError, 0);
    rows.push({ c, EA, EI, ks, cantileverTipFlexibility: loadP[1] / P });
  }
  assert.ok(rows[0].cantileverTipFlexibility > rows[1].cantileverTipFlexibility, 'lower rotation centre softens the cantilever');
  return rows;
}

// NL-MVLEM-02: analytic 12x12 tangent equals the central finite-difference
// tangent while concrete cracks, steel yields, concrete unloads and the shear
// spring yields.
function verifyFiniteDifferenceTangent() {
  const spec = unitWallSpec({ shear: { yieldStress: 2.7e6, hardeningRatio: 0.02 } });
  const { descriptor } = singleWallDomain(spec, 3);
  const kernel = createMvlemWall3dKernel(descriptor);
  const path = [
    { label: 'cracking-shear-yield', u: inPlane(-0.0004, 0.006, 0.004) },
    { label: 'steel-yield', u: inPlane(-0.0003, 0.012, 0.009) },
    { label: 'unloading', u: inPlane(-0.0005, 0.004, 0.0021) },
    { label: 'reversed', u: inPlane(-0.0005, -0.006, -0.0045) },
  ];
  let committed = null;
  const rows = [];
  const branches = new Set();
  for (const step of path) {
    const response = evaluate(kernel, step.u, committed);
    const fd = centralDifference(kernel, step.u, committed);
    const error = maxAbs(fd.map((row, i) => maxAbs(row.map((value, j) => value - response.tangentGlobal[i][j]))));
    const scale = maxAbs(response.tangentGlobal.flat());
    const rel = error / scale;
    assert.ok(rel < 1e-6, `${step.label} FD tangent relative error ${rel}`);
    response.localResponse.mvlem.fibers.forEach((fiber) => branches.add(`${fiber.materialId}:${fiber.branch}`));
    branches.add(`shear:${response.localResponse.mvlem.shear.branch}`);
    rows.push({ label: step.label, relativeError: rel, yieldedFiberCount: response.diagnostics.yieldedFiberCount, shearYielded: response.diagnostics.shearYielded });
    committed = kernel.commitState(response.trialState);
  }
  for (const required of ['concrete:tension-softening', 'concrete:tension-cracked', 'steel:plastic-positive', 'steel:plastic-negative']) {
    assert.ok(branches.has(required), `FD path must visit ${required}: ${[...branches].join(', ')}`);
  }
  assert.ok([...branches].some((row) => row.startsWith('shear:plastic-')), 'FD path must yield the shear spring');
  assert.ok([...branches].some((row) => row.includes('unloading-reloading')), 'FD path must unload concrete');
  return { maxRelativeError: Math.max(...rows.map((row) => row.relativeError)), steps: rows };
}

// NL-MVLEM-03: rejected trials never touch committed history; re-evaluation
// after rollback is bit-identical (kernel and assembler/batch path).
async function verifyCommitRollback() {
  const spec = unitWallSpec({ shear: { yieldStress: 2.7e6, hardeningRatio: 0.02 } });
  const { domain, descriptor } = singleWallDomain(spec, 3);
  const kernel = createMvlemWall3dKernel(descriptor);
  const initial = kernel.createInitialState();
  assert.equal(initial.version, MVLEM_WALL_3D_STATE_VERSION);
  assert.ok(Object.isFrozen(initial) && Object.isFrozen(initial.fibers));
  const first = evaluate(kernel, inPlane(-0.0003, 0.012, 0.009), initial);
  const fromEmpty = evaluate(kernel, inPlane(-0.0003, 0.012, 0.009), null);
  assert.equal(stableHash(first.trialState), stableHash(fromEmpty.trialState), 'empty committed state equals createInitialState');
  const committed = kernel.commitState(first.trialState);
  const committedHash = stableHash(committed);
  const accepted = evaluate(kernel, inPlane(-0.0004, 0.002, 0.001), committed);
  const rejected = evaluate(kernel, inPlane(-0.002, -0.03, -0.02), committed);
  assert.ok(rejected.diagnostics.yieldedFiberCount > 0, 'rejected trial is strongly nonlinear');
  assert.equal(stableHash(committed), committedHash, 'committed history unchanged by trials');
  const restored = kernel.rollback(committed);
  assert.equal(restored, committed, 'rollback returns the committed reference');
  const replay = evaluate(kernel, inPlane(-0.0004, 0.002, 0.001), restored);
  assert.ok(bitwiseEqual(replay.resistingForceGlobal, accepted.resistingForceGlobal), 'force replay is bit-identical');
  assert.ok(bitwiseEqual(replay.tangentGlobal.flat(), accepted.tangentGlobal.flat()), 'tangent replay is bit-identical');
  assert.equal(stableHash(replay.trialState), stableHash(accepted.trialState), 'trial state replay is bit-identical');
  assert.throws(() => evaluate(kernel, inPlane(0, 0.001, 0), { ...committed, sectionHash: 'foreign' }), { code: 'MVLEM_STATE_SECTION_MISMATCH' });

  const entries = buildHingedFrame3dEntries(domain);
  const assembler = createEquilibriumAssembler({ domain, elements: entries });
  const q = reducedFromFull(domain, inPlane(-0.0004, 0.002, 0.001));
  const frozenRun = await assembler.evaluate({ q, lambda: 0, committedElementStates: { W1: committed } });
  await assembler.evaluate({ q: reducedFromFull(domain, inPlane(-0.002, -0.03, -0.02)), lambda: 0, committedElementStates: { W1: committed } });
  const proxyRun = await assembler.evaluate({ q, lambda: 0, committedElementStates: { W1: structuredClone(committed) } });
  assert.equal(frozenRun.ok && proxyRun.ok, true);
  assert.equal(frozenRun.responseHash, proxyRun.responseHash, 'assembler replay through read-only proxy is identical');
  assert.equal(stableHash(committed), committedHash);
  return { committedHash: committedHash.slice(0, 24), replayHash: frozenRun.responseHash, bitIdentical: true };
}

// NL-MVLEM-04: production routing, capability warnings and preflight checks.
function verifyRoutingCapabilityPreflight() {
  const model = cantileverWallModel();
  const domain = buildCanonicalAnalysisDomain(model);
  assert.equal(domain.ok, true, domain.reason);
  const entries = buildHingedFrame3dEntries(domain);
  const wallEntries = entries.filter((entry) => entry.usesMvlem);
  assert.equal(wallEntries.length, 3);
  for (const entry of wallEntries) {
    assert.equal(entry.requiredMatrixClass, 'general');
    assert.equal(entry.usesFiniteRotationCoordinates, false);
    assert.equal(entry.usesDistributedFiber, true);
    assert.equal(entry.kernel.type, 'mvlem-wall-3d');
  }
  // Explicit wallSections override the member spec and must share the element height.
  const plainModel = structuredClone(model);
  for (const member of plainModel.members) delete member.nonlinear;
  const plainDomain = buildCanonicalAnalysisDomain(plainModel);
  const section = resolveMvlemWallSection(plainDomain.elements[0], wallSpec());
  const explicit = buildHingedFrame3dEntries(plainDomain, { wallSections: { [plainDomain.elements[0].id]: section } });
  assert.equal(explicit.filter((entry) => entry.usesMvlem).length, 1);
  assert.equal(validateMvlemWallSection(plainDomain.elements[0], { ...wallSpec(), materials: {} }).issues[0].code, 'MVLEM_MATERIALS_REQUIRED');

  const capability = evaluateNonlinearIntegrationCapabilities(domain, { mode: 'dynamic' });
  assert.equal(capability.ok, true);
  const codes = new Set(capability.warnings.map((row) => row.code));
  assert.ok(codes.has('MVLEM_SHEAR_FLEXURE_UNCOUPLED') && codes.has('MVLEM_SMALL_DISPLACEMENT'));
  assert.ok(!codes.has('NONLINEAR_WALL_EQUIVALENT_ONLY'), 'MVLEM walls are no longer equivalent-only');
  assert.ok(capability.features.some((row) => row.id === 'wall-mvlem' && row.static && row.dynamic));

  const preflightCase = { id: 'PF', mode: 'pushover', gravityCombinationId: 'GRAV', controlNodeId: 'N3', direction: '+x', settings: { targetDisplacement: 0.05 } };
  const good = preflightProductionNonlinearCase(model, preflightCase);
  assert.ok(!good.blocking.some((row) => row.code.startsWith('MVLEM_')), JSON.stringify(good.blocking));
  assert.ok(good.warnings.some((row) => row.code === 'MVLEM_SMALL_DISPLACEMENT'));
  const broken = structuredClone(model);
  broken.members[0].nonlinear.mvlem.reinforcement.push({ id: 'OUT', y: 1.6, area: 1e-4 });
  const bad = preflightProductionNonlinearCase(broken, preflightCase);
  assert.ok(bad.blocking.some((row) => row.code === 'MVLEM_FIBER_OUTSIDE_WALL'), JSON.stringify(bad.blocking));
  return { wallEntries: wallEntries.length, warnings: [...codes].filter((code) => code.startsWith('MVLEM_')).sort(), preflightBlockingDetected: true };
}

// NL-MVLEM-05: monotonic displacement-controlled pushover of an RC cantilever
// wall under axial preload: cracking -> steel yield -> plastic envelope.
async function verifyMonotonicPushover() {
  const model = cantileverWallModel();
  const result = await runProductionPushover(model, {
    id: 'PUSH-MVLEM',
    kind: 'pushover',
    engineId: 'p8-production-mdof-pushover',
    inputRefs: { gravityCombinationId: 'GRAV' },
    initialState: { policy: 'zero' },
    control: { type: 'displacement', direction: '+x', targetDisplacement: 0.06, nodeId: 'N3' },
  }, {
    backend: createDenseReferenceBackend({ limit: 300 }),
    production: false,
    includeInternal: true,
    fiberPmm: false,
    gravityCombinationId: 'GRAV',
    direction: '+x',
    controlNodeId: 'N3',
    pattern: 'triangular',
    referenceBaseShear: 100,
    steps: 30,
    minIncrement: 1e-6,
    stopAtPostPeak: false,
    eventAware: false,
    gravity: { initialStep: 0.25, maxStep: 0.5, newton: strictNewton(1e-10), equilibriumAbsolute: 1e-7, equilibriumRelative: 1e-7 },
    newton: strictNewton(1e-10),
  });
  assert.equal(result.ok, true, JSON.stringify({ reason: result.reason, message: result.message, termination: result.termination, details: result.details?.reason }, null, 2));
  assert.equal(result.termination.reason, 'TARGET_REACHED');
  const steps = result.steps;
  assert.ok(steps.length >= 10);
  assert.ok(steps.every((row) => row.accepted && row.audit?.ok !== false));
  const maxForceResidual = Math.max(...steps.map((row) => Number(row.forceResidualNorm || 0)));
  assert.ok(maxForceResidual <= 1e-5, `force residual ${maxForceResidual}`);

  // Independent external-load / reaction closure for every accepted step.
  const store = result.internal.stateStore;
  const loadSet = result.internal.loadSet;
  const entries = buildHingedFrame3dEntries(loadSet.domain);
  const assembler = createEquilibriumAssembler({ domain: loadSet.domain, elements: entries, loadPattern: loadSet.loadPattern });
  const finalEvaluation = await assembler.evaluate({ q: store.committed.q, lambda: store.committed.lambda, committedElementStates: store.committed.elementStates });
  assert.equal(finalEvaluation.ok, true);
  const closure = forceClosure(finalEvaluation, loadSet.domain);
  assert.ok(closure.relative < 1e-8, `external-reaction closure ${JSON.stringify(closure)}`);
  const stepClosure = Math.max(...steps.map((row) => Number(row.baseShearRelativeResidual || 0)));
  assert.ok(stepClosure < 1e-8, `base-shear closure ${stepClosure}`);
  // Independent closure: applied lateral load versus the base wall element's own
  // internal shear at the fixed node (not derived from the solver residual).
  const baseForce = (row) => Number(row.members.W1.global.resistingForce[0]);
  const elementClosure = Math.max(...steps.slice(1).map((row) => (
    Math.abs(row.appliedBaseShear + (baseForce(row) - baseForce(steps[0]))) / Math.max(1, Math.abs(row.appliedBaseShear))
  )));
  assert.ok(elementClosure < 1e-8, `applied load vs element base shear closure ${elementClosure}`);
  const integrated = recoverIntegratedNonlinearState({ domain: loadSet.domain, evaluation: finalEvaluation });
  assert.equal(integrated.audits.elementNodeClosure.ok, true);
  assert.equal(integrated.sources['wall:WALL1'].resultType, 'mvlem-wall-panel-forces');
  assert.ok(integrated.members.W1.mvlem.fibers.length > 0);
  assert.ok(integrated.limitations.some((row) => row.startsWith('MVLEM')));

  // Envelope: cracking, then first steel yield, then a plastic plateau.
  const curve = steps.map((row) => ({ d: Math.abs(Number(row.controlDisplacement)), V: Math.abs(Number(row.baseShear)) }));
  const crackingStep = steps.findIndex((row) => fiberBranches(row).some((branch) => branch.startsWith('tension-') && branch !== 'tension-elastic'));
  const yieldStep = steps.findIndex((row) => fiberBranches(row, 'steel').some((branch) => branch === 'plastic-positive'));
  assert.ok(crackingStep > 0, 'concrete cracking detected');
  assert.ok(yieldStep > crackingStep, `steel yields after cracking (${crackingStep}, ${yieldStep})`);
  assert.equal(steps[yieldStep].memberStates.W1.overall, 'yielded', 'pushover member state reports MVLEM yielding');
  assert.equal(steps[crackingStep].memberStates.W1.overall, 'elastic', 'cracking alone is not a strength limit');
  const initialStiffness = curve[1].V / curve[1].d;
  const last = curve.at(-1);
  const prior = curve.at(-3);
  const finalStiffness = (last.V - prior.V) / (last.d - prior.d);
  assert.ok(finalStiffness < 0.1 * initialStiffness, `post-yield stiffness ${finalStiffness} vs ${initialStiffness}`);
  assert.ok(last.V > curve[yieldStep].V * 0.95, 'plastic plateau holds strength');
  assert.equal(steps.at(-1).memberStates.W1.overall, 'yielded');
  return {
    stepCount: steps.length,
    crackingStep,
    yieldStep,
    peakBaseShear: Math.max(...curve.map((row) => row.V)),
    finalDisplacement: last.d,
    initialStiffness,
    finalStiffness,
    maxForceResidual,
    externalReactionClosure: closure.relative,
    maxBaseShearClosure: stepClosure,
    maxElementBaseShearClosure: elementClosure,
  };
}

// NL-MVLEM-06: sinusoidal base excitation forms hysteresis (dissipated energy)
// and the Newmark/Newton loop converges with MVLEM state rollback.
async function verifyCyclicNlth() {
  const model = cantileverWallModel({ mass: 60 });
  const dt = 0.01;
  const duration = 1.2;
  const values = Array.from({ length: Math.round(duration / dt) + 1 }, (_, index) => {
    const t = index * dt;
    return 7.5 * Math.sin(2 * Math.PI * 3 * t) * Math.min(1, t / 0.3);
  });
  const result = await runProductionNlth(model, {
    id: 'NLTH-MVLEM',
    kind: 'nonlinearTimeHistory',
    engineId: 'p8-production-mdof-nlth',
    inputRefs: { gravityCombinationId: 'GRAV', massSourceId: 'MS' },
    initialState: { policy: 'zero' },
  }, {
    backend: createDenseReferenceBackend({ limit: 300 }),
    production: false,
    includeInternal: true,
    fiberPmm: false,
    gravityCombinationId: 'GRAV',
    massSourceId: 'MS',
    groundMotionRecords: [{ id: 'SINE-X', values, dt, unit: 'm/s2', direction: 'x', baseline: 'none' }],
    damping: { type: 'rayleigh', coefficients: { alpha: 0.2, beta: 0.0005 }, stiffnessPolicy: 'initial' },
    gravity: { initialStep: 0.25, maxStep: 0.5, minStep: 1e-5, newton: strictNewton() },
    newmark: {
      outputDt: dt,
      initialDt: dt,
      minDt: dt / 64,
      maximumSubstepLevel: 6,
      checkpointInterval: 20,
      maxIterations: 40,
      convergence: strictNewton().convergence,
    },
    output: { history: { chunkSize: 40, retainChunks: true, memoryBudgetBytes: 32 * 1024 * 1024 } },
  });
  assert.equal(result.ok, true, JSON.stringify({ reason: result.reason, message: result.message, details: result.details?.reason, rejected: result.details?.rejectedSteps?.slice?.(-2) }, null, 2));
  assert.equal(result.summary.completedTime, result.summary.requestedEndTime);
  const finalEnergy = result.summary.finalEnergy;
  assert.ok(Number(finalEnergy.plastic) > 0, `hysteretic dissipation ${JSON.stringify(finalEnergy)}`);
  const envelope = result.historyEnvelope.members.W1;
  assert.ok(envelope.mvlem.maxDissipatedEnergy > 0);
  assert.ok(Object.values(envelope.distributedFiber).some((row) => row.maxYieldedFiberCount > 0), 'MVLEM panel reached a strength limit');
  const top = result.historyEnvelope.nodes.N3[0];
  assert.ok(top.maximum > 0 && top.minimum < 0, 'response reverses sign');
  const steelDissipated = result.internal.stateStore.committed.elementStates.W1.energy.fiberDissipated;
  assert.ok(steelDissipated > 0);
  assert.equal(result.convergence.matrixClass, 'general');
  return {
    acceptedStepCount: result.summary.acceptedStepCount,
    rejectedStepCount: result.summary.rejectedStepCount ?? null,
    peakTopDisplacement: [top.minimum, top.maximum],
    dissipatedEnergy: Number(finalEnergy.plastic),
    wallDissipatedEnergy: envelope.mvlem.maxDissipatedEnergy,
    energyBalanceRelative: Math.abs(Number(finalEnergy.balanceResidual || 0)) / Math.max(1, Math.abs(Number(finalEnergy.input || 0))),
  };
}

function fiberBranches(row, materialPrefix = null) {
  const fibers = row?.members?.W1?.local?.mvlem?.fibers || [];
  return fibers.filter((fiber) => !materialPrefix || fiber.materialId.startsWith(materialPrefix)).map((fiber) => fiber.branch);
}

function unitWallSpec(extra = {}) {
  return {
    length: 2,
    thickness: 0.2,
    c: 0.4,
    materials: {
      concrete: { type: 'concrete', E: E_CONCRETE, fc: 30e6, ft: 2.5e6 },
      steel: { type: 'steel', E: E_STEEL, Fy: 400e6, hardeningRatio: 0.01 },
    },
    concreteFiberCount: 8,
    reinforcement: [{ id: 'S1', y: -0.9, area: 1.5e-3 }, { id: 'S2', y: 0.9, area: 1.5e-3 }, { id: 'S3', y: 0, area: 4e-4 }],
    shear: { G: G_CONCRETE },
    ...extra,
  };
}

function wallSpec() {
  return {
    length: 2,
    thickness: 0.2,
    c: 0.4,
    materials: {
      cover: { type: 'concrete', E: E_CONCRETE, fc: 30e6, ft: 2.5e6, tensionUltimateStrain: 2e-3 },
      core: { type: 'concrete', E: E_CONCRETE, fc: 30e6, ft: 2.5e6, tensionUltimateStrain: 2e-3, confinement: { strengthFactor: 1.3 } },
      steel: { type: 'steel', E: E_STEEL, Fy: 400e6, hardeningRatio: 0.01 },
    },
    concreteZones: [
      { id: 'BL', from: -1, to: -0.7, materialId: 'core', count: 2 },
      { id: 'WEB', from: -0.7, to: 0.7, materialId: 'cover', count: 6 },
      { id: 'BR', from: 0.7, to: 1, materialId: 'core', count: 2 },
    ],
    reinforcement: [
      { id: 'BL1', y: -0.95, area: 1.548e-3 }, { id: 'BL2', y: -0.75, area: 1.548e-3 },
      { id: 'BR1', y: 0.95, area: 1.548e-3 }, { id: 'BR2', y: 0.75, area: 1.548e-3 },
      ...[-0.5, -0.25, 0, 0.25, 0.5].map((y, index) => ({ id: `W${index + 1}`, y, area: 1.42e-4 })),
    ],
    shear: { G: G_CONCRETE, yieldStress: 3.0e6, hardeningRatio: 0.02 },
  };
}

function cantileverWallModel({ mass = 0 } = {}) {
  const nodes = [0, 1, 2, 3].map((index) => ({
    id: `N${index}`, x: 0, y: 0, z: 2 * index,
    ...(index === 0 ? { support: 'fixed' } : {}),
    ...(index > 0 && mass > 0 ? { mass: [mass, mass, mass, 0, 0, 0] } : {}),
  }));
  const members = [1, 2, 3].map((index) => ({
    id: `W${index}`, type: 'frame', behavior: 'frame', n1: `N${index - 1}`, n2: `N${index}`, matId: 'RC', secId: 'WALL',
    nonlinear: { formulation: 'mvlem', mvlem: wallSpec() },
  }));
  return {
    schemaVersion: 5,
    nodes,
    members,
    wallEquivalents: [{ wallId: 'WALL1', memberId: 'W1' }, { wallId: 'WALL1', memberId: 'W2' }, { wallId: 'WALL1', memberId: 'W3' }],
    materials: [{ id: 'RC', version: 1, E: E_CONCRETE / 1e6, G: G_CONCRETE / 1e6, density: 0 }],
    sections: [{ id: 'WALL', version: 1, shape: 'CUSTOM', A: 0.4, Iy: 2 * 0.2 ** 3 / 12, Iz: 0.2 * 2 ** 3 / 12, J: 0.005 }],
    loads: [1, 2, 3].map((index) => ({ id: `G${index}`, type: 'nodal', node: `N${index}`, P: 400, direction: [0, 0, -1], case: 'D' })),
    loadCases: [{ id: 'D', type: 'dead', name: 'Dead' }],
    loadCombinations: [{ id: 'GRAV', type: 'service', purpose: 'gravity-preload', factors: { D: 1 } }],
    massSources: [{ id: 'MS', version: 1, includeNodeMass: true, includeMemberMass: false, combos: [] }],
    hingeProperties: [], nonlinearMaterials: [], nonlinearSections: [], linkProperties: [],
    timeHistoryFunctions: [], analysisStates: [],
    analysisSettings: { includeSelfWeight: false },
  };
}

function singleWallDomain(spec, height) {
  const model = {
    schemaVersion: 5,
    nodes: [{ id: 'B', x: 0, y: 0, z: 0, support: 'fixed' }, { id: 'T', x: 0, y: 0, z: height }],
    members: [{ id: 'W1', type: 'frame', behavior: 'frame', n1: 'B', n2: 'T', matId: 'RC', secId: 'WALL', nonlinear: { formulation: 'mvlem', mvlem: spec } }],
    wallEquivalents: [{ wallId: 'WALL1', memberId: 'W1' }],
    materials: [{ id: 'RC', version: 1, E: E_CONCRETE / 1e6, G: G_CONCRETE / 1e6 }],
    sections: [{ id: 'WALL', version: 1, shape: 'CUSTOM', A: 0.4, Iy: 2 * 0.2 ** 3 / 12, Iz: 0.2 * 8 / 12, J: 0.005 }],
    hingeProperties: [], nonlinearMaterials: [], nonlinearSections: [], linkProperties: [],
    timeHistoryFunctions: [], analysisStates: [], loads: [], loadCases: [], loadCombinations: [],
  };
  const domain = buildCanonicalAnalysisDomain(model);
  assert.equal(domain.ok, true, domain.reason);
  assert.equal(domain.elements[0].origin.type, 'wall');
  return { domain, descriptor: domain.elements[0] };
}

// Global DOFs of the top node for a vertical wall whose local y is global X:
// global uz = local axial, global ux = in-plane lateral, global ry = in-plane rotation.
function inPlane(axial, lateral, rotation) {
  const u = new Array(12).fill(0);
  u[8] = axial;
  u[6] = lateral;
  u[10] = rotation;
  return u;
}

function rigidRotationGlobal(descriptor, angle) {
  const axes = descriptor.geometry.axes;
  const h = descriptor.geometry.length;
  const local = new Array(12).fill(0);
  local[5] = angle;
  local[11] = angle;
  local[7] = angle * h;
  return [0, 3, 6, 9].flatMap((block) => [0, 1, 2].map((j) => (
    axes.x[j] * local[block] + axes.y[j] * local[block + 1] + axes.z[j] * local[block + 2]
  )));
}

function toLocalMatrix(global, axes) {
  const R = [axes.x, axes.y, axes.z];
  const T = Array.from({ length: 12 }, () => new Array(12).fill(0));
  for (let block = 0; block < 12; block += 3) {
    for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) T[block + i][block + j] = R[i][j];
  }
  return T.map((row) => global[0].map((_, j) => {
    let value = 0;
    for (let p = 0; p < 12; p += 1) {
      if (row[p] === 0) continue;
      for (let q = 0; q < 12; q += 1) value += row[p] * global[p][q] * T[j][q];
    }
    return value;
  }));
}

function centralDifference(kernel, u, committed) {
  const matrix = Array.from({ length: 12 }, () => new Array(12).fill(0));
  const h = 1e-8;
  for (let column = 0; column < 12; column += 1) {
    const plus = u.slice();
    const minus = u.slice();
    plus[column] += h;
    minus[column] -= h;
    const fp = evaluate(kernel, plus, committed).resistingForceGlobal;
    const fm = evaluate(kernel, minus, committed).resistingForceGlobal;
    for (let row = 0; row < 12; row += 1) matrix[row][column] = (fp[row] - fm[row]) / (2 * h);
  }
  return matrix;
}

function forceClosure(evaluation, domain) {
  const nodeCount = domain.nodes.length;
  const totals = [0, 0, 0];
  let scale = 1;
  for (let node = 0; node < nodeCount; node += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const external = Number(evaluation.pExternalFull[node * 6 + axis]);
      const reaction = Number(evaluation.reactionsFull[node * 6 + axis]);
      totals[axis] += external + reaction;
      scale = Math.max(scale, Math.abs(external), Math.abs(reaction));
    }
  }
  return { maximum: maxAbs(totals), scale, relative: maxAbs(totals) / scale, totals };
}

function reducedFromFull(domain, elementU) {
  const fullDofs = domain.elements[0].fullDofs;
  const full = new Array(domain.constraint.fullDofCount).fill(0);
  fullDofs.forEach((dof, index) => { full[dof] = elementU[index]; });
  const q = new Array(domain.constraint.reducedDofCount).fill(0);
  domain.constraint.rows.forEach((entries, fullDof) => {
    if (entries.length === 1 && entries[0][1] === 1) q[entries[0][0]] = full[fullDof];
  });
  return q;
}

function evaluate(kernel, uGlobal, committedState = null) {
  return kernel.evaluate({ trialKinematics: { uGlobal, lambda: 0 }, committedState, mode: 'static' });
}

function modulus(section, fiber) {
  return section.materials[fiber.materialId].parameters.E;
}

function solve(matrix, rhs) {
  const n = rhs.length;
  const A = matrix.map((row, index) => [...row, rhs[index]]);
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) if (Math.abs(A[row][column]) > Math.abs(A[pivot][column])) pivot = row;
    [A[column], A[pivot]] = [A[pivot], A[column]];
    for (let row = 0; row < n; row += 1) {
      if (row === column) continue;
      const factor = A[row][column] / A[column][column];
      for (let k = column; k <= n; k += 1) A[row][k] -= factor * A[column][k];
    }
  }
  return A.map((row, index) => row[n] / row[index]);
}

function bitwiseEqual(a, b) {
  if (a.length !== b.length) return false;
  const left = new Float64Array(a);
  const right = new Float64Array(b);
  const l = new Uint8Array(left.buffer);
  const r = new Uint8Array(right.buffer);
  return l.every((value, index) => value === r[index]);
}

function strictNewton(forceRelative = 1e-7) {
  return {
    maxIterations: 40,
    lineSearch: true,
    // Fibers whose incremental strain is near zero sit on a loading/unloading
    // kink; a deeper backtracking ladder breaks the resulting Newton 2-cycle.
    lineSearchAlphas: Array.from({ length: 13 }, (_, index) => 2 ** -index),
    pivotTolerance: 1e-14,
    linearRelativeTolerance: 1e-11,
    controlAbsolute: 1e-9,
    controlRelative: 1e-8,
    convergence: {
      forceAbsolute: 1e-7, forceRelative,
      momentAbsolute: 1e-7, momentRelative: forceRelative,
      displacementAbsolute: 1e-10, displacementRelative: 1e-8,
      rotationAbsolute: 1e-10, rotationRelative: 1e-8,
      energyAbsolute: 1e-10, energyRelative: 1e-8,
    },
  };
}

function relative(actual, expected) {
  return Math.abs(actual - expected) / Math.max(1e-30, Math.abs(expected));
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function maxAbs(values) {
  return Math.max(0, ...Array.from(values, (value) => Math.abs(Number(value))));
}
