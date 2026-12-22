import assert from 'node:assert/strict';
import { createModel, analyzeModel, materialOf, runSecondOrderPDelta } from '../src/index.js';
import { buildCanonicalAnalysisDomain, deriveCanonicalAnalysisDomain } from '../src/solver/domain/canonicalDomain.js';
import { buildPDeltaTangentStiffness } from '../src/solver/pdelta/tangentStiffness.js';
import { analyzeAll } from '../src/solver/linear3dFirstOrder.js';
import { analyzeDynamics } from '../src/dynamics/modal.js';
import { createWorkflowInputIdentity, validIdentity } from '../src/core/workflowIdentity.js';
import { buildAnalysisDomainHashes } from '../src/core/analysisDomainHashes.js';
import { previewPhase13DiaphragmAssignment, applyPhase13DiaphragmAssignment } from '../src/modeling/phase13PracticalEditors.js';

// Two equal cantilevers with no connecting beam. Applying the load at the
// master only exposes the former error even when global equilibrium passes.
function fixture(P = 0) {
  const model = createModel();
  model.nodes = [-2, 2].flatMap((x, i) => [
    { id: `B${i}`, x, y: 0, z: 0, support: 'fixed' },
    { id: `T${i}`, x, y: 0, z: 4 },
  ]);
  model.members = [0, 1].map(i => ({ id: `C${i}`, n1: `B${i}`, n2: `T${i}`, type: 'frame', matId: 'steel', secId: 'rcsq400' }));
  model.loadCases = [{ id: 'D', name: 'Dead', type: 'dead' }, { id: 'W', name: 'Wind', type: 'wind' }];
  model.loadCombinations = [{ id: 'DW', name: 'DW', type: 'strength', factors: { D: 1, W: 1 } }];
  model.loads = [0, 1].map(i => ({ id: `P${i}`, type: 'nodal', node: `T${i}`, case: 'D', P, dir: '-z' }));
  model.loads.push({ id: 'H', type: 'nodal', node: 'T0', case: 'W', P: 20, dir: '+x' });
  model.diaphragms = [{ id: 'ROOF', type: 'rigid', masterNodeId:'T0', nodeIds:['T1'] }];
  model.analysisSettings.includeSelfWeight = false;
  model.analysisSettings.shearDeformation = false;
  model.analysisSettings.includeShearDeformation = false;
  return model;
}
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-10 * Math.max(1,Math.abs(b)), a+' != '+b);
const factors = {D:1,W:1};
const direct = (m,options) => runSecondOrderPDelta(m,factors,{loadSteps:2,...options});
const dynamic = m => analyzeDynamics(m,{modalModeCount:1,responseSpectrum:{enabled:false}});
const E = materialOf(fixture(),'steel').E, I = 0.4**4/12, L = 4, EI = E*I;
const drift = 20 * L**3 / (6 * EI);
const m = fixture();
m.diaphragms = [];
const entered = applyPhase13DiaphragmAssignment(m, previewPhase13DiaphragmAssignment(m, {
  id:'ROOF', masterNodeId:'T0', nodeIds:['T1'],
}));
assert.equal(entered.ok,true);
for (const model of [entered.model,fixture()]) {
  const linear = analyzeModel(model);
  const second = direct(model);
  assert.equal(linear.ok,true);
  assert.equal(second.ok,true,second.reason);
  assert.deepEqual(second.compatibility.rigidDiaphragmIds, ['ROOF']);
  for (const row of [linear.byCombo.DW,second.result]) {
    assert.equal(row.summary.equilibriumOk,true);
    for (const i of [0,1]) {
      close(row.disp['T'+i][0],drift);
      close(row.reactions['B'+i].rx,-10);
      close(row.reactions['B'+i].rmy,-10*L);
    }
  }
}
const free = analyzeModel(m).byCombo.DW;
close(free.disp.T0[0],2*drift);
close(free.disp.T1[0],0);
const axial = direct(fixture(100));
assert.equal(axial.ok,true,axial.reason);
const k11 = 12*EI/L**3 - 6*100/(5*L);
const k12 = 6*EI/L**2 - 100/10;
const k22 = 4*EI/L - 2*100*L/15;
for (const id of ['T0','T1']) close(axial.result.disp[id][0],10/(k11-k12**2/k22));

