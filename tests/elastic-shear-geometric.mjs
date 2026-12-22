import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeModel, buildNonlinearTangentAssembly, buildPDeltaTangentStiffness, createCantileverTipLoad,
  createWinklerLineFoundationProperty, runSecondOrderPDelta,
} from '../src/index.js';
import {
  assembleGlobalGeometricStiffness, localCompressionGeometricStiffness12 as compression,
  localTangentGeometricStiffness12 as tangent, TIMOSHENKO_CONSISTENT_KG as option,
  validateElasticGeometricStiffness,
} from '../src/solver/geometricStiffness.js';
import { beamShapes } from '../src/solver/frame/beamInterpolation.js';
import { runCooperativeCpuPDelta } from '../src/solver/pdelta/secondOrder.js';
import { buildExpandedAnalysisDomain } from '../src/solver/pdelta/analysisDomain.js';
import { buildDirectPDeltaAnalysis } from '../src/solver/pdelta/combinations.js';
import { compareBucklingForcePattern, estimateGlobalBucklingTrace } from '../src/dynamics/globalBuckling.js';
import { reconstructionBook } from '../tools/p21/browser-pilot-input.mjs';

const oldWarning = 'TIMOSHENKO_CONSISTENT_KG_NOT_IMPLEMENTED';
const close = (a, b, tolerance = 1e-11) => assert.ok(Number.isFinite(a)
  && Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), a + ' != ' + b);
const quadratic = (matrix, x) => matrix.reduce((s, row, i) =>
  s + x[i] * row.reduce((v, entry, j) => v + entry * x[j], 0), 0);
const planes = [
  { indices: [1, 5, 7, 11], key: 'phiZ', sign: 1 },
  { indices: [2, 4, 8, 10], key: 'phiY', sign: -1 },
];

// Independent Gauss-Legendre quadrature of the exact static displacement
// interpolation. Differentiate the four cubic polynomials separately.
function integratedKG(N, L, t) {
  const K = Array.from({length:12}, () => Array(12).fill(0));
  const g = Math.sqrt(3 / 5);
  for (const [r, w] of [[(1-g)/2, 5/18], [0.5, 8/18], [(1+g)/2, 5/18]]) {
    for (const { indices, key, sign } of planes) {
      const phi = t[key];
      const grad = [
        (-6*r + 6*r*r - phi) / L,
        1 - 4*r + 3*r*r + phi*(0.5-r),
        (6*r - 6*r*r + phi) / L,
        -2*r + 3*r*r - phi*(0.5-r),
      ].map(x => x / (1 + phi));
      // A fourth-order finite difference is exact for a cubic in real arithmetic.
      const h = 1 / 32;
      const samples = [-2, -1, 1, 2].map(j => beamShapes(r+j*h, L, phi));
      grad.forEach((value, i) => close(value, (samples[0][i] - 8*samples[1][i]
        + 8*samples[2][i] - samples[3][i]) / (12*h*L)));
      grad[1] *= sign;
      grad[3] *= sign;
      indices.forEach((i, a) => indices.forEach((j, b) => {
        K[i][j] += N * w * L * grad[a] * grad[b];
      }));
    }
  }
  return K;
}

test('both transverse gradients match quadrature, including rotation signs and the two shear limits', () => {
  const N = 527;
  for (const L of [0.37, 4, 11.8]) {
    for (const [phiY, phiZ] of [[0, 0], [0, 1], [1, 0], [0.012, 6.3], [1e-14, 1e12], [1e200, 1e200]]) {
      const t = {enabled:true, phiY, phiZ};
      const KG = tangent(N, L, t), negative = tangent(-N, L, t);
      const oracle = integratedKG(N, L, t);
      assert.deepEqual(KG, compression(N, L, t));
      assert.deepEqual(compression(-N, L, t), tangent(0, L));
      if (!phiY && !phiZ) assert.deepEqual(KG, tangent(N, L));
      KG.forEach((row, i) => row.forEach((value, j) => {
        close(value, oracle[i][j]);
        close(value, -negative[i][j], 0);
        close(value, KG[j][i], 0);
        if ([0, 3, 6, 9].includes(i)) close(value, 0, 0);
      }));
      for (const { indices:[v0,r0,v1,r1], sign } of planes) {
        const d = Array(12).fill(0);
        d[v0] = d[v1] = 1;
        close(quadratic(KG, d), 0);
        d[v1] += L;
        d[r0] = d[r1] = sign;
        close(quadratic(KG, d), N*L);
        d[v0] = d[v1] = 0;
        d[r0] *= -1;
        close(quadratic(KG, d), N*L/3);
      }
    }
  }
  const simple = tangent(60, 2, { enabled:true, phiY:1, phiZ:1 });
  close(simple[1][1], 31.5);
  close(simple[1][5], 1.5);
  close(simple[2][4], -1.5);
  close(simple[4][4], 11.5);
  close(simple[4][10], -8.5);
  assert.deepEqual(tangent(60, 2, {enabled:false}), tangent(60, 2));
  for (const phiY of [undefined, null, NaN, Infinity, -1]) {
    assert.throws(() => tangent(1, 2, {enabled:true, phiY, phiZ:1}), /COEFFICIENT_INVALID/);
  }
});

