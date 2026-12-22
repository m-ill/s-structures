import assert from 'node:assert/strict';
import test from 'node:test';
import { createCantileverTipLoad, createModel, createTwoStoryElasticFrameModel, buildLinearThaReport } from '../src/index.js';
import { runAnalysisCase } from '../src/ui/analysisRunners.js';
import { buildElasticResultViewModel } from '../src/ui/elasticResultVisualization.js';
import { buildElasticDynamicPacket } from '../src/dynamics/elasticDynamicPacket.js';
import { analyzeModel } from '../src/compute/product/elasticAnalysisWorkflow.js';
import { formatAnalysisCaseDetail, formatAnalysisCaseSummary } from '../src/compute/product/detailedReportData.js';

function beam(mass = 25) {
  const model = createCantileverTipLoad().model;
  model.nodes[1].mass = [0, 0, mass];
  return model;
}
const record = {
  direction:'z', modalModeCount:1, dt:0.01, accelerationUnit:'m/s2',
  accelerations:Array(13).fill(1), dampingRatio:0,
};
function run(model, settings, kind = 'linearTha') {
  const item = {id:'CASE1', kind, settings};
  const result = runAnalysisCase(model, item);
  const view = (state = {}, source = result) => buildElasticResultViewModel(model, item, source, state);
  return {item, result, payload:result.payload, view};
}
function close(actual, expected, tol = 2e-11) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < tol, actual + ' expected ' + expected);
}

for (const mass of [25,100]) test('THA response at N2 remains in physical units for mass ' + mass, () => {
  const model = beam(mass);
  const omega = Math.sqrt(3 * 200e6 * 0.0001 / 4 ** 3 / mass);
  // Exact recurrence of average-acceleration Newmark under a constant
  // acceleration step, zero initial displacement and velocity.
  const angle = 2 * Math.atan(omega * record.dt / 2);
  for (const integration of ['modal','direct']) {
    const input = {...record, integration};
    const {item,result,payload,view} = run(model,input);
    assert.ok(result.ok);
    assert.equal(result.designBlocked,true);
    assert.equal(payload.responseScope,'fixed-relative-node-component');
    assert.deepEqual(result.summary.responsePoint,payload.responsePoint);
    assert.equal(payload.responsePoint.nodeId,'N2');
    assert.equal(payload.responsePoint.component,'uz');
    assert.equal(payload.responsePoint.basis,'relative-to-ground');
    assert.equal(payload.responsePoint.displacementUnit,'m');
    for (const row of payload.rows) {
      const phase = angle * row.step;
      close(row.response.displacement, -(1 - Math.cos(phase)) / omega ** 2);
      close(row.response.velocity, -Math.sin(phase) / omega);
      close(row.response.acceleration, -Math.cos(phase));
      close(row.groundAcceleration,1);
    }
    const packet = buildElasticDynamicPacket(model, {kind:'linearTha', ...input, step:12, nodeIds:['N2']});
    assert.ok(packet.ok, packet.reason);
    const expected = packet.rows.find(row => row.entityId === 'N2' && row.component === 'uz').value;
    close(payload.rows[12].response.displacement,expected);
    close(result.summary.maxDisplacement,Math.abs(expected));
    for (const tab of ['displacement','velocity','acceleration','record']) {
      const current = view({view:tab, modeOrStep:12});
      const expectedValue = tab === 'record' ? 1 : payload.rows[12].response[tab];
      assert.equal(current.metrics[0].value,tab === 'record' ? 'Z' : 'N2 UZ');
      close(Number.parseFloat(current.metrics[2].value),expectedValue,5e-7);
      const unit = {displacement:'m', velocity:'m/s', acceleration:'m/s^2', record:'m/s^2'}[tab];
      assert.ok(current.metrics[2].value.endsWith(' ' + unit));
      assert.ok(current.notes[0].includes(integration === 'direct' ? '직접적분' : '모드중첩'));
    }
    assert.match(formatAnalysisCaseSummary(item.kind,result.summary),/N2 uz/);
    assert.match(formatAnalysisCaseDetail(item,result).headline,/N2 uz/);
    assert.match(buildLinearThaReport({CASE1:result}).rows[0].formattedPeak,/N2 uz/);
  }
});

