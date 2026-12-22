import assert from 'node:assert/strict';
import {
  completeSnapshot, percentile95, progress, protocol, summarizeCycle, summarizeReport, trend,
} from '../tools/p21/medium-browser-protocol.mjs';
import { balanced, compareFirstOrder, matchProfile } from '../tools/p21/medium-browser-reference.mjs';

// Test the gate itself without installing a browser in the default test job.
const settings = protocol('long');
assert.equal(settings.schema, 'p21-medium-browser-v2');
assert.deepEqual([settings.warmup, settings.measured], [10, 30]);
assert.equal(protocol('smoke').diagnostic, true);
assert.equal(protocol('diagnostic').diagnostic, true);
assert.equal(percentile95(Array.from({ length: 20 }, (_, i) => i + 1)), 19);
assert.equal(percentile95([1, NaN]), null);
assert.equal(trend([1, 2]).ok, false);
const slope = n => Array.from({ length: 30 }, (_, i) => 1e6 + n * i);
assert.equal(trend(slope(32768)).ok, true);
assert.equal(trend(slope(32769)).ok, false);
assert.equal(trend(slope(-100)).ok, true);
assert.equal(trend([...slope(0), NaN]).ok, false);

const messages = [
  { at: 0, event: 'started', stage: 'solve' },
  { at: 50, event: 'progress', stage: 'contract-ready' },
  { at: 100, event: 'progress', stage: 'complete' },
  { at: 1101, event: 'completed', stage: 'results' },
].map((row, index) => ({ ...row, job: 'J1', caseId: 'M-FIRST', target: 'cpu', progress: index / 3 }));
const checkProgress = events => progress(events, ['M-FIRST'], 'completed');
assert.equal(checkProgress(messages).worst.ms, 1001);
assert.equal(checkProgress(messages.slice(1)).ok, false);
assert.equal(checkProgress(messages.slice(0, -1)).ok, false);
assert.equal(checkProgress(messages.filter(r => r.event !== 'progress')).ok, false);
assert.equal(progress(messages, ['M-FIRST'], 'completed', { started: 0, elapsedMs: 4000 }).worst.ms, 2899);

function snapshot(ids) {
  const targets = { targetIds: ids, sessionIds: ids, playwrightCount: ids.length };
  const heap = { usedSize: 100, totalSize: 200, backingStorageSize: 20, embedderHeapUsedSize: 10 };
  const isolates = ['page', ...ids].map((id, index) => ({
    targetId: id, type: index ? 'worker' : 'page', isolateId: 'v8-' + id, heap,
  }));
  const aggregate = Object.fromEntries(Object.entries(heap).map(([key, v]) => [key, v * isolates.length]));
  const sample = { isolates, aggregate };
  return { before: targets, after: targets, natural: sample, forced: structuredClone(sample) };
}
const both = ['A', 'B'];
assert.equal(completeSnapshot(snapshot(both), both), true);
assert.equal(completeSnapshot(snapshot(['A']), both), false);
const omitted = snapshot(both);
omitted.forced.isolates.pop();
assert.equal(completeSnapshot(omitted, both), false);
const duplicate = snapshot(both);
duplicate.forced.isolates[2].isolateId = 'v8-A';
assert.equal(completeSnapshot(duplicate, both), false);
const summed = snapshot(both);
summed.forced.aggregate.usedSize -= 100;
assert.equal(completeSnapshot(summed, both), false);
assert.equal(completeSnapshot(snapshot([]), []), true);

