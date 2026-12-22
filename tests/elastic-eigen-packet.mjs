import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCantileverTipLoad } from '../src/index.js';
import { runAnalysisCase } from '../src/ui/analysisRunners.js';
import { stableHash } from '../src/core/stableHash.js';
import { createWorkflowInputIdentity } from '../src/core/workflowIdentity.js';
import { createWorkflowResultStore } from '../src/compute/product/workflowResults.js';
import { elasticDocumentHash } from '../src/core/elasticDocumentHash.js';
import {
  EIGEN_PACKET_VERSION, eigenCandidates, projectEigenResult, projectEigenDocument,
} from '../src/core/elasticEigenPacket.js';

const close = (value, expected) => assert.ok(Number.isFinite(value)
  && Math.abs(value - expected) < 1e-10 * Math.max(1,Math.abs(expected)), value+' != '+expected);
const copy = value => JSON.parse(JSON.stringify(value));
function beam(mass = 25) {
  const model = createCantileverTipLoad({L:4}).model;
  model.projectName = '탄성 고유치 검증';
  model.nodes[1].mass = [0,0,mass];
  model.loads[0].dir = '-x';
  model.loads[0].P = 100;
  return model;
}
function modelWithTie(rigid = false) {
  const model = beam();
  model.nodes[1].mass = [10,10,10];
  model.nodes.push({id:'N3', x:4,y:3,z:0,mass:[1,1,1]});
  model.members.push({...model.members[0],id:'M2',n1:'N2',n2:'N3'});
  if (rigid) model.diaphragms = [{id:'R',type:'rigid',nodeIds:['N2','N3']}];
  else model.constraints = [{id:'T',type:'mpc',slave:{node:'N3',dof:'uy'},terms:[{node:'N2',dof:'uy',c:1}],d:0}];
  return model;
}
function solve(model,kind,settings = {}) {
  const id = 'case-'+kind;
  const ac = {id,name:id,kind,settings:{...(kind === 'modal' ? {modalModeCount:3} : {modeCount:2}),...settings}};
  model.analysisCases = [ac];
  const result = runAnalysisCase(model,ac);
  const identity = createWorkflowInputIdentity({model,analysisCase:ac});
  const origin = {source:'workflow',caseId:id,kind,analysisRunId:'run-'+kind,
    resultHash:stableHash(result), inputHash:identity.inputHash};
  const p = result.payload;
  const [source] = eigenCandidates(p,origin,model);
  return {model,p,source,result,origin,identity};
}
function doc({model,p,source},query) {
  return projectEigenDocument(model,p,source,query);
}
function read({model,p,source},query) {
  return projectEigenResult(model,p,source,query);
}
function pass(record) {
  const {source,origin} = record;
  assert.equal(source.available,true,source.code);
  assert.equal(source.method,origin.kind);
  assert.equal(source.resultId,origin.kind.toUpperCase()+':'+origin.caseId);
  const summary = read(record);
  const report = doc(record);
  for (const packet of [summary,report]) {
    assert.equal(packet.ok,true,packet.code);
    assert.equal(packet.version,EIGEN_PACKET_VERSION);
    assert.equal(packet.designTransferAllowed,false);
    assert.equal(packet.summary.modeCount,source.modeCount);
    assert.equal(packet.summary.axes,'global-XYZ');
    assert.equal(packet.summary.comboId,source.comboId);
    assert.deepEqual(packet.globalAxisDirections,{x:'+X global',y:'+Y global',z:'+Z up'});
  }
  assert.deepEqual(summary.summary,report.summary);
  assert.equal(report.project,record.model.projectName);
  assert.equal(report.mode,1);
  assert.equal(report.documentHash,elasticDocumentHash(report));
  assert.equal(Object.hasOwn(summary,'geometry'),false);
  return report;
}
function fail(packet,code) {
  assert.equal(packet.ok,false);
  assert.equal(packet.designTransferAllowed,false);
  assert.equal(Object.hasOwn(packet,'rows'),false);
  assert.equal(Object.hasOwn(packet,'tables'),false);
  assert.ok(packet.code);
  if (code) assert.equal(packet.code,code);
}
function corrupt(record,mutate,code) {
  const p = copy(record.p);
  mutate(p);
  const [candidate] = eigenCandidates(p,record.origin,record.model);
  assert.equal(candidate.available,false,mutate.toString());
  if (code) assert.equal(candidate.code,code, mutate.toString());
  fail(read({...record,p}),code);
  fail(doc({...record,p}),code);
}

