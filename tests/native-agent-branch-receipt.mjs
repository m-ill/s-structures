import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCantileverTipLoad } from '../src/examples/verification.js';
import { stableHash } from '../src/core/stableHash.js';
import { createBranchSession } from '../src/agentHarness/branchSession.js';
import { runDesignGoalLoop } from '../src/agentHarness/goalLoop.js';
import { evaluateEngineeringModel, verifyEngineeringReceipt } from '../src/agentHarness/receipt.js';

const { model } = createCantileverTipLoad();
model.materials[0].density = 7.85;
model.loads[0].P = 48;
const original = structuredClone(model);
const section = model.sections[0];
function scaled(factor) {
  const result = { ...section, id: 'size-' + factor };
  for (const key of ['A', 'Iy', 'Iz', 'J', 'Zy', 'Zz']) result[key] *= factor;
  return result;
}
const candidates = [2, 4, 8].map(scaled);
const branches = candidates.map(({ id: branchId, ...properties }) => ({
  branchId, patch: { sections: [{ ...properties, id: section.id }] },
}));
const session = createBranchSession(model);
const forks = branches.map(branch => session.forkBranch(branch));
assert.throws(() => session.forkBranch({ branchId: 'bad', patch: { nodes: [] } }));
assert.throws(() => session.forkBranch({ branchId: 'bad', patch: { members: [{ id: 'missing' }] } }));
assert.throws(() => session.forkBranch({ branchId: 'bad', patch: { sections: [{ id: section.id, A: 'heavy' }] } }));
const branchIds = branches.map(b => b.branchId);
const comparison = session.compareBranches(branchIds, { includeModal: true });
const [small, middle, large] = comparison.rows;
assert.equal(comparison.recommendedBranchId, middle.branchId);
assert.deepEqual(comparison.rows.map(r => r.applyEligible), [false, true, true]);
assert.equal(session.compareBranches(branchIds, { targetMaxRatio: 0.5 }).recommendedBranchId, large.branchId);
assert.ok(small.estimatedVolume < middle.estimatedVolume && middle.estimatedWeight < large.estimatedWeight);
assert.ok(small.maxDisplacement > middle.maxDisplacement && middle.maxDisplacement > large.maxDisplacement);
assert.match(middle.receipt.modalResultHash, /^[0-9a-f]{64}$/);
assert.equal(middle.receiptHash, session.evaluateBranch(middle.branchId, { includeModal: true }).receipt.receiptHash);
assert.equal(session.commitBranch(small.branchId, { receipt: small.receipt }).ok, false);
assert.equal(session.commitBranch(middle.branchId, { receipt: large.receipt }).stale, true);
const tampered = { ...middle.receipt, label: 'modified' };
assert.equal(session.commitBranch(middle.branchId, { receipt: tampered }).tampered, true);
const { receiptHash, ...fabricated } = middle.receipt;
fabricated.elasticResultHash = '0'.repeat(64);
assert.equal(verifyEngineeringReceipt({ ...fabricated, receiptHash: stableHash(fabricated) }, forks[1].model).tampered, true);
assert.deepEqual(session.base, model);
assert.deepEqual(session.commitBranch(middle.branchId, { receipt: middle.receipt }), { ok: true, model: forks[1].model });
assert.deepEqual(session.base, forks[1].model);
assert.equal(session.commitBranch(large.branchId, { receipt: large.receipt }).stale, true);

const loop = runDesignGoalLoop(model, { candidates });
assert.equal(loop.converged, true);
assert.equal(loop.ok, true);
assert.deepEqual(loop.history.map(h => h.upgradedMembers.map(m => m.toSectionId)), [[], ['size-2'], ['size-4']]);
assert.ok(loop.history.slice(0, 2).every(h => h.maxRatio > 1));
assert.ok(loop.history.at(-1).maxRatio <= 1);
assert.equal(loop.verification.ok, true);
assert.equal(loop.receipt.applyEligible, true);
assert.equal(loop.receipt.modelHash, stableHash(loop.model));
assert.equal(verifyEngineeringReceipt(loop.receipt, model).stale, true);
assert.deepEqual(model, original);
const limited = runDesignGoalLoop(model, { candidates, maxIterations: 2 });
assert.equal(limited.reason, 'ITERATION_LIMIT');
assert.equal(limited.receipt.applyEligible, false);
assert.equal(limited.receipt.modelHash, stableHash(limited.model));
assert.equal(runDesignGoalLoop(model, { candidates, memberIds: [] }).reason, 'NO_ELIGIBLE_UPGRADE');
const modalOnly = evaluateEngineeringModel(model, { includeModal: true, includeDesign: false, modalOptions: { modalModeCount: 1 } });
assert.equal(modalOnly.modal.modes.length, 1);
assert.equal(verifyEngineeringReceipt(modalOnly.receipt, model).ok, true);
const noMass = structuredClone(model);
noMass.materials[0].density = 0;
const failedModal = evaluateEngineeringModel(noMass, { includeModal: true, includeDesign: false });
assert.equal(failedModal.elastic.ok, true);
assert.equal(failedModal.modal.ok, false);
assert.equal(failedModal.receipt.applyEligible, false);

const paired = structuredClone(model);
paired.nodes.push(...model.nodes.map(n => ({ ...n, id: n.id + 'b', y: 3 })));
paired.members.push({ ...model.members[0], id: 'M2', n1: 'N1b', n2: 'N2b' });
paired.loads.push({ ...model.loads[0], id: 'P2', node: 'N2b', P: 6 });
const selective = runDesignGoalLoop(paired, { candidates });
assert.equal(selective.ok, true);
assert.equal(selective.model.members[1].secId, section.id);
assert.deepEqual(selective.history.flatMap(h => h.upgradedMembers.map(m => m.memberId)), ['M1', 'M1']);

const cases = [
  ['compare', 'sstructures_compare_branches', { model, branches, options: { includeModal: true } }, comparison],
  ['goal-loop', 'sstructures_run_goal_loop', { model, options: { candidates } }, loop],
  ['verify-receipt', 'sstructures_verify_receipt', { model: loop.model, receipt: loop.receipt }, loop.verification],
  ['verify-receipt', 'sstructures_verify_receipt', { model, receipt: loop.receipt }, verifyEngineeringReceipt(loop.receipt, model)],
];
function invoke(script, args, input, status = 0) {
  const path = fileURLToPath(new URL('../tools/' + script, import.meta.url));
  const run = spawnSync(process.execPath, [path, ...args], { input, encoding: 'utf8', timeout: 30000 });
  assert.ifError(run.error);
  assert.equal(run.status, status, run.stderr || run.stdout);
  return run.stdout.trim();
}
const requests = cases.map(([, name, args], id) => JSON.stringify({
  jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args },
}));
const replies = invoke('sstructures-mcp.mjs', [], requests.join('\n') + '\n').split('\n').map(line => JSON.parse(line));
assert.equal(replies.length, cases.length);
const dir = mkdtempSync(join(tmpdir(), 'sstructures-branch-'));
try {
  for (const [id, [command, , input, expected]] of cases.entries()) {
    const { result } = replies[id];
    assert.equal(replies[id].id, id);
    assert.equal(result.isError, !expected.ok);
    assert.deepEqual(result.structuredContent, expected);
    const file = join(dir, 'request.json');
    writeFileSync(file, JSON.stringify(input));
    assert.deepEqual(JSON.parse(invoke('sstructures-agent.mjs', [command, '--input', file], undefined, expected.ok ? 0 : 1)), expected);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('PASS native-agent-branch-receipt');
