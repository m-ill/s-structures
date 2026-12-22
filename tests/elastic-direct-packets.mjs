import assert from 'node:assert/strict';
import { analyzeModel, createModel } from '../src/index.js';
import { executeProductionElastic } from '../src/compute/index.js';
import { projectElasticDocument, projectElasticResult, staticCandidates } from '../src/core/elasticResultPacket.js';
import { staticElasticReport } from '../src/report/danb/elasticReport.js';
import { number } from '../src/report/danb/reportKit.js';

const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), a + ' != ' + b);
const source = method => ({
  method, comboId: 'U', sourceId: 'ref-' + method, modelInputHash: 'INPUT',
  resultId: method === 'direct' ? 'PDELTA:U' : 'U',
});
const restored = x => JSON.parse(JSON.stringify(x)); // independent copies of repeated solver metadata
function frame() {
  return createModel({
    nodes: [{id:'A',x:0,y:0,z:0,support:'fixed'}, {id:'B',x:4,y:0,z:0}],
    members: [{id:'M',type:'frame',n1:'A',n2:'B',matId:'steel',secId:'h300'}],
    loadCases: [{id:'D',type:'dead',name:'D'}],
    loads: [
      {id:'F',type:'nodal',node:'B',P:8,dir:'-z',case:'D'},
      {id:'N',type:'nodal',node:'B',P:110,dir:'-x',case:'D'},
    ],
    loadCombinations: [{id:'U',type:'strength',name:'U',factors:{D:1}}],
    analysisSettings: {pDeltaMethod:'direct',includeSelfWeight:false,responseSpectrum:{enabled:false}},
  });
}
const m = frame();
const native = analyzeModel(m);
const cpu = (await executeProductionElastic({model:m,computeTarget:'cpu'})).result;
for (const analysis of [native,restored(cpu)]) {
  assert.ok(analysis.ok);
  const figures = {};
  for (const method of ['off','direct']) {
    const doc = projectElasticDocument(m,analysis,source(method),{memberId:'M'});
    assert.ok(doc.ok,doc.code);
    const { maximum, equilibrium, warnings, direct } = doc.summary;
    const { supports, stations, members } = doc.tables;
    const uz = maximum.uz;
    // Free-body moment at the root. The compressive load acts through the
    // displaced tip height only in the geometric stiffness calculation.
    const moment = -8 * 4 + (method === 'direct' ? 110 * uz : 0);
    close(supports[0].rx,110); close(supports[0].rz,8); close(supports[0].rmy,moment);
    close(stations[0].Mz,moment); close(stations.at(-1).Mz,0);
    for (const row of stations) { close(row.N,-110); close(row.Vy,-8); }
    assert.deepEqual(doc.stationAxes.x,[1,0,0]);
    close(doc.stationAxes.y[2],1); close(doc.stationAxes.z[1],-1);
    close(members[0].absolutePeaks.Mz.value,moment);
    close(equilibrium.applied[4] + equilibrium.reaction[4] + equilibrium.constraints[4]
      - (equilibrium.geometric?.[4] || 0),equilibrium.residual[4]);
    if (method === 'direct') {
      assert.equal(direct.loadStepCount,analysis.pDelta.byCombo.U.loadStepCount);
      assert.equal(direct.completedLoadSteps,direct.loadStepCount);
      assert.equal(direct.finalLoadFactor,1);
      assert.equal(direct.converged && direct.stable,true);
      assert.ok(warnings.includes('TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED'));
      close(equilibrium.geometric[4],110 * uz);
    } else {
      assert.equal(direct,undefined);
      assert.equal(warnings.includes('TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED'),false);
      assert.equal(equilibrium.geometric,null);
    }
    const html = staticElasticReport(doc).pages.join('\n');
    assert.ok(html.includes(number(uz * 1000)),'displacement must be displayed in millimetres');
    assert.ok(html.includes(number(supports[0].rmy)),'signed support moment missing');
    figures[method] = moment;
  }
  assert.ok(figures.direct < figures.off - 1,'the test must distinguish Direct from its seed');
}