test('mass normalization survives node ordering, fixed supports and a change of tip mass', () => {
  for (const mass of [25,100]) {
    const model = beam(mass);
    model.nodes.reverse();
    const record = solve(model,'modal');
    const {tables,units,summary,geometry} = pass(record);
    assert.equal(summary.modeCount,1); // The eigensolver only has one massive DOF.
    assert.equal(summary.requestedModeCount,3);
    assert.equal(summary.stiffnessBasis,'elastic-Ke');
    assert.equal(summary.comboId,null);
    assert.equal(summary.normalization,'mass-normalized');
    assert.equal(units.shapeTranslation,'1/sqrt(t)');
    assert.equal(units.shapeRotation,'1/(m.sqrt(t))');
    assert.equal(units.length,'m');
    assert.equal(units.mass,'t');
    assert.equal(summary.totalMassZ,mass);
    assert.equal(summary.totalMassY,0);
    assert.deepEqual(summary.masslessDirections,['x','y']);
    assert.equal(summary.cumulativeX,null);
    assert.equal(tables.modes[0].massRatioY,null);
    assert.equal(summary.residualBasis,'massless-equilibrium');
    assert.deepEqual(geometry.members,[{from:'N1',to:'N2'}]);
    const [mode] = tables.modes;
    const omega = Math.sqrt(3*200e6*1e-4/(4**3*mass));
    close(mode.eigenvalue,omega**2);
    close(mode.period,2*Math.PI/omega);
    close(mode.frequencyHz,omega/(2*Math.PI));
    close(mode.omega,omega);
    close(mode.massRatioZ,1); close(mode.cumulativeZ,1);
    close(summary.cumulativeZ,1);
    close(summary.firstPeriod,mode.period);
    const root = tables.shapes.find(row => row.nodeId === 'N1');
    const tip = tables.shapes.find(row => row.nodeId === 'N2');
    assert.deepEqual(root,{mode:1,nodeId:'N1',x:0,y:0,z:0,ux:0,uy:0,uz:0,rx:0,ry:0,rz:0});
    assert.equal(tip.x,4);
    close(tip.uz,1/Math.sqrt(mass));
    close(tip.ry,-1.5*tip.uz/4);
    assert.notEqual(tip.uz,record.p.modes[0].displayShape.N2[2]);
    assert.deepEqual(read(record,{channel:'shapes'}).rows,tables.shapes);
    assert.deepEqual(read(record,{channel:'modes'}).rows,tables.modes);
  }
});

test('a measured 0% differs from an undefined ratio, and no massless DOFs need no residual', () => {
  const model = beam();
  model.nodes[1].mass = [1,1,1,1,1,1];
  const {summary,tables} = pass(solve(model,'modal'));
  assert.equal(summary.residualDofCount,0);
  assert.deepEqual(summary.masslessDirections,[]);
  assert.equal(tables.modes[0].massRatioX,0);
  assert.equal(tables.modes[0].cumulativeX,0);
  assert.ok(tables.modes.every(mode => mode.residual === null));
});

test('buckling factors match the one-element geometric stiffness determinant, with mode-specific paging', () => {
  const model = beam();
  model.nodes.reverse();
  const record = solve(model,'buckling',{preloadCombinationId:'D_ONLY'});
  const report = pass(record);
  const {tables,summary,units} = report;
  assert.equal(summary.comboId,'D_ONLY');
  assert.equal(summary.preloadBasis,'current-model-first-order');
  assert.equal(summary.normalization,'max-absolute-free-dof-equals-one');
  assert.equal(summary.comparisonOnly,false);
  assert.equal(summary.compressionMemberCount,1);
  assert.equal(summary.residualBasis,'eigen-equilibrium');
  assert.equal(units.shapeTranslation,'relative');
  assert.equal(units.shapeRotation,'relative');
  // For r = lambda P L² / (30 EI), det(K - lambda Kg) is proportional
  // to 12 - 156r + 135r² for each free tip translation/rotation pair.
  const r = (156-Math.sqrt(156**2-4*135*12))/(2*135);
  for (const [i,I] of [8e-5,1e-4].entries()) {
    close(tables.modes[i].loadFactor,30*200e6*I*r/(100*4**2));
    assert.equal(tables.modes[i].converged,true);
  }
  close(summary.criticalLoadFactor,tables.modes[0].loadFactor);
  const next = doc(record,{mode:2});
  assert.notEqual(next.documentHash,report.documentHash);
  assert.equal(next.documentHash,elasticDocumentHash(next));
  assert.equal(next.mode,2);
  const page1 = read(record,{channel:'shapes',mode:2,limit:1});
  const page2 = read(record,{channel:'shapes',mode:2,limit:1,offset:1});
  assert.deepEqual(page1.page,{limit:1,offset:0,total:2,nextOffset:1});
  assert.equal(page2.page.nextOffset,null);
  assert.deepEqual([...page1.rows,...page2.rows],next.tables.shapes);
  assert.equal(page1.rows[0].nodeId,'N2');
  close(page1.rows[0].uz,1);
  assert.equal(page2.rows[0].nodeId,'N1');
  assert.equal(page2.rows[0].uz,0);
  assert.equal(Object.hasOwn(page1,'geometry'),false);
  assert.equal(read(record,{channel:'modes',offset:1,limit:1}).rows[0].mode,2);
});

