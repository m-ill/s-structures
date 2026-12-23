import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { manifestPath, readRegular, sha256, verifyDownloaded, verifyRegression } from './regression-evidence.mjs';
import { verifyMediumNode } from './verify-medium-node.mjs';
import { verifyWindowsProcesses } from './verify-windows-processes.mjs';
import { verifyMediumBrowser, verifyPilot } from './verify-browser-evidence.mjs';

export const archive = 'verification/evidence/phase21/m6/release-gate-931dce1.json';
export const base = 'verification/evidence/phase21/current/';
export const gatePath = 'verification/specs/phase21/release-gate.json';
export const scope = 'development-preview; does not grant engineering qualification';
export const checks = [
  'same-candidate-regression', 'native-browser-pilot-save-restore',
  'normal-browser-parity', 'medium-load-lifecycle', 'capture-report-qa', 'ubuntu-regression',
];
export const nodeFiles = ['medium-node.json', 'medium-node-repeat2.json', 'medium-node-repeat3.json'];
export const defaultNodeFiles = nodeFiles.map(file => file.replace('medium-node', 'medium-node-default'));
// The published 2026-12-22 run used the exact Git objects of the pinned
// numerical reference. Every subsequent run needs a second, current replay.
const originalRelease = 'fe5d0eafa01c5065c5a3a55eaa3f5a6b6e728f12';
export const currentComparisonFile = 'medium-current-comparison.json';
export const evidenceFiles = [
  'ci-artifacts.json', 'validation-ubuntu.json', 'validation-windows.json',
  ...nodeFiles, ...defaultNodeFiles, 'windows-series.json', 'medium-node-baseline.json', 'medium-comparison.json',
  'medium-chrome.json', 'medium-edge.json',
  'pilot-summary.json', 'node-pilot.json', 'projection.json', 'native-iab.json', 'rollback.json', 'capture-qa.json', 'pilot-report.pdf',
  currentComparisonFile,
];
const requiredFiles = commit => commit === originalRelease ?
  evidenceFiles.filter(file => file !== currentComparisonFile) : evidenceFiles;
const keys = ['src', 'server', 'index.html', 'package.json'];
const fixture = 'tests/fixtures/p21-medium.js';
const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + process.cwd().replaceAll('\\', '/'), ...args],
  { windowsHide: true, maxBuffer: 8 * 1024 ** 2 });
const text = (...args) => git(...args).toString('utf8').trim();

export function checkout(manifest) {
  const bound = [...keys, 'assets', 'tests/fixtures', manifestPath, 'tools/run-p19-validation.mjs'];
  const ids = text('rev-parse', 'HEAD', 'HEAD^{tree}', ...bound.map(path => 'HEAD:' + path)).split(/\r?\n/);
  const [commit, tree, ...objects] = ids;
  assert.equal(objects.length, bound.length);
  const measuredFiles = text('ls-tree', '--name-only', '-r', 'HEAD', '--', 'tools/p21')
    .split(/\r?\n/).filter(s => /^tools\/p21\/(?:browser-pilot|medium-node|medium-browser).*\.mjs$/.test(s));
  assert.ok(measuredFiles.length >= 18, 'Missing Phase 21 measurement scripts');
  const tested = [...manifest.tests, ...measuredFiles, 'tests/browser/p21-checkpoint.html',
    'tools/p21/check-medium-frame.py', 'tools/run-public-validation.mjs'].sort();
  // Use Git paths/objects so that this works in a shallow checkout with CRLF on Windows.
  const listing = git('ls-tree', '-r', '-z', 'HEAD', '--', 'tests', 'verification/harnesses', 'tools/p21', 'tools/run-public-validation.mjs')
    .toString('utf8').split('\0').filter(Boolean);
  const all = new Map(listing.map(line => line.split('\t').reverse()));
  const testObjects = tested.map(path => {
    assert.ok(all.has(path), 'Untracked measurement or test ' + path);
    return [path, all.get(path)];
  });
  const changes = text('status', '--porcelain', '--untracked-files=normal', '--', ...bound, ...tested);
  assert.equal(changes, '', 'Uncommitted changes in tested files: ' + changes.slice(0, 500));
  return {
    source: { commit, tree },
    verifiedGitObjects: Object.fromEntries(keys.map((key, i) => [key, objects[i]])),
    inputs: {
      assets: objects[4], fixtures: objects[5], manifest: objects[6], runner: objects[7],
      testObjectsSha256: sha256(JSON.stringify(testObjects)),
      fixtureSha256: sha256(git('show', 'HEAD:' + fixture)),
    },
  };
}

