// Check the small, published record. This command does not rerun either solver,
// authorize a change, or certify the structure.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {RC33_REQUEST} from '../../src/design/rc31/workflow.js';
import {DANB_TEMPLATE} from '../../src/report/danb/reportKit.js';
const root='verification/evidence/rc33/';
const raw=name=>readFileSync(root+name);
const read=name=>JSON.parse(raw(name));
const record=read('run.json');
const near=(a,b,tol=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tol,String(a)+' vs '+String(b));
const files=['axis-changes.json','paired-open.json','direct-endpoints.json','direct-refinement.json','geometry-check.json','independent-check.json','coverage.json','confinement.json','footing-margins.json','detail-trial.json',
 'direct-agreement.json','linear-agreement.json','three-storey-danb.pdf','detail-trial-danb.pdf'].sort();
assert.deepEqual(Object.keys(record.files).sort(),files);
assert.deepEqual(readdirSync(root).sort(),[...files,'run.json'].sort());
assert.equal(record.scope,'rc33-paired-demo-v1');
assert.match(record.source,/^[0-9a-f]{40}$/);
assert.equal(Object.keys(record.objects).length,8);
for(const h of Object.values(record.objects))assert.match(h,/^[0-9a-f]{40}$/);
for(const f of files){
 const buffer=raw(f);
 assert.ok(buffer.length<1024**2&&buffer.length>0);
 assert.deepEqual(record.files[f],{bytes:buffer.length,sha256:createHash('sha256').update(buffer).digest('hex')},f);
}
assert.deepEqual(record.reports,[{pdf:'three-storey-danb.pdf',pages:17,template:DANB_TEMPLATE},
 {pdf:'detail-trial-danb.pdf',pages:3,template:DANB_TEMPLATE}]);
for(const {pdf,pages} of record.reports){
 const text=raw(pdf).toString('latin1');
 assert.ok(text.startsWith('%PDF-')&&text.trimEnd().endsWith('%%EOF'));
 assert.equal((text.match(/\/Type\s*\/Page\b/g)??[]).length,pages);
}
const audit=read('independent-check.json'),coverage=read('coverage.json');
const ties=read('confinement.json'),ground=read('footing-margins.json'),trial=read('detail-trial.json');
const direct=read('direct-agreement.json'),linear=read('linear-agreement.json');
for(const r of [record,audit,coverage,coverage.firstOrder,ties,ground,trial,direct,linear])
 assert.equal(r.designTransferAllowed,false);
for(const r of [record,trial,coverage,ties])assert.equal(r.engineeringQualification,'NOT_ESTABLISHED');
for(const r of [record,trial,coverage,direct,record.browser])assert.equal(r.disposition,'NG');
for(const r of [linear,coverage.firstOrder])assert.equal(r.disposition,'REVIEW_REQUIRED');
for(const r of [audit,coverage.firstOrder,ties])assert.equal(r.diaphragmCollectorTransfer,'NOT_CHECKED');
assert.equal(record.selected,'trial');
assert.deepEqual(record.request,RC33_REQUEST);
assert.deepEqual(record.browser.request,record.request);
assert.ok(record.browser.ok&&record.browser.originalPreserved);
assert.deepEqual(record.browser.errors,[]);
assert.equal(record.browser.pages,17);
assert.equal(record.browser.worker,'/src/ui/rc31Worker.js');
assert.equal(record.node,'v24.16.0');
assert.match(record.browser.margins,/42 \/ 42곳/);
assert.match(record.browser.margins,/0\.870 kPa/);
assert.ok(coverage.ok&&audit.ok&&ties.ok&&ground.numericalAgreement);
assert.equal(audit.globalStabilityQualified,false);
assert.equal(audit.groundBasis,'assumed');
assert.equal(audit.externalGroundReviewRequired,true);
assert.equal(ground.externalGroundReviewRequired,true);
assert.equal(ground.designChangeApplied,false);
assert.equal(ties.fabricationApproved,false);
assert.equal(ties.methodReviewRequired,true);
assert.equal(ties.seismicCreditEstablished,false);
assert.equal(record.linearDigest,coverage.firstOrder.digest);
assert.equal(record.linearDigest,audit.studyDigest);
assert.equal(record.directResolved,756);
assert.equal(record.firstOrderResolved,752);
assert.equal(record.directRegressions,0);
assert.equal(record.linearRegressions,0);
assert.equal(coverage.resolvedCount,record.directResolved);
assert.equal(coverage.firstOrder.resolvedCount,record.firstOrderResolved);
assert.equal(record.directIntervals,1186);
assert.equal(record.physicalEndIntervals,0);
assert.equal(record.references.comparisons,12127);
assert.equal(record.references.roots,1186);
assert.equal(record.references.aboveFivePercent,10);
assert.ok(record.references.maxDifference<=1e-6);
assert.equal(record.references.governing.memberId,'C301');
assert.equal(coverage.trial.totals.missingLink,2208);
assert.equal(coverage.firstOrder.trial.totals.missingLink,1830);
assert.deepEqual(coverage.firstOrder.trial.firstOrderStatusForDirectNG,{'rc-stability':{OK:314,N_A:378}});
assert.deepEqual(record.browser.selected.checks,record.direct.trial.summary.counts);
assert.deepEqual(record.browser.firstOrder.counts,record.linear.trial.summary.counts);
assert.deepEqual(Object.keys(record.browser.saved).sort(),Object.keys(record.cliOutputs).sort());
assert.equal(Object.keys(record.cliOutputs).length,14);
assert.equal(record.cliOutputs['review.json'].sha256,ground.analysisFileSha256.direct);
assert.equal(record.cliOutputs['first-order.json'].sha256,ground.analysisFileSha256.first);
for(const v of [record.browser.saved,record.cliOutputs,record.comparisonOutputs,record.alternativeOutputs])
 for(const entry of Object.values(v)){
  assert.match(entry.sha256,/^[0-9a-f]{64}$/);
  assert.ok(Number.isSafeInteger(entry.bytes)&&entry.bytes>0);
 }
