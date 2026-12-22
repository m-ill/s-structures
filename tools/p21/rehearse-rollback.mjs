// Exercise a local rollback without changing Git refs, a deployed site or user files.
// node tools/p21/rehearse-rollback.mjs <measured-commit> <new-output.json>
// Requires Chrome, Playwright in tmp/p21 and full Git history for both revisions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { reconstructionBook } from './browser-pilot-input.mjs';
import { reconstructionSha256 } from './browser-pilot-checks.mjs';
// Roll back across the checkpoint format boundary, independent of the numerical reference.
import { originalCommit as referenceCommit } from './medium-node-source.mjs';

const [candidate, output] = process.argv.slice(2);
assert.ok(/^[a-f0-9]{40}$/.test(candidate) && candidate !== referenceCommit && output && !existsSync(output));
const sha = data => createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const book = JSON.stringify(reconstructionBook());
assert.equal(sha(book), reconstructionSha256);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

function snapshot(ref) {
  const paths = ['src', 'server', 'index.html', 'package.json', 'assets'];
  const objects = Object.fromEntries(paths.map(path => [path, git('rev-parse', ref + ':' + path)]));
  const rows = git('ls-tree', '-rz', ref, '--', 'index.html', 'src', 'assets/fonts/phase24', 'assets/fonts/danb')
    .split('\0').filter(Boolean).map(entry => entry.split('\t'))
    .filter(([meta, name]) => meta.startsWith('100') && Object.hasOwn(types, extname(name)));
  const input = rows.map(([meta]) => meta.split(' ')[2] + '\n').join('');
  const blobs = execFileSync('git', ['cat-file', '--batch'], { input, windowsHide: true, maxBuffer: 128 * 1024 ** 2 });
  const pages = new Map();
  let offset = 0;
  for (const [meta, name] of rows) {
    const end = blobs.indexOf(10, offset);
    const [id, kind, size] = blobs.toString('ascii', offset, end).split(' ');
    offset = end + 1 + Number(size);
    assert.ok(id === meta.split(' ')[2] && kind === 'blob' && blobs[offset] === 10);
    pages.set('/' + name, blobs.subarray(end + 1, offset++));
  }
  return { pages, objects };
}

// Each visit uses a fresh document on the very same URL. The previous runtime
// may read old files but must not write to a v3 project it cannot understand.
async function exercise({ step, book }) {
  const { createWorkflowCheckpointRepository, PARTITIONED_CHECKPOINT_VERSION } =
    await import('/src/compute/product/workflowCheckpoint.js');
  const { createResourceBudget } = await import('/src/core/resourceBudget.js');
  const { sha256 } = await import('/src/core/stableHash.js');
  const budget = createResourceBudget(), store = createWorkflowCheckpointRepository({ budget });
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const current = step === 'upgrade' || step === 'return';
  check(Boolean(PARTITIONED_CHECKPOINT_VERSION) === current, 'Wrong application version');
  check(Boolean(window.SStructuresEngine.getCurrentModel().nodes), 'Application did not load');
  const ids = ['p21-before', 'p21-small', 'p21-large'];
  const payload = id => id === ids[2] ? '가'.repeat(8 * 1024 * 1024) + '마지막' : '한글 ' + id;
  const observations = {};
  const save = async id => {
    const row = await store.save(id, {
      modelBook: JSON.parse(book), inputIdentity: { inputHash: sha256(book) },
      catalog: { version: 'synthetic', analyses: [{ id, status: 'completed' }], designs: [] },
      reports: [[id, { html: payload(id), csv: 'A,B', json: '{}' }]], interruptedJobs: [],
    });
    check(row.durable === true, 'Save failed');
  };
  if (step === 'before') await save(ids[0]);
  if (step === 'upgrade') {
    await save(ids[1]);
    await save(ids[2]);
  }
  for (const id of step === 'before' ? ids.slice(0, 1) : ids) {
    if (id === ids[2] && step === 'rollback') {
      let code;
      try { await store.read(id); } catch (error) { code = error.code; }
      check(code === 'CHECKPOINT_HASH_MISMATCH', 'Legacy reader accepted an unknown schema');
      observations[id] = { rejected: code };
      continue;
    }
    const result = await store.read(id);
    try {
      const { bundle } = result;
      check(bundle.catalog.analyses[0].id === id, 'Analysis ID mismatch');
      check(JSON.stringify(bundle.modelBook) === book, 'Input Book changed');
      check(bundle.reports[0][1].html === payload(id), 'Report contents changed');
      observations[id] = { sha256: result.sha256, report: sha256(payload(id)), input: sha256(book) };
    } finally { store.releaseRead(); }
  }
  const raw = await new Promise((resolve, reject) => {
    const request = indexedDB.open('SStructuresPhase21', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('checkpoints', 'readonly'), storage = tx.objectStore('checkpoints');
      const keys = storage.getAllKeys(), rows = storage.getAll();
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => {
        db.close();
        const values = rows.result;
        const versions = ids.map(id => values[keys.result.indexOf(id)]?.version ?? null);
        const hashes = values.map((value, i) => [keys.result[i], sha256(JSON.stringify(value))]);
        resolve({ keys: hashes.length, hash: sha256(JSON.stringify(hashes)), versions });
      };
    };
  });
  check(budget.snapshot().totalBytes === 0, 'Retained temporary owners');
  return { step, observations, raw, retainedBytes: 0 };
}

const require = createRequire(new URL('../../tmp/p21/playwright-loader.cjs', import.meta.url));
const { chromium } = require('playwright');
const old = snapshot(referenceCommit), next = snapshot(candidate);
let active;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/favicon.ico') return res.writeHead(204).end();
  const data = active?.pages.get(path);
  if (!data || req.method !== 'GET') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-store' }).end(data);
});
await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const errors = [], visits = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    return route.abort();
  });
  for (const step of ['before', 'upgrade', 'rollback', 'return']) {
    active = step === 'before' || step === 'rollback' ? old : next;
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', res => { if (res.status() >= 400) errors.push(res.url()); });
    await page.goto(origin + '/index.html', { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.SStructuresEngine && window.SStructuresAgent);
    const visit = await page.evaluate(exercise, { step, book });
    visit.commit = active === old ? referenceCommit : candidate;
    visits.push(visit);
    await page.close();
    console.log(step, visit.commit, visit.raw.keys, visit.raw.hash);
  }
  assert.deepEqual(errors, []);
  const [before, upgrade, rollback, back] = visits;
  const v2 = 'p21-workflow-checkpoint-v2';
  assert.deepEqual(before.raw.versions, [v2, null, null]);
  assert.deepEqual(upgrade.raw.versions, [v2, v2, 'p21-workflow-checkpoint-v3']);
  assert.deepEqual(upgrade.raw, rollback.raw);
  assert.deepEqual(upgrade.raw, back.raw);
  assert.deepEqual(upgrade.observations['p21-before'], before.observations['p21-before']);
  for (const id of ['p21-before', 'p21-small']) {
    assert.deepEqual(rollback.observations[id], upgrade.observations[id]);
  }
  assert.deepEqual(back.observations, upgrade.observations);
  const tool = readFileSync(new URL(import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  writeFileSync(output, JSON.stringify({
    schema: 'p21-local-rollback-v1', candidate, prior: referenceCommit, inputFileSha256: sha(book),
    old: old.objects, current: next.objects, browserVersion: browser.version(), toolSha256: sha(tool),
    visits, errors, ok: true,
  }, null, 2) + '\n', { flag: 'wx' });
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
