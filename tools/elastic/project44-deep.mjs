import assert from 'node:assert/strict';
import {designExample} from '../../src/ui/design/examples.js';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {runDesign} from '../../src/design/engine/index.js';
import {proposedModel} from '../../src/design/engine/proposedModel.js';
import {deepChecks,deepMemberIds,deepCriteria,ordinaryShearGuard} from '../../src/design/project/deepChecks.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {solveProject} from '../../src/design/project/analysis.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {frameInventory} from '../../src/design/engine/frameInput.js';
import {geometryHash} from '../../src/design/engine/stored.js';
import {stableHash} from '../../src/core/stableHash.js';
import {evaluateProvidedKdsShear} from '../../src/design/rc/kdsShear.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' vs '+b);
const solve=async model=>(await solveProject(model,'model',{progress(){}})).byCombo.U;
const example=designExample('deep'),design=runDesign(example);
const m=extractProductModel(proposedModel(example,design));
const basis={mode:'external',reference:'단순지지 등분포 하중 예제'};
const calc=(model,options={})=>projectRequest(model,{basis,...options});
const first=(revision,key=deepCriteria[0])=>revision.rows.find(r=>r.comboId==='U'&&r.checkId===key);
async function run(request){
 const output=await runProject(request);
 verifyProject(output,request);
 assert.equal(output.designTransferAllowed,false);
 for(const r of [output.base,output.trial].filter(Boolean)){
  const rows=r.rows.filter(v=>deepCriteria.includes(v.checkId));
  assert.equal(rows.length,deepCriteria.length*r.traces.length);
  assert.ok(rows.every(v=>v.entityId==='G1'&&v.category==='concrete'&&v.codeStatus==='NOT_ESTABLISHED'));
  for(const c of r.traces){
   const own=rows.filter(v=>v.comboId===c.id);
   assert.deepEqual(own.map(v=>v.checkId),deepCriteria);
   if(c.type==='service')assert.ok(own.every(v=>v.status==='N_A'&&v.reason==='CHECK_REQUIRES_STRENGTH_COMBINATION'));
   else assert.ok(own.slice(1).every(v=>v.status==='NOT_CHECKED'&&v.incomplete));
  }
 }
 return output;
}

const input=calc(m),current=await run(input),u=first(current.base);
assert.deepEqual([...deepMemberIds(m)],['G1']);
const expected=design.after.rows[0].checks.find(c=>c.id==='rc-shear-y');
assert.equal(u.status,'OK');assert.equal(u.deepBeam.source,'solver-loads');
assert.equal(u.deepBeam.scope,'preliminary-deep-shear-only');
assert.equal(u.state,'inward');assert.equal(u.toleranceMm,5);
near(u.forceDemand,50*1.2*2.5/2);near(u.forceCapacity,expected.forceCapacity);near(u.ratio,expected.ratio);
near(u.deepBeam.stm.udlKNm,60);near(Math.abs(u.concurrentDemand.Vy),u.forceDemand);
assert.equal(u.concurrentDemand.comboId,'U');assert.ok(u.methodReviewRequired);
const changed=structuredClone(current);
first(changed.base).deepBeam.stm.udlKNm=61;
assert.throws(()=>verifyProject(changed,input));

// A seed is not an existing cage. Compare it only after the project solution
// is regenerated on the candidate containing the actual material/bar records.
const {members,seed,analysis,settings}=example;
const seeded=await run(calc(extractProductModel(example.model),{strategy:'seed',seedRequest:{members,seed,analysis,settings}}));
assert.equal(first(seeded.base).reason,'DEEP_PROVIDED_CAGE_REQUIRED');
near(first(seeded.trial).ratio,u.ratio);

