import assert from 'node:assert/strict';
import {projectBay} from '../../src/examples/projectBay.js';
import {projectRequest,runProject,verifyProject,defaultSelection,sameLoadBasis} from '../../src/design/project/workflow.js';
import {readProject,projectBook} from '../../src/ui/project/files.js';
import {editState,editTarget,changeEditor} from '../../src/ui/project/inputs.js';
import {applyProjectChanges} from '../../src/design/project/changes.js';
import {demoRequest} from '../../src/ui/design/project.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {rebuildProjectLoads} from '../../src/design/project/loads.js';
import {compareChecks} from '../../src/design/project/scope.js';
import {projectPath,focusMember} from '../../src/design/project/inspect.js';

// Synthetic wide bay. Increasing the beam depth first introduces a joint
// problem. A second, fully solved search is limited to the existing sections.
const wide=projectBay({span:8.2,depth:8.3,dead:6.5,live:3.25,coefficient:0});
const request=projectRequest(wide.model,{strategy:'repair',basis:wide.basis});
const order=[];
const r=verifyProject(await runProject(request,{onProgress:p=>{
 if(p.stage==='analysis')order.push(p.pass);
}}),request);
assert.deepEqual(order,['base','trial','retry'].flatMap(k=>[k,k,k]));
const [first,second]=r.search.attempts;
assert.ok(first.regressions>0&&!first.selected);
assert.equal(first.concerns.reduce((n,c)=>n+c.count,0),first.regressions);
assert.ok(first.concerns.some(x=>x.checkId.startsWith('joint-')&&x.example.entityId.startsWith('joint:')));
assert.deepEqual(second.concerns,[]);
assert.ok(second.selected&&second.id===r.trial.id&&second.regressions===0);
assert.equal(r.comparison.regressions.length,0);
assert.equal(r.comparison.sections.length,0);
assert.ok(r.trial.summary.counts.NG>0&&r.trial.summary.counts.NG<r.base.summary.counts.NG);
assert.ok(r.trial.summary.pending>0);
assert.equal(defaultSelection(r),'base');
assert.equal(r.decision,'PARTIAL_IMPROVEMENT');
assert.ok(r.search.comparisons.some(q=>q.rejectedReasons.includes('PROJECT_JOINT_ANCHORAGE_REVIEW')));
assert.match(projectReport(r,{selection:'trial'}).pages.join(''),/첫 후보와 단면 유지 대안/);
const out=structuredClone(r);out.search.attempts[0].selected=true;
assert.throws(()=>verifyProject(out,request),/PROJECT_FEEDBACK_LINK/);
const {model,basis}=projectBay({planar:true,span:5,coefficient:0});
{
const edits=editState(model),item=edits.targets.findIndex(t=>t.memberId==='G1');
const selectBar=(key,value)=>editTarget(edits,{dataset:{item,key},value,classList:{toggle(){}}});
const diameter=edits.targets[item].barSize;
selectBar('barSize',13);
assert.deepEqual(edits.edited[item],{memberId:'G1',barSize:13,sideBarSize:10});
selectBar('sideBarSize',16);
selectBar('sideBarSize',10);
assert.equal(edits.edited[item].sideBarSize,10);
const cage=applyProjectChanges(model,[edits.edited[item]]).journal.find(c=>c.memberId==='G1'&&c.kind==='member');
assert.equal(cage.after.sideBarSize,10);
assert.equal(cage.after.barSize,13);
selectBar('barSize',diameter);
assert.equal(edits.edited[item],null);
const imported=editState(model,[{memberId:'G1',barSize:13}]);
const selectHTML=changeEditor(imported).split('aria-label="G1 sideBarSize"')[1].split('</select>')[0];
assert.ok(selectHTML.includes('value="13" selected'));
assert.deepEqual(imported.edited.filter(Boolean),[{memberId:'G1',barSize:13}]);
}
const source=applyProjectChanges(model,[{memberId:'G1',barSize:13,sideBarSize:10}]).model;
const back=applyProjectChanges(source,[{memberId:'G1',barSize:10,sideBarSize:10}]).model;
const bars=m=>m.designDetails.reinforcement.filter(r=>r.memberId==='G1').at(-1).bars;
assert.deepEqual(bars(back),bars(model));
// Economical beam sections can still violate confinement after solving.
// Check the linked combination reactions, not just member costs, and never
// substitute that revision for the original. A feasible fixed-section retry
// remains a separate fully solved alternative.
{
 const request=m=>projectRequest(m,{strategy:'economy',basis,options:{memberIds:['G1']}});
 const small=request(model),held=verifyProject(await runProject(small),small);
 assert.deepEqual(held.comparison.sections,['G1']);
 assert.equal(held.comparison.loadsChanged,true);
 assert.deepEqual(held.comparison.reactionsChanged,model.loadCombinations.map(c=>c.id));
 assert.ok(held.comparison.regressions.some(id=>id.includes('rc-confinement')));
 assert.equal(held.decision,'HOLD_REGRESSION');
 assert.equal(defaultSelection(held),'base');
 const reduced=readProject(projectBook(small,held,'trial'));
 assert.equal(reduced.replay.digest,held.digest);
 assert.equal(verifyProject(await runProject(reduced.request),reduced.request).digest,held.digest);
 const over=applyProjectChanges(model,[{memberId:'G1',barSize:13}]).model;
 const large=request(over),alternative=verifyProject(await runProject(large),large);
 const [first,second]=alternative.search.attempts;
 assert.ok(!first.selected&&first.regressions>0&&second.selected&&second.regressions===0);
 assert.equal(alternative.comparison.sections.length,0);
 assert.equal(alternative.comparison.loadsChanged,false);
 assert.equal(alternative.designTransferAllowed,false);
}
const changes=[{foundationId:'F-A1',bottomSpacingB:100}];
const manual=projectRequest(model,{strategy:'manual',basis,changes});
const trial=await runProject(manual);
assert.equal(trial.comparison.reactionsChanged.length,0);
assert.equal(trial.comparison.loadsChanged,false);
assert.equal(trial.trial.model.designDetails.foundations.length>model.designDetails.foundations.length,true);
const lowered=structuredClone(manual);
lowered.model.analysisCases.find(c=>c.settings.comboId==='ULS-G').settings.pDeltaMethod='direct';
const mismatch=verifyProject(await runProject(lowered),lowered);
assert.ok(mismatch.base.issues.some(i=>i.code==='CASE_METHOD_DIFFERS_FROM_STATIC_MODEL'&&i.comboId==='ULS-G'));
assert.equal(mismatch.decision,'HOLD_INPUT');
const cut=structuredClone(manual);
cut.model.loadCombinations.find(c=>c.type==='strength').factors.D=0;
const missing=verifyProject(await runProject(cut),cut);
assert.ok(missing.trial.issues.some(i=>i.code==='PROJECT_GRAVITY_COMBO_REQUIRED'));
assert.equal(missing.decision,'HOLD_INPUT');
assert.equal(defaultSelection(missing),'base');
const justification=structuredClone(basis);justification.reference='Updated note only';
assert.ok(sameLoadBasis(basis,justification));
const revised=structuredClone(basis);revised.floors[0].variable=1;
const edit=projectRequest(model,{basis:revised,sourceBasis:basis});
const edited=await runProject(edit);
assert.ok(edited.trial&&edited.comparison.loadsChanged);
assert.ok(['LOAD_REVIEW','HOLD_REGRESSION'].includes(edited.decision));
assert.equal(defaultSelection(edited),'base');
const reevaluate=projectRequest(model,{basis:justification,sourceBasis:basis});
const note=await runProject(reevaluate);
assert.equal(note.trial,null);
assert.equal(note.base.ledger.reference,justification.reference);
const controller=new AbortController();
await assert.rejects(runProject(manual,{signal:controller.signal,onProgress:()=>controller.abort()}),e=>e.name==='AbortError');
const external=rebuildProjectLoads(model,model,basis).model;
const ext=projectRequest(external,{strategy:'manual',changes:[{memberId:'P1',B:650,H:650}],
 basis:{mode:'external',reference:'Existing model only'}});
