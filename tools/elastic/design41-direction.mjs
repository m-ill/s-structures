// Synthetic beam only. No UI, service connection or external solver required.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {buildLoadAudit} from '../../src/loads/loadAudit.js';
import {executeModelingAction} from '../../src/ui/indexAgentActions.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {DESIGN_VERSION as version,runDesign} from '../../src/design/engine/index.js';

function beam(){
 const m=createModel();
 Object.assign(m.analysisSettings,{includeSelfWeight:true,shearDeformation:false});
 m.nodes=[{id:'a',x:0,y:0,z:0,support:'fixed'},{id:'b',x:7,y:0,z:0,support:null}];
 m.members=[{id:'B',n1:'a',n2:'b',type:'frame',matId:'concrete',secId:'rc3050'}];
 // Gravity is isolated from the L-only reaction checks below.
 m.loadCombinations=[{id:'U',type:'strength',name:'U',factors:{D:1.25,L:1.5}},
  {id:'S',type:'service',name:'S',factors:{L:1}}];
 return m;
}
const edit=(m,p)=>executeModelingAction(m,{},'updateLoad',{id:'Q',...p}).load;
const add=(m,p)=>executeModelingAction(m,{},'addLoad',{id:'Q',case:'L',...p}).load;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+' vs '+b);
function check(m,selector,vector,offset=0){
 const active=['direction','dir','axis'].filter(k=>m.loads[0][k]!=null);
 assert.deepEqual(active,[selector]);
 const combo=analyzeFrame(m).summary.combinations.find(c=>c.comboId==='S');
 for(const [i,v] of vector.entries()){
  close(combo.load[i+offset],v);
  close(combo.reaction[i+offset],-v);
 }
}

// Each distribution integrates to 14 kN over its actual loaded length.
for(const p of [
 {type:'nodal',node:'b',P:14},{type:'point',member:'B',P:14,t:.35},
 {type:'udl',member:'B',w:2},{type:'udl-partial',member:'B',w:4,from:.25,to:.75},
 {type:'trapezoid',member:'B',w1:2,w2:6,from:.25,to:.75}
]){
 const m=beam();
 const unit=p.P?'kN':'kN/m';
 assert.equal(add(m,{...p,dir:'+z',direction:[0,0,3],unit}).unit,unit);
 assert.throws(()=>edit(m,{unit:'N'}),{code:'LOAD_UNIT_MISMATCH'});
 check(m,'direction',[0,0,14]);
 edit(m,{dir:'-z'});
 check(m,'dir',[0,0,-14]);
 edit(m,{direction:[3,4,0]});
 check(m,'direction',[8.4,11.2,0]);
 if(p.member){
  edit(m,{coordinate:'local',dir:'-y'});
  check(m,'dir',[0,0,-14]);
  edit(m,{coordinate:'global'});
  check(m,'dir',[0,-14,0]);
 }
}

// Explicit moment directions default to global. Bare member axes default
// to local (local Y = global Z, local Z = -global Y for this beam).
for(const p of [{type:'nmoment',node:'b'},{type:'mmoment',member:'B',at:.4}]){
 const m=beam();
 assert.equal(add(m,{...p,M:10,dir:'-z',unit:'kN·m'}).unit,'kN.m');
 assert.deepEqual(buildLoadAudit(m).unitMismatches,[]);
 assert.throws(()=>edit(m,{unit:'N.m',M:1}),{code:'LOAD_UNIT_MISMATCH'});
 check(m,'dir',[0,0,-10],3);
 assert.equal(edit(m,{direction:[0,3,-4],unit:'kN*m'}).unit,'kN.m');
 check(m,'direction',[0,6,-8],3);
 edit(m,{axis:'y'});
 check(m,'axis',p.member?[0,0,10]:[0,10,0],3);
 edit(m,{dir:'-x'});
 check(m,'dir',[-10,0,0],3);
 edit(m,{axis:'z'});
 check(m,'axis',p.member?[0,-10,0]:[0,0,10],3);
 if(p.member){
  edit(m,{coordinateSystem:'global'});
  check(m,'axis',[0,0,10],3);
  edit(m,{dir:'-z',coord:'member-local'});
  check(m,'dir',[0,10,0],3);
 }
 const vector=beam();
 add(vector,{...p,M:10,direction:[0,-3,4]});
 check(vector,'direction',[0,-6,8],3);
 edit(vector,{M:5});
 check(vector,'direction',[0,-3,4],3);
 const legacy=beam();
 add(legacy,{...p,M:10,dir:'y'});
 check(legacy,'axis',p.member?[0,0,10]:[0,10,0],3);
}

// Reject bad selectors before even the magnitude of an existing load changes.
{
 const m=beam();
 add(m,{type:'nodal',node:'b',P:14});
 check(m,'dir',[0,0,-14]);
 const before=structuredClone(m.loads);
 for(const bad of [{direction:[1,2]},{direction:[1,2,3,4]},{direction:[0,0,0]},
  {direction:[1,NaN,0]},{direction:[0,null,2]},{axis:'x'},{dir:'down'},{coordinate:'local'}]){
  assert.throws(()=>edit(m,{P:20,...bad}));
  assert.deepEqual(m.loads,before);
 }
 assert.throws(()=>add(m,{id:'other',type:'nmoment',node:'b',M:2,axis:'bad'}));
 assert.deepEqual(m.loads,before);
}

