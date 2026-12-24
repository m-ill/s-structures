import assert from 'node:assert/strict';
import {createRc31Model} from '../src/design/rc31/model.js';
import {linearSolver} from '../src/design/rc31/linearSolver.js';
import {response,responseLevels} from '../src/design/rc31/frameResponse.js';
import {verifySet} from '../src/design/rc31/review.js';
import {extraCombinations,screenFirstOrder} from '../src/design/rc31/shortFrameScreen.js';
import {compareFirstOrder,requireLiveStudy} from '../src/design/rc31/linearWorkflow.js';
import {auditDirectReferences} from '../src/design/rc31/linearActions.js';
import {openItems,storyCsv} from '../src/design/rc31/openItems.js';
import {shortFrameProof} from '../src/design/rc/shortFrameProof.js';
import {prepareProvidedStability} from '../src/design/rc/kdsStability.js';
import {solveRc31Combo} from '../src/design/rc31/analysis.js';
import {RC31_REQUEST,RC33_REQUEST} from '../src/design/rc31/workflow.js';

assert.equal(RC31_REQUEST.version,1);
assert.equal(RC33_REQUEST.version,2);
assert.equal(RC33_REQUEST.firstOrderStudy,true);
const trial={columnWidth:.66,mainX:13,sideX:13,sideY:13,footingBottomSpacing:100};
const model=createRc31Model(trial);
const solve=linearSolver(model),run={responses:[],extra:[]};
for(const combo of model.loadCombinations){
 const set=solve(combo);
 run.responses.push(response(model,set));
 assert.equal(set.method,'off');
 assert.throws(()=>verifySet(model,set,combo),/RC31_STALE/);
 if(combo.id==='MAX-EX-P'){
  const m=model.members[0],details=model.designDetails.reinforcement.filter(d=>d.memberId===m.id);
  assert.equal(shortFrameProof(model,set),null);
  // A JSON claim of a braced frame must not bypass a missing classification.
  set.screen={eligible:true};
  const result=prepareProvidedStability(model,m,details,[{N:-100,My:0,Mz:5}],'off',set);
  assert.equal(result.check.status,'NOT_CHECKED');
  assert.equal(result.check.reason,'BRACED_COLUMN_CLASSIFICATION_AND_REFERENCE_REQUIRED');
 }
}
for(const c of extraCombinations(model))run.extra.push({...response(model,solve(c)),factors:c.factors});
const sc=run.screen=screenFirstOrder(model,run);
assert.equal(sc.eligible,true);
assert.equal(sc.globalStabilityQualified,false);
assert.equal(sc.columns.length,36);
assert.equal(sc.diaphragms.length,63);
const roof=sc.diaphragms.find(f=>f.comboId==='ULS-G1'&&f.level===3);
assert.ok(Math.abs(roof.maxForce-35.06748693)<1e-6);
assert.ok(Math.abs(roof.forces.reduce((s,r)=>s+r.fx,0))<1e-6);
assert.equal(sc.floors.length,6);
assert.equal(sc.stories.length,108);
assert.equal(sc.observed,48);
assert.equal(sc.undefinedQ,60);
assert.ok(Math.abs(sc.maxQ-.00374060688578)<1e-10);
assert.ok(Math.abs(sc.maxEnvelope-.00400443920041)<1e-10);
assert.ok(Math.abs(sc.maxSlenderness-3.6/.198)<1e-10);
assert.ok(sc.maxBeamAxial<1e-8);
for(const row of sc.stories){
 if(row.shear===0){assert.equal(row.q,null);assert.equal(row.flexibility,null);}
 else assert.ok(Math.abs(row.q-row.sumPu*row.drift/Math.abs(row.shear)/row.height)<1e-12);
 assert.ok(row.envelope>0&&row.envelope+1e-15>=row.q);
}
assert.ok(sc.stories.some(r=>r.comboId==='ULS-G2'&&r.axis==='Y'&&r.gravityDrift>4e-6&&r.q===null));
const csv=storyCsv({before:run,trial:run});
assert.equal(csv.match(/UNDEFINED_ZERO_SHEAR/g).length,120);
assert.equal(csv.match(/OBSERVED/g).length,96);
assert.equal(csv.trim().split('\n').length,217);
assert.throws(()=>requireLiveStudy({...run,digest:'1'.repeat(64)}),/FRESH/);