const fresh=()=>{
 const model=structuredClone(m);
 delete model.meta.sstructuresDesignAssumptions;
 return calc(model,{seedRequest:{members:structuredClone(members)}});
};
async function change(edit,reason,status='NOT_CHECKED'){
 const t=fresh(),q=t.model;
 edit(q,t.seedRequest.members[0].deepBeam,t.seedRequest.members[0]);
 const {base}=await run(t),row=first(base);
 assert.equal(row.status,status,JSON.stringify([reason,row.status,row.reason]));
 assert.equal(row.reason,reason);
 if(status==='NOT_CHECKED')assert.ok(row.incomplete&&row.ratio===null);
 return row;
}
const point={id:'P',type:'point',member:'G1',t:.37,P:30,case:'D',dir:'-z'};
const patch=(q,r)=>{q.loads=[{...point}];Object.assign(r,{load:'point',loadMm:150});};
const p=await change(patch,null,'OK');
near(p.deepBeam.stm.pointKN,36);near(p.deepBeam.stm.pointM,.37*2.5);
near(p.forceDemand,36*(1-.37));
const zone=await change((q,r)=>{patch(q,r);q.nodes[1].x=5;q.loads[0].t=.25;},'DEEP_ZONE_TRANSFER_REQUIRED');
assert.equal(zone.trigger,'point-zone');
await change((q,r)=>{patch(q,r);r.load='midpoint';},'DEEP_LOAD_SHAPE_REQUIRED');
await change((q,r)=>{patch(q,r);q.loads[0].t=.03;},'DEEP_PLATES_OVERLAP');
await change(q=>q.loads.push({...point}),'DEEP_MIXED_LOAD_MODEL_REQUIRED');
await change(q=>q.nodes[0].support='fixed','DEEP_SUPPORT_CONSTRAINT_REQUIRED');
await change(q=>q.loads.push({id:'J',type:'nodal',case:'D',node:'A',P:4,dir:'-z'}),'DEEP_REACTION_PATH_REQUIRED');
await change(q=>q.nodes[1].x=5,'DEEP_REGION_NOT_ESTABLISHED');
await change(q=>q.designDetails.reinforcement[0].bars[0].y-=.001,'DESIGN_EXISTING_DETAIL_REVIEW');
await change((q,r)=>{delete r.developmentMm;},'DEEP_DEVELOPMENT_REQUIRED');
await change((q,r)=>r.developmentMm=10,'DEEP_DEVELOPMENT_SHORT','NG');
const bad=await change(q=>q.loads[0].w=1000,'DEEP_TIE_CAPACITY','NG');
near(bad.forceDemand,1500);
const cant=await change((q,r)=>{
 r.load='cantilever-uniform';q.nodes[0].support='fixed';q.nodes[1]={id:'B',x:2.5,y:0,z:0,support:null};
},null,'OK');
near(cant.forceDemand,150);
const reversed=await change((q,r)=>{q.loads[0].dir='+z';r.loadedFace='negative';},null,'OK');
near(reversed.forceDemand,75);
const z=await change((q,r)=>{q.nodes[1].x=1.5;q.loads[0].dir='+y';r.axis='z';},'DEEP_VERTICAL_SPACING','NG');
near(z.forceDemand,45);assert.equal(z.axis,'z');
const secondOrder=await change(q=>q.analysisSettings.pDeltaMethod='direct',null,'OK');
near(secondOrder.forceDemand,75);
const native=await change(q=>q.analysisSettings.includeSelfWeight=true,null,'OK');
near(native.forceDemand,(50+.4*.8*2.4*9.80665)*1.2*2.5/2);

// L=3.4 m passes the ordinary gross-span gate. Clear length is exactly 4h.
const exact=fresh();exact.model.nodes[1].x=3.4;
Object.assign(exact.model.designDetails.reinforcement[0],{shearStandard:'KDS-142022-2022',shearScope:'ordinary-prismatic-no-opening'});
const boundary=(await run(exact)).base;
assert.equal(first(boundary).trigger,'clear-span');near(first(boundary).clearMm,3200);
assert.equal(first(boundary,'rc-shear-y').reason,'DEEP_MEMBER_REQUIRES_SEPARATE_RULE');

