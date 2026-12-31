import assert from 'node:assert/strict';
import {projectBay} from '../../src/examples/projectBay.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {projectTrace,focusFromRow,projectPath} from '../../src/design/project/inspect.js';
import {verifyScope} from '../../src/design/project/scope.js';
import {projectImpacts,momentConcerns,momentChanges} from '../../src/design/project/impacts.js';
import {materialUse} from '../../src/report/danb/projectConditions.js';
import {projectReport} from '../../src/report/danb/projectReport.js';

const {model,basis}=projectBay({planar:true,coefficient:0});
const point=model.nodes.find(n=>n.id==='T1');
Object.assign(point,{support:'custom',fix:[false,true,false,false,false,false]});
const foot=model.designDetails.foundations.find(f=>f.nodeId==='A1');
Object.assign(foot,{footprintLimitB:1,footprintLimitL:1,footprintLimitReference:'1 m each side, test parcel'});
const changes=[{memberId:'P1',B:650,H:650},{memberId:'P2',B:650,H:650},{memberId:'G1',H:870,barSize:13}]
 .map(c=>({...c,reason:'joint path test'}));
const req=projectRequest(model,{basis,changes,strategy:'manual'});
const result=verifyProject(await runProject(req),req);
const {base,trial}=result;
for(const v of [base,trial]){
 const f=v.rows.filter(r=>r.checkId==='foundation-footprint-fit');
 assert.equal(f.length,3);
 assert.ok(f.every(r=>r.status==='NG'&&r.ratio===3.15));
 assert.throws(()=>verifyScope(v.model,v.rows.filter(r=>r!==f[0])),{code:'PROJECT_CHECK_MISSING'});
 const comboId='ULS-G';
 const first={entityId:'G1',comboId,category:'concrete',x:0};
 for(const i of [1,2]){
  const node='T'+i,expected='A'+i;
  const row=v.rows.find(r=>r.entityId==='joint:'+node&&r.comboId===comboId);
  const focus=focusFromRow(v.model,row);
  assert.equal(focus.memberId,'G1');
  const trace=projectTrace(v,focus);
  assert.equal(trace.path.base,expected);
  assert.equal(trace.footing.nodeId,expected);
  assert.ok(trace.footing.reaction[2]>0);
  assert.equal(trace.path.steps[0].memberId,'P'+i);
  const column=v.model.members.find(m=>m.id==='P'+i);
  assert.equal(projectPath(v.model,column.id,column.n1===node?'i':'j').base,expected);
  const ends=['T1','T2'].map(id=>v.model.nodes.find(n=>n.id===id));
  const length=Math.abs(ends[1].x-ends[0].x);
  const beam=focusFromRow(v.model,{...first,x:i===1?0:length});
  assert.equal(beam.end,i===1?'i':'j');
  assert.equal(projectTrace(v,beam).footing.nodeId,expected);
 }
 const horizontal=projectPath(v.model,'G1','i','T1');
 assert.equal(horizontal.base,'T1');
 assert.equal(horizontal.supports[0],'A1');
 assert.ok(horizontal.supports.includes('T1'));
}
const linked=projectImpacts(result).filter(t=>t.entityId.startsWith('joint:')&&t.change==='review');
assert.ok(linked.length);
assert.ok(linked.every(t=>t.action==='linked'));
const uses=materialUse(trial.model);
assert.equal(uses.find(t=>t.role==='기초').id,'concrete@1');
assert.equal(uses.find(t=>t.role==='기초 철근').grade,'SD400');
assert.equal(uses.find(t=>t.role==='접합부 보강근').grade,'SD500');
assert.deepEqual(uses.find(t=>t.role==='접합부').refs.sort(),['J-T1 v2','J-T2 v2']);
const html=projectReport(result,{selection:'trial'}).pages.join('');
for(const text of ['fck 24.0','fck 36.0','SD500@1','SD400@1','기초 외곽'])assert.ok(html.includes(text),text);

const row=(axis,n,zero,ratio)=>({checkId:'rc-stability',status:'NG',category:'concrete',entityId:'C',comboId:'E',ratio:null,
 moments:[{axis,exceedanceCount:n,zeroReferenceExceedance:zero,maximumFiniteRatio:ratio}]});
const a=row('My',1,false,.93),b=row('My',3,true,1.8);
assert.deepEqual(momentConcerns(b,a),[]);
assert.deepEqual(momentConcerns(a,a),[]);
assert.deepEqual(momentConcerns(a,row('My',1,false,.95)),[]);
assert.deepEqual(momentConcerns(a,b),[{axis:'My',before:{count:1,zero:false,finite:.93},
 after:{count:3,zero:true,finite:1.8},addedZero:true,morePoints:true,finiteRise:true}]);
assert.equal(momentConcerns(b,row('Mz',1,true,.7))[0].axis,'Mz');
assert.equal(momentChanges({rows:[a]},{rows:[b]})[0].axes.length,1);
console.log('Verified physical support paths, joint links, material roles, axis changes and footprint completeness.',linked.length);
