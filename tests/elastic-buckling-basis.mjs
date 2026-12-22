import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createCantileverTipLoad, analyzeModel } from '../src/index.js';
import { runAnalysisCase, runAnalysisCaseAsync } from '../src/ui/analysisRunners.js';
import { displayedCaseSettings, caseFormPatch } from '../src/ui/analysisCaseForm.js';
import { executeProductionEigen } from '../src/compute/adapters/eigenProductionAdapter.js';
import { createEigenAnalysisService } from '../src/compute/product/eigenAnalysisService.js';
import { normalizeProductAnalysisCaseSettings } from '../src/compute/product/analysisCaseSettings.js';
import { estimateGlobalBucklingTrace } from '../src/dynamics/globalBuckling.js';
import { eigenCandidates, projectEigenDocument } from '../src/core/elasticEigenPacket.js';
import { runElasticQuery as read } from '../tools/elastic/headless.mjs';

// Vertical clamped-free member. The benchmark section has no self-weight or
// shear flexibility. EImin = 200 GPa x 8e-5 m^4 = 16,000 kN m^2.
function column(n = 1) {
  const m = createCantileverTipLoad({ L:4 }).model;
  const [base,top] = m.nodes;
  const member = m.members[0];
  m.nodes = Array.from({length:n+1},(_,i) => ({
    ...(i ? top : base), id:'N'+i, x:0, y:0, z:4*i/n,
  }));
  m.members = Array.from({length:n},(_,i) => ({...member,id:'M'+(i+1),n1:'N'+i,n2:'N'+(i+1)}));
  m.loadCases = [{id:'D',type:'dead',name:'Permanent'},{id:'L',type:'live',name:'Variable'}];
  m.loads = [
    {id:'PD',case:'D',type:'nodal',node:'N'+n,dir:'-z',P:400},
    {id:'PL',case:'L',type:'nodal',node:'N'+n,dir:'-z',P:100},
  ];
  m.loadCombinations = [
    ['DL',1,1],['D_ONLY',1,0],['L_ONLY',0,1],['TWICE',2,2],['FACTORED',1.2,1.6],['OPPOSED',1,-1],
  ].map(([id,D,L]) => ({id,name:id,type:'service',factors:{D,L}}));
  m.analysisCases = [{id:'BL',kind:'buckling',name:'Buckling',enabled:true,status:'not-run',
    settings:{modeCount:2,preloadCombinationId:'DL'}}];
  m.analysisSettings = {...m.analysisSettings,includeSelfWeight:false,includeGeometricStiffness:false,
    pDeltaMethod:'off',responseSpectrum:{enabled:false}};
  return m;
}
const query = {method:'buckling',caseId:'BL',channel:'summary'};
const solve = model => runAnalysisCase(model,model.analysisCases[0]);
const close = (actual, expected, tol = 1e-9) => assert.ok(Number.isFinite(actual)
  && Math.abs(actual-expected) <= tol*Math.max(1,Math.abs(expected)), actual+' != '+expected);
const origin = {kind:'buckling',source:'workflow',caseId:'BL',analysisRunId:'current',resultHash:'result',inputHash:'input'};
const unsupported = 'BUCKLING_LOAD_PATTERN_UNSUPPORTED';
const conflict = 'BUCKLING_PRELOAD_COMBINATION_CONFLICT';
const invalid = (result, code) => {
  assert.equal(result.ok,false);
  assert.equal(result.reasonCode,code);
  assert.equal(result.criticalLoadFactor,null);
  assert.equal(result.modes.length,0);
};

// For trial field w(s) = 1-cos(pi*s/(2L)), integral(EI*w''^2)/integral(w'^2)
// is the exact Euler load. A single cubic beam has a distinct discrete root:
// det([[12,-6],[-6,4]] - r*[[36,-3],[-3,4]]) = 12-156r+135r^2.
const length = 4, EI = 16000;
const eulerLoad = Math.PI**2*EI/(4*length**2);
const r = (156-Math.sqrt(156**2-4*135*12))/(2*135);
const elementLoad = 30*EI*r/length**2;

