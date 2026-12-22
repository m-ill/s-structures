import assert from 'node:assert/strict';
import { runSecondOrderPDelta } from '../src/solver/pdelta/secondOrder.js';
import { buildPDeltaTangentStiffness } from '../src/solver/pdelta/tangentStiffness.js';

const model = {
  nodes: [
    { id: 'N1', x: 0, y: 0, z: 0, support: 'fixed' },
    { id: 'N2', x: 0, y: 0, z: 3 },
  ],
  members: [{
    id: 'M_RELEASED',
    n1: 'N1',
    n2: 'N2',
    matId: 'steel',
    secId: 'h300',
    releases: { i: 'rigid', j: 'pin' },
  }],
  loads: [{ id: 'H', type: 'nodal', node: 'N2', P: 10, dir: '+x', case: 'W' }],
  loadCases: [{ id: 'W', name: 'Wind', type: 'wind' }],
  loadCombinations: [{ id: 'C1', name: 'Wind', factors: { W: 1 } }],
  analysisSettings: { responseSpectrum: { enabled: false }, validateBeforeSolve: false },
};

const released = runSecondOrderPDelta(model, { W: 1 });
const tangent = buildPDeltaTangentStiffness(model);

assert.equal(released.ok, true, released.reason);
assert.equal(released.status, 'converged');
assert.equal(released.method, 'geometric-stiffness-second-order-direct');
assert.equal(released.designEligibility.eligible, true);
assert.deepEqual(released.compatibility.releaseMemberIds, ['M_RELEASED']);
assert.equal(released.provenance.routedMethod, 'direct');
assert.equal(tangent.ok, true, tangent.reason);
assert.deepEqual(tangent.releaseMemberIds, ['M_RELEASED']);
const m = released.result.memberResults.M_RELEASED;
assert.ok(Math.abs(m.end[10]) < 1e-10 && Math.abs(m.end[11]) < 1e-10);
assert.ok(Math.abs(released.result.reactions.N1.rx + 10) < 1e-10);
assert.ok(Math.abs(released.result.reactions.N1.rmy + 30) < 1e-10);
assert.equal(released.result.summary.equilibriumStatus, 'PASS');

// The same column released at its fixed base is a mechanism in this plane.
const mechanism = structuredClone(model);
mechanism.members[0].releases.i = 'pin';
const blocked = runSecondOrderPDelta(mechanism, { W: 1 });
assert.equal(blocked.ok, false);
assert.equal(blocked.result, null);
assert.equal(blocked.designEligibility.eligible, false);
assert.deepEqual(blocked.compatibility.releaseMemberIds, ['M_RELEASED']);

console.log(JSON.stringify({
  ok: true,
  status: released.status,
  mechanism: blocked.reason,
  releaseMemberIds: released.compatibility.releaseMemberIds,
}, null, 2));
