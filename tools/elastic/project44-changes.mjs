import assert from 'node:assert/strict';
import {stableHash} from '../../src/core/stableHash.js';
import {validateModel} from '../../src/core/validation.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {stagePracticalDesignInput} from '../../src/modeling/practicalDesignInputs.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {latestDetails} from '../../src/design/evaluation/practicalEvaluation.js';
import {evaluateProvidedMember} from '../../src/design/rc/providedMember.js';
import {evaluateProvidedKdsDetailing} from '../../src/design/rc/kdsDetailing.js';
import {footingMinimumSteel} from '../../src/design/foundation/footingMinimumSteel.js';
import {footingBarLayout} from '../../src/design/foundation/footingBarLayout.js';
import {spliceGeometry} from '../../src/design/rc/spliceGeometry.js';
import {verifiesSpatialHoopSupport} from '../../src/design/rc/fitSpatialHoopBars.js';
import {applyProjectChanges as apply,planProjectChanges as plan,projectChangeTargets as targets,
  projectFoundationTargets} from '../../src/design/project/changes.js';

const copy=structuredClone;
const {model:bay}=projectBay();
const checks=(m,key,id)=>latestDetails(m,key).find(r=>r.id===id);
const bars=(m,id)=>latestDetails(m,'reinforcement').find(d=>d.memberId===id);
const reject=(fn,code)=>assert.throws(fn,e=>e.code===code);
const pin=stableHash(bay);
function preserved(source,next) {
  assert.deepEqual(validateModel(next).errors,[]);
  const reopened=extractProductModel(JSON.stringify(createProductBook(next)));
  assert.equal(stableHash(reopened),stableHash(next));
  for(const [key,rows] of Object.entries(source.designDetails))if(Array.isArray(rows))
    assert.deepEqual(next.designDetails[key].slice(0,rows.length),rows);
  for(const key of ['loads','loadCases','loadCombinations','materials','nodes'])assert.deepEqual(source[key],next[key]);
}

const eligible=targets(bay);
assert.equal(eligible.length,8);
assert.ok(eligible.every(t=>t.eligible));
assert.equal(eligible.find(t=>t.memberId==='P1').yCount,5);
assert.equal(eligible.find(t=>t.memberId==='G1').bottomCount,2);
assert.equal(eligible.find(t=>t.memberId==='G3').barSizeEditable,false);
assert.equal(eligible.find(t=>t.memberId==='G3').sideBarSize,10);
assert.equal(projectFoundationTargets(bay).length,4);

const changes=[{memberId:'G1',topCount:3,bottomCount:3,reason:'두 면의 배근 밀도 비교'},
  ...['P1','P2'].map(memberId=>({memberId,B:650,H:650,yCount:6,zCount:6})),
  {foundationId:'F-A1',bottomSpacingB:100,bottomSpacingL:100}];
