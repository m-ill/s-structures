import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stableHash } from '../../src/core/stableHash.js';
import {
  buildM1XvalReferenceArtifacts, createXvalCaseDefinitions, runXvalSuite, xvalScalarRelativeError,
} from '../index.js';

const runner = fileURLToPath(import.meta.url);
const modalMetrics = new Set(['modal.period1', 'modal.period2', 'modal.period3',
  'modal.massRatioX1', 'modal.massRatioX2', 'modal.massRatioX3']);

if (process.argv[1] === runner && process.argv[2] === '--canonical') {
  assert.ok(process.execArgv.includes('--jitless'));
  const cases = createXvalCaseDefinitions();
  const artifacts = buildM1XvalReferenceArtifacts(cases);
  process.stdout.write(JSON.stringify(runXvalSuite({ cases, artifacts })));
}

// Node/V8 may produce different low bits in the XV-02 eigensolve under
// optimization. The evidence contract checks every canonical JSON field
// against its archive. Verify each production record before comparing reports.
function verifyReport(report) {
  const { artifactHash, ...core } = report;
  assert.equal(artifactHash, stableHash(core).slice(0, 24), 'Invalid M1 report hash');
  assert.equal(core.status, 'OK');
  const count = new Set();
  for (const entry of core.cases) for (const row of entry.records) {
    assert.ok(Number.isFinite(row.computed) && Number.isFinite(row.reference), row.metric);
    const error = xvalScalarRelativeError(row.computed, row.reference, row.details.scale);
    assert.equal(row.relError, error, row.metric + ' error');
    assert.ok(error <= row.tolerance, row.metric + ' exceeds its reference criterion');
    assert.equal(row.status, 'OK', row.metric);
    if (entry.caseId === 'XV-02' && modalMetrics.has(row.metric)) {
      assert.ok(!count.has(row.metric));
      count.add(row.metric);
    }
  }
  assert.deepEqual(count, modalMetrics);
  return core;
}

export function assertM1RuntimeParity(production, canonical) {
  const runtime = structuredClone(verifyReport(production));
  const expected = verifyReport(canonical);
  const actualRows = runtime.cases.find(entry => entry.caseId === 'XV-02').records;
  const expectedRows = expected.cases.find(entry => entry.caseId === 'XV-02').records;
  for (const key of modalMetrics) {
    const actual = actualRows.find(row => row.metric === key);
    const reference = expectedRows.find(row => row.metric === key);
    assert.ok(Math.abs(actual.computed - reference.computed) <= 64 * Number.EPSILON * Math.abs(reference.computed),
      'XV-02 optimized and interpreter results diverge for ' + key);
    // Only these two fields were compared numerically above. All other fields,
    // including the static response, thresholds and qualification, stay exact.
    actual.computed = reference.computed;
    actual.relError = reference.relError;
  }
  assert.deepEqual(runtime, expected, 'M1 production and canonical evidence differ');
}

export function verifiedM1CrossValidation(production) {
  const canonical = JSON.parse(execFileSync(process.execPath, ['--jitless', runner, '--canonical'], {
    encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }));
  assertM1RuntimeParity(production, canonical);
  return canonical;
}
