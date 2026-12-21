// The download is untrusted data. Derive all file names from the committed test
// manifest, never execute artifact content, and never follow links within it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const manifestPath = 'verification/specs/phase21/tests.json';
export const platforms = { linux: 'phase21-ubuntu-latest', win32: 'phase21-windows-latest' };
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function readRegular(file, limit = 4 * 1024 ** 2) {
  const stat = lstatSync(file);
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= limit, 'Invalid evidence file ' + file);
  return readFileSync(file);
}

export function verifyRegression(report, platform, source, manifest, readLog) {
  assert.ok(Object.hasOwn(platforms, platform));
  assert.equal(report.version, 'p19-validation-v1');
  assert.match(source.commit, /^[a-f0-9]{40}$/);
  assert.match(source.tree, /^[a-f0-9]{40}$/);
  assert.deepEqual(report.source, { commit: source.commit, tree: source.tree, trackedChanges: '' });
  assert.deepEqual(report.runtime, { node: 'v24.16.0', platform, arch: 'x64' });
  assert.equal(report.manifestPath, manifestPath);
  assert.equal(report.manifestHash, sha256(JSON.stringify(manifest)));
  assert.equal(report.scope, manifest.scope);
  assert.match(report.sourceArchiveSha256, /^[a-f0-9]{64}$/);
  assert.ok(Date.parse(report.startedAt) < Date.parse(report.completedAt));
  const n = manifest.tests.length;
  assert.ok(n >= 142 && new Set(manifest.tests).size === n, 'Missing or duplicate regression cases');
  assert.deepEqual([report.planned, report.executed, report.passed, report.failed, report.results.length],
    [n, n, n, 0, n], 'Regression count mismatch');
  for (const [i, test] of manifest.tests.entries()) {
    assert.match(test, /^(?:tests|verification\/harnesses)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.mjs$/);
    const log = String(i + 1).padStart(2, '0') + '-' + test.split('/').at(-1) + '.log';
    const row = report.results[i];
    assert.equal(row.test, test, 'Different test or order at ' + log);
    assert.equal(row.log, log);
    assert.equal(row.status, 'PASS', test);
    assert.equal(row.exitCode, 0, test);
    assert.equal(row.signal, null, test);
    assert.equal(row.timeoutMs, manifest.testTimeoutMs?.[test] ?? 180000, test);
    assert.match(row.sha256, /^[a-f0-9]{64}$/);
    if (readLog) assert.equal(sha256(readLog(log)), row.sha256, 'Log mismatch ' + log);
  }
  return n;
}

export function verifyDownloaded(root, source, manifest) {
  const verified = {};
  for (const [platform, name] of Object.entries(platforms)) {
    const folder = join(root, name);
    assert.ok(lstatSync(folder).isDirectory(), 'Missing artifact ' + name);
    const report = JSON.parse(readRegular(join(folder, 'validation.json')));
    verified[platform] = verifyRegression(report, platform, source, manifest,
      log => readRegular(join(folder, log), 64 * 1024 ** 2));
  }
  return verified;
}