export const nodePilotScriptSha256 = () =>
  sha256(readRegular('tools/run-p21-pilot.mjs').toString('utf8').replaceAll('\r\n', '\n'));

export function verifyBinding(gate, current) {
  assert.equal(gate.version, 'p21-release-gate-v2');
  assert.equal(gate.scope, scope);
  assert.equal(gate.status, 'PASS');
  assert.equal(gate.engineeringQualification, 'NOT_ESTABLISHED');
  assert.equal(gate.remainingConditions.length, 0);
  assert.deepEqual(gate.requiredChecks, Object.fromEntries(checks.map(k => [k, 'PASS'])));
  assert.match(gate.candidate.commit, /^[0-9a-f]{40}$/);
  assert.match(gate.candidate.tree, /^[0-9a-f]{40}$/);
  for (const path of keys) {
    assert.equal(gate.verifiedGitObjects[path], current.verifiedGitObjects[path], 'CANDIDATE_CHANGED:' + path);
  }
  assert.deepEqual(gate.verifiedGitObjects, current.verifiedGitObjects);
  assert.deepEqual(gate.inputs, current.inputs, 'Regression inputs or assets changed');
  assert.equal(gate.history.path, archive);
  const history = readRegular(archive);
  assert.equal(gate.history.sha256, sha256(history));
  assert.equal(gate.history.sha256, 'a0783866f260b3e6a718ca324eb3060a8e811e92b1e00a41007f90a66ad0c875');
  assert.equal(JSON.parse(history).status, 'BLOCKED');
  assert.equal(gate.evidenceDirectory, base);
  assert.equal(gate.nodePilotScriptSha256, nodePilotScriptSha256());
  assert.deepEqual(Object.keys(gate.sha256).sort(), [...requiredFiles(gate.candidate.commit)].sort());
}

export function verifyCaptureQA(qa, pdf, pilot) {
  assert.equal(qa.version, 'p21-capture-qa-v1');
  assert.equal(qa.candidate, pilot.candidate);
  assert.equal(qa.paritySha256, pilot.paritySha256);
  assert.equal(qa.pdfSha256, sha256(pdf));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.subarray(-32).toString(), /%%EOF\s*$/);
  const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
  assert.ok(pages > 0 && pages === qa.rendered.length);
  for (const [i, page] of qa.rendered.entries()) {
    assert.equal(page.page, i + 1);
    assert.equal(page.visualReview, 'PASS');
    assert.match(page.pngSha256, /^[0-9a-f]{64}$/);
    assert.ok(page.textCharacters > 100);
  }
  assert.deepEqual(Object.keys(qa.sessions).sort(), Object.keys(pilot.digests).sort());
  for (const [key, record] of Object.entries(qa.sessions)) {
    const run = pilot.digests[key];
    assert.equal(sha256(JSON.stringify(record, null, 2) + '\n'), run.digests.captures);
    const { projectId, ...environment } = record.environment;
    assert.equal(projectId, 'P21-RECONSTRUCTION-V1');
    assert.deepEqual(environment, pilot.environments.find(x => x.channel + '-' + x.route === key));
    const names = ['import', 'basis', 'loads', 'combinations', 'validation', 'first-order',
      'direct-x', 'direct-y', 'A-D-ONLY', 'A-ULS-G1', 'A-MAX-EX-P', 'A-DIRECT-X',
      'A-MAX-EY-P', 'A-DIRECT-Y', 'review', 'report', 'product-pdf', 'save', 'restore'];
    assert.deepEqual(record.entries.map(row => row.stepId), names);
    assert.equal(record.entries.length, run.captures);
    for (const [i, screen] of record.entries.entries()) {
      assert.equal(screen.projectId, projectId);
      assert.equal(screen.inputHash, pilot.inputHash);
      assert.equal(screen.screenshotPath, String(i + 1).padStart(2, '0') + '-' + screen.stepId + '.png');
      assert.equal(screen.status, screen.stepId === 'product-pdf' ? 'BLOCKED' : 'PASS');
      assert.match(screen.sha256, /^[0-9a-f]{64}$/);
      if (screen.stepId === 'save' || screen.stepId === 'restore') {
        assert.equal(screen.actual.sha256, run.checkpointSha256);
      }
      if (screen.stepId === 'report') for (const format of ['html', 'csv', 'json']) {
        assert.equal(screen.actual[format].sha256, run.digests[format]);
        assert.equal(screen.actual[format].reportSnapshotHash, run.digests.report);
        assert.equal(screen.actual[format].completeness, 'complete');
      }
      if (screen.stepId === 'product-pdf') assert.equal(screen.actual.code, 'PDF_PAGE_LIMIT');
    }
  }
  return pages;
}

