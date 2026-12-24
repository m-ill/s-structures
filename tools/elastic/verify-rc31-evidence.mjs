// Inspect the archived RC31 example without replaying a long solve. A match
// confirms consistency of a recorded run only, never qualification of a design.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const folder='verification/evidence/rc31/';
const bytes=name=>readFileSync(folder+name);
const read=name=>JSON.parse(bytes(name));
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const report=read('run-summary.json');
const independent=read('independent-check.json');
const foundations=read('footing-check.json');
const intervals=read('interval-check.json');
const geometry=read('geometry-check.json');
const service=['SLS-G','SLS-DL','D-ONLY'];
const stages=['before','trial'];
const pilot=report.report;
assert.equal(report.scope,'three-storey-rc31-synthetic-v2');
assert.match(report.git.measuredSourceCommit,/^[a-f0-9]{40}$/);
for(const id of ['src','cli','fonts'])assert.match(report.git[id],/^[a-f0-9]{40}$/);
assert.equal(report.designTransferAllowed,false);
assert.equal(report.engineeringQualification,'NOT_ESTABLISHED');
assert.equal(pilot.pdf,'three-storey-danb.pdf');
const pdf=bytes(pilot.pdf);
assert.ok(pdf.length<1024*1024&&pdf.subarray(0,5).toString()==='%PDF-');
assert.equal(sha(pdf),pilot.pdfSha256);
assert.equal(pilot.pages,14);
assert.equal(report.browser.kind,'Edge UI');
assert.equal(report.cli.kind,'Node CLI');
assert.equal(report.template,'DANB rep3');
assert.equal(report.browser.pages,pilot.pages);
assert.equal(report.browser.originalPreserved,true);
assert.deepEqual(report.browser.pageErrors,[]);
assert.equal(report.browser.worker,'/src/ui/rc31Worker.js');
assert.equal(report.cli.node,'v24.16.0');
for(const run of [pilot,report.browser,report.cli]){
 assert.equal(run.resolved,756);
 assert.equal(run.regressions,0);
 assert.deepEqual(run.repairedEnds,['MAX-EY-N|C302','MAX-EY-N|C312','MAX-EY-P|C300','MAX-EY-P|C310'].map(k=>k+'|rc-stability'));
 assert.deepEqual(run.resolvedStability,['MAX-EX-N|C111','MAX-EX-P|C101','MIN-EX-N|C311','MIN-EX-P|C301'].map(k=>k+'|rc-stability'));
 assert.deepEqual(run.localIncreases,{wider:154,higher:160,distinct:170});
 assert.equal(run.before.counts.NG-run.trial.counts.NG,run.resolved);
 assert.equal(run.trial.counts.OK-run.before.counts.OK,run.resolved);
 for(const stage of stages){
  const data=run[stage];
  assert.match(data.sourceHash,/^[a-f0-9]{64}$/);
  assert.equal(data.combos,21);
  assert.equal(data.total,17010);
  assert.equal(Object.values(data.counts).reduce((a,b)=>a+b),data.total);
  assert.deepEqual(data.counts,pilot[stage].counts);
  assert.deepEqual(data.incomplete,pilot[stage].incomplete);
  assert.equal(data.counts.FAILED,0);
  assert.equal(data.counts.WARN,0);
  assert.equal(data.counts.NOT_CHECKED,999);
  assert.equal(data.incomplete.REQUIRED_KDS_CHECKS_INCOMPLETE,945);
  assert.equal(data.counts.OK,stage==='before'?10981:11737);
  assert.equal(data.counts.N_A,3582);
  assert.equal(data.counts.NG,stage==='before'?1448:692);
  for(const k of ['INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED','GEOTECHNICAL_SETTLEMENT_REVIEW_PENDING','DIFFERENTIAL_METHOD_REVIEW_PENDING'])
   assert.equal(data.incomplete[k],18);
  assert.deepEqual(data.stability,pilot[stage].stability);
  assert.equal(data.stability.memberCases,data.ng['rc-stability']);
  assert.equal(data.stability.peakCases,0);
  assert.equal(data.stability.finiteSampleCases,stage==='before'?8:2);
  assert.equal(data.stability.ends.length,data.stability.physicalEndIntervals);
  for(const p of data.stability.ends){
   assert.ok(p.exceeds&&p.physicalEnd&&!p.root&&p.axis==='My'&&p.x===0);
   assert.ok(Math.abs(p.secondOrder)-1.4*Math.abs(p.firstOrder)>1e-9);
  }
  assert.ok(Number.isFinite(data.maxForceImbalanceKN)&&data.maxForceImbalanceKN<=1e-6);
 }
 assert.deepEqual(run.trial.ng,{'rc-stability':692});
 assert.deepEqual(run.before.stability.ends.map(x=>x.combo+'|'+x.id+'|rc-stability'),run.repairedEnds);
 assert.equal(run.trial.methodReview,3666);
 assert.notEqual(run.before.sourceHash,run.trial.sourceHash);
}
for(const run of [report.browser,report.cli]){
 const compare=run.comparedWithReportRun;
 assert.equal(compare.matchingRowDecisions,34020);
 assert.equal(compare.envelopeComponents,9828);
 for(const key of ['storeyDrift','reactionKN','reactionMomentKNm','absMemberForceEnvelopeKN','absMemberMomentEnvelopeKNm','barCoordinateM','reviewRatio']){
  const error=compare.maximumAbsoluteDifference[key];
  assert.ok(Number.isFinite(error)&&error>=0&&error<(['storeyDrift','barCoordinateM'].includes(key)?1e-10:key==='reviewRatio'?1e-8:1e-6),key);
 }
 assert.equal(compare.fileByteEquality['stability-intervals.csv'],true);
 for(const name of ['review.json','before-checks.csv','selected-checks.csv','ground-review.json','danb.html','stability-intervals.csv']){
  assert.match(pilot.files[name],/^[a-f0-9]{64}$/);
  assert.match(run.files[name],/^[a-f0-9]{64}$/);
  assert.equal(compare.fileByteEquality[name],pilot.files[name]===run.files[name]);
 }
}
assert.equal(independent.scope,'rc31-fixed-frame-independent-v1');
assert.equal(independent.fullRawCompared,true);
assert.equal(independent.responses,42);
assert.equal(independent.ok,true);
assert.equal(independent.designTransferAllowed,false);
assert.deepEqual(independent.failures,[]);
const metrics=Object.keys(independent.tolerances).sort();
assert.deepEqual(metrics,Object.keys(independent.maximumErrors).sort());
assert.equal(metrics.length,13);
for(const key of metrics){
 const val=independent.maximumErrors[key],limit=independent.tolerances[key];
 assert.ok(Number.isFinite(val)&&val>=0&&val<=limit&&limit<=1e-6,key);
}
assert.equal(foundations.scope,'rc31-footing-numeric-v1');
assert.equal(foundations.groundBasis,'assumed');
assert.equal(foundations.externalGroundReviewRequired,true);
assert.equal(foundations.designTransferAllowed,false);
assert.equal(foundations.ok,true);
assert.equal(geometry.schema,'rc31-selected-geometry-v1');
assert.equal(geometry.ok,true);
assert.equal(geometry.designTransferAllowed,false);
assert.equal(geometry.sourceHash,pilot.trial.sourceHash);
assert.deepEqual([geometry.members,geometry.joints,geometry.footings,geometry.steel,geometry.footingSteel],[39,18,6,516,624]);
assert.equal(geometry.minimumParallelBarClearMM,85.451577);
assert.equal(geometry.minProjectedColumnTopGridMM,37.983444);
assert.equal(intervals.scope,'rc31-interval-audit-v1');
assert.equal(intervals.designTransferAllowed,false);
assert.equal(intervals.ok,true);
assert.deepEqual(intervals.comparison,{limit:1.4,absoluteKNm:1e-9,relative:1e-9});
assert.deepEqual(intervals.tolerances,{boundaryM:1e-8,maxExcessKNm:1e-8,controlKNm:1e-8,axialKN:1e-6,freeResidual:1e-7,relativeIncrement:1e-10});
const close=(x,y,tol)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=tol);
for(const stage of stages){
 const members=independent.results[stage];
 assert.equal(independent.sourceHashes[stage],pilot[stage].sourceHash);
 assert.equal(foundations.sourceHashes[stage],pilot[stage].sourceHash);
 assert.equal(members.length,21);
 assert.equal(new Set(members.map(x=>x.caseId)).size,21);
 const zone=intervals[stage], app=pilot[stage].stability;
 assert.equal(intervals.sourceHashes[stage],pilot[stage].sourceHash);
 const expected=stage==='before'
  ?{exceedingAxes:940,memberCases:696,intervals:1198,firstZeroIntervals:1194,physicalEndIntervals:4}
  :{exceedingAxes:928,memberCases:692,intervals:1186,firstZeroIntervals:1186,physicalEndIntervals:0};
 for(const [k,n] of Object.entries({...expected,comparedAxes:1404,otherIntervals:0})){
  assert.equal(app[k],n);
  assert.equal(zone[k],n);
  assert.equal(zone.meshSensitivity[k],n);
 }
 assert.equal(members.reduce((s,x)=>s+x.amplificationNG.length,0),zone.memberCases);
 assert.equal(members.reduce((s,x)=>s+x.exceedingAxes,0),zone.exceedingAxes);
 assert.equal(zone.meshSensitivity.changedAxes,0);
 assert.deepEqual(Object.keys(zone.maximumErrors).sort(),Object.keys(intervals.tolerances).sort());
 for(const [k,v] of Object.entries(zone.maximumErrors))
  assert.ok(Number.isFinite(v)&&v>=0&&v<=intervals.tolerances[k],k);
 close(zone.totalWidthM,app.totalWidth,1e-8);
 close(zone.minMedianMaxWidthMM[2]/1000,app.maximumWidth,1e-8);
 close(zone.maximumExcessKNm,app.maximumExcess,1e-8);
 close(zone.maximumEndAmplification,app.maximumEndAmplification,1e-8);
 assert.equal(zone.maximumEndAmplification>1.4,stage==='before');
 assert.equal(zone.q.records.length,48);
 assert.deepEqual(zone.q.noLateralShear,['ULS-G1','ULS-G2']);
 assert.equal(zone.q.maximum,Math.max(...zone.q.records.map(r=>r.Q)));
 for(const r of zone.q.records){
  assert.ok(r.axialKN>0&&r.heightM>0&&Math.abs(r.shearKN)>0);
  close(r.Q,Math.abs(r.axialKN*r.shiftM/(r.shearKN*r.heightM)),1e-10);
 }
 for(const id of service)assert.ok(members.some(x=>x.caseId===id));
 for(const item of members){
  // The strength amplification limit is inapplicable to the three service cases.
  const isService=service.includes(item.caseId);
  const required=isService?metrics.filter(k=>!k.endsWith('ControlMomentKNm')):metrics;
  assert.deepEqual(Object.keys(item.maximumErrors).sort(),required);
  if(isService){assert.equal(item.amplificationNG.length,0);assert.equal(item.exceedingAxes,0);}
  assert.ok([4,6,8].includes(item.divisions)&&item.iterations>0);
  for(const k of required)assert.ok(Number.isFinite(item.maximumErrors[k])&&item.maximumErrors[k]>=0&&
      item.maximumErrors[k]<=independent.maximumErrors[k],k);
 }
 const soil=foundations[stage];
 assert.equal(soil.footingCombinations,126);
 assert.equal(soil.serviceScopes,18);
 assert.equal(soil.distinctServicePairs,45);
 assert.equal(soil.absoluteTolerance,1e-9);
 assert.ok(Object.keys(soil.maximumErrors).length>=16);
 for(const x of Object.values(soil.maximumErrors))assert.ok(Number.isFinite(x)&&x>=0&&x<=soil.absoluteTolerance);
}
for(const key of metrics){
 assert.equal(independent.maximumErrors[key],
  Math.max(...stages.flatMap(stage=>independent.results[stage].filter(item=>key in item.maximumErrors).map(item=>item.maximumErrors[key]))));
}
assert.equal(independent.meshSensitivity.comparedAxes,1404);
assert.equal(independent.meshSensitivity.axisChanges,0);
assert.equal(independent.refined.length,21);
for(const [i,fine] of independent.refined.entries()){
 const initial=independent.results.trial[i];
 assert.equal(fine.comboId,initial.caseId);
 assert.equal(fine.cells,initial.divisions);
 assert.equal(fine.finer,2*initial.divisions);
 if(service.includes(fine.comboId))continue;
 assert.equal(fine.comparedAxes,78);
 assert.equal(fine.fineAxes,initial.exceedingAxes);
 assert.equal(fine.fineNG,initial.amplificationNG.length);
 for(const key of ['additional','resolved','newAxes','clearedAxes'])assert.deepEqual(fine[key],[]);
}
for(const key of ['totalWidth','maximumWidth','maximumExcess','maximumEndAmplification'])
 assert.ok(pilot.trial.stability[key]<pilot.before.stability[key]);
console.log('Verified the archived 42 RC31 responses, 2,808 axis comparisons, 14-page report hash and remaining review requirements.');