test('THA compares the same signed physical component through a mixed translation and rotation history', () => {
  const model = beam();
  model.nodes[1].mass = [0,0,25,0,2,0];
  model.nodes.push({...model.nodes[1],id:'N3',x:8,mass:[0,0,10,0,3,0]});
  model.members.push({...model.members[0],id:'M2',n1:'N2',n2:'N3'});
  const input = {...record,modalModeCount:4,dampingType:'rayleigh',dampingRatio:0.03,
    accelerations:Array.from({length:161},(_,i) => 0.1*Math.sin(i*0.13) + 0.11*Math.sin(i*0.23))};
  const modal = run(model,{...input,integration:'modal'});
  const direct = run(model,{...input,integration:'direct'});
  assert.deepEqual(modal.payload.responsePoint,direct.payload.responsePoint);
  assert.equal(modal.payload.responsePoint.nodeId,'N3');
  let otherDominates = false;
  for (const row of direct.payload.rows) {
    const other = modal.payload.rows[row.step].response;
    for (const key of ['displacement','velocity','acceleration']) close(row.response[key],other[key]);
    close(row.response.displacement,row.fullDisplacement[14]);
    if (Math.abs(row.fullDisplacement[8]) > Math.abs(row.fullDisplacement[14])) otherDominates = true;
  }
  assert.ok(otherDominates);
  assert.equal(direct.view({modeOrStep:160}).tables[0].rows.at(-1)[0],160);
});

test('THA refuses legacy scalar sums, unlabelled vectors, altered peaks, and failed energy audits', () => {
  for (const integration of ['modal','direct']) {
    const model = beam();
    const {item,result,view} = run(model,{...record,integration});
    model.analysisCases = [item];
    for (const change of [
      old => {delete old.payload.responsePoint; delete old.summary.responsePoint;},
      old => {old.payload.responsePoint.nodeId = 'absent';},
      old => {old.payload.responsePoint.dof = 0;},
      old => {old.payload.rows[6].response.displacement *= 0.5;},
      old => {old.payload.rows[5].response.velocity = null;},
      old => {old.payload.maxDisplacement *= 5;},
      old => {old.payload.units.relativeAcceleration = 'g';},
      old => {old.payload.energy.qualified = false;},
    ]) {
      const old = structuredClone(result);
      change(old);
      assert.equal(view({},old).resultAvailable,false);
      assert.equal(view({},old).metrics.length,0);
      assert.equal(buildLinearThaReport({CASE1:old},model).rows[0].maxDisplacement,null);
      assert.doesNotMatch(formatAnalysisCaseDetail(item,old,model).headline,/N2 uz/);
    }
    item.status = 'stale';
    const archived = buildLinearThaReport({CASE1:result},model);
    assert.equal(archived.completedCount,0);
    assert.equal(archived.rows[0].maxDisplacement,null);
    assert.equal(archived.rows[0].energyQualified,null);
    assert.equal(formatAnalysisCaseDetail(item,result,model).headline,'stale');
    const strict = run(beam(),{...record,integration,energyTol:0});
    assert.equal(strict.result.status,'failed');
    assert.equal(strict.payload.reason,'DYNAMIC_HISTORY_ENERGY_FAILED');
    assert.equal(strict.result.summary.integration,integration);
    assert.equal(strict.payload.rows.length,0);
    assert.equal(strict.result.summary.maxDisplacement,null);
    assert.match(strict.view().notes.join(' '),/DYNAMIC_HISTORY_ENERGY_FAILED/);
    const loose = run(beam(),{...record,integration,energyTol:1});
    assert.equal(loose.payload.energy.tolerance,1e-8);
    assert.equal(loose.payload.energy.requestedTolerance,1);
  }
});

test('missing participating mode permits only the ground-motion record', () => {
  const model = beam();
  model.nodes[1].mass = [25,25,25];
  const input = {...record,direction:'x',modalModeCount:1};
  const modal = run(model,input);
  assert.equal(modal.result.summary.responsePoint,null);
  assert.equal(modal.result.summary.maxDisplacement,null);
  assert.equal(modal.view().activeTab,'record');
  assert.match(modal.view().notes.join(' '),/DYNAMIC_NO_PARTICIPATING_MODE/);
  assert.deepEqual(modal.view().tabs.map(tab => tab.id),['record']);
  const direct = run(model,{...input,integration:'direct'});
  assert.ok(direct.result.summary.maxDisplacement > 0);
  assert.equal(direct.result.summary.responsePoint.nodeId,'N2');
  const partial = run(model,{...input,integration:'direct',dampingType:'modal',dampingRatio:0.04});
  assert.match(partial.view().notes.join(' '),/DYNAMIC_UNRETAINED_MODES_UNDAMPED/);
});

