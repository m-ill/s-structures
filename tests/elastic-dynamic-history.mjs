import test from 'node:test';
import assert from 'node:assert/strict';
import { createCantileverTipLoad, createModel, runLinearDirectTha } from '../src/index.js';
import { buildElasticDynamicPacket } from '../src/dynamics/elasticDynamicPacket.js';
import { rayleighDampingFromModes } from '../src/dynamics/linearDirectIntegration.js';
import { reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';

const settings = {
  kind:'linearTha', direction:'z', modalModeCount:1, dt:0.01, accelerationUnit:'m/s2',
  accelerations:Array.from({length:101},(_,i) => 0.2 * Math.sin(0.04 * i)), nodeIds:['N2'],
};
function run(model, changes = {}) {
  const result = buildElasticDynamicPacket(model, {...settings, ...changes});
  assert.equal(result.ok,true,JSON.stringify([result.reason,result.detail]));
  assert.equal(result.partialPublish,false);
  assert.equal(result.designTransferAllowed,false);
  assert.equal(result.concurrent,false);
  assert.ok(result.rows.every((r) => !r.magnitudeOnly && r.time === r.step * result.summary.history.dt));
  assert.ok(result.summary.maxEquilibriumResidual < 1e-7);
  assert.ok(result.summary.history.energy.maxRelativeError < 1e-8);
  return result;
}
function beam() {
  const model = createCantileverTipLoad().model;
  model.nodes[1].mass = [0,0,5];
  return model;
}
function close(a,b,tolerance = 1e-10) {
  assert.ok(Math.abs(a-b) <= tolerance * Math.max(1,Math.abs(b)), a + ' vs ' + b);
}
const row = (r,id,component) => r.rows.find((item) => item.entityId === id && item.component === component);

for (const integration of ['modal','direct']) {
  test(integration + ' constant base acceleration converges to the analytical cantilever response at order two', () => {
    const model = beam();
    const k = 3 * 200e6 * 0.0001 / 4 ** 3;
    const omega = Math.sqrt(k / 5);
    const exact = -(1 - Math.cos(omega * 0.12)) / (omega ** 2);
    const errors = [0.01,0.005,0.0025].map((dt) => {
      const step = Math.round(0.12 / dt);
      const r = run(model,{dt,step,integration,stationRatio:0.25,dampingRatio:0,accelerations:Array(step+1).fill(1)});
      const u = row(r,'N2','uz').value;
      assert.equal(r.summary.responseScope,'signed-selected-step');
      assert.ok(r.rows.every((entry) => entry.step === step));
      assert.ok(u < 0);
      close(row(r,'N1','rz').value,-k * u);
      close(row(r,'M1','Vy').value,k * u);
      close(row(r,'M1','Mz').value,3 * k * u);
      close(row(r,'M1','Mz').position,1);
      return Math.abs(u - exact);
    });
    assert.ok(errors[2] < 1e-6);
    assert.ok(errors[0] / errors[1] > 3.95 && errors[1] / errors[2] > 3.95);
  });

  test(integration + ' g conversion, resampling and signed peak replay preserve the exact controlling step', () => {
    const model = beam();
    const input = {integration, recordId:'pulse', accelerationUnit:'g', accelerationScale:0.5, dt:0.02,
      targetDt:0.01, accelerations:[0,0.1,0,-0.1,0]};
    const peak = run(model,input);
    const h = peak.summary.history;
    assert.equal(h.recordId,'pulse');
    assert.equal(h.sourceSampleCount,5);
    assert.equal(h.sampleCount,9);
    close(h.dt,0.01);
    close(h.inputDt,0.02);
    close(h.totalAccelerationScale,9.80665 / 2);
    const directUnits = run(model,{integration,accelerations:[0,0.05,0.1,0.05,0,-0.05,-0.1,-0.05,0].map((a) => a * 9.80665 / 2)});
    peak.rows.forEach((entry,i) => close(entry.value,directUnits.rows[i].value));
    const action = row(peak,'M1','Mz');
    const replay = run(model,{...input,step:action.step,stationRatio:action.position/4});
    close(row(replay,'M1','Mz').value,action.value);
    const quiet = run(model,{integration,accelerations:[0,0,0]});
    assert.ok(quiet.rows.every((entry) => entry.value === 0 && entry.step === 0));
  });
}

test('Phase 21 reconstructed three-story model, all 27 modes against direct integration along each axis', () => {
  const model = reconstructionBook().pages[0].model;
  const snapshot = structuredClone(model);
  for (const dampingType of ['modal','rayleigh']) for (const direction of ['x','y','z']) {
    const input = {
      direction, nodeIds:['N310'], modalModeCount:27, massSourceId:'MS-D', dampingType,
      memberIds:['BX10','BY100','C100'], supportIds:['N000','N010'],
    };
    const modal = run(model,input);
    const direct = run(model,{...input,integration:'direct'});
    assert.equal(modal.summary.modeCount,27);
    assert.equal(modal.summary.massSource,'MS-D');
    assert.equal(modal.rows.length,36);
    close(modal.summary.cases[0].totalMass,120.2098575966309);
    close(modal.summary.cases[0].participatingMassRatio,1);
    close(modal.summary.cases[0].baseReaction,direct.summary.cases[0].baseReaction);
    assert.ok(modal.summary.cases[0].baseShear > 0);
    modal.rows.forEach((item,i) => {
      const actual = direct.rows[i];
      assert.equal(actual.entityId,item.entityId);
      assert.equal(actual.component,item.component);
      close(item.value,actual.value);
      if (Math.abs(item.value) > 1e-8) assert.equal(actual.step,item.step);
    });
  }
  assert.deepEqual(model,snapshot);
});

test('direct damping, energy work, coincident frequencies and checkpoint integrity', () => {
  const repeated = rayleighDampingFromModes([[1,0],[0,1]],[[25,0],[0,25]],[{omega:5},{omega:5}],0.03);
  close(repeated.matrix[0][0],2 * 0.03 * 5);
  close(repeated.matrix[1][1],2 * 0.03 * 5);
  const input = {
    mass:[[5]], stiffness:[[937.5]], damping:[[10]], influence:[1], dt:0.01, accelerationUnit:'g',
    accelerations:settings.accelerations, initialDisplacement:[0.01], initialVelocity:[0.2], checkpointEvery:20,
  };
  let checkpoint;
  const full = runLinearDirectTha({...input, onCheckpoint:(c) => { checkpoint ??= c; }});
  assert.ok(full.energy.dampingDissipation > 0);
  assert.ok(full.energy.maxRelativeError < 1e-12);
  const loss = full.rows.slice(1).reduce((sum,r,i) =>
    sum + 10 * input.dt * ((full.rows[i].velocity[0] + r.velocity[0]) / 2) ** 2,0);
  close(full.energy.dampingDissipation,loss);
  close(full.finalState.mechanicalEnergy + loss,full.energy.initialEnergy + full.energy.externalWork);
  const resumed = runLinearDirectTha({...input,restart:checkpoint});
  assert.deepEqual(resumed.rows,full.rows);
  for (const changed of [{initialVelocity:[0.21]},{initialDisplacement:[0.011]},{displacementUnit:'mm'}]) {
    assert.throws(() => runLinearDirectTha({...input,restart:checkpoint,...changed}),{code:'LINEAR_THA_RESTART_HASH_MISMATCH'});
  }
  const tampered = structuredClone(checkpoint);
  tampered.state.velocity[0] += 0.1;
  assert.throws(() => runLinearDirectTha({...input,restart:tampered}),{code:'LINEAR_THA_CHECKPOINT_INVALID'});
  assert.throws(() => runLinearDirectTha({...input,targetDt:0.03}),{code:'LINEAR_THA_NONUNIFORM_TARGET_STEP'});
  assert.throws(() => runLinearDirectTha({...input,targetDt:1e-16}),{code:'GROUND_MOTION_RESAMPLE_BUDGET'});
  assert.throws(() => runLinearDirectTha({...input,stiffness:[[NaN]]}),{code:'LINEAR_THA_MATRIX_INVALID'});
  assert.throws(() => runLinearDirectTha({...input,initialVelocity:[Infinity]}),{code:'LINEAR_THA_VECTOR_INVALID'});
});

test('restrained eccentric floor has physical Rz inertia and a non-modal ground reaction', () => {
  const m = createCantileverTipLoad().model;
  m.sections[0].Iy = m.sections[0].Iz = 1e-4;
  m.nodes = [
    {id:'A',x:0,y:-1,z:0,support:'fixed'}, {id:'B',x:0,y:1,z:0,support:'fixed'},
    {id:'R',x:0,y:-1,z:3,mass:[0,0,0,0,0,1],support:'custom',fix:[true,false,true,true,true,false]},
    {id:'F',x:0,y:1,z:3,mass:[4,0,0,0,0,1],support:'custom',fix:[false,false,true,true,true,false]},
  ];
  m.members = [{...m.members[0],n1:'A',n2:'R'},{...m.members[0],id:'M2',n1:'B',n2:'F'}];
  m.loads = [];
  m.diaphragms = [{id:'roof',type:'rigid',nodeIds:['R','F']}];
  const node = (packet,id,component) => packet.rows.find((v) =>
    v.entityType === 'node' && v.entityId === id && v.component === component);
  const options = {direction:'x',nodeIds:['R','F'],step:15};
  const modal = run(m,options);
  const k = 12*200e6*1e-4/3**3 + 2*80e6*2e-5/(3*2**2);
  const mass = 4 + (1+1)/2**2;
  close(modal.summary.periods[0],2*Math.PI*Math.sqrt(mass/k));
  const u = node(modal,'F','ux').value;
  close(node(modal,'R','ux').value,0);
  close(node(modal,'R','rz').value,-u/2);
  close(node(modal,'F','rz').value,-u/2);
  // The acceleration term survives at the restraint even with a full modal
  // basis. The relative reference excludes the mass of directly fixed DOFs.
  const expected = -(4/mass)*k*u + (4 - 4**2/mass)*settings.accelerations[15];
  close(modal.summary.cases[0].baseReaction,expected);
  assert.equal(modal.summary.history.groundConstraintCorrection,'mass-projected-ground-restraint-force');
  const spectrum = buildElasticDynamicPacket(m,{kind:'responseSpectrum',modalModeCount:1,nodeIds:['R','F'],
    spectrum:{method:'CQC',directions:['x'],scale:1,points:[{period:0,sa:1}]}});
  assert.equal(spectrum.ok,true,spectrum.reason);
  close(spectrum.summary.cases[0].baseShear,4**2/mass);
  close(node(spectrum,'F','ux').modalValues[0],4/k);
  close(node(spectrum,'R','rz').modalValues[0],-2/k);
  for (const modalModeCount of [1,2]) {
    if (modalModeCount === 2) {
      m.nodes[3].fix[4] = false;
      m.nodes[3].mass[4] = 1;
    }
    for (const dampingType of ['modal','rayleigh']) {
      const input = {...options,dampingType,modalModeCount};
      const a = run(m,input), b = run(m,{...input,integration:'direct'});
      close(a.summary.cases[0].baseReaction,b.summary.cases[0].baseReaction);
      a.rows.forEach((entry,i) => close(entry.value,b.rows[i].value));
    }
  }
});

test('basic link forces include shear-distance coupling in modal, direct and response spectrum paths', () => {
  const m = createModel({
    nodes:[{id:'B',x:0,y:0,z:0,support:'fixed'},{id:'T',x:2,y:0,z:0,mass:[2,2,2,1,1,1]}],
    members:[],links:[{id:'L1',n1:'B',n2:'T',stiffness:[100,200,300,400,500,600],shearDist:0.4}],
    materials:[],sections:[],analysisSettings:{modalModeCount:6,responseSpectrum:{enabled:false}},
  });
  const input = {direction:'y',modalModeCount:6,dampingType:'modal',nodeIds:['T'],step:15};
  const a = run(m,input), b = run(m,{...input,integration:'direct'});
  assert.equal(a.summary.linkCount,1);
  assert.equal(a.rows.filter((r) => r.entityType === 'link').length,6);
  a.rows.forEach((r,i) => close(r.value,b.rows[i].value));
  const uy = row(a,'T','uy').value, rz = row(a,'T','rz').value;
  const shear = 200*(uy - 2*0.4*rz);
  close(row(a,'L1','Vy').value,shear);
  close(row(a,'L1','Mz').value,600*rz);
  close(row(a,'B','ry').value,-shear);
  close(row(a,'B','rmz').value,-2*0.6*shear - 600*rz);
  const rsa = buildElasticDynamicPacket(m,{kind:'responseSpectrum',modalModeCount:6,
    memberIds:[],linkIds:['L1'],supportIds:[],spectrum:{method:'SRSS',directions:['x'],scale:1,points:[{period:0,sa:1}]}});
  assert.equal(rsa.ok,true,rsa.reason);
  assert.equal(rsa.rows.length,6);
  assert.ok(rsa.rows.every((v) => v.axis === 'local' && v.position === null && v.magnitudeOnly));
  close(row(rsa,'L1','N').value,2);
});

test('pin, finite rotational spring and axial-only member recover their physical section forces', () => {
  for (const spring of [0,10000]) {
    const model = beam();
    Object.assign(model.nodes[1],{support:'custom',fix:[false,true,false,true,true,true]});
    model.members[0].releases = spring ? {i:'rigid',j:'rigid',spring:{rzJ:spring}} : {i:'rigid',j:'pin'};
    const EI = 200e6*1e-4, L = 4;
    const b = 6*EI/L**2, c = 4*EI/L + spring;
    const k = 12*EI/L**3 - b**2/c;
    for (const integration of ['modal','direct']) {
      const h = run(model,{integration,stationRatio:1,step:15});
      const u = row(h,'N2','uz').value;
      close(h.summary.periods[0],2*Math.PI*Math.sqrt(5/k));
      close(row(h,'M1','Mz').value,-spring*b*u/c);
      close(row(h,'M1','Vy').value,k*u);
    }
  }
  const truss = beam();
  Object.assign(truss.nodes[1],{mass:[4,0,0],support:'custom',fix:[false,true,true,true,true,true]});
  truss.members[0].type = 'truss';
  truss.loads = [];
  for (const integration of ['modal','direct']) {
    const h = run(truss,{integration,direction:'x',step:15});
    close(row(h,'M1','N').value,(200e6*0.02/4)*row(h,'N2','ux').value);
    for (const key of ['Vy','Vz','Tq','My','Mz']) close(row(h,'M1',key).value,0);
  }
});