const damagedRuns = [
  (d,a) => { d.result = a.byCombo.U; },
  d => { d.result.method = 'off'; },
  d => { d.result.provenance.comboId = 'X'; },
  d => { d.provenance.comboId = 'X'; },
  d => { d.provenance.routedMethod = 'legacy'; },
  d => { d.combo.id = 'X'; },
  d => { d.converged = false; },
  d => { d.convergence.finalLoadFactor = 0.5; },
  d => { d.result.convergence.completedLoadSteps--; },
  d => { d.result.pDelta.convergence.converged = false; },
  d => { d.result.recovery.qualified = false; },
  d => { d.stability.stable = false; },
  d => { d.result.stability.stable = false; },
  d => { d.result.pDelta.stability.stable = false; },
  d => { d.steps.at(-1).lambda = 0.9; },
  d => { d.steps[0].converged = false; },
];
for (const edit of damagedRuns) {
  const altered = restored(cpu);
  edit(altered.pDelta.byCombo.U,altered);
  const wrong = projectElasticResult(m,altered,source('direct'));
  assert.equal(wrong.ok,false,String(edit));
  assert.ok(['DIRECT_PDELTA_COMBINATION_UNQUALIFIED','DIRECT_PDELTA_SOURCE_MISMATCH'].includes(wrong.code));
  assert.equal(projectElasticDocument(m,altered,source('direct')).code,wrong.code);
  assert.equal(staticCandidates(altered,{},m).find(x=>x.method==='direct').code,wrong.code);
  assert.ok(projectElasticResult(m,altered,source('off')).ok,'unaffected first order should remain readable');
}
const reverse = restored(cpu);
reverse.byCombo.U = reverse.pDelta.byCombo.U.result;
assert.equal(projectElasticResult(m,reverse,source('off')).code,'ELASTIC_METHOD_MISMATCH');
assert.equal(projectElasticResult(m,cpu,{...source('off'),resultId:'PDELTA:U'}).code,'ELASTIC_SOURCE_MISMATCH');

const eccentric = frame();
eccentric.members[0].localAxis={roll:31,strongAxis:'z'};
eccentric.members[0].endOffset={i:{dx:.2,dy:.25,dz:.04},j:{dx:-.3,dy:.15,dz:-.08},frame:'global'};
const offsetSolution = restored(analyzeModel(eccentric));
for (const method of ['off','direct']) {
  const doc = projectElasticDocument(eccentric,offsetSolution,source(method),{memberId:'M'});
  assert.ok(doc.ok,doc.code);
  const member = doc.tables.members[0];
  const station = projectElasticResult(eccentric,offsetSolution,source(method),{channel:'stations',memberId:'M'});
  const length = Math.hypot(3.5,.10,.12);
  close(member.length,length);
  assert.deepEqual(member.localAxes,doc.stationAxes);
  assert.deepEqual(member.localAxes,station.localAxes);
  assert.deepEqual(member.flexibleStart,[.2,.25,.04]);
  assert.deepEqual(member.flexibleEnd,[3.7,.15,-.08]);
  assert.deepEqual(member.flexibleStart,station.flexibleStart);
  assert.deepEqual(member.flexibleEnd,station.flexibleEnd);
  [3.5,-.1,-.12].forEach((x,i)=>close(member.localAxes.x[i],x/length));
  close(member.start.x,0); close(member.end.x,length);
  member.flexibleStart[0]=300;member.localAxes.x[0]=70;
  const row = method==='off'?offsetSolution.byCombo.U:offsetSolution.pDelta.byCombo.U.result;
  close(row.memberResults.M.ax.flexibleStart.x,.2);
  close(row.memberResults.M.ax.x[0],3.5/length);
  for (const edit of [
    item=>{ item.ax.y=[...item.ax.x]; },
    item=>{ item.ax.flexibleEnd.x+=.02; },
    item=>{ delete item.ax.flexibleStart; },
    item=>{ item.xs[0]=.1; },
    item=>{ item.xs[2]=item.xs[1]; },
    item=>{ item.xs[3]=item.xs[2]-.1; },
    item=>{ item.memberId='OTHER'; },
  ]) {
    const altered=restored(offsetSolution);
    edit((method==='off'?altered.byCombo.U:altered.pDelta.byCombo.U.result).memberResults.M);
    assert.equal(projectElasticDocument(eccentric,altered,source(method)).ok,false,String(edit));
    assert.equal(projectElasticResult(eccentric,altered,source(method),{channel:'stations',memberId:'M'}).ok,false,String(edit));
  }
}