const extRun=verifyProject(await runProject(ext),ext);
assert.ok(extRun.trial.issues.some(e=>e.code==='SELF_WEIGHT_REVIEW_REQUIRED'));
assert.equal(defaultSelection(extRun),'base');
const blank=readProject(demoRequest()).request;
blank.strategy='seed';
const seed=verifyProject(await runProject(blank),blank);
assert.ok(seed.trial?.model.designDetails.reinforcement.length);
assert.ok(seed.trial.summary.pending>0);
assert.equal(seed.designTransferAllowed,false);
assert.ok(seed.issues.some(i=>i.code==='SEED_DETAIL_REVIEW'));
const copied=readProject(projectBook(blank,seed,'trial'));
assert.equal(copied.replay.digest,seed.digest);
await assert.rejects(()=>runProject(projectRequest(seed.trial.model,{strategy:'seed'})),/PROJECT_EXISTING_DETAILS_PROTECTED/);
const simple={model:{members:[{id:'C',n1:'b',n2:'a'}],nodes:[{id:'a',z:1,support:'fixed'},{id:'b',z:1}]},
 rows:[],traces:[{id:'1'}]};
assert.equal(focusMember(simple).end,'j');
assert.equal(projectPath(simple.model,'C','i').base,null);
const item={comboId:'A',entityId:'M',category:'concrete',checkId:'rc-section-strength',status:'OK',ratio:.5};
for(const status of ['FAILED','WARN','NOT_CHECKED','NG','N_A'])
 assert.equal(compareChecks([item],[{...item,status}]).regressions.length,1);
console.log('Alternative search, missing load purposes, empty cage, external weight and feedback guards checked.');