const multi=fresh();multi.model.loadCombinations.push({id:'U2',name:'추가',type:'strength',factors:{D:1.4}});
const again=(await run(multi)).base;
const second=again.rows.find(v=>v.comboId==='U2'&&v.checkId===deepCriteria[0]);
near(second.forceDemand,87.5);near(first(again).forceDemand,75);
assert.equal(second.concurrentDemand.comboId,'U2');
const single=await solve(m);
const check=(model,set=single)=>deepChecks(model,model.members[0],set,m.loadCombinations[0]);
const stale=structuredClone(m);stale.loads[0].w++;
assert.throws(()=>check(stale),/PROJECT_DEEP_LOAD_MISMATCH/);
assert.throws(()=>check(m,{...single,isEnvelope:true}),/PROJECT_DEEP_RESULT_MISMATCH/);
assert.throws(()=>check(m,{...single,combo:{...single.combo,factors:{D:1.4}}}),/PROJECT_DEEP_RESULT_MISMATCH/);
const force=structuredClone(single);force.memberResults.G1.Vy[0]++;
assert.throws(()=>check(m,force),/FRAME_FORCE_MISMATCH/);
assert.throws(()=>deepMemberIds(m,{schedule:[]}),/PROJECT_DEEP_EXTERNAL_ACTIONS/);
assert.throws(()=>deepMemberIds(m,{members,schedule:[]}),/PROJECT_DEEP_EXTERNAL_ACTIONS/);
assert.throws(()=>deepMemberIds(m,{members:[{...members[0],demands:[]}]}),/PROJECT_DEEP_EXTERNAL_ACTIONS/);
assert.throws(()=>deepMemberIds(m,{members:[{...members[0],deepBeam:{...members[0].deepBeam,supportMm:100}}]}),
 /PROJECT_DEEP_BOUNDARY_CONFLICT/);
assert.throws(()=>deepMemberIds(m,{members:[{...members[0],deepBeam:{...members[0].deepBeam,capacity:999}}]}),
 /DESIGN_DEEP_INVALID/);
assert.equal(deepMemberIds(fresh().model).size,0);

// The short span is not a user-specified load path. Its ordinary shear
// screen must match the existing evaluator without creating a deep-beam pass.
const bay=span=>projectBay({planar:true,span,coefficient:0});
const scope=clearLength=>({members:[{id:'G1',clearLength}]});
const held='DEEP_MEMBER_REQUIRES_SEPARATE_RULE';
const selectY=v=>v.rows.find(c=>c.entityId==='G1'&&c.checkId==='rc-shear-y'&&c.comboId==='ULS-G');
const small=bay(3.8);
const explicit=projectRequest(small.model,{basis:small.basis,seedRequest:scope(3.175)});
const checked=verifyProject(await runProject(explicit),explicit);
const limited=selectY(checked.base);
assert.equal(limited.status,'NOT_CHECKED');assert.equal(limited.reason,held);near(limited.clearMm,3175);
assert.equal(limited.ratio,null);assert.equal(limited.codeStatus,'NOT_ESTABLISHED');
assert.equal(checked.base.deepMembers,undefined);
const host=checked.base.model.members.find(t=>t.id==='G1');
const bars=checked.base.model.designDetails.reinforcement.filter(r=>r.memberId===host.id);
const at=checked.base.rows.find(r=>r.entityId==='G1'&&r.comboId==='ULS-G'&&r.checkId==='rc-shear-z');
assert.equal(at.status,'OK');
const existing=evaluateProvidedKdsShear(checked.base.model,host,bars,[at.concurrentDemand],undefined,{clearLength:3.175});
assert.equal(existing['rc-shear-y'].reason,limited.reason);
for(const [clearLength,expected]of [[3.36,true],[3.360001,false]]){
 const direct=evaluateProvidedKdsShear(checked.base.model,host,bars,[at.concurrentDemand],undefined,{clearLength});
 assert.equal(direct['rc-shear-y'].reason===held,expected);
}
assert.ok(checked.base.rows.find(r=>r.entityId==='G1'&&r.comboId==='ULS-G'&&r.checkId==='rc-section-strength').methodReviewRequired);
const nearFace=bay(5.4);
const probe=ordinaryShearGuard(nearFace.model);
for(const [x,dir,local]of [[1.9925,1,true],[1.9926,1,false],[1.9925,0,false],[4.6,2,true]]){
 const rows=['rc-section-strength','rc-shear-y','rc-shear-z','rc-code-compliance'].map(checkId=>({
  category:'concrete',entityId:'G1',checkId,status:'OK',ratio:.32}));
 const point={a:x,type:'point',q:[0,0,0]};point.q[dir]=42;
 probe(rows,{combo:{type:'strength'},memberResults:{G1:{forceRecoveryInput:{spanLoads:[point]}}}});
 assert.equal(!!rows[0].methodReviewRequired,local);
 assert.equal(!!rows[1].methodReviewRequired,local&&dir===1);
 assert.equal(!!rows[2].methodReviewRequired,local&&dir===2);
 assert.equal(rows[3].status,local?'NOT_CHECKED':'OK');
}