const result=apply(bay,changes),trial=result.model;
preserved(bay,trial);
assert.equal(stableHash(bay),pin);
assert.deepEqual(apply(bay,copy(changes)),result);
assert.equal(result.designTransferAllowed,false);
assert.equal(result.journal.filter(x=>x.kind==='member').length,3);
assert.equal(result.journal.filter(x=>x.kind==='anchorage').length,3);
assert.equal(result.journal.find(x=>x.memberId==='G1'&&x.kind==='member').reason,changes[0].reason);
assert.ok(result.issues.some(i=>i.code==='PROJECT_HOOP_FACE_REVIEW'));
assert.ok(result.issues.some(i=>i.code==='JOINT_LONGITUDINAL_BAR_CLEARANCE_NOT_SATISFIED'));
const beam=bars(trial,'G1'),oldBeam=bars(bay,'G1');
assert.equal(beam.bars.length,14);
assert.equal(beam.anchorageStartCriticalX,.325);
assert.equal(beam.anchorageEndCriticalX,5.4-.325);
assert.equal(beam.startExtension,oldBeam.startExtension+.325-.3125);
assert.deepEqual(beam.bars.slice(4,12),oldBeam.bars.slice(4));
assert.deepEqual(beam.crossTieBarPairs,oldBeam.crossTieBarPairs);
assert.ok(verifiesSpatialHoopSupport(beam,{B:.26,H:.84}));
assert.equal(bars(trial,'G3').anchorageStartCriticalX,.325);
assert.equal(bars(trial,'G3').anchorageEndCriticalX,bars(bay,'G3').anchorageEndCriticalX);
assert.deepEqual(bars(trial,'P3'),bars(bay,'P3'));
const column=bars(trial,'P1'),joint=checks(trial,'connections','J-T1');
assert.ok(verifiesSpatialHoopSupport(column,{B:.65,H:.65}));
assert.equal(column.bars.length,20);
assert.equal(column.crossTieBarPairs.length,8);
assert.deepEqual(joint.jointCrossTieBarPairs,column.crossTieBarPairs);
assert.equal(joint.jointCrossTiePlaneOffsets.length,8);
assert.equal(joint.jointWidth,.65);
assert.equal(joint.jointDepth,.65);
assert.equal(joint.jointPanelHeight,.84);
const footing=checks(trial,'foundations','F-A1');
assert.equal(footing.columnWidth,.65);
assert.equal(footing.columnDepth,.65);
assert.equal(footing.reinforcement.bottomB.spacing,.1);
assert.equal(footing.reinforcement.topB.spacing,.1062);
for(const axis of ['B','L']) {
  const grid=footingBarLayout(footing,'top',axis);
  for(const p of grid.positions)for(const b of column.bars) {
    const center=axis==='B'?b.z:b.y;
    const gap=Math.abs(p-footing.B/2-center)-(b.diameter+footing.reinforcement['top'+axis].diameter)/2;
    assert.ok(gap>=4*footing.aggregateMaxSize/3-1e-10);
  }
}
for(const f of latestDetails(trial,'foundations')) {
  assert.equal(f.version,2);
  assert.ok(f.differentialPeerIds.every(id=>id.endsWith('@2')));
}
const shared=trial.members.filter(m=>['P1','P2'].includes(m.id));
assert.equal(shared[0].secId,shared[1].secId);
assert.equal(trial.sections.length,bay.sections.length+1);
assert.equal(trial.members.find(m=>m.id==='P3').secId,bay.members.find(m=>m.id==='P3').secId);

const sizing=apply(bay,[{memberId:'G1',barSize:13},{memberId:'G3',sideBarSize:13}]);
preserved(bay,sizing.model);
const mixed=bars(sizing.model,'G3');
assert.deepEqual(mixed.bars.slice(0,4),bars(bay,'G3').bars.slice(0,4));
assert.ok(mixed.bars.slice(4).every(b=>b.designation==='D13'));
assert.deepEqual(mixed.crossTiePlaneOffsets,bars(bay,'G3').crossTiePlaneOffsets);
assert.ok(bars(sizing.model,'G1').bars.every(b=>b.designation==='D13'));
const undo=apply(sizing.model,[{memberId:'G1',barSize:10}]);
assert.equal(bars(undo.model,'G1').version,3);
assert.deepEqual(bars(undo.model,'G1').bars,oldBeam.bars);
const height=apply(bay,[{memberId:'G3',H:760}]);
assert.equal(bars(height.model,'P1').anchorageEndCriticalX,3.6-.38);
assert.equal(checks(height.model,'connections','J-T1').jointPanelHeight,.84);
assert.deepEqual(height.model.designDetails.connections,bay.designDetails.connections);
assert.ok(!height.journal.some(e=>e.kind==='connection'));
const grown=apply(bay,[{memberId:'P1',B:650,H:650}]);
const denser=apply(grown.model,[{memberId:'P1',yCount:6,zCount:6}]);
preserved(grown.model,denser.model);
assert.equal(bars(denser.model,'P1').version,3);
assert.deepEqual(bars(denser.model,'P1').bars,column.bars);
const unmapped=copy(bay);
unmapped.designDetails.connections.shift();
const unsupported=apply(unmapped,[{memberId:'P1',B:650,H:650}]);
assert.ok(unsupported.issues.some(e=>e.code==='PROJECT_SUPPORT_MAPPING_REVIEW'&&e.memberId==='G1'));
assert.deepEqual(bars(unsupported.model,'G1'),oldBeam);

