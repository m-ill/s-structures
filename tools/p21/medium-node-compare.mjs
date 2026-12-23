// node --no-maglev tools/p21/medium-node-compare.mjs tmp/p21/<new-directory> [--head]
// One independent replay of two immutable runtimes. The compressed payloads stay
// local. Neither execution contributes to the performance series.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { nodeSource, sha256 } from './medium-node-source.mjs';
import { caseIds, createMeasurement, omittedTimings } from './medium-node-workflow.mjs';

const [folder, option, ...extra] = process.argv.slice(2);
assert.ok(folder && !extra.length, 'NEW_DIRECTORY_REQUIRED');
assert.ok(option === undefined || option === '--head', 'EXPECTED_OPTIONAL_HEAD');
const head = option === '--head';
assert.equal(process.versions.node, '24.16.0');
assert.deepEqual(process.execArgv, ['--no-maglev']);
mkdirSync(folder);

async function replay(name, mode) {
  const source = nodeSource(mode);
  const values = {}, digests = {};
  try {
    const measurement = await createMeasurement(source.base, (id, normalized) => {
      const raw = JSON.stringify(normalized, (k, v) => omittedTimings.includes(k) ? undefined : v);
      digests[id] = sha256(raw);
      writeFileSync(join(folder, name + '-' + id + '.json.gz'), gzipSync(raw), { flag: 'wx' });
      values[id] = JSON.parse(raw);
    });
    const cycle = await measurement.cycle(0, false);
    assert.equal(cycle.disposeUsedBytes, 0);
    assert.deepEqual(cycle.steps.map(s => s.caseId), caseIds);
    const signatures = cycle.steps.map(({ caseId, ok, audit, complete, payloadSha256, parityHash }) => {
      assert.ok(ok && audit && complete);
      assert.equal(payloadSha256, digests[caseId]);
      return { caseId, payloadSha256, parityHash };
    });
    const direct = values['M-DIRECT'].pDelta.byCombo.DW;
    assert.equal(direct.stability.critical.criticalLoadFactor, 673.231689453125);
    assert.ok(direct.convergence.converged && direct.result.recovery.qualified);
    assert.deepEqual(direct.steps.map(s => [s.lambda, s.iterations.length]),
      [[0.25, 2], [0.5, 3], [0.75, 3], [1, 3]]);
    console.log('Replayed', source.identity.candidate);
    return { source: { ...source.identity, signatures }, values, direct, first: values['M-FIRST'].byCombo.DW };
  } finally {
    source.cleanup();
  }
}

const actions = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'];
const reactions = ['rx', 'ry', 'rz', 'rmx', 'rmy', 'rmz'];
function physical(combo) {
  assert.equal(combo.summary.equilibriumStatus, 'PASS');
  const ids = (table, size) => {
    const keys = Object.keys(table).sort();
    assert.equal(keys.length, size);
    return keys;
  };
  const nodes = ids(combo.disp, 125), supports = ids(combo.reactions, 25), members = ids(combo.memberResults, 260);
  const vector = (list, n) => {
    assert.ok(Array.isArray(list) && list.length === n && list.every(Number.isFinite));
    return list;
  };
  const rows = members.map(id => combo.memberResults[id]);
  return {
    labels: { nodes, supports, members, stations: rows.map(r => vector(r.xs, 21)) },
    data: {
      displacements: nodes.flatMap(id => vector(combo.disp[id], 6)),
      reactions: supports.flatMap(id => vector(reactions.map(k => combo.reactions[id][k]), 6)),
      endActions: rows.flatMap(r => vector(r.end, 12)),
      sectionActions: rows.flatMap(r => actions.flatMap(k => vector(r[k], 21))),
    },
  };
}

function compare(a, b, limits) {
  const left = physical(a), right = physical(b);
  assert.deepEqual(left.labels, right.labels);
  return Object.fromEntries(Object.keys(left.data).map((key, i) => {
    const values = left.data[key], other = right.data[key];
    assert.equal(values.length, other.length);
    const maximum = values.reduce((m, v, j) => Math.max(m, Math.abs(v - other[j])), 0);
    assert.ok(maximum <= limits[i], key + ' changed by ' + maximum);
    return [key, { count: values.length, maxAbsoluteDelta: maximum, limit: limits[i] }];
  }));
}

const original = await replay('original', 'baseline');
const revised = await replay('revised', head ? 'qualification' : 'reference');
assert.equal(original.source.fixtureSha256, revised.source.fixtureSha256);
const models = {};
for (const id of caseIds) {
  assert.deepEqual(original.values[id].model, revised.values[id].model);
  models[id] = sha256(JSON.stringify(revised.values[id].model));
}
const seed = revised.direct.linear;
assert.equal(seed.solver.sparse.fallbackCount, 1);
assert.deepEqual(seed.solver.sparse.fallbackReasons, ['REDUCED_REACTION_RECOVERY_RESIDUAL']);
assert.deepEqual(seed.solver.executionMethods, ['scaled-sparse-ldlt']);
assert.deepEqual(physical(seed), physical(revised.first));
const amplificationDelta = Math.abs(original.direct.amplification - revised.direct.amplification);
assert.ok(amplificationDelta <= 1e-9);
for (const result of [original.direct, revised.direct]) {
  const { nodeId, component } = result.amplificationTrace.governing;
  assert.deepEqual([nodeId, component], ['N2-0-0', 'ux']);
}
// Fixed fixture only, units m, rad, kN, kN.m. Only the rejected intermediate
// ICCG seed is recomputed. Its replacement must also match FIRST exactly.
const comparison = {
  first: compare(original.first, revised.first, [0, 1e-12, 0, 0]),
  seed: compare(original.direct.linear, seed, [1e-12, 1e-6, 1e-6, 1e-6]),
  direct: compare(original.direct.result, revised.direct.result, [0, 0, 0, 0]),
  amplificationDelta,
};
const checker = fileURLToPath(new URL('./check-medium-frame.py', import.meta.url));
const independent = JSON.parse(execFileSync('python', [checker, folder],
  { windowsHide: true, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1', PYTHONOPTIMIZE: '0' } }));
const evidence = {
  version: 'p21-medium-comparison-v1', node: process.versions.node,
  original: original.source, revised: revised.source, models, comparison,
  checkerSha256: sha256(readFileSync(checker, 'utf8').replaceAll('\r\n', '\n')), independent,
};
if (head) {
  evidence.sourceSha256 = sha256(JSON.stringify(revised.source));
  evidence.runnerSha256 = sha256(readFileSync(new URL(import.meta.url), 'utf8').replaceAll('\r\n', '\n'));
}
writeFileSync(join(folder, head ? 'medium-current-comparison.json' : 'medium-comparison.json'),
  JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
console.log('PASS immutable medium fixture comparison and independent frame solution');
