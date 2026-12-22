import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Validate the evidence itself. The release gate separately binds the Git
// identifiers to its current candidate. Compare tool bytes independently too.
const MiB = 1024 ** 2;
const cases = ['M-FIRST', 'M-DIRECT'];
const cancellations = ['contract-ready', 'recovery-envelope-design-audit', 'elastic-result-hash'];
const runner = {
  'medium-node.mjs': 'cb00bc6a110125c130b5d52737e9206151420fed084ccb35fd67afe206eebcc1',
  'medium-node-source.mjs': '5ddc4757e246cf5815eb01361dcf26a853f346be22a2746aee4c4896c2b84ac5',
  'medium-node-workflow.mjs': 'dea368dbc9e813f667c8e9d38054cacd8fa926969584e26176117dd36e9825eb',
};
const reference = {
  candidate: 'e55f55ccf23c5e344a3ef49c2758c42d41ed84a7',
  omitted: {
    priorRun: ['model.analysisCases[*].lastRun.{at,resultKey,resultRef}'],
    timings: ['durationMs', 'totalFactorizationMs', 'totalSolveMs', 'solveMs', 'totalMs'],
  },
  payloadSha256: {
    'M-FIRST': '94f1763110ee5953e9c0289fc6c7dfcb1567884cab91fa1f67834cc1de532947',
    'M-DIRECT': 'a173a19eb1830e729da6d36bd13c9620143633cb97fe8fdc58706661917192bd',
  },
};
const parity = {
  'M-FIRST': 'b654784dac30d76be15667771a64591dc97f0896dd733c47a1947858c8e5fe3b',
  'M-DIRECT': '559a0d49f388fd79469ede15aa7bdb1678ed7ff41dbf0583ce74423f77c31dac',
};
const checks = [
  'fixedNode', 'fixture', 'sampleCount', 'results', 'baselineParity', 'deterministic',
  'nativeWorker', 'completeProgress', 'progressGap', 'plan', 'managedBudget',
  'workerAdmission', 'rss', 'disposal', 'realWork', 'cancellation',
];
const critical = 673.231689453125;
const bytes = n => Number.isSafeInteger(n) && n > 0;
const duration = ms => Number.isFinite(ms) && ms >= 0;
const ordered = events => events.every((e, i) => duration(e.elapsedMs) && (!i || e.elapsedMs >= events[i - 1].elapsedMs));