// The standalone Worker pilot follows the same input but may use a different
// first-order factorization path. Apply the smoke-test tolerance in metres.
export function verifyNodePilot(record, pilot, projection) {
  assert.equal(record.ok, true);
  assert.equal(record.runtime, 'v24.16.0');
  assert.equal(record.inputFileSha256, pilot.inputFileSha256);
  assert.equal(record.inputIdentity.inputHash, pilot.inputHash);
  assert.equal(record.sourceCount, 20);
  assert.equal(record.restoredRecords, projection.rows.length);
  assert.equal(record.rows.length, projection.rows.length);
  const byId = new Map(record.rows.map(row => [row.caseId, row]));
  assert.equal(byId.size, record.rows.length);
  let maxDifferenceM = 0;
  for (const { caseId, comboId, method, dmax } of projection.rows) {
    const item = byId.get(caseId);
    assert.ok(item?.ok && item.status === 'ok' && Number.isFinite(item.dmax), caseId);
    assert.equal(item.method, method);
    assert.equal(item.comboId, comboId);
    maxDifferenceM = Math.max(maxDifferenceM, Math.abs(item.dmax - dmax));
  }
  assert.ok(maxDifferenceM <= 1e-12);
  const { summary } = projection.review;
  assert.equal(record.reviewSummary.status, summary.status);
  assert.equal(record.reviewSummary.checkCount, summary.checkCount);
  assert.deepEqual(record.reviewSummary.counts, summary.counts);
  assert.match(record.checkpointSha256, /^[a-f0-9]{64}$/);
  assert.match(record.reportSnapshotHash, /^[a-f0-9]{64}$/);
  for (const format of ['html', 'json', 'csv']) {
    const file = record.artifactManifest[format];
    assert.equal(file.reportSnapshotHash, record.reportSnapshotHash);
    assert.equal(file.format, format);
    assert.equal(file.completeness, 'complete');
    assert.match(file.sha256, /^[a-f0-9]{64}$/);
    assert.ok(file.byteLength >= file.totalCharacters && file.totalCharacters > 12000);
  }
  assert.ok(record.resource.totalBytes <= record.resource.peakBytes &&
    record.resource.peakBytes <= record.resource.maxBytes);
  return { records: record.rows.length, maxDifferenceM };
}

