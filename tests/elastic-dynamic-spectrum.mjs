import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCantileverTipLoad, createModel } from '../src/index.js';
import { buildElasticDynamicPacket } from '../src/dynamics/elasticDynamicPacket.js';

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1e-5, Math.abs(expected)), actual + ' vs ' + expected);
}
function run(model, input) {
  const result = buildElasticDynamicPacket(model, {kind:'responseSpectrum', ...input});
  assert.equal(result.ok, true, JSON.stringify([result.reason, result.detail]));
  assert.equal(result.concurrent, false);
  assert.equal(result.designTransferAllowed, false);
  assert.equal(result.partialPublish, false);
  assert.ok(result.rows.every((row) => row.magnitudeOnly && row.value >= 0 && row.step === null));
  assert.ok(result.summary.maxEquilibriumResidual < 1e-7);
  return result;
}
const row = (r, id, component) => r.rows.find((entry) => entry.entityId === id && entry.component === component);
const unitSpectrum = {directions:['z'], method:'CQC', scale:1, points:[{period:0, sa:1}]};
const single = {modalModeCount:1, nodeIds:['N2'], spectrum:unitSpectrum};
function beam() {
  const model = createCantileverTipLoad().model;
  model.nodes[1].mass = [0,0,5];
  return model;
}

test('one-mode cantilever has signed modal actions, independent peak units and exactly one Vmin scale', () => {
  const model = beam();
  const before = structuredClone(model);
  const r = run(model, single);
  const k = 3 * 200e6 * 0.0001 / 4 ** 3;
  close(r.summary.periods[0], 2 * Math.PI * Math.sqrt(5 / k));
  close(row(r, 'N2', 'uz').value, 5 / k);
  close(row(r, 'N2', 'ry').modalValues[0], -5 * 4 ** 2 / (2 * 200e6 * 0.0001));
  close(row(r, 'N1', 'rz').modalValues[0], -5);
  close(row(r, 'N1', 'rmy').value, 20);
  close(row(r, 'M1', 'Vy').value, 5);
  close(row(r, 'M1', 'Mz').value, 20);
  assert.equal(row(r, 'M1', 'Mz').position, 0);
  assert.equal(row(r, 'M1', 'Mz').unit, 'kN.m');
  assert.equal(row(r, 'N2', 'ry').unit, 'rad');
  assert.equal(row(r, 'N1', 'rz').unit, 'kN');
  const scaled = run(model, {...single, stationRatio:0.5, spectrum:{...unitSpectrum, minimumBaseShear:{z:10}}});
  close(scaled.summary.cases[0].baseShear, 10);
  close(scaled.summary.cases[0].beforeBaseShear, 5);
  close(row(scaled, 'M1', 'Mz').modalValues[0], 10);
  close(row(scaled, 'M1', 'Mz').position, 2);
  close(row(scaled, 'M1', 'Mz').scaleFactor, 2);
  close(row(scaled, 'M1', 'Mz').value, 20);
  close(row(scaled, 'N2', 'uz').value, 10 / k);
  assert.deepEqual(model, before);
});

test('support and nodal-spring reaction split by stiffness in each mode', () => {
  const model = beam();
  Object.assign(model.nodes[1], {support:'spring', spring:{kz:937.5}});
  const r = run(model, single);
  close(row(r, 'N1', 'rz').modalValues[0], -2.5);
  close(row(r, 'N2', 'rz').modalValues[0], -2.5);
  close(row(r, 'M1', 'Mz').value, 10);
  close(r.summary.cases[0].baseShear, 5);
});

test('propped cantilever against the 11/16 and 5/16 hand solution, with two levels of MPCs', () => {
  const model = createCantileverTipLoad().model;
  model.nodes.push({id:'M',x:2,y:0,z:0,mass:[0,0,5]}, {id:'B',x:4,y:0,z:-2,support:'fixed'},
    {id:'T',x:4,y:0,z:-1,support:'custom',fix:[true,true,false,true,true,true]});
  model.members[0].n2 = 'M';
  model.members.push({...model.members[0],id:'M2',n1:'M',n2:'N2'});
  model.constraints = [['T','B'],['N2','T']].map(([slave,master]) => ({
    id:'tie'+slave,type:'mpc',slave:{node:slave,dof:'uz'},terms:[{node:master,dof:'uz',c:1}],d:0,
  }));
  const r = run(model, single);
  close(row(r, 'N1', 'rz').modalValues[0], -5 * 11 / 16);
  close(row(r, 'B', 'rz').modalValues[0], -5 * 5 / 16);
  close(row(r, 'N1', 'rmy').value, 5 * (2 - 4 * 5 / 16));
  close(r.summary.cases[0].baseShear, 5);
});