function verifyIdentity(r) {
  assert.equal(r.schema, 'p21-medium-node-v2');
  assert.equal(r.mode, 'qualification');
  assert.match(r.candidate, /^[a-f0-9]{40}$/);
  assert.notEqual(r.candidate, reference.candidate);
  assert.deepEqual(Object.keys(r.verifiedGitObjects).sort(), ['index.html', 'package.json', 'server', 'src']);
  for (const id of Object.values(r.verifiedGitObjects)) assert.match(id, /^[a-f0-9]{40}$/);
  assert.match(r.archiveSha256, /^[a-f0-9]{64}$/);
  assert.equal(r.fixtureSha256, '904b820bde6a0d8b0796a1499c5a25fc471f5510bb037f2066b2a77eaa832765');
  assert.deepEqual(r.toolSha256, runner);
  for (const [name, expected] of Object.entries(runner)) {
    const bytes = readFileSync(new URL(name, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, 'Changed measurement tool ' + name);
  }
  assert.deepEqual(r.reference, reference);
  assert.deepEqual(r.fixture, {
    nodes: 125, members: 260, fullDofs: 750, diaphragms: 4, combinations: ['DW'], estimatedWorkerBytes: 240 * 750 ** 2,
  });
  const b = r.backend;
  assert.equal(b.id, 'p9-elastic-cpu-production-v1');
  assert.equal(b.buildHash, 'e01126c6d9acdab82b336441b724cc0dfb4b8ba1057f10b85a40b936c70d900e');
  assert.ok(b.production === true && b.deterministic === true && b.family === 'cpu'
    && b.executionTarget === 'cpu' && b.numericPrecision === 'f64' && b.limits.execution === 'worker-only');
  assert.deepEqual(b.operations, ['elasticStatic']);
  const e = r.environment;
  assert.equal(e.node, '24.16.0');
  assert.ok(e.v8 && e.platform && e.arch && e.cpu && e.osVersion && bytes(e.processors) && Array.isArray(e.flags));
  assert.ok(bytes(e.totalMemoryBytes) && bytes(e.freeMemoryBytes) && e.freeMemoryBytes <= e.totalMemoryBytes);
  assert.deepEqual(r.protocol.workflow, cases);
  assert.equal(r.protocol.warmupCycles, 3);
  assert.equal(r.protocol.measuredCycles, 5);
  assert.equal(r.protocol.cancellationDelayMs, 100);
  assert.deepEqual(r.limits, {
    progressMs: 1000, ackMs: 2000, settleMs: 5000, planMs: 5000,
    managedBytes: 256 * MiB, workerBytes: 512 * MiB,
    maxRSSBytes: Math.floor(Math.min(1536 * MiB, e.freeMemoryBytes * 0.60)),
  });
  assert.ok(r.fixture.estimatedWorkerBytes <= r.limits.workerBytes);
}

function verifyResult(step, id) {
  const direct = id === 'M-DIRECT';
  assert.equal(step.caseId, id);
  assert.equal(step.status, 'ok');
  for (const key of ['ok', 'static', 'audit', 'complete']) assert.equal(step[key], true, id + ' ' + key);
  assert.equal(step.method, direct ? 'direct' : 'off');
  assert.deepEqual(step.combos, ['DW']);
  assert.equal(step.payloadSha256, reference.payloadSha256[id]);
  assert.equal(step.parityHash, parity[id]);
  assert.ok(bytes(step.resultBytes));
  const route = step.route;
  assert.ok(route.operation === 'elasticStatic' && route.backendId === 'cpu-f64-linear3d'
    && route.requestedTarget === 'cpu' && route.executedTarget === 'cpu' && route.precision === 'f64'
    && route.fallbackPolicy === 'forbidden' && route.fallbackUsed === false);
  assert.deepEqual(step.designEligibility, {
    eligible: true, status: direct ? 'qualified-with-limitation' : 'qualified', reason: null,
    limitationCodes: direct ? ['TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED'] : [],
    source: direct ? 'direct-pdelta-envelope' : 'linear-static-envelope',
  });
  if (!direct) return;
  assert.equal(step.criticalLoadFactor, critical);
  assert.ok(step.stable === true && step.recovery === true);
  const c = step.convergence;
  assert.ok(c.converged === true && c.reason === 'CONVERGED' && c.iterationCount === 11
    && c.completedLoadSteps === 4 && c.loadStepCount === 4 && c.finalLoadFactor === 1
    && c.iterationMethod === 'picard-fixed-point-updated-axial-stiffness' && c.newtonRaphson === false);
  assert.deepEqual(c.criteria, {
    eU: 1e-6, eR: 1e-6, translationIncrement: 1e-6, rotationIncrement: 1e-6,
    forceResidual: 1e-6, momentResidual: 1e-6, stabilityTolerance: 1e-9,
    closureTolerance: 1e-7, maxIter: 30, includeTensionKg: true,
  });
  for (const key of ['translationIncrement', 'rotationIncrement', 'forceResidual', 'momentResidual']) {
    const norm = c.finalNorms[key];
    assert.ok(Number.isFinite(norm) && norm >= 0 && norm <= c.criteria[key], 'Invalid convergence norm ' + key);
  }
}

function verifyDirectWork(events) {
  const evaluations = events.filter(e => e.stage === 'direct-pdelta-stability');
  const iterations = events.filter(e => e.stage === 'direct-pdelta-iteration');
  // Reconstruct the scale bracket and the bisection probes for this fixture.
  const probes = [['reference', 0]];
  let high = 1;
  while (high < critical) { probes.push(['bracket', high]); high *= 2; }
  probes.push(['bracket', high]);
  let low = high / 2;
  while (high - low > 1e-6 * high) {
    const trial = (high + low) / 2;
    probes.push(['bisection', trial]);
    if (trial < critical) low = trial;
    else high = trial;
  }
  assert.deepEqual(evaluations.map(e => [e.phase, e.scale, e.evaluation]),
    probes.map(([phase, scale], i) => [phase, scale, i + 1]));
  assert.deepEqual(iterations.map(e => [e.step, e.stepCount, e.iteration]),
    [2, 3, 3, 3].flatMap((n, step) => Array.from({ length: n }, (_, i) => [step + 1, 4, i + 1])));
  for (const e of [...evaluations, ...iterations]) assert.equal(e.comboId, 'DW');
}

function verifyJob(events, id, cancelled) {
  const direct = id === 'M-DIRECT';
  const terminal = cancelled ? 'cancelled' : 'completed';
  const stages = [
    'queued', 'solve', 'elastic-plan-dispatched', 'elastic-input-received', 'contract-ready',
    'elastic-domain-prepared', 'combination-complete', 'recovery-envelope-design-audit',
    ...(direct ? ['direct-pdelta-domain', 'direct-pdelta-seed', 'direct-pdelta-stability',
      'direct-pdelta-iteration', 'direct-pdelta-recovered'] : []),
    'elastic-audit-complete', 'elastic-result-hash', 'complete', 'analysis-integrity',
    'analysis-result', 'analysis-projection',
  ];
  const body = events.slice(0, -1);
  const groups = body.map(e => e.stage).filter((s, i, all) => !i || s !== all[i - 1]);
  assert.deepEqual(groups, cancelled ? stages.slice(0, groups.length) : stages);
  assert.equal(events.at(-1).stage, cancelled ? 'cancelled' : 'results');
  for (const [i, e] of events.entries()) {
    assert.equal(e.caseId, id);
    assert.equal(e.event, i === 0 ? 'created' : i === 1 ? 'started' : i === body.length ? terminal : 'progress');
    assert.ok(Number.isFinite(e.value) && e.value >= (events[i - 1]?.value ?? 0) && e.value <= 1);
  }
  assert.equal(events[0].value, 0);
  assert.equal(events.at(-1).value, cancelled ? body.at(-1).value : 1);
  // This fixture has one combination. Apart from real probes, iterations and
  // byte-based checks, every stage occurs exactly once. Do not let repeated
  // stage notifications hide a gap in a submitted trace.
  const blocks = direct ? 12 : 5;
  const repeated = {
    'direct-pdelta-stability': 32, 'direct-pdelta-iteration': 11, 'elastic-result-hash': blocks,
    'analysis-integrity': blocks + 1, 'analysis-result': blocks + 1, 'analysis-projection': blocks + 1,
  };
  for (const stage of groups) {
    const count = body.filter(e => e.stage === stage).length;
    const expected = repeated[stage] ?? 1;
    if (cancelled && stage === groups.at(-1)) assert.ok(count <= expected);
    else assert.equal(count, expected, id + ' ' + stage);
  }
  if (direct && groups.includes('direct-pdelta-recovered')) verifyDirectWork(events);
  const hashes = events.filter(e => e.stage === 'elastic-result-hash');
  for (const [i, e] of hashes.entries()) {
    const delta = e.processedBytes - (hashes[i - 1]?.processedBytes ?? 0);
    assert.ok(bytes(e.processedBytes) && delta >= 2 * MiB && delta < 2 * MiB + 16384);
  }
}

function verifyWorker(row, first, second, cancelling) {
  const w = row.worker;
  assert.ok(ordered(w) && bytes(w[0].threadId) && w.every(e => e.threadId === w[0].threadId));
  assert.deepEqual(w.map(e => e.type), cancelling
    ? ['ACCEPTED', 'CANCEL_ACKNOWLEDGED', 'CANCELLED', 'ACCEPTED', 'RESULT', 'DISPOSED', 'EXIT']
    : ['ACCEPTED', 'RESULT', 'ACCEPTED', 'RESULT', 'DISPOSED', 'EXIT']);
  const start = cancelling ? 3 : 2;
  assert.match(w[0].runId, /^analysis-\d+-1$/);
  assert.match(w[start].runId, /^analysis-\d+-2$/);
  for (const [i, e] of w.slice(0, -2).entries()) {
    assert.equal(e.runId, w[i < start ? 0 : start].runId);
    if (e.type === 'RESULT') assert.ok(e.target === 'cpu' && e.precision === 'f64' && e.balanced === true && e.fallbackUsed === false);
  }
  for (const [i, job] of [[0, first], [start, second]]) {
    const at = stage => job.find(e => e.stage === stage).elapsedMs;
    assert.ok(at('elastic-plan-dispatched') <= w[i].elapsedMs && w[i].elapsedMs <= at('elastic-input-received'));
    if (w[i + 1].type === 'RESULT') {
      assert.ok(at('complete') <= w[i + 1].elapsedMs && w[i + 1].elapsedMs <= at('analysis-integrity'));
    }
  }
  assert.ok(w.at(-2).elapsedMs >= second.at(-1).elapsedMs);
  assert.equal(w.at(-2).activeRunCancelled, false);
  assert.equal(w.at(-2).runId, null);
  assert.deepEqual(w.slice(0, -1).map(e => e.requestId), cancelling
    ? ['request-1', 'cancel-2', 'request-1', 'request-3', 'request-3', 'dispose-4']
    : ['request-1', 'request-1', 'request-2', 'request-2', 'dispose-3']);
  assert.equal(w.at(-1).code, 0);
}

function verifyCancellation(row, first, second, target, limits) {
  assert.equal(row.targetStage, target);
  const observed = first.find(e => e.stage === target);
  assert.ok(observed && observed.elapsedMs <= row.observedMs && row.sentMs - row.observedMs >= 100);
  assert.ok(!first.some(e => e.stage === 'complete'));
  assert.deepEqual(row.before, { status: 'running', stage: first.at(-2).stage });
  assert.ok(first.at(-2).elapsedMs <= row.sentMs && first.at(-1).elapsedMs >= row.sentMs);
  assert.ok(row.ack === 'cancelled' && row.terminal === 'cancelled' && row.resultAvailable === false
    && row.published === false && row.publishedAfterRecovery === false && row.recovery === 'completed');
  assert.ok(duration(row.ackMs) && row.ackMs <= limits.ackMs && first.at(-1).elapsedMs <= row.sentMs + row.ackMs);
  const [, ack, stop] = row.worker;
  assert.equal(ack.accepted, true);
  assert.equal(stop.discardedUncommitted, true);
  assert.equal(row.workerAckMs, ack.elapsedMs - row.sentMs);
  assert.equal(row.workerStoppedMs, stop.elapsedMs - row.sentMs);
  assert.ok(row.workerAckMs >= 0 && row.workerAckMs <= limits.ackMs);
  assert.ok(duration(row.settleMs) && row.settleMs >= Math.max(row.ackMs, row.workerStoppedMs)
    && row.settleMs <= limits.settleMs && row.sentMs + row.settleMs <= second[0].elapsedMs);
  verifyResult(row.recoveredResult, 'M-FIRST');
}

function verifyCycle(row, index, limits) {
  assert.equal(row.index, index);
  assert.equal(row.warmup, index < 3);
  assert.equal(row.steps.length, 2);
  row.steps.forEach((step, i) => verifyResult(step, cases[i]));
  assert.equal(row.resultBytes, row.steps[0].resultBytes + row.steps[1].resultBytes);
  assert.ok(duration(row.planMs) && row.planMs <= limits.planMs && row.planMs <= row.progress[0].elapsedMs);
  assert.ok(duration(row.elapsedMs) && row.elapsedMs >= row.progress.at(-1).elapsedMs
    && row.elapsedMs <= row.worker.at(-1).elapsedMs);
  const points = [{ stage: 'plan', elapsedMs: 0 }, ...row.progress.filter(e => e.event !== 'created'),
    { stage: 'returned', elapsedMs: row.elapsedMs }];
  let slowest;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1], next = points[i];
    const gapMs = next.elapsedMs - prev.elapsedMs;
    if (!slowest || gapMs > slowest.gapMs) {
      slowest = { gapMs, from: prev.stage, to: next.stage };
      if (next.caseId) slowest.caseId = next.caseId;
    }
  }
  assert.ok(slowest.gapMs <= limits.progressMs, 'Progress gap exceeds one second');
  assert.deepEqual(row.slowest, slowest);
  assert.equal(row.maxProgressGapMs, slowest.gapMs);
}

