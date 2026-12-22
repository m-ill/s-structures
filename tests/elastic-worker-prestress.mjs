import assert from 'node:assert/strict';
import {createCantileverTipLoad,createModel} from '../src/index.js';
import {buildElasticDynamicPacket} from '../src/dynamics/elasticDynamicPacket.js';
import {buildElasticResultViewModel} from '../src/ui/elasticResultVisualization.js';
import {directionalMass} from '../src/core/directionalMass.js';
import {runAnalysisCase,createAnalysisCaseResult,normalizeAnalysisCaseSettings} from '../src/ui/analysisRunners.js';
import {executeProductionEigen} from '../src/compute/adapters/eigenProductionAdapter.js';
import {responseSpectrumPayload} from '../src/compute/product/eigenCasePayload.js';
import {defaultMassReference,massSourceOptions,readMassSource} from '../src/ui/analysisCaseForm.js';
import {namedElasticInput} from '../src/compute/product/elasticCaseInput.js';

const model=createModel({
  nodes:[{id:'N1',x:0,y:0,z:0,support:'fixed'},{id:'N2',x:0,y:0,z:4,mass:[10,10,10]}],
  members:[{id:'M1',type:'frame',n1:'N1',n2:'N2',matId:'steel',secId:'h300',localAxis:{roll:0,strongAxis:'z'}}],
  loadCases:[{id:'D',type:'dead',name:'Dead'}], loadCombinations:[{id:'G',type:'service',name:'G',factors:{D:1}}],
  loads:[{id:'P',type:'nodal',node:'N2',P:100,dir:'-z',case:'D'}],
  analysisSettings:{includeSelfWeight:false,modalModeCount:3,responseSpectrum:{enabled:false}},
});
const spectrum={method:'SRSS',directions:['x','y'],scale:9.80665,dampingRatio:.05,points:[{period:0,sa:.4},{period:5,sa:.2}]};
const snapshot=structuredClone(model);
const omega={};
for (const kind of ['modal','responseSpectrum']) for (const id of [null,'G','missing']) {
  const request={modalModeCount:3,prestressed:!!id,gravityCombinationId:id,...(kind==='responseSpectrum'?{spectrum}:{})};
  const item={id:'C1',kind,settings:request};
  const expected=runAnalysisCase(model,item);
  const cfg=normalizeAnalysisCaseSettings(kind,request,{},item);
  const settings={...cfg,responseSpectrum:kind==='modal'?{enabled:false}:cfg.spectrum};
  const {result}=await executeProductionEigen('modalRsa',{model,settings});
  const payload=kind==='modal'?result:responseSpectrumPayload(result,cfg);
  const worker=createAnalysisCaseResult(item,payload,cfg);
  assert.equal(worker.status,expected.status);
  if (id==='missing') {
    assert.equal(worker.status,'failed');
    assert.equal(worker.payload.reason,'PRESTRESS_GRAVITY_COMBINATION_NOT_FOUND');
    assert.equal(worker.payload.reason,expected.payload.reason);
    assert.equal(worker.designBlocked,true);
    continue;
  }
  assert.equal(result.ok,true,JSON.stringify(result.reason));
  const direct=kind==='modal'?expected.payload:expected.payload.modalAnalysis;
  assert.ok(direct.modes.length>0);
  assert.deepEqual(result.modes.map(m=>m.omega),direct.modes.map(m=>m.omega));
  omega[kind+'-'+id]=result.modes[0].omega;
  assert.equal(result.provenance.stiffnessBasis,id?'gravity-tangent-Kt':'elastic-Ke');
  if (id) {
    assert.equal(result.prestress.direct.stability.stable,true);
    assert.equal(result.prestress.direct.convergence.finalLoadFactor,1);
    assert.ok(omega[kind+'-G'] < omega[kind+'-null']);
  }
  if (kind==='responseSpectrum') {
    assert.equal(payload.modalAnalysis.modes.length,direct.modes.length);
    assert.deepEqual(payload.combined,expected.payload.combined);
  }
}
assert.deepEqual(model,snapshot);

for (const kind of ['modal','responseSpectrum']) {
  for (const issue of ['DISABLED','AMBIGUOUS']) {
    const input = structuredClone(model);
    if (issue === 'DISABLED') input.loadCombinations[0].enabled = false;
    else input.loadCombinations.push({...input.loadCombinations[0],name:'Duplicate',enabled:false});
    const settings = {modalModeCount:3,prestressed:true,gravityCombinationId:'G',
      ...(kind === 'responseSpectrum' ? {spectrum} : {})};
    const item = {id:'G-CASE',kind,settings};
    const cfg = normalizeAnalysisCaseSettings(kind,settings,{},item);
    const direct = runAnalysisCase(input,item);
    const {result} = await executeProductionEigen('modalRsa',{model:input,
      settings:{...cfg,responseSpectrum:kind === 'modal' ? {enabled:false} : cfg.spectrum}});
    const payload = kind === 'modal' ? result : responseSpectrumPayload(result,cfg);
    const worker = createAnalysisCaseResult(item,payload,cfg);
    const reason = 'PRESTRESS_GRAVITY_COMBINATION_'+issue;
    for (const run of [direct,worker]) {
      assert.equal(run.ok,false);
      assert.equal(run.status,'failed');
      assert.equal(run.designBlockReason,reason);
      assert.equal(run.payload.reason,reason);
      assert.equal(run.payload.stage,'gravity-preload');
      assert.equal(run.payload.designTransferAllowed,false);
      assert.equal(run.payload.prestress,null);
      assert.deepEqual(run.payload.modes,[]);
      assert.equal(run.payload.rsa,null);
      const view = buildElasticResultViewModel(input,item,run);
      assert.equal(view.resultAvailable,false);
      assert.ok(view.notes.some(note => note.includes(reason)));
    }
  }
}

