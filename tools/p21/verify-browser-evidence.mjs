import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify } from './browser-pilot.mjs';
import { verifyBrowserSummary } from './browser-pilot-verify.mjs';
import { reconstructionBook, RECONSTRUCTION } from './browser-pilot-input.mjs';
import { checkProjection, digest, isDigest, sha256 } from './browser-pilot-checks.mjs';
import { protocol, summarizeReport } from './medium-browser-protocol.mjs';
import { balanced } from './medium-browser-reference.mjs';

const prior = 'c66c08e9dc3d026d3851b114831b97e39b3e89f3';
const direct = 'e8426364a991e697d740defa70142343999598471797e44ee6c36e5c4058fe44';
const profileHashes = {
  cold: 'b427176b80f7c11e370e68b4d626db7ae8295673ec377c8d19e931ce4dd8caa1',
  warm: 'e487ce4c5257f01284726d518bf25e7346186ed652205365c4bb217366f3dc63',
};
const inRange = (n, limit) => Number.isFinite(n) && n >= 0 && n <= limit;

// Recalculate the long-run metrics from observations, including live/disposed
// renderer + Worker retention. A short diagnostic run cannot qualify.
export function verifyMediumBrowser(report, channel, fixtureSha256) {
  const settings = protocol('long');
  const { environment, reference, cycles, cancellations } = report;
  assert.equal(report.schema, settings.schema);
  assert.deepEqual(report.protocol, settings);
  assert.equal(report.fixtureSha256, fixtureSha256);
  assert.equal(environment.node, 'v24.16.0');
  assert.deepEqual(environment.os, ['win32', '10.0.19045', 'x64']);
  assert.equal(environment.playwright, '1.66.1');
  assert.equal(environment.headless, true);
  assert.equal(environment.channel, channel);
  assert.equal(environment.browser, channel === 'chrome' ? 'chrome' : 'edge');
  assert.ok(Date.parse(report.startedAt) < Date.parse(report.endedAt));
  assert.equal(report.source.workingTree, false);
  assert.deepEqual(report.source.diagnosticChanges, {});
  assert.ok(report.source.requested.some(path => path.endsWith('/analysisWorker.js')));
  assert.ok(isDigest(report.samples.sha256));
  assert.equal(report.processes.periodMs, settings.processSampleMs);
  assert.equal(reference.candidate, prior);
  assert.equal(reference.direct.parityHash, direct);
  assert.equal(reference.reused, true);
  assert.equal(reference.valid, true);
  assert.equal(reference.direct.rawSha256, '86f00be11ee51dd4c2105b13a1766302d20670020df9f582aeafbf3e9c6fb7a5');
  for (const [name, hash] of Object.entries(profileHashes)) {
    const { step, factors } = reference.profiles[name];
    assert.equal(step.parityHash, hash);
    for (const flag of ['ok', 'static', 'audit', 'current', 'complete']) assert.equal(step[flag], true);
    assert.equal(step.route.executedTarget, 'cpu');
    assert.equal(step.route.precision, 'f64');
    assert.equal(step.route.fallbackUsed, false);
    assert.ok(balanced(factors) && (name === 'cold' ? factors.createdCount === 0 : factors.createdCount > 0));
  }
  const scripts = ['', '-cdp', '-page', '-process', '-protocol', '-reference', '-source'];
  for (const suffix of scripts) {
    const file = 'medium-browser' + suffix + '.mjs';
    const script = readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(report.harness[file], sha256(script), 'Changed measurement tool ' + file);
  }
  const timers = settings.limits;
  const samples = [...cycles, ...cancellations];
  assert.equal(new Set(samples.map(r => r.raw.sha256)).size, samples.length, 'Repeated browser sample');
  for (const [index, row] of samples.entries()) {
    const cancel = index >= cycles.length;
    const expected = cancel ? 'cancel-' + settings.stages[index - cycles.length]
      : 'cycle-' + String(index + 1).padStart(2, '0');
    assert.equal(row.label, expected);
    assert.equal(row.raw.file, expected + '.json');
    assert.ok(isDigest(row.raw.sha256));
    const fields = ['workers', 'forcedGc', 'samples', 'wasm', 'managed', 'disposed', 'events',
      'visible', 'reference', 'workerResults'];
    if (!row.warmup) {
      fields.push('progress', 'frames');
      assert.ok(inRange(row.worstGap.ms, timers.progressGapMs) && inRange(row.framesP95Ms, timers.frameP95Ms));
    }
    assert.ok(row.activePeakBytes > 0 && row.activePeakBytes <= timers.managedBytes);
    assert.ok(row.workerIds.length > 0 && row.disposed.usedSize > 0 && row.live.usedSize > 0);
    if (cancel) {
      fields.push('workerCancel', 'active', 'cancel', 'recovery');
      assert.equal(row.warmup, false);
      assert.equal(row.mode, 'cooperative-worker-reused');
      assert.ok(inRange(row.ackMs, timers.ackMs) && inRange(row.workerAckMs, timers.ackMs));
      assert.ok(inRange(row.settleMs, timers.settleMs) && inRange(row.workerStoppedMs, timers.settleMs));
      assert.ok(row.workerAckMs <= row.workerStoppedMs && row.workerStoppedMs <= row.settleMs);
      assert.ok(row.delayMs >= settings.cancelDelayMs);
      assert.equal(row.firstProfile, row.wasmFactorCount > 0 ? 'warm' : 'cold');
      assert.equal(row.recoveryHash, profileHashes[row.firstProfile]);
    } else {
      fields.push('static', 'prepared');
      assert.equal(row.firstProfile, 'cold');
      assert.deepEqual(row.parityHashes, { 'M-FIRST': profileHashes.cold, 'M-DIRECT': direct });
      assert.ok(row.elapsedMs > 0 && row.displayMs > 0);
    }
    for (const field of fields) assert.equal(row.checks[field], true, expected + ' ' + field);
    assert.ok(row.ok && Object.values(row.checks).every(v => v === true));
  }
  const calculated = summarizeReport(report);
  assert.deepEqual(report.metrics, calculated.metrics);
  assert.deepEqual(report.checks, calculated.checks);
  assert.ok(report.ok === true && calculated.ok === true, 'Browser lifecycle failed ' + channel);
  return calculated.metrics;
}

