import assert from 'node:assert/strict';
import { createCantileverTipLoad, createCantileverUdl, createModel } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import {
  needsSupportReactionReanalysis, projectElasticDocument, projectElasticResult, staticCandidates,
} from '../src/core/elasticResultPacket.js';

const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-9, a + ' != ' + b);
const sources = ['off', 'direct'].map(method => ({ method, comboId: 'D_ONLY' }));
const pick = (result, source) => source.method === 'off' ? result.byCombo.D_ONLY : result.pDelta.byCombo.D_ONLY.result;
async function restored(model) {
  model.analysisSettings.responseSpectrum.enabled = false;
  const { result } = await executeProductionElastic({ model, computeTarget: 'cpu' });
  assert.equal(result.ok, true, JSON.stringify(result.validation.errors));
  return JSON.parse(JSON.stringify(result));
}

const fixed = (id, x, z) => ({ id, x, y: 0, z, support: 'fixed' });
const mpc = (slave, master, c) => ({
  id: 'tie', type: 'mpc', slave: { node: slave, dof: 'uz' }, terms: [{ node: master, dof: 'uz', c }], d: 0,
});
function beam(kind) {
  const m = createCantileverUdl({ L: 4, w: 3 }).model;
  m.analysisSettings.pDeltaMethod = 'direct';
  if (kind === 'tie') {
    m.nodes.push(fixed('B', 4, -2));
    m.constraints = [mpc('N2', 'B', 1)];
  }
  if (kind === 'floor') {
    m.nodes = [fixed('N1', 4, 0), { id: 'N2', x: 4, y: 0, z: 3 }, fixed('B', 0, 3)];
    m.loads = [{ id: 'F', type: 'nodal', node: 'N2', P: 10, dir: '+y', case: 'D' }];
    m.diaphragms = [{ id: 'R', type: 'rigid', nodeIds: ['N2', 'B'] }];
  }
  return m;
}

for (const kind of ['tie', 'floor']) {
  const model = beam(kind);
  const result = await restored(model);
  const list = staticCandidates(result, {}, model);
  assert.equal(list.length, 2);
  assert.ok(list.every(s => s.available));
  for (const source of sources) {
    const live = pick(result, source);
    const report = projectElasticDocument(model, result, source);
    assert.equal(report.ok, true, report.code);
    assert.equal(report.designTransferAllowed, false);
    assert.equal(report.globalAxes, 'XYZ');
    assert.deepEqual(report.globalAxisDirections, { x: '+X global', y: '+Y global', z: '+Z up' });
    assert.equal(report.summary.supportReactionRecoveryVersion, 'elastic-support-reactions-v2');
    const support = report.tables.supports.find(s => s.id === 'B');
    if (kind === 'tie') close(support.rz, 4.5);
    else { close(support.ry, -10); close(support.rmz, -40); }
    assert.deepEqual(report.summary.equilibrium.reaction, live.summary.totalReactionResultant);
    assert.deepEqual(report.summary.equilibrium.constraints, live.summary.totalConstraintResultant);
    assert.ok(report.tables.constraints.every(row => row.reactionAmplification === null));
    assert.ok(report.tables.constraints.some(row => row.supportCoupled && row.reactionSeparated));

    // Preserve the archived PASS and tamper only with the old recovery state.
    // A missing table must never make the archive look unconstrained.
    for (const lose of ['version', 'table', 'rows', 'rows-and-version', 'model-only']) {
      const damaged = structuredClone(result);
      const row = pick(damaged, source);
      row.reactions.B.rz = row.reactions.B.ry = 0;
      if (lose !== 'table' && lose !== 'rows') delete row.summary.supportReactionRecoveryVersion;
      if (lose === 'table') delete row.constraintActions;
      else if (lose !== 'version') row.constraintActions.rows = [];
      if (lose === 'model-only') {
        delete damaged.model;
        delete damaged.byCombo.D_ONLY.solver;
        delete row.solver;
      }
      assert.equal(needsSupportReactionReanalysis(model, row), true);
      const packet = projectElasticResult(model, damaged, source, { channel: 'supports' });
      assert.equal(packet.code, 'ELASTIC_REANALYSIS_REQUIRED');
      const entry = staticCandidates(damaged, {}, model).find(s => s.method === source.method);
      assert.equal(entry.available, false);
      assert.equal(entry.code, packet.code);
      if (lose === 'rows-and-version') {
        delete damaged.model;
        assert.equal(staticCandidates(damaged, {}).find(s => s.method === source.method).code, packet.code);
      }
    }
  }
}

// Legacy ordinary supports still have valid results. A rigid group with
// fewer than two model nodes never generated any diaphragm action.
{
  const model = beam('ordinary'), result = await restored(model);
  for (const source of sources) {
    const row = pick(result, source);
    delete row.constraintActions;
    assert.equal(needsSupportReactionReanalysis(model, row), false);
    assert.equal(needsSupportReactionReanalysis({
      ...model, diaphragms: [{ type: 'rigid', nodeIds: ['N2'] }, { type: 'semiRigid', nodeIds: ['N1', 'N2'] }],
    }, row), false);
    const packet = projectElasticResult(model, result, source, { channel: 'supports' });
    assert.equal(packet.ok, true);
    close(packet.rows[0].rz, 12);
    const detail = { channel: 'stations', memberId: model.members[0].id };
    assert.equal(projectElasticResult(model, result, source, detail).ok, true);
    delete row.memberResults[detail.memberId].ax.x[0];
    assert.equal(projectElasticResult(model, result, source, detail).ok, false);
    delete row.summary.totalReactionResultant[1];
    assert.equal(projectElasticResult(model, result, source).code, 'NONFINITE_ELASTIC_RESULT');
  }
}

