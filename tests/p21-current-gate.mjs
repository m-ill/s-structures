import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gatePath, verifyBinding, verifyCaptureQA, verifyInternalBrowser, verifyRollback, verifyNodePilot } from '../tools/p21/release-evidence.mjs';
import { manifestPath, sha256, verifyRegression } from '../tools/p21/regression-evidence.mjs';
import { verifyMediumBrowser, verifyPilot } from '../tools/p21/verify-browser-evidence.mjs';

const read = path => JSON.parse(readFileSync(path));
const manifest = read(manifestPath), gate = read(gatePath);
const proof = file => read(gate.evidenceDirectory + file + '.json');
let rejected = 0;
function rejectChanges(original, verify, mutations) {
  verify(original);
  for (const change of mutations) {
    const candidate = structuredClone(original);
    change(candidate);
    assert.throws(() => verify(candidate), 'Gate accepted a change: ' + change);
    rejected++;
  }
}

rejectChanges(gate, item => verifyBinding(item, gate), [
  item => { item.status = 'BLOCKED'; },
  item => { item.requiredChecks = {}; },
  item => { item.requiredChecks['normal-browser-parity'] = 'PENDING'; },
  item => { item.requiredChecks['medium-load-lifecycle'] = 'PARTIAL'; },
  item => { delete item.requiredChecks['ubuntu-regression']; },
  item => { item.verifiedGitObjects.src = '0'.repeat(40); },
  item => { item.inputs.assets = 'a'.repeat(40); },
  item => { item.inputs.testObjectsSha256 = 'f'.repeat(64); },
  item => { item.history.sha256 = 'c'.repeat(64); },
  item => { item.engineeringQualification = 'APPROVED'; },
  item => { delete item.sha256['medium-edge.json']; },
  item => { item.nodePilotScriptSha256 = 'a'.repeat(64); },
]);
for (const [platform, name] of [['linux','ubuntu'], ['win32','windows']]) {
  const report = proof('validation-' + name);
  const verify = item => verifyRegression(item, platform, gate.candidate, manifest);
  rejectChanges(report, verify, [
    item => { item.passed--; },
    item => { item.results.pop(); },
    item => { item.results.reverse(); },
    item => { item.source.trackedChanges = 'M src'; },
    item => { item.source.tree = 'b'.repeat(40); },
    item => { item.source.commit = '1'.repeat(40); },
    item => { item.runtime.platform = 'darwin'; },
    item => { item.runtime.node = 'v20.19.0'; },
    item => { item.manifestHash = '0'.repeat(64); },
    item => { item.results[0].status = 'FAIL'; },
    item => { item.results[1].exitCode = 1; },
    item => { item.results[2].timeoutMs++; },
    item => { item.results[3].signal = 'SIGTERM'; },
    item => { item.results[4].log = '../other.log'; },
  ]);
  assert.throws(() => verifyRegression(report, platform, gate.candidate, manifest, () => 'changed log'));
}
const browsers = { chrome: proof('medium-chrome'), msedge: proof('medium-edge') };
for (const [channel, report] of Object.entries(browsers)) {
  rejectChanges(report, item => verifyMediumBrowser(item, channel, gate.inputs.fixtureSha256), [
    item => { item.protocol.measured = 1; },
    item => { item.source.workingTree = true; },
    item => { item.cycles.pop(); },
    item => { item.cycles[0].firstProfile = 'warm'; },
    item => { item.cycles[1].raw.sha256 = item.cycles[0].raw.sha256; },
    item => { item.reference.reused = false; },
    item => { item.reference.profiles.cold.step.ok = false; },
    item => { item.reference.profiles.warm.step.route.fallbackUsed = true; },
    item => { item.environment.headless = false; },
    item => { item.cycles.at(-1).live.usedSize *= 2; },
    item => { item.cycles.at(-1).worstGap.ms = 1001; },
    item => { item.cycles.at(-1).framesP95Ms = 101; },
    item => { item.coverage.destroyed.pop(); },
    item => { item.cancellations[1].workerStoppedMs = 5001; },
    item => { item.cancellations[2].delayMs = 99.9; },
    item => { item.cancellations[0].recoveryHash = '0'.repeat(64); },
    item => { item.cycles[0].checks.disposed = false; },
    item => { item.metrics.peakManagedBytes = 1; },
    item => { item.processes.peakWorkingSetBytes = 2 * 1024 ** 3; },
  ]);
}
const pilot = proof('pilot-summary'), projection = proof('projection');
rejectChanges(pilot, item => verifyPilot(item, projection, browsers), [
  item => { item.fullNativeChunks = false; },
  item => { item.environments.pop(); },
  item => { item.digests['msedge-ui'].counts.analyses = 21; },
  item => { item.digests['chrome-native'].paritySha256 = '1'.repeat(64); },
  item => { item.digests['chrome-ui'].checkpointSha256 = ''; },
  item => { item.digests['msedge-native'].toolCalls = {}; },
  item => { item.digests['chrome-native'].toolCalls.get_workflow_checkpoint_job = 1; },
  item => { item.digests['msedge-native'].toolCalls.start_workflow_checkpoint = 3; },
]);
for (const change of [
  item => { item.rows[0].reactions[0] += 10; },
  item => { item.rows[0].designTransferAllowed = true; },
  item => { item.review.summary.counts.OK++; },
  item => { item.review.capability.automaticPdf = true; },
]) {
  const value = structuredClone(projection), altered = structuredClone(pilot);
  change(value);
  altered.paritySha256 = sha256(JSON.stringify(value));
  for (const row of Object.values(altered.digests)) row.paritySha256 = altered.paritySha256;
  assert.throws(() => verifyPilot(altered, value, browsers), 'Invalid observations with updated digests');
  rejected++;
}
rejectChanges(proof('node-pilot'), item => verifyNodePilot(item, pilot, projection), [
  item => { delete item.reviewSummary; },
  item => { item.reviewSummary.checkCount--; },
  item => { item.rows[0].dmax += 1e-6; },
  item => { item.sourceCount--; },
  item => { item.restoredRecords--; },
  item => { item.artifactManifest.csv.completeness = 'partial'; },
]);
rejectChanges(proof('native-iab'), item => verifyInternalBrowser(item, pilot, projection, gate.inputs.assets), [
  item => { item.candidate = '1'.repeat(40); },
  item => { item.verifiedGitObjects.src = '0'.repeat(40); },
  item => { item.assets = '0'.repeat(40); },
  item => { item.checkpoint.restore.ackMs = 20000; },
  item => { item.checkpoint.restore.replayMatched = false; },
  item => { item.checkpoint.inspected.emptyRecords = false; },
  item => { item.checkpoint.restore.sha256 = 'a'.repeat(64); },
  item => { item.restoredDmax['A-DIRECT-Y'] *= 1.1; },
  item => { item.review.summaryAfterReloadMatched = false; },
  item => { item.reopened.fullChunkTransfer = true; },
  item => { item.transaction.checks.splice(4, 1); },
  item => { item.transaction.totalBytes = 1; },
]);
rejectChanges(proof('rollback'), item => verifyRollback(item, pilot, gate.inputs.assets), [
  item => { item.prior = pilot.candidate; },
  ...['old', 'current'].flatMap(revision =>
    ['src', 'server', 'index.html', 'package.json', 'assets'].map(path =>
      item => { item[revision][path] = '0'.repeat(40); })),
  item => { item.visits[2].raw.hash = 'f'.repeat(64); },
  item => { item.visits[2].observations['p21-large'].rejected = null; },
  item => { item.visits[0].retainedBytes = 1; },
  item => { item.visits[3].observations['p21-small'].sha256 = 'b'.repeat(64); },
  item => { item.visits.pop(); },
]);
const pdf = readFileSync(gate.evidenceDirectory + 'pilot-report.pdf');
rejectChanges(proof('capture-qa'), item => verifyCaptureQA(item, pdf, pilot), [
  item => { item.pdfSha256 = '0'.repeat(64); },
  item => { item.rendered.pop(); },
  item => { item.rendered[0].visualReview = 'PENDING'; },
  item => { item.sessions['chrome-native'].entries.pop(); },
  item => { item.sessions['chrome-ui'].entries[0].stepId = 'other'; },
  item => { item.sessions['msedge-native'].entries.at(-1).actual.sha256 = '0'.repeat(64); },
  item => { item.sessions['msedge-ui'].entries.find(e => e.stepId === 'product-pdf').status = 'PASS'; },
]);
console.log('PASS Phase 21 release evidence, rejected', rejected + 2, 'invalid records or logs');
