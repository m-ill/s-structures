import { balanced, matchProfile } from './medium-browser-reference.mjs';

const MiB = 1024 ** 2;
const schema = 'p21-medium-browser-v2';
const stages = ['contract-ready', 'recovery-envelope-design-audit', 'elastic-result-hash'];
const cases = ['M-FIRST', 'M-DIRECT'];
const limits = {
  managedBytes: 256 * MiB, workerAdmissionBytes: 512 * MiB,
  viewBytes: 16 * MiB, viewEntries: 32, peakBytes: 1536 * MiB, freeFraction: 0.6,
  frameP95Ms: 100, displayP95Ms: 500, progressGapMs: 1000, ackMs: 2000, settleMs: 5000,
  growthFraction: 0.1, growthFloorBytes: 16 * MiB, slopeBytesPerCycle: 32768,
};

export function protocol(mode = 'standard') {
  if (!['standard', 'long', 'smoke', 'diagnostic'].includes(mode)) throw Error('Unknown M protocol');
  const diagnostic = ['smoke', 'diagnostic'].includes(mode);
  return {
    schema, mode, diagnostic, limits, stages, cases: mode === 'smoke' ? ['M-FIRST'] : cases,
    warmup: diagnostic ? 0 : mode === 'long' ? 10 : 3, measured: diagnostic ? 1 : mode === 'long' ? 30 : 10,
    processSampleMs: 200, heapSampleMs: 500, cancelDelayMs: 100,
    basis: [
      'docs/archive/phase21/MEMORY_MANAGEMENT.md',
      'verification/specs/phase21/resource-budgets.json',
      'tests/browser/p21-medium.html', 'tests/browser/p21-active-cancel.html',
    ],
    scope: 'Phase 21 M fixed fixture only. The generic product classifier calls 750 full DOF S.',
    schedule: 'Fresh browser, one visible document, fresh bridge each cycle, CPU f64. Three cancellation stages follow the repeats.',
    progress: 'Service subscriber timestamps from plan start through both jobs to workflow return. Warmups reported separately.',
    cancellation: 'After 100 ms, verify both public and actual Worker acknowledgements and terminal events. Recover on the same Worker.',
    display: 'Warm getResultPostprocessing public full clone, 260 member rows in harness DOM and two requestAnimationFrame callbacks.',
    frames: 'rAF callback wall intervals through solve and display. Nearest-rank p95 per measured cycle and each cancellation/recovery.',
    memory: 'Natural samples exclude forced collections. At rest, collectGarbage then getHeapUsage on the renderer and every live Worker separately. Require all Workers detached and destroyed after dispose.',
    trend: 'M browser extension of Node retained limits. First and last five means and OLS slope of forced-GC aggregate usedSize across measured cycles, separately live and disposed.',
    peak: 'Windows sampled total working sets and summed renderer high-water marks each bounded by min(1.5 GiB, 60% of minimum observed free memory). Shared pages can be counted twice. Never add these to V8 or ledger.',
    parity: 'elasticPhysicalParityHash excludes prior analysisCases[].lastRun.{at,resultKey,resultRef} only. Independent c66c08e9 and 8958c0d3 calibrations compare like M-FIRST profiles. Displacements, station coordinates and all six forces must match exactly, reactions within 1e-12. Cycles and recoveries require the pinned 8958c0d3 hashes.',
  };
}

export function percentile95(values) {
  if (!values.length || values.some(v => !Number.isFinite(v) || v < 0)) return null;
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
}

export function trend(values) {
  if (values.length < 10 || !values.every(v => Number.isSafeInteger(v) && v > 0)) return { ok: false };
  const mean = data => data.reduce((sum, v) => sum + v, 0) / data.length;
  const first = mean(values.slice(0, 5)), last = mean(values.slice(-5));
  const meanX = (values.length - 1) / 2;
  const slope = values.reduce((sum, v, i) => sum + (i - meanX) * v, 0) /
    values.reduce((sum, v, i) => sum + (i - meanX) ** 2, 0);
  const increaseLimit = Math.max(first * limits.growthFraction, limits.growthFloorBytes);
  return {
    first, last, increase: last - first, increaseLimit, slopeBytesPerCycle: slope,
    ok: last - first <= increaseLimit && slope <= limits.slopeBytesPerCycle,
  };
}

