import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const reconstructionSha256 = 'd0fb7610030299965c351451a6b52be620b5b020d2d6ac427b2c8d88deedf64a';
export const archivedPilotSha256 = '703f4bb77e433b1027289762903c40f95f9aeb800078335d8ad3670f82af95fc';
export const formats = ['html', 'json', 'csv'];
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const digest = value => sha256(JSON.stringify(value));
export const isDigest = value => typeof value === 'string' && /^[\da-f]{64}$/.test(value);
export const rawUnits = {length:'m', displacement:'m', rotation:'rad', force:'kN', moment:'kN.m'};
const near = (actual, expected, tolerance, label) =>
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance, label);

export function checkBook(m) {
  assert.deepEqual([m.nodes.length, m.members.length, m.loads.length, m.loadCombinations.length,
    m.diaphragms.length, m.diaphragms.filter(d => d.type === 'rigid').length], [24, 39, 138, 20, 3, 3]);
  assert.equal(m.analysisSettings.includeSelfWeight, false);
  const cases = m.analysisCases.filter(c => c.kind === 'static');
  assert.equal(cases.length, 22);
  assert.equal(new Set(cases.map(c => c.id)).size, 22);
  assert.equal(new Set(m.loadCombinations.map(c => c.id)).size, 20);
  for (const combo of m.loadCombinations) {
    assert.ok(cases.some(c => c.id === 'A-' + combo.id && c.settings.comboId === combo.id && c.settings.pDeltaMethod === 'off'));
  }
  for (const axis of ['X','Y']) assert.ok(cases.some(c => c.id === 'A-DIRECT-' + axis &&
    c.settings.comboId === 'MAX-E' + axis + '-P' && c.settings.pDeltaMethod === 'direct'));
  return cases;
}

// Compute physical X/Y/Z forces from the Book independently of the solver.
export function appliedLoads(model) {
  const nodes = new Map(model.nodes.map(n => [n.id, n]));
  const lengths = new Map(model.members.map(({id,n1,n2}) => [id, Math.hypot(
    ...['x','y','z'].map(axis => nodes.get(n1)[axis] - nodes.get(n2)[axis]))]));
  const loads = new Map(model.loadCases.map(c => [c.id, [0,0,0]]));
  for (const load of model.loads) {
    assert.match(load.dir, /^[+-][xyz]$/);
    assert.ok(['nodal','udl'].includes(load.type));
    const magnitude = load.type === 'udl' ? load.w * lengths.get(load.member) : load.P;
    assert.ok(Number.isFinite(magnitude));
    loads.get(load.case)['xyz'.indexOf(load.dir[1])] += magnitude * (load.dir[0] === '-' ? -1 : 1);
  }
  const result = Object.fromEntries(model.loadCombinations.map(({id,factors}) => [id,
    [0,1,2].map(i => Object.entries(factors).reduce((sum,[key,factor]) => sum + loads.get(key)[i] * factor, 0))]));
  near(result['D-ONLY'][2], -1220.328, 1e-9, 'D dead load sum');
  near(result['SLS-G'][2], -1436.328, 1e-9, 'D + L + S sum');
  return result;
}

export function checkSolves(model, rows) {
  assert.ok(rows.every(row => typeof row.analysisRunId === 'string' && row.analysisRunId.length > 0));
  assert.equal(new Set(rows.map(r => r.analysisRunId)).size, rows.length);
  return checkProjection(model,rows);
}

