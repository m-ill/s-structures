import assert from 'node:assert/strict';
import {baseRcFrame} from '../src/design/rc31/profile.js';
import {createRc31Model} from '../src/design/rc31/model.js';
import {frameHash} from '../src/design/rc31/analysis.js';
import {verifySet,verifyRows,summarizeRows} from '../src/design/rc31/review.js';
import {proposeCorrections,compareReanalysis,runRc31} from '../src/design/rc31/workflow.js';
import {rc31Book} from '../src/design/rc31/exports.js';
import {extractProductModel} from '../src/ui/indexNativePersistence.js';
import {reconstructionBook} from '../tools/p21/browser-pilot-input.mjs';
import {memberForceFromRecovery} from '../src/solver/memberForceField.js';
import {compareFrameRefinements} from '../src/solver/pdelta/refinementComparison.js';
import {checkApplicability} from '../src/design/evaluation/checkApplicability.js';
import {REQUIRED_RC_CHECKS,REQUIRED_JOINT_CHECKS,REQUIRED_FOUNDATION_CHECKS} from '../src/design/evaluation/practicalEvaluation.js';

const base=baseRcFrame(),original=extractProductModel(reconstructionBook());
// Verify every signed nodal / beam load at every physical location, not just
// the resulting base shear. Reversed wind and earthquake cases are explicit.
function actions(model,combo){
 const sums={};
 for(const l of model.loads){
  const v=(combo.factors[l.case]||0)*(l.P??l.w)*(l.dir[0]==='-'?-1:1);
  if(!v)continue;
  const key=[l.type,l.member??l.node,l.dir.slice(-1)].join('.');
  sums[key]=(sums[key]??0)+v;
 }
 return sums;
}
for(const c of original.loadCombinations){
 const a=actions(original,c),b=actions(base,base.loadCombinations.find(x=>x.id===c.id));
 assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());
 for(const k in a)assert.ok(Math.abs(a[k]-b[k])<1e-10,c.id+' '+k);
}
const m=createRc31Model(),trial={mainX:13,sideX:13,sideY:13,footingBottomSpacing:100};
for(const opt of [{},trial]){
 const book=rc31Book(opt),r=extractProductModel(JSON.stringify(book));
 assert.equal(book.version,2);assert.equal(frameHash(r),frameHash(createRc31Model(opt)));
 assert.deepEqual([r.nodes.length,r.members.length,r.designDetails.reinforcement.length,
  r.designDetails.connections.length,r.designDetails.foundations.length,r.loadCombinations.length],[24,39,39,18,6,21]);
}
assert.notEqual(frameHash(m),frameHash(createRc31Model(trial)));
assert.throws(()=>verifySet(m,{},m.loadCombinations[0]),/STALE_OR_PARTIAL/);
const controller=new AbortController();controller.abort();
await assert.rejects(runRc31({signal:controller.signal}),/CANCELLED/);
const mockRows=[];
for(const c of m.loadCombinations){
 const add=(entityId,ids)=>ids.forEach(checkId=>mockRows.push({entityId,comboId:c.id,checkId,status:'OK',...(checkApplicability(checkId,c.type)||{})}));
 for(const x of m.members)add(x.id,REQUIRED_RC_CHECKS);
 for(const j of m.designDetails.connections)add('joint:'+j.nodeId,REQUIRED_JOINT_CHECKS);
 for(const f of m.designDetails.foundations)add('foundation:'+f.nodeId,[...REQUIRED_FOUNDATION_CHECKS,'foundation-differential-settlement','foundation-plan-clearance']);
}
assert.equal(verifyRows(m,mockRows).requiredRows,17010);
assert.throws(()=>verifyRows(m,mockRows.slice(1)),/CHECK_MISSING/);
assert.throws(()=>verifyRows(m,[...mockRows,mockRows[0]]),/CHECK_INVALID/);
const first={entityId:'BX10',checkId:'rc-section-strength',status:'NG',ratio:1.3,comboId:'ULS-G2'};
const second={...first,entityId:'BY110',checkId:'rc-confinement',specialFrame:[{id:'beam-minimum-face-steel',status:'NG'}]};
const before={sourceHash:'a',comboIds:['ULS-G2'],rows:[first,second,
 {...first,entityId:'foundation:N000',checkId:'foundation-reinforcement'},
 {...first,status:'OK',ratio:.9,entityId:'C100'},
 {...first,entityId:'foundation:N001',checkId:'foundation-ground-review',status:'NOT_CHECKED',ratio:null,reason:'INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED'}]};
const next=structuredClone(before);next.sourceHash='b';
for(const r of next.rows)if(r.status==='NG')Object.assign(r,{status:'OK',ratio:.8});
const plan=proposeCorrections(before.rows);
assert.deepEqual(Object.assign({},...plan.map(r=>r.patch)),trial);
assert.ok(compareReanalysis(before,next,plan).accepted);
assert.equal(summarizeRows(next.rows).independentGround,1);
for(const mutate of [r=>r.sourceHash='a',r=>r.rows.pop(),r=>r.rows.push(r.rows[1]),r=>r.rows[0].ratio=NaN,r=>r.rows[1].comboId='ULS-G1']){
 const bad=structuredClone(next);mutate(bad);assert.throws(()=>compareReanalysis(before,bad,plan));
}
for(const mutate of [r=>r.rows[3].status='NG',r=>r.rows[0].status='N_A',r=>r.rows[0].incomplete=true,r=>r.rows[1].status='NOT_CHECKED']){
 const bad=structuredClone(next);mutate(bad);assert.equal(compareReanalysis(before,bad,plan).accepted,false);
}
const part={L:1-Number.EPSILON,version:'member-force-recovery-v1',spanLoads:[],endForces:Array(12).fill(0)};
const source={version:'member-force-recovery-v3-piecewise',L:1,pieces:[{startX:0,endX:1,input:part}]};
assert.equal(Math.abs(memberForceFromRecovery(source,1-Number.EPSILON/2).N),0);
assert.throws(()=>memberForceFromRecovery(source,1+Number.EPSILON));
const example={disp:{a:[0,0,0,0,0,0]}};
assert.equal(compareFrameRefinements(example,{disp:{a:[.001,0,0,0,0,0]}},.01,{memberNorm:true}).converged,false);
console.log('PASS RC31 signed actions, Book identities, 17010 check scope, stale evidence, correction transaction, cut boundaries');