const cold = { parityHash: 'a'.repeat(64), pivotRatio: 0.11 };
const warm = { parityHash: 'b'.repeat(64), pivotRatio: 0.12 };
const reference = {
  profiles: { cold: { step: cold }, warm: { step: warm } },
  valid: true, channel: 'chrome', version: 'test', fixtureSha256: 'fixture',
};
assert.equal(matchProfile(cold, reference), 'cold');
assert.equal(matchProfile(warm, reference), 'warm');
assert.equal(matchProfile({ ...warm, pivotRatio: cold.pivotRatio }, reference), null);
const factors = {
  precision: 'f64', available: true, createdCount: 0, disposedCount: 0, liveCount: 0, wasmLiveHandleCount: 0,
};
assert.equal(balanced(factors), true);
assert.equal(balanced({ ...factors, createdCount: 1 }), false);
assert.equal(balanced({ ...factors, wasmLiveHandleCount: 1 }), false);

// All stations and all components participate, including the last station of
// the last member. Only support reactions have an absolute tolerance.
const rows = (length, make) => Object.fromEntries(Array.from({ length }, (_, i) => [i, make(i)]));
const forces = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'];
const original = {
  disp: rows(125, () => Array(6).fill(0)),
  members: rows(260, () => Object.fromEntries(['xs', ...forces].map(key =>
    [key, Array.from({ length: 21 }, (_, i) => i)]))),
  reactions: rows(25, () => ({ rx: 0, ry: 0, rz: 0, rmx: 0, rmy: 0, rmz: 0 })),
};
const atLimit = structuredClone(original);
atLimit.reactions[24].rmz = 1e-12;
assert.deepEqual(compareFirstOrder(original, atLimit), {
  compared: { disp: 750, stations: 5460, forces: 32760, reactions: 150 },
  maxAbs: { disp: 0, stations: 0, forces: 0, reactions: 1e-12 },
});
for (const mutate of [
  data => { data.disp[124][5] = 1e-16; },
  data => { data.disp[0][0] = NaN; },
  ...['xs', ...forces].map(key => data => { data.members[259][key][20] += 1e-13; }),
  data => { data.members[10].Tq.pop(); },
  data => { data.members.other = data.members[100]; delete data.members[100]; },
  data => { data.reactions[24].rmz = -1.001e-12; },
  data => { data.reactions[0].rx = Infinity; },
  data => { delete data.reactions[12].rmy; },
]) {
  const modified = structuredClone(original);
  mutate(modified);
  assert.throws(() => compareFirstOrder(original, modified), assert.AssertionError, String(mutate));
}

const frames = { visible: true, intervals: [17, 18] };
const ledger = { peakBytes: 1024, totalBytes: 0, owners: {}, quarantinedOwners: {} };
const stop = {
  warmup: false, natural: [{ samples: 3, errors: [] }, { samples: 2, errors: [] }],
  factors, settled: snapshot(['A']), live: snapshot(['A']), disposed: snapshot([]),
  release: {
    ledger, published: [], cache: { entries: 0, bytes: 0, pending: 0, activeWork: 0, cancellationPending: 0 },
  },
  workers: [{
    discovered: true, destroyed: true, type: 'worker', url: '/analysisWorker.js',
    targetId: 'A', attachedAtMs: 0, detachedAtMs: 50, isolateId: 'v8-A',
    initialHeap: { usedSize: 100 }, forcedGcCount: 2,
  }],
  cancelled: {
    targetStage: 'contract-ready', sent: 150, delayMs: 100, before: { status: 'running' },
    ackMs: 0.5, settleMs: 300, ack: 'cancelled', terminal: 'cancelled',
    resultAvailable: false, published: false, frames, ledger,
    events: messages.slice(0, 3).map((e, i) => ({
      ...e, caseId: 'M-DIRECT', event: i === 2 ? 'cancelled' : e.event,
    })),
    messages: [
      { runId: 'J1', type: 'ACCEPTED', at: 40 },
      { runId: 'J1', type: 'CANCEL_ACKNOWLEDGED', accepted: true, at: 190 },
      { runId: 'J1', type: 'CANCELLED', discardedUncommitted: true, at: 400 },
    ],
  },
  recovery: {
    events: messages.map(e => ({ ...e, job: 'J2', at: e.at / 2 + 500 })),
    terminal: 'completed', cancelledPublished: false, frames, ledger,
    step: {
      ...cold, caseId: 'M-FIRST', method: 'off', ok: true, complete: true, current: true,
      static: true, audit: true, status: 'ok', combos: ['DW'], reducedDofCount: 462,
      route: { requestedTarget: 'cpu', executedTarget: 'cpu', precision: 'f64', fallbackUsed: false },
    },
    messages: [
      { runId: 'J2', type: 'ACCEPTED' },
      { runId: 'J2', type: 'RESULT', target: 'cpu', precision: 'f64', balanced: true, fallback: false },
    ],
  },
};
const cancellation = row => summarizeCycle(row, settings, reference);
assert.equal(cancellation(stop).ok, true);
for (const mutate of [
  r => { r.cancelled.delayMs = 99.99; },
  r => r.cancelled.messages.pop(),
  r => { r.cancelled.messages[1].accepted = false; },
  r => { r.cancelled.messages[2].type = 'RESULT'; },
  r => { r.cancelled.messages[1].at += 2000; },
  r => { r.cancelled.settleMs = 5001; },
  r => { r.recovery.cancelledPublished = true; },
  r => { r.recovery.messages[1].fallback = true; },
  r => { r.workers[0].destroyed = false; },
  r => { r.release.ledger.totalBytes = 1; },
  r => { r.release.cache.activeWork = 1; },
]) {
  const row = structuredClone(stop);
  mutate(row);
  assert.equal(cancellation(row).ok, false, String(mutate));
}