// Public projections deliberately omit time-dependent run IDs. The local
// execution path additionally checks each ID via checkSolves and WebMCP.
export function checkProjection(model, rows) {
  const cases = checkBook(model), loads = appliedLoads(model);
  assert.equal(rows.length, cases.length);
  assert.equal(new Set(rows.map(r => r.caseId)).size, cases.length);
  const byId = new Map(rows.map(r => [r.caseId,r]));
  for (const {id,settings} of cases) {
    const r = byId.get(id);
    assert.ok(r && isDigest(r.inputHash));
    assert.equal(r.comboId, settings.comboId);
    assert.equal(r.method, settings.pDeltaMethod);
    assert.equal(r.executionStatus, 'completed');
    assert.equal(r.status, 'ok');
    assert.equal(r.qualification, 'candidate');
    assert.equal(r.designTransferAllowed, false);
    assert.equal(r.executedTarget, 'cpu');
    assert.equal(r.stale, false);
    if (r.method === 'direct') assert.equal(r.converged, true);
    for (const field of ['disp','memberResults','reactions']) assert.ok(isDigest(r.hashes[field]));
    assert.ok(r.dmax > 0 && Number.isFinite(r.dmax));
    near(r.rigidTranslationError, 0, 1e-9, 'rigid translation');
    near(r.rigidRotationError, 0, 1e-10, 'rigid rotation');
    loads[r.comboId].forEach((f,i) => near(r.reactions[i], -f, 1e-8 * Math.max(1, Math.abs(f)), 'global reaction sum'));
  }
  const ratio = byId.get('A-ULS-G1').dmax / byId.get('A-D-ONLY').dmax;
  near(ratio, 1.4, 1e-9, 'D linearity');
  for (const axis of ['X','Y']) {
    const second = byId.get('A-DIRECT-' + axis), first = byId.get('A-MAX-E' + axis + '-P');
    assert.ok(second.dmax > first.dmax, 'stable frame Direct amplification');
  }
  return ratio;
}

export function reviewSources(rows) {
  const sources = new Map();
  for (const row of rows) {
    if (row.method === 'direct' || !sources.has(row.comboId)) {
      sources.set(row.comboId, {analysisRunId: row.analysisRunId, comboId: row.comboId});
    }
  }
  assert.equal(sources.size, 20);
  return [...sources.values()];
}

export function checkReadout(row, displayed) {
  for (const key of ['caseId','analysisRunId','inputHash','comboId']) assert.equal(displayed.result[key], row[key]);
  assert.equal(displayed.result.designTransferAllowed, false);
  assert.equal(displayed.selectedCombo, row.comboId);
  const value = row.method === 'direct' ? row.amplification : row.dmax * 1000;
  near(displayed.value, value, 0.0005 + Number.EPSILON * Math.abs(value), 'UI rounding');
}

export function checkSave(saved, inspected, restored, inputHash, designRunId) {
  assert.ok(isDigest(saved.sha256) && saved.byteLength > 0);
  for (const r of [saved, inspected, restored]) {
    assert.equal(r.ok, true);
    assert.equal(r.sha256, saved.sha256);
    assert.equal(r.projectId, saved.projectId);
    assert.deepEqual(r.designRunIds, [designRunId]);
  }
  for (const r of [saved, inspected]) {
    assert.equal(r.durable, true);
    assert.equal(r.byteLength, saved.byteLength);
    assert.deepEqual(r.interruptedJobs, []);
  }
  assert.equal(restored.inputIdentity.inputHash, inputHash);
}

export function checkArtifact(bytes, manifest, format, snapshot) {
  assert.ok(bytes.length > 0 && isDigest(snapshot));
  assert.equal(manifest.reportSnapshotHash, snapshot);
  assert.equal(manifest.format, format);
  assert.equal(manifest.completeness, 'complete');
  assert.equal(manifest.encoding, 'UTF-8');
  assert.equal(manifest.byteLength, bytes.length);
  assert.equal(manifest.totalCharacters, bytes.toString('utf8').length);
  assert.equal(sha256(bytes), manifest.sha256);
}

// Job IDs, timestamps and byte hashes of independent reports are run-specific.
// Keep every physical group, case hash, status, check, unit and qualification.
export function comparable({inputIdentity, units, capabilities, rows, review}) {
  return {inputIdentity, units, capabilities,
    rows: rows.map(({analysisRunId, ...r}) => r),
    review: {checks:review.checks, summary:review.summary, qualification:review.qualification,
      designTransferAllowed:review.designTransferAllowed, executionStatus:review.executionStatus,
      units:review.units, capability:review.capability}};
}