// Horizontal column in global X. The local y axis points along global Z
// and positive rz along negative global Y. Weak-axis phi = 1 for one element.
const L = 4, EI = 16000, GA = 12000;
const loadAtWave = b => EI * b**2 / (L**2 + EI * b**2 / GA);
const critical = loadAtWave(Math.PI / 2);
function column(n = 1, P = 1000, H = 10) {
  const m = createCantileverTipLoad({L}).model;
  delete m.analysisSettings.includeShearDeformation;
  Object.assign(m.analysisSettings, {shearDeformation:true, elasticGeometricStiffness:option});
  Object.assign(m.sections[0], { Ay:0.00015, Az:0.00025, Iz:0.00008, Iy:0.0001 });
  const [base, tip] = m.nodes, member = m.members[0];
  m.nodes = Array.from({length:n+1}, (_,i) => ({...(i ? tip : base), id:'N'+i, x:L*i/n}));
  m.members = Array.from({length:n}, (_,i) => ({
    ...member, id:'M'+i, n1:'N'+i, n2:'N'+(i+1), releases:{i:'rigid', j:'rigid'},
  }));
  m.loads = [{id:'AX', type:'nodal', node:'N'+n, dir:P > 0 ? '-x' : '+x', P:Math.abs(P), case:'D'}];
  if (H) m.loads.push({id:'H', type:'nodal', node:'N'+n, dir:'-z', P:H, case:'D'});
  return m;
}
const direct = m => runSecondOrderPDelta(m, {D:1}, {loadSteps:1});
const buckle = (m, modeCount=1) => compareBucklingForcePattern(m, {
  referenceAxialForces:Object.fromEntries(m.members.map(row => [row.id, 1000])), modeCount,
});

test('opt-in trace describes actual assembly only, leaving elastic and nonlinear metadata intact', async () => {
  const m = column();
  const before = structuredClone(m);
  const legacy = structuredClone(m);
  delete legacy.analysisSettings.elasticGeometricStiffness;
  const axialForces = {M0:-1000};
  const old = buildPDeltaTangentStiffness(legacy, {axialForces});
  const t = buildPDeltaTangentStiffness(m, {axialForces});
  assert.equal(t.ok, true, t.reason);
  assert.deepEqual(t.assembly.memData.M0.timoshenko, old.assembly.memData.M0.timoshenko);
  assert.equal(old.summary.elasticGeometricStiffness, undefined);
  assert.deepEqual(old.summary.limitationCodes, [oldWarning]);
  assert.equal(old.summary.timoshenkoApproximationCount, 1);
  assert.deepEqual(old.geometric.memberData.M0.local, tangent(-1000, L));
  assert.notDeepEqual(t.Kt, old.Kt);
  assert.equal(t.geometric.version, old.geometric.version);
  assert.equal(t.geometric.rows[0].consistency.consistent, true);
  assert.equal(t.geometric.rows[0].consistency.formulation, option);
  const sync = direct(m);
  const coop = await runCooperativeCpuPDelta(m, {D:1}, {loadSteps:2});
  for (const run of [sync, coop]) {
    assert.equal(run.ok, true, run.reason);
    assert.equal(run.result.pDelta.elasticGeometricStiffness, option);
    assert.equal(run.iterations.at(-1).tangent.elasticGeometricStiffness, option);
    assert.equal(run.result.memberResults.M0.timoshenko.geometricStiffness.consistent, true);
    assert.equal(run.result.summary.equilibriumStatus, 'PASS');
    assert.equal(run.result.recovery.elementNodeClosure.qualified, true);
    assert.equal(run.result.memberResults.M0.stationEndClosure.qualified, true);
    close(run.result.disp.N1[2], sync.result.disp.N1[2]);
    close(run.result.reactions.N0.rmy, -10*L+1000*run.result.disp.N1[2]);
    assert.deepEqual(run.designEligibility.limitationCodes, []);
  }
  const first = analyzeModel(m);
  const actual = estimateGlobalBucklingTrace(m, {preloadResult:first, preloadCombinationId:'D_ONLY', modeCount:1});
  assert.equal(actual.ok, true, actual.reason);
  assert.equal(actual.geometricStiffness.formulation, option);
  close(actual.criticalLoadFactor, buckle(m).criticalLoadFactor);
  for (const summary of [actual.geometricStiffness,t.summary,t.geometric.summary,sync.tangent,coop.tangent]) {
    assert.equal(summary.elasticGeometricStiffness, option);
    assert.equal(summary.timoshenkoConsistentCount, 1);
    assert.equal(summary.timoshenkoApproximationCount, 0);
    assert.deepEqual(summary.limitationCodes, summary === actual.geometricStiffness
      ? ['TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED'] : []);
  }
  assert.deepEqual(first.byCombo.D_ONLY.memberResults.M0.timoshenko.limitations, [oldWarning]);
  assert.deepEqual(buildNonlinearTangentAssembly(m, {}, {axialForces}).summary.limitationCodes, [oldWarning]);
  assert.deepEqual(m, before);
});

