import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {runProject,verifyProject} from '../../src/design/project/workflow.js';
import {pinnedStudy} from '../../src/design/garage/pinStudy.js';

const request=garageExample(),g=request.garage;
const result=await runProject(request),v=result.base;
const beam=v.members.find(m=>m.material==='PC'&&m.kind==='beam');
const s={id:'span',detail:beam.detail,level:beam.level,material:'PC',memberIds:[beam.id]};
assert.equal(pinnedStudy(g,v,[s]),undefined);
const input={...g,pinnedStudy:{studies:[s.id],source:'synthetic support case'}};
const initial=JSON.stringify(input);
const check=pinnedStudy(input,v,[s]);
assert.equal(check.status,'REVIEW',check.holds.join(' / '));
assert.equal(check.adopted,false);
assert.equal(check.designTransferAllowed,false);
assert.equal(check.revision,v.id);
assert.equal(check.rows.length,1);
assert.equal(check.groups[0].count,1);
const [a]=check.rows;
assert.equal(a.id,beam.id);
assert.equal(a.before.negativeKNm,beam.actions.negativeKNm);
// This example carries wet concrete with the early-stage pins, so
// the completed combination can still be sagging at the column face.
assert.ok(a.before.positiveKNm>1);
assert.ok(a.after.negativeKNm<1e-8);
assert.ok(a.after.positiveKNm>a.before.positiveKNm);
assert.ok(check.residual<1e-9);
assert.ok(check.compared>0);
assert.deepEqual(a.totals,beam.actions.totals);
assert.equal(JSON.stringify(input),initial);
assert.equal(verifyProject(result,request),result);
for(const patch of [{memberIds:[]},{memberIds:[beam.id,beam.id]},{memberIds:['no-such-member']},
    {detail:'other'},{level:'other'},{excluded:{action:1}}]){
  const held=pinnedStudy(input,v,[{...s,...patch}]);
  assert.equal(held.status,'NOT_CHECKED');
  assert.deepEqual(held.rows,[]);
  assert.ok(held.holds.length);
}
await assert.rejects(()=>runProject({...request,garage:input}),/회전 해제/);
console.log('PASS alternate support analysis, redistribution, force recovery and isolation');