test('saved THA limits use actual modes and condensed DOFs before resampling or dense integration', () => {
  const huge = {...record,dt:1,targetDt:1e-7,accelerations:[0,1]};
  for (const integration of ['modal','direct']) {
    const resampled = run(beam(),{...huge,integration});
    assert.equal(resampled.payload.reason,'DYNAMIC_HISTORY_BUDGET');
    assert.equal(resampled.payload.rows.length,0);
    assert.match(resampled.view().notes.join(' '),/20000/);
    const long = run(beam(),{...record,integration,accelerations:Array(20001).fill(0)});
    assert.equal(long.payload.reason,'DYNAMIC_HISTORY_BUDGET');
  }
  const one = run(beam(),{...huge,targetDt:0.0002,modalModeCount:48,accelerations:[0,0]});
  assert.equal(one.result.summary.modeCount,1);
  assert.equal(one.result.summary.rowCount,5001);
  const frame = createTwoStoryElasticFrameModel();
  for (const node of frame.nodes) if (node.z > 0) node.mass = [5,5,5];
  const input = {...record,direction:'x',dt:199.99,targetDt:0.01,accelerations:[0,1],modalModeCount:13};
  const modal = run(frame,input);
  assert.equal(modal.payload.reason,'DYNAMIC_HISTORY_BUDGET');
  assert.equal(modal.payload.detail.modes,13);
  const direct = run(frame,{...input,integration:'direct'});
  assert.equal(direct.payload.reason,'DYNAMIC_DIRECT_BUDGET');
  assert.equal(direct.payload.detail.activeDofs,54);
  assert.equal(direct.payload.detail.fullDofs,162);
  assert.equal(direct.payload.detail.samples,20000);
});

function column() {
  const model = createModel();
  model.nodes = [
    { id:'N1',x:0,y:0,z:0,support:'fixed' },
    { id:'N2',x:0,y:0,z:4,mass:[10,10,10] },
  ];
  model.members = [{id:'M1',type:'frame',n1:'N1',n2:'N2',matId:'steel',secId:'h300',
    localAxis:{roll:0,strongAxis:'z'},releases:{i:'rigid',j:'rigid'}}];
  model.loadCases = [{id:'D',name:'Dead',type:'dead'}];
  model.loadCombinations = [{id:'CO1',name:'D',type:'strength',factors:{D:1}}];
  model.loads = [{id:'PZ',type:'nodal',node:'N2',P:100,dir:'-z',case:'D'}];
  return model;
}
test('buckling binds the current static solution, rejects embedded force results, and explains tensile cases', () => {
  const model = column(), settings = {preloadCombinationId:'CO1',modeCount:2};
  const base = run(model,settings,'buckling');
  assert.equal(base.result.status,'ok');
  assert.equal(base.result.summary.preloadBasis,'current-model-first-order');
  const solved = analyzeModel({...model,analysisSettings:{...model.analysisSettings,pDeltaMethod:'off',includeGeometricStiffness:false}});
  const saved = JSON.parse(JSON.stringify(solved,(_,x) => x instanceof Set ? [...x] : x));
  model.loads[0].P = 500;
  const live = run(model,settings,'buckling');
  assert.equal(live.result.status,'ok');
  close(live.payload.criticalLoadFactor * 5,base.payload.criticalLoadFactor);
  for (const key of ['preloadResult','results','preload','axialForces']) {
    const stale = run(model,{...settings,[key]:saved},'buckling');
    assert.equal(stale.result.status,'failed');
    assert.equal(stale.result.designBlocked,true);
    assert.equal(stale.result.summary.criticalLoadFactor,null);
    assert.match(stale.view().notes.join(' '),/BUCKLING_EMBEDDED_PRELOAD_UNSUPPORTED/);
  }
  const old = structuredClone(base.result);
  delete old.payload.preloadBasis;
  assert.equal(base.view({},old).resultAvailable,false);
  assert.doesNotMatch(formatAnalysisCaseDetail(base.item,old).headline,/CLF/);
  model.loads[0].dir = '+z';
  const tension = run(model,settings,'buckling');
  assert.equal(tension.payload.status,'not-applicable');
  assert.equal(tension.result.summary.reason,'NO_COMPRESSIVE_PRELOAD');
  assert.equal(tension.result.summary.criticalLoadFactor,null);
  assert.equal(tension.view().metrics.length,0);
  assert.match(tension.view().notes.join(' '),/미적용.*NO_COMPRESSIVE_PRELOAD/);
});

