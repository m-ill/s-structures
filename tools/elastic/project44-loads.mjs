import assert from 'node:assert/strict';
import {validateModel} from '../../src/core/model.js';
import {stableHash} from '../../src/core/stableHash.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {baseRcFrame} from '../../src/design/rc31/profile.js';
import {evaluateProjectProfile} from '../../src/design/evaluation/projectProfile.js';
import {frameInventory,resizeFrame} from '../../src/design/engine/frameInput.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {prepareElasticAnalysis,solveElasticCombination} from '../../src/solver/elastic/stages.js';
import {createSelfWeightLoads} from '../../src/solver/linear3dPost.js';
import {rebuildProjectLoads as run} from '../../src/design/project/loads.js';
import {rc31LoadBasis} from './project44-loads-example.mjs';

const clone=structuredClone;
const sum=(rows,f)=>rows.reduce((a,b)=>a+f(b),0);
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)),a+' vs '+b);
function replay(result,basis){
 const {model}=result;
 assert.deepEqual(validateModel(model).errors,[]);
 const restored=extractProductModel(JSON.stringify(createProductBook(model)));
 assert.equal(stableHash(restored),stableHash(model));
 const r=run(restored,restored,clone(basis));
 assert.equal(r.ledger.changed,false);
 assert.deepEqual(r.model,restored);
 assert.deepEqual(r.ledger.rows,result.ledger.rows);
}
function resized(model,specs){
 const m=clone(model);
 resizeFrame(m,frameInventory(m),specs);
 return m;
}
function solve({model,ledger:l}){
 const prepared=prepareElasticAnalysis(model);
 assert.equal(prepared.terminal,false);
 const live=sum(l.rows,r=>r.variable);
 for(const c of prepared.combos){
  const r=solveElasticCombination(prepared,c),f=k=>c.factors[k]??0;
  assert.ok(r.ok&&r.summary.equilibriumOk,c.id);
  const R=r.summary.totalReactionResultant;
  near(R[0],-l.ex*(f('EX')-f('EX-NEG')));
  near(R[1],-l.ey*(f('EY')-f('EY-NEG')));
  near(R[2],l.dead*f('D')+live*f('L'));
  near(R[5],-R[0]*l.rows[0].massCenter.y+R[1]*l.rows[0].massCenter.x);
 }
}
const checkIssue=(r,code)=>assert.ok(r.ledger.issues.some(i=>i.code===code),code);

