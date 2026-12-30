// Exact limits for restrained curvature, the solved Winkler reaction and
// point loads on supports. These checks use no project data.
import assert from 'node:assert/strict';
import {createModel,analyzeModel,createWinklerLineFoundationProperty} from '../../src/index.js';
import {evaluateStationEndClosure} from '../../src/solver/foundation/index.js';
import {prepareElasticAnalysis,solveElasticCombination} from '../../src/solver/elastic/stages.js';

const L=6,alpha=1.2e-5;
let comparisons=0;
function near(a,b,tol=1e-11) {
  assert(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),a+' vs '+b);
  comparisons++;
}
function member(shear,support='fixed'){
  const m=createModel();
  m.nodes=[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'B',x:L,y:0,z:0,support}];
  m.members=[{id:'C',n1:'A',n2:'B',type:'frame',matId:'concrete',secId:'rc3050'}];
  Object.assign(m.analysisSettings,{includeSelfWeight:false,shearDeformation:shear,pDeltaMethod:'off',memberStations:41});
  m.loadCombinations=[{id:'U',name:'Test',factors:{D:1},type:'strength'}];
  m.loads=[];
  return m;
}
function solve(m) {
  const p=prepareElasticAnalysis(m);
  assert(!p.terminal);
  const r=solveElasticCombination(p,p.combos[0]);
  assert(r.ok&&r.summary.equilibriumOk);
  return r;
}
function temperature(shear,support,factor){
  const m=member(shear,support);
  m.loadCombinations[0].factors={D:factor,L:-.4};
  const t={type:'tgradient',member:'C',alpha,unit:'°C',alphaUnit:'1/degC',hUnit:'m'};
  m.loads=[{...t,id:'T',case:'D',dTtop:24,dTbot:4,h:.5},
    {...t,id:'T2',case:'L',dTtop:-3,dTbot:2,h:.4},
    {id:'U',case:'D',type:'temperature',member:'C',alpha,dT:9,unit:'°C'}];
  const r=solve(m),a=r.memberResults.C;
  assert.equal(a.deformationRecovery.shearStrainIncluded,shear);
  const k=-alpha*(factor*20/.5+.4*5/.4);
  const axial=alpha*9*factor;
  if(shear)near(a.deformationRecovery.initialCurvatureZ,k);
  for(const [i,v] of a.shape.entries()){
    const x=L*i/(a.shape.length-1);
    near(v[0],support?0:axial*x);
    near(v[1],0);
    near(v[2],support?0:k*x*x/2);
  }
  for(const i of [0,1,2])near(a.shape.at(-1)[i],r.disp.B[i]);
  near(a.dmaxM,support?0:Math.hypot(axial*L,k*L*L/2));
}
function foundation(shear) {
  const m=member(shear);
  const k=9300,delta=-.003;
  m.foundationProperties=[createWinklerLineFoundationProperty({
    id:'SOIL',name:'Uniform line',localY:{lineStiffness:k},localZ:{lineStiffness:0}
  })];
  m.members[0].foundationId='SOIL';
  for(const n of m.nodes)n.prescribed={uz:delta};
  // The solved displacement interpolation is constant. The foundation
  // applies -k*delta, so the recovered fixed-end deformation equals
  // the one under an independently applied uniform transverse load.
  m.loads=[{id:'F',case:'D',node:'A',type:'nodal',P:1,dir:'+x'}];
  const b=member(shear);
  b.loads=[{id:'Q',case:'D',type:'udl',member:'C',dir:'+z',w:-k*delta}];
  const f=solve(m).memberResults.C,ref=solve(b).memberResults.C;
  assert.equal(f.stationEndClosure.status,'PASS');
  assert(ref.dmaxM>1e-5);
  for(const [i,v] of f.shape.entries()){
    near(v[0],0);near(v[1],0);
    near(v[2],delta+ref.shape[i][2]);
    if(!shear){
      const x=L*i/(f.shape.length-1),EI=22.7e6*.3*.5**3/12;
      near(v[2],delta-k*delta*x*x*(L-x)**2/(24*EI));
    }
  }
}
function closure(shear,second){
  const m=member(shear,null);
  // Apply signed loads at both exact ends. The station at zero already
  // includes the i-end point loads. Moving them to nodes has the same effect.
  m.nodes[1].x=0;m.nodes[1].z=4;
  m.analysisSettings.pDeltaMethod=second?'direct':'off';
  for(const t of [0,1]){
    for(const [i,dir] of ['+x','-y','-z'].entries()){
      m.loads.push({id:'P'+t+i,case:'D',type:'point',member:'C',t,dir,P:[.5,1,12][i]*(t+1)});
    }
    for(const axis of ['x','y','z']){
      m.loads.push({id:'M'+t+axis,case:'D',type:'mmoment',member:'C',at:t,axis,M:t?-.75:.4});
    }
  }
  const r=analyzeModel(m);assert(r.ok,r.reason);
  if(second)assert(r.pDelta?.ok,r.pDelta?.reason);
  const c=r.byCombo.U.memberResults.C;
  for(const x of [c.stationEndClosure,c.constitutiveStationEndClosure]){
    assert.equal(x.status,'PASS');
    const expected=[-12,.5,-1,.4,.4,.4];
    expected.forEach((v,i)=>near(x.startPointActions[i],v));
  }
  // Rechecking the endpoint while ignoring the jump must detect the error.
  const options={spanLoads:c.forceRecoveryInput.spanLoads};
  assert.equal(evaluateStationEndClosure(c.equilibriumEnd,c.equilibriumStations).qualified,false);
  const bad=structuredClone(c.equilibriumStations);
  bad.N[0]+=1;
  assert.equal(evaluateStationEndClosure(c.equilibriumEnd,bad,options).qualified,false);
  if(!second)near(c.N[0],-24);
}
for(const shear of [false,true]){
  for(const end of ['fixed',null])for(const factor of [1,-.75])temperature(shear,end,factor);
  foundation(shear);
  for(const second of [false,true])closure(shear,second);
}
console.log('Thermal curvature, Winkler and start-point closure passed',comparisons);
