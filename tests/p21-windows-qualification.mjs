import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordExit, checkAttempt, cleanEnvironment } from '../tools/p21/qualify-windows.mjs';

const read = f => JSON.parse(readFileSync(f));
const gate = read('verification/specs/phase21/release-gate.json');
const profile = ['--no-maglev'];
const report = read(gate.evidenceDirectory + 'medium-node.json');
const expected = gate.candidate.commit;
const log = Array.from({ length: 8 }, (_, i) => 'M cycle ' + i + ' elapsed ms 10400\n').join('') +
  'M cancellation stage worker stopped ms 1\n'.repeat(3);
// On Windows the native exit code may be unsigned. In this failed series all
// eight pairs had completed, but only the first cancellation had recovered.
const rejected = read('verification/evidence/phase21/diagnostics/windows-e862645d.json');
assert.equal(rejected.summary.status, 'FAIL');
assert.deepEqual(rejected.summary.flags, []);
const failed = rejected.summary.attempts.at(-1);
const recoveredExit = recordExit({ status: failed.exitCode }, rejected.failedProcessLog);
assert.equal(recoveredExit.exitHex, '0xC0000005');
assert.equal(recoveredExit.logSha256, failed.logSha256);
assert.equal(recoveredExit.completedCycles, 8);
assert.equal(recoveredExit.completedCancellations, 1);
assert.throws(() => checkAttempt(recoveredExit, undefined, expected, gate, []), /0xC0000005/);

// A later default-mode process exited before the first measured pair.
// One passing process cannot qualify that series.
const early = read('verification/evidence/phase21/diagnostics/windows-72d85d90.json');
assert.equal(early.summary.candidate, '72d85d9026f5f661046aebd930f57c1044096080');
assert.equal(early.summary.toolSha256, 'cb00bc6a110125c130b5d52737e9206151420fed084ccb35fd67afe206eebcc1');
assert.equal(early.summary.status, 'FAIL');
assert.deepEqual(early.summary.flags, []);
assert.deepEqual(early.summary.attempts.map(row => row.status), ['PASS', 'FAIL']);
const interrupted = early.summary.attempts[1];
const earlyExit = recordExit({ status: interrupted.exitCode }, early.failedProcessLog);
assert.equal(earlyExit.exitHex, '0xC0000005');
assert.equal(earlyExit.logSha256, interrupted.logSha256);
assert.equal(earlyExit.completedCycles, 3);
assert.equal(earlyExit.completedCancellations, 0);
assert.throws(() => checkAttempt(earlyExit, undefined, early.summary.candidate, gate, []), /0xC0000005/);

// A complete calculation can still fail the responsiveness requirement.
// Preserve that separate failure without confusing it with a native crash.
const delayed = read('verification/evidence/phase21/diagnostics/windows-1df96728.json');
assert.equal(delayed.candidate, '1df96728f7d7bff347dbdeaa637c8ac0ec8bf4b4');
assert.deepEqual(delayed.outcome, {status:'FAIL', processesStarted:13, passed:12, failed:1, notRun:17});
assert.equal(delayed.failedReport.qualified, false);
assert.deepEqual(Object.keys(delayed.failedReport.checks).filter(k => !delayed.failedReport.checks[k]), ['progressGap']);
const {fromElapsedMs, workerAcceptedElapsedMs, toElapsedMs, limitMs} = delayed.progressGap;
assert.equal(limitMs, 1000);
assert.ok(workerAcceptedElapsedMs - fromElapsedMs > limitMs && workerAcceptedElapsedMs <= toElapsedMs);
assert.ok(Math.abs(toElapsedMs - fromElapsedMs - delayed.failedReport.summary.maxProgressGapMs) < 0.001);
assert.throws(() => checkAttempt(delayed.failedProcess, report, expected, gate, []), /0x00000001/);

const controlled = read('verification/evidence/phase21/diagnostics/windows-0f179abb.json');
assert.equal(controlled.summary.candidate,'0f179abb155862bbceb6537bb91f434a7c315764');
assert.equal(controlled.summary.status,'FAIL');
assert.deepEqual(controlled.summary.flags,profile);
assert.equal(controlled.summary.attempts.length,1);
const fault = controlled.summary.attempts[0];
const interruptedRun = recordExit({status:fault.exitCode},controlled.failedProcessLog);
assert.equal(interruptedRun.logSha256,fault.logSha256);
assert.equal(interruptedRun.completedCycles,4);
assert.equal(interruptedRun.completedCancellations,0);
const tracePrefix = '[P21-M-TRACE] ';
const last = controlled.failedProcessLog.trimEnd().split('\n').at(-1);
assert.ok(last.startsWith(tracePrefix));
assert.deepEqual(JSON.parse(last.slice(tracePrefix.length)),controlled.last);
assert.deepEqual([controlled.last.cycle,controlled.last.caseId,controlled.last.event],[4,'M-DIRECT','worker-RESULT']);
assert.throws(() => checkAttempt(interruptedRun,undefined,controlled.summary.candidate,gate,profile), /0xC0000005/);