test('explicit compression scales the comparison factor only and cannot become a qualified preload', () => {
  const model = column();
  const compare = force => run(model,{modeCount:2,referenceAxialForces:{M1:force}},'buckling');
  const a = compare(100), b = compare(200);
  assert.equal(a.result.status,'preliminary');
  assert.equal(a.result.designBlocked,true);
  assert.equal(a.result.summary.preloadBasis,'explicit-reference-forces');
  assert.equal(a.payload.preload.qualification.ok,false);
  assert.equal(a.payload.designTransferAllowed,false);
  assert.match(a.view().notes.join(' '),/비교용/);
  close(a.payload.criticalLoadFactor,2*b.payload.criticalLoadFactor);
  for (const force of [-1,'100',null]) assert.equal(compare(force).result.status,'failed');
  const mixed = run(model,{referenceAxialForces:{M1:100},preloadCombinationId:'CO1'},'buckling');
  assert.equal(mixed.payload.reason,'BUCKLING_REFERENCE_COMBINATION_CONFLICT');
});

test('registered mass source snapshots must match physical inputs despite changed name or entry order', () => {
  const model = column();
  const members = {id:'members',includeMemberMass:true,includeNodeMass:false,components:[]};
  const nodes = {id:'nodes',includeMemberMass:false,includeNodeMass:true,components:[]};
  model.massSources = [members,nodes];
  model.analysisSettings.massSourceId = nodes.id;
  const currents = run(model,{modalModeCount:3},'modal');
  const alternate = run(model,{modalModeCount:3,massSource:members.id},'modal');
  assert.equal(currents.payload.mass.total[0],10);
  assert.ok(currents.result.summary.firstPeriod > 10 * alternate.result.summary.firstPeriod);
  const same = run(model,{modalModeCount:3,massSourceId:nodes.id,massSource:{...nodes,name:'renamed'}},'modal');
  close(same.result.summary.firstPeriod,currents.result.summary.firstPeriod);
  const history = {...record,modalModeCount:3,direction:'x'};
  for (const patch of [
    {includeNodeMass:false}, {includeMemberMass:true}, {includeSelfWeight:true}, {includeShellMass:true},
    {gravity:10}, {entries:[{case:'D',factor:1}]},
  ]) {
    const massSource = {...nodes,...patch};
    for (const kind of ['modal','linearTha']) {
      const changed = run(model,{...(kind === 'modal' ? {modalModeCount:3} : history),massSource},kind);
      assert.equal(changed.result.status,'failed');
      assert.equal(changed.payload.reason,'DYNAMIC_MASS_SOURCE_STALE');
      assert.equal(changed.view().resultAvailable,false);
    }
    const packet = buildElasticDynamicPacket(model,{kind:'linearTha',...history,massSource});
    assert.equal(packet.reason,'DYNAMIC_MASS_SOURCE_STALE');
  }
  model.loadCases.push({id:'L',type:'live'});
  nodes.combos = [{case:'D',factor:1},{case:'L',factor:0.2}];
  const reordered = {...nodes,combos:[...nodes.combos].reverse()};
  assert.equal(run(model,{massSource:reordered},'modal').result.status,'ok');
  const changed = {...nodes,combos:[{case:'D',factor:1},{case:'L',factor:0.5}]};
  assert.equal(run(model,{massSource:changed},'modal').payload.reason,'DYNAMIC_MASS_SOURCE_STALE');
  model.massSources.push({...nodes});
  assert.equal(run(model,{massSource:'nodes'},'modal').payload.reason,'DYNAMIC_MASS_SOURCE_AMBIGUOUS');
});