const link = frame();
link.members = [];
Object.assign(link.nodes[1],{y:2,z:1});
link.loads = link.loads.slice(0,1);
link.links = [{id:'L',n1:'A',n2:'B',stiffness:[100,200,300,400,500,600],betaDeg:17,shearDist:0.4}];
const linked = analyzeModel(link);
for (const method of ['off','direct']) {
  const doc = projectElasticDocument(link,linked,source(method));
  assert.ok(doc.ok,doc.code);
  const item = doc.tables.links[0];
  [0,0,8,16,-32,0,0,0,-8,0,0,0].forEach((v,i)=>close(item.globalEndForce[i],v));
  for (const [i,key] of ['x','y','z'].entries()) close(item.basicForce[i],-8 * item.localAxes[key][2]);
  assert.equal(doc.summary.warnings.includes('ELASTIC_LINK_LINEAR_STIFFNESS_ONLY'),method==='direct');
}

// Uniform axial strain plus uniform curvature. +z is the element's top face.
const shell = frame();
shell.members = [];
shell.analysisSettings.pDeltaMethod='off';
shell.nodes = [[0,0],[2,0],[2,2],[0,2]].map(([x,y],i)=>({
  id:'N'+i,x,y,z:0,support:'fixed',prescribedDisplacement:{ux:1e-4*x,uz:-1e-4*x*x/2,ry:1e-4*x},
}));
shell.loads = [{id:'F',case:'D',type:'nodal',node:'N0',dir:'-z',P:1}];
shell.shells = [{id:'S',nodeIds:shell.nodes.map(n=>n.id),matId:'concrete',formulation:'shell',thickness:0.2,nu:0.2}];
const shellDoc = projectElasticDocument(shell,analyzeModel(shell),source('off'));
assert.ok(shellDoc.ok,shellDoc.code);
const section = shellDoc.tables.shells[0].recovery;
const E = shell.materials.find(mat=>mat.id==='concrete').E * 1000; // MPa to kN/m²
close(section.Nx,E * 0.2 * 1e-4 / 0.96);
close(section.Mx,E * 0.2**3 * 1e-4 / (12 * 0.96));
close(section.Qx,0); close(section.Qy,0);
assert.deepEqual(section.units,{N:'kN/m',M:'kN.m/m',Q:'kN/m'});
assert.equal(shellDoc.summary.warnings.includes('FREE_NODE'),false);
assert.ok(shellDoc.summary.warnings.includes('SHELL_MODEL_MESH_CONVERGENCE_REQUIRED'));

