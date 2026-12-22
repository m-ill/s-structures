import assert from 'node:assert/strict';
import { createModel, createCantileverTipLoad, analyzeModel, runSecondOrderPDelta, validateModel } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import { buildAnalysisDomainHashes } from '../src/core/analysisDomainHashes.js';
import { classifyElasticFactorGroups } from '../src/compute/elastic/factorGroups.js';
import { stableHash } from '../src/core/stableHash.js';
import { buildPDeltaTangentStiffness } from '../src/solver/pdelta/tangentStiffness.js';

function close(actual, expected, tol = 1e-10) {
  assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);
}

function linkModel(skew = true) {
  return createModel({
    nodes: [
      { id: 'B', x: 0, y: 0, z: 0, support: 'fixed' },
      { id: 'T', x: 3, y: skew ? 2 : 0, z: skew ? 1 : 0 },
    ],
    members: [],
    links: [{ id: 'L1', n1: 'B', n2: 'T', stiffness: [100, 200, 300, 400, 500, 600],
      betaDeg: skew ? 17 : 0, shearDist: 0.4 }],
    loads: [{ id: 'force', type: 'nodal', node: 'T', P: 10, dir: '-z', case: 'D' }],
    loadCases: [{ id: 'D', type: 'dead', name: 'dead' }],
    loadCombinations: [
      { id: 'D_ONLY', name: 'D', type: 'strength', factors: { D: 1 } },
      { id: 'REVERSE', name: '-D', type: 'strength', factors: { D: -1 } },
    ],
    analysisSettings: { pDeltaMethod: 'direct', includeSelfWeight: false, responseSpectrum: { enabled: false } },
  });
}

function useProperty(model, mode) {
  const link = model.links[0];
  if (mode === 'vector') return link.stiffness;
  const parameters = { stiffness: link.stiffness };
  const property = { id: 'LP', type: 'elastic', modelId: 'elastic-6dof', parameters,
    units: { length: 'm', force: 'kN' }, qualification: 'implemented', contentHash: stableHash(parameters) };
  if (mode === 'registry') {
    model.linkProperties = [property];
    link.propertyId = property.id;
  } else link.property = property;
  delete link.stiffness;
  return parameters.stiffness;
}

for (const mode of ['registry', 'inline', 'vector']) for (const skew of [false, true]) {
  const model = linkModel(skew);
  const stiffness = useProperty(model, mode);
  const snapshot = structuredClone(model);
  assert.equal(validateModel(model).ok, true);
  const first = analyzeModel(model);
  const cpu = await executeProductionElastic({ model, computeTarget: 'cpu' });
  assert.deepEqual(model, snapshot);
  for (const result of [first, cpu.result]) {
    assert.equal(result.ok, true, result.reason);
    const extrema = result.envelope.linkExtrema.L1;
    assert.equal(extrema.concurrent, false);
    assert.equal(extrema.basicForce[2].min.comboId, 'D_ONLY');
    assert.equal(extrema.basicForce[2].max.comboId, 'REVERSE');
    for (const [comboId, P] of [['D_ONLY', 10], ['REVERSE', -10]]) {
      const direct = result.pDelta.byCombo[comboId];
      assert.equal(direct.ok, true, direct.reason);
      assert.ok(direct.compatibility.limitationCodes.includes('ELASTIC_LINK_LINEAR_STIFFNESS_ONLY'));
      for (const analysis of [result.byCombo[comboId], direct.result]) {
        const d = analysis.disp.T;
        const link = analysis.linkResults.L1;
        const support = analysis.reactions.B;
        assert.equal(link.geometricStiffnessApplied, false);
        assert.equal(link.propertyId, mode === 'vector' ? null : 'LP');
        assert.equal(analysis.summary.equilibriumStatus, 'PASS');
        close(support.rz, P);
        close(support.rmx, skew ? 2 * P : 0);
        close(support.rmy, -3 * P);
        close(support.rmz, 0);
        close(2 * link.strainEnergy, -P * d[2]);
        close(link.globalEndForce[8], -P);
        if (!skew) {
          // Static shear -P, spring moment P*s*L. Translate rotation at
          // the shear point back to the free end to obtain tip deflection.
          const arm = 3 * 0.4;
          close(link.basicForce[2], -P);
          close(link.basicForce[4], P * arm);
          close(d[2], -P / 300 - P * arm ** 2 / 500);
          close(d[4], P * arm / 500);
        }
      }
    }
  }
  stiffness[2] *= 1.5;
  assert.notEqual(buildAnalysisDomainHashes(model).propertyHash, buildAnalysisDomainHashes(snapshot).propertyHash);
  assert.notEqual(classifyElasticFactorGroups(model).baseStiffnessHash, classifyElasticFactorGroups(snapshot).baseStiffnessHash);
}