test('prestressed modal uses the converged direct gravity tangent and rejects invalid preload evidence', () => {
  const normal = pass(solve(beam(),'modal'));
  const record = solve(beam(),'modal',{prestressed:true,gravityCombinationId:'D_ONLY'});
  const report = pass(record);
  assert.equal(report.source.comboId,'D_ONLY');
  assert.equal(report.summary.stiffnessBasis,'gravity-tangent-Kt');
  assert.equal(report.summary.preloadBasis,'direct-gravity');
  assert.ok(report.summary.firstPeriod > normal.summary.firstPeriod);
  const tension = beam();
  tension.loads[0].dir = '+x';
  const tensionReport = pass(solve(tension,'modal',{prestressed:true,gravityCombinationId:'D_ONLY'}));
  assert.ok(tensionReport.summary.firstPeriod < normal.summary.firstPeriod);
  // Static fallback combinations are not registered gravity references.
  const gravity = beam();
  gravity.loadCombinations[0].id = 'CO1';
  const previous = solve(gravity,'modal',{prestressed:true,gravityCombinationId:'CO1'});
  pass(previous);
  gravity.loadCombinations = [];
  assert.equal(eigenCandidates(previous.p,previous.origin,gravity)[0].code,'EIGEN_MODEL_MISMATCH');
  for (const damage of [
    p => { p.prestress.direct.converged = false; },
    p => { p.prestress.direct.stability.final.stable = false; },
    p => { p.prestress.direct.convergence.finalLoadFactor = 0.9; },
    p => { p.prestress.direct.result.recovery.qualified = false; },
    p => { p.prestress.direct.result.axialForces.M1 *= -1; },
    p => { p.prestress.tangent.maxAbsAxialForce += 1; },
    p => { p.prestress.direct.result.summary.equilibriumOk = false; },
    p => { p.prestress.direct.convergence.finalNorms.forceResidual = 1; },
    p => { p.provenance.staticCaseReferences = []; },
    p => { delete p.prestress; },
  ]) corrupt(record,damage,'EIGEN_PRELOAD_UNQUALIFIED');
});

test('unqualified explicit compression stays comparison-only, including assumed zero forces', () => {
  const record = solve(modelWithTie(),'buckling',{referenceAxialForces:{M1:100}});
  const report = pass(record);
  assert.equal(report.summary.comparisonOnly,true);
  assert.equal(report.summary.comboId,null);
  assert.equal(report.summary.preloadBasis,'explicit-reference-forces');
  assert.equal(report.summary.assumedZeroMemberCount,1);
  assert.equal(report.summary.compressionMemberCount,1);
  assert.ok(report.summary.limitationCodes.includes('BUCKLING_COMPARISON_ONLY'));
  for (const channel of ['summary','modes','shapes']) {
    const data = read(record,{channel});
    assert.equal(data.comparisonOnly,true);
    assert.equal(data.preloadBasis,'explicit-reference-forces');
    assert.equal(data.designTransferAllowed,false);
  }
  for (const damage of [
    p => { p.comparisonOnly = false; },
    p => { p.designTransferAllowed = true; },
    p => { p.preload.assumedZeroMemberIds = ['M1']; },
    p => { p.preload.qualification.ok = true; },
    p => { delete p.preloadBasis; },
  ]) corrupt(record,damage,'EIGEN_PRELOAD_UNQUALIFIED');
});

