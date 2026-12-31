import assert from 'node:assert/strict';
import {createModel,migrateToCurrent} from '../../src/core/model.js';
import {stableHash} from '../../src/core/stableHash.js';
import {frameInventory} from '../../src/design/engine/frameInput.js';
import {frameDemands} from '../../src/design/engine/frameActions.js';
import {evaluateSteel} from '../../src/design/engine/steel.js';
import {solveProject} from '../../src/design/project/analysis.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {steelChecks,steelCriteria} from '../../src/design/project/steelChecks.js';

const solve=async model=>(await solveProject(model,'model',{progress(){}})).byCombo;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9*Math.max(1,Math.abs(y)),x+' vs '+y);
const get=(rows,id)=>{const r=rows.find(r=>r.checkId===id);assert.ok(r,id);return r;};
const torsion='steel-torsion',strength=torsion+'-strength';
const pipe={fabrication:'erw'},box={fabrication:'saw'},wide={warping:'free'};
const beam=(secId='pipe165',M=1,at=.37)=>{
 const m=createModel();
 Object.assign(m.analysisSettings,{includeSelfWeight:false,pDeltaMethod:'off'});
 m.nodes=[{id:'a',x:0,y:0,z:0,support:'fixed'},{id:'b',x:2,y:0,z:0}];
 m.members=[{id:'B',n1:'a',n2:'b',matId:'steel',secId,type:'frame'}];
 m.loadCases=m.loadCases.filter(c=>c.id==='L');
 m.loadCombinations=[{id:'S',name:'Service',type:'service',factors:{L:1}},
  {id:'U',name:'Strength',type:'strength',factors:{L:1.5}}];
 m.loads=[{id:'M',type:'mmoment',axis:'x',M,at,case:'L',member:'B'}];
 return migrateToCurrent(m);
};
function evaluate(m,s,rule={},member=m.members[0]){
 const seedRequest={members:[{id:member.id,...rule}]};
 const rows=steelChecks(m,member,s,s.combo,{seedRequest});
 assert.deepEqual(rows.map(c=>c.checkId),steelCriteria);
 assert.equal(new Set(steelCriteria).size,19);
 for(const c of rows){
  assert.equal(c.comboId,s.combo.id);
  assert.equal(c.entityId,member.id);
  assert.equal(c.category,'steel');
  assert.equal(c.codeStatus,'NOT_ESTABLISHED');
  assert.ok(c.ratio===null||Number.isFinite(c.ratio));
  if(c.status==='NOT_CHECKED')assert.ok(c.incomplete&&c.reason&&c.ratio===null);
  if(c.status==='N_A')assert.ok(c.reason&&!c.incomplete);
  if(c.status==='OK')assert.ok(!c.incomplete&&Number.isFinite(c.ratio)&&c.ratio<=1);
  if(c.concurrentDemand){
   assert.equal(c.concurrentDemand.comboId,c.comboId);
   assert.equal(c.concurrentDemand.memberId,c.entityId);
   assert.equal(c.concurrentDemand.side,c.side);
   assert.equal(c.concurrentDemand.x,c.x);
  }
 }
 return rows;
}

