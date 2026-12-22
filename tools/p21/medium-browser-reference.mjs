import assert from 'node:assert/strict';
import { serveCandidate } from './medium-browser-source.mjs';
import { bootMeasurementPage } from './medium-browser-page.mjs';

// Each Direct hash is from the original Chrome M-FIRST -> M-DIRECT cycle-01.json
// for that commit (--diagnostic --candidate <commit>). The candidate under
// test never supplies its own expected values.
const v1 = {
  candidate: 'c66c08e9dc3d026d3851b114831b97e39b3e89f3',
  verifiedGitObjects: {
    src: 'e4fcea3bbc6efcc0b3a5543b24b33897404850da',
    server: '9aa68c3e6a4adce84ade3dab718983ddeeaa9655',
    'index.html': 'ee673ee3e395222e5f899e999b1fc1526a7823a2',
    'package.json': '488e7a3f183922704cce875dc03cfec85c8fa3af',
  },
  cold: 'b427176b80f7c11e370e68b4d626db7ae8295673ec377c8d19e931ce4dd8caa1',
  warm: 'e487ce4c5257f01284726d518bf25e7346186ed652205365c4bb217366f3dc63',
  direct: {
    parityHash: 'e8426364a991e697d740defa70142343999598471797e44ee6c36e5c4058fe44',
    browser: 'Chrome 159', observedAt: '2026-12-21T00:08:00.330Z',
    rawSha256: '86f00be11ee51dd4c2105b13a1766302d20670020df9f582aeafbf3e9c6fb7a5',
  },
};
const v2 = {
  candidate: '020a74ecf6027c9b125c82b0a751a0943c20a83a',
  verifiedGitObjects: {
    src: '93235dd85c12ac5e2fa214eb618cc1602ad85a9f',
    server: 'b2acb9ba4fff21a94d642b50b35f5eaf774fc64f',
    'index.html': '120ace00405a4afcea7066633ffc4743042c498d',
    'package.json': 'd88e119fd3e01c5c265cb2ed78c59ae2673a8b75',
  },
  cold: '9ab5b8c5d2eb713cc6a2b118ceca7fcac2428cff034b5da5a8b94368a968e5b0',
  warm: 'b654784dac30d76be15667771a64591dc97f0896dd733c47a1947858c8e5fe3b',
  direct: {
    parityHash: '559a0d49f388fd79469ede15aa7bdb1678ed7ff41dbf0583ce74423f77c31dac',
    browser: 'Chrome 159', observedAt: '2026-12-22T15:32:14.775Z',
    rawSha256: '6677209ed69e5b22327fd7b9f62b0b2393eb8b618a34f7dae10178c318203afe',
  },
};
const profileNames = ['cold', 'warm'];
const fixture = '904b820bde6a0d8b0796a1499c5a25fc471f5510bb037f2066b2a77eaa832765';
const counts = { disp: 125 * 6, stations: 260 * 21, forces: 260 * 21 * 6, reactions: 25 * 6 };

function verifyComparison({ compared, maxAbs }) {
  assert.deepEqual(compared, counts);
  for (const key of ['disp', 'stations', 'forces']) assert.equal(maxAbs[key], 0, key);
  assert.ok(Number.isFinite(maxAbs.reactions) && maxAbs.reactions >= 0 && maxAbs.reactions <= 1e-12,
    'M-FIRST reaction difference exceeds 1e-12');
}