// Reconstruct all 216 actions from the original declared areas and weights.
// Changing one first-storey column must affect every storey's seismic force,
// even though its dead load is split between the base and the first floor.
{
 const model=createRc31Model(),basis=rc31LoadBasis(),source=clone(model);
 const initial=run(model,model,basis);
 assert.deepEqual(model,source);
 assert.deepEqual(initial.model,model);
 assert.deepEqual(initial.ledger.issues,[]);
 assert.equal(initial.ledger.bindings.length,216);
 assert.ok(initial.ledger.bindings.every(b=>b.action==='retained'));
 assert.equal(evaluateProjectProfile(initial.model).status,'OK');
 const l=initial.ledger;
 const beam=24*.26*((.84-.15)*3*4.6+(.70-.15)*4*3.4);
 const column=24*.625**2;
 const W=[36*8+beam+6*column*(3.6+3)/2,36*8+beam+6*column*3,36*6+beam+6*column*(1.5+.06)];
 const elevated=sum(W,x=>x);
 near(l.above,elevated);
 near(l.fixed,6*column*3.6/2);
 near(l.dead,elevated+l.fixed);
 near(l.mass,elevated/9.80665);
 near(l.ex,.15*elevated);
 near(l.ey,.15*elevated);
 near(l.wx,7.2*9.6);
 near(l.wy,5*9.6);
 const s=l.rows[0].strips.find(r=>r.memberId==='BX11');
 near(s.deadLine,18*8/4.6+.26*.69*24);
 near(s.variableLine,18*2/4.6);
 const cp=resized(model,[{id:'C100',b:750,h:700}]);
 const change=run(model,cp,basis),trial=change.ledger;
 const dW=24*(.75*.70-.625**2)*3.6/2;
 near(trial.fixed,l.fixed+dW);
 near(trial.dead,l.dead+2*dW);
 near(trial.above,l.above+dW);
 const nextW=[W[0]+dW,...W.slice(1)],z=[3.6,6.6,9.6];
 const H=nextW.reduce((v,w,i)=>v+w*z[i],0);
 trial.rows.forEach((r,i)=>{
  near(r.ex,.15*(elevated+dW)*nextW[i]*z[i]/H);
  assert.notEqual(r.ex,l.rows[i].ex);
  near(r.massCenter.x,2.3*W[i]/nextW[i]);
  near(r.massCenter.y,3.4*W[i]/nextW[i]);
 });
 assert.ok(evaluateProjectProfile(change.model).issues.some(i=>i.code==='PROFILE_LOAD_REVIEW_STALE'));
 assert.deepEqual(change.model.designDetails,model.designDetails);
 assert.deepEqual(change.model.loadCombinations,model.loadCombinations);
 assert.deepEqual(change.model.loads.map(r=>r.id),model.loads.map(r=>r.id));
 assert.deepEqual(model,source);
 replay(change,basis);
 const edit=clone(basis);
 edit.floors[1].dead=8.9;
 assert.throws(()=>run(model,model,edit),{code:'PROJECT_LOAD_SOURCE_MISMATCH'});
 const updated=run(model,model,edit,basis);
 near(updated.ledger.dead,l.dead+.9*36);
 replay(updated,edit);
}

// Changing names, absolute datum or member orientation does not imply a
// change in tributary areas. Use a load-only copy before installing details.
{
 const m=baseRcFrame({columnWidth:.625,beamWidth:.26,beamDepthX:.84,beamDepthY:.70,roofHead:.06});
 const basis=rc31LoadBasis();
 const mids=new Map(m.members.map((r,i)=>[r.id,'부재-'+(99-i)]));
 const node=id=>'point '+id.slice(1).split('').reverse().join('/');
 for(const n of m.nodes){n.id=node(n.id);n.z-=20;}
 for(const d of m.diaphragms)d.nodeIds=d.nodeIds.map(node);
 for(const r of m.members){
  r.id=mids.get(r.id);
  [r.n1,r.n2]=[node(r.n2),node(r.n1)];
 }
 for(const l of m.loads){
  if(l.node)l.node=node(l.node);
  if(l.member)l.member=mids.get(l.member);
 }
 for(const f of basis.floors){
  f.z-=20;
  for(const s of f.strips)s.memberId=mids.get(s.memberId);
 }
 assert.deepEqual(run(m,m,basis).model.loads,m.loads);
}

// Reactions, including global torsion, for every combination on a rigid
// four-column bay and a flexible portal. Change an edge beam and a corner
// column at the same time. The input model starts with empty load patterns.
for(const planar of [false,true]){
 const {model,basis}=projectBay({planar,span:6.2,height:4.1,depth:3.9,live:3.5});
 basis.floors[0].massFactor=.25;
 const initial=run(model,model,basis);
 assert.equal(model.loads.length,0);
 assert.ok(initial.ledger.bindings.every(b=>b.action==='added'));
 checkIssue(initial,'SEISMIC_MASS_SOURCE_REVIEW');
 const row=initial.ledger.rows[0];
 near(row.variable,6.2*3.9*3.5);
 near(row.effectiveWeight,row.dead+row.variable/4);
 const cp=resized(initial.model,[{id:'P1',b:750,h:660},{id:'G1',b:300,h:850}]);
 const trial=run(initial.model,cp,basis);
 near(trial.ledger.dead-initial.ledger.dead,24*(4.1*(.75*.66-.625**2)+6.2*(.30*.70-.26*.69)));
 assert.ok(trial.ledger.rows[0].massCenter.x<6.2/2);
 if(!planar)assert.ok(trial.ledger.rows[0].massCenter.y<3.9/2);
 for(const r of [initial,trial]){
  solve(r);
  replay(r,basis);
 }
}