// Partial lap on one bar. A resize retains its identity; a topology change
// without an explicit partition cannot silently assign new bars to the lap.
const lapped=copy(bay),host=bars(lapped,'G1');
host.lapRequired=true;
delete host.barStockLength;
stagePracticalDesignInput(lapped,{type:'splice-record',id:'L1',name:'시험 이음',sourceNote:'주근 참조 시험',
  version:1,memberId:'G1',reinforcementId:host.id+'@1',barIndices:['1'],start:.3,end:.6,
  offsetY:.03,offsetZ:0,spliceType:'tension-B',spliceSystem:'ordinary-no-seismic-detail'},[]);
assert.deepEqual(validateModel(lapped).errors,[]);
const moved=apply(lapped,[{memberId:'P1',B:650,H:650}]);
preserved(lapped,moved.model);
const lap=checks(moved.model,'splices','L1');
assert.equal(lap.reinforcementId,host.id+'@2');
assert.deepEqual(lap.barIndices,['1']);
assert.equal(lap.offsetY,.03);
assert.ok(moved.journal.some(j=>j.kind==='splice'));
reject(()=>apply(lapped,[changes[0]]),'SPLICE_BAR_MAPPING_STRATEGY_REQUIRED');
reject(()=>apply(lapped,[{memberId:'G1',barSize:13}]),'PROJECT_BAR_PRODUCT_MAPPING_REQUIRED');
// A bar shifted along the long face needs its host's section when the file
// reopens. Keep every original index, splice offset and previous cage intact.
{
  let current=copy(lapped);
  const l=checks(current,'splices','L1');
  l.offsetY=0;l.offsetZ=.03;
  const oldHost=copy(bars(current,'G1')),oldLap=copy(l);
  let step=0;
  for(const H of [815,790,840,815]){
    const source=current,previous=copy(source.meta.reinforcementSectionHistory??[]);
    const pin=stableHash(source);
    const changed=apply(source,[{memberId:'G1',H}]);
    assert.equal(stableHash(source),pin);
    current=changed.model;
    preserved(source,current);
    const entries=current.meta.reinforcementSectionHistory;
    assert.deepEqual(entries.slice(0,-1),previous);
    assert.equal(entries.length,++step);
    assert.deepEqual(current.designDetails.reinforcement.find(r=>r.id===oldHost.id),oldHost);
    assert.deepEqual(current.designDetails.splices[0],oldLap);
    const active=bars(current,'G1'),splice=checks(current,'splices','L1');
    assert.equal(splice.reinforcementId,oldHost.id+'@'+(step+1));
    assert.equal(splice.offsetZ,.03);
    assert.deepEqual(splice.barIndices,['1']);
    assert.deepEqual(active.crossTieBarPairs,oldHost.crossTieBarPairs);
    assert.ok(verifiesSpatialHoopSupport(active,{B:.26,H:H/1000}));
    const geometry=spliceGeometry(current,splice);
    assert.equal(geometry.status,'OK');assert.equal(geometry.H,H/1000);
    current=extractProductModel(JSON.stringify(createProductBook(current)));
  }
  const missing=copy(current);
  delete missing.meta.reinforcementSectionHistory;
  const errors=validateModel(missing).errors.map(e=>e.message);
  assert.ok(errors.includes('BAR_OUTSIDE_SECTION')&&errors.includes('SPLICE_BAR_OUTSIDE_SECTION'));
  for(const edit of [
    (m,e)=>e.push(copy(e[0])),(m,e)=>e[0].memberId='G2',
    (m,e)=>e[0].secId='RC31-C@1',(m,e)=>e[0].secId='RC31-X',
    (m,e)=>e[0].reinforcementId=oldHost.id+'@5',(m,e)=>e[0].checksum='stale',
    m=>m.sections.find(s=>s.id==='RC31-X').params.H+=30,
    m=>m.designDetails.reinforcement.find(r=>r.id===oldHost.id).bars[0].y+=.001
  ]){
    const bad=copy(current);
    edit(bad,bad.meta.reinforcementSectionHistory);
    assert.ok(validateModel(bad).errors.some(e=>e.message==='REINFORCEMENT_SECTION_HISTORY_INVALID'));
    reject(()=>apply(bad,[{memberId:'G1',H:790}]),'PROJECT_INVALID_MODEL');
  }
  const out=copy(current);bars(out,'G1').bars=copy(oldHost.bars);
  assert.ok(validateModel(out).errors.some(e=>e.message==='BAR_OUTSIDE_SECTION'));
  const stale=copy(current);checks(stale,'splices','L1').reinforcementId=oldHost.id+'@1';
  assert.ok(validateModel(stale).errors.some(e=>e.message==='SPLICE_REINFORCEMENT_VERSION_STALE'));
}
// Keep the main and side products of a heterogeneous cage independent.
const narrower=apply(bay,[{memberId:'G3',H:675}]).model;
preserved(bay,narrower);
const catalog=m=>bars(m,'G3').bars.map(b=>[b.designation,b.area,b.diameter]);
assert.deepEqual(catalog(narrower),catalog(bay));
assert.ok(verifiesSpatialHoopSupport(bars(narrower,'G3'),{B:.26,H:.675}));
const smaller=apply(bay,[{memberId:'P1',B:600,H:600}]);
preserved(bay,smaller.model);
assert.equal(bars(smaller.model,'P1').version,2);
assert.ok(smaller.issues.some(e=>e.code==='PROJECT_JOINT_ANCHORAGE_REVIEW'));
const zones=copy(bay),first=bars(zones,'G1');
first.end=.5;
zones.designDetails.reinforcement.push({...copy(first),id:'RG1-B',start:.5,end:1});
const split=apply(zones,[{memberId:'G1',bottomCount:3}]);
preserved(zones,split.model);
assert.deepEqual(latestDetails(split.model,'reinforcement').filter(r=>r.memberId==='G1')
  .map(r=>[r.start,r.end,r.version,r.bars.length]),[[0,.5,2,13],[.5,1,2,13]]);
