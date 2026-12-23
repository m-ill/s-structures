import assert from 'node:assert/strict';
import {validateStoredDesignDetails} from '../src/modeling/designDetailValidation.js';
import {validatePracticalCommand,practicalCommandFromRecord} from '../src/modeling/practicalInputContract.js';
import {resolveMaterialRecord} from '../src/materials/registry.js';
import {evaluatePracticalDesign} from '../src/design/evaluation/practicalEvaluation.js';
import {evaluateProvidedFooting} from '../src/design/foundation/providedFooting.js';
import {footingBarLayout} from '../src/design/foundation/footingBarLayout.js';
import {evaluateFootingPlanClearance} from '../src/design/foundation/footingPlanClearance.js';
import {prepareElasticAnalysis,solveElasticCombination} from '../src/solver/elastic/stages.js';
import {analyzePDeltaCombinations} from '../src/solver/pdelta/combinations.js';
import {createRc31Model} from '../src/design/rc31/model.js';
import {proposeCorrections} from '../src/design/rc31/workflow.js';
import {applyFootingDetails,buildFootingReviewRequest} from '../src/design/rc31/footings.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)), a+' vs '+b);
const solve=(model,select=()=>true)=>{
  const analysis=prepareElasticAnalysis(model);
  assert.equal(analysis.terminal,false);
  return Object.fromEntries(analysis.combos.filter(select).map(c=>{
    const set=solveElasticCombination(analysis,c);
    assert.ok(set.ok);
    return [c.id,set];
  }));
};