// Explicit units are declarations, never an implicit conversion request.
// In particular 0.2 tf/m must not become 0.2 kN/m or erase a valid load.
{
 const m=beam(),p={type:'udl',member:'B',w:.2,dir:'-z'};
 const error={code:'LOAD_UNIT_MISMATCH'};
 for(const bad of [{unit:'tf/m'},{unit:'N/m'},{unit:'kN'},{unit:''},{unit:null},
   {unit:1},{units:'kN/m'},{unit:'kN/m',w:'0.2 tf/m'}]){
  assert.throws(()=>add(m,{...p,...bad}),error);
  assert.deepEqual(m.loads,[]);
 }
 assert.equal(add(m,{...p,unit:'kN / m'}).unit,'kN/m');
 const before=structuredClone(m.loads);
 assert.throws(()=>edit(m,{unit:'tf/m',w:9,dir:'+z'}),error);
 assert.deepEqual(m.loads,before);
 assert.equal(edit(m,{w:.4}).unit,'kN/m');
 const saved=extractProductModel(JSON.stringify(createProductBook(m)));
 assert.equal(saved.loads[0].unit,'kN/m');
 const t=beam();
 add(t,{type:'tgradient',member:'B',unit:'°C',dTtop:5,dTbot:2,h:.5,hUnit:'m',alpha:1e-5,alphaUnit:'1/degC'});
 assert.equal(t.loads[0].unit,'degC');
 for(const invalid of [{unit:'degF'},{hUnit:'mm'},{alphaUnit:'1/degF'}])
  assert.throws(()=>edit(t,invalid),error);
}

// Flipping previously vector-defined uplift must really reverse the bending
// moment. A stale vector would turn the final strength NG back into an OK.
{
 const m=beam();
 m.loadCombinations[1].factors.D=1;
 add(m,{type:'udl',member:'B',w:1,dir:'+z',direction:[0,0,1]});
 const evaluate=model=>runDesign({version,model,settings:{mode:'evaluate'}});
 assert.equal(evaluate(m).status,'OK');
 edit(m,{dir:'-z'});
 const loaded=extractProductModel(JSON.stringify(createProductBook(m)));
 for(const model of [m,loaded]){
  const result=evaluate(model);
  assert.equal(result.status,'NG');
  const c=result.after.rows[0].checks.find(r=>r.id==='rc-section-strength');
  assert.equal(c.status,'NG');
  close(c.demand,(1.25*.3*.5*2.4*9.80665+1.5)*7**2/2);
 }
}
console.log('Static load units, direction edits, signed moments, equilibrium and copy checks passed');

// Fractional locations, triangular loads and templates use the same
// selectors and units. Failures leave the last valid model untouched.
{
 const m=beam();
 const q=add(m,{member:'B',M:14,t:.3,axis:'z'});
 assert.equal(q.type,'mmoment');
 edit(m,{value:-6,t:0});
 assert.equal(q.M,-6);
 assert.equal(q.at,0);
 const saved=structuredClone(m.loads);
 for(const bad of [{at:1.1},{M:'14 tf.m'},{case:'D',member:'missing',dir:'+z'}]){
   assert.throws(()=>edit(m,bad));
   assert.deepEqual(m.loads,saved);
 }
}
{
 const m=beam();
 const l=add(m,{member:'B',w:4,shape:'asc'});
 assert.equal(l.shape,'asc');
 check(m,'dir',[0,0,-14]);
 edit(m,{shape:'uniform'});
 check(m,'dir',[0,0,-28]);
 const n=beam(),part=add(n,{member:'B',w:1,from:.25,to:.75});
 assert.equal(part.type,'udl-partial');
 edit(n,{value:4});
 check(n,'dir',[0,0,-14]);
 assert.throws(()=>edit(n,{value:2,to:.05}));
 check(n,'dir',[0,0,-14]);
}
for(const template of ['gravityUdl','windX','windY']){
 const m=beam(),g=template==='gravityUdl';
 const apply=p=>executeModelingAction(m,{},'applyLoadTemplate',{template,includeBase:true,...p});
 const original=structuredClone(m.loads);
 assert.throws(()=>apply({case:'X',unit:g?'tf/m':'N'}),{code:'LOAD_UNIT_MISMATCH'});
 assert.deepEqual(m.loads,original);
 assert(!m.loadCases.some(c=>c.id==='X'));
 const unit=g?'kN/m':'kN';
 apply({direction:[0,0,-1],value:4,unit});
 assert(m.loads.length&&m.loads.every(l=>l.unit===unit&&!l.dir&&l.direction[2]===-1));
}
console.log('Load aliases, templates and atomic rejection passed');
