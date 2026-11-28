import assert from 'node:assert/strict';
import { runSp1, runTh1 } from '../verification/framework/benchmarks/strix21Completion.js';

const th1First = runTh1();
const th1Second = runTh1();
assert.equal(th1First.status, 'PASS', JSON.stringify(th1First.probes, null, 2));
assert.equal(th1First.engineeringHash, th1Second.engineeringHash);
assert.equal(th1First.rows.length, 12);
assert.ok(th1First.convergence.every((row) => row.representativeOrder >= 1.95));

const sp1 = await runSp1();
assert.equal(sp1.status, 'PASS', JSON.stringify({ reason: sp1.reason, probes: sp1.probes }, null, 2));
for (const id of ['SP1-YIELD-DISPLACEMENT', 'SP1-YIELD-ROTATION', 'SP1-PEAK-DISPLACEMENT',
  'SP1-PEAK-ROTATION', 'SP1-PREPEAK-SELF-CONSISTENCY']) {
  assert.equal(sp1.probes.find(probe => probe.id === id)?.passed, true, id);
}
assert.ok(sp1.selfConsistency.length > 0);
assert.ok(sp1.selfConsistency.every(row => row.baseShear > 0 && row.baseShear < 80 && row.elasticDisplacement > 0));

console.log(JSON.stringify({
  ok: true,
  milestone: 'P18-TH1-SP1',
  TH1: { status: th1First.status, probes: th1First.probes, engineeringHash: th1First.engineeringHash },
  SP1: { status: sp1.status, probes: sp1.probes, engineeringHash: sp1.engineeringHash },
}, null, 2));