// Same result object for both the existing member evaluator and the project.
// Cuts include both sides of the interior torque jump, away from plot nodes.
for(const [section,rule] of [['pipe165',pipe],['box100',box],['h300',wide]]){
 const m=beam(section),original=structuredClone(m),sets=await solve(m);
 const member=frameInventory(m).steelMembers[0];
 for(const s of Object.values(sets)){
  const {id,type}=s.combo,out=evaluate(m,s,rule);
  const cuts=frameDemands(member,s.memberResults.B,id,type,m);
  const jump=cuts.filter(c=>c.x===.74);
  assert.deepEqual(jump.map(c=>c.side),['left','right']);
  near(jump[0].T,s.combo.factors.L);
  near(jump[1].T,0);
  const direct=evaluateSteel(m,{...member,...rule},cuts);
  for(const r of out.filter(c=>['OK','NG'].includes(c.status))){
   const expected=direct.checks.find(c=>c.id===r.checkId);
   assert.equal(r.status,expected.status);
   near(r.ratio,expected.ratio);
   assert.deepEqual(r.concurrentDemand,{memberId:member.id,...expected.at});
  }
  if(id==='S'){
   assert.equal(get(out,strength).status,'N_A');
   assert.equal(get(out,torsion).status,'OK');
   assert.equal(get(out,'steel-slenderness').reason,'STEEL_EFFECTIVE_LENGTH_REQUIRED');
   assert.equal(get(out,'steel-ltb-mcr').reason,'STEEL_LTB_INPUT_REQUIRED');
  }else{
   for(const key of ['steel-axial','steel-interaction',torsion])assert.equal(get(out,key).status,'N_A');
   if(section==='h300'){
    assert.equal(get(out,torsion+'-buckling').reason,'STEEL_TORSION_BUCKLING_REQUIRED');
    assert.equal(get(out,torsion+'-yield').status,'OK');
   }else{
    near(get(out,strength).concurrentDemand.T,1.5);
    assert.equal(get(out,strength).status,'OK');
    assert.equal(get(out,strength+'-combined').reason,'STEEL_PURE_TORQUE');
   }
  }
  const unknown=evaluate(m,s);
  const primary=get(unknown,id==='S'?torsion:strength);
  assert.equal(primary.status,'NOT_CHECKED');
  assert.equal(primary.reason,section==='h300'?'STEEL_TORSION_WARPING_REQUIRED':'STEEL_TORSION_FABRICATION_REQUIRED');
  const review=get(unknown,torsion+(section==='h300'?'-boundary':'-fabrication'));
  assert.equal(review.status,'NOT_CHECKED');
  assert.equal(review.reason,primary.reason);
 }
 assert.deepEqual(m,original);
}

// A high provisional value still identifies a problem. It cannot close
// the manufacturing question. Compression also needs effective lengths.
{
 const m=beam('box100',35),{S,U}=await solve(m);
 for(const [s,key] of [[S,torsion],[U,strength]]){
  const provisional=get(evaluate(m,s),key);
  assert.equal(provisional.status,'NG');
  assert.ok(provisional.incomplete&&provisional.ratio>1);
  assert.equal(get(evaluate(m,s,box),key).status,'NG');
 }
}
{
 const m=beam();
 m.analysisSettings.pDeltaMethod='direct';
 m.loads.push({id:'N',type:'nodal',P:10,dir:'-x',node:'b',case:'L'},
  {id:'V',type:'nodal',P:4,dir:'-z',node:'b',case:'L'});
 const a=await solve(m);
 assert.equal(get(evaluate(m,a.U,pipe),strength+'-combined').reason,'STEEL_EFFECTIVE_LENGTH_REQUIRED');
 m.designParams.members.B={Ky:1,Kz:1,Lb:2,C1:1,ltbK:1,ltbKw:1};
 const b=await solve(m);
 const interaction=get(evaluate(m,b.U,pipe),strength+'-combined');
 assert.equal(interaction.status,'OK');
 near(interaction.concurrentDemand.N,-15);
 const ordinary=evaluate(m,b.S,pipe);
 near(get(ordinary,'steel-interaction').concurrentDemand.N,-10);
 assert.equal(get(ordinary,'steel-slenderness').status,'OK');
}

// An adjacent collinear element may be a split physical member. The new
// node does not supply a warping restraint or a shorter buckling length.
{
 const m=beam('h300',.5);
 m.nodes.push({id:'c',x:1,y:0,z:0});
 m.members[0].n2='c';
 m.members.push({...m.members[0],id:'B2',n1:'c',n2:'b'});
 m.loads[0].member='B2';
 const s=await solve(m);
 for(const member of m.members){
  const r=evaluate(m,s.S,wide,member);
  assert.equal(get(r,torsion+'-boundary').reason,'STEEL_TORSION_BOUNDARY_REVIEW');
  assert.equal(get(r,torsion).status,'NOT_CHECKED');
 }
}
{
 const m=beam();
 m.members[0].endOffset={i:.05,j:.1};
 const {S}=await solve(m);
 const result=evaluate(m,S,pipe);
 assert.equal(get(result,torsion).reason,'END_OFFSET');
 assert.ok(!result.some(r=>r.status==='OK'));
}
{
 const m=beam();
 m.loads=[{id:'Q',case:'L',type:'point',member:'B',t:.38,P:20,dir:'-z'}];
 const {S,U}=await solve(m);
 assert.equal(get(evaluate(m,S),torsion).reason,'STEEL_NO_TORSION_DEMAND');
 assert.equal(get(evaluate(m,U),strength).status,'N_A');
 const v=get(evaluate(m,S),'steel-flexure-z');
 near(v.demand,20*.38*2);
 assert.equal(v.x,0);
}

