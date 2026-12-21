// node tools/p21/verify-browser-traces.mjs <long-run-directory> [...]
// Recompute the published summary from the private CDP and process recordings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readRegular, sha256 } from './regression-evidence.mjs';
import { verifyMediumBrowser } from './verify-browser-evidence.mjs';
import { summarizeCycle } from './medium-browser-protocol.mjs';

function verify(folder) {
  const file = path => readRegular(join(folder, path), 128 * 1024 ** 2);
  const bytes = file('summary.json');
  const report = JSON.parse(bytes);
  assert.match(report.candidate, /^[a-f0-9]{40}$/);
  const git = (...args) => execFileSync('git', args, { windowsHide: true });
  const fixture = sha256(git('show', report.candidate + ':tests/fixtures/p21-medium.js'));
  const channel = report.environment.channel;
  assert.ok(['chrome', 'msedge'].includes(channel));
  verifyMediumBrowser(report, channel, fixture);
  for (const name of ['src', 'server', 'index.html', 'package.json']) {
    const id = git('rev-parse', report.candidate + ':' + name).toString().trim();
    assert.equal(report.verifiedGitObjects[name], id);
  }
  assert.deepEqual(JSON.parse(file('reference.json')), report.reference);
  const targets = new Set();
  for (const row of [...report.cycles, ...report.cancellations]) {
    const raw = file(row.raw.file); // Names validated by verifyMediumBrowser.
    assert.equal(sha256(raw), row.raw.sha256);
    const original = JSON.parse(raw);
    const observed = summarizeCycle(original, report.protocol, report.reference);
    assert.deepEqual(JSON.parse(JSON.stringify({ ...observed, raw: row.raw })), row);
    for (const worker of original.workers) {
      assert.ok(!targets.has(worker.targetId));
      targets.add(worker.targetId);
      const sample = original.live.forced.isolates.find(i => i.targetId === worker.targetId);
      assert.equal(sample.isolateId, worker.isolateId);
    }
    assert.equal(original.disposed.forced.isolates.length, 1, 'Expected renderer only');
  }
  assert.deepEqual(new Set(report.coverage.observed), targets);

  assert.equal(report.samples.file, 'samples.ndjson');
  const samples = file('samples.ndjson');
  assert.equal(sha256(samples), report.samples.sha256);
  let processes = 0, heaps = 0, rss = 0, privateBytes = 0;
  let rendererHighWater = 0, rendererPeak = 0, minFree = Infinity;
  for (const line of samples.toString('utf8').trimEnd().split('\n')) {
    const row = JSON.parse(line);
    if (row.kind === 'process') {
      processes++;
      const renderers = row.processes.filter(p => p.type === 'renderer');
      assert.ok(renderers.length && row.processes.some(p => p.type === 'browser'));
      minFree = Math.min(minFree, row.freeBytes);
      rendererPeak = Math.max(rendererPeak, renderers.reduce((n, p) => n + p.rss, 0));
      rendererHighWater = Math.max(rendererHighWater, renderers.reduce((n, p) => n + p.highWater, 0));
      rss = Math.max(rss, row.processes.reduce((n, p) => n + p.rss, 0));
      privateBytes = Math.max(privateBytes, row.processes.reduce((n, p) => n + p.privateBytes, 0));
    } else if (row.kind === 'heap' && row.aggregate) {
      heaps++;
      assert.equal(row.aggregate.usedSize, row.isolates.reduce((n, i) => n + i.heap.usedSize, 0));
    }
  }
  assert.ok(heaps && processes);
  assert.equal(processes, report.processes.samples);
  assert.equal(rss, report.metrics.peakWorkingSetBytes);
  assert.equal(privateBytes, report.processes.peakPrivateBytes);
  assert.equal(minFree, report.processes.minFreeBytes);
  assert.equal(rendererPeak, report.processes.peakRendererBytes);
  assert.equal(rendererHighWater, report.metrics.rendererHighWaterBytes);
  return { channel, processes, heaps, workers: targets.size, sha256: sha256(bytes) };
}

const folders = process.argv.slice(2);
assert.ok(folders.length, 'Specify the raw long-run browser directory');
for (const folder of folders) console.log(JSON.stringify(verify(folder)));
