// node tools/p21/medium-node.mjs <new evidence.json> [--diagnostic | --baseline]
// Default: immutable HEAD, 3 warmups + 5 measured pairs, then real cancellations.
// --baseline: immutable pre-change commit once. --diagnostic: working tree once.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import os from 'node:os';
import { nodeSource, originalCommit, referenceCommit, sha256 } from './medium-node-source.mjs';
import { caseIds, createMeasurement, omittedTimings } from './medium-node-workflow.mjs';

const [output, modeArg, ...extra] = process.argv.slice(2);
if (!output || existsSync(output)) throw Error('NEW_OUTPUT_REQUIRED');
if (extra.length || ![undefined, '--diagnostic', '--baseline'].includes(modeArg)) throw Error('UNKNOWN_MEASUREMENT_MODE');
const mode = modeArg?.slice(2) || 'qualification';
const warmupCycles = mode === 'qualification' ? 3 : 0;
const measuredCycles = mode === 'qualification' ? 5 : 1;
const cancelStages = ['contract-ready', 'recovery-envelope-design-audit', 'elastic-result-hash'];
const GiB = 1024 ** 3;
const limits = {
  progressMs: 1000, ackMs: 2000, settleMs: 5000, planMs: 5000,
  managedBytes: 256 * 1024 ** 2, workerBytes: 512 * 1024 ** 2,
  maxRSSBytes: Math.floor(Math.min(1.5 * GiB, os.freemem() * 0.60)),
};
const reference = {
  candidate: mode === 'baseline' ? originalCommit : referenceCommit,
  omitted: { priorRun: ['model.analysisCases[*].lastRun.{at,resultKey,resultRef}'], timings: omittedTimings },
  payloadSha256: mode !== 'baseline' ? {
    'M-FIRST': '94f1763110ee5953e9c0289fc6c7dfcb1567884cab91fa1f67834cc1de532947',
    'M-DIRECT': 'a173a19eb1830e729da6d36bd13c9620143633cb97fe8fdc58706661917192bd',
  } : {
    'M-FIRST': '9648dc99a523866ea49d7d3cea1413e209ccf78aea236618980f20268792d25b',
    'M-DIRECT': '7765d1057772075732f8dfbd88437539165c6a841167fab44a12d91fb0017188',
  },
};

function timing(row) {
  const progress = row.progress.filter(p => p.event !== 'created');
  const boundaries = [{ elapsedMs: 0, stage: 'plan' }, ...progress, { elapsedMs: row.elapsedMs, stage: 'returned' }];
  const gaps = boundaries.slice(1).map((p, index) => ({
    gapMs: p.elapsedMs - boundaries[index].elapsedMs,
    from: boundaries[index].stage, to: p.stage, caseId: p.caseId,
  }));
  const slowest = gaps.reduce((a, b) => b.gapMs > a.gapMs ? b : a);
  return { maxProgressGapMs: slowest.gapMs, slowest };
}

function progressValid(row) {
  return caseIds.every(id => {
    const events = row.progress.filter(event => event.caseId === id && event.event !== 'created');
    return events[0]?.event === 'started' && events.at(-1)?.event === 'completed'
      && events.some(e => e.stage === 'contract-ready') && events.some(e => e.stage === 'complete')
      && events.every((event, index) => event.value >= (events[index - 1]?.value ?? 0) && event.value <= 1);
  });
}

function validResult(step, index) {
  const route = step.route;
  return step.caseId === caseIds[index] && step.ok && step.status === 'ok' && step.audit === true
    && step.static && step.complete && step.combos.length === 1 && step.combos[0] === 'DW'
    && route?.executedTarget === 'cpu' && route.precision === 'f64' && route.fallbackUsed === false
    && (index === 0 ? step.method === 'off'
      : step.method === 'direct' && step.stable && step.recovery && step.convergence?.converged
        && step.convergence.completedLoadSteps === 4 && step.convergence.iterationCount === 11
        && step.criticalLoadFactor === 673.231689453125);
}

function cancellationValid(row) {
  const ack = row.worker.find(e => e.type === 'CANCEL_ACKNOWLEDGED');
  const stop = row.worker.find(e => e.type === 'CANCELLED');
  return row.sentMs - row.observedMs >= 100
    && row.before.status === 'running' && row.ack === 'cancelled' && row.terminal === 'cancelled'
    && row.ackMs <= limits.ackMs && row.settleMs <= limits.settleMs
    && ack?.accepted === true && stop?.discardedUncommitted === true && ack.runId === stop.runId
    && row.workerAckMs >= 0 && row.workerAckMs <= limits.ackMs
    && row.workerStoppedMs >= row.workerAckMs && row.workerStoppedMs <= limits.settleMs
    && !row.worker.some(e => e.type === 'RESULT' && e.runId === stop.runId)
    && row.resultAvailable === false && !row.published && !row.publishedAfterRecovery
    && row.recovery === 'completed' && validResult(row.recoveredResult, 0);
}

