// Serialized into the one persistent benchmark page. The application runs unpatched.
// Keep only the currently live bridge here. All history is collected in Node.
export async function bootMeasurementPage() {
  const { createP21MediumFixture } = await import('/tests/fixtures/p21-medium.js');
  const fixture = createP21MediumFixture();
  window.model = () => fixture;
  const { installIndexEngineBridge } = await import('/src/ui/indexBridge.js');
  const { elasticPhysicalParityHash } = await import('/src/compute/adapters/elasticProductionAdapter.js');
  const { estimateElasticWorkingBytes } = await import('/src/compute/product/elasticAnalysisService.js');
  const { DEFAULT_RESOURCE_BUDGETS } = await import('/src/core/resourceBudget.js');
  const { normalizeProductAnalysisCaseSettings } = await import('/src/compute/product/analysisCaseSettings.js');
  const output = document.querySelector('#view');
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const now = () => performance.now();
  let live;

  // Observe browser Worker protocol events independently of public job status. Leave
  // postMessage, termination, the solver and product event handlers untouched.
  window.Worker = class ObservedWorker extends Worker {
    constructor(...args) {
      super(...args);
      const messages = live?.messages;
      this.addEventListener('message', ({ data }) => {
        if (!messages || data.type === 'PROGRESS') return;
        const execution = data.result?.execution;
        messages.push({
          at: now(), type: data.type, runId: data.runId, accepted: data.accepted,
          discardedUncommitted: data.discardedUncommitted,
          target: execution?.target, precision: execution?.precisionMode,
          balanced: execution?.resourceBalanced, fallback: execution?.fallbackUsed,
        });
      });
    }
  };

  // Include main-thread stalls in elapsed time, including the tail of a synchronous operation.
  async function frameClock() {
    const intervals = [];
    let visible = document.visibilityState === 'visible', pending, last;
    function observe() { visible &&= document.visibilityState === 'visible'; }
    function tick() {
      const t = now();
      intervals.push(t - last);
      last = t;
      pending = requestAnimationFrame(tick);
    }
    document.addEventListener('visibilitychange', observe);
    await frame();
    const started = now();
    last = started;
    pending = requestAnimationFrame(tick);
    return async () => {
      await frame();
      cancelAnimationFrame(pending);
      document.removeEventListener('visibilitychange', observe);
      return { visible: visible && document.visibilityState === 'visible', started, ended: now(), intervals };
    };
  }

  function open() {
    if (live) throw Error('Previous runtime still active');
    const model = createP21MediumFixture();
    const target = { model: () => model, location: { search: '' } };
    const bridge = installIndexEngineBridge(target);
    const service = bridge.getProductAnalysisService();
    const events = [];
    const unsubscribe = service.subscribe((row, event) => {
      const detail = event === 'progress' ? row.progressEvents.at(-1) : null;
      events.push({
        at: now(), event, caseId: row.caseId, job: row.id, status: row.status,
        stage: row.stage, progress: row.progress, target: row.executedTarget,
        step: detail?.step, iteration: detail?.iteration, evaluation: detail?.evaluation,
        phase: detail?.phase, scale: detail?.scale,
        processedBytes: detail?.processedBytes, comboId: detail?.comboId,
      });
    });
    live = { bridge, service, target, events, unsubscribe, messages: [] };
    return live;
  }

  function result(caseId, runId) {
    const { bridge } = live;
    const entry = bridge.getAnalysisCaseResult(caseId);
    const payload = entry?.payload;
    const metadata = bridge.getWorkflowAnalysisMetadata(runId ?? entry?.runRecordId);
    const direct = payload?.pDelta?.byCombo?.DW;
    // A preceding solve stores a timestamp and generated run IDs on the model.
    // Drop only those fields from a fresh projection, never from the published result.
    const model = { ...payload.model, analysisCases: payload.model.analysisCases.map(row => {
      if (!row.lastRun) return row;
      const { at, resultKey, resultRef, ...lastRun } = row.lastRun;
      return { ...row, lastRun };
    }) };
    return {
      caseId, runId: metadata?.analysisRunId, status: entry?.status, ok: entry?.ok,
      current: metadata?.ok === true && metadata.stale === false && metadata.caseId === caseId,
      method: payload?.pDeltaMethod, combos: Object.keys(payload?.byCombo ?? {}),
      static: payload?.ok === true && !payload.dynamics && entry?.kind === 'static',
      route: entry?.productProvenance?.operationRoute,
      audit: payload?.audit?.ok,
      complete: payload?.combinationCompleteness?.allComplete,
      reducedDofCount: payload?.byCombo?.DW?.solver?.reducedDofCount,
      pivotRatio: payload?.byCombo?.DW?.solver?.pivotRatio,
      executionMethods: payload?.byCombo?.DW?.solver?.executionMethods,
      stable: direct?.stability?.stable, convergence: direct?.convergence,
      recovery: direct?.result?.recovery?.qualified, criticalLoadFactor: direct?.stability?.critical?.criticalLoadFactor,
      parityHash: elasticPhysicalParityHash({ ...payload, model }),
    };
  }

  async function display() {
    const { bridge, target } = live;
    const start = now();
    const prepared = await target.SStructuresAgent.prepareResultView('getResultPostprocessing', {});
    const prepareMs = now() - start;
    if (prepared.summary?.memberRowCount !== 260) throw Error('Cannot prepare view: ' + prepared.code);
    await frame();
    const readStart = now();
    // Exercise the full public structured clone and JSON clone before displaying member forces.
    const view = target.SStructuresAgent.getResultPostprocessing({});
    const cloneMs = now() - readStart;
    const table = document.createElement('table');
    for (const member of view.memberStationForces) {
      const row = table.insertRow();
      const g = member.governing;
      for (const value of [member.memberId, g.comboId, g.key, g.value]) row.insertCell().textContent = value;
    }
    output.replaceChildren(table);
    await frame();
    await frame();
    const visible = table.getBoundingClientRect().height > 0 && document.visibilityState === 'visible';
    return {
      prepareMs, cloneMs, displayMs: now() - readStart, rows: table.rows.length, visible,
      stations: view.memberStationForces.reduce((sum, member) => sum + member.stationCount, 0),
      cache: bridge.getResultViewCacheStats(),
    };
  }

  async function run({ caseIds, requestId }) {
    const { bridge, events } = open();
    const stop = await frameClock();
    const t = now();
    const plan = bridge.planElasticWorkflow({ caseIds, computeTarget: 'cpu' });
    const planMs = now() - t;
    if (!plan.ok) throw Error('Plan failed: ' + plan.code);
    const execution = await bridge.runElasticWorkflow({ plan, requestId });
    const elapsedMs = now() - t;
    if (!execution.ok) throw Error('Workflow failed: ' + JSON.stringify(execution.steps?.map(s => s.code)));
    const prepared = await display();
    const frames = await stop();
    // Verification hashes run outside the product timing window.
    const steps = execution.steps.map(s => ({ ...result(s.caseId, s.analysisRunId), stepOk: s.ok }));
    return { started: t, planMs, elapsedMs, steps, frames, prepared, events,
      messages: live.messages, ledger: bridge.getResourceState() };
  }

  async function cancel(targetStage) {
    const { bridge, service, events } = open();
    const stop = await frameClock();
    const deadlineMs = targetStage === 'contract-ready' ? 15_000 : 600_000;
    let timer, off;
    const ready = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Stage timeout: ' + targetStage)), deadlineMs);
      off = service.subscribe((row, event) => {
        if (event === 'progress' && row.caseId === 'M-DIRECT' && row.stage === targetStage) resolve(now());
        if (['failed', 'blocked', 'completed'].includes(event)) reject(Error('Stage missed: ' + targetStage));
      });
    });
    const job = bridge.startAnalysisRun({ caseId: 'M-DIRECT', computeTarget: 'cpu' });
    let observed;
    try { observed = await ready; }
    finally { clearTimeout(timer); off(); }
    do {
      await delay(Math.max(1, Math.ceil(100 - (now() - observed))));
    } while (now() - observed < 100);
    const before = service.getStatus(job.id);
    const sent = now();
    const ack = bridge.cancelAnalysisRun(job.id);
    const ackMs = now() - sent;
    const terminal = await service.wait(job.id);
    const settleMs = now() - sent;
    const frames = await stop();
    return {
      targetStage, deadlineMs, observed, sent, delayMs: sent - observed,
      before: { stage: before.stage, status: before.status }, ack: ack.status,
      ackMs, terminal: terminal.status, settleMs, resultAvailable: terminal.resultAvailable,
      published: Boolean(bridge.getAnalysisCaseResult('M-DIRECT')),
      messages: live.messages.splice(0),
      ledger: bridge.getResourceState(), frames, events: events.splice(0),
    };
  }

  async function recover() {
    const { bridge, service, events } = live;
    const stop = await frameClock();
    const next = bridge.startAnalysisRun({ caseId: 'M-FIRST', computeTarget: 'cpu' });
    const settled = await service.wait(next.id);
    const frames = await stop();
    return {
      terminal: settled.status, step: result('M-FIRST'), frames, events, messages: live.messages,
      cancelledPublished: Boolean(bridge.getAnalysisCaseResult('M-DIRECT')),
      ledger: bridge.getResourceState(),
    };
  }

  // Reference process only. Use fresh identical input for the second solve while
  // preserving the actual Worker and its asynchronous sparse backend initialization.
  async function profileFirst() {
    const { bridge, service } = live ?? open();
    const model = createP21MediumFixture();
    const job = bridge.startAnalysisRun({ model, caseId: 'M-FIRST', computeTarget: 'cpu' });
    if ((await service.wait(job.id)).status !== 'completed') throw Error('Reference solve failed');
    const step = result('M-FIRST');
    const combo = bridge.getAnalysisCaseResult('M-FIRST').payload.byCombo.DW;
    let maximumAbsoluteDifferences;
    if (live.previous) {
      function maxDelta(a, b) {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return 0;
        let value = 0;
        for (const k of Object.keys(a)) value = Math.max(value, maxDelta(a[k], b[k]));
        return value;
      }
      maximumAbsoluteDifferences = Object.fromEntries(['disp', 'reactions', 'memberResults'].map(key =>
        [key, maxDelta(live.previous[key], combo[key])]));
    }
    live.previous = combo;
    // Calibration only. Send the full six-component vectors to the comparison
    // process, separately from the compact diagnostic record saved to disk.
    const physical = {
      disp: Object.fromEntries(Object.entries(combo.disp).map(([id, vector]) => [id, Array.from(vector)])),
      reactions: combo.reactions,
      members: Object.fromEntries(Object.entries(combo.memberResults).map(([id, row]) => [
        id, Object.fromEntries(['xs', 'N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'].map(key => [key, Array.from(row[key])])),
      ])),
    };
    return { step, maximumAbsoluteDifferences, messages: live.messages.splice(0), physical };
  }

  async function dispose() {
    const { bridge, unsubscribe } = live;
    unsubscribe();
    const t = now();
    await bridge.disposeRuntime();
    const elapsedMs = now() - t;
    const ledger = bridge.getResourceState();
    const published = Object.keys(bridge.getAnalysisResults());
    const cache = bridge.getResultViewCacheStats();
    live = null;
    output.replaceChildren();
    await frame();
    await frame();
    return { elapsedMs, ledger, published, cache };
  }

  window.p21Medium = { run, cancel, recover, dispose, profileFirst };
  return {
    userAgent: navigator.userAgent, visibility: document.visibilityState, defaultBudgets: DEFAULT_RESOURCE_BUDGETS,
    staticContract: normalizeProductAnalysisCaseSettings('static').responseSpectrum?.enabled === false,
    fixture: {
      nodes: fixture.nodes.length, fullDof: fixture.nodes.length * 6, members: fixture.members.length,
      diaphragms: fixture.diaphragms.length, loads: fixture.loads.length,
      combos: fixture.loadCombinations.map(c => c.id),
      admissionBytes: fixture.analysisCases.map(c => estimateElasticWorkingBytes(fixture, { settings: c.settings })),
    },
  };
}
