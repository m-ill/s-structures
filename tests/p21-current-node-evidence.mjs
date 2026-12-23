import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyMediumNode } from '../tools/p21/verify-medium-node.mjs';
import { verifyWindowsProcesses } from '../tools/p21/verify-windows-processes.mjs';
import { nodeFiles, defaultNodeFiles, verifyNodeSeries, verifyReference, currentComparisonFile } from '../tools/p21/release-evidence.mjs';
import { sha256 } from '../tools/p21/regression-evidence.mjs';
const nodes = nodeFiles.map(file => JSON.parse(readFileSync(
  new URL('../verification/evidence/phase21/current/' + file, import.meta.url))));
const defaults = defaultNodeFiles.map(file => JSON.parse(readFileSync(
  new URL('../verification/evidence/phase21/current/' + file, import.meta.url))));
const processes = JSON.parse(readFileSync(
  new URL('../verification/evidence/phase21/current/windows-series.json', import.meta.url)));
assert.deepEqual(verifyWindowsProcesses(processes, nodes, defaults), { verifiedProcessExits: 6, failed: 0 });
const processDefects = [
  d => { d.controlled.summary.attempts[0].exitCode = -1073741819; },
  d => { d.controlled.summary.attempts.pop(); },
  d => { d.controlled.logs[2] += 'unexpected'; },
  d => { d.default.summary.attempts[2].logSha256 = d.default.summary.attempts[1].logSha256; },
  d => { d.default.summary.controllerSha256 = '0'.repeat(64); },
  d => { d.default.summary.attempts[0].signal = 'SIGTERM'; },
  d => { d.default.summary.flags = ['--no-maglev']; },
  d => { d.default.summary.attempts[0].reportSha256 = '0'.repeat(64); },
  d => { d.default.summary.attempts[1].lastCompletedCycle = 3; },
];
for (const change of processDefects) {
  const copy = structuredClone(processes);
  change(copy);
  assert.throws(() => verifyWindowsProcesses(copy, nodes, defaults));
}
console.log('PASS Windows supervision, rejected', processDefects.length, 'invalid process records');
const [report] = nodes;
const inputs = { fixtureSha256: report.fixtureSha256 };
const baseline = JSON.parse(readFileSync(
  new URL('../verification/evidence/phase21/current/medium-node-baseline.json', import.meta.url)));
const comparison = JSON.parse(readFileSync(
  new URL('../verification/evidence/phase21/current/medium-comparison.json', import.meta.url)));
const priorRelease = report.candidate === 'fe5d0eafa01c5065c5a3a55eaa3f5a6b6e728f12';
const current = priorRelease ? undefined : JSON.parse(readFileSync(
  new URL('../verification/evidence/phase21/current/' + currentComparisonFile, import.meta.url)));
verifyReference(baseline, report, comparison, current);
verifyReference(baseline, defaults[0], comparison, current);
const invalidComparisons = [
  d => { d.original.signatures[1].payloadSha256 = d.revised.signatures[1].payloadSha256; },
  d => { d.revised.signatures[0].parityHash = '0'.repeat(64); },
  d => { d.revised.candidate = '0'.repeat(40); },
  d => { d.models['M-FIRST'] = '0'.repeat(64); },
  d => { d.comparison.direct.sectionActions.count--; },
  d => { d.comparison.first.reactions.limit = 1; },
  d => { d.comparison.seed.endActions.maxAbsoluteDelta = 0; },
  d => { d.independent.originalFinalExactMatch = false; },
  d => { d.independent.observed.directFinal.translationM = 1; },
  d => { d.checkerSha256 = '0'.repeat(64); },
];
for (const edit of invalidComparisons) {
  const changed = structuredClone(comparison);
  edit(changed);
  assert.throws(() => verifyReference(baseline, report, changed, current));
}
const wrongRevision = structuredClone(report);
wrongRevision.cycles[0].steps[1].parityHash = baseline.cycles[0].steps[1].parityHash;
assert.throws(() => verifyReference(baseline, wrongRevision, comparison, current));
// Exercise the new-candidate path even in the archived release checkout.
const fresh = structuredClone(report);
fresh.candidate = '1'.repeat(40);
fresh.verifiedGitObjects.src = '2'.repeat(40);
fresh.archiveSha256 = '3'.repeat(64);
const replay = structuredClone(comparison);
Object.assign(replay.revised, { candidate: fresh.candidate, verifiedGitObjects: structuredClone(fresh.verifiedGitObjects),
  archiveSha256: fresh.archiveSha256 });