export function verifyMediumNode(report) {
  verifyIdentity(report);
  const { cycles, cancellations: stops, limits } = report;
  assert.equal(cycles.length, 8);
  assert.equal(stops.length, cancellations.length);
  const all = [...cycles, ...stops];
  const workers = new Set();
  let accountedMs = 0;
  for (const [i, row] of all.entries()) {
    const cancelling = i >= cycles.length;
    const split = row.progress.findIndex(e => e.caseId === cases[cancelling ? 0 : 1]);
    assert.ok(split > 0 && ordered(row.progress));
    const first = row.progress.slice(0, split), second = row.progress.slice(split);
    verifyJob(first, cases[cancelling ? 1 : 0], cancelling);
    verifyJob(second, cases[cancelling ? 0 : 1], false);
    verifyWorker(row, first, second, cancelling);
    workers.add(row.worker[0].threadId);
    assert.ok(duration(row.inspectionStartedMs) && row.inspectionStartedMs >= row.worker.at(-1).elapsedMs);
    assert.ok(duration(row.inspectionFinishedMs) && row.inspectionFinishedMs > row.inspectionStartedMs);
    assert.ok(bytes(row.preInspectionRSSBytes) && row.preInspectionRSSBytes <= row.maxRSSBytes
      && row.preInspectionRSSBytes >= (all[i - 1]?.maxRSSBytes ?? 0));
    accountedMs += row.inspectionFinishedMs;
    if (cancelling) verifyCancellation(row, first, second, cancellations[i - cycles.length], limits);
    else verifyCycle(row, i, limits);
    const ledger = row.ledger;
    const owners = Object.values(ledger.owners);
    assert.ok(bytes(ledger.totalBytes) && owners.every(bytes));
    assert.equal(owners.reduce((sum, n) => sum + n, 0), ledger.totalBytes);
    assert.ok(bytes(ledger.maxBytes) && bytes(ledger.peakBytes) && ledger.totalBytes <= ledger.peakBytes
      && ledger.peakBytes <= Math.min(ledger.maxBytes, limits.managedBytes));
    assert.deepEqual(ledger.quarantinedOwners, {});
    assert.ok(duration(row.disposeMs));
    assert.equal(row.disposeUsedBytes, 0);
    assert.ok(bytes(row.maxRSSBytes) && row.maxRSSBytes <= limits.maxRSSBytes
      && row.maxRSSBytes >= (all[i - 1]?.maxRSSBytes ?? 0));
  }
  assert.equal(workers.size, all.length);
  assert.ok(Date.parse(report.finishedAt) - Date.parse(report.startedAt) >= accountedMs);
  const measured = cycles.slice(3).map(row => row.elapsedMs).sort((a, b) => a - b);
  assert.deepEqual(report.summary, {
    warmupCycles: 3, measuredCycles: 5, medianMs: measured[2], p95Ms: measured[4],
    maxProgressGapMs: Math.max(...cycles.map(row => row.maxProgressGapMs)),
    maxPlanMs: Math.max(...cycles.map(row => row.planMs)),
    peakManagedBytes: Math.max(...all.map(row => row.ledger.peakBytes)),
    maxRSSBytes: Math.max(...all.map(row => row.maxRSSBytes)),
    peakResultBytes: Math.max(...cycles.map(row => row.resultBytes)), disposeUsedBytes: 0,
  });
  assert.deepEqual(report.checks, Object.fromEntries(checks.map(key => [key, true])));
  assert.ok(report.ok === true && report.qualified === true);
  return true;
}