for(const stage of ['before','trial']){
 const prev=stage==='before',x=record.direct[stage],y=record.linear[stage],a=audit[stage];
 for(const p of [x,y,coverage[stage],coverage.firstOrder[stage],ties[stage]])assert.equal(p.sourceHash,audit.sourceHashes[stage]);
 assert.equal(ground.sourceHashes[stage],x.sourceHash);
 for(const [r,link,ng,na] of [[x,coverage[stage],prev?1448:692,3582],[y,coverage.firstOrder[stage],prev?752:0,3960]]){
  assert.deepEqual(r.coverage,{requiredRows:17010,additionalRows:0,entities:63,combinations:21});
  assert.deepEqual(r.summary.counts,{OK:17010-ng-na-999,NG:ng,N_A:na,NOT_CHECKED:999,WARN:0,FAILED:0});
  assert.deepEqual(link.counts,r.summary.counts);
  assert.equal(r.summary.total,17010);
  assert.equal(r.summary.aggregates,945);
  assert.equal(r.summary.independentGround,54);
 }
 for(const m of [ties[stage].direct,ties[stage].firstOrder]){
  assert.equal(m.memberCases,819);
  assert.equal(m.methodReviewCases,819);
  assert.equal(m.ngMemberCases,prev?441:0);
  assert.equal(m.subchecks,12915);
  for(const [key,value] of Object.entries(m.maxAbsDifference))assert.ok(value>=0&&value<=ties.absoluteTolerance[key],key);
 }
 assert.equal(a.combinations,21);
 assert.equal(a.extraCases,11);
 assert.equal(a.superpositions,16);
 assert.equal(a.columnAxes,36);
 assert.equal(a.activeQ,48);
 assert.equal(a.undefinedQ,60);
 assert.equal(a.envelopes,108);
 assert.equal(a.diaphragms.comparedFloors,63);
 assert.equal(a.diaphragms.comparedNodes,378);
 assert.equal(a.diaphragms.collectorTransfer,'NOT_CHECKED');
 assert.equal(a.footingTransfer.footingCombinations,126);
 assert.equal(a.footingTransfer.serviceScopes,18);
 assert.ok(a.maxQ>0&&a.maxEnvelope>=a.maxQ&&a.maxEnvelope<=.05);
 near(a.maxSlenderness,prev?19.2:3.6/(.30*.66));
 assert.deepEqual(Object.keys(a.maximumErrors).sort(),Object.keys(audit.tolerances).sort());
 for(const [key,limit] of Object.entries(audit.tolerances))assert.ok(limit>0&&a.maximumErrors[key]>=0&&a.maximumErrors[key]<=limit);
 for(const e of Object.values(a.footingTransfer.maximumErrors))assert.ok(e>=0&&e<=a.footingTransfer.absoluteTolerance);
}
assert.deepEqual(record.direct.trial.summary.ngByCheck,{'rc-stability':692});
near(audit.trial.maxQ,.00374060688578,1e-12);
near(audit.trial.maxEnvelope,.00400443920041,1e-12);
near(audit.trial.diaphragms.maxForceKN,35.06749,1e-4);
assert.equal(audit.trial.stability.directFlagsRetained,692);
assert.equal(audit.trial.stability.restrainedBeams,378);
assert.equal(ties.memberCases,3276);
assert.equal(ties.subchecks,51660);
assert.equal(ties.trial.geometry.directionsDependingOnCrossTies,36);
assert.equal(ties.sensitivity.totalBeamHoopStations.maximumFaceMargin,1326);
assert.equal(ties.sensitivity.endsWithProjectedPlaneOverlap.existing,42);
assert.equal(ties.sensitivity.endsWithProjectedPlaneOverlap.maximumFaceMargin,0);
assert.equal(ground.rowCounts.cases,504);
assert.equal(ground.checkedWidthLoadPairs,768);
assert.equal(ground.directExtrapolation,false);
assert.ok(ground.maxBoundarySearchDifference<1e-10);
assert.equal(trial.selected,false);
assert.equal(trial.contactComparison,'full-contact-only');
assert.equal(trial.baselineHash,record.direct.trial.sourceHash);
assert.notEqual(trial.sourceHash,trial.baselineHash);
assert.deepEqual(trial.detail,{footingWidth:3.2,divisions:{BX:74,BY:55}});
for(const [kind,name] of [['direct','direct'],['linear','first']]){
 const t=trial[kind],g=ground.observed['trial_'+name];
 assert.equal(g.groundPendingRows,54);
 assert.deepEqual(t.counts,record[kind].trial.summary.counts);
 assert.deepEqual(t.changes,[]);
 assert.deepEqual(t.adverseChanges,[]);
 assert.ok(t.equilibrium<=1e-6);
 near(t.minimumPressureKPa[0],g.minPressureKPa);
 near(t.minimumPressureKPa[1],kind==='linear'?1.70526859854:1.64095719469);
}
const w=ground.widths.filter(r=>r.stage==='trial');
assert.equal(w.length,4);
assert.deepEqual(w.map(v=>v.pairsBelowGap),[0,0,4,4]);
near(w[1].minStrength_kPa,trial.linear.minimumPressureKPa[1]);
near(w[1].firstZeroScale,1.0540944883023);
for(const k of ['before','trial']){
 const g=trial.geometry[k],base=k==='before';
 assert.equal(g.members.length,42);
 assert.equal(g.pairs.length,15);
 assert.equal(new Set(g.pairs.map(p=>p.id+'|'+p.peerId)).size,15);
 assert.equal(g.projectedCrossings,base?42:0);
 assert.equal(g.members.filter(p=>p.projectionCrosses).length,g.projectedCrossings);
 near(g.minimumPlanClearanceM,base ? .25 : .2);
 assert.equal(g.atBoundary,base?0:4);
 assert.equal(g.failedPairs,0);
 assert.equal(g.pairs.filter(p=>p.clearance===p.required).length,g.atBoundary);
 assert.ok(g.pairs.every(p=>p.status==='OK'&&!p.overlap&&p.clearance>=p.required&&p.required===.2));
 assert.ok(base?g.minimumProjectedGapM<0:g.minimumProjectedGapM>0);
}
for(const r of [linear,direct]){
 assert.equal(r.agreement,true);
 assert.equal(r.decisions,34020);
 for(const v of Object.values(r.maximumAbsoluteDifferences))assert.ok(Number.isFinite(v)&&v>=0&&v<1e-6);
}
assert.equal(direct.responses,42);
assert.equal(direct.intervalCsvIdentical,true);
assert.equal(direct.envelopeComponents,9828);
assert.ok(direct.maximumAbsoluteDifferences.barCoordinateM<=1e-10);
assert.ok(direct.maximumAbsoluteDifferences.ratio<=1e-8);
assert.equal(linear.designCases,42);
assert.equal(linear.supplementalCases,22);
assert.equal(linear.endComponents,29952);
assert.equal(linear.diaphragmNodes,756);
assert.equal(linear.footingContacts,252);
assert.deepEqual(linear.samples,{review:116802,screen:4108,reference:16,nodal:9216,drift:960,reactions:2304,actions:44928,contact:4284});
assert.equal(coverage.trial.totals.methodReview,3666);
assert.equal(coverage.firstOrder.trial.totals.methodReview,3288);
assert.equal(coverage.trial.totals.incomplete,999);
assert.equal(coverage.firstOrder.trial.totals.incomplete,999);
const boundaries=record.clearanceBoundary;
assert.equal(boundaries.cases,24000);
assert.equal(boundaries.comparisons,48000);
assert.equal(boundaries.directions,2);
assert.equal(boundaries.statusDiscrepancies,0);
assert.equal(boundaries.designTransferAllowed,false);
assert.deepEqual(boundaries.counts,{above:8433,below:5842,equal:9063,overlap:662});
assert.match(boundaries.inputHash,/^[0-9a-f]{64}$/);
assert.match(boundaries.moduleHash,/^[0-9a-f]{64}$/);
const work=read('paired-open.json');
assert.equal(work.scope,'rc33-paired-open-items-v1');
assert.equal(work.sourceHash,record.direct.trial.sourceHash);
assert.equal(work.disposition,'NG');
assert.equal(work.designTransferAllowed,false);
assert.equal(work.engineeringQualification,'NOT_ESTABLISHED');
assert.deepEqual([work.total,work.aggregate,work.independentGround],[999,945,54]);
for(const file of ['review.json','first-order.json','review-causes.csv'])assert.equal(work.inputs[file],record.cliOutputs[file].sha256);
assert.deepEqual(work.groups.map(x=>x.count),[378,314,108,99,18,12,10,6,18,18,18]);
assert.equal(work.groups.reduce((n,g)=>n+g.count,0),work.total);
for(const group of work.groups){
 assert.ok(group.firstOrderNG.length===0&&group.entities>0&&group.combinations>0);
 if(group.independentGround)assert.ok(group.check.startsWith('foundation-')&&group.count===18&&!group.direct.length&&!group.firstOrder.length);
 else assert.ok(group.check.endsWith('-code-compliance')&&group.direct.length>=2&&group.firstOrder.length>=1);
}
assert.equal(work.groups.reduce((n,g)=>n+g.count*g.direct.length,0),coverage.trial.totals.missingLink);
assert.equal(work.groups.reduce((n,g)=>n+g.count*g.firstOrder.length,0),coverage.firstOrder.trial.totals.missingLink);
assert.equal(work.groups.reduce((n,g)=>n+g.count*g.directNG.length,0),692);
assert.deepEqual(work.groups[0].firstOrder,['rc-confinement']);
for(const g of work.groups.slice(0,2)){
 assert.deepEqual(g.direct,['rc-confinement','rc-stability']);
 assert.deepEqual(g.directNG,['rc-stability']);
}
const axes=read('axis-changes.json');
assert.equal(axes.scope,'rc33-axis-changes-v1');
assert.equal(axes.sourceHash,record.direct.trial.sourceHash);
assert.equal(axes.reviewSha256,record.cliOutputs['review.json'].sha256);
assert.equal(axes.designTransferAllowed,false);
assert.equal(axes.engineeringQualification,'NOT_ESTABLISHED');
assert.equal(axes.disposition,'NG');
for(const k of ['before','trial']){
 const before=k==='before',a=axes[k];
 assert.deepEqual(a,{comparedAxes:1404,memberCases:before?696:692,exceedingAxes:before?940:928,
  intervals:before?1198:1186,firstZeroIntervals:before?1194:1186,physicalEndIntervals:before?4:0});
 assert.equal(a.memberCases,record.direct[k].summary.ngByCheck['rc-stability']);
}
assert.deepEqual([axes.newFailedCases,axes.resolvedCases,axes.increasedAxes,axes.increasedCases,
 axes.increasedMembers,axes.wider,axes.higher,axes.both],[0,4,170,164,25,154,160,144]);