const cycles = Array.from({ length: 40 }, (_, i) => ({
  warmup: i < 10, ok: true, checks: { reference: true }, workerIds: ['W' + i],
  live: { usedSize: 1000 }, disposed: { usedSize: 100 }, displayMs: 50,
  parityHashes: { 'M-FIRST': cold.parityHash, 'M-DIRECT': 'direct' },
}));
const cancellations = settings.stages.map((targetStage, i) => ({
  ...cancellation(stop), workerIds: ['C' + i], targetStage,
}));
const workers = [...cycles, ...cancellations].flatMap(r => r.workerIds);
const evidence = {
  protocol: settings, cycles, cancellations, errors: [], reference, fixtureSha256: 'fixture',
  source: { workingTree: false, missing: [] }, startup: snapshot([]),
  environment: { channel: 'chrome', browserVersion: 'test', page: {
    visibility: 'visible', staticContract: true, fixture: {
      nodes: 125, members: 260, fullDof: 750, diaphragms: 4, loads: 200, combos: ['DW'],
      admissionBytes: [135000000, 135000000],
    },
  } },
  coverage: { attached: workers, observed: workers, destroyed: workers, active: 0, pending: 0, errors: [] },
  processes: {
    minFreeBytes: 2e9, samples: 100, errors: [], browserPids: [123],
    peakWorkingSetBytes: 1e9, rendererHighWaterBytes: 9e8,
  },
};
assert.equal(summarizeReport(evidence).ok, true);
assert.equal(summarizeReport({ ...evidence, source: { workingTree: true, missing: [] } }).ok, false);
assert.equal(summarizeReport({ ...evidence, cycles: cycles.slice(1) }).ok, false);
assert.equal(summarizeReport({ ...evidence, cancellations: [] }).ok, false);
assert.equal(summarizeReport({ ...evidence, coverage: { ...evidence.coverage, observed: [...workers, 'X'] } }).ok, false);
assert.equal(summarizeReport({ ...evidence, processes: { ...evidence.processes, minFreeBytes: 1e9 } }).ok, false);
assert.equal(summarizeReport({ ...evidence, processes: { ...evidence.processes, peakWorkingSetBytes: 2e9 } }).ok, false);
console.log('Phase 21 M browser gate rejects incomplete coverage, retention growth and missing Worker settlement.');