// A single horizontal translational mode. The free bending rotations are
// massless, and half the mass of each column is lumped at the roof.
const modal = fixture();
for (const i of [0,1]) Object.assign(modal.nodes.find(n => n.id === 'T'+i), {
  support:'custom', fix:[false,true,true,true,false,true], mass:[i ? 3 : 1,0,0,0,0,0],
});
const eigen = dynamic(modal);
assert.equal(eigen.ok,true,eigen.reason);
assert.deepEqual(eigen.diaphragmAssembly.diaphragmIds,['ROOF']);
const mass = 1+3 + 0.4**2*L*7.85;
close(eigen.mass.total[0],mass);
close(eigen.modes[0].eigenvalue,6*EI/(L**3*mass));
const roof = eigen.modes[0].massNormalizedShape;
close(Math.abs(roof.T0[0]),1/Math.sqrt(mass));
close(roof.T0[0],roof.T1[0]);

// Invalid floors cannot disappear when a caller opts out of ordinary
// reference validation, or when the base domain is reused for a new load.
const invalidSets = [
  [[{}],'INVALID_NODES'], [[{z:null}],'INVALID_NODES'], [[{z:' '}],'INVALID_NODES'],
  [[{storyId:'STALE',z:0}],'INVALID_NODES'], [[{nodeIds:[],z:4}],'INVALID_NODES'],
  [[{masterNodeId:'T0',nodeIds:[]}],'INVALID_NODES'],
  [[{masterNodeId:'T0',nodeIds:['T0','T1']}],'INVALID_NODES'],
  [[{masterNodeId:'BAD',nodeIds:['T0','T1']}],'INVALID_NODES'],
  [[{nodeIds:['T0','T1','BAD']}],'INVALID_NODES'],
  [[{nodeIds:['T0','B0']}],'NONPLANAR'],
  [[{z:4,center:{x:null,y:0}}],'INVALID_CENTER'],
  [[{z:4},{masterNodeId:'T0',nodeIds:['T1']}],'OVERLAP'],
  [[{z:4,id:'R'},{z:0,id:'R'}],'DUPLICATE_ID'],
];
for (const [rows,suffix] of invalidSets) {
  const model = fixture();
  model.diaphragms = rows.map((r,i) => ({id:'R'+i,type:'rigid',...r}));
  const reason = 'DIAPHRAGM_'+suffix;
  for (const enabled of [true,false]) {
    model.analysisSettings.validateBeforeSolve = enabled;
    const result = analyzeModel(model);
    assert.equal(result.ok,false,JSON.stringify(rows));
    assert.ok(result.validation.errors.some(e => e.code === reason),JSON.stringify(result.validation.errors));
  }
  const domain = buildCanonicalAnalysisDomain(model,{allowInvalidReferences:true});
  assert.equal(domain.ok,false);
  assert.equal(domain.reason,reason);
  assert.equal(deriveCanonicalAnalysisDomain(domain,{factors}).reason,reason);
  assert.equal(analyzeAll(model,factors).reason,reason);
  assert.equal(dynamic(model).reason,reason);
  assert.equal(direct(model).reason,'DIRECT_'+reason);
  assert.equal(buildPDeltaTangentStiffness(model).reason,'DIRECT_'+reason);
}

const select = fixture();
select.diaphragms = [{type:'rigid',id:'R',storyId:'TOP'}];
select.stories = [{id:'TOP',nodeIds:['T0','T1']}];
const before = buildCanonicalAnalysisDomain(select);
assert.equal(before.ok,true);
const identity = createWorkflowInputIdentity({model:select});
assert.equal(validIdentity(identity),true);
select.stories[0].nodeIds = ['B0','B1'];
assert.notEqual(buildAnalysisDomainHashes(select).constraintHash,before.hashes.constraintHash);
assert.notEqual(createWorkflowInputIdentity({model:select}).inputHash,identity.inputHash);
assert.equal(analyzeAll(select,factors,{canonicalBase:before}).reason,'DIAPHRAGM_DOMAIN_MISMATCH');
assert.equal(direct(select,{canonicalBase:before}).reason,'DIRECT_DIAPHRAGM_DOMAIN_MISMATCH');
assert.equal(buildPDeltaTangentStiffness(select,{constraint:before.constraint}).reason,'DIRECT_DIAPHRAGM_DOMAIN_MISMATCH');
console.log('PASS rigid master and slave, analytical drift and reactions, Direct, modal mass, invalid selections and stale domains');