// The archived pilot and its in-app session predate the same-commit rule.
// Only that pair shared a runtime across two commits. Every new session
// must run the exact candidate used by the Chrome and Edge pilots.
export function verifyInternalBrowser(record, pilot, projection, assets) {
  const { checkpoint, review, transaction, reopened } = record;
  const digest = hash => assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(record.schema, 'p21-native-checkpoint-v1');
  assert.match(pilot.candidate, /^[0-9a-f]{40}$/);
  const archived = pilot.candidate === '009687dfa8fa674538fbcf5def68a388e831f8b4';
  if (archived) assert.equal(pilot.verifiedGitObjects.src, '6cb1f2ad6cb96a2253dc8557626665221000f52d');
  assert.equal(record.candidate, archived ? '277a8e9cc895c48716208acf1a396eb0ef16af05' : pilot.candidate,
    'In-app browser evidence belongs to another candidate');
  assert.deepEqual(record.verifiedGitObjects, pilot.verifiedGitObjects);
  assert.equal(record.assets, assets);
  assert.equal(record.environment.host, 'Codex in-app browser');
  assert.equal(record.environment.transport, 'browser WebMCP');
  assert.equal(record.environment.backend, 'CPU');
  assert.equal(record.inputHash, pilot.inputHash);
  assert.equal(record.inputFileSha256, pilot.inputFileSha256);
  assert.deepEqual(record.model, { nodes: 24, members: 39, loads: 138 });
  assert.deepEqual(record.steps, [20, 2]);
  assert.equal(record.designSources, 20);
  assert.equal(record.matchedRecords, projection.rows.length);
  assert.equal(record.recordStatus, 'completed');
  assert.equal(record.unit, 'm');
  assert.deepEqual(record.restoredDmax, Object.fromEntries(projection.rows.map(row => [row.caseId, row.dmax])));
  assert.equal(review.status, projection.review.summary.status);
  assert.deepEqual(review.counts, projection.review.summary.counts);
  assert.equal(review.stale, false);
  assert.equal(review.designTransferAllowed, false);
  assert.equal(review.summaryAfterReloadMatched, true);
  const { code, minimumPages, maxPages } = projection.review.capability.pdf;
  assert.deepEqual(record.pdf, { code, minimumPages, maxPages, automaticFinalPdf: false });
  digest(checkpoint.save.sha256);
  for (const job of [checkpoint.save, checkpoint.restore]) {
    assert.ok(Number.isSafeInteger(job.ackMs) && job.ackMs >= 0 && job.ackMs < 20000);
    assert.deepEqual(job.states, ['running', 'completed']);
    assert.equal(job.replayMatched, true);
  }
  assert.equal(checkpoint.save.durable, true);
  assert.ok(checkpoint.save.byteLength > 8 * 1024 ** 2);
  assert.deepEqual(checkpoint.inspected, { afterReload: true, emptyRecords: true, durable: true,
    sha256: checkpoint.save.sha256, byteLength: checkpoint.save.byteLength });
  assert.equal(checkpoint.restore.sha256, checkpoint.save.sha256);
  assert.equal(checkpoint.restore.inputHash, pilot.inputHash);
  assert.deepEqual(checkpoint.restore.interruptedJobs, []);
  assert.equal(checkpoint.restore.designTransferAllowed, false);
  assert.deepEqual(reopened, { freshHandle: true, snapshotMatched: true, manifestsMatched: true,
    firstAndLastChunksMatched: true, chunkCharacters: 12000, fullChunkTransfer: false });
  digest(record.reportSnapshotHash);
  for (const format of ['html', 'json', 'csv']) {
    const file = record.files[format];
    for (const field of ['sha256', 'headSha256', 'tailSha256']) digest(file[field]);
    assert.notEqual(file.headSha256, file.tailSha256);
    assert.equal(file.completeness, 'complete');
    assert.ok(file.byteLength >= file.totalCharacters && file.totalCharacters > 2 * reopened.chunkCharacters);
  }
  assert.deepEqual(transaction.checks, [
    'initial durable save', 'injected interruption surfaced', 'previous committed checkpoint retained after abort',
    'transaction rollback leaves no orphan segments', 'restored original records equal',
    'overwrite removes previous generation', 'tampered chunk rejected', 'all temporary owners released',
  ]);
  assert.ok(transaction.peakBytes > 0);
  assert.equal(transaction.totalBytes, 0);
  assert.equal(record.consoleErrors, 0);
  assert.equal(record.consoleWarnings, 0);
  return { candidate: record.candidate, restored: record.matchedRecords, transactionChecks: transaction.checks.length };
}