test('the eigenvalue scales all signed factors in the current first-order combination', async () => {
  const model = column();
  const statics = analyzeModel(model);
  assert.ok(statics.ok);
  for (const [id,force] of [['DL',500],['D_ONLY',400],['L_ONLY',100],['TWICE',1000],['FACTORED',640],['OPPOSED',300]]) {
    model.analysisCases[0].settings.preloadCombinationId = id;
    const {status,payload:p} = solve(model);
    assert.equal(status,'ok',p.reason);
    assert.equal(p.preload.combinationId,id);
    assert.equal(p.preload.qualification.ok,true);
    assert.equal(p.preloadBasis,'current-model-first-order');
    assert.equal(p.comparisonOnly,false);
    for (const value of statics.byCombo[id].memberResults.M1.N) close(value,-force);
    close(p.preload.referenceAxialForces.M1,force);
    close(p.referenceCompression[0].compression,force);
    close(p.criticalLoadFactor*force,elementLoad);
    close(p.modes[1].loadFactor*force,elementLoad*1.25);
    const info = await read(model,query);
    assert.ok(info.ok,info.code);
    assert.equal(info.source.comboId,id);
    assert.equal(info.summary.preloadBasis,p.preloadBasis);
    close(info.summary.criticalLoadFactor,p.criticalLoadFactor);
  }
});

test('mesh refinement approaches the Euler load for 400 + 100, not the fixed-plus-variable equation', () => {
  let prior = Infinity;
  for (const n of [1,2,4,8]) {
    const p = solve(column(n)).payload;
    assert.equal(p.referenceCompression.length,n);
    for (const row of p.referenceCompression) close(row.compression,500);
    const lambda = p.criticalLoadFactor;
    const error = Math.abs(lambda*500/eulerLoad-1);
    assert.ok(error < prior);
    prior = error;
    if (n === 1) close(lambda,elementLoad/500);
    if (n === 8) {
      close(lambda,eulerLoad/500,2.1e-6);
      assert.ok(400+lambda*100 < 0.4*eulerLoad);
      assert.ok((eulerLoad-400)/100 > 4*lambda);
    }
  }
});

test('an explicit compression pattern stays comparison-only at the same numerical factor', async () => {
  const m = column();
  const qualified = solve(m).payload;
  const item = m.analysisCases[0];
  item.settings = {modeCount:2,referenceAxialForces:{M1:500}};
  const {status,payload:p} = solve(m);
  assert.equal(status,'preliminary');
  close(p.criticalLoadFactor,qualified.criticalLoadFactor);
  assert.equal(p.preloadBasis,'explicit-reference-forces');
  assert.equal(p.preload.qualification.ok,false);
  assert.equal(p.preload.combinationId,null);
  assert.equal(p.comparisonOnly,true);
  assert.equal(p.designTransferAllowed,false);
  const info = await read(m,query);
  assert.equal(info.source.comboId,null);
  assert.equal(info.comparisonOnly,true);
  assert.equal(info.summary.preloadBasis,'explicit-reference-forces');
  item.input = {comboId:'DL'};
  invalid(solve(m).payload,'BUCKLING_REFERENCE_COMBINATION_CONFLICT');
  assert.equal((await read(m,{...query,channel:'report'})).code,'BUCKLING_REFERENCE_COMBINATION_CONFLICT');
});

test('legacy aliases and edits keep the effective input owner and change the actual combination', async () => {
  const m = column(), item = m.analysisCases[0];
  for (const settings of [{},{_elasticCommand:'buckling',gravityCombinationId:null,prestressed:false},
    {comboId:'DL'},{combinationId:'DL'},{comboId:'DL',preloadCombinationId:'DL',combinationId:'DL'}]) {
    item.settings = settings;
    close(solve(m).payload.criticalLoadFactor,elementLoad/500);
  }
  item.settings = {preloadCombinationId:'D_ONLY',combinationId:'DL',numberOfModes:2};
  item.input = {preloadCombinationId:'DL',comboId:'DL'};
  const display = displayedCaseSettings(item);
  assert.equal(display.preloadCombinationId,'DL');
  close(solve(m).payload.criticalLoadFactor,elementLoad/500);
  const state = value => JSON.stringify([['ssBucklingCombo',value],['ssBucklingModeCount','2']]);
  const patch = caseFormPatch(item,{...display,preloadCombinationId:'L_ONLY'},state('DL'),state('L_ONLY'));
  assert.equal(patch.input.preloadCombinationId,'L_ONLY');
  assert.equal(patch.input.comboId,'L_ONLY');
  assert.equal(patch.settings.combinationId,'L_ONLY');
  assert.equal(patch.settings.numberOfModes,2);
  Object.assign(item,patch);
  assert.equal(displayedCaseSettings(item).preloadCombinationId,'L_ONLY');
  close((await read(m,query)).summary.criticalLoadFactor,elementLoad/100);
});

