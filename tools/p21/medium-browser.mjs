// Phase 21 M reproducible Windows probe. Install Playwright in tmp/p21 or at repo root.
// node tools/p21/medium-browser.mjs --browser chrome --long --candidate HEAD --out tmp/p21/layers/chrome-r1
// Repeat sequentially with --browser edge and a fresh output directory. Only committed
// snapshots can qualify. --smoke and --diagnostic always yield non-passing evidence.
import { closeSync, mkdirSync, openSync, readFileSync, writeSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, freemem, release, totalmem } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serveCandidate, sha256 } from './medium-browser-source.mjs';
import { traceHeaps } from './medium-browser-cdp.mjs';
import { bootMeasurementPage } from './medium-browser-page.mjs';
import { captureReference, readFactorCounters } from './medium-browser-reference.mjs';
import { naturalHeapMonitor, processMonitor } from './medium-browser-process.mjs';
import { protocol, summarizeCycle, summarizeReport } from './medium-browser-protocol.mjs';

const { values: options } = parseArgs({ options: {
  browser: { type: 'string' }, out: { type: 'string' }, candidate: { type: 'string', default: 'HEAD' },
  long: { type: 'boolean' }, diagnostic: { type: 'boolean' }, smoke: { type: 'boolean' },
  'working-tree': { type: 'boolean' },
} });
const modes = ['long', 'smoke', 'diagnostic'].filter(key => options[key]);
if (modes.length > 1 || !['chrome', 'edge'].includes(options.browser) || !options.out) {
  throw Error('Specify --browser chrome|edge --out tmp/p21/layers/<name> [--long | --smoke | --diagnostic]');
}
const settings = protocol(modes[0]);
if (options['working-tree'] && options.candidate !== 'HEAD') {
  throw Error('Use --working-tree only with HEAD');
}
const folder = fileURLToPath(new URL('../../tmp/p21/layers/', import.meta.url));
const out = resolve(options.out);
if (dirname(out) !== resolve(folder) || !/^[A-Za-z0-9_-]+$/.test(basename(out))) {
  throw Error('Use an unused output name directly under tmp/p21/layers');
}
const require = createRequire(new URL('../../tmp/p21/playwright-loader.cjs', import.meta.url));
const { chromium } = require('playwright');
const playwright = require('playwright/package.json').version;
const harness = Object.fromEntries(['', '-cdp', '-page', '-process', '-protocol', '-reference', '-source'].map(suffix => {
  const file = 'medium-browser' + suffix + '.mjs';
  return [file, sha256(readFileSync(new URL(file, import.meta.url)))];
}));

function cpuTicks() {
  return cpus().reduce(({ idle, total }, { times }) => ({
    idle: idle + times.idle, total: total + Object.values(times).reduce((s, v) => s + v, 0),
  }), { idle: 0, total: 0 });
}

function save(file, data) {
  const content = JSON.stringify(data, null, 2) + '\n';
  writeFileSync(join(out, file), content, { flag: 'wx' });
  return { file, sha256: sha256(content) };
}

async function deadline(label, run) {
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Timed out during ' + label)), 900_000);
    });
    return await Promise.race([run(), timeout]);
  } finally { clearTimeout(timer); }
}

async function cycle(page, probe, label, warmup, targetStage, write) {
  const row = { label, warmup, natural: [] };
  probe.setLabel(label);
  async function execute(action, input) {
    const stop = naturalHeapMonitor(probe, write, settings.heapSampleMs);
    try {
      return await deadline(action, () => page.evaluate(
        ({ action, input }) => window.p21Medium[action](input), { action, input },
      ));
    } finally { row.natural.push(await stop()); }
  }
  if (targetStage) {
    row.cancelled = await execute('cancel', targetStage);
    row.settled = await probe.collect('after cancellation settlement');
    row.recovery = await execute('recover');
  } else {
    row.run = await execute('run', { requestId: label, caseIds: settings.cases });
  }
  row.live = await probe.collect('published');
  row.factors = await readFactorCounters(page);
  row.release = await deadline('dispose', () => page.evaluate(() => window.p21Medium.dispose()));
  row.release.awaitDetachmentMs = await probe.awaitDisposal();
  row.disposed = await probe.collect('disposed');
  row.workers = probe.history();
  const raw = save(label + '.json', row);
  const summary = { ...summarizeCycle(row, settings, report.reference), raw };
  const failures = Object.keys(summary.checks).filter(key => !summary.checks[key]);
  console.log(JSON.stringify({
    label, warmup, failures, worstGap: summary.worstGap, elapsedMs: summary.elapsedMs,
    framesP95Ms: summary.framesP95Ms, displayMs: summary.displayMs, settleMs: summary.settleMs,
    liveBytes: summary.live.usedSize, disposedBytes: summary.disposed.usedSize,
  }));
  return summary;
}