assert.equal(axes.wider+axes.higher-axes.both,axes.increasedAxes);
for(const [table,size] of [[axes.byMember,25],[axes.byCombination,17]]){
 assert.equal(Object.keys(table).length,size);
 assert.ok(Object.values(table).every(n=>Number.isInteger(n)&&n>0));
 assert.equal(Object.values(table).reduce((n,x)=>n+x,0),axes.increasedAxes);
}
assert.deepEqual(axes.largestPeakIncrease.map(p=>[p.combo,p.member,p.axis]),
 [['MAX-EX-P','C301','Mz'],['MAX-EX-N','C311','Mz']]);
assert.deepEqual(axes.largestWidthIncrease.map(p=>[p.combo,p.member,p.axis]),
 [['MAX-WY-P','C310','My'],['MAX-WY-P','C300','My']]);
for(const p of [...axes.largestPeakIncrease,...axes.largestWidthIncrease]){
 assert.equal(p.trial_case_status,'NG');
 near(p.trial_peak_kNm-p.before_peak_kNm,p.change_peak_kNm);
 near(p.trial_width_mm-p.before_width_mm,p.change_width_mm);
 if(p.axis==='Mz')near(p.change_peak_kNm,.00686560929);
 else near(p.change_width_mm,1.2704036,1e-6);
}
const endpoints=read('direct-endpoints.json'),fine=read('direct-refinement.json'),geometry=read('geometry-check.json');
for(const report of [endpoints,fine,geometry]){
 assert.equal(report.ok,true);
 assert.equal(report.designTransferAllowed,false);
}
assert.equal(geometry.sourceHash,record.direct.trial.sourceHash);
assert.deepEqual([geometry.members,geometry.steel,geometry.joints,geometry.footings,geometry.footingSteel],[39,516,18,6,624]);
assert.equal(endpoints.scope,'rc33-fixed-frame-direct-endpoints-v1');
assert.equal(endpoints.engineeringQualification,'NOT_ESTABLISHED');
assert.match(endpoints.inputs,/^[a-f0-9]{64}$/);
const endpointScope={combinations:21,translations:1512,rotations:1512,supportComponents:756,endComponents:9828};
const endpointBytes=Object.values(endpoints.stages).reduce((n,s)=>n+s.coverage.bytes,0);
assert.equal(endpointBytes,902606);
assert.deepEqual(endpoints.coverage,{bytes:endpointBytes,...Object.fromEntries(Object.entries(endpointScope).map(([k,v])=>[k,3*v]))});
const tolerance={sectionProperties:1e-10,freeResidual:1e-7,relativeIncrement:1e-10,reactionForceKN:1e-6,
 reactionMomentKNm:1e-6,levelMovementM:1e-9,storeyDrift:1e-10,translationM:1e-9,rotationRad:1e-9,
 memberEndForceKN:1e-6,memberEndMomentKNm:1e-6,firstControlMomentKNm:1e-6,secondControlMomentKNm:1e-6};