// A skew datum must not create a lever arm between the three nodes on
// a straight rigid portal. Numerical cancellation used to reject this bay.
{
 const {model:m,basis:b}=projectBay({planar:true});
 for(const n of m.nodes)n.y=.1;
 m.nodes.push({id:'T3',x:10.8,y:.1,z:3.6});
 m.members.push({...m.members.at(-1),n1:'T2',n2:'T3',id:'G2'});
 m.diaphragms=[{id:'D1',type:'rigid',nodeIds:['T1','T2','T3']}];
 const {model,ledger}=run(m,m,b);
 near(ledger.patterns[0].base[5],-.1*ledger.ex);
 for(const load of model.loads.filter(l=>l.case==='EX'))near(load.P,ledger.ex/3);
}

// Derived gravity and fixed external actions can coexist, but a resized
// frame cannot silently declare the prior seismic actions revalidated.
{
 const m=createRc31Model(),b=rc31LoadBasis();
 delete b.seismic;
 b.externalReference='원본 횡력 가정값';
 const cp=resized(m,[{id:'C100',b:700,h:700}]);
 const r=run(m,cp,b);
 checkIssue(r,'EXTERNAL_SEISMIC_REVIEW_REQUIRED');
 assert.equal(r.ledger.ex,null);
 const preserved=l=>r.ledger.externalCases.includes(l.case);
 assert.deepEqual(m.loads.filter(preserved),r.model.loads.filter(preserved));
 const ext=run(m,cp);
 checkIssue(ext,'LOAD_REFERENCE_REQUIRED');
 checkIssue(ext,'EXTERNAL_SEISMIC_REVIEW_REQUIRED');
 checkIssue(ext,'SELF_WEIGHT_REVIEW_REQUIRED');
 assert.deepEqual(ext.model,cp);
 near(ext.ledger.dead,1653.65244);
 assert.equal(ext.ledger.mass,null);
}
{
 const {model:m}=projectBay({coefficient:0});
 m.analysisSettings.includeSelfWeight=true;
 m.loads.push({case:'D',id:'f',type:'nodal',dir:'-z',node:'T1',P:150});
 const result=run(m,m);
 const volume=4*.625**2*3.6+2*5.4*.26*.84+2*4.2*.26*.7;
 near(result.ledger.dead,150+2.4*9.80665*volume);
 assert.equal(result.ledger.nativeSelfWeight,true);
 assert.deepEqual(result.model,m);
 const auto=createSelfWeightLoads(m).find(l=>l.member==='G1');
 m.loads.push({case:'D',id:'manual',type:'udl',member:'G1',dir:'-z',w:auto.w});
 const manual=m.loads.at(-1);
 for(const alternate of [{},{dir:'+z',w:-auto.w},{dir:undefined,direction:[0,0,-1]},
  {dir:'-y',coordinate:'local'},{w:24*.26*.84}]){
  m.loads[m.loads.length-1]={...manual,...alternate};
  assert.throws(()=>run(m,m),{code:'FRAME_WEIGHT_DUPLICATE_CANDIDATE'});
 }
 m.loads[m.loads.length-1]={...manual,variant:'superimposed'};
 checkIssue(run(m,m),'SELF_WEIGHT_OVERLAP_REVIEW');
}
for(const type of ['equipment','rain','other','construction']){
 const {model:m,basis:b}=projectBay();
 m.loadCases.push({id:'EQ',type});
 m.loadCombinations[0].factors.EQ=1;
 m.loads.push({id:'PL-1',type:'nodal',node:'T2',dir:'-z',case:'EQ',P:88});
 const r=run(m,m,b);
 assert.deepEqual(r.model.loads[0],m.loads[0]);
 checkIssue(r,'EXTERNAL_MASS_REVIEW');
 checkIssue(r,'EXTERNAL_LOAD_REFERENCE_REQUIRED');
 assert.equal(new Set(r.model.loads.map(l=>l.id)).size,r.model.loads.length);
 replay(r,b);
}

