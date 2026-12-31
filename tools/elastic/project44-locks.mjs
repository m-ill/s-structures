import assert from 'node:assert/strict';
import {stableHash} from '../../src/core/stableHash.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {designExample} from '../../src/ui/design/examples.js';
import {runDesign} from '../../src/design/engine/index.js';
import {latestDetails} from '../../src/design/evaluation/practicalEvaluation.js';
import {evaluateProvidedMember} from '../../src/design/rc/providedMember.js';
import {evaluateProvidedKdsDetailing} from '../../src/design/rc/kdsDetailing.js';
import {projectChangeTargets,applyProjectChanges} from '../../src/design/project/changes.js';
import {applyProjectWithLocks as apply,planProjectWithLocks as plan,
 verifyLegacyLocks,verifySeedLocks} from '../../src/design/project/legacyLocks.js';
import {runProject,verifyProject} from '../../src/design/project/workflow.js';
import {projectBook,readProject} from '../../src/ui/project/files.js';
import {nextDraft} from '../../src/ui/project/form.js';

const {model}=projectBay({coefficient:0}),original=stableHash(model);
const locked=(memberId,field)=>e=>e.code==='PROJECT_MEMBER_LOCKED'&&e.detail.memberId===memberId&&e.detail.field===field;
const policy=(id,...locks)=>({members:[{id,...(locks.length?{locks}:{locked:true})}]});
const edit=(id,changes,input)=>apply(model,[{memberId:id,...changes}],input).model;
for(const [id,field,change] of [
 ['P1','b',{B:650}],['P1','h',{H:650}],['P1','top',{yCount:6}],['P1','bottom',{yCount:6}],
 ['P1','side',{zCount:6}],['G1','top',{topCount:3}],['G1','bottom',{bottomCount:3}],
 ['G1','diameter',{barSize:13}],['G1','diameter',{sideBarSize:13}]]){
 const rule=policy(id,field);
 assert.throws(()=>edit(id,change,rule),locked(id,field));
 const altered=applyProjectChanges(model,[{memberId:id,...change}]);
 assert.throws(()=>verifyLegacyLocks(model,altered.model,rule),locked(id,field));
}
assert.throws(()=>edit('P1',{H:650},policy('P1')),locked('P1','locked'));
assert.throws(()=>edit('P1',{H:650},policy('P1','sectionId')),{code:'DESIGN_LOCK_INVALID'});
assert.throws(()=>edit('P1',{H:650},policy('unknown')),{code:'DESIGN_UNKNOWN_MEMBER'});
const group={members:[{id:'P1',group:'A',locks:['b']},{id:'P2',group:'A'}]};
assert.throws(()=>edit('P2',{B:650},group),locked('P2','b'));
edit('P2',{B:650},policy('P1'));
edit('P1',{B:625,H:650},policy('P1','b','spacing','cover','tie'));
edit('P1',{yCount:6},policy('P1','side','diameter'));
edit('G1',{topCount:3},policy('G1','bottom','diameter'));
// Changing the column can move an adjacent beam's anchor. A full lock
// protects the detail. A product-only lock permits that geometric update.
assert.throws(()=>edit('P1',{B:650,H:650},policy('G1')),locked('G1','locked'));
edit('P1',{B:650,H:650},policy('G1','diameter'));

const history=edit('P1',{B:600,H:600},policy('P2'));
const historyHash=stableHash(history);
assert.throws(()=>apply(history,[{memberId:'P1',B:625}],policy('P1','b')),locked('P1','b'));
const steel=designExample('torsion').model;
const changed=structuredClone(steel);changed.members[0].secId=steel.members[1].secId;
assert.throws(()=>verifyLegacyLocks(steel,changed,policy('BOX','sectionId')),locked('BOX','sectionId'));
assert.throws(()=>verifyLegacyLocks(steel,changed,policy('BOX','b')),{code:'DESIGN_LOCK_INVALID'});

// Two identical beams share their section but have independent design rules.
const rows=['G1','G2'].flatMap(id=>{
 const m=model.members.find(m=>m.id===id),comboId='ULS-G';
 const d=latestDetails(model,'reinforcement').filter(r=>r.memberId===id);
 const demand=[{memberId:id,comboId,x:1,side:'point',N:0,Vy:0,Vz:0,T:0,My:0,Mz:75,signConvention:'solver-native'}];
 const controls={...evaluateProvidedMember(model,m,d,demand),...evaluateProvidedKdsDetailing(model,m,d,demand)};
 return Object.entries(controls).map(([checkId,r])=>({entityId:id,checkId,comboId,...r}));
});
const search=(rule,options={})=>plan(model,{rows},options,rule);
// A planning-only lock must not mutate an archived P1 cage in a later study.
const independent=edit('P3',{B:600,H:600},policy('P4'));
const afterHistory=plan(independent,{rows:rows.filter(r=>r.entityId==='G1')},{memberIds:['G1']},policy('P3'));
assert.deepEqual(afterHistory.changes.map(c=>c.memberId),['G1']);
assert.equal(stableHash(history),historyHash);
assert.deepEqual(search().changes.map(c=>c.memberId),['G1','G2']);
for(const rule of [policy('G1'),policy('G1','diameter')]){
 const result=search(rule,{memberIds:['G1','G2'],lockSections:true,maxChanges:1});
 assert.deepEqual(result.changes.map(c=>c.memberId),['G2']);
 assert.deepEqual(result.comparisons.flatMap(r=>r.memberIds),['G2']);
 assert.deepEqual(result.issues,[]);
 assert.deepEqual(result.excludedLocks,['G1']);
 const skipped=search(rule,{memberIds:['G1']});
 assert.equal(skipped.changes.length,0);
 assert.equal(skipped.issues[0].code,'PROJECT_MEMBER_LOCKED');
 const out=apply(model,result.changes,rule);
 verifyLegacyLocks(model,out.model,rule);
 assert.ok(projectChangeTargets(out.model).find(t=>t.memberId==='G1').eligible);
}
assert.equal(stableHash(model),original);

// Legacy seed optimisation must honour the input. Verify its actual rows,
// then ensure those same constraints survive a project copy and new draft.
for(const rule of [policy('C1'),policy('C1','b')]){
 const input={...designExample('column'),...rule};
 const legacy=runDesign(input);
 verifySeedLocks(legacy,input);
 const corrupted={...legacy,after:structuredClone(legacy.after)};
 corrupted.after.rows[0].spec.b++;
 assert.throws(()=>verifySeedLocks(corrupted,input),locked('C1','b'));
 const {request}=readProject(input);request.strategy='seed';
 const result=verifyProject(await runProject(request),request);
 const t=projectChangeTargets(result.trial.model).find(t=>t.memberId==='C1');
 const {b,h}=legacy.after.rows[0].spec;
 assert.equal(t.B,b);assert.equal(t.H,h);assert.equal(t.B,400);
 assert.equal(t.H,rule.members[0].locked?400:300);
 const book=readProject(JSON.stringify(projectBook(request,result,'trial')));
 const next=nextDraft(book,{request,result},'trial').request;
 assert.deepEqual(next.seedRequest.members,input.members);
 next.strategy='manual';next.changes=[{memberId:'C1',B:450}];
 await assert.rejects(()=>runProject(next),locked('C1',rule.members[0].locked?'locked':'b'));
}
console.log('Legacy full and partial locks verified for manual edits, linked details, planning, seed and reopening.');