replay.sourceSha256 = sha256(JSON.stringify(replay.revised));
replay.runnerSha256 = sha256(readFileSync(new URL('../tools/p21/medium-node-compare.mjs',
  import.meta.url), 'utf8').replaceAll('\r\n', '\n'));
verifyReference(baseline, fresh, comparison, replay);
assert.throws(() => verifyReference(baseline, fresh, comparison));
assert.throws(() => verifyReference(baseline, fresh, comparison, comparison));
assert.throws(() => verifyReference(baseline, fresh, comparison, current));
for (const edit of [...invalidComparisons,
  d => { d.sourceSha256 = '0'.repeat(64); },
  d => { d.runnerSha256 = '0'.repeat(64); },
  d => { d.revised.archiveSha256 = '0'.repeat(64); },
  d => { d.revised.verifiedGitObjects.src = '0'.repeat(40); },
]) {
  const changed = structuredClone(replay);
  edit(changed);
  assert.throws(() => verifyReference(baseline, fresh, comparison, changed));
}
const badAnchor = structuredClone(comparison);
badAnchor.comparison.first.reactions.limit = 1;
assert.throws(() => verifyReference(baseline, fresh, badAnchor, replay));
console.log('PASS revision comparison, rejected', invalidComparisons.length + 1, 'invalid records');
assert.deepEqual(verifyNodeSeries(defaults, inputs, true), { processes: 3, workers: 33 });
assert.throws(() => verifyNodeSeries(defaults, inputs));
assert.throws(() => verifyNodeSeries(nodes, inputs, true));
const altered = structuredClone(baseline);
altered.cycles[0].steps[1].payloadSha256 = '0'.repeat(64);
assert.throws(() => verifyReference(altered, report, comparison, current));
assert.throws(() => verifyReference(report, report, comparison, current));
assert.deepEqual(verifyNodeSeries(nodes, inputs), { processes: 3, workers: 33 });
assert.throws(() => verifyNodeSeries(nodes.slice(1), inputs));
assert.throws(() => verifyNodeSeries([report, report, nodes[2]], inputs));
assert.throws(() => verifyNodeSeries([...nodes].reverse(), inputs));
const replayed = { ...report, startedAt: nodes[1].startedAt, finishedAt: nodes[1].finishedAt };
assert.throws(() => verifyNodeSeries([report, replayed, nodes[2]], inputs), /Reused Worker trace/);
for (const change of [{ flags: ['--jitless'] }, { platform: 'linux' }, { v8: 'unknown' }, { processors: 1 }]) {
  const other = structuredClone(nodes);
  Object.assign(other[1].environment, change);
  assert.throws(() => verifyNodeSeries(other, inputs));
}
const source = JSON.stringify(report);
assert.equal(verifyMediumNode(report), true);
assert.equal(JSON.stringify(report), source, 'Verification must not normalize the evidence in place');
const measured = report.cycles.filter(row => !row.warmup).map(row => row.elapsedMs).sort((a, b) => a - b);
assert.equal(measured.length, 5);
assert.equal(report.summary.medianMs, measured[2]);
assert.equal(report.summary.p95Ms, measured.at(-1));
assert.equal(report.summary.maxProgressGapMs, Math.max(...report.cycles.map(c => c.slowest.gapMs)));
assert.ok(report.summary.maxProgressGapMs <= 1000);
assert.equal(report.cancellations.length, 3);
for (const stop of report.cancellations) {
  assert.ok(stop.workerAckMs <= 2000 && stop.workerStoppedMs <= stop.settleMs && stop.settleMs <= 5000);
  assert.equal(stop.recoveredResult.payloadSha256, report.reference.payloadSha256['M-FIRST']);
}