assert.deepEqual(endpoints.absoluteTolerances,tolerance);
assert.deepEqual(fine.tolerances,tolerance);
assert.deepEqual(fine.failures,[]);
assert.deepEqual(fine.sourceHashes,audit.sourceHashes);
assert.ok(fine.fullRawCompared&&fine.responses===42);
assert.deepEqual(fine.amplification,{before:{ng:696,axes:940},trial:{ng:692,axes:928}});
assert.deepEqual(Object.keys(endpoints.stages).sort(),['alternative','before','trial']);
for(const [key,s] of Object.entries(endpoints.stages)){
 assert.equal(s.sourceHash,key==='alternative'?trial.sourceHash:audit.sourceHashes[key]);
 assert.deepEqual(s.coverage,{bytes:key==='before'?300568:301019,...endpointScope});
 assert.equal(s.stabilityNG,key==='before'?696:692);
 assert.equal(s.exceedingAxes,key==='before'?940:928);
 assert.deepEqual(Object.keys(s.maxAbsoluteDifferences).sort(),Object.keys(tolerance).sort());
 for(const [key,limit] of Object.entries(tolerance)){
  const value=s.maxAbsoluteDifferences[key];
  assert.ok(Number.isFinite(value)&&value>=0&&value<=limit,key);
 }
}
for(const [key,limit] of Object.entries(tolerance)){
 const value=fine.maximumErrors[key];
 assert.ok(Number.isFinite(value)&&value>=0&&value<=limit,key);
 near(value,Math.max(...['before','trial'].map(f=>endpoints.stages[f].maxAbsoluteDifferences[key])),1e-12);
}
const {maxAbsoluteDifferences,...mesh}=fine.meshSensitivity;
assert.deepEqual(mesh,{combinations:21,fineNG:692,fineAxes:928,comparedAxes:1404,axisChanges:0,additional:0,resolved:0});
for(const key of ['translationM','rotationRad','reactionForceKN','reactionMomentKNm','memberEndForceKN','memberEndMomentKNm']){
 assert.ok(Number.isFinite(maxAbsoluteDifferences[key])&&maxAbsoluteDifferences[key]>=0&&maxAbsoluteDifferences[key]<=tolerance[key],key);
}
console.log('PASS RC33 example evidence: 68040 decisions, 51660 subchecks, 29484 Direct end components, 15 pairs, 42 ends, 17+3 pages. NG, transfer disabled.');