// One valid direction cannot qualify a request that also contains one with
// no directional mass or no participating mode. Check both product paths.
const vertical = createCantileverTipLoad().model;
vertical.nodes[1].mass = [0,0,25];
const rolled = value => {
  const m = structuredClone(model);
  m.members[0].localAxis.roll = value;
  return m;
};
for (const [input,directions,modalModeCount,method,reason] of [
  [vertical,['z','x'],1,'SRSS','DYNAMIC_DIRECTIONAL_MASS_MISSING'],
  [model,['y','x'],1,'CQC','DYNAMIC_NO_PARTICIPATING_MODE'],
  [rolled(1e-5),['x'],1,'SRSS','DYNAMIC_PARTICIPATION_NEGLIGIBLE'],
  [rolled(0.001),['x'],1,'CQC',null],
  [vertical,['z'],1,'SRSS',null],
  [model,['x','y'],3,'CQC',null],
]) {
  const kind = 'responseSpectrum';
  const settings = {modalModeCount,spectrum:{...spectrum,method,directions,applyBaseShearScaling:false}};
  const item = {id:'RSA',kind,settings};
  const direct = runAnalysisCase(input,item);
  const cfg = normalizeAnalysisCaseSettings(kind,settings,{},item);
  const {result} = await executeProductionEigen('modalRsa',{model:input,settings:{...cfg,responseSpectrum:cfg.spectrum}});
  assert.equal(result.ok,true); // The low-level diagnostic modes remain available.
  const worker = createAnalysisCaseResult(item,responseSpectrumPayload(result,cfg),cfg);
  const packet = buildElasticDynamicPacket(input,{kind,...settings});
  assert.equal(direct.status,worker.status);
  assert.equal(packet.ok,!reason);
  assert.equal(packet.reason,reason);
  for (const run of [direct,worker]) {
    const view = buildElasticResultViewModel(input,item,run);
    assert.equal(view.resultAvailable,!reason);
    assert.equal(run.ok,!reason);
    if (reason) {
      assert.equal(run.status,'failed');
      assert.equal(run.designBlocked,true);
      assert.equal(run.designBlockReason,reason);
      assert.equal(run.payload.direction,'x');
      assert.equal(run.payload.reason,reason);
      assert.equal(run.payload.designTransferAllowed,false);
      assert.deepEqual(run.payload.combined,{});
      assert.deepEqual(run.payload.modal,[]);
      assert.deepEqual(run.summary.directions,[]);
      assert.ok(view.notes.some(note => note.includes(reason)));
      assert.ok(view.notes.some(note => note.includes('X 방향')));
      assert.deepEqual(view.tables,[]);
    } else {
      assert.deepEqual(run.summary.directions,directions);
      for (const direction of directions) assert.ok(run.payload.combined[direction].baseShear > 0);
      if (input.members[0].localAxis.roll === 0.001) {
        const ratio = run.payload.combined.x.participatingMassRatio;
        assert.ok(ratio > 1e-12 && ratio < 1e-8);
        assert.equal(run.status,'review-required');
      }
    }
  }
}
// The product check uses the unclamped sum and shares the recovery limits.
const check = ratio => directionalMass({mass:{total:[1,0,0]},
  modes:[{participation:{x:{massRatio:ratio}}}]},'x');
assert.equal(check(1+1e-7).reason,undefined);
assert.equal(check(1+2e-7).reason,'DYNAMIC_MASS_PARTICIPATION_INVALID');
assert.equal(check(1e-12).reason,'DYNAMIC_PARTICIPATION_NEGLIGIBLE');
assert.equal(check(1.01e-12).reason,undefined);
for (const [input,reason] of [[model,'DYNAMIC_NO_PARTICIPATING_MODE'],[rolled(1e-5),'DYNAMIC_PARTICIPATION_NEGLIGIBLE']]) {
  const history = {kind:'linearTha',modalModeCount:1,direction:'x',dt:0.01,
    accelerations:[0,1,-0.5,0],accelerationUnit:'m/s2',dampingRatio:0};
  assert.equal(buildElasticDynamicPacket(input,{...history,integration:'modal'}).reason,reason);
  const direct = buildElasticDynamicPacket(input,{...history,integration:'direct'});
  assert.equal(direct.ok,true,direct.reason);
  assert.ok(direct.rows.some(row => row.value > 0));
}

const massModel={analysisSettings:{massSourceId:'B'},massSources:[
  {id:'A',name:'First',includeNodeMass:true},
  {id:'B',name:'Active',includeMemberMass:true},
]};
assert.deepEqual(defaultMassReference(massModel),{id:'B'});
assert.deepEqual(readMassSource('B',massModel),{id:'B'});
assert.match(massSourceOptions(massModel)[0].label,/B/);
const saved={kind:'responseSpectrum',massSourceId:'B',settings:{spectrum}};
assert.equal(namedElasticInput(saved,{}).massSourceId,'B');
assert.throws(()=>namedElasticInput({...saved,inputRefs:{massSourceId:'A'}},{}),{code:'DYNAMIC_CASE_ARGUMENT_CONFLICT'});
assert.equal(defaultMassReference({...massModel,analysisSettings:{}}),null);
assert.deepEqual(defaultMassReference({...massModel,analysisSettings:{},massSources:[massModel.massSources[1]]}),{id:'B'});
assert.deepEqual(defaultMassReference({...massModel,analysisSettings:{massSource:'B'}}),{id:'B'});
console.log('PASS current gravity preload, blocked case, modal/RSA adapter parity and registered masses',omega);