test('mixed frame, truss, explicit shear override and flexible length use their own element bases', () => {
  const m = column(3);
  const axialForces = {M0:-100, M1:-200, M2:300};
  m.members[0].endOffset = {i:0.25, j:0.2};
  m.members[0].localAxis = {roll:23, strongAxis:'z'};
  m.members[1].shearDeformation = false;
  m.members[2].type = 'truss';
  const t = buildPDeltaTangentStiffness(m, {axialForces});
  assert.equal(t.ok, true, t.reason);
  assert.equal(t.summary.timoshenkoConsistentCount, 1);
  const md = t.assembly.memData.M0, ell = L/3-0.45;
  close(md.ax.L, ell);
  close(md.timoshenko.phiZ, L**2 / ell**2);
  const u = Array.from({length:12}, (_,i) => Math.cos(i));
  const v = md.T.map(row => row.reduce((s,x,j) => s+x*u[j],0));
  const kg = t.geometric.memberData;
  close(quadratic(kg.M0.global,u), quadratic(integratedKG(-100,ell,md.timoshenko),v));
  assert.deepEqual(kg.M1.local, tangent(-200, L/3));
  close(kg.M2.local[1][1], 300 / (L/3));
  close(kg.M2.local[5][5], 0);
  const slopesOff = column();
  slopesOff.analysisSettings.shearDeformation = false;
  const off = buildPDeltaTangentStiffness(slopesOff, {axialForces});
  assert.equal(off.summary.elasticGeometricStiffness, option);
  assert.equal(off.summary.timoshenkoConsistentCount, 0);
  assert.deepEqual(off.geometric.memberData.M0.local, tangent(-100, L));
  slopesOff.members[0].shearDeformation = true;
  assert.equal(buildPDeltaTangentStiffness(slopesOff, {axialForces}).summary.timoshenkoConsistentCount, 1);
});

// Eliminate section rotation from Q = (GA-P)v' - GA theta, Q=H.
// With theta(0)=v(0)=theta'(L)=0 this yields the closed-form displacement.
function tip(P,H=10) {
  const a = 1-P/GA, k = Math.sqrt(Math.abs(P)/(a*EI));
  return H/P * ((P > 0 ? Math.tan(k*L) : Math.tanh(k*L))/(a*k)-L);
}

