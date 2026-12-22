import assert from 'node:assert/strict';

// The two frozen Phase 20 fixtures label their demand source as Direct but
// copy the linear shear, bending moment and two reactions. Keep every raw
// solve unchanged. Reconstruct just those presentation fields entirely from
// the corresponding archived Direct step, never from the code under test.
export function archiveWithDirectDemand(name, archive) {
  if (!['direct-dynamic-false', 'direct-dynamic-true'].includes(name)) return archive;
  const restored = structuredClone(archive);
  const run = archive.pDelta.byCombo.D1;
  const linear = archive.byCombo.D1;
  const demand = restored.design.demandPackage;
  assert.deepEqual(Object.keys(archive.pDelta.byCombo), ['D1']);
  assert.equal(demand.source.activeResultId, 'PDELTA_ENVELOPE');
  assert.equal(run.converged, true);
  assert.equal(run.convergence.finalLoadFactor, 1);
  assert.equal(run.convergence.completedLoadSteps, 4);
  Object.assign(demand.source, {
    method: 'direct', resultFamily: 'pDelta.byCombo', stage: 'final-converged', concurrent: false,
    combinations: [{ comboId: 'D1', solverVersion: run.version,
      loadStep: run.convergence.completedLoadSteps, loadFactor: run.convergence.finalLoadFactor }],
  });
  for (const key of ['Vy', 'Mz']) {
    const values = run.result.memberResults.M1[key];
    const peak = values.reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a);
    for (const row of [demand.members.M1, demand.summary.governingMemberDemand]) {
      assert.equal(row.memberId, 'M1');
      assert.equal(row.peaks[key].comboId, 'D1');
      assert.equal(row.peaks[key].x, 0);
      assert.equal(row.peaks[key].value, linear.memberResults.M1[key][0]);
      assert.equal(peak, values[0]);
      row.peaks[key].value = peak;
    }
  }
  for (const key of ['rx', 'rmy']) for (const limit of ['min', 'max']) {
    const row = demand.foundations.N1.reactions[key];
    assert.equal(row[limit], linear.reactions.N1[key]);
    row[limit] = run.result.reactions.N1[key];
  }
  return restored;
}
