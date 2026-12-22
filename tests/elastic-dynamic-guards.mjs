import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCantileverTipLoad, analyzeDynamics, createMassSourceDefinition, runAnalysisCase,
} from '../src/index.js';
import { buildElasticDynamicPacket as packet } from '../src/dynamics/elasticDynamicPacket.js';
import { reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';

const spectrum = {method:'SRSS',directions:['z'],scale:1,points:[{period:0,sa:1}]};
const rsa = {kind:'responseSpectrum',modalModeCount:1,spectrum,nodeIds:['N2']};
const tha = {kind:'linearTha',modalModeCount:1,direction:'z',dt:0.02,accelerations:[0,1,0],accelerationUnit:'g'};
const pilotRsa = {
  kind:'responseSpectrum',modalModeCount:6,massSourceId:'MS-D',memberIds:['C100'],supportIds:['N000'],nodeIds:['N310'],
  spectrum:{...spectrum,directions:['x','y'],method:'CQC'},
};
function beam() {
  const model = createCantileverTipLoad().model;
  model.nodes[1].mass = [0,0,5];
  return model;
}
function blocked(model,input,reason) {
  const r = packet(model,input);
  assert.equal(r.ok,false);
  assert.equal(r.reason,reason,JSON.stringify([r.reason,r.detail]));
  assert.equal(r.status,reason === 'DYNAMIC_CANCELLED' ? 'cancelled' : 'blocked');
  assert.equal(r.designTransferAllowed,false);
  assert.equal(r.partialPublish,false);
  assert.equal(r.summary,null);
  assert.equal(r.binding,null);
  assert.deepEqual(r.rows,[]);
}
function close(a,b) { assert.ok(Math.abs(a-b) < 1e-9 * Math.max(1,Math.abs(b)),a + ' vs ' + b); }

test('Saved-case energy criteria are enforced on the whole record with explicit source and target hashes', () => {
  const model = beam();
  for (const integration of ['modal', 'direct']) {
    const input = { ...tha, integration, accelerations: [0, .05, -.05, .08, -.04, 0], recordId: 'sample-a',
      dampingRatio: .05, accelerationScale: 1, step: 0, stationRatio: .4, energyTol: 1e-8 };
    const result = packet(model, input);
    assert.ok(result.ok, result.reason);
    const h = result.summary.history;
    assert.equal(h.selectedStep, 0);
    assert.equal(h.selectedTime, 0);
    assert.equal(h.stationRatio, .4);
    assert.equal(h.dampingType, integration === 'modal' ? 'modal' : 'rayleigh');
    assert.equal(h.timeUnit, 's');
    assert.equal(h.sourceRecordHash, h.normalizedRecordHash);
    assert.equal(h.energy.qualified, true);
    assert.equal(h.energy.status, 'passed');
    assert.equal(h.energy.tolerance, 1e-8);
    assert.ok(h.energy.maxRelativeError > 0);
    assert.equal(packet(model, { ...input, energyTol: 1e-10 }).summary.history.energyTol, 1e-10);
    const capped = packet(model, { ...input, energyTol: .01 }).summary.history.energy;
    assert.equal(capped.requestedTolerance, .01);
    assert.equal(capped.tolerance, 1e-8);
    const failure = packet(model, { ...input, energyTol: 0 });
    assert.equal(failure.reason, 'DYNAMIC_HISTORY_ENERGY_FAILED');
    assert.equal(failure.detail.status, 'failed');
    assert.equal(failure.detail.qualified, false);
    assert.equal(failure.detail.tolerance, 0);
    assert.deepEqual(failure.rows, []);
    for (const energyTol of [null, -1, Infinity, NaN, '1e-8']) {
      blocked(model, { ...input, energyTol }, 'DYNAMIC_HISTORY_ENERGY_TOLERANCE_INVALID');
    }
    const coarse = packet(model, { ...input, targetDt: .1 }).summary.history;
    assert.equal(coarse.inputDt, .02);
    assert.equal(coarse.targetDt, .1);
    assert.equal(coarse.sourceRecordHash, h.sourceRecordHash);
    assert.notEqual(coarse.normalizedRecordHash, h.normalizedRecordHash);
    const alternate = packet(model, { ...input, targetDt: .1, accelerations: [0,0,0,0,0,0] }).summary.history;
    assert.equal(alternate.normalizedRecordHash, coarse.normalizedRecordHash);
    assert.notEqual(alternate.sourceRecordHash, coarse.sourceRecordHash);
  }
});

test('RSA exposes validated ordinate data and modal periods per direction without retaining caller references', () => {
  const input = structuredClone(pilotRsa);
  const result = packet(reconstructionBook().pages[0].model, input);
  assert.ok(result.ok, result.reason);
  assert.deepEqual(result.summary.spectrum.points, input.spectrum.points);
  assert.equal(result.summary.spectrum.dampingRatio, .05);
  assert.equal(result.summary.spectrum.scale, 1);
  assert.ok(result.summary.spectrum.pointsHash);
  input.spectrum.points[0].sa = 200;
  assert.equal(result.summary.spectrum.points[0].sa, 1);
  for (const item of result.summary.cases) {
    assert.deepEqual(item.modes.map(mode => mode.period), result.summary.periods);
    close(item.participatingMassRatio, item.modes.reduce((sum, mode) => sum + mode.massRatio, 0));
  }
});

test('selection, spectrum, history, unsupported keys and cancellation never produce partial results', () => {
  const model = beam();
  for (const [change,reason] of [
    [{kind:'static'},'DYNAMIC_KIND_INVALID'],
    [{offset:18},'DYNAMIC_PAGE_OUT_OF_RANGE'],
    [{limit:361},'DYNAMIC_PAGE_INVALID'],
    [{memberIds:['bad']},'DYNAMIC_MEMBER_SELECTION_INVALID'],
    [{linkIds:['bad']},'DYNAMIC_LINK_SELECTION_INVALID'],
    [{supportIds:['N2']},'DYNAMIC_SUPPORT_SELECTION_INVALID'],
    [{nodeIds:['N2','N2']},'DYNAMIC_NODE_SELECTION_INVALID'],
    [{stationRatio:1.1},'DYNAMIC_STATION_RATIO_INVALID'],
    [{modalModeCount:49},'DYNAMIC_MODE_COUNT_INVALID'],
    [{signal:{aborted:true}},'DYNAMIC_CANCELLED'],
    [{dampingRatio:0.05},'DYNAMIC_ARGUMENT_UNSUPPORTED'],
    [{spectrum:{...spectrum,pointUnit:'g'}},'DYNAMIC_ARGUMENT_UNSUPPORTED'],
    [{spectrum:{...spectrum,enabled:false}},'DYNAMIC_SPECTRUM_REQUIRED'],
    [{spectrum:{...spectrum,points:[...spectrum.points,...spectrum.points]}},'DYNAMIC_SPECTRUM_POINTS_INVALID'],
    [{spectrum:{...spectrum,points:[{period:0,sa:-1}]}},'DYNAMIC_SPECTRUM_POINTS_INVALID'],
    [{spectrum:{...spectrum,points:new Array(1)}},'DYNAMIC_SPECTRUM_POINTS_INVALID'],
    [{spectrum:{...spectrum,method:'NRC10'}},'DYNAMIC_COMBINATION_UNSUPPORTED'],
    [{spectrum:{...spectrum,directions:['x','x']}},'DYNAMIC_DIRECTIONS_INVALID'],
    [{spectrum:{...spectrum,directions:['x']}},'DYNAMIC_DIRECTIONAL_MASS_MISSING'],
    [{spectrum:{...spectrum,scale:0}},'DYNAMIC_SPECTRUM_PARAMETERS_INVALID'],
    [{spectrum:{...spectrum,minimumBaseShear:{z:-1}}},'DYNAMIC_MINIMUM_BASE_SHEAR_INVALID'],
    [{spectrum:{...spectrum,minimumBaseShear:{z:2},applyBaseShearScaling:false}},'DYNAMIC_SCALING_POLICY_CONFLICT'],
  ]) blocked(model,{...rsa,...change},reason);
  for (const [change,reason] of [
    [{direction:'q'},'DYNAMIC_HISTORY_METHOD_INVALID'],
    [{integration:'nonlinear'},'DYNAMIC_HISTORY_METHOD_INVALID'],
    [{dampingType:'custom'},'DYNAMIC_DAMPING_INVALID'],
    [{accelerationUnit:'gal'},'DYNAMIC_ACCELERATION_UNITS_INVALID'],
    [{timeUnit:'ms'},'DYNAMIC_ACCELERATION_UNITS_INVALID'],
    [{accelerations:[0,Infinity]},'DYNAMIC_GROUND_MOTION_INVALID'],
    [{accelerations:[0,,0]},'DYNAMIC_GROUND_MOTION_INVALID'],
    [{accelerations:new Array(20001).fill(1)},'DYNAMIC_GROUND_MOTION_INVALID'],
    [{times:[0,0.03,0.05]},'DYNAMIC_HISTORY_TIME_INVALID'],
    [{targetDt:1e-50},'DYNAMIC_HISTORY_STEP_INVALID'],
    [{targetDt:0.015},'DYNAMIC_HISTORY_STEP_INVALID'],
    [{step:3},'DYNAMIC_STEP_OUT_OF_RANGE'],
    [{interpolation:'hold'},'GROUND_MOTION_INTERPOLATION_UNSUPPORTED'],
    [{initialDisplacement:1},'DYNAMIC_ARGUMENT_UNSUPPORTED'],
    [{step:0,signal:{aborted:true}},'DYNAMIC_CANCELLED'],
  ]) blocked(model,{...tha,...change},reason);
});

test('unsupported behavior, displacement, prestress, stiffness and shape cannot masquerade as elastic', () => {
  const model = beam();
  blocked(model,{...rsa,prestressed:true},'DYNAMIC_PRESTRESS_UNSUPPORTED');
  blocked(model,{...rsa,rcStiffnessMode:'cracked'},'RC_STIFFNESS_MODE_UNSUPPORTED');
  blocked({...model,wallEquivalents:[{}]},rsa,'DYNAMIC_SHELL_RECOVERY_UNSUPPORTED');
  blocked({...model,plates:[{}]},rsa,'DYNAMIC_SHELL_RECOVERY_UNSUPPORTED');
  blocked({...model,slabs:[{type:'shell'}]},rsa,'DYNAMIC_SHELL_RECOVERY_UNSUPPORTED');
  blocked({...model,zeroLengthPmmHinges:[{}]},rsa,'DYNAMIC_NONLINEAR_ELEMENT_UNSUPPORTED');
  model.members[0].nonlinear = {hinges:[{end:'i'}]};
  blocked(model,tha,'DYNAMIC_NONLINEAR_ELEMENT_UNSUPPORTED');
  delete model.members[0].nonlinear;
  blocked({...model,nodes:Array(601).fill(model.nodes[0])},rsa,'DYNAMIC_MODEL_BUDGET');
  blocked({...model,nodes:Array(101).fill(model.nodes[0])},{...tha,integration:'direct'},'DYNAMIC_MODEL_BUDGET');
  model.members[0].behavior = 'tensionOnly';
  blocked(model,rsa,'DYNAMIC_MEMBER_TYPE_UNSUPPORTED');
  assert.equal(analyzeDynamics(model).reason,'DYNAMIC_UNILATERAL_MEMBER_UNSUPPORTED');
  delete model.members[0].behavior;
  model.nodes[0].settlement = {uz:-0.002};
  blocked(model,tha,'DYNAMIC_IMPOSED_DISPLACEMENT_UNSUPPORTED');
  assert.equal(analyzeDynamics(model).reason,'DYNAMIC_IMPOSED_DISPLACEMENT_UNSUPPORTED');
});

test('MS-D load components, aliases, paging and independent axis scales retain a single analysis identity', () => {
  const model = reconstructionBook().pages[0].model;
  const full = packet(model,pilotRsa);
  assert.equal(full.ok,true,JSON.stringify([full.reason,full.detail]));
  assert.equal(full.page.total,36);
  assert.equal(full.summary.spectrum.pointCount,1);
  assert.equal(full.summary.spectrum.scale,1);
  assert.equal(full.summary.massSource,'MS-D');
  close(full.summary.cases[0].totalMass,120.2098575966309);
  const first = packet(model,{...pilotRsa,limit:14});
  const next = packet(model,{...pilotRsa,offset:first.page.nextOffset});
  assert.deepEqual(first.binding,next.binding);
  assert.equal(next.page.nextOffset,null);
  assert.deepEqual([...first.rows,...next.rows],full.rows);
  const alternate = {...pilotRsa,massSourceId:undefined,massSource:createMassSourceDefinition({
    id:'MS-D-new',includeNodeMass:false,combos:[{case:'D',factor:1}],
  })};
  const named = packet(model,alternate);
  assert.deepEqual(named.rows,full.rows);
  assert.notEqual(named.binding.analysisId,full.binding.analysisId);
  const changed = packet(model,{...pilotRsa,spectrum:{...pilotRsa.spectrum,minimumBaseShear:{x:200}}});
  assert.notEqual(changed.binding.analysisId,full.binding.analysisId);
  close(changed.summary.cases[0].baseShear,200);
  close(changed.summary.cases[1].scaleFactor,1);
  assert.deepEqual(changed.rows.slice(18),full.rows.slice(18));
  for (const entry of full.summary.cases) for (const mode of entry.modes) close(mode.baseShear,-mode.baseReaction);
  assert.equal(JSON.stringify(full).includes('"vector":'),false);
});

test('unknown and ambiguous mass inputs stop both the raw solver and the packet', () => {
  const model = reconstructionBook().pages[0].model;
  blocked(model,{...pilotRsa,massSourceId:undefined},'DYNAMIC_MASS_SOURCE_SELECTION_REQUIRED');
  const raw = analyzeDynamics(model,{modalModeCount:3,responseSpectrum:{enabled:false}});
  close(raw.mass.total[0],120.2098575966309);
  const two = {...model,massSources:[...model.massSources,{...model.massSources[0],id:'MS-2'}]};
  assert.equal(analyzeDynamics(two).reason,'DYNAMIC_MASS_SOURCE_SELECTION_REQUIRED');
  for (const [input,reason] of [
    [{massSourceId:'missing'},'DYNAMIC_MASS_SOURCE_UNKNOWN'],
    [{massSource:{}},'DYNAMIC_MASS_SOURCE_INVALID'],
    [{massSource:{includeUnknownMass:true}},'DYNAMIC_MASS_SOURCE_INVALID'],
    [{massSourceId:'MS-D',massSource:{}},'DYNAMIC_MASS_SOURCE_AMBIGUOUS'],
    [{massSource:{components:[{caseId:'L',factor:-1}]}},'DYNAMIC_MASS_FACTOR_INVALID'],
    [{massSource:{components:[{caseId:'D',factor:1}],combos:[{case:'D',factor:0.5}]}},'DYNAMIC_MASS_FACTORS_CONFLICT'],
    [{massSource:{components:[{kind:'missing',factor:1}]}},'DYNAMIC_MASS_COMPONENT_UNSUPPORTED'],
    [{massSource:{includeNodeMass:false,components:[{kind:'node-mass'}]}},'DYNAMIC_MASS_COMPONENT_CONFLICT'],
  ]) {
    blocked(model,{...pilotRsa,massSourceId:undefined,...input},reason);
    assert.equal(analyzeDynamics(model,{...input,responseSpectrum:{enabled:false}}).reason,reason);
  }
  const m = beam();
  m.nodes[1].mass = [0,0,5,0,1,0];
  blocked(m,{...rsa,massSource:{includeNodeMass:false}},'NO_MASS');
  const source = {includeNodeMass:true,combos:[{case:'D',factor:1}]};
  m.loadCases = [{id:'D',name:'D',type:'dead'}];
  m.loads = [{id:'H',type:'nodal',case:'D',node:'N2',dir:'+x',P:3}];
  assert.equal(analyzeDynamics(m,{massSource:source}).reason,'DYNAMIC_MASS_INPUT_IGNORED');
});

test('physical, case-derived and explicit self weight of a tapered beam share one source', () => {
  const m = createCantileverTipLoad().model;
  m.materials[0].density = 7.85;
  m.sections.push({...m.sections[0],id:'larger',A:0.04});
  m.members[0].taper = {profile:'linear',sectionIdJ:'larger'};
  m.analysisSettings.includeSelfWeight = true;
  m.loadCases = [{id:'D',name:'D',type:'dead'}];
  m.loadCombinations = [{id:'D',name:'D',factors:{D:1}}];
  m.loads = [{id:'D1',type:'nodal',case:'D',node:'N2',dir:'-z',P:9.80665}];
  const freeMass = 7.85 * 4 * (0.02 + 0.04) / 2 / 2;
  const physical = {includeMemberMass:true,includeSelfWeight:true,includeNodeMass:false};
  for (const [massSource,expected] of [
    [null,freeMass], [physical,freeMass],
    [{...physical,combos:[{case:'D',factor:1}]},freeMass+1],
    [{components:[{caseId:'D',factor:1}]},freeMass+1],
    [{components:[{caseId:'D',factor:0.5}]},(freeMass+1)/2],
  ]) {
    const result = packet(m,{...rsa,massSource,modalModeCount:3});
    assert.equal(result.ok,true,result.reason);
    close(result.summary.cases[0].totalMass,expected);
  }
  const result = analyzeDynamics(m,{massSource:{...physical,combos:[{case:'D',factor:1}]},responseSpectrum:{enabled:false}});
  assert.equal(result.mass.massSource.physicalMemberMassDeduplicated,true);
  close(result.mass.massSource.totalMass,2 * freeMass + 1);
});

test('product modal, spectrum and both linear-history routes honor MS-D, Vmin and targetDt', () => {
  const model = reconstructionBook().pages[0].model;
  const named = (kind,settings,inputRefs={massSourceId:'MS-D'}) => runAnalysisCase(model,{id:'A',kind,inputRefs,settings});
  const modal = named('modal',{modalModeCount:3});
  assert.equal(modal.status,'ok');
  close(modal.payload.mass.total[0],120.2098575966309);
  const response = named('responseSpectrum',{modalModeCount:6,spectrum:{...spectrum,directions:['x'],minimumBaseShear:{x:200}}});
  assert.equal(response.status,'ok');
  close(response.payload.combined.x.baseShear,200);
  for (const integration of ['modal','direct']) {
    const settings = {modalModeCount:3,integration,direction:'x',dt:0.02,targetDt:0.01,accelerations:[0,1,0]};
    const history = named('linearTha',settings);
    assert.equal(history.status,integration === 'modal' ? 'preliminary' : 'ok');
    assert.equal(history.payload.rows.length,5);
    assert.equal(history.payload.record.sourceSampleCount,3);
    const bad = named('linearTha',{...settings,massSourceId:'missing'},{});
    assert.equal(bad.status,'failed');
    assert.equal(bad.summary.ok,false);
    assert.equal(bad.payload.reason,'DYNAMIC_MASS_SOURCE_UNKNOWN');
    assert.equal(named('linearTha',{...settings,direction:'q'}).status,'failed');
  }
  assert.equal(named('responseSpectrum',{spectrum:{method:'INVALID'}}).status,'failed');
});