export function verifyRollback(report, pilot, assets) {
  const prior = 'c66c08e9dc3d026d3851b114831b97e39b3e89f3';
  const script = readRegular('tools/p21/rehearse-rollback.mjs').toString('utf8').replaceAll('\r\n', '\n');
  assert.equal(report.schema, 'p21-local-rollback-v1');
  assert.equal(report.toolSha256, sha256(script));
  assert.equal(report.ok, true);
  assert.deepEqual(report.errors, []);
  assert.equal(report.candidate, pilot.candidate);
  assert.equal(report.prior, prior);
  assert.equal(report.inputFileSha256, pilot.inputFileSha256);
  assert.equal(report.browserVersion, pilot.environments.find(r => r.channel === 'chrome').version);
  assert.deepEqual(report.current, { ...pilot.verifiedGitObjects, assets });
  // Pin every object in c66c08e9 independently. Later candidates may change
  // the server, page, manifest and assets as well as the solver. A shallow
  // release checkout need not contain the old commit.
  assert.deepEqual(report.old, {
    src: 'e4fcea3bbc6efcc0b3a5543b24b33897404850da',
    server: '9aa68c3e6a4adce84ade3dab718983ddeeaa9655',
    'index.html': 'ee673ee3e395222e5f899e999b1fc1526a7823a2',
    'package.json': '488e7a3f183922704cce875dc03cfec85c8fa3af',
    assets: '64a01793f2963b42bf3ec53c906d027b23ae423b',
  });
  const { visits } = report;
  assert.deepEqual(visits.map(r => r.step), ['before', 'upgrade', 'rollback', 'return']);
  assert.deepEqual(visits.map(r => r.commit), [prior, pilot.candidate, prior, pilot.candidate]);
  const [before, next, rollback, restored] = visits;
  const v2 = 'p21-workflow-checkpoint-v2';
  assert.deepEqual(before.raw.versions, [v2, null, null]);
  assert.deepEqual(next.raw.versions, [v2, v2, 'p21-workflow-checkpoint-v3']);
  for (const item of visits) {
    assert.equal(item.retainedBytes, 0);
    assert.match(item.raw.hash, /^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(item.raw.keys) && item.raw.keys > 0);
  }
  assert.ok(before.raw.keys < next.raw.keys);
  assert.notEqual(before.raw.hash, next.raw.hash);
  assert.deepEqual(rollback.raw, next.raw);
  assert.deepEqual(restored.raw, next.raw);
  assert.deepEqual(restored.observations, next.observations);
  assert.deepEqual(next.observations['p21-before'], before.observations['p21-before']);
  assert.deepEqual(rollback.observations['p21-large'], { rejected: 'CHECKPOINT_HASH_MISMATCH' });
  for (const id of ['p21-before', 'p21-small', 'p21-large']) {
    const row = next.observations[id];
    assert.equal(row.input, pilot.inputFileSha256);
    assert.match(row.sha256, /^[a-f0-9]{64}$/);
    assert.match(row.report, /^[a-f0-9]{64}$/);
    if (id !== 'p21-large') assert.deepEqual(rollback.observations[id], row);
  }
  assert.equal(new Set(Object.values(next.observations).map(v => v.sha256)).size, 3);
  return { prior, roundTripVerified: true, preservedKeys: restored.raw.keys };
}

