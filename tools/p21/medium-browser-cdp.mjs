import { setTimeout as delay } from 'node:timers/promises';

const worker = target => ['worker', 'shared_worker', 'service_worker'].includes(target.type);
const sameIds = (a, b) => a.length === b.length && a.every(id => b.includes(id));
const fields = ['usedSize', 'totalSize', 'backingStorageSize', 'embedderHeapUsedSize'];

function aggregate(isolates) {
  const sums = {};
  for (const field of fields) {
    if (!isolates.every(item => Number.isFinite(item.heap[field]) && item.heap[field] >= 0)) {
      throw Error('Incomplete heap metric: ' + field);
    }
    sums[field] = isolates.reduce((sum, item) => sum + item.heap[field], 0);
  }
  return sums;
}

// A browser session inventories targets independently of page auto-attach and Playwright.
// Every attached Worker has a dedicated protocol stream, including attachments whose
// target vanishes during a cancelled job. Unknown isolates invalidate the whole run.
export async function traceHeaps(browser, page) {
  const cdp = await page.context().newCDPSession(page);
  const active = new Map(), requests = new Map(), history = [], observed = new Set();
  const destroyed = new Set(), errors = [];
  let sequence = 0, label = 'setup';

  browser.on('Target.targetCreated', ({ targetInfo }) => {
    if (worker(targetInfo)) observed.add(targetInfo.targetId);
  });
  browser.on('Target.targetDestroyed', ({ targetId }) => {
    if (observed.has(targetId)) destroyed.add(targetId);
  });
  await browser.send('Target.setDiscoverTargets', { discover: true });

  cdp.on('Target.receivedMessageFromTarget', ({ sessionId, message }) => {
    const { id, result, error } = JSON.parse(message);
    const record = requests.get(id);
    if (!record || record.sessionId !== sessionId) return;
    record.finish(error ? Error(error.message) : null, result);
  });
  function send(sessionId, method) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => finish(Error('Worker CDP timeout: ' + method)), 60_000);
      function finish(error, result) {
        clearTimeout(timer);
        requests.delete(id);
        if (error) reject(error);
        else resolve(result);
      }
      requests.set(id, { sessionId, finish });
      cdp.send('Target.sendMessageToTarget', {
        sessionId, message: JSON.stringify({ id, method }),
      }).catch(finish);
    });
  }

  cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
    if (!worker(targetInfo)) return;
    const row = {
      label, targetId: targetInfo.targetId, type: targetInfo.type, url: targetInfo.url,
      attachedAtMs: performance.now(), detachedAtMs: null, forcedGcCount: 0,
    };
    const command = method => send(sessionId, method);
    const ready = (async () => {
      row.isolateId = (await command('Runtime.getIsolateId')).id;
      row.initialHeap = await command('Runtime.getHeapUsage');
    })().catch(error => errors.push('Worker initialization: ' + error.message));
    history.push(row);
    active.set(sessionId, { row, command, ready });
  });
  cdp.on('Target.detachedFromTarget', ({ sessionId }) => {
    const item = active.get(sessionId);
    if (!item) return;
    item.row.detachedAtMs = performance.now();
    active.delete(sessionId);
    for (const request of requests.values()) {
      if (request.sessionId === sessionId) request.finish(Error('Worker detached'));
    }
  });

  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false });
  const renderer = {
    row: { type: 'page', targetId: (await cdp.send('Target.getTargetInfo')).targetInfo.targetId },
    command: method => cdp.send(method),
  };

  async function inventory() {
    const targetIds = (await browser.send('Target.getTargets')).targetInfos.filter(worker)
      .map(info => info.targetId);
    const sessionIds = [...active.values()].map(item => item.row.targetId);
    return { targetIds, sessionIds, playwrightCount: page.workers().length };
  }

  async function collect(phase) {
    const before = await inventory();
    const clients = [renderer, ...active.values()];
    await Promise.all(clients.map(client => client.ready));
    if (!sameIds(before.targetIds, before.sessionIds) || before.playwrightCount !== clients.length - 1) {
      throw Error('Worker coverage mismatch: ' + JSON.stringify(before));
    }
    const ids = await Promise.all(clients.map(async client => (await client.command('Runtime.getIsolateId')).id));
    if (ids.some(id => !id) || new Set(ids).size !== ids.length ||
        clients.some((client, i) => client.row.isolateId && client.row.isolateId !== ids[i])) {
      throw Error('Duplicate, changed or missing V8 isolate');
    }
    renderer.row.isolateId = ids[0];
    async function measure() {
      const isolates = await Promise.all(clients.map(async ({ row, command }) => ({
        type: row.type, targetId: row.targetId, isolateId: row.isolateId,
        heap: await command('Runtime.getHeapUsage'),
      })));
      return { isolates, aggregate: aggregate(isolates) };
    }
    const natural = await measure();
    await Promise.all(clients.map(async ({ row, command }) => {
      await command('HeapProfiler.collectGarbage');
      if (worker(row)) row.forcedGcCount++;
    }));
    const forced = await measure();
    const after = await inventory();
    if (!sameIds(before.targetIds, after.targetIds) || !sameIds(after.targetIds, after.sessionIds) ||
        before.playwrightCount !== after.playwrightCount) throw Error('Targets changed during forced GC');
    return { phase, before, after, natural, forced };
  }

  // Sampling stays asynchronous while the product is busy. Never force collection in
  // a timed interval and never present a partial sample as a process-wide aggregate.
  async function sample() {
    const clients = [renderer, ...active.values()];
    try {
      const isolates = await Promise.all(clients.map(async ({ row, command }) => ({
        type: row.type, targetId: row.targetId, heap: await command('Runtime.getHeapUsage'),
      })));
      const current = [...active.values()];
      if (current.length !== clients.length - 1 || current.some(c => !clients.includes(c))) {
        return { changedTargets: true };
      }
      return { isolates, aggregate: aggregate(isolates) };
    } catch (error) {
      if (clients.some(c => c.row.detachedAtMs != null)) return { changedTargets: true };
      throw error;
    }
  }

  async function awaitDisposal() {
    const start = performance.now();
    let state;
    do {
      state = await inventory();
      if (state.targetIds.length === 0 && active.size === 0 && state.playwrightCount === 0 &&
          history.every(row => destroyed.has(row.targetId))) return performance.now() - start;
      await delay(20);
    } while (performance.now() - start < 5_000);
    throw Error('Worker cleanup unconfirmed: ' + JSON.stringify(state));
  }

  return {
    collect, sample, awaitDisposal,
    setLabel: value => { label = value; },
    history: () => history.filter(row => row.label === label).map(row => ({
      ...row, discovered: observed.has(row.targetId), destroyed: destroyed.has(row.targetId),
    })),
    coverage: () => ({
      observed: [...observed], destroyed: [...destroyed], attached: history.map(row => row.targetId),
      errors, active: active.size, pending: requests.size, renderer: renderer.row,
    }),
  };
}
