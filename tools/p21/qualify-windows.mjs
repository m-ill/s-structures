// Run the Windows M protocol in three fresh processes. The parent records a
// native crash even if the child cannot write its normal JSON report.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { manifestPath, sha256 } from './regression-evidence.mjs';
import { verifyMediumNode } from './verify-medium-node.mjs';
import { checkout, verifyNodeSeries } from './release-evidence.mjs';

const read = file => JSON.parse(readFileSync(file));
const save = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const now = () => new Date().toISOString();
const head = () => execFileSync('git', ['rev-parse', 'HEAD'], { windowsHide: true, encoding: 'utf8' }).trim();
const measure = 'tools/p21/medium-node.mjs';

export function recordExit(exit, output) {
  const status = Number.isInteger(exit.status) ? exit.status : null;
  const cycles = [...output.matchAll(/^M cycle (\d+) elapsed ms /gm)].map(match => Number(match[1]));
  return {
    exitCode: status,
    exitHex: status == null ? null : '0x' + (status >>> 0).toString(16).toUpperCase().padStart(8, '0'),
    errorCode: exit.error?.code || null, signal: exit.signal || null,
    lastCompletedCycle: cycles.at(-1) ?? null, completedCycles: cycles.length,
    completedCancellations: [...output.matchAll(/^M cancellation /gm)].length,
    logSha256: sha256(output),
  };
}

export function checkAttempt(exit, report, candidate, gate, flags) {
  assert.equal(exit.exitCode, 0, 'M process failed: ' + (exit.exitHex || exit.errorCode || exit.signal));
  assert.equal(exit.signal, null);
  assert.equal(exit.errorCode, null);
  assert.equal(exit.completedCycles, 8);
  assert.equal(exit.lastCompletedCycle, 7);
  assert.equal(exit.completedCancellations, 3);
  assert.equal(report.candidate, candidate);
  assert.deepEqual(report.environment.flags, flags);
  assert.deepEqual(report.verifiedGitObjects, gate.verifiedGitObjects);
  assert.equal(report.fixtureSha256, gate.inputs.fixtureSha256);
  assert.equal(verifyMediumNode(report), true);
}

export function cleanEnvironment(env) {
  // Neither inherit V8 switches nor disable the child's normal warnings.
  return Object.fromEntries(Object.entries(env).filter(([name]) =>
    !/^(?:NODE_|V8_|_NO_DEBUG_HEAP$)/i.test(name)));
}

function run(directory, defaults) {
  assert.deepEqual([process.platform, process.arch, process.versions.node], ['win32', 'x64', '24.16.0']);
  const candidate = head();
  const gate = checkout(read(manifestPath));
  assert.equal(gate.source.commit, candidate);
  const flags = defaults ? [] : ['--no-maglev'];
  const env = cleanEnvironment(process.env);
  const info = {
    schema: 'p21-windows-series-v1', candidate, startedAt: now(),
    node: process.version, v8: process.versions.v8, flags, runtimeSha256: sha256(readFileSync(process.execPath)),
    controllerSha256: sha256(readFileSync(new URL(import.meta.url))), toolSha256: sha256(readFileSync(measure)),
    attempts: [],
  };
  const reports = [];
  mkdirSync(dirname(directory), { recursive: true });
  mkdirSync(directory); // A previous failure must never be overwritten.
  save(join(directory, 'start.json'), info);
  try {
    for (let n = 1; n <= 3; n++) {
      const stem = join(directory, 'measurement-' + n);
      const report = stem + '.json', log = stem + '.log';
      const attempt = { index: n, startedAt: now(), status: 'RUNNING' };
      info.attempts.push(attempt);
      save(stem + '-start.json', attempt);
      console.log('Starting M process', n, candidate, flags.join(' ') || 'default');
      try {
        const fd = openSync(log, 'wx');
        let exit;
        try {
          exit = spawnSync(process.execPath, [...flags, measure, report], {
            windowsHide: true, env, stdio: ['ignore', fd, fd], timeout: 15 * 60 * 1000,
          });
        } finally { closeSync(fd); }
        Object.assign(attempt, recordExit(exit, readFileSync(log, 'utf8')));
        // A native process exit can bypass all JS exception and finally handlers.
        // Report the original error before trying to read a possibly absent file.
        assert.equal(attempt.exitCode, 0, 'M process failed: ' +
          (attempt.exitHex || attempt.errorCode || attempt.signal));
        const data = read(report);
        attempt.reportSha256 = sha256(readFileSync(report));
        assert.equal(head(), candidate);
        checkAttempt(attempt, data, candidate, gate, flags);
        reports.push(data);
        attempt.summary = data.summary;
        attempt.status = 'PASS';
      } finally {
        if (attempt.status === 'RUNNING') attempt.status = 'FAIL';
        attempt.finishedAt = now();
        save(stem + '-exit.json', attempt);
        console.log(JSON.stringify(attempt));
      }
    }
    info.verified = verifyNodeSeries(reports, gate.inputs, defaults);
    assert.deepEqual(checkout(read(manifestPath)), gate);
    info.status = 'PASS';
  } catch (error) {
    info.status = 'FAIL';
    info.failure = error.message.slice(0, 400);
    throw error;
  } finally {
    info.finishedAt = now();
    save(join(directory, 'summary.json'), info);
  }
  console.log('PASS Windows M protocol', JSON.stringify(info.verified));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, profile, ...extra] = process.argv.slice(2);
  assert.ok(out && (!profile || profile === '--default') && !extra.length,
    'Usage: node tools/p21/qualify-windows.mjs NEW_OUTPUT_DIRECTORY [--default]');
  run(resolve(out), profile === '--default');
}