mkdirSync(folder, { recursive: true });
mkdirSync(out);
const source = await serveCandidate(options.candidate, Boolean(options['working-tree']));
const channel = options.browser === 'edge' ? 'msedge' : 'chrome';
const report = {
  schema: settings.schema, candidate: source.candidate, verifiedGitObjects: source.verifiedGitObjects,
  fixtureSha256: source.fixtureSha256, harness, startedAt: new Date().toISOString(), protocol: settings,
  environment: {
    browser: options.browser, channel, headless: true, playwright, node: process.version,
    os: [process.platform, release(), process.arch], cpu: cpus()[0].model, logicalCpus: cpus().length,
    totalMemoryBytes: totalmem(), initialFreeBytes: freemem(),
  },
  cycles: [], cancellations: [], errors: [], ok: false,
  limitations: [
    'Prepared display uses production APIs with a diagnostic DOM table. It does not time the native application shell.',
    'CDP usedSize, V8 backing storage, embedder heap, process memory and managed accounting are distinct metrics.',
    'Natural heap and process peaks are sampled. Worker and renderer V8 samples are asynchronous.',
    'GPU, durable storage and native allocator retention are not assessed by this CPU fixture.',
    'A pass applies only to this measured candidate, fixture, browser and host. It does not approve release.',
  ],
};
const samples = 'samples.ndjson';
const fd = openSync(join(out, samples), 'wx');
let browser, monitor, probe, phase = 'startup';
const write = row => writeSync(fd, JSON.stringify({ phase, ...row }) + '\n');
let start;
try {
  report.reference = await deadline('calibration', () => captureReference(chromium, channel));
  save('reference.json', report.reference);
  if (!report.reference.valid) throw Error('Cold/warm reference profiles failed');
  start = cpuTicks();
  report.measurementStartedAt = new Date().toISOString();
  browser = await chromium.launch({ channel, headless: true });
  report.environment.browserVersion = browser.version();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('crash', () => report.errors.push('Renderer crashed'));
  const cdp = await browser.newBrowserCDPSession();
  report.environment.version = await cdp.send('Browser.getVersion');
  probe = await traceHeaps(cdp, page);
  await page.goto(source.origin);
  monitor = await processMonitor(cdp, write, settings.processSampleMs);
  report.environment.page = await page.evaluate(bootMeasurementPage);
  report.startup = await probe.collect('baseline');
  console.log(JSON.stringify({ candidate: report.candidate, channel, settings: settings.mode, out: basename(out) }));
  for (let index = 0; index < settings.warmup + settings.measured; index++) {
    phase = 'cycle-' + String(index + 1).padStart(2, '0');
    report.cycles.push(await cycle(page, probe, phase, index < settings.warmup, null, write));
  }
  for (const stage of settings.stages) {
    phase = 'cancel-' + stage;
    report.cancellations.push(await cycle(page, probe, phase, false, stage, write));
  }
} catch (error) {
  report.errors.push({ phase, message: error.message });
} finally {
  report.coverage = probe?.coverage();
  report.processes = await monitor?.stop();
  closeSync(fd);
  report.samples = { file: samples, sha256: sha256(readFileSync(join(out, samples))) };
  report.source = source.evidence();
  const end = cpuTicks();
  if (start) report.environment.systemBusyFraction = 1 - (end.idle - start.idle) / (end.total - start.total);
  await browser?.close();
  await source.close();
  report.endedAt = new Date().toISOString();
}
if (report.startup && report.processes && report.coverage) Object.assign(report, summarizeReport(report));
else report.checks = { complete: false };
save('summary.json', report);
console.log(JSON.stringify({ ok: report.ok, errors: report.errors, checks: report.checks, metrics: report.metrics }));
if (!report.ok) process.exitCode = 1;