// c66c08e9 failed timing. Keep the original observation as a numerical anchor
// only. The independent replay maps both immutable runtimes to the same input.
export function verifyReference(reference, measured, audit, replay) {
  assert.equal(reference.mode, 'baseline');
  assert.equal(reference.candidate, 'c66c08e9dc3d026d3851b114831b97e39b3e89f3');
  assert.equal(measured.reference.candidate, '8be7d74e9b660f84b861227c62087f0db1210574');
  assert.equal(reference.fixtureSha256, measured.fixtureSha256);
  assert.equal(reference.environment.node, measured.environment.node);
  assert.equal(reference.environment.cpu, measured.environment.cpu);
  assert.equal(reference.cycles.length, 1);
  const [cycle] = reference.cycles;
  assert.equal(cycle.maxProgressGapMs, reference.summary.maxProgressGapMs);
  assert.ok(cycle.maxProgressGapMs > measured.limits.progressMs);
  assert.equal(reference.checks.progressGap, false);
  assert.equal(reference.qualified, false);

  assert.equal(audit.version, 'p21-medium-comparison-v1');
  assert.equal(audit.node, measured.environment.node);
  assert.equal(audit.original.archiveSha256, reference.archiveSha256);
  assert.equal(audit.checkerSha256, sha256(readRegular('tools/p21/check-medium-frame.py')
    .toString('utf8').replaceAll('\r\n', '\n')));
  assert.equal(audit.independent.ok, true);
  assert.equal(audit.independent.originalFinalExactMatch, true);
  // A future numerical rebaseline must explicitly review this sealed comparison,
  // including the independent frame calculation, sample counts and tolerances.
  assert.equal(sha256(JSON.stringify(audit)), '2658c9ef90cb3709fb416577c6684ed710f69e862bd652494a6050c96461a420', 'Unreviewed numerical comparison');
  // Keep every reviewed numerical observation, count, tolerance, independent
  // calculation and original-source byte binding. A new build may change only
  // the revised snapshot identity. Its archive and payloads must agree with
  // both Windows series. No prior report may substitute for this replay.
  const legacy = measured.candidate === originalRelease;
  if (!legacy) {
    assert.match(measured.candidate, /^[a-f0-9]{40}$/);
    assert.match(measured.archiveSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(measured.verifiedGitObjects).sort(), [...keys].sort());
    for (const id of Object.values(measured.verifiedGitObjects)) assert.match(id, /^[a-f0-9]{40}$/);
    const revised = { ...audit.revised, candidate: measured.candidate,
      verifiedGitObjects: measured.verifiedGitObjects, archiveSha256: measured.archiveSha256 };
    assert.ok(replay, 'Missing independent current-candidate comparison');
    assert.deepEqual(replay, { ...audit, revised, sourceSha256: sha256(JSON.stringify(revised)),
      runnerSha256: sha256(readRegular('tools/p21/medium-node-compare.mjs').toString('utf8').replaceAll('\r\n', '\n')),
    }, 'Current comparison differs from the sealed numerical proof or measured source');
  }
  for (const [source, summary, commit] of [
    [reference, audit.original, reference.candidate],
    [measured, legacy ? audit.revised : replay.revised, legacy ? measured.reference.candidate : measured.candidate],
  ]) {
    assert.equal(summary.candidate, commit);
    assert.deepEqual(summary.verifiedGitObjects, source.verifiedGitObjects);
    assert.equal(summary.fixtureSha256, source.fixtureSha256);
    const signatures = source.cycles[0].steps.map(({ caseId, payloadSha256, parityHash }) =>
      ({ caseId, payloadSha256, parityHash }));
    assert.deepEqual(signatures, summary.signatures);
  }
}

// Every process must independently pass the original timing, parity and memory
// limits. Preserve the order and all traces, even when one process was slower.
export function verifyNodeSeries(nodes, inputs, defaultProfile = false) {
  assert.equal(nodes.length, nodeFiles.length);
  const traces = nodes.map(r => sha256(JSON.stringify([r.cycles, r.cancellations])));
  assert.equal(new Set(traces).size, nodes.length, 'Reused Worker trace');
  for (const [i, run] of nodes.entries()) {
    assert.equal(run.fixtureSha256, inputs.fixtureSha256);
    const { platform, osVersion, arch, v8, flags, cpu, processors } = run.environment;
    assert.deepEqual([platform, osVersion, arch, v8, flags],
      ['win32', '10.0.19045', 'x64', '13.6.233.17-node.49', defaultProfile ? [] : ['--no-maglev']]);
    assert.equal(cpu, nodes[0].environment.cpu);
    assert.equal(processors, nodes[0].environment.processors);
    assert.deepEqual(run.toolSha256, nodes[0].toolSha256);
    assert.equal(run.archiveSha256, nodes[0].archiveSha256);
    assert.equal(run.candidate, nodes[0].candidate);
    assert.deepEqual(run.verifiedGitObjects, nodes[0].verifiedGitObjects);
    assert.equal(verifyMediumNode(run), true);
    if (i > 0) assert.ok(Date.parse(nodes[i-1].finishedAt) <= Date.parse(run.startedAt));
  }
  return { processes: nodes.length, workers: nodes.reduce((count, run) =>
    count + run.cycles.length + run.cancellations.length, 0) };
}

export function checkRelease(ciFolder) {
  return verifyReleaseEvidence(JSON.parse(readRegular(gatePath)), ciFolder);
}