const exact = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const matchingIds = (a, b) => new Set(a).size === a.length && exact([...a].sort(), [...b].sort());
const bounded = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;
const everyCheck = checks => Object.values(checks).every(v => v === true);
const max = values => values.length && values.every(Number.isFinite) ? Math.max(...values) : null;

export function progress(events, expected, terminal, window) {
  const observed = events.filter(e => e.event !== 'created');
  const jobs = [...new Set(observed.map(e => e.job))];
  let worst = null;
  let ok = exact(observed.filter(e => e.event === 'started').map(e => e.caseId), expected) &&
    jobs.length === expected.length;
  for (const [index, job] of jobs.entries()) {
    const rows = observed.filter(e => e.job === job);
    ok &&= Boolean(job) && rows[0].event === 'started' && rows.at(-1).event === terminal &&
      rows.length >= 3 && rows.slice(1, -1).every(e => e.event === 'progress') &&
      rows.every(e => e.caseId === expected[index] && e.target === 'cpu' && Number.isFinite(e.at));
    if (terminal === 'completed') {
      ok &&= rows.some(e => e.stage === 'contract-ready') && rows.some(e => e.stage === 'complete') &&
        rows.every((e, i) => e.progress >= (rows[i - 1]?.progress ?? 0) && e.progress <= 1);
    }
  }
  const sequence = window ? [
    { at: window.started, stage: 'plan' }, ...observed,
    { at: window.started + window.elapsedMs, stage: 'returned', event: 'returned' },
  ] : observed;
  for (let i = 1; i < sequence.length; i++) {
    const from = sequence[i - 1], to = sequence[i], ms = to.at - from.at;
    ok &&= Number.isFinite(ms) && ms >= 0;
    if (!worst || ms > worst.ms) {
      worst = { caseId: to.caseId ?? from.caseId, from: from.stage, to: to.stage, event: to.event, ms };
    }
  }
  return { ok: ok && Boolean(worst), worst };
}

export function completeSnapshot(snapshot, workerIds) {
  for (const inventory of [snapshot.before, snapshot.after]) {
    if (!matchingIds(workerIds, inventory.targetIds) || !matchingIds(workerIds, inventory.sessionIds) ||
        inventory.playwrightCount !== workerIds.length) return false;
  }
  for (const { isolates, aggregate } of [snapshot.natural, snapshot.forced]) {
    if (isolates.length !== workerIds.length + 1 || isolates[0].type !== 'page' ||
        !matchingIds(workerIds, isolates.slice(1).map(r => r.targetId)) ||
        isolates.some(r => !r.isolateId) || new Set(isolates.map(r => r.isolateId)).size !== isolates.length) return false;
    for (const field of ['usedSize', 'totalSize', 'backingStorageSize', 'embedderHeapUsedSize']) {
      if (!isolates.every(r => Number.isFinite(r.heap[field]) && r.heap[field] >= 0) ||
          isolates.reduce((sum, r) => sum + r.heap[field], 0) !== aggregate[field]) return false;
    }
  }
  return snapshot.natural.isolates.every((r, i) => r.isolateId === snapshot.forced.isolates[i].isolateId &&
    r.targetId === snapshot.forced.isolates[i].targetId);
}

function validStep(step) {
  const route = step.route;
  return step.ok === true && step.current && step.static && step.audit === true && step.complete &&
    step.reducedDofCount === 462 && step.status === 'ok' &&
    (step.caseId !== 'M-DIRECT' || (step.stable && step.recovery && step.convergence?.converged &&
      step.convergence.completedLoadSteps === 4 && step.convergence.iterationCount === 11 &&
      step.criticalLoadFactor === 673.231689453125)) &&
    step.method === (step.caseId === 'M-FIRST' ? 'off' : 'direct') && exact(step.combos, ['DW']) &&
    route?.requestedTarget === 'cpu' && route.executedTarget === 'cpu' && route.precision === 'f64' &&
    route.fallbackUsed === false && /^[a-f0-9]{64}$/.test(step.parityHash);
}