function reject(mutate,code){
 const copy=structuredClone(run);
 mutate(copy);
 assert.throws(()=>screenFirstOrder(model,copy),new RegExp('RC33_'+code));
}
reject(r=>r.responses.pop(),'STUDY_SCOPE');
reject(r=>r.extra.pop(),'STUDY_SCOPE');
reject(r=>r.extra[0].factors={D:1},'COMPONENT_FACTORS');
reject(r=>r.responses[1].mesh.maximumNormalizedChange=1.01,'LINEAR_EVIDENCE');
reject(r=>r.responses[1].profileHash='a'.repeat(64),'LINEAR_EVIDENCE');
reject(r=>r.responses[1].displacements.N100[0]=NaN,'RESPONSE_SCOPE');
reject(r=>r.responses[1].maximumDrift=0,'STORED_DRIFT');
reject(r=>r.responses[1].forces[0].end[2]+=1e-4,'END_ACTION');
reject(r=>r.responses[1].forces.at(-1).end[11]+=.001,'END_ACTION');
reject(r=>r.responses[1].forces.at(-1).N=-1e-5,'AXIAL_SCOPE');
reject(r=>r.responses[1].reactions[0].rmx+=1e-4,'SUPPORT_EQUILIBRIUM');
reject(r=>{
 // Even a uniform change to all drift records preserves linear superposition.
 // End actions independently reconstructed from physical DOFs must reject it.
 for(const v of [...r.responses,...r.extra]){
  for(const dofs of Object.values(v.displacements))for(let j=0;j<6;j++)dofs[j]*=.01;
  v.levels=responseLevels(model,v.displacements);
  v.maximumDrift=Math.max(...v.levels.map(row=>row.ratio));
 }
},'END_ACTION');
assert.throws(()=>auditDirectReferences({rows:[]},run),/REFERENCE_COVERAGE/);
const id='MAX-EX-P',direct=await solveRc31Combo(model,id);
const moments=Object.entries(direct.firstOrderMomentComparison.members.C100.axes)
 .map(([axis,m])=>({axis,diagnostic:m.diagnostic,control:m.governing,peaks:m.peaks}));
const one={rows:[{checkId:'rc-stability',status:'NG',memberId:'C100',entityId:'C100',comboId:id,moments}]};
assert.throws(()=>auditDirectReferences(one,run),/REFERENCE_COVERAGE/);
moments[0].control.firstOrder+=.01;
assert.throws(()=>auditDirectReferences(one,run),/DIRECT_LINEAR_MISMATCH/);

const row={comboId:'MAX-EX-P',entityId:'C100',checkId:'rc-confinement',status:'NG',ratio:1.2,review:true};
const runWith=(changes={})=>({rows:[{...row,...changes}]});
for(const changes of [{status:'WARN'},{status:'FAILED'},{status:'N_A'},{ratio:1.21},{ratio:null}]){
 assert.equal(compareFirstOrder(runWith(),runWith(changes)).regressions.length,1);
}
assert.equal(compareFirstOrder(runWith(),runWith({status:'OK',ratio:.9})).resolved.length,1);
assert.throws(()=>compareFirstOrder(runWith(),{rows:[]}),/SCOPE_CHANGED/);
assert.throws(()=>compareFirstOrder({rows:[]},runWith()),/SCOPE_CHANGED/);
const aggregate={...row,checkId:'rc-code-compliance',incomplete:true,status:'NOT_CHECKED',
 missing:[row.checkId],failed:[row.checkId]};
const data={summary:{aggregates:1},rows:[row,aggregate]};
assert.equal(openItems(data).causes.length,1);
assert.equal(openItems(data).groups[0].ng,1);
assert.throws(()=>openItems({...data,rows:[aggregate]}),/REVIEW_DEPENDENCY/);
console.log('PASS RC33 first-order 21+11 solves, all 108 storey directions, 36 column directions, Direct cross-checks and fail-closed mutations');