const supplemental = read('verification/evidence/phase21/diagnostics/windows-fd10d307.json');
assert.equal(supplemental.plan.candidate,'fd10d3074134ba954a4fb1b9d1c971871e7b5ecf');
assert.deepEqual(supplemental.plan.flags,[]);
assert.equal(supplemental.plan.rejectOnFirstFailure,true);
assert.deepEqual(supplemental.outcome,{status:'FAIL',processesStarted:18,passed:17,failed:1,notRun:12});
assert.equal(supplemental.completed.length,17);
assert.ok(supplemental.completed.every(row=>row.exitCode===0 && row.completedCycles===8 && row.completedCancellations===3));
const supplementalExit = recordExit({status:supplemental.failedProcess.exitCode},supplemental.failedProcessLog);
assert.equal(supplementalExit.logSha256,supplemental.failedProcess.logSha256);
assert.equal(supplementalExit.completedCycles,3);
assert.equal(supplementalExit.completedCancellations,0);
const marker = supplemental.failedProcessLog.trimEnd().split('\n').at(-1);
assert.ok(marker.startsWith(tracePrefix));
assert.deepEqual(JSON.parse(marker.slice(tracePrefix.length)),supplemental.last);
assert.deepEqual([supplemental.last.cycle,supplemental.last.caseId,supplemental.last.stage],[3,'M-FIRST','analysis-result']);
assert.throws(() => checkAttempt(supplementalExit,undefined,supplemental.plan.candidate,gate,[]), /0xC0000005/);

// The independent comparison can also fail inside the immutable baseline.
// Its log does not attest to a run of the revised source.
const comparison = read('verification/evidence/phase21/diagnostics/windows-baseline-b583a440.json');
assert.equal(comparison.activeCommit,'c66c08e9dc3d026d3851b114831b97e39b3e89f3');
assert.equal(comparison.referenceCommit,'b583a440c3300669c72a6fd42c02782cd92e6592');
assert.equal(comparison.status,'FAIL');
assert.equal(comparison.outputFiles,0);
const originalExit = recordExit({status:comparison.exitCode},comparison.log);
assert.equal(originalExit.logSha256,comparison.logSha256);
assert.equal(originalExit.completedCycles,0);
assert.equal(originalExit.exitHex,'0xC0000005');
assert.throws(() => checkAttempt(originalExit,undefined,comparison.activeCommit,gate,profile),/0xC0000005/);

// Reject a native exit after the raw-result progress event even if prior
// warmups succeeded. Neither a debugger session nor CPU diagnostics qualify it.
const rawResult = read('verification/evidence/phase21/diagnostics/windows-688834f9.json');
assert.equal(rawResult.summary.candidate,'688834f98ce0f77cc4d2aaa5802ec7907530ce63');
assert.equal(rawResult.summary.status,'FAIL');
assert.deepEqual(rawResult.summary.flags,profile);
assert.equal(rawResult.summary.attempts.length,1);
const rawFault = rawResult.summary.attempts[0];
const rawExit = recordExit({status:rawFault.exitCode},rawResult.failedProcessLog);
assert.equal(rawExit.logSha256,rawFault.logSha256);
assert.equal(rawExit.completedCycles,3);
assert.equal(rawExit.completedCancellations,0);
const rawLast = rawResult.failedProcessLog.trimEnd().split('\n').at(-1);
assert.ok(rawLast.startsWith(tracePrefix));
assert.deepEqual(JSON.parse(rawLast.slice(tracePrefix.length)),rawResult.last);
assert.deepEqual([rawResult.last.cycle,rawResult.last.caseId,rawResult.last.stage],[3,'M-DIRECT','analysis-result']);
assert.throws(() => checkAttempt(rawExit,undefined,rawResult.summary.candidate,gate,profile),/0xC0000005/);
assert.ok(rawResult.diagnostics.attempts.every(row => row.status === 'FAIL' && row.maxProgressGapMs > 1000));

const pass = recordExit({ status: 0 }, log);
assert.equal(pass.exitHex, '0x00000000');
checkAttempt(pass, report, expected, gate, profile);
const result = recordExit({ status: -1073741819 }, log.split('M cycle 4')[0]);
assert.equal(result.exitHex, '0xC0000005');
assert.equal(result.lastCompletedCycle, 3);
assert.equal(result.completedCycles, 4);
assert.equal(result.completedCancellations, 0);
assert.throws(() => checkAttempt(result, undefined, expected, gate, profile), /0xC0000005/);
assert.deepEqual(cleanEnvironment({ Path: 'kept', NODE_OPTIONS: '--no-warnings',
  node_debug: 'opt', NODE_NO_WARNINGS: '1', V8_OPTIONS: '--prof', _NO_DEBUG_HEAP: '1' }), { Path: 'kept' });
for (const invalid of [
  recordExit({ status: 1 }, log), recordExit({ status: 0 }, ''), recordExit({ status: 0 }, log.slice(0,-47)),
  recordExit({ status: 0, signal: 'SIGTERM' }, log),
  recordExit({ status: null, error: { code: 'ETIMEDOUT' } }, log),
]) assert.throws(() => checkAttempt(invalid, report, expected, gate, profile));
assert.throws(() => checkAttempt(pass, undefined, expected, gate, profile));
assert.throws(() => checkAttempt(pass, report, 'f'.repeat(40), gate, profile));
assert.throws(() => checkAttempt(pass, report, expected, gate, []));
console.log('PASS supervised M lifecycle, native exit, partial log, wrong revision and profile checks');