function workerResults(messages, count) {
  const results = messages.filter(m => m.type === 'RESULT');
  return results.length === count && new Set(results.map(m => m.runId)).size === count &&
    messages.length === 2 * count && results.every((m, index) =>
      messages[index * 2].type === 'ACCEPTED' && messages[index * 2].runId === m.runId &&
      m.target === 'cpu' && m.precision === 'f64' && m.balanced === true && m.fallback === false);
}

function idle(cache) {
  return cache.pending === 0 && cache.activeWork === 0 && cache.cancellationPending === 0;
}

export function summarizeCycle(row, settings, reference) {
  const { run, cancelled, recovery, workers, live, release, disposed, natural } = row;
  const runs = run ? [run] : [cancelled, recovery];
  const paths = run ? [progress(run.events, settings.cases, 'completed', run)] : [
    progress(cancelled.events, ['M-DIRECT'], 'cancelled'),
    progress(recovery.events, ['M-FIRST'], 'completed'),
  ];
  const worst = paths.map(p => p.worst).filter(Boolean).sort((a, b) => b.ms - a.ms)[0];
  const frames = runs.map(r => percentile95(r.frames.intervals));
  const liveIds = live.before.targetIds;
  const survivingIds = row.settled?.before.targetIds ?? liveIds;
  const activeWorkerIds = workers.map(w => w.targetId);
  const activePeak = max([...runs.map(r => r.ledger.peakBytes), release.ledger.peakBytes]);
  const checks = {
    workers: liveIds.length > 0 && matchingIds(liveIds, activeWorkerIds) && matchingIds(liveIds, survivingIds) &&
      workers.every(w => w.discovered && w.destroyed && w.detachedAtMs > w.attachedAtMs &&
        w.type === 'worker' && w.url.endsWith('/analysisWorker.js') && w.isolateId &&
        w.initialHeap?.usedSize > 0 && w.forcedGcCount === (run ? 1 : 2)),
    forcedGc: completeSnapshot(live, liveIds) && completeSnapshot(disposed, []) &&
      (run ? true : completeSnapshot(row.settled, survivingIds)),
    samples: natural.length === runs.length && natural.every(s => s.samples > 0 && s.errors.length === 0),
    wasm: balanced(row.factors),
    managed: activePeak > 0 && bounded(activePeak, limits.managedBytes),
    disposed: release.ledger.totalBytes === 0 && Object.keys(release.ledger.owners).length === 0 &&
      Object.keys(release.ledger.quarantinedOwners).length === 0 && release.published.length === 0 &&
      release.cache.entries === 0 && release.cache.bytes === 0 && idle(release.cache),
    events: paths.every(p => p.ok),
    visible: runs.every(r => r.frames.visible && r.frames.intervals.length > 0),
  };
  const result = {
    label: row.label, warmup: row.warmup, framesP95Ms: max(frames), worstGap: worst,
    maxFrameMs: max(runs.map(r => max(r.frames.intervals))),
    activePeakBytes: activePeak, disposeMs: release.elapsedMs, awaitDetachmentMs: release.awaitDetachmentMs,
    workerIds: activeWorkerIds,
    preGcPeakBytes: max([live.natural.aggregate.usedSize, disposed.natural.aggregate.usedSize,
      ...natural.map(s => s.peakUsedBytes), ...(row.settled ? [row.settled.natural.aggregate.usedSize] : [])]),
    live: live.forced.aggregate, disposed: disposed.forced.aggregate,
    firstProfile: matchProfile(run ? run.steps[0] : recovery.step, reference),
    wasmFactorCount: row.factors?.createdCount,
    checks,
  };
  if (!row.warmup) {
    checks.progress = bounded(worst?.ms, limits.progressGapMs);
    checks.frames = frames.every(value => bounded(value, limits.frameP95Ms));
  }
  if (run) {
    const { prepared, steps } = run, { cache } = prepared;
    checks.reference = result.firstProfile === 'cold' &&
      (steps.length === 1 || steps[1].parityHash === reference.direct.parityHash);
    checks.workerResults = workerResults(run.messages, steps.length);
    checks.static = exact(steps.map(r => r.caseId), settings.cases) && steps.every(s => s.stepOk && validStep(s));
    checks.prepared = prepared.visible && prepared.rows === 260 && prepared.stations === 260 * 21 &&
      cache.entries > 0 && cache.entries <= limits.viewEntries && cache.bytes > 0 &&
      cache.bytes <= limits.viewBytes && idle(cache);
    result.parityHashes = Object.fromEntries(steps.map(s => [s.caseId, s.parityHash]));
    result.elapsedMs = run.elapsedMs;
    result.planMs = run.planMs;
    result.displayMs = prepared.displayMs;
    result.cloneMs = prepared.cloneMs;
    result.prepareMs = prepared.prepareMs;
  } else {
    const { targetStage, ackMs, settleMs, delayMs } = cancelled;
    const [accepted, ack, stopped] = cancelled.messages;
    const workerAckMs = ack?.type === 'CANCEL_ACKNOWLEDGED' ? ack.at - cancelled.sent : null;
    const workerStoppedMs = stopped?.type === 'CANCELLED' ? stopped.at - cancelled.sent : null;
    checks.reference = result.firstProfile === (row.factors?.createdCount > 0 ? 'warm' : 'cold');
    checks.workerCancel = accepted?.type === 'ACCEPTED' && cancelled.messages.length === 3 &&
      ack?.accepted === true && stopped?.discardedUncommitted === true &&
      accepted.runId === ack.runId && ack.runId === stopped.runId &&
      bounded(workerAckMs, limits.ackMs) && bounded(workerStoppedMs, limits.settleMs) &&
      workerStoppedMs >= workerAckMs && workerStoppedMs <= settleMs;
    checks.workerResults = workerResults(recovery.messages, 1) &&
      recovery.messages[0].runId !== accepted?.runId;
    checks.active = cancelled.before.status === 'running' && delayMs >= settings.cancelDelayMs &&
      cancelled.events.some(e => e.event === 'progress' && e.stage === targetStage && e.at <= cancelled.sent);
    checks.cancel = cancelled.ack === 'cancelled' && bounded(ackMs, limits.ackMs) &&
      cancelled.terminal === 'cancelled' && bounded(settleMs, limits.settleMs) &&
      cancelled.resultAvailable === false && cancelled.published === false;
    checks.recovery = recovery.terminal === 'completed' && recovery.cancelledPublished === false &&
      recovery.step.caseId === 'M-FIRST' && validStep(recovery.step);
    Object.assign(result, {
      targetStage, delayMs, ackMs, settleMs, workerAckMs, workerStoppedMs, stageAtCancel: cancelled.before.stage,
      mode: checks.workers && checks.workerCancel ? 'cooperative-worker-reused' : 'replacement-or-unconfirmed',
      recoveryHash: recovery.step.parityHash,
    });
  }
  return { ...result, ok: everyCheck(checks) };
}