// Demonstrate an actual failed minimum-area check, obtain the proposal, then
// rebuild and solve again. There is no simulated OK or prior reaction reuse.
const initial=createRc31Model({footingBottomSpacing:150});
const trial=solve(initial,c=>c.id==='ULS-G2')['ULS-G2'];
const failures=initial.designDetails.foundations.map(f=>({
  entityId:'foundation:'+f.nodeId, comboId:trial.combo.id, checkId:'foundation-reinforcement',
  ...evaluateProvidedFooting(initial,f,trial)['foundation-reinforcement']
}));
assert.ok(failures.every(c=>c.status==='NG'&&c.reason==='FOOTING_MINIMUM_STEEL_AREA_INSUFFICIENT'));
const changes=proposeCorrections(failures);
assert.equal(changes.length,1);
assert.equal(changes[0].patch.footingBottomSpacing,100);
assert.equal(changes[0].entities.length,6);
const model=createRc31Model({...changes[0].patch,mainX:13,sideX:13,sideY:13});
assert.deepEqual(validateStoredDesignDetails(model),[]);
const byCombo=solve(model), sets=Object.values(byCombo);
assert.equal(sets.length,21);
assert.equal(sets.filter(x=>x.combo.type==='service').length,3);
const direct=analyzePDeltaCombinations(model,model.loadCombinations.filter(c=>/^MAX-E[XY]-P$/.test(c.id)),{pDeltaMethod:'direct'});
assert.equal(direct.ok,true);
assert.equal(Object.keys(direct.byCombo).length,2);
assert.ok(Object.values(direct.byCombo).every(r=>r.converged&&r.ok));
const {foundations,ground}=model.designDetails;
assert.equal(ground.length,1);
assert.equal(ground[0].basisStatus,'assumed');
assert.equal(Object.keys(ground[0]).some(k=>k.startsWith('review')),false);
assert.equal(foundations.length,6);
const peers=new Map(foundations.map(footing=>[footing.id,{footing,node:model.nodes.find(n=>n.id===footing.nodeId)}]));
const density=resolveMaterialRecord(model,'concrete@1').elastic.rho;
let checked=0,clamps=0;
for(const f of foundations){
  const groundGap=evaluateFootingPlanClearance({current:peers.get(f.id),peers});
  assert.equal(groundGap.status,'OK');
  close(groundGap.minimumClearance,.25);
  const steel=model.designDetails.reinforcement.find(r=>r.memberId===f.columnMemberId);
  close(steel.startExtension-steel.endSetbackStart,f.columnEmbedmentLength);
  assert.ok(f.thickness-f.cover-f.columnEmbedmentLength-f.reinforcement.bottomB.diameter-f.reinforcement.bottomL.diameter>=4*f.aggregateMaxSize/3);
  for(const [axis,key] of [['B','z'],['L','y']]){
    const top=footingBarLayout(f,'top',axis);
    assert.equal(top.status,'OK');
    for(const p of top.positions)for(const bar of steel.bars)
      assert.ok(Math.abs(p-f.B/2-bar[key])-(bar.diameter+f.reinforcement['top'+axis].diameter)/2>=4*f.aggregateMaxSize/3-1e-10);
    const bottom=footingBarLayout(f,'bottom',axis);
    close(bottom.area,bottom.count*126.7/1e6);
  }
  for(const set of [...sets,...Object.values(direct.byCombo).map(r=>r.result)]){
    const checks=evaluateProvidedFooting(model,f,set);
    const get=id=>checks['foundation-'+id];
    const uls=set.combo.type==='strength',reaction=set.reactions[f.nodeId];
    const ledger=get('overturning').loadLedger;
    close(ledger.columnN,reaction.rz);
    close(ledger.totalN,reaction.rz+f.B*f.L*f.thickness*density*9.80665*set.combo.factors.D);
    close(ledger.totalMx,reaction.rmx-f.thickness*reaction.ry);
    close(ledger.totalMy,reaction.rmy+f.thickness*reaction.rx);
    const required=uls?['column-transfer','flexure','one-way-shear','punching','reinforcement']:['bearing','sliding'];
    for(const id of ['overturning','spacing','anchorage','distribution','depth',...required]){
      const row=get(id);
      assert.equal(row.status,'OK',[set.combo.id,f.id,id,row.reason].join(' '));
      assert.ok(Number.isFinite(row.ratio)&&row.ratio<=1);
    }
    if(!uls){
      assert.equal(get('ground-review').status,'NOT_CHECKED');
      assert.equal(get('ground-review').reason,'INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED');
      const q=get('bearing').contact.qmax;
      close(get('bearing').ratio,q/ground[0].allowableBearing);
      const settlement=get('settlement');
      assert.equal(settlement.status,'NOT_CHECKED');
      assert.equal(settlement.mechanicsStatus,'OK');
      close(settlement.demand,q*(2/25000+4/45000));
    }else{
      const column=get('column-transfer');
      assert.ok(column.requiredBelow<=f.columnEmbedmentLength);
      if(column.clampField){
        clamps++;
        assert.equal(column.clampField.admissible,true);
        assert.equal(column.methodReviewRequired,true);
        assert.equal(column.designTransferAllowed,false);
        const forces=column.torsionDistribution.barForces;
        const resultant=forces.reduce((s,p)=>s+p.x*p.fy-p.y*p.fx,0);
        close(resultant,reaction.rmz);
        for(const patch of column.clampField.rows){
          const p=forces[patch.barIndex-1];
          close(patch.area,Math.PI*(patch.outer**2-patch.inner**2));
          close(patch.clamp,patch.bearing*patch.area*1000);
          close(patch.shear,Math.hypot(p.fx,p.fy));
          assert.ok(patch.stressRatio<=1&&patch.barRatio<=1);
          for(const q of forces)if(p!==q)assert.ok(2*patch.outer<=Math.hypot(p.x-q.x,p.y-q.y)+1e-10);
        }
      }
    }
    checked++;
  }
}
assert.equal(checked,138);
assert.ok(clamps>=6);

const f=foundations[0], current=direct.byCombo['MAX-EX-P'].result;
const transfer=(spec,T)=>evaluateProvidedFooting(model,spec,T===undefined?current:
  {...current,reactions:{[f.nodeId]:{...current.reactions[f.nodeId],rmz:T}}})['foundation-column-transfer'];