test('the independent continuous stability check and the discrete buckling eigenvalue stay distinct', () => {
  let previous = [Infinity, Infinity, Infinity];
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const m = column(n), p = direct(m), q = direct(column(n,-1000)), b = buckle(m);
    assert.ok(p.ok, p.reason);
    assert.ok(q.ok, q.reason);
    assert.ok(b.ok, b.reason);
    assert.equal(p.stability.basis, 'timoshenko-transverse-slope-stability-v1');
    close(p.stability.critical.estimatedPcr, critical, 2e-6);
    const root = b.criticalLoadFactor*1000;
    const errors = [root/critical-1, 1+p.result.disp['N'+n][2]/tip(1000), 1+q.result.disp['N'+n][2]/tip(-1000)];
    errors.forEach((e,i) => assert.ok(e > 0 && e < previous[i], JSON.stringify({n,errors,previous})));
    previous = errors;
    if (n === 1) {
      // Obtain the discrete root independently from the two free bending DOFs.
      const K = [[6000/4,-3000],[-3000,10000]];
      const B = integratedKG(1,L,{phiY:0.75,phiZ:1});
      const a = B[7][7]*B[11][11]-B[7][11]**2;
      const b = -K[0][0]*B[11][11]-K[1][1]*B[7][7]+2*K[0][1]*B[7][11];
      const c = K[0][0]*K[1][1]-K[0][1]**2;
      close(root, (-b-Math.sqrt(b*b-4*a*c))/(2*a));
      assert.ok(root/critical > 1.03);
      // The discrete Kt is still positive in this interval.
      const unsafe = direct(column(1, 1.01*critical));
      assert.equal(unsafe.ok,false);
      assert.equal(unsafe.reason,'TANGENT_INSTABILITY');
      assert.equal(unsafe.designEligibility.eligible,false);
    }
  }
  assert.ok(previous[0] < 3e-5 && previous[1] < 1.3e-5 && previous[2] < 4e-6);
});

test('modes beyond the shear bound require a finer mesh and no returned operating factor', () => {
  const coarse = buckle(column(),4);
  assert.equal(coarse.ok,false);
  assert.equal(coarse.reason,'TIMOSHENKO_KG_BUCKLING_REFINEMENT_REQUIRED');
  assert.equal(coarse.criticalLoadFactor,null);
  assert.deepEqual(coarse.modes,[]);
  const refined = buckle(column(4),4);
  assert.equal(refined.ok,true,refined.reason);
  assert.equal(refined.modes.length,4);
  assert.ok(refined.modes.every(mode => mode.loadFactor*1000 < GA));
  assert.deepEqual(refined.geometricStiffness.limitationCodes,['TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED']);
});

test('four shear modes converge with the default iteration budget and respect a lower explicit cap', () => {
  const m = column(8);
  const normal = buckle(m,4);
  assert.ok(normal.ok, normal.reason);
  assert.equal(normal.modes.length,4);
  assert.equal(normal.residualTolerance,1e-7);
  assert.ok(normal.modes.every(mode => mode.converged === true && mode.residual <= normal.residualTolerance));
  const capped = compareBucklingForcePattern(m, {
    referenceAxialForces:Object.fromEntries(m.members.map(row => [row.id,1000])),
    modeCount:4, maxIterations:60,
  });
  assert.equal(capped.ok,false);
  assert.equal(capped.status,'blocked');
  assert.equal(capped.iterations,60);
  assert.equal(capped.reason,'BUCKLING_RESIDUAL_NOT_CONVERGED');
  assert.equal(capped.residualTolerance,normal.residualTolerance);
  assert.ok(capped.modes.some(mode => !mode.converged && mode.residual > capped.residualTolerance));
});

// Differentiate the exact tip compliance with respect to the tip shear.
// This check covers BOTH branches of the stability functions and the
// small-wave-number series. It targets the check matrix, not the FE solve.
test('exact stability tangent reproduces both signed transverse compliance curves', () => {
  for (const P of [-1e6,-6000,-1000,-10,10,800,1200,0.999*critical]) {
    const t = buildPDeltaTangentStiffness(column(), {axialForces:{M0:-P}});
    assert.ok(t.ok,t.reason);
    const [v,r] = [8,10], K = t.stabilityKt;
    const flexibility = 1/(K[v][v] - K[v][r]**2/K[r][r]);
    close(flexibility/tip(P,1), 1, 2e-10);
  }
});