export function summarizeReport(evidence) {
  const { protocol: settings, environment, coverage, cycles, cancellations, processes, errors } = evidence;
  const { fixture, visibility, staticContract } = environment.page;
  const measured = cycles.filter(r => !r.warmup);
  const warmups = cycles.filter(r => r.warmup);
  const timed = [...measured, ...cancellations];
  const all = [...cycles, ...cancellations];
  const workerIds = all.flatMap(r => r.workerIds);
  const live = trend(measured.map(r => r.live.usedSize));
  const disposed = trend(measured.map(r => r.disposed.usedSize));
  const displayP95Ms = percentile95(measured.map(r => r.displayMs));
  const peakLimitBytes = Math.min(limits.peakBytes, processes.minFreeBytes * limits.freeFraction);
  const parityHashes = cycles[0]?.parityHashes;
  const metrics = {
    warmupCycles: warmups.length, measuredCycles: measured.length, workerCount: workerIds.length,
    maxProgressGapMs: max(timed.map(r => r.worstGap?.ms)),
    warmupMaxProgressGapMs: max(warmups.map(r => r.worstGap?.ms)),
    worstFrameP95Ms: max(timed.map(r => r.framesP95Ms)),
    maxFrameMs: max(timed.map(r => r.maxFrameMs)),
    preparationP95Ms: percentile95(measured.map(r => r.prepareMs)),
    cloneP95Ms: percentile95(measured.map(r => r.cloneMs)),
    displayP95Ms, maxAckMs: max(cancellations.map(r => r.ackMs)),
    maxWorkerAckMs: max(cancellations.map(r => r.workerAckMs)),
    maxWorkerStoppedMs: max(cancellations.map(r => r.workerStoppedMs)),
    workflowP95Ms: percentile95(measured.map(r => r.elapsedMs)),
    maxSettleMs: max(cancellations.map(r => r.settleMs)),
    peakManagedBytes: max(all.map(r => r.activePeakBytes)), peakLimitBytes,
    peakWorkingSetBytes: processes.peakWorkingSetBytes, rendererHighWaterBytes: processes.rendererHighWaterBytes,
    preGcSampledPeakUsedBytes: max(all.map(r => r.preGcPeakBytes)),
    forcedGcRetained: { live, disposed }, parityHashes,
  };
  const checks = {
    complete: !settings.diagnostic && !evidence.source.workingTree &&
      warmups.length === settings.warmup && measured.length === settings.measured &&
      cycles.every((r, i) => r.warmup === (i < settings.warmup)) && errors.length === 0 &&
      evidence.source.missing.length === 0,
    fixedM: staticContract && visibility === 'visible' && fixture.nodes === 125 && fixture.members === 260 &&
      fixture.fullDof === 750 && fixture.diaphragms === 4 && fixture.loads === 200 && exact(fixture.combos, ['DW']),
    admission: exact(fixture.admissionBytes, [135000000, 135000000]) &&
      fixture.admissionBytes.every(v => bounded(v, limits.workerAdmissionBytes)),
    coverage: matchingIds(workerIds, coverage.attached) && matchingIds(workerIds, coverage.observed) &&
      matchingIds(workerIds, coverage.destroyed) && coverage.active === 0 && coverage.pending === 0 &&
      coverage.errors.length === 0 && completeSnapshot(evidence.startup, []),
    cycles: measured.length > 0 && cycles.every(r => r.ok),
    cancellations: exact(cancellations.map(r => r.targetStage), stages) && cancellations.every(r => r.ok),
    parity: cases.every(id => parityHashes?.[id] && cycles.every(c => c.parityHashes[id] === parityHashes[id])),
    reference: evidence.reference.valid && evidence.reference.channel === environment.channel &&
      evidence.reference.version === environment.browserVersion &&
      evidence.reference.fixtureSha256 === evidence.fixtureSha256 && all.every(row => row.checks.reference),
    naturalPeak: processes.samples > 0 && processes.errors.length === 0 && processes.browserPids.length === 1 &&
      processes.minFreeBytes > 0 && processes.peakWorkingSetBytes > 0 && processes.rendererHighWaterBytes > 0 &&
      bounded(processes.peakWorkingSetBytes, peakLimitBytes) && bounded(processes.rendererHighWaterBytes, peakLimitBytes),
    preparedDisplay: bounded(displayP95Ms, limits.displayP95Ms),
    postGcLive: live.ok, postGcDisposed: disposed.ok,
  };
  return { metrics, checks, ok: everyCheck(checks) };
}