const legacy={...f};delete legacy.columnTorsionMethod;
assert.equal(transfer(legacy).status,'NOT_CHECKED');
assert.equal(transfer({...f,columnInterfaceClean:false}).status,'NOT_CHECKED');
assert.equal(transfer({...f,columnEmbedmentLength:undefined}).status,'NOT_CHECKED');
const insufficient=transfer(f,100);
assert.equal(insufficient.clampField.admissible,false);
assert.equal(insufficient.status,'NOT_CHECKED');
assert.equal(transfer(f,500).status,'NG');
assert.equal(transfer({...f,columnEmbedmentLength:.25}).status,'NG');
const command=practicalCommandFromRecord('foundation-record',f);
validatePracticalCommand(command);
assert.equal(command.columnTorsionMethod,'local-friction-annuli');
assert.throws(()=>validatePracticalCommand({...command,columnTransferType:undefined}));

// Project just the concurrent reactions for this footing-only integration
// test. The full frame review is independently exercised by the workflow.
const service=byCombo['SLS-G'];
const analysis={byCombo:{'SLS-G':{ok:true,combo:service.combo,reactions:service.reactions}}};
const baseColumns=new Set(foundations.map(f=>f.columnMemberId));
const foundationScope={...model,designDetails:{...model.designDetails,connections:[],
  reinforcement:model.designDetails.reinforcement.filter(r=>baseColumns.has(r.memberId))}};
const checks=evaluatePracticalDesign(foundationScope,analysis).checks.filter(r=>r.category==='foundation');
const review=buildFootingReviewRequest(model,analysis,{checks});
assert.equal(review.status,'PENDING_REVIEW');
assert.equal(review.designTransferAllowed,false);
assert.equal(review.summary.externalReviewCount,6);
assert.equal(review.summary.scopeCount,6);
assert.equal(new Set(review.rows.map(r=>r.scopeHash)).size,6);
assert.equal(review.summary.missingInputCount,0);
assert.equal(review.summary.failedCheckCount,0);
assert.deepEqual(review.summary.unresolvedByReason,{});
assert.ok(review.reviewRequest.evidenceFields.includes('reviewEvidenceSha256'));
for(const row of review.rows){
  assert.match(row.scopeHash,/^[a-f0-9]{64}$/);
  const delta=row.checks.find(c=>c.checkId==='foundation-differential-settlement');
  assert.equal(delta.status,'NOT_CHECKED');
  assert.equal(delta.mechanicsStatus,'OK');
  assert.equal(delta.pairs.length,5);
}
const stale=structuredClone(analysis);
stale.byCombo['SLS-G'].reactions[f.nodeId].rz+=1;
assert.throws(()=>buildFootingReviewRequest(model,stale,{checks}),/REACTIONS_CHANGED/);
const changed=structuredClone(model);
changed.designDetails.ground[0].allowableBearing++;
assert.throws(()=>buildFootingReviewRequest(changed,analysis,{checks}),/SCOPE_CHANGED/);
const noGround=structuredClone(model);
noGround.designDetails.ground=[];
assert.equal(evaluateProvidedFooting(noGround,f,service)['foundation-bearing'].status,'NOT_CHECKED');
const absent=structuredClone(analysis);
delete absent.byCombo['SLS-G'].reactions[f.nodeId];
assert.equal(buildFootingReviewRequest(model,absent,{checks}).status,'INPUT_REQUIRED');
assert.equal(evaluateProvidedFooting(model,f,absent.byCombo['SLS-G'])['foundation-bearing'].status,'NOT_CHECKED');
const empty=structuredClone(model);
delete empty.designDetails.ground;
delete empty.designDetails.foundations;
empty.designDetails.reinforcement=empty.designDetails.reinforcement.filter(r=>r.memberId!==foundations.at(-1).columnMemberId);
assert.throws(()=>applyFootingDetails(empty),/REINFORCEMENT_REQUIRED/);
assert.equal(empty.designDetails.ground,undefined);
assert.equal(empty.designDetails.foundations,undefined);
assert.throws(()=>applyFootingDetails(model),/FRESH_FOOTING_MODEL_REQUIRED/);
console.log('PASS RC31 footing model, six supports, 21 combinations + two direct, recheck and independent evidence boundaries');