test('the critical-load search excludes tension under the same policy as the Direct solve', () => {
  // +2000 at midspan and -1000 at the tip gives +1000 and -1000.
  // Suppressing tension must match the +1000 midspan case (0, -1000).
  for (const consistent of [false,true]) {
    function solve(middle,include) {
      const m = column(2);
      m.loads.push({id:'MID',type:'nodal',dir:'+x',node:'N1',case:'D',P:middle});
      if (!consistent) delete m.analysisSettings.elasticGeometricStiffness;
      if (include !== undefined) m.analysisCriteria = {preset:'kds',criteria:{pdelta:{includeTensionKg:include}}};
      const p = direct(m);
      assert.ok(p.ok,p.reason);
      return p;
    }
    const off = solve(2000,false), noTension = solve(1000,false), on = solve(2000,true), defaults = solve(2000);
    assert.deepEqual(off.result.axialForces,{M0:1000,M1:-1000});
    assert.deepEqual(noTension.result.axialForces,{M0:0,M1:-1000});
    assert.equal(off.stability.critical.includeTensionKg,false);
    assert.equal(defaults.stability.critical.includeTensionKg,undefined);
    close(off.result.disp.N2[2],noTension.result.disp.N2[2]);
    close(off.stability.critical.estimatedPcr,noTension.stability.critical.estimatedPcr);
    close(on.result.disp.N2[2],defaults.result.disp.N2[2],0);
    close(on.stability.critical.estimatedPcr,defaults.stability.critical.estimatedPcr,0);
    assert.ok(on.stability.critical.estimatedPcr > 1.08*off.stability.critical.estimatedPcr);
    if (consistent) {
      assert.equal(off.tangent.timoshenkoConsistentCount,1);
      assert.equal(on.tangent.timoshenkoConsistentCount,2);
    }
  }
});

test('fixed, pinned and finite-spring face rotations are condensed after adding Kg', () => {
  const P = 1000;
  const B = integratedKG(1,L,{phiY:0.75,phiZ:1});
  for (const spring of ['pin',0,1234,1e9]) {
    const m = column();
    Object.assign(m.nodes[1], {support:'custom', fix:[false,true,false,true,true,true]});
    if (spring === 'pin') m.members[0].releases.j = 'pin';
    else m.members[0].releases.spring = {rzJ:spring};
    const p = direct(m);
    assert.ok(p.ok, p.reason);
    const k = spring === 'pin' ? 0 : spring;
    const a = 1500-P*B[7][7], b = -3000-P*B[7][11], c = 10000+k-P*B[11][11];
    const d = -10/(a-b*b/c), theta = -b*d/c;
    const member = p.result.memberResults.M0;
    close(p.result.disp.N1[2], d);
    close(member.dl[11], theta);
    close(member.end[11], -k*theta);
    close(p.result.reactions.N1.rmy, k*theta);
    close(member.geometricEnd[11], -P*(B[11][7]*d+B[11][11]*theta));
    assert.equal(member.connection.internalStable,true);
    assert.ok(member.connection.maxRelativeClosureResidual < 1e-10);
    assert.equal(p.result.summary.equilibriumStatus, 'PASS');
    if (spring === 'pin') assert.equal(buckle(m).reason,'TIMOSHENKO_KG_BUCKLING_RELEASE_UNSUPPORTED');
  }
});

test('the hidden pinned-pinned, fixed-pinned and fixed-fixed roots also block one-element models', () => {
  // Fixed-pinned: apply theta(0)=0, M(L)=0, v(0)=v(L)=0 to the general
  // homogeneous solution. The nonzero root solves tan(b)=b/(1+b² phi/12).
  let low = Math.PI, high = 1.5*Math.PI;
  for (let i = 0; i < 60; ++i) {
    const wave = (low+high)/2;
    if (Math.tan(wave) < wave/(1+wave*wave/12)) low = wave;
    else high = wave;
  }
  for (const [i,j,wave] of [['pin','pin',Math.PI], ['rigid','pin',low], ['rigid','rigid',2*Math.PI]]) {
    const pc = loadAtWave(wave);
    for (const n of [1,4]) for (const ratio of [0.9999,1.0001]) {
      const m = column(n,pc*ratio,0);
      Object.assign(m.nodes[n], {support:'custom',fix:[false,true,true,true,true,true]});
      m.members[0].releases.i = i;
      m.members.at(-1).releases.j = j;
      const p = direct(m);
      assert.equal(p.ok, ratio < 1, JSON.stringify({i,j,n,ratio,reason:p.reason}));
      if (p.ok) close(p.stability.critical.estimatedPcr, pc, 2e-6);
      else {
        assert.equal(p.status,'unstable');
        assert.equal(p.designEligibility.eligible,false);
        if (n === 1 && j === 'rigid') assert.equal(p.stability.internal.reason,'FIXED_END_INTERIOR_MODE');
      }
    }
  }
  // Both support translations and rotations fixed. The imposed shortening
  // creates compression despite there being no free global coordinate.
  const fixed = column(1,0,0);
  fixed.nodes[1].support = 'fixed';
  const pc = loadAtWave(2*Math.PI);
  for (const ratio of [0.8,1.02]) {
    fixed.nodes[1].settlement = {ux:-pc*ratio*L/(200e6*0.02)};
    const p = direct(fixed);
    assert.equal(p.ok,ratio < 1,p.reason);
    if (p.ok) close(p.stability.critical.estimatedPcr,pc,2e-6);
    else assert.equal(p.status,'unstable');
  }
});