// Keep the original PASS totals, including zero rows. Directory discovery,
// random access and the final paper report must agree on missing identities.
const solved = (analysis, method) => method === 'off' ? analysis.byCombo.U : analysis.pDelta.byCombo.U.result;
function rejects(model, raw, method, edit, expectedCode, channel = 'nodes') {
  const analysis = restored(raw);
  const row = solved(analysis, method);
  const ref = source(method);
  assert.ok(projectElasticResult(model, analysis, ref, { channel, limit: 1 }).ok, method + ' prior to ' + edit);
  edit(row);
  assert.equal(row.summary.equilibriumStatus, 'PASS');
  for (const value of [
    projectElasticResult(model, analysis, ref),
    projectElasticResult(model, analysis, ref, { channel, limit: 1 }),
    projectElasticDocument(model, analysis, ref),
  ]) {
    assert.equal(value.ok, false, method + ' ' + edit);
    assert.equal(value.designTransferAllowed, false);
    assert.equal(value.code, expectedCode, method + ' ' + edit);
  }
  const list = staticCandidates(analysis, {}, model);
  const entry = list.find(s => s.method === method);
  assert.equal(entry.available, false);
  assert.equal(entry.code, expectedCode, String(edit));
  assert.ok(list.filter(s => s.method !== method).every(s => s.available), 'unaffected method must remain available');
}
function rename(table, id, wrong) {
  table[wrong] = table[id];
  delete table[id];
}
const both = ['off','direct'];
for (const method of both) {
  for (const edit of [
    r => { delete r.disp.B; }, r => { delete r.disp; }, r => { r.disp.B = null; },
    r => { rename(r.disp, 'B', 'OTHER'); }, r => { r.disp.X = r.disp.A; },
  ]) rejects(m, cpu, method, edit, 'DISPLACEMENT_ROWS_INVALID');
  for (const edit of [
    r => { delete r.reactions.A; }, r => { delete r.reactions; },
    r => { rename(r.reactions, 'A', 'B'); }, r => { r.reactions.B = r.reactions.A; },
    r => { r.reactions.A.nodeId = 'OTHER'; },
  ]) rejects(m, cpu, method, edit, 'SUPPORT_REACTION_ROWS_INVALID', 'supports');
  rejects(m, cpu, method, r => { delete r.disp.B[0]; }, 'NONFINITE_ELASTIC_RESULT');
  rejects(m, cpu, method, r => { delete r.reactions.A.rx; }, 'NONFINITE_ELASTIC_RESULT');
  for (const edit of [
    r => { delete r.memberResults.M; }, r => { rename(r.memberResults,'M','OTHER'); },
    r => { r.memberResults.X = r.memberResults.M; }, r => { r.memberResults.M.ax.flexibleStart.id = 'B'; },
  ]) rejects(m, cpu, method, edit, 'MEMBER_RESULTS_INCOMPLETE', 'members');
  for (const edit of [
    r => { delete r.linkResults.L; }, r => { rename(r.linkResults,'L','OTHER'); },
    r => { r.linkResults.L.id = 'OTHER'; }, r => { r.linkResults.L.n2 = 'A'; },
  ]) rejects(link, linked, method, edit, 'LINK_RESULT_UNAVAILABLE', 'links');
}

for (const condition of [
  { support:'fixed' }, { support:'pin' }, { support:'roller' }, { support:'roller',settlement:{uz:-1e-4} },
  { support:'custom',fix:[false,true,false,false,false,false] },
  { support:'spring',spring:{ky:1000} },
  { support:'spring',spring:{kx:1000},settlement:{ux:1e-4},prescribedDisplacement:{ux:0} },
  { prescribedDisplacement:{uy:0} }, { prescribed:{ky:0} },
]) {
  const model = frame();
  Object.assign(model.nodes[1],condition);
  const raw = analyzeModel(model);
  for (const method of both) {
    const doc = projectElasticDocument(model,raw,source(method));
    assert.ok(doc.ok,doc.code);
    assert.deepEqual(doc.tables.supports.map(r => r.id),['A','B']);
    assert.equal(doc.summary.counts.excludedNodes,0);
    close(doc.tables.supports[1].ry,0);
    close(doc.tables.nodes[1].uy,0);
    rejects(model,raw,method,r => { delete r.reactions.B; },'SUPPORT_REACTION_ROWS_INVALID','supports');
    rejects(model,raw,method,r => { delete r.disp.A; },'DISPLACEMENT_ROWS_INVALID');
  }
}

for (const kind of ['mpc','rigid','rigidLink','masterSlave']) {
  const model = frame();
  model.nodes.reverse(); // A.ux is fullDof 0 in the solver, not input order.
  if (kind === 'rigid') model.diaphragms = [{ id:'R',type:'rigid',nodeIds:['B','A'] }];
  else if (kind === 'mpc') model.constraints = [{
    id:'tie',type:'mpc',slave:{node:'B',dof:'ux'},
    terms:[{node:'A',dof:'ux',c:1},{node:'A',dof:'rz',c:0}],
  }];
  else model.constraints = [{ id:'tie', type:kind, slave:{node:'B'}, master:{node:'A'}, dofs:['ux','uy'] }];
  const raw = analyzeModel(model);
  for (const method of both) {
    const doc = projectElasticDocument(model,raw,source(method));
    assert.ok(doc.ok,doc.code);
    const actions = solved(raw,method).constraintActions.rows;
    assert.equal(actions[0].fullDof,0);
    assert.equal(actions[0].nodeId,'A');
    assert.equal(doc.summary.counts.constraints,actions.length);
    if (kind === 'mpc') assert.equal(actions.length,2);
    for (const edit of [
      r => { r.constraintActions.rows.pop(); },
      r => { r.constraintActions.rows[1] = r.constraintActions.rows[0]; },
      r => { r.constraintActions.rows[0].nodeId='B'; },
      r => { r.constraintActions.rows[0].fullDof=6; },
      r => { r.constraintActions.rows[0].dof='uy'; },
      r => { r.constraintActions.rows[0].constraintGroup='eq:other'; },
    ]) rejects(model,raw,method,edit,'CONSTRAINT_ACTION_ROW_INVALID','constraints');
  }
}

