// Reconcile the parent process's exit observations with each independently
// verified child measurement. A partial transcript cannot substitute for either.
import assert from 'node:assert/strict';
import { readRegular, sha256 } from './regression-evidence.mjs';

const runtimeDigest = 'b3094d0b49f9ad602262a9921551737bb97637c05dd357a06ae98188d7290aa3';
const timestamp = value => Date.parse(value);

export function verifyWindowsProcesses(series, controlled, defaults) {
  assert.equal(series.schema, 'p21-windows-observations-v1');
  const controller = sha256(readRegular('tools/p21/qualify-windows.mjs'));
  let previous = 0, total = 0;
  for (const [key, runs, flags] of [['controlled', controlled, ['--no-maglev']], ['default', defaults, []]]) {
    const { summary, logs } = series[key];
    assert.equal(summary.schema, 'p21-windows-series-v1');
    assert.equal(summary.candidate, runs[0].candidate);
    assert.equal(summary.status, 'PASS');
    assert.equal(summary.controllerSha256, controller);
    assert.equal(summary.runtimeSha256, runtimeDigest);
    assert.equal(summary.toolSha256, runs[0].toolSha256['medium-node.mjs']);
    assert.equal(summary.node, 'v' + runs[0].environment.node);
    assert.equal(summary.v8, runs[0].environment.v8);
    assert.deepEqual(summary.flags, flags);
    assert.equal(summary.attempts.length, 3);
    assert.equal(logs.length, 3);
    assert.deepEqual(summary.verified, { processes: 3, workers: 33 });
    assert.ok(previous <= timestamp(summary.startedAt));
    previous = timestamp(summary.startedAt);
    for (const [i, attempt] of summary.attempts.entries()) {
      const run = runs[i], log = logs[i];
      assert.equal(attempt.index, i + 1);
      assert.equal(attempt.status, 'PASS');
      assert.equal(attempt.exitCode, 0);
      assert.equal(attempt.exitHex, '0x00000000');
      assert.equal(attempt.signal, null);
      assert.equal(attempt.errorCode, null);
      assert.equal(attempt.reportSha256, sha256(JSON.stringify(run, null, 2) + '\n'));
      assert.equal(attempt.logSha256, sha256(log));
      assert.deepEqual(attempt.summary, run.summary);
      assert.deepEqual([attempt.completedCycles, attempt.lastCompletedCycle, attempt.completedCancellations],
        [8, 7, 3]);
      assert.ok(previous <= timestamp(attempt.startedAt) && timestamp(attempt.startedAt) <= timestamp(run.startedAt)
        && timestamp(run.startedAt) < timestamp(run.finishedAt) && timestamp(run.finishedAt) <= timestamp(attempt.finishedAt));
      previous = timestamp(attempt.finishedAt);
      const lines = log.trimEnd().split(/\r?\n/);
      assert.deepEqual(lines.filter(s => s.startsWith('M cycle ')), run.cycles.map(row =>
        'M cycle ' + row.index + ' elapsed ms ' + row.elapsedMs + ' largest gap ms ' + row.maxProgressGapMs));
      assert.deepEqual(lines.filter(s => s.startsWith('M cancellation ')), run.cancellations.map(row =>
        'M cancellation ' + row.targetStage + ' worker stopped ms ' + row.workerStoppedMs));
      assert.deepEqual(JSON.parse(lines.at(-1)), { ok: true, checks: run.checks, summary: run.summary });
      assert.doesNotMatch(log, /DeprecationWarning|ExperimentalWarning|Warning:|##\[(?:warning|error)\]/i);
      total++;
    }
    assert.ok(previous <= timestamp(summary.finishedAt));
    previous = timestamp(summary.finishedAt);
  }
  assert.equal(total, 6);
  return { verifiedProcessExits: total, failed: 0 };
}