const mutations = {
  'inspection before exit': d => { d.cycles[0].inspectionStartedMs = 0; },
  'missing inspection interval': d => { delete d.cycles[2].inspectionFinishedMs; },
  'peak excludes inspection': d => { d.cancellations[2].preInspectionRSSBytes = d.cancellations[2].maxRSSBytes + 1; },
  'unqualified observation': d => { d.mode = 'diagnostic'; },
  'invalid source object': d => { d.verifiedGitObjects.src = 'HEAD'; },
  'different fixture': d => { d.fixtureSha256 = 'f'.repeat(64); },
  'changed runner': d => { d.toolSha256['medium-node.mjs'] = 'a'.repeat(64); },
  'changed baseline and results': d => {
    d.reference.payloadSha256['M-DIRECT'] = 'f'.repeat(64);
    d.cycles.forEach(c => { c.steps[1].payloadSha256 = d.reference.payloadSha256['M-DIRECT']; });
  },
  'weakened progress limit': d => { d.limits.progressMs *= 2; },
  'unavailable memory': d => { d.environment.freeMemoryBytes = 0; },
  'missing warmup': d => { d.cycles.shift(); },
  'mislabelled warmup': d => { d.cycles[2].warmup = false; },
  'replayed cycle': d => { d.cycles[6] = { ...d.cycles[5], index: 6 }; },
  'incorrect median': d => { d.summary.medianMs += 1; },
  'understated peak': d => { d.summary.maxRSSBytes -= 1; },
  'masked failure': d => { d.checks.realWork = false; },
  'missing check': d => { delete d.checks.results; },
  'negative elapsed time': d => { d.cycles[2].progress[4].elapsedMs = -1; },
  'hidden progress gap': d => {
    const row = d.cycles[4];
    const end = row.progress.at(-1).elapsedMs;
    row.elapsedMs = end + 1001;
    row.worker.at(-1).elapsedMs = row.elapsedMs + 5;
  },
  'missing publication': d => { d.cycles[5].progress = d.cycles[5].progress.filter(e => e.stage !== 'analysis-integrity'); },
  'duplicated progress': d => { const p = d.cycles[1].progress; p.splice(3, 0, p[3]); },
  'missing hash block': d => { const p = d.cycles[3].progress; p.splice(p.findIndex(e => e.stage === 'analysis-result'), 1); },
  'missing stability probe': d => { d.cycles[3].progress.splice(d.cycles[3].progress.findIndex(e => e.evaluation === 14), 1); },
  'false trial scale': d => { d.cycles[1].progress.find(e => e.phase === 'bracket').scale += 1; },
  'duplicate iteration': d => { d.cycles[2].progress.find(e => e.iteration === 2).iteration = 1; },
  'fabricated hash progress': d => { d.cycles[1].progress.find(e => e.processedBytes).processedBytes = 1; },
  'fallback': d => { d.cycles[2].worker[1].fallbackUsed = true; },
  'mismatched worker run': d => { d.cycles[3].worker[3].runId = d.cycles[3].worker[0].runId; },
  'forced termination': d => { d.cycles[2].worker.at(-1).code = 1; },
  'missing dispose acknowledgement': d => { d.cycles[4].worker.splice(-2, 1); },
  'active disposal': d => { d.cancellations[0].worker.at(-2).activeRunCancelled = true; },
  'early timer wake': d => { d.cancellations[2].observedMs = d.cancellations[2].sentMs - 99.99; },
  'wrong dispose request': d => { d.cycles[1].worker.at(-2).requestId = 'cancel-4'; },
  'wrong dispose serial': d => { d.cancellations[1].worker.at(-2).requestId = 'dispose-999'; },
  'wrong cancel serial': d => { d.cancellations[1].worker[1].requestId = 'cancel-9'; },
  'missing worker exit': d => { d.cycles[1].worker.pop(); },
  'changed physical result': d => { d.cycles[2].steps[1].parityHash = 'b'.repeat(64); },
  'relaxed solver tolerance': d => { d.cycles[6].steps[1].convergence.criteria.forceResidual = 0.01; },
  'hidden design limitation': d => { d.cycles[5].steps[1].designEligibility.limitationCodes.length = 0; },
  'miscounted bytes': d => { d.cycles[4].resultBytes--; },
  'orphaned reservation': d => { d.cycles[5].ledger.owners.unexpected = 1; },
  'unreleased data': d => { d.cancellations[0].disposeUsedBytes = 1; },
  'missing cancellation': d => { d.cancellations.splice(1, 1); },
  'early cancellation': d => { d.cancellations[0].observedMs = d.cancellations[0].sentMs; },
  'unacknowledged cancellation': d => { d.cancellations[1].worker[1].accepted = false; },
  'invented worker acknowledgement': d => { d.cancellations[1].workerAckMs = 0; },
  'accepted late result': d => { d.cancellations[0].worker[2].type = 'RESULT'; },
  'late publication': d => { d.cancellations[0].publishedAfterRecovery = true; },
  'late termination': d => { d.cancellations[2].settleMs = 5001; },
  'wrong recovery result': d => { d.cancellations[2].recoveredResult.payloadSha256 = '0'.repeat(64); },
};
for (const [name, mutate] of Object.entries(mutations)) {
  const invalid = JSON.parse(source);
  mutate(invalid);
  assert.throws(() => verifyMediumNode(invalid), Error, name);
}
console.log(JSON.stringify({ ok: true, summary: report.summary, rejectedMutations: Object.keys(mutations).length }));