// Equal IDs in separate registries must not drop either element. Shear
// stiffness at the fixed end produces a parallel spring on the tip DOF.
const mixed = createCantileverTipLoad().model;
mixed.analysisSettings.pDeltaMethod = 'direct';
mixed.analysisSettings.responseSpectrum.enabled = false;
mixed.links = [{ id: 'M1', n1: 'N1', n2: 'N2', stiffness: [0, 0, 1000, 0, 0, 0], shearDist: 0 }];
const both = analyzeModel(mixed);
assert.equal(both.ok, true);
const w = -12 / (3 * 20000 / 4 ** 3 + 1000);
for (const result of [both.byCombo.D_ONLY, both.pDelta.byCombo.D_ONLY.result]) {
  close(result.disp.N2[2], w);
  close(result.linkResults.M1.basicForce[2], 1000 * w);
  close(result.memberResults.M1.end[1], 12 + 1000 * w); // member local y is global z
  close(result.reactions.N1.rz, 12);
  close(result.reactions.N1.rmy, -48);
}

for (const [change, code] of [
  [{ stiffness: [1, 2, null, 3, 4, 5] }, 'ELASTIC_LINK_STIFFNESS_INVALID'],
  [{ type: 'gap' }, 'ELASTIC_LINK_BEHAVIOR_UNSUPPORTED'],
  [{ property: { qualification: 'blocked' } }, 'ELASTIC_LINK_PROPERTY_BLOCKED'],
  [{ propertyId: 'missing' }, 'ELASTIC_LINK_PROPERTY_MISSING'],
  [{ shearDist: -0.1 }, 'ELASTIC_LINK_SHEAR_DISTANCE_INVALID'],
  [{ n2: 'unknown' }, 'ELASTIC_LINK_NODE_REFERENCE_MISSING'],
]) {
  const model = linkModel();
  Object.assign(model.links[0], change);
  assert.ok(validateModel(model).errors.some(e => e.code === code));
  assert.equal(runSecondOrderPDelta(model, { D: 1 }).ok, false, code);
}
// Frame links generated from equivalent shells are a separate approximation.
// Do not discard an actual plate or membrane when solving the surrounding frame.
for (const formulation of ['shell', 'fem', 'plate', 'membrane', 'equivalent']) {
  const m = createCantileverTipLoad().model;
  m.nodes.push({ id: 'N3', x: 4, y: 2, z: 0, support: 'fixed' }, { id: 'N4', x: 0, y: 2, z: 0, support: 'fixed' });
  m.shells = [{ id: 'S', nodeIds: ['N1', 'N2', 'N3', 'N4'], matId: 'bench-steel', thickness: 0.1, formulation }];
  m.analysisSettings.pDeltaMethod = 'direct';
  m.analysisSettings.responseSpectrum.enabled = false;
  const tangent = buildPDeltaTangentStiffness(m);
  const direct = runSecondOrderPDelta(m, { D: 1 });
  if (formulation === 'equivalent') {
    assert.equal(tangent.reason, 'DIRECT_PDELTA_SHELL_EXPANSION_REQUIRED');
    assert.equal(direct.ok, true);
    assert.ok(direct.compatibility.limitationCodes.includes('EQUIVALENT_SHELL_GLOBAL_RESPONSE_ONLY'));
  } else {
    assert.equal(tangent.reason, 'DIRECT_PDELTA_SHELL_FEM_UNSUPPORTED');
    assert.equal(direct.reason, tangent.reason);
    assert.equal(direct.designEligibility.eligible, false);
    if (formulation === 'shell') {
      const analysis = analyzeModel(m);
      assert.equal(analysis.byCombo.D_ONLY.ok, true);
      assert.equal(analysis.pDelta.byCombo.D_ONLY.reason, direct.reason);
      assert.equal(analysis.ok, false);
    }
  }
}
console.log('Elastic link geometry, reversed loads, coupling, invalid assignments and shell boundaries passed.');