// Compare v1 cold with v2 cold, and likewise for warm. Cross-backend
// differences within one revision are recorded separately by profileFirst.
export function compareFirstOrder(before, after) {
  const compared = { disp: 0, stations: 0, forces: 0, reactions: 0 };
  const maxAbs = { ...compared };
  function ids(group, length) {
    const keys = Object.keys(before[group]).sort();
    assert.equal(keys.length, length, group);
    assert.deepEqual(Object.keys(after[group]).sort(), keys, group);
    return keys;
  }
  function compare(key, a, b, length) {
    assert.ok(Array.isArray(a) && Array.isArray(b) && a.length === length && b.length === length, key);
    for (let i = 0; i < length; i++) {
      assert.ok(Number.isFinite(a[i]) && Number.isFinite(b[i]), key);
      maxAbs[key] = Math.max(maxAbs[key], Math.abs(a[i] - b[i]));
      compared[key]++;
    }
  }
  for (const id of ids('disp', 125)) compare('disp', before.disp[id], after.disp[id], 6);
  for (const id of ids('members', 260)) {
    const a = before.members[id], b = after.members[id];
    compare('stations', a.xs, b.xs, 21);
    for (const key of ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz']) compare('forces', a[key], b[key], 21);
  }
  const reaction = row => ['rx', 'ry', 'rz', 'rmx', 'rmy', 'rmz'].map(key => row[key]);
  for (const id of ids('reactions', 25)) {
    compare('reactions', reaction(before.reactions[id]), reaction(after.reactions[id]), 6);
  }
  verifyComparison({ compared, maxAbs });
  return { compared, maxAbs };
}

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

export function verifyCalibration(reference, channel, version, fixtureSha256) {
  assert.ok(channel === 'chrome' || channel === 'msedge');
  assert.equal(fixtureSha256, fixture);
  for (const [record, expected] of [[reference.previous, v1], [reference, v2]]) {
    assert.equal(record.candidate, expected.candidate);
    assert.deepEqual(record.verifiedGitObjects, expected.verifiedGitObjects);
    assert.equal(record.fixtureSha256, fixture);
    assert.equal(record.channel, channel);
    assert.equal(record.version, version);
    assert.equal(record.reused, true);
    assert.equal(record.valid, true);
    assert.deepEqual(record.direct, expected.direct);
    assert.deepEqual(Object.keys(record.profiles).sort(), profileNames);
    for (const name of profileNames) {
      const { step, factors } = record.profiles[name];
      assert.equal(step.caseId, 'M-FIRST');
      assert.equal(step.method, 'off');
      assert.equal(step.parityHash, expected[name]);
      for (const flag of ['ok', 'static', 'audit', 'current', 'complete']) assert.equal(step[flag], true);
      assert.equal(step.route.requestedTarget, 'cpu');
      assert.equal(step.route.executedTarget, 'cpu');
      assert.equal(step.route.precision, 'f64');
      assert.equal(step.route.fallbackUsed, false);
      assert.ok(balanced(factors) && (name === 'cold' ? factors.createdCount === 0 : factors.createdCount > 0));
    }
  }
  for (const name of profileNames) verifyComparison(reference.comparison[name]);
}

// Launch a separate browser process per revision. The first call starts
// asynchronous WASM initialization and solves via JS. The repeat must use
// the same Worker and show that the WASM factor has been disposed.
async function calibrate(chromium, channel, baseline) {
  const source = await serveCandidate(baseline.candidate);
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
    const { physical: coldData, ...coldProfile } = cold;
    const { physical: warmData, ...warmProfile } = warm;
    const record = {
      candidate: source.candidate, verifiedGitObjects: source.verifiedGitObjects,
      fixtureSha256: source.fixtureSha256, channel, version: browser.version(),
      userAgent: boot.userAgent, profiles: { cold: coldProfile, warm: warmProfile },
      direct: structuredClone(baseline.direct), reused,
      valid: reused && released.ledger.totalBytes === 0 && source.evidence().missing.length === 0,
    };
    return { record, cold: coldData, warm: warmData };
  } finally {
    await browser?.close();
    await source.close();
  }
}

export async function captureReference(chromium, channel) {
  const previous = await calibrate(chromium, channel, v1);
  const current = await calibrate(chromium, channel, v2);
  const comparison = Object.fromEntries(profileNames.map(name =>
    [name, compareFirstOrder(previous[name], current[name])]));
  const reference = { ...current.record, previous: previous.record, comparison };
  verifyCalibration(reference, channel, current.record.version, fixture);
  return reference;
}

export function matchProfile(step, reference) {
  return Object.entries(reference.profiles).find(([, row]) =>
    row.step.parityHash === step.parityHash && row.step.pivotRatio === step.pivotRatio)?.[0] ?? null;
}