assert.deepEqual(split.issues.filter(i=>i.code==='PROJECT_HOOP_FACE_REVIEW'),[]);

for(const [key,id,code] of [['reinforcement','R-G1','DETAIL_LOCKED'],['connections','J-T1','DETAIL_LOCKED'],
  ['foundations','F-A1','DETAIL_LOCKED'],['foundations','F-A4','DIFFERENTIAL_DEPENDENT_LOCKED']]) {
  const blocked=copy(bay);
  checks(blocked,key,id).locked=true;
  const before=stableHash(blocked);
  reject(()=>apply(blocked,[{memberId:'P1',B:650,H:650}]),code);
  assert.equal(stableHash(blocked),before);
}
const blank=copy(bay);
delete blank.designDetails;
assert.ok(targets(blank).every(x=>!x.eligible&&x.reason==='PROJECT_EXISTING_REINFORCEMENT_REQUIRED'));
reject(()=>apply(blank,[changes[0]]),'PROJECT_EXISTING_REINFORCEMENT_REQUIRED');
assert.deepEqual(plan(blank,{rows:[]}).issues.map(r=>r.code),
  ['PROJECT_CHECK_ROWS_REQUIRED','PROJECT_EXISTING_REINFORCEMENT_REQUIRED']);
reject(()=>apply(bay,[{memberId:'G1',topCount:2}]),'PROJECT_NO_CHANGE');
reject(()=>apply(bay,[{memberId:'G1',bottomCount:2.5}]),'PROJECT_FACE_COUNT_INVALID');
reject(()=>apply(bay,[{memberId:'G1',yCount:3}]),'PROJECT_MEMBER_EDIT_FIELDS');
reject(()=>apply(bay,[{memberId:'G3',barSize:16}]),'PROJECT_BAR_PRODUCT_MAPPING_REQUIRED');
reject(()=>apply(bay,[{memberId:'P1',B:Infinity}]),'SECTION_CANDIDATE_DIMENSIONS_INVALID');
reject(()=>apply(bay,[{foundationId:'F-A1',bottomSpacingL:0}]),'PROJECT_FOOTING_PITCH_REQUIRED');
reject(()=>apply(bay,[changes[0],changes[0]]),'PROJECT_EDIT_DUPLICATE');
reject(()=>apply(bay,[{memberId:'NO-ID',B:500}]),'PROJECT_MEMBER_UNKNOWN');
reject(()=>apply(bay,[{memberId:'G1',foundationId:'F-A1'}]),'PROJECT_EDIT_TARGET_REQUIRED');
assert.equal(stableHash(bay),pin);

