import assert from 'node:assert/strict';
import { createCantileverUdl } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';

// Closed-form checks in m / kN, global +z upwards. These do not use any
// solver stiffness, coordinate-transform, constraint or load-recovery helper.
function fixture() {
  const { model } = createCantileverUdl({ L: 4, w: 3 });
  model.analysisSettings.responseSpectrum.enabled = false;
  return model;
}
const fixed = (id, x, z = 0) => ({ id, x, y: 0, z, support: 'fixed' });
const guided = (id, x, z, component = 2) => ({
  ...fixed(id, x, z), support: 'custom', fix: Array.from({ length: 6 }, (_, i) => i !== component),
});
const tie = (id, node, terms, dof = 'uz') => ({
  id, type: 'mpc', slave: { node, dof }, d: 0,
  terms: terms.map(([node, c, dof = 'uz']) => ({ node, c, dof })),
});
const load = (node, P) => ({ id: 'P' + node, type: 'nodal', node, case: 'D', P: Math.abs(P), dir: P < 0 ? '-z' : '+z' });
const moment = (node, M) => ({ id: 'M' + node, type: 'nmoment', node, case: 'D', M, axis: 'y' });
const near = (a, b, key) => assert.ok(Number.isFinite(a) && Math.abs(a-b) <= 1e-7 * Math.max(1, Math.abs(b)), key + ': ' + a + ' != ' + b);
let count = 0;
async function check(label, m, reactions, forceSum, momentSum) {
  for (const method of ['off', 'direct']) {
    const model = structuredClone(m);
    model.analysisSettings.pDeltaMethod = method;
    const { result: r } = await executeProductionElastic({ model, computeTarget: 'cpu' });
    const combo = method === 'direct' ? r.pDelta?.byCombo?.D_ONLY?.result : r.byCombo?.D_ONLY;
    const tag = label + ' ' + method;
    assert.ok(r.ok && combo?.ok, [tag, r.pDelta?.byCombo?.D_ONLY?.reason, JSON.stringify(r.validation?.errors)].join(' '));
    assert.equal(combo.summary.equilibriumStatus, 'PASS', tag);
    for (const [id, [rz, rmy]] of Object.entries(reactions)) {
      near(combo.reactions[id]?.rz, rz, tag + ' Rz ' + id);
      near(combo.reactions[id]?.rmy, rmy, tag + ' My ' + id);
    }
    let force = 0, moment = 0;
    for (const [id, value] of Object.entries(combo.reactions)) {
      const node = model.nodes.find(item => item.id === id);
      force += value.rz;
      moment += value.rmy + node.z * value.rx - node.x * value.rz;
    }
    near(force, forceSum, tag + ' force resultant');
    near(moment, momentSum, tag + ' moment resultant');
    near(combo.summary.totalReaction[2], force, tag + ' actual support sum');
    count++;
  }
}
const tests = [];
for (const path of ['roller', 'one', 'chain']) {
  const m = fixture();
  if (path === 'roller') m.nodes[1].support = 'roller';
  else {
    m.nodes.push(fixed('B', 4, -2));
    if (path === 'one') m.constraints = [tie('c1', 'N2', [['B', 1]])];
    else {
      m.nodes.push(guided('T', 4, -1));
      m.constraints = [tie('c1', 'T', [['B', 1]]), tie('c2', 'N2', [['T', 1]])];
    }
  }
  // Rprop = 3wL/8, Mfixed = -wL²/8. All three restraints are equivalent.
  tests.push([path, m, { N1: [7.5, -6], [path === 'roller' ? 'N2' : 'B']: [4.5, 0] }, 12, -24]);
}
{
  const m = fixture();
  m.nodes[1].support = 'roller';
  m.nodes[1].settlement = { uz: -0.01 };
  m.loads[0].w = 12;
  // EI = 20,000 kN·m². The downward prop displacement reduces its
  // upright reaction by 3 EI d / L³ = 9.375 kN.
  tests.push(['settlement', m, { N1: [39.375, -61.5], N2: [8.625, 0] }, 48, -96]);
}
{
  const m = fixture();
  m.nodes = [
    { ...fixed('A',0), support:'custom', fix:[true,true,true,true,false,true] },
    { ...fixed('B',4), support:'roller' }, { id:'D', x:6, y:0, z:0 },
    { ...fixed('C',8), support:'roller' },
  ];
  m.members = [['A','B'],['B','D'],['D','C']].map(([n1,n2],i) => ({...m.members[0],id:'E'+i,n1,n2}));
  m.loads = [10,6,6].map((w,i) => ({...m.loads[0],id:'w'+i,member:'E'+i,w})).concat(load('D',-32));
  // Three-moment equation over two equal spans: MB = -(q1+q2)L²/16 - 3PL/32.
  tests.push(['two spans',m,{A:[13,0],B:[62,0],C:[21,0]},96,-416]);
}
{
  const m = fixture();
  // An unloaded cantilever keeps a nonsingular set of independent DOFs.
  m.nodes.push(fixed('B',4,0), guided('p',1,0), guided('q',2.6,0));
  m.nodes[1].x = -4;
  m.constraints = [tie('p1','p',[['N1',.75],['B',.25]]),tie('q1','q',[['N1',.35],['B',.65]])];
  m.loads = [load('p',-12),load('q',-20),load('N1',-5),load('B',3)];
  // Both constraints share both masters. Reversing the rows must not alter the solution.
  tests.push(['shared',m,{N1:[21,0],B:[13,0]},34,-52]);
  tests.push(['reversed',{...m,constraints:[...m.constraints].reverse()},{N1:[21,0],B:[13,0]},34,-52]);
}
{
  const m = fixture();
  m.nodes.push(guided('B',0,-1,4),guided('C',0,-2,4),guided('P',2,0));
  m.constraints = [tie('c1','B',[['N1',1,'ry']],'ry'),tie('c2','C',[['B',1,'ry']],'ry'),
    tie('c3','P',[['N1',1],['C',-2,'ry']])];
  m.loads = [moment('N1',4),moment('B',6),moment('C',-2),load('P',-10)];
  tests.push(['rotations and lever',m,{N1:[10,-28]},10,-28]);
}
const failed = [];
for (const args of tests) {
  try { await check(...args); }
  catch (e) { failed.push(e.message); }
}
console.log({ passed:count, expected:tests.length*2, failed });
assert.deepEqual(failed, []);