test('unavailable and inconsistent member inputs cannot opt into an apparent success', () => {
  for (const [reason, configure] of [
    ['ELASTIC_GEOMETRIC_STIFFNESS_UNSUPPORTED', m => { m.analysisSettings.elasticGeometricStiffness = 'invalid'; }],
    ['TIMOSHENKO_KG_SETTING_INVALID', m => { m.members[0].shearDeformation = 'yes'; }],
    ['TIMOSHENKO_KG_SETTING_INVALID', m => { m.analysisSettings.includeShearDeformation = false; }],
    ['TIMOSHENKO_KG_SHEAR_AREA_REQUIRED', m => { delete m.sections[0].Ay; }],
    ['TIMOSHENKO_KG_SHEAR_AREA_REQUIRED', m => { delete m.sections[0].Az; }],
    ['TIMOSHENKO_KG_SHEAR_AREA_REQUIRED', m => { m.members[0].customProps = {Ay:-10}; }],
    ['TIMOSHENKO_KG_TAPER_UNSUPPORTED', m => {
      m.members[0].taper = {profile:'linear',sectionIdJ:m.members[0].secId,gaussPoints:5};
    }],
    ['TIMOSHENKO_KG_FOUNDATION_UNSUPPORTED', m => {
      m.members[0].foundationId = 'WF';
      m.foundationProperties = [createWinklerLineFoundationProperty({
        id:'WF',name:'Winkler',localY:{lineStiffness:25000},localZ:{lineStiffness:25000},
      })];
    }],
  ]) {
    const m = column();
    configure(m);
    const t = buildPDeltaTangentStiffness(m);
    assert.equal(t.ok,false);
    assert.equal(t.reason,reason);
    assert.equal(t.designEligibility.eligible,false);
    const p = direct(m);
    assert.equal(p.ok,false);
    assert.equal(p.designEligibility.eligible,false);
    assert.equal(p.reason,reason);
    const b = buckle(m);
    assert.equal(b.ok,false);
    assert.equal(b.reason,reason);
    assert.equal(b.criticalLoadFactor,null);
  }

  const m = column();
  const {assembly} = buildPDeltaTangentStiffness(m);
  for (const value of [false,null,undefined,1,'']) {
    const invalid = structuredClone(m);
    invalid.analysisSettings.elasticGeometricStiffness = value;
    assert.equal(validateElasticGeometricStiffness(invalid,assembly).reason,'ELASTIC_GEOMETRIC_STIFFNESS_UNSUPPORTED');
  }
  assert.equal(validateElasticGeometricStiffness(m,{}).reason,'TIMOSHENKO_KG_MEMBER_MISSING');
  for (const value of [NaN,Infinity,-1,0,0.01,undefined]) {
    const bad = structuredClone(assembly);
    bad.memData.M0.timoshenko.phiZ = value;
    // Even a tension-filtered buckling row must be checked before selection.
    const g = assembleGlobalGeometricStiffness(m,bad,{mode:'buckling', referenceAxialForces:{M0:0}});
    assert.equal(g.reason,'TIMOSHENKO_KG_COEFFICIENT_INVALID');
    assert.equal(g.memberId,'M0');
    assert.equal(g.KG,undefined);
  }
  assert.equal(assembleGlobalGeometricStiffness(m,assembly,{axialForces:{M0:Infinity}}).ok,false);
  const override = column();
  delete override.sections[0].Ay;
  override.members[0].customProps = {Ay:1.5}; // cm²
  assert.equal(buildPDeltaTangentStiffness(override).ok,true);
});