// Confirmed saved fabrication may be reused. An explicit conflict, invalid
// declaration, bad checksum, swapped result or corrupted station cannot pass.
{
 const m=beam(),{S,U}=await solve(m),member=m.members[0];
 const saved={version:1,members:[],review:{members:[{id:'B',...pipe}]}};
 m.meta={sstructuresDesignAssumptions:{...saved,checksum:stableHash(saved)}};
 assert.equal(get(steelChecks(m,member,S,S.combo),torsion).status,'OK');
 assert.equal(get(evaluate(m,U,box),strength).reason,'PROJECT_STEEL_BOUNDARY_CONFLICT');
 m.meta.sstructuresDesignAssumptions.checksum='stale';
 assert.equal(get(evaluate(m,U,pipe),strength).reason,'DESIGN_COPY_INPUT');
 delete m.meta.sstructuresDesignAssumptions;
 assert.equal(get(evaluate(m,S,wide),torsion).reason,'DESIGN_WARPING_MEMBER');
 assert.throws(()=>steelChecks(m,member,S,U.combo),{code:'PROJECT_STEEL_RESULT_MISMATCH'});
 assert.throws(()=>steelChecks(m,member,{...U,isEnvelope:true},U.combo),{code:'PROJECT_STEEL_RESULT_MISMATCH'});
 const changed=structuredClone(m);
 changed.members[0].secId='pipe101';
 assert.throws(()=>evaluate(changed,U,pipe),{code:'PROJECT_STEEL_RESULT_MISMATCH'});
 const stale=structuredClone(U);
 stale.memberResults.B.Tq[0]+=3;
 assert.throws(()=>evaluate(m,stale,pipe),{code:'FRAME_FORCE_MISMATCH'});
}

// The project check must see the RC load through this same steel member.
// Its mixed-material joint and connection design remain pending.
{
 const m=beam(),id='강재-01';
 m.members[0].id=id;
 m.loads[0].member=id;
 m.nodes.push({id:'c',x:2,y:0,z:2});
 m.members.push({id:'C',type:'frame',n1:'b',n2:'c',matId:'concrete',secId:'rc3050'});
 m.loads.push({id:'W',type:'nodal',node:'c',case:'L',dir:'-z',P:3});
 const q=projectRequest(migrateToCurrent(m),{seedRequest:{members:[{id,...pipe}]}});
 const saved=stableHash(q),result=await runProject(q);
 verifyProject(result,q);
 assert.equal(stableHash(q),saved);
 assert.equal(result.designTransferAllowed,false);
 assert.equal(result.base.scope.extra,0);
 for(const c of result.base.traces){
  const expected=c.factors.L;
  const all=result.base.rows.filter(r=>r.comboId===c.id);
  const rows=all.filter(r=>r.entityId===id);
  assert.equal(rows.length,steelCriteria.length+1);
  assert.equal(get(rows,'steel-detail-review').status,'NOT_CHECKED');
  assert.equal(get(all,'joint-other-materials').status,'NOT_CHECKED');
  const t=get(rows,c.type==='strength'?strength:torsion);
  assert.equal(t.status,'OK');
  near(t.concurrentDemand.T,expected);
  near(t.concurrentDemand.Vy,-3*expected);
  near(t.concurrentDemand.Mz,-6*expected);
  near(c.reaction[2],3*expected);
  near(c.reaction[3],-expected);
 }
 const changed=structuredClone(result);
 changed.base.rows.find(r=>r.checkId===torsion&&r.comboId==='S').concurrentDemand.T*=2;
 assert.throws(()=>verifyProject(changed,q),{code:'PROJECT_RESULT_LINK'});
}
console.log('Project steel: service and strength separation, torque, warping, restraint, stored inputs and same-solve force recovery verified.');
