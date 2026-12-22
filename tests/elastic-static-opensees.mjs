// Independent targets are the stored OpenSees 3.8.0 outputs. These tests
// rebuild inputs from verification/opensees/run.py and frame_cases.py, then
// invoke the current product solver. No OpenSees runtime or network is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  analyzeModel, createModel, runSecondOrderPDelta, createRectangularPlateMesh, solveRectangularPlate,
} from '../src/index.js';

const read = (path) => JSON.parse(readFileSync(new URL('../verification/opensees/' + path, import.meta.url),'utf8'));
const archive = read('results.json');
assert.equal(archive.engine,'OpenSees');
assert.equal(archive.version,'3.8.0');
const inch = 0.0254, kip = 4.4482216152605;
const fixed = (id,x,z) => ({id,x,y:0,z,support:'fixed'});
const member = (id,n1,n2,type='frame') => ({id,n1,n2,type,matId:'mat',secId:'sec',releases:{i:'rigid',j:'rigid'}});

function base(E,A,I) {
  const m = createModel();
  m.materials = [{id:'mat',version:1,name:'E',E,G:E/2.6,density:0,Fy:1e5,Fu:1e5}];
  m.sections = [{id:'sec',version:1,name:'Section',type:'direct',A,Iy:I,Iz:I,J:I,Zy:1,Zz:1}];
  m.loadCases = [{id:'D',name:'D',type:'dead'}];
  m.loadCombinations = [{id:'LC',name:'LC',type:'service',factors:{D:1}}];
  m.analysisSettings = {...m.analysisSettings,includeSelfWeight:false,pDeltaMethod:'off',
    shearDeformation:false,includeShearDeformation:false,responseSpectrum:{enabled:false}};
  return m;
}

function cantilever() {
  const m = base(26700,0.15,0.003125);
  m.nodes = [fixed('A',0,0),{id:'B',x:3,y:0,z:0}];
  m.members = [member('E','A','B')];
  m.loads = [{id:'P',type:'nodal',node:'B',dir:'-z',P:1,case:'D'}];
  return m;
}

function truss() {
  const m = base(200000,0.001,1e-8);
  m.nodes = [fixed('A',-3,4),fixed('B',4,3),
    {id:'C',x:0,y:0,z:0,support:'custom',fix:[false,true,false,true,true,true]}];
  m.members = [member('E1','A','C','truss'),member('E2','B','C','truss')];
  m.loads = [{id:'P1',type:'nodal',node:'C',dir:'-x',P:10,case:'D'},
    {id:'P2',type:'nodal',node:'C',dir:'-z',P:20,case:'D'}];
  return m;
}

// Reproduce the archived distributed soil *nodal* springs in SB7. The
// comparison would have different boundary data with a consistent Winkler
// element matrix. PD1 is the same straight span family with a uniform load.
function supported(foundation=false,tension=0,n=foundation ? 64 : 32) {
  const span = (foundation ? 180 : 300) * inch;
  const E = (foundation ? 3600 : 30000) * kip / inch**2 / 1000;
  const m = base(E,(foundation ? 1296 : 9)*inch**2,(foundation ? 139968 : 6.75)*inch**4);
  m.nodes = Array.from({length:n+1},(_,i) => {
    const node = {id:'N'+i,x:i*span/n,y:0,z:0};
    if (foundation && i && i<n) return {...node,support:'spring',spring:{kz:16.6667*kip/(inch**2)*span/n}};
    return {...node,support:'custom',fix:[i===0,true,i===0||i===n,true,false,true]};
  });
  m.members = Array.from({length:n},(_,i) => member('M'+(i+1),'N'+i,'N'+(i+1)));
  m.loads = foundation ? [{id:'P',type:'nodal',node:'N'+n/2,dir:'-z',P:500*kip,case:'D'}]
    : m.members.map((b) => ({id:'q'+b.id,type:'udl',member:b.id,w:0.002*kip/inch,dir:'-z',case:'D'}));
  if (tension) m.loads.push({id:'T',type:'nodal',node:'N'+n,dir:'+x',P:tension*kip,case:'D'});
  return m;
}

function solve(model,loadSteps=0) {
  const before = structuredClone(model);
  const run = loadSteps ? runSecondOrderPDelta(model,{D:1},{loadSteps}) : analyzeModel(model);
  assert.equal(run.ok,true,run.reason);
  assert.deepEqual(model,before);
  if (loadSteps) assert.equal(run.converged,true);
  const result = loadSteps ? run.result : run.byCombo.LC;
  assert.equal(result.ok,true,result.reason);
  assert.equal(result.summary.equilibriumStatus,'PASS');
  return result;
}

