// Compare the two complete RC33 first-order exports. Run rc31-compare-runs.mjs
// on the same two directories to check the paired Direct runs and model options.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {stableHash} from '../../src/core/stableHash.js';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {compareFirstOrder,STUDY_VERSION} from '../../src/design/rc31/linearWorkflow.js';
import {screenFirstOrder} from '../../src/design/rc31/shortFrameScreen.js';
import {auditDirectReferences} from '../../src/design/rc31/linearActions.js';
import {verifyRows,summarizeRows} from '../../src/design/rc31/review.js';
import {auditResultants,rc31Csv,RC33_REQUEST} from '../../src/design/rc31/workflow.js';
import {reviewCsv,storyCsv} from '../../src/design/rc31/openItems.js';

const [first,second,...rest]=process.argv.slice(2);
if(!first||!second||rest.length)throw Error('Usage: node tools/elastic/rc33-compare-runs.mjs FIRST SECOND');
const stages=['before','trial'];
function load(dir){
 const read=name=>readFileSync(join(dir,name),'utf8');
 const direct=JSON.parse(read('review.json')),study=JSON.parse(read('first-order.json'));
 const {digest,...payload}=study;
 assert.equal(stableHash(payload),digest);
 assert.equal(study.version,STUDY_VERSION);
 assert.deepEqual(study.request,RC33_REQUEST);
 assert.equal(study.directSelected,'trial');
 assert.equal(direct.selected,study.directSelected);
 assert.equal(direct.disposition,'NG');
 assert.equal(direct.designTransferAllowed,false);
 assert.equal(study.disposition,'REVIEW_REQUIRED');
 assert.equal(study.designTransferAllowed,false);
 assert.equal(study.diaphragmCollectorTransfer,'NOT_CHECKED');
 assert.deepEqual(study.comparison,compareFirstOrder(study.before,study.trial));
 assert.ok(storyCsv(study)===read('storey-stability.csv'),'storey CSV');
 assert.ok(reviewCsv(direct,study)===read('review-causes.csv'),'review causes CSV');
 assert.deepEqual(study.trial.footingReview,JSON.parse(read('first-order-ground.json')));
 for(const stage of stages){
  const run=study[stage],other=direct[stage];
  const model=extractProductModel(read((stage==='trial'?'selected':'before')+'-book.json'));
  assert.equal(run.sourceHash,frameHash(model));
  assert.equal(run.sourceHash,other.sourceHash);
  assert.deepEqual(run.comboIds,model.loadCombinations.map(c=>c.id));
  assert.deepEqual(run.responses.map(r=>r.id),run.comboIds);
  assert.deepEqual(run.coverage,verifyRows(model,run.rows));
  assert.deepEqual(run.summary,summarizeRows(run.rows));
  assert.deepEqual(run.screen,screenFirstOrder(model,run));
  assert.deepEqual(run.referenceAudit,auditDirectReferences(other,run));
  assert.deepEqual(run.equilibrium,auditResultants(model,run));
  assert.ok(run.equilibrium.maxImbalanceKN<=1e-6);
  assert.equal(run.designTransferAllowed,false);
  assert.equal(run.globalMethodQualified,false);
  assert.equal(run.screen.globalStabilityQualified,false);
  assert.equal(run.screen.eligible,true);
  assert.equal(run.screen.observed,48);
  assert.equal(run.screen.undefinedQ,60);
  assert.equal(run.screen.diaphragms.length,63);
  assert.equal(run.extra.length,11);
  assert.equal(run.rows.length,17010);
  assert.ok(rc31Csv(run)===read('first-order-'+stage+'.csv'),'check CSV');
  const g=run.footingReview;
  assert.equal(g.designTransferAllowed,false);
  assert.equal(g.rows.length,126);
  assert.equal(g.summary.externalReviewCount,18);
  const reactions=new Map(g.rows.map(r=>[r.comboId+'|'+r.entityId,r.reaction]));
  for(const [i,r] of run.responses.entries()){
   assert.equal(r.profileHash,other.responses[i].profileHash);
   for(const {node,...action} of r.reactions){
    const key=r.id+'|foundation:'+node;
    assert.deepEqual(action,reactions.get(key));
    assert.ok(reactions.delete(key));
   }
  }
  assert.equal(reactions.size,0);
 }
 return study;
}

// Nulls and categorical values must match exactly. Compare only real numbers
// with tolerances. A missing or unobservable Q cannot be replaced by zero.
const differences={},samples={};
function check(kind,x,y,tolerance,relative=false){
 if(typeof x==='number'){
  assert.ok(Number.isFinite(x)&&Number.isFinite(y),kind);
  const delta=Math.abs(x-y);
  const allowed=tolerance*(relative?Math.max(1,Math.abs(x),Math.abs(y)):1);
  assert.ok(delta<=allowed,kind+' '+delta+' exceeds '+allowed);
  differences[kind]=Math.max(differences[kind]??0,delta);
  samples[kind]=(samples[kind]??0)+1;
 }else if(x!==null&&typeof x==='object'){
  assert.ok(y&&typeof y==='object'&&Array.isArray(x)===Array.isArray(y),kind);
  assert.deepEqual(Object.keys(x).sort(),Object.keys(y).sort(),kind);
  for(const key of Object.keys(x))check(kind,x[key],y[key],tolerance,relative);
 }else assert.equal(x,y,kind);
}
const a=load(first),b=load(second);
assert.deepEqual(a.comparison,b.comparison);
for(const s of stages){
 const x=a[s],y=b[s];
 assert.deepEqual(x.comboIds,y.comboIds);
 assert.deepEqual(x.summary.counts,y.summary.counts);
 assert.deepEqual(x.coverage,y.coverage);
 check('review',x.rows,y.rows,1e-8,true);
 check('screen',x.screen,y.screen,1e-9);
 check('reference',x.referenceAudit,y.referenceAudit,1e-8);
 for(const list of ['responses','extra'])for(const [i,p] of x[list].entries()){
  const q=y[list][i];
  assert.equal(p.id,q.id);
  assert.deepEqual(p.factors,q.factors);
  assert.equal(p.mesh.divisions,q.mesh.divisions);
  for(const r of [p,q]){
   assert.ok(r.mesh.converged&&r.mesh.maximumNormalizedChange<=1);
   assert.equal(r.forces.length,39);
   assert.equal(r.reactions.length,6);
   assert.equal(Object.keys(r.displacements).length,24);
   assert.ok(r.forces.every(f=>f.end.length===12));
  }
  check('nodal',p.displacements,q.displacements,1e-10);
  check('drift',p.levels,q.levels,1e-10);
  check('reactions',p.reactions,q.reactions,1e-6);
  check('actions',p.forces,q.forces,1e-6);
 }
 for(const [i,r] of x.footingReview.rows.entries()){
  const p=y.footingReview.rows[i];
  assert.equal(r.comboId,p.comboId);
  assert.equal(r.entityId,p.entityId);
  check('contact',r.contact,p.contact,1e-8,true);
 }
}
assert.equal(samples.actions,64*39*18);
assert.equal(samples.nodal,64*24*6);
assert.equal(samples.reactions,64*6*6);
console.log(JSON.stringify({agreement:true,version:STUDY_VERSION,decisions:34020,designCases:42,
 supplementalCases:22,endComponents:64*39*12,diaphragmNodes:2*63*6,footingContacts:252,
 samples,maximumAbsoluteDifferences:differences,disposition:a.disposition,designTransferAllowed:false}));