// Controlled action tests use the existing design evaluators; these forces
// exercise candidate ordering only. The project workflow independently
// solves both models and controls the final comparison.
function evidence(model,id,N,Mz) {
  const member=model.members.find(m=>m.id===id);
  const details=latestDetails(model,'reinforcement').filter(r=>r.memberId===id);
  return model.loadCombinations.filter(c=>c.type==='strength').flatMap((combo,i)=>{
    const demand=[{memberId:id,comboId:combo.id,x:1,side:'point',N,Vy:0,Vz:0,T:0,My:0,
      Mz:i%2?-Mz:Mz,signConvention:'solver-native'}];
    const controls={...evaluateProvidedMember(model,member,details,demand),
      ...evaluateProvidedKdsDetailing(model,member,details,demand)};
    return Object.entries(controls).map(([checkId,r])=>({entityId:id,checkId,comboId:combo.id,...r}));
  });
}
function footingChecks(model) {
  const f=checks(model,'foundations','F-A1');
  const axisChecks=['B','L'].map(axis=>{
    const layout=footingBarLayout(f,'bottom',axis);
    return {...footingMinimumSteel({area:layout.area,spacing:layout.maximumSpacing,width:f.B,
      fy:400,thickness:f.thickness}),face:'bottom',axis};
  });
  return model.loadCombinations.filter(c=>c.type==='strength').map(c=>({entityId:'foundation:'+f.nodeId,
    comboId:c.id,checkId:'foundation-reinforcement',status:axisChecks.some(a=>a.status==='NG')?'NG':'OK',axisChecks}));
}
const rows=[...evidence(bay,'G1',0,75),...evidence(bay,'P1',-8250,100),...footingChecks(bay)];
const proof=stableHash(rows);
const proposal=plan(bay,{rows});
assert.equal(stableHash(rows),proof);
assert.deepEqual(proposal.issues,[]);
assert.equal(proposal.requiresReanalysis,true);
assert.equal(proposal.designTransferAllowed,false);
assert.equal(proposal.changes.find(c=>c.memberId==='G1').barSize,13);
const pc=proposal.changes.find(c=>c.memberId==='P1');
assert.ok(pc.B>625&&pc.H>625&&pc.barSize>19);
assert.equal(proposal.changes.find(c=>c.foundationId==='F-A1').bottomSpacingL,100);
assert.ok(proposal.comparisons.every(r=>r.tried>0&&r.after.every(c=>c.status==='OK')));
const proposed=apply(bay,proposal.changes);
preserved(bay,proposed.model);
assert.equal(stableHash(bay),pin);
const subset=plan(bay,{rows},{memberIds:['G1']});
assert.deepEqual(subset.changes,proposal.changes.filter(c=>c.memberId==='G1'));
const cheaperRows=evidence(proposed.model,'P1',-1200,25);
const economy=plan(proposed.model,{rows:cheaperRows},
  {memberIds:['P1'],objective:'economy',prices:{concrete:100,rebar:1}});