// Changing both columns shortens the clear span by 25 mm. Compare the same
// row in each complete revision, respecting its actual support geometry.
const crossing=bay(3.99);
const resized=projectRequest(crossing.model,{basis:crossing.basis,strategy:'manual',
 changes:['P1','P2'].map(memberId=>({memberId,B:650,H:650}))});
const revised=verifyProject(await runProject(resized),resized);
assert.equal(selectY(revised.base).status,'OK');
assert.equal(selectY(revised.trial).reason,held);near(selectY(revised.trial).clearMm,3340);
assert.ok(revised.comparison.regressions.some(k=>JSON.parse(k).includes('rc-shear-y')));
assert.equal(revised.designTransferAllowed,false);

function screen(model,request){
 const before=stableHash(model);
 const rows=['rc-shear-y','rc-shear-z','rc-code-compliance'].map(checkId=>({
  entityId:'G1',category:'concrete',checkId,status:'OK',ratio:.32,comboId:'U'}));
 const adverse=['NG','FAILED','N_A','NOT_CHECKED'].map(status=>({...rows[0],status}));
 rows.push(...structuredClone(adverse));
 ordinaryShearGuard(model,request)(rows);
 assert.deepEqual(rows.slice(3),adverse);
 assert.equal(stableHash(model),before);
 return rows;
}
const boundaryRows=screen(bay(3.985).model);
assert.equal(boundaryRows[0].reason,held);near(boundaryRows[0].clearMm,3360);
assert.equal(boundaryRows[1].status,'OK');assert.equal(boundaryRows[2].status,'NOT_CHECKED');
assert.equal(screen(bay(3.986).model)[0].status,'OK');
const oneFace=bay(3.6).model;
oneFace.designDetails.connections.pop();
assert.equal(screen(oneFace)[0].reason,'KDS_SHEAR_CLEAR_LENGTH_REQUIRED');
assert.equal(screen(oneFace)[0].clearMm,undefined);
assert.equal(screen(oneFace)[1].status,'OK');
const split=bay(3.8).model;
const d=split.designDetails.reinforcement.find(t=>t.memberId==='G1');
split.designDetails.reinforcement.push({...d,id:'END',start:.5,anchorageEndCriticalX:1.5875});
d.end=.5;
near(screen(split)[0].clearMm,3175);
// Separate development stations alone cannot create a support-face model.
split.designDetails.connections=[];
assert.equal(screen(split)[0].clearMm,undefined);
assert.equal(screen(split,scope(3.175))[0].reason,held);
assert.equal(screen(split,scope(1.04))[1].reason,held);
assert.throws(()=>screen(split,scope(3.9)),/DESIGN_CLEAR_LENGTH/);
assert.throws(()=>screen(split,scope(null)),/DESIGN_CLEAR_LENGTH/);
assert.equal(screen(small.model,scope(3.7))[0].reason,'PROJECT_DEEP_BOUNDARY_CONFLICT');
const geom=geometryHash(frameInventory(split).members.find(v=>v.id==='G1'));
const assumptions={version:1,review:{},members:[{id:'G1',geometry:geom,clearLength:3.175}]};
split.meta.sstructuresDesignAssumptions={...assumptions,checksum:stableHash(assumptions)};
assert.equal(screen(split)[0].reason,held);
split.members[0].role='brace';
assert.equal(screen(split)[0].reason,held);
split.nodes.find(n=>n.id==='T2').x=3.1;
assert.equal(screen(split)[0].reason,'DESIGN_ASSUMPTIONS_CHANGED');
split.members.find(t=>t.id==='G1').role='brace';
assert.equal(screen(split)[0].reason,'KDS_SHEAR_CLEAR_LENGTH_REQUIRED');
console.log('project44 deep: native loads, existing cage, geometry, reactions, combination identity and gaps verified');
