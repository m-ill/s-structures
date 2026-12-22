import { writeSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { setTimeout as delay } from 'node:timers/promises';
import { sha256 } from './medium-node-source.mjs';

export const caseIds = ['M-FIRST', 'M-DIRECT'];
export const omittedTimings = ['durationMs', 'totalFactorizationMs', 'totalSolveMs', 'solveMs', 'totalMs'];

// A native crash can skip JS cleanup. Write one small line straight to the
// controller's stderr file. Never inspect, stringify or retain a result here.
// traceMs starts just before fixture setup, independent of the measured clock.
function beginTrace(scope) {
  const origin = performance.now();
  const seen = new Set();
  let activeCase;
  function mark(event, extra) {
    const traceMs = Math.round((performance.now() - origin) * 10) / 10;
    writeSync(2, '[P21-M-TRACE] ' + JSON.stringify({ ...scope, traceMs, event, ...extra }) + '\n');
  }
  function job(event, caseId, stage) {
    if (event === 'started') activeCase = caseId;
    if (event === 'created') return;
    if (event === 'progress') {
      // Progress can repeat per load step, iteration or block of hashed bytes.
      const key = caseId + '/' + stage;
      if (seen.has(key)) return;
      seen.add(key);
    }
    mark(event, { caseId, stage });
  }
  function native(type, threadId, code) {
    const caseId = type === 'DISPOSED' || type === 'EXIT' ? undefined : activeCase;
    mark('worker-' + type, { caseId, threadId, code });
  }
  mark('open');
  return { mark, job, native };
}

function inspectCase(entry, caseId, elasticPhysicalParityHash, observe) {
  const payload = entry?.payload;
  if (!payload) throw Error('Missing published case: ' + caseId);
  const model = { ...payload.model, analysisCases: payload.model.analysisCases.map(row => {
    if (!row.lastRun) return row;
    const { at, resultKey, resultRef, ...lastRun } = row.lastRun;
    return { ...row, lastRun };
  }) };
  // Compare the entire serialized payload, including solver diagnostics and
  // eligibility, in addition to the product's own physical parity projection.
  const normalized = { ...payload, model };
  // Do not hold the whole normalized serialization while measuring the
  // original entry. Both encodings and the numerical comparison are unchanged.
  const payloadSha256 = sha256(JSON.stringify(normalized,
    (key, value) => omittedTimings.includes(key) ? undefined : value));
  // Only the independent cross-revision audit requests a physical projection.
  observe?.(caseId, normalized);
  const run = payload.pDelta?.byCombo?.DW;
  return {
    caseId, status: entry.status, ok: entry.ok === true && payload.ok === true,
    audit: payload.audit?.ok, complete: payload.combinationCompleteness?.allComplete,
    static: entry.kind === 'static' && !payload.dynamics, method: payload.pDeltaMethod,
    route: entry.productProvenance?.operationRoute, designEligibility: payload.designEligibility,
    convergence: run?.convergence, criticalLoadFactor: run?.stability?.critical?.criticalLoadFactor,
    stable: run?.stability?.stable, recovery: run?.result?.recovery?.qualified,
    combos: Object.keys(payload.byCombo || {}), resultBytes: Buffer.byteLength(JSON.stringify(entry)),
    payloadSha256, parityHash: elasticPhysicalParityHash(normalized),
  };
}

export async function createMeasurement(base, capture) {
  const load = path => import(new URL(path, base));
  const { createP21MediumFixture } = await load('tests/fixtures/p21-medium.js');
  const { installIndexEngineBridge } = await load('src/ui/indexBridge.js');
  const { elasticPhysicalParityHash, describeProductionElasticAdapter } =
    await load('src/compute/adapters/elasticProductionAdapter.js');
  const { estimateElasticWorkingBytes } = await load('src/compute/product/elasticAnalysisService.js');

  function open(scope) {
    const diagnostic = beginTrace(scope);
    const progress = [], worker = [];
    const model = createP21MediumFixture();
    const bridge = installIndexEngineBridge({ model: () => model, location: { search: '' } });
    const service = bridge.getProductAnalysisService();
    const started = performance.now();
    const elapsed = () => performance.now() - started;
    // Observe actual native Worker terminal messages, independently of the
    // product's immediate cancellation acknowledgement. Never retain a payload.
    // The process event sees the actual native instance at construction.
    // Avoid swapping in a new subclass with each repetition.
    globalThis.Worker = Worker;
    const observe = instance => {
      const threadId = instance.threadId;
      diagnostic.mark('worker-open', { threadId });
      instance.on('message', message => {
        if (message.type === 'PROGRESS') return;
        const execution = message.result?.execution;
        worker.push({
          elapsedMs: elapsed(), threadId, type: message.type, runId: message.runId,
          requestId: message.requestId, activeRunCancelled: message.activeRunCancelled,
          accepted: message.accepted, discardedUncommitted: message.discardedUncommitted,
          target: execution?.target, fallbackUsed: execution?.fallbackUsed,
          precision: execution?.precisionMode, balanced: execution?.resourceBalanced,
        });
        diagnostic.native(message.type, threadId);
      });
      instance.on('exit', code => {
        worker.push({ elapsedMs: elapsed(), threadId, type: 'EXIT', code });
        diagnostic.native('EXIT', threadId, code);
      });
    };
    process.on('worker', observe);
    const unsubscribe = service.subscribe((row, event) => {
      const detail = event === 'progress' ? row.progressEvents?.at(-1) : null;
      const { phase, evaluation, scale, step, stepCount, iteration, processedBytes, comboId } = detail || {};
      progress.push({
        elapsedMs: elapsed(), event, caseId: row.caseId, stage: row.stage, value: row.progress,
        phase, evaluation, scale, step, stepCount, iteration, processedBytes, comboId,
      });
      diagnostic.job(event, row.caseId, row.stage);
    });
    async function close(row) {
      diagnostic.mark('dispose-start');
      unsubscribe();
      row.ledger = bridge.getResourceState();
      const t = performance.now();
      try {
        await bridge.disposeRuntime();
        row.disposeMs = performance.now() - t;
        row.disposeUsedBytes = bridge.getResourceState().totalBytes;
        row.preInspectionRSSBytes = process.resourceUsage().maxRSS * 1024;
        diagnostic.mark('dispose-done', { maxRSSBytes: row.preInspectionRSSBytes, disposeUsedBytes: row.disposeUsedBytes });
      } finally {
        process.off('worker', observe);
      }
    }
    // Capture the published entries in the live API, then release the bridge
    // and native Worker before allocating the full verification encodings.
    // Keep the entire process high-water mark, including both hash passes.
    function inspect(row, entries, ids) {
      row.inspectionStartedMs = elapsed();
      const results = entries.map((entry, i) => {
        diagnostic.mark('inspect-start', { caseId: ids[i] });
        return inspectCase(entry, ids[i], elasticPhysicalParityHash, capture);
      });
      row.inspectionFinishedMs = elapsed();
      row.maxRSSBytes = process.resourceUsage().maxRSS * 1024;
      diagnostic.mark('inspect-done', { maxRSSBytes: row.maxRSSBytes });
      return results;
    }
    return { bridge, service, progress, worker, elapsed, close, inspect, mark: diagnostic.mark };
  }

  async function cycle(index, warmup) {
    const { bridge, progress, worker, elapsed, close, inspect, mark } = open({ cycle: index, warmup });
    const row = { index, warmup, progress, worker };
    let entries;
    try {
      const plan = bridge.planElasticWorkflow({ caseIds, computeTarget: 'cpu' });
      row.planMs = elapsed();
      mark('planned');
      if (!plan.ok) throw Error('Workflow plan failed: ' + plan.code);
      const result = await bridge.runElasticWorkflow({ plan, requestId: 'M-' + index });
      row.elapsedMs = elapsed();
      mark('workflow-returned');
      if (!result.ok) throw Error('Workflow failed: ' + JSON.stringify(result.steps));
      entries = caseIds.map(id => bridge.getAnalysisCaseResult(id));
    } finally {
      await close(row);
    }
    row.steps = inspect(row, entries, caseIds);
    row.resultBytes = row.steps.reduce((sum, step) => sum + step.resultBytes, 0);
    return row;
  }

  async function cancel(targetStage) {
    const { bridge, service, worker, progress, elapsed, close, inspect } = open({ cancelTarget: targetStage });
    const row = { targetStage, worker, progress };
    const trace = phase => console.error('[M]', targetStage, phase, elapsed().toFixed(1), 'ms');
    trace('opened');
    let timer, unsubscribe, recovered;
    try {
      const stage = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('Stage timeout: ' + targetStage)), 60_000);
        unsubscribe = service.subscribe((job, event) => {
          if (event === 'progress' && job.stage === targetStage) resolve(elapsed());
          if (['failed', 'blocked', 'completed'].includes(event)) reject(Error('Stage missed: ' + targetStage));
        });
      });
      const job = bridge.startAnalysisRun({ caseId: 'M-DIRECT', computeTarget: 'cpu' });
      row.observedMs = await stage;
      unsubscribe();
      clearTimeout(timer);
      // A Windows timer can wake slightly early. Recheck the monotonic
      // clock instead of weakening the 100 ms condition on the evidence.
      const due = row.observedMs + 100;
      do {
        await delay(Math.max(1, Math.ceil(due - elapsed())));
      } while (elapsed() < due);
      trace('before-cancel');
      const before = service.getStatus(job.id);
      row.before = { status: before.status, stage: before.stage };
      row.sentMs = elapsed();
      row.ack = bridge.cancelAnalysisRun(job.id).status;
      row.ackMs = elapsed() - row.sentMs;
      const terminal = await service.wait(job.id);
      row.settleMs = elapsed() - row.sentMs;
      trace('terminal-' + terminal.status);
      row.terminal = terminal.status;
      row.resultAvailable = terminal.resultAvailable;
      row.published = Boolean(bridge.getAnalysisCaseResult('M-DIRECT'));
      const ack = worker.find(event => event.type === 'CANCEL_ACKNOWLEDGED');
      const stopped = worker.find(event => event.type === 'CANCELLED');
      row.workerAckMs = ack ? ack.elapsedMs - row.sentMs : null;
      row.workerStoppedMs = stopped ? stopped.elapsedMs - row.sentMs : null;
      const recovery = bridge.startAnalysisRun({ caseId: 'M-FIRST', computeTarget: 'cpu' });
      row.recovery = (await service.wait(recovery.id)).status;
      trace('recovery-' + row.recovery);
      recovered = bridge.getAnalysisCaseResult('M-FIRST');
      row.publishedAfterRecovery = Boolean(bridge.getAnalysisCaseResult('M-DIRECT'));
    } finally {
      clearTimeout(timer);
      unsubscribe?.();
      trace('closing');
      await close(row);
      trace('closed');
    }
    [row.recoveredResult] = inspect(row, [recovered], ['M-FIRST']);
    return row;
  }
  const model = createP21MediumFixture();
  return {
    cycle, cancel, backend: describeProductionElasticAdapter(),
    fixture: {
      nodes: model.nodes.length, members: model.members.length, fullDofs: model.nodes.length * 6,
      diaphragms: model.diaphragms.length, combinations: model.loadCombinations.map(combo => combo.id),
      estimatedWorkerBytes: estimateElasticWorkingBytes(model),
    },
  };
}