assert.ok(economy.changes.length);
assert.ok(economy.comparisons[0].quantity.rebarKg<economy.comparisons[0].basis.rebarKg);
assert.equal(economy.basis,'specified-unit-prices');
assert.ok(economy.comparisons[0].quantity.concreteM3<economy.comparisons[0].basis.concreteM3);
preserved(proposed.model,apply(proposed.model,economy.changes).model);
const fixed=plan(proposed.model,{rows:cheaperRows},{memberIds:['P1'],objective:'economy',lockSections:true});
assert.ok(fixed.changes.length&&fixed.changes.every(c=>c.B===undefined&&c.H===undefined));
reject(()=>plan(bay,{rows},{prices:{concrete:20,rebar:NaN}}),'PROJECT_PRICE_INPUT_REQUIRED');
reject(()=>plan(bay,{rows},{memberIds:['not-a-member']}),'PROJECT_MEMBER_SET_INVALID');
reject(()=>plan(bay,{rows:[...rows,rows[0]]}),'PROJECT_CHANGE_DUPLICATE_EVIDENCE');
reject(()=>plan(bay,{rows:[{...rows[0],comboId:'missing'}]}),'PROJECT_CHANGE_EVIDENCE_SCOPE');
for(const [expected,edit] of [
  ['PROJECT_STRENGTH_COVERAGE_REQUIRED',r=>r.shift()],
  ['PROJECT_CURRENT_SECTION_DEMAND_REQUIRED',r=>r[0].detailVersion++],
  ['PROJECT_CURRENT_SECTION_DEMAND_REQUIRED',r=>r[0].concurrentDemand.memberId='G2'],
  ['PROJECT_CURRENT_SECTION_DEMAND_REQUIRED',r=>r[0].concurrentDemand.comboId='D-ONLY'],
  ['PROJECT_CURRENT_SECTION_DEMAND_REQUIRED',r=>r[0].concurrentDemand.x=200],
  ['PROJECT_CURRENT_SECTION_DEMAND_REQUIRED',r=>r[0].concurrentDemand.side='opposite'],
  ['PROJECT_SECTION_RESULT_STALE',r=>r.filter(x=>x.entityId==='G1'&&x.checkId==='rc-section-strength')
      .forEach(x=>x.ratio+=.1)]
]) {
  const stale=copy(rows);
  edit(stale);
  const failure=plan(bay,{rows:stale},{memberIds:['G1']});
  assert.deepEqual(failure.changes,[]);
  assert.equal(failure.issues[0].code,expected);
}

// All physical member IDs change. Use the same connected columns and
// through-beam pair without any name-based classification.
const tower=createRc31Model(),renamed=copy(tower);
const map=new Map(renamed.members.map((m,i)=>[m.id,'M-'+(101+i)]));
for(const m of renamed.members)m.id=map.get(m.id);
for(const load of renamed.loads)if(load.member)load.member=map.get(load.member);
for(const d of renamed.designDetails.reinforcement)d.memberId=map.get(d.memberId);
for(const j of renamed.designDetails.connections){
  j.memberIds=j.memberIds.map(id=>map.get(id));
  j.columnMemberId=map.get(j.columnMemberId);
}
for(const f of renamed.designDetails.foundations)f.columnMemberId=map.get(f.columnMemberId);
assert.deepEqual(validateModel(renamed).errors,[]);
assert.equal(targets(renamed).filter(t=>t.eligible).length,39);
const columns=['C100','C200','C300'].map(k=>({memberId:map.get(k),B:650,H:650}));
const linked=apply(renamed,[...columns,{memberId:map.get('BX10'),barSize:13}]);
preserved(renamed,linked.model);
assert.equal(linked.journal.filter(r=>r.kind==='connection').length,3);
assert.equal(linked.journal.filter(r=>r.kind==='foundation').length,6);
assert.ok(!linked.issues.some(i=>i.code==='PROJECT_THROUGH_BARS_REVIEW'));
assert.ok(apply(renamed,[columns[0]]).issues.some(i=>i.code==='PROJECT_THROUGH_BARS_REVIEW'));
const pair=['BY100','BY101'].map(id=>map.get(id)),demand=evidence(renamed,pair[0],0,180);
const detached=plan(renamed,{rows:demand},{memberIds:[pair[0]]});
assert.deepEqual(detached.changes,[]);
assert.equal(detached.issues[0].code,'PROJECT_CONTINUOUS_GROUP_SELECTION_REQUIRED');
assert.ok(apply(renamed,[{memberId:pair[0],sideBarSize:13}]).issues.some(i=>i.code==='PROJECT_THROUGH_BARS_REVIEW'));
console.log('Project revisions checked: 39 renamed members, face counts, products, joints, footing grids, regions, splices, atomic rejection and stale demand guards.');