{
  const model = createCantileverTipLoad().model;
  model.analysisSettings.pDeltaMethod = 'direct';
  model.nodes.push({
    id: 'S', x: 4, y: 0, z: 1, support: 'custom', fix: [true, true, false, true, true, true],
    prescribedDisplacement: { uz: 0 },
  });
  model.constraints = [mpc('S', 'N2', 1e-6)];
  model.loads = [{ id: 'F', node: 'N2', type: 'nodal', dir: '-z', P: 1e-6, case: 'D' }];
  const result = await restored(model);
  for (const source of sources) {
    const view = projectElasticDocument(model, result, source);
    assert.ok(view.summary.equilibrium.warnings.includes('SUPPORT_REACTION_ILL_CONDITIONED'));
    const a = view.tables.constraints.find(r => r.nodeId === 'S');
    close(a.reactionAmplification, 1000001);
    const saved = pick(result, source).constraintActions.rows.find(r => r.nodeId === 'S');
    for (const invalid of [0.5, -1, '1', NaN, Infinity]) {
      saved.reactionAmplification = invalid;
      assert.equal(projectElasticResult(model, result, source, { channel: 'constraints' }).ok, false);
    }
  }
}

const baseModel = () => createModel({
  nodes: [], members: [], loads: [],
  loadCases: [{ id: 'D', type: 'dead', name: 'Dead' }],
  loadCombinations: [{ id: 'D_ONLY', type: 'strength', factors: { D: 1 } }],
  analysisSettings: { includeSelfWeight: false, pDeltaMethod: 'off', responseSpectrum: { enabled: false } },
});
for (const form of ['membrane', 'plate', 'shell']) {
  const m = baseModel();
  m.nodes = [[0, 0], [2, 0], [2, 2], [0, 2]].map(([x, y], i) => ({
    id: 'N' + i, x, y, z: 0, support: 'fixed',
    prescribedDisplacement: { ux: 1e-4 * x, uz: 1e-5 * y, ry: 1e-4 * x },
  }));
  m.loads = [{ id: 'F', case: 'D', type: 'nodal', node: 'N0', dir: '-z', P: 1 }];
  m.shells = [{ id: 'S', nodeIds: m.nodes.map(n => n.id), matId: 'concrete', formulation: form, thickness: 0.2, nu: 0.2 }];
  const result = await restored(m), source = sources[0];
  const row = result.byCombo.D_ONLY.shellResults.S;
  const packet = () => projectElasticResult(m, result, source, { channel: 'shells' });
  const doc = projectElasticDocument(m, result, source);
  assert.equal(doc.ok, true, doc.code);
  const view = doc.tables.shells[0];
  assert.deepEqual(view.recovery, row.elasticSection);
  assert.equal(view.recovery.designTransferAllowed, false);
  assert.equal(view.reviewRequired, true);
  if (form === 'membrane') assert.deepEqual(view.membrane, row.resultants);
  if (form === 'plate') assert.equal(view.recovery.Nx, null);
  if (form === 'shell') assert.ok(Number.isFinite(view.recovery.Mx) && Number.isFinite(view.recovery.Nx));
  view.recovery.axes.x[0] = 999;
  close(row.elasticSection.axes.x[0], 1);
  const saved = row.elasticSection;
  for (const damage of [
    s => { s.Nx = NaN; }, s => { s.Mx = Infinity; }, s => { s.Qx = '0'; },
    s => { delete s.center[0]; }, s => { s.eta = Infinity; }, s => { s.units.N = 'N'; },
    s => { s.axes.z[2] = -1; }, s => { s.axes.y[1] = NaN; }, s => { s.axes.x = [0, 0, 0]; },
    s => { s.designTransferAllowed = true; },
  ]) {
    row.elasticSection = structuredClone(saved);
    damage(row.elasticSection);
    assert.equal(packet().ok, false, form + ' ' + String(damage));
  }
  row.elasticSection = { ...saved, stiffnessMatrix: [[1, 2]] };
  assert.deepEqual(packet().rows[0].recovery, saved);
  delete row.elasticSection;
  assert.equal(packet().rows[0].recovery, null);
}

{
  const m = baseModel();
  m.nodes = [fixed('A', 0, 0), { id: 'B', x: 3, y: 2, z: 1 }];
  m.links = [{ id: 'L', n1: 'A', n2: 'B', stiffness: [100, 200, 300, 400, 500, 600], betaDeg: 17, shearDist: 0.4 }];
  m.loads = [{ id: 'F', type: 'nodal', node: 'B', case: 'D', dir: '-z', P: 10 }];
  m.analysisSettings.pDeltaMethod = 'direct';
  const result = await restored(m);
  for (const source of sources) {
    const group = pick(result, source).linkResults;
    const original = group.L;
    const packet = () => projectElasticResult(m, result, source, { channel: 'links' });
    const live = packet();
    assert.equal(live.ok, true, live.code);
    assert.deepEqual(live.rows[0].globalEndForce, original.globalEndForce);
    assert.deepEqual(live.rows[0].localAxes.x, original.frame.x);
    for (const damage of [
      r => { r.globalEndForce[4] = null; }, r => { delete r.basicForce[0]; },
      r => { r.basicDeformation[5] = NaN; }, r => { r.strainEnergy = Infinity; },
      r => { r.frame.y[1] = '0'; }, r => { r.frame.x = r.frame.z; }, r => { r.ok = false; },
    ]) {
      group.L = structuredClone(original);
      damage(group.L);
      assert.equal(packet().ok, false, String(damage));
    }
  }
}

console.log('PASS restored elastic packets, physical support recovery, bounded shell, link and axis validation');