test('the reconstructed three-storey project uses the parametric RC shear areas on all 39 members', () => {
  const model = reconstructionBook().pages[0].model;
  model.analysisSettings.elasticGeometricStiffness = option;
  const t = buildPDeltaTangentStiffness(model);
  assert.ok(t.ok,t.reason);
  assert.equal(t.summary.timoshenkoConsistentCount,39);
  assert.deepEqual(t.summary.limitationCodes,[]);
  const areas = {rc3050:0.125, rcsq400:0.16*5/6};
  for (const member of model.members) {
    const md = t.assembly.memData[member.id];
    assert.equal(md.section.propertyProvenance.shearAreaMethod,'5A/6');
    assert.equal(md.section.shearAreaProvenance.fallback,false);
    close(md.timoshenko.shearAreaY,areas[member.secId]);
    close(md.timoshenko.shearAreaZ,areas[member.secId]);
  }
  const combo = model.loadCombinations.find(row => row.id === 'D-ONLY');
  const actual = runSecondOrderPDelta(model,combo.factors,{loadSteps:1});
  assert.equal(actual.ok,true,actual.reason);
  assert.equal(actual.tangent.timoshenkoConsistentCount,39);
  assert.equal(actual.tangent.timoshenkoApproximationCount,0);
  assert.equal(actual.result.summary.equilibriumStatus,'PASS');
  assert.deepEqual(actual.designEligibility.limitationCodes,[]);
});

test('a supplied analysis domain cannot override the current geometry policy or shear-area change', () => {
  const m = column(), old = column(), changed = column();
  delete old.analysisSettings.elasticGeometricStiffness;
  changed.sections[0].Ay *= 2;
  const solve = (model,source) => runSecondOrderPDelta(model,{D:1},{
    loadSteps:1, domain:buildExpandedAnalysisDomain(source,{D:1},{domainAdapter:'direct-pdelta'}),
  });
  for (const [model,source] of [[m,old],[old,m],[m,changed]]) {
    const p = solve(model,source);
    assert.equal(p.reason,'TIMOSHENKO_KG_SETTING_INVALID');
    assert.equal(p.status,'blocked');
    assert.equal(p.designEligibility.eligible,false);
  }
  assert.ok(solve(m,m).ok);
});

test('a mismatched saved success is recomputed before building a Direct envelope', () => {
  const combine = (model,entry) => buildDirectPDeltaAnalysis(
    model,model.loadCombinations,{D_ONLY:entry},{loadSteps:1},
  ).byCombo.D_ONLY;
  const current = column(), legacy = column();
  delete legacy.analysisSettings.elasticGeometricStiffness;
  for (const [target,source] of [[current,legacy],[legacy,current]]) {
    const stale = direct(source), expected = direct(target);
    const actual = combine(target,stale);
    assert.notEqual(actual,stale);
    assert.equal(actual.ok,true,actual.reason);
    assert.equal(actual.result.pDelta.elasticGeometricStiffness,target.analysisSettings.elasticGeometricStiffness);
    close(actual.result.disp.N1[2],expected.result.disp.N1[2]);
    assert.notEqual(actual.result.disp.N1[2],stale.result.disp.N1[2]);
    assert.equal(stale.combo,undefined);
    // Existing valid entries retain their original trace and solve.
    assert.equal(combine(target,expected),expected);
  }
  const mixed = column(2);
  mixed.loads.push({id:'MID',type:'nodal',dir:'+x',node:'N1',case:'D',P:2000});
  mixed.analysisCriteria = {preset:'kds',criteria:{pdelta:{includeTensionKg:false}}};
  for (const standard of [false,true]) {
    if (standard) delete mixed.analysisSettings.elasticGeometricStiffness;
    const old = direct(mixed), exact = old.stability.critical.estimatedPcr;
    for (const trace of [old.stability,old.result.stability,old.result.pDelta.stability]) {
      delete trace.critical.includeTensionKg;
      trace.critical.estimatedPcr = 1.1*exact;
    }
    const updated = combine(mixed,old);
    assert.notEqual(updated,old);
    close(updated.stability.critical.estimatedPcr,exact);
    assert.equal(updated.stability.critical.includeTensionKg,false);
    assert.equal(combine(mixed,updated),updated);
  }
  const failed = direct(column(1,1.01*critical));
  assert.equal(failed.ok,false);
  assert.equal(combine(current,failed),failed);
});
