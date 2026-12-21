import { serveCandidate } from './medium-browser-source.mjs';
import { bootMeasurementPage } from './medium-browser-page.mjs';

const referenceCommit = 'c66c08e9dc3d026d3851b114831b97e39b3e89f3';

// Original M-FIRST -> M-DIRECT on Chrome 159, also independently observed in
// Node 24.16.0. Reproduce with --diagnostic --candidate c66c08e9 (cycle-01).
const direct = {
  parityHash: 'e8426364a991e697d740defa70142343999598471797e44ee6c36e5c4058fe44',
  browser: 'Chrome 159', observedAt: '2026-12-21T00:08:00.330Z',
  rawSha256: '86f00be11ee51dd4c2105b13a1766302d20670020df9f582aeafbf3e9c6fb7a5',
};

export async function readFactorCounters(page) {
  const workers = page.workers();
  if (workers.length !== 1) throw Error('Expected one static analysis Worker');
  return workers[0].evaluate(async () => {
    const url = new URL('../backends/wasmCpuBackend.js', self.location.href);
    const { getSyncWasmSparseBackend } = await import(url.href);
    const backend = getSyncWasmSparseBackend();
    return backend && { id: backend.id, precision: backend.numericPrecision, ...backend.factorStats() };
  });
}

export function balanced(factors) {
  return factors?.available === true && factors.precision === 'f64' &&
    factors.createdCount === factors.disposedCount && factors.liveCount === 0 &&
    factors.wasmLiveHandleCount === 0;
}

// Calibrate FIRST in a separate process on the actual browser for this run. The first
// call starts asynchronous WASM initialization and solves via JS. Factor counters
// distinguish that path from the same-input repeat after WASM becomes available.
export async function captureReference(chromium, channel) {
  const source = await serveCandidate(referenceCommit);
  let browser;
  try {
    browser = await chromium.launch({ channel, headless: true });
    const page = await browser.newPage();
    await page.goto(source.origin);
    const boot = await page.evaluate(bootMeasurementPage);
    const measure = async () => ({
      ...await page.evaluate(() => window.p21Medium.profileFirst()),
      factors: await readFactorCounters(page),
    });
    const cold = await measure();
    const worker = page.workers()[0];
    const warm = await measure();
    const reused = worker === page.workers()[0];
    const released = await page.evaluate(() => window.p21Medium.dispose());
    const profiles = { cold, warm };
    const valid = reused && released.ledger.totalBytes === 0 &&
      Object.values(profiles).every(r => r.step.ok && r.step.static && r.step.audit && r.step.current &&
        r.step.complete && /^[0-9a-f]{64}$/.test(r.step.parityHash) && balanced(r.factors)) &&
      cold.factors.createdCount === 0 && warm.factors.createdCount > 0;
    return {
      candidate: source.candidate, verifiedGitObjects: source.verifiedGitObjects,
      fixtureSha256: source.fixtureSha256, channel, version: browser.version(),
      userAgent: boot.userAgent, profiles, direct, reused, valid,
    };
  } finally {
    await browser?.close();
    await source.close();
  }
}

export function matchProfile(step, reference) {
  return Object.entries(reference.profiles).find(([, row]) =>
    row.step.parityHash === step.parityHash && row.step.pivotRatio === step.pivotRatio)?.[0] ?? null;
}