function summarize(report) {
  const { cycles, cancellations } = report;
  const measured = cycles.filter(row => !row.warmup);
  const rows = [...cycles, ...cancellations];
  const sorted = measured.map(row => row.elapsedMs).sort((a, b) => a - b);
  const peak = array => Math.max(...array);
  report.summary = {
    warmupCycles, measuredCycles,
    medianMs: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    maxProgressGapMs: peak(cycles.map(row => row.maxProgressGapMs)),
    maxPlanMs: peak(cycles.map(row => row.planMs)),
    peakManagedBytes: peak(rows.map(row => row.ledger.peakBytes)),
    maxRSSBytes: peak(rows.map(row => row.maxRSSBytes)),
    peakResultBytes: peak(cycles.map(row => row.resultBytes)),
    disposeUsedBytes: peak(rows.map(row => row.disposeUsedBytes)),
  };
  const summary = report.summary;
  report.checks = {
    fixedNode: process.versions.node === '24.16.0',
    fixture: report.fixture.nodes === 125 && report.fixture.fullDofs === 750
      && report.fixture.members === 260 && report.fixture.diaphragms === 4,
    sampleCount: cycles.length === warmupCycles + measuredCycles && measured.length === measuredCycles,
    results: cycles.every(row => row.steps.length === 2 && row.steps.every(validResult)),
    baselineParity: cycles.every(row => row.steps.every(step => step.payloadSha256 === reference.payloadSha256[step.caseId]))
      && report.cancellations.every(row => row.recoveredResult?.payloadSha256 === reference.payloadSha256['M-FIRST']),
    deterministic: cycles.every(row => row.steps.every((step, i) => step.parityHash === cycles[0].steps[i].parityHash)),
    nativeWorker: cycles.every(row => {
      const results = row.worker.filter(e => e.type === 'RESULT');
      return results.length === 2 && results.every(e => e.target === 'cpu' && e.precision === 'f64'
        && e.fallbackUsed === false && e.balanced === true);
    }),
    completeProgress: cycles.every(progressValid),
    progressGap: summary.maxProgressGapMs <= limits.progressMs,
    plan: summary.maxPlanMs <= limits.planMs,
    managedBudget: summary.peakManagedBytes <= limits.managedBytes,
    workerAdmission: report.fixture.estimatedWorkerBytes <= limits.workerBytes,
    rss: summary.maxRSSBytes <= limits.maxRSSBytes && rows.every((row, i) =>
      row.preInspectionRSSBytes >= (rows[i - 1]?.maxRSSBytes ?? 1)
      && row.preInspectionRSSBytes <= row.maxRSSBytes
      && row.inspectionStartedMs >= row.worker.at(-1)?.elapsedMs
      && row.inspectionFinishedMs > row.inspectionStartedMs),
    disposal: rows.every(row => row.disposeUsedBytes === 0 && row.worker.at(-1)?.type === 'EXIT'
      && (mode === 'baseline' || (row.worker.at(-2)?.type === 'DISPOSED'
        && row.worker.at(-2).activeRunCancelled === false && row.worker.at(-1).code === 0))),
  };
  if (mode !== 'baseline') Object.assign(report.checks, {
    realWork: cycles.every(row => {
      const evidence = row.progress.filter(e => e.stage === 'direct-pdelta-stability');
      const iterations = row.progress.filter(e => e.stage === 'direct-pdelta-iteration');
      return evidence.length > 0 && evidence.every((e, i) => e.evaluation === i + 1 && Number.isFinite(e.scale))
        && evidence.some(e => e.phase === 'bisection') && iterations.length === row.steps[1].convergence.iterationCount;
    }),
    cancellation: cancellations.length === cancelStages.length && cancellations.every(cancellationValid),
  });
  report.ok = Object.values(report.checks).every(Boolean);
  report.qualified = mode === 'qualification' && report.ok;
}

mkdirSync(dirname(output), { recursive: true });
const report = {
  schema: 'p21-medium-node-v2', mode, startedAt: new Date().toISOString(), reference, limits,
  environment: {
    node: process.versions.node, v8: process.versions.v8, platform: process.platform, arch: process.arch,
    osVersion: os.release(), cpu: os.cpus()[0]?.model, processors: os.cpus().length,
    totalMemoryBytes: os.totalmem(), freeMemoryBytes: os.freemem(), flags: process.execArgv,
  },
  protocol: {
    workflow: caseIds, warmupCycles, measuredCycles, cancellationDelayMs: 100,
    timing: 'Monotonic plan start to workflow return, including both public job start and completion events. Read published entries, dispose the Worker, then verify both hashes outside the timing window.',
    rss: 'Process high-water mark including native Workers, verification and prior cycles. No browser heap inference.',
  },
  toolSha256: Object.fromEntries(['medium-node.mjs', 'medium-node-source.mjs', 'medium-node-workflow.mjs'].map(
    path => [path, sha256(readFileSync(new URL(path, import.meta.url)))])),
  cycles: [], cancellations: [],
};
let source;
try {
  source = nodeSource(mode);
  Object.assign(report, source.identity);
  const measurement = await createMeasurement(source.base);
  report.fixture = measurement.fixture;
  report.backend = measurement.backend;
  for (let index = 0; index < warmupCycles + measuredCycles; index++) {
    const row = await measurement.cycle(index, index < warmupCycles);
    report.cycles.push(Object.assign(row, timing(row)));
    console.log('M cycle', index, 'elapsed ms', row.elapsedMs, 'largest gap ms', row.maxProgressGapMs);
  }
  if (mode !== 'baseline') for (const stage of cancelStages) {
    const row = await measurement.cancel(stage);
    report.cancellations.push(row);
    console.log('M cancellation', stage, 'worker stopped ms', row.workerStoppedMs);
  }
  summarize(report);
} catch (error) {
  report.ok = report.qualified = false;
  report.error = { code: error.code, message: error.message };
} finally {
  source?.cleanup();
  report.finishedAt = new Date().toISOString();
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify({ ok: report.ok, checks: report.checks, summary: report.summary, error: report.error }));
if (!report.ok) process.exitCode = 1;