let rejected=0;
{
 const m=createRc31Model(),basis=rc31LoadBasis();
 function reject(code,mutate){
  const b=clone(basis),v=clone(m);
  mutate(b,v);
  assert.throws(()=>run(v,v,b),{code});
  rejected++;
 }
 reject('PROJECT_STRIP_AREA',b=>b.floors[0].strips[0].area+=1);
 reject('PROJECT_STRIP_TARGET',b=>b.floors[0].strips[0].memberId='BX11');
 reject('PROJECT_STRIP_TARGET',b=>b.floors[0].strips[0].memberId='BX21');
 reject('PROJECT_STRIP_AXIS',b=>b.floors[0].axis='z');
 reject('PROJECT_LOAD_FIELD',b=>b.floors[0].dedd=18);
 reject('PROJECT_WEIGHT_INPUT',b=>b.unitWeight=NaN);
 reject('PROJECT_DEAD_VARIANT',(b,v)=>v.loadCases.find(c=>c.id==='D').variant='superimposed');
 reject('PROJECT_BEAM_SLAB',b=>b.slab=150);
 reject('PROJECT_FLOOR_INPUT',b=>b.floors[0].dead=-2);
 reject('PROJECT_MASS_FACTOR_CASE',b=>b.floors[0].massFactor=.8);
 reject('PROJECT_LATERAL_INPUT',b=>b.seismic.x='0.15');
 reject('PROJECT_LATERAL_WIDTH',b=>b.wind.widthY=0);
 reject('PROJECT_LOAD_FAMILY',(b,v)=>v.loadCases.find(c=>c.id==='EX').family='W');
 reject('PROJECT_LATERAL_SIGN',(b,v)=>v.loadCases.find(c=>c.id==='EX').direction='-x');
 reject('PROJECT_LATERAL_DUPLICATE',(b,v)=>v.loadCases.find(c=>c.id==='EY').direction='x');
 reject('PROJECT_LOAD_ID',(b,v)=>v.nodes[0].id='toString');
 reject('FRAME_UNITS_INVALID',(b,v)=>v.units.length='mm');
 reject('FRAME_FACTORS_INVALID',(b,v)=>v.loadCombinations[0].factors.D=Infinity);
 reject('FRAME_WEIGHT_CONFLICT',(b,v)=>v.analysisSettings.includeSelfWeight=true);
 reject('FRAME_LOAD_AUDIT',(b,v)=>v.loads[0].unit='kN/m');
 reject('PROJECT_LOAD_SOURCE_INCOMPLETE',(b,v)=>v.loads.pop());
 reject('PROJECT_LOAD_SOURCE_MISMATCH',(b,v)=>v.loads.push({...v.loads[0],id:'hidden'}));
 reject('PROJECT_LOAD_SOURCE_MISMATCH',(b,v)=>v.loads[0].P+=.0001);
 reject('PROJECT_LOAD_SOURCE_MISMATCH',(b,v)=>v.loads[0].direction=[0,0,1]);
 reject('PROJECT_LOAD_SOURCE_MISMATCH',(b,v)=>v.loads.find(l=>l.type==='udl').coordinate='local');
 reject('PROJECT_LOAD_SOURCE_MISMATCH',(b,v)=>v.loads.find(l=>l.type==='udl').shape='asc');
 const v=clone(m);
 v.loadCombinations[0].factors.D=.9;
 assert.throws(()=>run(m,v,basis),{code:'PROJECT_LOAD_REVISION_CONFLICT'});
 const protectedInput=clone(m),edit=clone(basis);
 protectedInput.loads.find(l=>l.member==='BX10'&&l.case==='D').userModified=true;
 edit.floors[0].dead+=1;
 assert.throws(()=>run(protectedInput,protectedInput,edit,basis),{code:'PROJECT_LOAD_PROTECTED'});
 rejected+=2;
}
console.log('Project load replay, two frame types, reaction checks and '+rejected+' malformed/stale input guards passed.');
