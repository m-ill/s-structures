// Optional S40 or C675 trial under the exact original RC34 detail-review scope.
// node tools/elastic/rc34-s40-review.mjs TRIAL_RUN OFFSET_FOLDER NEW_FILE.json
// This is a numerical study. It does not issue a new application receipt.
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {stableHash} from '../../src/core/stableHash.js';
import {auditResultants} from '../../src/design/rc31/workflow.js';
import {validateLinearRun} from '../../src/design/rc31/linearWorkflow.js';
import {reviewMagnification} from '../../src/design/rc31/rc34Magnification.js';
import {seismicStudy} from '../../src/design/rc31/rc34Seismic.js';
import {rc34DetailReview,rc34DetailCoverage} from '../../src/design/rc31/rc34DetailReview.js';
import {rc34SeismicJoint} from '../../src/design/rc31/rc34SeismicJoint.js';
import {buildRc34BaseReview} from '../../src/design/rc31/rc34Base.js';
import {redistribution} from '../../src/design/rc31/rc34Redistribution.js';
import {buildRc34ServiceReview} from '../../src/design/rc31/rc34Service.js';
import {bearingStudy} from '../../src/design/rc31/rc34Bearing.js';
import {baseOptionReview,selectWiderBase} from '../../src/design/rc31/rc34BaseOption.js';
import {alternativeCoverage} from './rc34-option-coverage.mjs';
import {detailLedger} from '../../src/design/rc31/rc34Ledger.js';
import {summarizeRows,verifyRows} from '../../src/design/rc31/review.js';
import {stabilityReview} from '../../src/design/rc31/stabilityReview.js';
import {linearProfileHash} from '../../src/design/rc31/linearSolver.js';
import {offsetSummary} from '../../src/design/rc31/rc34OffsetStability.js';

const [folder,shifted,out,...rest]=process.argv.slice(2);
assert.ok(out&&!rest.length);
const read=(f,n)=>JSON.parse(fs.readFileSync(join(f,n+'.json'),'utf8'));
const model=extractProductModel(fs.readFileSync(join(folder,'test-book.json'),'utf8'));
const direct=read(folder,'direct'),linear=read(folder,'linear'),raw=read(folder,'physical'),factored=read(shifted,'offsets');
const hash=frameHash(model);
const c675=hash==='9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3';
const trial=c675?'C675':'S40';
if(!c675)assert.equal(hash,'8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358');
assert.equal(hash,direct.sourceHash);assert.equal(hash,linear.sourceHash);assert.equal(hash,factored.sourceHash);
assert.ok(!fs.existsSync(out));
assert.equal(direct.globalMethodQualified,false);assert.equal(direct.designTransferAllowed,false);
assert.deepEqual(direct.comboIds,model.loadCombinations.map(c=>c.id));
assert.deepEqual(direct.responses.map(r=>r.id),direct.comboIds);
assert.deepEqual(direct.summary,summarizeRows(direct.rows));
assert.deepEqual(direct.coverage,verifyRows(model,direct.rows));
assert.deepEqual(direct.stability,stabilityReview(model,direct.rows));
const profile=linearProfileHash(model);
assert.ok(direct.responses.every(r=>r.profileHash===profile&&r.mesh.converged&&
 r.mesh.maximumNormalizedChange<=1&&r.forces.length===39&&r.reactions.length===6));