test('saved split loading, conflicting aliases and disabled combinations cannot publish results', async () => {
  const original = column(), p = solve(original).payload;
  const [source] = eigenCandidates(p,origin,original);
  assert.equal(source.available,true);
  for (const [property,extra,reason] of [
    ['settings',{fixedLoadCombinationId:'D_ONLY',variableLoadCombinationId:'L_ONLY'},unsupported],
    ['settings',{constantLoadCases:['D'],proportionalLoadCases:['L']},unsupported],
    ['input',{gravityCombinationId:'D_ONLY'},unsupported],
    ['input',{loadPattern:{fixed:{D:1},incremental:{L:1}}},unsupported],
    ['inputRefs',{constantCombinationId:'D_ONLY'},unsupported],
    ['settings',{comboId:'D_ONLY'},conflict],
    ['input',{combinationId:'L_ONLY'},conflict],
  ]) {
    const m = column(), item = m.analysisCases[0];
    item[property] = {...item[property],...extra};
    invalid(solve(m).payload,reason);
    invalid((await runAnalysisCaseAsync(m,item)).payload,reason);
    const report = await read(m,{...query,channel:'report'});
    assert.equal(report.code,reason);
    assert.equal(report.html,undefined);
    // A valid stored solution for a different loading rule cannot be relabelled.
    assert.equal(eigenCandidates(p,origin,m)[0].code,reason);
    assert.equal(projectEigenDocument(m,p,source).code,reason);
  }
  const disabled = column();
  disabled.loadCombinations[0].enabled = false;
  invalid(solve(disabled).payload,'PRELOAD_COMBINATION_NOT_FOUND');
  assert.equal((await read(disabled,query)).code,'PRELOAD_COMBINATION_NOT_FOUND');
});

test('both the worker and low-level solver reject silently dropped or conflicting load selectors', async () => {
  const m = column(), item = m.analysisCases[0];
  const preloadResult = analyzeModel(m);
  const worker = createEigenAnalysisService({
    worker:{workerFactory:(url,options)=>new Worker(url,options)},
  });
  const run = (settings,options={}) => worker.runBuckling(m,{caseId:item.id,settings,options,preloadResult});
  try {
    const ok = await run(item.settings);
    assert.equal(ok.execution.target,'cpu');
    close(ok.result.criticalLoadFactor,elementLoad/500);
    close(estimateGlobalBucklingTrace(m,{modeCount:2,preloadCombination:{id:'L_ONLY'},preloadResult})
      .criticalLoadFactor,elementLoad/100);
    for (const extra of [{fixedLoads:{D:1},variableLoads:{L:1}},{gravityCombinationId:'D_ONLY'}]) {
      invalid((await run({...item.settings,...extra})).result,unsupported);
      invalid((await run(item.settings,extra)).result,unsupported);
      invalid(estimateGlobalBucklingTrace(m,{...item.settings,...extra,preloadResult}),unsupported);
    }
    invalid((await run(item.settings,{preloadCombinationId:'D_ONLY'})).result,conflict);
    invalid((await run(item.settings,{comboId:'D_ONLY'})).result,conflict);
    const changed = structuredClone(preloadResult);
    changed.byCombo.DL = changed.byCombo.L_ONLY;
    invalid(estimateGlobalBucklingTrace(m,{...item.settings,preloadResult:changed}),'PRELOAD_RESULT_NOT_QUALIFIED');
    const revised = column();
    revised.loads[0].P = 900;
    close(solve(revised).payload.criticalLoadFactor,elementLoad/1000);
    invalid((await worker.runBuckling(revised,{caseId:item.id,settings:item.settings,preloadResult})).result,
      'BUCKLING_PRELOAD_MODEL_MISMATCH');
    for (const edit of [
      x => { x.loadCombinations[0].factors.D = 1.2; },
      x => { x.nodes[1].z += 1; },
      x => { x.materials[0].E *= 2; },
      x => { x.analysisSettings.includeSelfWeight = true; },
      x => { x.nodes[1].support = 'roller'; },
    ]) {
      const adjusted = column();
      edit(adjusted);
      invalid(estimateGlobalBucklingTrace(adjusted,{...item.settings,preloadResult}),'BUCKLING_PRELOAD_MODEL_MISMATCH');
    }
    invalid(estimateGlobalBucklingTrace(m,{...item.settings,preloadResult,results:{M1:{N:[-900]}}}),
      'BUCKLING_EMBEDDED_PRELOAD_UNSUPPORTED');
    item.input = {permanentCombinationId:'D_ONLY',incrementalCombinationId:'L_ONLY'};
    invalid((await run(item.settings)).result,unsupported);
    const normalized = normalizeProductAnalysisCaseSettings('buckling',item.settings,item.input,item);
    invalid((await executeProductionEigen('globalBuckling',{model:m,settings:normalized,preloadResult})).result,unsupported);
    invalid((await executeProductionEigen('globalBuckling',{model:m,analysisCase:item,preloadResult})).result,unsupported);
  } finally {
    await worker.dispose();
  }
});