export function verifyReleaseEvidence(gate, ciFolder) {
  const manifest = JSON.parse(readRegular(manifestPath));
  const current = checkout(manifest);
  verifyBinding(gate, current);
  const read = name => {
    const bytes = readRegular(base + name, 16 * 1024 ** 2);
    assert.equal(sha256(bytes), gate.sha256[name], 'EVIDENCE_CHANGED:' + name);
    return name.endsWith('.json') ? JSON.parse(bytes) : bytes;
  };
  const inventory = read('ci-artifacts.json');
  assert.equal(inventory.commit, gate.candidate.commit);
  assert.equal(inventory.workflow, gate.workflow);
  assert.match(inventory.workflow, /^https:\/\/github\.com\/m-ill\/s-structures\/actions\/runs\/[0-9]+$/);
  assert.equal(inventory.status, 'success');
  const regression = {};
  for (const [platform, os] of [['linux', 'ubuntu'], ['win32', 'windows']]) {
    const entry = inventory.artifacts['phase21-' + os + '-latest'];
    assert.match(entry.sha256, /^[0-9a-f]{64}$/);
    assert.equal(entry.failed, 0);
    regression[platform] = verifyRegression(read('validation-' + os + '.json'), platform, gate.candidate, manifest);
    assert.equal(entry.passed, regression[platform]);
  }
  const nodes = nodeFiles.map(read);
  const defaults = defaultNodeFiles.map(read);
  const browsers = { chrome: read('medium-chrome.json'), msedge: read('medium-edge.json') };
  const pilot = read('pilot-summary.json');
  for (const item of [...nodes, ...defaults, ...Object.values(browsers), pilot]) {
    assert.equal(item.candidate, gate.candidate.commit);
    assert.deepEqual(item.verifiedGitObjects, gate.verifiedGitObjects);
  }
  const nodeSeries = verifyNodeSeries(nodes, gate.inputs);
  const defaultSeries = verifyNodeSeries(defaults, gate.inputs, true);
  const supervision = verifyWindowsProcesses(read('windows-series.json'), nodes, defaults);
  assert.equal(defaults[0].environment.cpu, nodes[0].environment.cpu);
  assert.equal(defaults[0].archiveSha256, nodes[0].archiveSha256);
  assert.ok(Date.parse(nodes.at(-1).finishedAt) <= Date.parse(defaults[0].startedAt));
  const reference = read('medium-node-baseline.json');
  const comparison = read('medium-comparison.json');
  const replay = gate.candidate.commit === originalRelease ? undefined : read(currentComparisonFile);
  verifyReference(reference, nodes[0], comparison, replay);
  verifyReference(reference, defaults[0], comparison, replay);
  const cycles = {};
  for (const [channel, report] of Object.entries(browsers)) {
    assert.equal(report.environment.cpu, nodes[0].environment.cpu);
    assert.equal(report.environment.logicalCpus, nodes[0].environment.processors);
    cycles[channel] = verifyMediumBrowser(report, channel, gate.inputs.fixtureSha256).measuredCycles;
  }
  const projection = read('projection.json');
  const pilotChecks = verifyPilot(pilot, projection, browsers);
  const nodePilot = verifyNodePilot(read('node-pilot.json'), pilot, projection);
  const native = verifyInternalBrowser(read('native-iab.json'), pilot, projection, gate.inputs.assets);
  const rollback = verifyRollback(read('rollback.json'), pilot, gate.inputs.assets);
  const reportPages = verifyCaptureQA(read('capture-qa.json'), read('pilot-report.pdf'), pilot);
  // Pages must additionally verify the two exact HEAD artifacts, including every
  // log. Historical CI for the measured runtime cannot satisfy this step.
  const live = ciFolder ? verifyDownloaded(ciFolder, current.source, manifest) : null;
  return { ok: true, scope, engineeringQualification: gate.engineeringQualification,
    measured: gate.candidate, checkout: current.source, regression, currentRegression: live,
    cycles, nodeSeries, defaultSeries, supervision, nodePilot, native, rollback, pilot: pilotChecks, reportPages, requiredChecks: gate.requiredChecks };
}
