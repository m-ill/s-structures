// A real mesh solve in the same direct engine as the full RC31 run.
// A valid software result can, and in this fixture must, include design NG.
import assert from 'node:assert/strict';
import {createRc31Model} from '../src/design/rc31/model.js';
import {solveRc31Combo,frameHash} from '../src/design/rc31/analysis.js';
import {verifySet} from '../src/design/rc31/review.js';
import {evaluatePracticalDesign} from '../src/design/evaluation/practicalEvaluation.js';

const model=createRc31Model({mainX:13,sideX:13,sideY:13,footingBottomSpacing:100});
const hash=frameHash(model),combo=model.loadCombinations.find(c=>c.id==='MAX-EX-P');
const set=await solveRc31Combo(model,combo.id);
verifySet(model,set,combo);
assert.equal(frameHash(model),hash);
assert.equal(set.stiffnessProvenance.frameRefinement.forceNorm,'member-component-infinity');
assert.equal(set.stiffnessProvenance.frameRefinement.converged,true);
assert.ok(set.secondOrderTrace.frameDivisions>=4);
assert.equal(set.secondOrderTrace.stability,'stable');
assert.equal(set.stiffnessProvenance.globalMethodQualified,false);
const review=evaluatePracticalDesign(model,{ok:true,byCombo:{[combo.id]:set}},{analysisMethod:'direct'});
assert.equal(review.checks.length,810);
assert.equal(review.checks.filter(r=>r.checkId==='joint-equilibrium'&&r.status==='OK').length,18);
assert.equal(review.checks.filter(r=>r.checkId==='foundation-column-transfer'&&r.status==='OK').length,6);
assert.equal(review.checks.filter(r=>r.checkId==='rc-section-strength'&&r.status==='OK').length,39);
assert.equal(review.checks.some(r=>r.reason==='CONCURRENT_DEMAND_REQUIRED'),false);
assert.equal(review.checks.filter(r=>r.status==='NOT_CHECKED'&&!r.checkId.endsWith('code-compliance')).length,0);
assert.ok(review.checks.some(r=>r.checkId==='rc-stability'&&r.status==='NG'&&r.momentComparison?.intervalCoverageVerified));
assert.equal(review.complete,false);
assert.equal(review.designTransferAllowed,false);
for(const member of model.members){
 const axes=set.firstOrderMomentComparison.members[member.id];
 assert.equal(axes.intervalCoverageVerified,true,member.id);
 for(const k of ['My','Mz'])assert.equal(axes.axes[k].peaks.length,2);
}
const bad=structuredClone(set);
bad.memberServiceResponses.wrong=bad.memberServiceResponses.C100;delete bad.memberServiceResponses.C100;
assert.throws(()=>verifySet(model,bad,combo),/STALE_OR_PARTIAL/);
model.designDetails.reinforcement[0].cover+=.001;
assert.throws(()=>verifySet(model,set,combo),/STALE_OR_PARTIAL/);
console.log('PASS RC31 actual Direct, full physical cuts, retained stability NG, 810 rows and stale source rejection');