// There are four different sessions. The deterministic physical projection is
// common to all four, while checkpoint/report file hashes belong to each session.
export function verifyPilot(pilot, projection, browsers) {
  verifyBrowserSummary(pilot, { requiredChannels: ['chrome', 'msedge'], requireFullChunks: true });
  assert.equal(pilot.inputKind, RECONSTRUCTION);
  const { model, inputFileSha256 } = classify(Buffer.from(JSON.stringify(reconstructionBook())), true);
  assert.equal(pilot.inputFileSha256, inputFileSha256);
  assert.ok(isDigest(pilot.inputHash));
  assert.equal(projection.inputIdentity.inputHash, pilot.inputHash);
  checkProjection(model, projection.rows);
  const { review } = projection;
  assert.equal(review.qualification, 'preliminary');
  assert.equal(review.designTransferAllowed, false);
  assert.equal(review.executionStatus, 'completed');
  assert.equal(review.capability.automaticFinalPdf, false);
  assert.equal(review.capability.automaticPdf, false);
  assert.equal(review.capability.pdf.code, 'PDF_PAGE_LIMIT');
  assert.equal(review.summary.practicalComplete, false);
  assert.equal(review.summary.status, 'NOT_CHECKED');
  assert.equal(review.summary.checkCount, 15984);
  assert.deepEqual(review.summary.counts, { OK: 6, WARN: 0, NG: 0, NOT_CHECKED: 13332, N_A: 2646, FAILED: 0 });
  const projectionSha = digest(projection);
  assert.equal(pilot.paritySha256, projectionSha);
  for (const { channel, version, backend, node, route } of pilot.environments) {
    assert.equal(version, browsers[channel].environment.browserVersion);
    assert.equal(backend, 'CPU');
    assert.equal(node, 'v24.16.0');
    const entry = pilot.digests[channel + '-' + route];
    assert.equal(entry.digests.checks, review.checks);
    assert.equal(entry.counts.reviewChecks, review.summary.checkCount);
    assert.equal(entry.productPdf.status, 'blocked');
    assert.equal(entry.productPdf.code, 'PDF_PAGE_LIMIT');
  }
  return { ...pilot.counts, projectionSha };
}