function check(id,values,start=1,tolerance=1e-8) {
  for (const [index,value] of values.entries()) {
    const key = id + '-' + String(start + index).padStart(2,'0');
    const reference = archive.rows[key];
    assert.ok(Number.isFinite(reference) && reference !== 0,key);
    assert.ok(Math.abs(value/reference-1) <= tolerance,key+' '+value+' vs '+reference);
  }
}

const center = (result,n) => [result.disp['N'+n/2][2]*1000,Math.abs(result.memberResults['M'+n/2].end[11])];

test('OpenSees SB1 tip deflection, rotation and support actions, first order and zero-axial Direct', () => {
  for (const loadSteps of [0,2]) {
    const r = solve(cantilever(),loadSteps);
    check('SB1',[r.disp.B[2]*1000,r.disp.B[4],r.reactions.A.rz,r.reactions.A.rmy]);
  }
});

test('OpenSees SB10 first-order truss tension, signed apex motion and four reactions', () => {
  const r = solve(truss());
  check('SB10',[r.memberResults.E1.N[0],r.memberResults.E2.N[0],r.disp.C[0]*1000,r.disp.C[2]*1000,
    r.reactions.A.rx,r.reactions.A.rz,r.reactions.B.rx,r.reactions.B.rz]);
});

test('OpenSees SB9 vertical response of the three stored frame inputs', () => {
  const models = read('models/SB9.json');
  assert.equal(models.length,3);
  for (const [i,model] of models.entries()) {
    check('SB9',[solve({...base(1,1,1),...model}).disp.T4[2]*1000],i+1);
  }
});

test('OpenSees SB7 soil springs and PD1 unloaded axial DOF, center deflection and left adjoining moment', () => {
  for (const loadSteps of [0,2]) check('SB7',center(solve(supported(true),loadSteps),64));
  for (const loadSteps of [0,8]) check('PD1',center(solve(supported(),loadSteps),32));
});

test('OpenSees PD1 with tension and Direct mesh convergence to the beam-column closed form', () => {
  const E = 30000, I = 6.75, q = 0.002, T = 20.25, L = 300; // kip and inch
  // For EI w'''' - T w'' = q, with w = w'' = 0 at each support.
  const moment = q*E*I/T * (1 - 1/Math.cosh(Math.sqrt(T/(E*I))*L/2));
  const displacement = (moment - q*L**2/8)/T;
  const exact = [displacement*25.4,moment*kip*inch];
  let previous = [Infinity,Infinity];
  for (const n of [4,8,16,32]) {
    const measured = center(solve(supported(false,T,n),8),n);
    const errors = measured.map((value,i) => Math.abs(value/exact[i]-1));
    assert.ok(errors.every((error,i) => previous[i] > 12*error),'PD1 convergence at n='+n);
    previous = errors;
    if (n === 32) {
      // OpenSees uses the PDelta transformation. S-Structures integrates
      // geometric stiffness with cubic beam shapes. Check both against the
      // same continuous solution as well as the archived 32-element mesh.
      assert.ok(errors.every((error) => error < 1e-7));
      check('PD1',measured,3,5e-4);
      check('PD1',exact,3,5e-4);
    }
  }
});

// Optional full-domain plate solves consume considerably more memory than the
// frame checks. Compare all 14 load/support/thickness variants at matching
// 16-division meshes. The archive uses a quarter-domain symmetry reduction.
if (process.env.SSTRUCTURES_OPENSEES_PLATES === '1') {
  test('OpenSees ShellMITC4 SB5 and SB6 matching mesh center displacements and coefficients', () => {
    const specs = read('plate-inputs.json').filter((item) => item.nx === 16);
    assert.equal(specs.length,14);
    for (const s of specs) {
      const mesh = createRectangularPlateMesh({id:s.id,width:2,height:2*s.aspect,nx:s.nx,ny:s.ny});
      const load = s.load === 'pressure' ? {pressure:100} : {pointLoad:100};
      const r = solveRectangularPlate(mesh,{E:30e9,nu:0.3,t:s.t,density:0},load,{support:s.support});
      const expected = archive.plates[s.id];
      assert.equal(r.energy.passed,true,s.id);
      assert.equal(r.designTransferAllowed,false);
      assert.ok(Math.abs(r.dimensionlessCoefficient/expected.alpha - 1) < 1e-8,s.id);
      assert.ok(Math.abs(r.center.w/expected.wMetres - 1) < 1e-8,s.id);
    }
  });
}