for (const form of ['shell','fem','membrane','plate','equivalent',undefined]) {
  const model = restored(shell);
  const equivalent = form == null || form === 'equivalent';
  model.analysisSettings.pDeltaMethod = equivalent ? 'direct' : 'off';
  model.shells[0].formulation = form;
  if (form === 'fem') {
    model.slabs = [{...model.shells[0],type:'shell'}];
    model.shells = [];
  }
  const raw = analyzeModel(model);
  for (const method of equivalent ? both : ['off']) {
    const doc = projectElasticDocument(model,raw,source(method));
    assert.ok(doc.ok,doc.code);
    assert.equal(doc.tables.shells.length,equivalent ? 0 : 1);
    assert.equal(doc.tables.members.length,0); // generated connectivity is not a solved design member
    if (equivalent) {
      rejects(model,raw,method,r => { r.shellResults = { S:{ ok:true } }; },'SHELL_RESULT_UNAVAILABLE','shells');
      continue;
    }
    for (const edit of [
      r => { delete r.shellResults.S; }, r => { rename(r.shellResults,'S','OTHER'); },
      r => { r.shellResults.S.shellId = 'OTHER'; }, r => { r.shellResults.S.nodeIds = ['N3','N2','N1','N0']; },
    ]) rejects(model,raw,method,edit,'SHELL_RESULT_UNAVAILABLE','shells');
  }
}

{
  // Native shell rows carry their centroid and nodal displacements, but
  // no second copy of the shell ID. A key swap still needs to be detected.
  const model = restored(shell);
  const extra = model.nodes.map(n => ({ ...n,id:n.id+'B',x:n.x+4 }));
  model.nodes.push(...extra);
  model.shells.push({ ...model.shells[0],id:'S2',nodeIds:extra.map(n=>n.id) });
  const raw = analyzeModel(model);
  rejects(model,raw,'off',r => {
    const rows = r.shellResults;
    [rows.S,rows.S2] = [rows.S2,rows.S];
  },'SHELL_RESULT_UNAVAILABLE','shells');
}

{
  const model = frame();
  model.nodes.push({...model.nodes[0],id:'BT',x:-4}, {...model.nodes[0],id:'BC',x:-8});
  model.members.push({...model.members[0],id:'T',n1:'BT',type:'tensionOnly'},
    {...model.members[0],id:'C',n1:'BC',behavior:'compressionOnly'});
  const raw = analyzeModel(model);
  for (const method of both) {
    const doc = projectElasticDocument(model,raw,source(method));
    assert.ok(doc.ok,doc.code);
    assert.deepEqual(doc.tables.members.map(s=>s.id),['M','C']);
    assert.deepEqual(doc.tables.unilateral.map(s=>[s.id,s.active]),[['T',false],['C',true]]);
    assert.equal(projectElasticResult(model,raw,source(method),{channel:'stations',memberId:'T'}).code,'INACTIVE_MEMBER');
    for (const edit of [
      r => { delete r.unilateral; },
      r => { r.unilateral.activeMemberIds = ['C']; },
      r => { r.unilateral.activeMemberIds = ['M','M']; },
      r => { r.unilateral.inactiveMemberIds = ['OTHER']; },
      r => { r.unilateral.inactiveMemberIds = ['M']; },
      r => { r.unilateral.iterations.at(-1).trials[0].memberId = 'OTHER'; },
    ]) rejects(model,raw,method,edit,'UNILATERAL_STATE_REQUIRED','unilateral');
    rejects(model,raw,method,r => { delete r.memberResults.C; },'MEMBER_RESULTS_INCOMPLETE','members');
    rejects(model,raw,method,r => { r.memberResults.T = r.memberResults.C; },'MEMBER_RESULTS_INCOMPLETE','members');
  }
}