// Reuse the repository's archived independent OpenSees runs. The public
// packet computes the responses from geometry, material and excitation only.
const read = (path) => JSON.parse(readFileSync(new URL('../verification/opensees/' + path, import.meta.url), 'utf8'));
const references = read('results.json').rows;
const expected = (id, index) => references[id + '-' + String(index).padStart(2, '0')];
function archived(id, method, points, nodeIds, memberIds) {
  const model = {...createModel(), ...read('models/' + id + '.json')[0]};
  return run(model, {
    nodeIds, memberIds, supportIds:[], stationRatio:0, modalModeCount:id === 'SR2' ? 4 : 2,
    spectrum:{directions:['x'], method, dampingRatio:id === 'SR2' ? 0.04 : 0.05, scale:9.80665, points},
  });
}

test('OpenSees SR1 frame periods, floor displacements and four beam/column end moments', () => {
  const periods = [0,0.03,0.125,0.5868,0.66,1.562,4.12,10];
  const sa = [0.5,0.5,1.355,1.355,1.355,0.576,0.218,0.037];
  const members = ['C10','C20','B11','B21'];
  const r = archived('SR1','SRSS',periods.map((period,i) => ({period,sa:sa[i]})), ['1-0','2-0'], members);
  r.summary.periods.forEach((value,i) => close(value,expected('SR1',i+1)));
  close(row(r,'1-0','ux').value * 1000,expected('SR1',3));
  close(row(r,'2-0','ux').value * 1000,expected('SR1',4));
  members.forEach((id,i) => close(row(r,id,'Mz').value,expected('SR1',5+i)));
});

test('OpenSees SR2 rigid diaphragm, close periods and signed CQC combination', () => {
  for (const method of ['SRSS','CQC']) {
    const r = archived('SR2',method,[{period:0,sa:0.4}],['CM2'],[]);
    r.summary.periods.forEach((value,i) => close(value,expected('SR2',i+1)));
    close(row(r,'CM2','ux').value * 1000,expected('SR2',method === 'CQC' ? 6 : 5));
  }
});

test('OpenSees SR2b close modes, torsional coupling, center displacements and three brace forces', () => {
  const points = [{period:0.320640,sa:0.794273},{period:0.326887,sa:0.810009}];
  const members = ['E1-0-0-0','E1-0-1-0','E1-0-0-1'];
  for (const method of ['CQC','SRSS']) {
    const r = archived('SR2b',method,points,['L3F0N0'],members);
    const [t1,t2] = r.summary.periods;
    close(1 / t1,expected('SR2b',1));
    close(1 / t2,expected('SR2b',2));
    const offset = method === 'CQC' ? 0 : 1;
    const beta = t1 / t2, zeta2 = 0.05 ** 2;
    const rho = offset ? 0 : 8 * zeta2 * (1 + beta) * beta ** 1.5 / ((1 - beta ** 2) ** 2 + 4 * zeta2 * beta * (1 + beta) ** 2);
    const combine = ([a,b]) => Math.sqrt(a*a + b*b + 2*rho*a*b);
    const rz = row(r,'L3F0N0','rz');
    const center = (component,distance) => combine(row(r,'L3F0N0',component).modalValues.map((v,i) => v + distance * rz.modalValues[i]));
    close(center('ux',-10.16) * 1000,expected('SR2b',3+offset));
    close(center('uy',10.16) * 1000,expected('SR2b',6+offset));
    close(rz.value,expected('SR2b',9+offset));
    members.forEach((id,i) => close(row(r,id,'N').value,expected('SR2b',12+3*i+offset)));
    assert.ok(r.warnings.includes('DYNAMIC_PARTICIPATING_MASS_LOW'));
  }
});