test('MPC and diaphragm shapes retain all nodal components, including unrestrained rotations', () => {
  for (const [kind,rigid] of [['modal',false],['buckling',false],['modal',true]]) {
    const record = solve(modelWithTie(rigid),kind);
    const report = pass(record);
    assert.equal(report.tables.shapes.length,3);
    let turned = false;
    for (const {mode} of report.tables.modes) {
      const shapes = read(record,{channel:'shapes',mode}).rows;
      const a = shapes.find(r => r.nodeId === 'N2'), b = shapes.find(r => r.nodeId === 'N3');
      close(a.uy,b.uy);
      if (rigid) {
        close(b.ux,a.ux-3*a.rz);
        close(a.rz,b.rz);
        turned ||= Math.abs(a.rz) > 1e-6;
      }
    }
    if (rigid) assert.ok(turned);
  }
});

test('archive round-trip uses the checked product result with the same numerical document hash', () => {
  for (const record of [solve(beam(),'modal'),solve(beam(),'modal',{prestressed:true,gravityCombinationId:'D_ONLY'}),
    solve(beam(),'buckling'),solve(modelWithTie(),'buckling',{referenceAxialForces:{M1:100}})]) {
    const {model,origin,identity,result} = record;
    const store = createWorkflowResultStore();
    const restored = createWorkflowResultStore();
    try {
      const {kind,caseId,analysisRunId} = origin;
      store.recordAnalysis({id:analysisRunId,caseId,kind,runStatus:'ok',result},identity);
      const state = copy(store.exportState());
      assert.equal(restored.restoreState(state).ok,true);
      const saved = restored.getAnalysis(analysisRunId,identity);
      assert.equal(saved.stale,false);
      assert.equal(saved.designTransferAllowed,false);
      const p = saved.result.payload;
      const [source] = eigenCandidates(p,{...origin,resultHash:saved.resultHash,inputHash:saved.identity.inputHash},model);
      const report = pass({...record,p,source});
      assert.deepEqual(report.tables,copy(doc(record).tables));
      assert.equal(report.documentHash,doc(record).documentHash);
      const changed = structuredClone(model);
      changed.nodes[1].x += 1;
      const other = createWorkflowInputIdentity({model:changed,analysisCase:changed.analysisCases[0]});
      assert.equal(restored.getAnalysis(analysisRunId,other).stale,true);
      fail(doc({...record,model:changed}),'EIGEN_MODEL_MISMATCH');
      state.analyses[0].result.payload.modes[0].eigenvalue = 0;
      assert.throws(() => restored.restoreState(state),/CHECKPOINT_ANALYSIS_HASH_INVALID/);
    } finally {
      restored.dispose(); store.dispose();
    }
  }
});

test('blocked, not applicable and nonconverged models cannot produce a report', () => {
  const tension = beam();
  tension.loads[0].dir = '+x';
  const cases = [
    [solve(tension,'buckling'),'NO_COMPRESSIVE_PRELOAD'],
    [solve(beam(),'buckling',{modeCount:12}),'EIGEN_REQUEST_EXCEEDS_DIMENSION'],
    [solve(beam(0),'modal'),'NO_MASS'],
    [solve(beam(),'buckling',{preloadResult:{ok:true}}),'BUCKLING_EMBEDDED_PRELOAD_UNSUPPORTED'],
  ];
  for (const [record,code] of cases) {
    assert.equal(record.source.available,false);
    assert.equal(record.source.code,code);
    fail(doc(record),code);
    fail(read(record,{channel:'shapes'}),code);
  }
  const record = solve(beam(),'buckling');
  for (const damage of [
    p => { p.preload.qualification.checks.instability = false; },
    p => { p.preload.qualification.checks.equilibrium = false; },
    p => { p.preload.coverageComplete = false; },
    p => { p.referenceCompression[0].compression *= 2; },
    p => { delete p.preloadBasis; },
  ]) corrupt(record,damage,'EIGEN_PRELOAD_UNQUALIFIED');
  corrupt(record,p => { p.modes[1].converged = false; },'EIGEN_NOT_CONVERGED');
  corrupt(record,p => { p.modes[1].fullModeShape[0] = 1; },'EIGEN_MODEL_MISMATCH');
  corrupt(record,p => { p.modes[1].modeShape[0] = 2; },'EIGEN_NORMALIZATION_INVALID');
});