const eccentric=offsetSummary(model,factored);
assert.deepEqual([eccentric.ng,eccentric.endExcess,eccentric.overFive],[624,0,c675?0:8]);
assert.deepEqual(Object.keys(raw).sort(),[...direct.comboIds].sort());
auditResultants(model,direct);
linear.equilibrium=auditResultants(model,linear);
validateLinearRun(model,direct,linear);
const magnification=reviewMagnification(model,direct,linear);
const details=rc34DetailReview(model);
const ties=rc34DetailCoverage(model,details,direct),linearTies=rc34DetailCoverage(model,details,linear);
const joints=rc34SeismicJoint(model,direct,details),linearJoints=rc34SeismicJoint(model,linear,details);
const transfer=redistribution(model,linear,magnification,direct,joints);
const base=buildRc34BaseReview(model,direct),linearBase=buildRc34BaseReview(model,linear);
const service=buildRc34ServiceReview(model,direct,linear,raw);
const seismic=await seismicStudy(model,linear);
const pressure=bearingStudy(model,linear,seismic);
// Keep an explicit rejection when the old reinforcement layout does not fit.
if(c675)assert.throws(()=>selectWiderBase(model,pressure),{message:'RC34_BASE_OPTION_OUT_OF_RANGE'});
const option=c675?null:baseOptionReview(model,direct,linear,pressure,factored,{onProgress:x=>console.error(x.stage,x.done)});
assert.equal(frameHash(model),hash);
const ledger=detailLedger(model,direct,linear,magnification,details,ties,seismic,joints,base,transfer,service);
for(const t of [ties,linearTies]){
 assert.equal(t.sourceHash,hash);assert.equal(t.geometryStatus,'OK');
 assert.equal(t.designTransferAllowed,false);assert.equal(t.fabricationApproved,false);
 assert.deepEqual(t.total,{rows:702,numericPass:702,geometryCovered:702,methodReview:702});
}
for(const j of [joints,linearJoints]){
 assert.equal(j.sourceHash,hash);
 assert.equal(j.designTransferAllowed,false);
 assert.equal(j.summary.panelCases,648);assert.equal(j.summary.memberCases,1026);
 assert.equal(j.summary.candidateExceeded,0);assert.equal(j.summary.anchorage.noShorteningEnds,336);
}
for(const b of [base,linearBase]){
 assert.equal(b.designTransferAllowed,false);
 assert.equal(b.summary.externalGround,54);
 assert.equal(b.summary.strengthBoundsMet,108);
}
assert.equal(ledger.summary.reclassified,0);
let alternatives;
if(c675){
 const summarize=b=>({fullContactAtOffset:b.assembly.fullContactAtOffset,
  offsetMinKPa:b.assembly.qMinAtOffset,limits:b.assembly.limits,scenarios:b.assembly.scenarios,
  clearance:b.assembly.clearanceMet});
 alternatives={trial,sourceHash:hash,square:{direct:summarize(base),linear:summarize(linearBase)},
  methodReviewRequired:true,designTransferAllowed:false,appliedToModel:false,soilApproved:false,
  originalReclassified:0,widthSearch:pressure.summary.widening,
  originalLayout:'NO_CANDIDATE_IN_RANGE',stepMm:10};
}else{
 assert.deepEqual([option.summary.checked,option.summary.partial,pressure.summary.total.partial],[2040,0,60]);
 assert.equal(option.soilApproved,false);assert.equal(option.appliedToModel,false);
 alternatives=alternativeCoverage(base,linearBase,option,{model,direct,linear,factored});
 assert.deepEqual([ledger.summary.source,ledger.summary.computed,ledger.summary.open],[999,819,180]);
 assert.equal(ledger.groups.baseStrength.open,alternatives.expanded.matchedCaseKeys);
 assert.equal(alternatives.square.direct.issues.length,4);
 assert.equal(alternatives.square.linear.issues.length,0);
}
const report={alternatives,trial,sourceHash:hash,designTransferAllowed:false,methodReviewRequired:true,
 selected:false,sourceDigest:stableHash([direct,linear,raw,factored]),eccentric,
 pending:ledger.summary,groups:ledger.groups,direct:direct.summary.counts,linear:linear.summary.counts,
 magnification:magnification.summary,transfer:transfer.summary,seismic:seismic.summary,service:service.summary,
 placement:details.candidate.summary,scheduleHash:details.candidate.scheduleHash,coverage:ties.total,
 joints:joints.summary,linearJoints:linearJoints.summary,
 base:base.summary,linearBase:linearBase.summary,pressure:pressure.summary.total,
 option:option?.summary??null,optionHash:option?.optionHash??null,fabricationApproved:false,soilApproved:false,
 issued:false,appliedToModel:false};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({direct:report.direct,pending:report.pending,panel:report.joints.panel.ratio,
 option:report.option?.checked??null,partial:report.option?.partial??null}));