{
  // Unconnected points are absent in linear components and present (zero)
  // in the global Direct solve. A supported or loaded point may not vanish.
  const model = frame();
  model.nodes.push({id:'unused',x:1,y:2,z:3});
  const raw = analyzeModel(model);
  const linear = projectElasticDocument(model,raw,source('off'));
  assert.equal(linear.summary.counts.excludedNodes,1);
  assert.deepEqual(linear.summary.excludedNodeIds,['unused']);
  assert.ok(linear.summary.warnings.includes('EXCLUDED_UNCONNECTED_NODES'));
  const direct = projectElasticDocument(model,raw,source('direct'));
  assert.equal(direct.summary.counts.excludedNodes,0);
  close(direct.tables.nodes.find(n => n.id === 'unused').magnitude,0);
  rejects(model,raw,'direct',r => { delete r.disp.unused; },'DISPLACEMENT_ROWS_INVALID');
  const withSupport = restored(model);
  withSupport.nodes.at(-1).support = 'fixed';
  assert.equal(projectElasticDocument(withSupport,analyzeModel(withSupport),source('off')).code,'SUPPORT_REACTION_ROWS_INVALID');
  model.loads.push({...model.loads[0],node:'unused',id:'P'});
  assert.equal(projectElasticDocument(model,raw,source('off')).code,'DISPLACEMENT_ROWS_INVALID');
}

{
  // Bounded page read: synthesize extra zero rows without a dense solve.
  // Reading one page must never copy the solver, compute every station peak,
  // or trust a matching row count after a key on another page is replaced.
  const model = frame(), raw = restored(native), row = raw.byCombo.U;
  let scans = 0;
  const disp = row.disp;
  row.disp = new Proxy(disp, { ownKeys(target) { ++scans; return Reflect.ownKeys(target); } });
  for (let i=0;i<260;++i) model.nodes.push({id:'P'+i,x:i,y:1,z:0});
  const brief = projectElasticResult(model,raw,source('off'));
  assert.equal(brief.summary.excludedNodeIds.length,25);
  assert.equal(brief.summary.counts.excludedNodes,260);
  scans = 0;
  const doc = projectElasticDocument(model,raw,source('off'));
  assert.equal(doc.summary.excludedNodeIds.length,260);
  assert.ok(scans <= 1,'a report may validate the inventory once only');
  for (let i=0;i<260;++i) disp['P'+i] = Array(6).fill(0);
  scans = 0;
  assert.equal(projectElasticDocument(model,raw,source('off')).tables.nodes.length,262);
  assert.ok(scans <= 1,'page count must not multiply scans');
  for (let i=260;i<10000;++i) {
    model.nodes.push({id:'P'+i,x:i,y:1,z:0});
    disp['P'+i] = Array(6).fill(0);
  }
  Object.defineProperty(row.memberResults.M,'N',{ get(){ throw new Error('unrequested station traversal'); } });
  const q = {channel:'nodes',offset:9990,limit:25};
  const page = projectElasticResult(model,raw,source('off'),q);
  assert.equal(page.page.total,10002);
  assert.equal(page.rows.length,12);
  assert.equal(page.page.nextOffset,null);
  assert.equal(page.rows.at(-1).id,'P9999');
  assert.equal(projectElasticDocument(model,raw,source('off')).code,'REPORT_SCOPE_TOO_LARGE');
  rename(disp,'P9999','wrong');
  assert.equal(projectElasticResult(model,raw,source('off'),{channel:'nodes',limit:1}).code,'DISPLACEMENT_ROWS_INVALID');
}
console.log('PASS signed static/Direct packets, complete load path and row identities, zero reactions, MPC, shells, links, unilateral and paging');