test('the entire set is checked before projecting a single mode, including archived modal records', () => {
  const record = solve(modelWithTie(),'modal');
  const second = record.p.modes[1];
  assert.equal(second.index,2);
  for (const damage of [
    p => { p.version = 'old'; },
    p => { p.status = 'unstable'; },
    p => { delete p.eigen.version; },
    p => { p.eigen.diagnostics.orthogonality.passed = false; },
    p => { p.eigen.diagnostics.finalMaximumResidual = 1; },
    p => { p.eigen.convergenceTrace.at(-1).eigenvalues[1] *= 2; },
    p => { p.modes.pop(); },
    p => { p.modes[1].vector[6] = NaN; },
    p => { p.modes[1].period = Infinity; },
    p => { p.modes[1].frequencyHz *= 2; },
    p => { p.modes[1].residualRecovery.passed = false; },
    p => { p.modes[1].participation.x.massRatio += 0.125; },
    p => { p.modes[1].normalization.generalizedMass = 4; },
    p => { p.modes[1].massNormalizedShape.N3[0] += 1; },
    p => { delete p.modes[1].massNormalizedRotationShape.N3; },
    p => { delete p.modes[1].vector[2]; },
    p => { p.units.modeVectorTranslation = 'mm'; },
    p => { p.diaphragmAssembly.massConservationPassed = false; },
    p => { p.analysisDomain.nodeIds.reverse(); },
  ]) corrupt(record,damage);
});

test('paging, row budgets and mismatched sources fail closed', () => {
  const record = solve(beam(),'buckling');
  for (const mode of [null,'1',0,-1,1.5,3,NaN]) {
    fail(doc(record,{mode}),'INVALID_MODE');
    fail(read(record,{mode,channel:'shapes'}),'INVALID_MODE');
  }
  for (const query of [{offset:-1},{limit:26},{limit:0},{limit:1.5},{offset:'1'}]) {
    fail(read(record,query),'INVALID_PAGE');
  }
  fail(read(record,{channel:'members'}),'INVALID_CHANNEL');
  fail(doc({...record,source:{...record.source,resultId:'MODAL:case-modal'}}),'EIGEN_SOURCE_MISMATCH');
  fail(doc({...record,source:{...record.source,comboId:'SLS'}}),'EIGEN_SOURCE_MISMATCH');
  const changed = copy(record.model);
  changed.analysisCases[0].settings.modeCount = 1;
  fail(doc({...record,model:changed}),'EIGEN_MODEL_MISMATCH');
  for (const sample of [record, solve(beam(),'modal',{prestressed:true,gravityCombinationId:'D_ONLY'})]) {
    const disabled = copy(sample.model);
    disabled.loadCombinations[0].enabled = false;
    const [candidate] = eigenCandidates(sample.p,sample.origin,disabled);
    assert.equal(candidate.available,false);
    assert.equal(candidate.code,'EIGEN_MODEL_MISMATCH');
  }
  const wrongUnits = copy(record.model);
  wrongUnits.units.length = 'mm';
  fail(doc({...record,model:wrongUnits}),'EIGEN_UNITS_UNSUPPORTED');
  const tooLarge = {...record.model,nodes:Array(3001)};
  fail(doc({...record,model:tooLarge}),'REPORT_SCOPE_TOO_LARGE');
});

test('the drawing is omitted above 380 members, shape pages still contain every node', () => {
  for (const n of [380,381]) {
    const model = beam();
    for (let i=2; i<=n; i++) {
      model.nodes.push({id:'B'+i,x:0,y:i*0.01,z:0,support:'fixed'});
      model.members.push({...model.members[0],id:'M'+i,n1:'B'+i});
    }
    const record = solve(model,'modal');
    const report = doc(record);
    assert.equal(report.ok,true,report.code);
    assert.equal(report.tables.shapes.length,n+1);
    assert.equal(report.geometry?.members.length,n===380 ? n : undefined);
    const page = read(record,{channel:'shapes',offset:25,limit:25});
    assert.equal(page.page.total,n+1);
    assert.deepEqual(page.rows,report.tables.shapes.slice(25,50));
    assert.equal(page.geometry,undefined);
  }
});
