// Check the published synthetic record without fetching modules, user
// documents or native solvers. The optional full replay is in docs/elastic/RC34.md.
import assert from 'node:assert/strict';
import {verifySupplements} from './rc34-verify-supplements.mjs';
import {verifyTrialStudies} from './rc34-verify-trials.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {RC34_REQUEST} from '../../src/design/rc31/workflow.js';
import {RC34_VERSION} from '../../src/design/rc31/rc34Workflow.js';
import {DANB_TEMPLATE} from '../../src/report/danb/reportKit.js';
import {record} from '../../src/design/rc31/rc34ReferenceData.js';
import {cutIdentity,fingerprint} from '../../src/design/rc31/rc34Reference.js';

const root=process.argv[2]??'verification/evidence/rc34';
const raw=name=>readFileSync(join(root,name));
const json=name=>JSON.parse(raw(name+'.json'));
const sha=name=>createHash('sha256').update(raw(name)).digest('hex');
const isHash=v=>assert.match(v,/^[0-9a-f]{64}$/);
const near=(a,b,e=1e-8)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=e,String(a)+' vs '+b);
const positive=(v,max)=>assert.ok(Number.isFinite(v)&&v>=0&&v<=max,String(v)+' outside [0, '+max+']');
const files=["axes.csv","intervals.csv","summary.json","refinement.json","sway.json",
 "base-seismic.json","sensitivity.json","contact.json","plane.json","energy.json","influence.json",
 "agreement.json","checks.json","kds-sources.json","three-storey-danb.pdf","load-scale.json","slide.json","traction.json","length.json","restraint-detail.json","restraint-P.json","restraint-T.json","restraint-W.json","restraint-J0.json","restraint-S40.json","forces-detail.json","forces-S40.json","candidate-summary.json","J0-joint-layout.json","S40-joint-layout.json","S40-trial.json","J0-trial.json","S40-offset-panel.json","s40-review.json","s40-danb.pdf","tie-layout.json","forces-C675.json","restraint-C675.json","c675-mechanism.json","c675-review.json","grid-s40.json","grid-c675.json","moments-detail.json","moments-S40.json","moments-C675.json","scipy.json","c675-joints.json","c675-danb.pdf"].sort();
const run=json('run'),external=json('summary'),refinement=json('refinement');
assert.deepEqual(readdirSync(root).sort(),['run.json',...files].sort());
assert.deepEqual(Object.keys(run.files).sort(),files);
for(const file of files)assert.equal(sha(file),run.files[file],file);
assert.equal(run.version,RC34_VERSION);assert.deepEqual(run.request,RC34_REQUEST);
assert.equal(run.engineeringQualification,'NOT_ESTABLISHED');assert.equal(run.disposition,'REVIEW_REQUIRED');
assert.equal(run.selected,false);assert.equal(run.appliedToModel,false);
assert.equal(run.designTransferAllowed,false);assert.equal(run.fabricationApproved,false);
assert.equal(run.originalSelected,'trial');assert.equal(run.originalDisposition,'NG');
assert.equal(run.sourceHash,record.stages.detail.sourceHash);assert.equal(run.baselineHash,record.stages.trial.sourceHash);
for(const h of [run.digest,run.firstOrderDigest,run.scheduleHash,run.optionHash])isHash(h);
assert.deepEqual(run.report,{template:DANB_TEMPLATE,pages:31});
const pdf=raw('three-storey-danb.pdf').toString('latin1');
assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
assert.equal((pdf.match(/\/Type\s*\/Page\b/g)??[]).length,run.report.pages);
for(const name of ['s40-danb.pdf','c675-danb.pdf']){
 const pdf=raw(name).toString('latin1');
 assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
 assert.equal((pdf.match(/\/Type\s*\/Page\b/g)??[]).length,5);
}

assert.equal(sha('summary.json'),record.receipt);
assert.equal(external.format,'rc34-opensees-v1');
assert.equal(external.version,'3.8.0');assert.equal(external.designTransferAllowed,false);
assert.equal(external.engineeringQualification,'NOT_ESTABLISHED');
assert.deepEqual(external.eccentricity,record.eccentricity);
assert.deepEqual(external.releasedDiaphragmSensitivity,record.releasedDiaphragmSensitivity);
for(const name of ['axes.csv','intervals.csv'])assert.equal(sha(name),external.evidence[name]);

function table(file,n,size){
 const data=raw(file).toString('utf8').trim().split(/\r?\n/).slice(1).map(s=>s.split(','));
 assert.equal(data.length,n);assert.ok(data.every(r=>r.length===size));
 return data;
}
const axes=table('axes.csv',4212,12),zones=table('intervals.csv',3570,22);
const key=r=>r.slice(1,4).join('|');
function verifyExternal(stage){
 const s=external.stages[stage],saved=record.stages[stage],initial=stage==='before';
 const a=axes.filter(r=>r[0]===stage),z=zones.filter(r=>r[0]===stage);
 assert.equal(a.length,1404);assert.equal(new Set(a.map(key)).size,a.length);
 assert.equal(new Set(a.map(r=>r[1])).size,18);assert.equal(new Set(a.map(r=>r[2])).size,39);
 const failures=new Set(a.filter(r=>+r[6]>0).map(r=>r[1]+'|'+r[2]));
 const byAxis=new Map(a.map(r=>[key(r),{mesh:+r[4],expected:+r[6],seen:new Set()}]));
 for(const r of a){
  assert.ok(['My','Mz'].includes(r[3])&&[4,6,8].includes(+r[4]));
  assert.equal(r[5],+r[6]?'NG':'OK');assert.equal(r[11],failures.has(r[1]+'|'+r[2])?'NG':'OK');
  assert.ok(r.slice(7,11).every(x=>x!==''&&Number.isFinite(+x)&&+x>=0));
 }
 let width=0,maxWidth=0,maxExcess=0;
 const actions=[];
 for(const r of z){
  const id=key(r),axis=byAxis.get(id),ix=+r[4];
  assert.ok(axis&&ix>0&&ix<=axis.expected&&!axis.seen.has(ix)&&axis.mesh===+r[5]);
  axis.seen.add(ix);
  const [start,end,extra,station]=[r[6],r[7],r[10],r[11]].map(Number);
  assert.ok(start>=0&&end>start&&extra>0&&station>=start-1e-9&&station<=end+1e-9);
  near(start,+r[12],1e-6);near(end,+r[13],1e-6);near(extra,+r[14],1e-6);near(station,+r[15],1e-6);
  width+=end-start;maxWidth=Math.max(maxWidth,end-start);maxExcess=Math.max(maxExcess,extra);
  const values=r.slice(16);assert.ok(values.every(x=>x!==''&&Number.isFinite(+x)));
  const [N,Vy,Vz,T,My,Mz]=values.map(Number);
  actions.push({comboId:r[1],memberId:r[2],axis:r[3],index:ix,N,Vy,Vz,T,My,Mz});
 }
 for(const v of byAxis.values())assert.equal(v.seen.size,v.expected);
 const counts={memberCasesCompared:702,axesCompared:1404,memberCases:failures.size,exceedingAxes:a.filter(r=>+r[6]>0).length,
  intervals:z.length,firstZeroIntervals:z.filter(r=>r[8]==='True').length,physicalEndIntervals:z.filter(r=>r[9]==='True').length};
 assert.deepEqual(counts,s.strength);
 assert.deepEqual([counts.memberCases,counts.exceedingAxes,counts.intervals,counts.firstZeroIntervals,counts.physicalEndIntervals],
  initial?[696,940,1198,1194,4]:[692,928,1186,1186,0]);
 assert.equal(s.physicalResults.directCases,21);assert.equal(s.physicalResults.firstOrderCases,21);
 assert.ok(s.physicalResults.maxSecondOrderTranslationChangeM>0);
 for(const [k,value] of Object.entries(s.absoluteMax)){
  assert.ok(s.comparisons[k]>0);positive(value,external.absoluteTolerances[k]);
 }
 if(initial)return;
 const bins=fingerprint(a.map(r=>[key(r),+r[6],+r[4],r[11],...r.slice(7,11).map(Number)]),
  z.map(r=>[key(r)+'|'+r[4],r[8]==='True',r[9]==='True',+r[6],+r[7],+r[10],+r[11]]));
 for(const [k,v] of Object.entries(bins))assert.equal(v,saved[k]);
 assert.equal(cutIdentity({rows:actions}),saved.actions);
 assert.deepEqual(s.strength,saved.strength);assert.equal(s.sourceHash,saved.sourceHash);
 assert.deepEqual(s.absoluteMax,saved.absoluteMax);assert.equal(s.comparisons.cutForceKN,3558);
 const t=refinement.stages[stage==='detail'?'detail':'selected'];
 assert.equal(t.sourceHash,s.sourceHash);assert.equal(t.cases.length,108);
 for(const name of ['memberSetsUnchanged','axisSetsUnchanged','intervalCountsByAxisUnchanged','intervalFlagsUnchanged',
  'allIncludeFirstZero','allEndsWithinLimit','allSignedPeaksWithinLimit'])assert.equal(t[name],true,name);
 for(const mesh of refinement.divisions){
  const rows=t.cases.filter(r=>r[1]===mesh);
  assert.equal(rows.length,18);assert.equal(new Set(rows.map(r=>r[0])).size,18);
  const sums=Array.from({length:14},(_,j)=>rows.reduce((n,r)=>n+r[2+j],0));
  assert.deepEqual(sums,[692,314,378,928,1186,1186,0,0,0,0,0,0,0,0]);
  const meshTotal=t.totals[mesh];
  near(rows.reduce((n,r)=>n+r[16],0),meshTotal.totalWidthM);
  near(Math.max(...rows.map(r=>r[17])),meshTotal.maxWidth.widthM);
  near(Math.max(...rows.map(r=>r[18])),meshTotal.maxExcess.excessKNm);
 }
 near(width,t.totals.application.totalWidthM,1e-6);
 near(maxWidth,t.totals.application.maxWidth.widthM,1e-6);near(maxExcess,t.totals.application.maxExcess.excessKNm,1e-6);
 positive(t.changes['16to24'].widthM.absolute,.000001);
}
assert.equal(refinement.designTransferAllowed,false);assert.equal(refinement.methodReviewRequired,true);
assert.deepEqual(refinement.divisions,[4,6,8,12,16,24]);assert.equal(refinement.independentSolves,432);
for(const key of ['before','trial','detail'])verifyExternal(key);

const s=run.summary;
assert.equal(s.candidateBoundsMet,false);
assert.equal(Object.keys(s.protectedChecks).length,17);
assert.deepEqual(Object.entries(s.protectedChecks).filter(([,v])=>v!==true),[['eccentricEndLimit',false]]);
const eccentric=s.eccentric;
assert.deepEqual([eccentric.cases,eccentric.ng,eccentric.axes,eccentric.ngAxes,eccentric.intervals,eccentric.zeroes,
 eccentric.endCount,eccentric.columnEnds,eccentric.endExcess,eccentric.peakExcess,eccentric.overFive,
 eccentric.onlyEnds,eccentric.zeroAndEnd,eccentric.other,eccentric.signReversals],[624,624,1248,844,1004,996,2496,1152,8,0,18,8,0,0,0]);
assert.equal(eccentric.designTransferAllowed,false);
assert.equal(eccentric.methodReviewRequired,true);
assert.ok(eccentric.largest.ratio>1.55&&eccentric.largest.ratio<1.56);
assert.deepEqual(s.pending,{source:999,computed:927,open:72,directNGIncluded:692,reclassified:0,externalGround:54});
assert.deepEqual([s.direct.NG,s.direct.NOT_CHECKED,s.linear.NG,s.linear.NOT_CHECKED],[692,999,0,999]);
assert.deepEqual([s.previous.clearSpanReview,s.magnification.clearSpanReview,s.magnification.linked],[216,0,692]);
assert.deepEqual([s.magnification.axes,s.magnification.minimumControls,s.magnification.rawExcess],[648,144,140]);
assert.deepEqual([s.redistribution.duplicateTransferExceeded,s.redistribution.torsionExceeded],[41,0]);
assert.deepEqual([s.cuts.detail.cases,s.cuts.detail.stations,s.cuts.detail.met],[692,1186,1186]);
assert.deepEqual([s.restraint.observed,s.restraint.exceptions,s.restraint.noShearExceptions],[48,8,6]);
assert.deepEqual([s.joints.panelCases,s.joints.anchorage.noShorteningEnds,s.joints.anchorage.throughPairs],[648,336,60]);
assert.deepEqual([s.detailing.quantity.levels,s.detailing.quantity.ties,s.detailing.hookContacts],[1920,8928,17856]);
assert.deepEqual([s.service.computed,s.service.sustained,s.foundation.externalGround],[54,18,54]);
assert.equal(s.matchedOpenSees,true);near(s.joints.panel.ratio,.94612467258);
near(s.cuts.detail.section,.13794478684);near(s.cuts.detail.shear,.43914761144);
near(s.foundation.contactLimitMm,14.37435287110);near(s.magnification.maxDelta,1.00965773278);
for(const m of ['maxFloorRatio','maxDriftRatio','maxTheta','maxEdgeTheta','maxDriftRatioBound'])
 near(s.seismic[m],external.eccentricity[m],1e-9);

const base=json('base-seismic'),ties=json('sensitivity'),sway=json('sway'),contact=json('contact');
for(const v of [sway,base,ties,contact]){
 assert.equal(v.sourceHash,run.sourceHash);assert.equal(v.designTransferAllowed,false);
}
assert.equal(sway.assumedK,null);
assert.deepEqual([sway.summary.undefinedQ,sway.summary.undefinedQOverFive,sway.summary.zeroShearWithGravityDrift],[60,6,15]);
near(sway.summary.maxObservedQ,s.magnification.maxQ);
positive(sway.summary.maxRecomputedError.interactionClosure,1e-7);
assert.equal(base.summary.solves,32);assert.equal(base.summary.compared,1152);
assert.deepEqual(base.summary.signedMatches,{positive:672,negative:480,zero:0});
positive(base.summary.maxForceDifferenceKN,1e-6);positive(base.summary.maxMomentDifferenceKNm,1e-6);
assert.equal(ties.scheduleHash,run.scheduleHash);assert.equal(ties.fabricationApproved,false);
assert.equal(ties.anchorage.zeroShorteningEnds,336);assert.equal(ties.appliedToModel,false);
assert.equal(contact.reviewDigest,run.digest);assert.equal(contact.servicePressure,3120);
assert.equal(contact.structure,2040);assert.equal(contact.originalServiceScopes,18);
assert.deepEqual([s.pressure.centralNominal.partial,s.pressure.total.partial,s.option.partial,s.option.checked],[4,60,0,2040]);
assert.equal(contact.independent.all.partial,60);assert.equal(contact.alternative.summary.all.partial,0);
assert.equal(s.option.widthMm,4240);assert.equal(s.option.regenerated,4);
near(contact.independent.all.minTrialKPa.value,s.pressure.total.minimum.trialMinKPa);
near(contact.alternative.summary.all.minTrialKPa.value,s.option.minimum.trialMinKPa);
near(contact.alternative.summary.all.maxGrossKPa.value,s.option.maximum.qMaxKPa);
assert.deepEqual(contact.placement.mats.map(a=>a.count),[22,28,32,56]);
assert.equal(contact.risks.inputSpacingMm,225);
assert.ok(contact.risks.former.every(v=>v.intersects)&&contact.risks.regenerated.every(v=>!v.intersects));
const extension=contact.risks.extension;
assert.ok(contact.risks.unchangedNominalGrid&&extension.previousAtTwoPointFiveMm< -4.88);
assert.deepEqual([extension.previousCount,extension.bottomCount,extension.bottomSpacingMm],[70,56,115]);
near(extension.atTwoPointFiveMm,1.35);near(extension.atEndFiftyMm,-23.65);
near(extension.pitchMm,3178/48);
for(const diff of Object.values(contact.errors))positive(diff,1e-7);
for(const ratio of Object.values(contact.maxima))positive(ratio,1);

const scale=json('load-scale');
assert.equal(scale.version,'rc34-load-scale-v1');
assert.equal(scale.sourceHash,run.sourceHash);
assert.equal(scale.openSees,external.version);
assert.equal(scale.designTransferAllowed,false);assert.equal(scale.reducedLoadsForDesign,false);
assert.equal(scale.independentSolves,144);
assert.deepEqual([scale.criterion.limit,scale.criterion.absoluteKNm,scale.criterion.relative],[1.4,1e-9,1e-9]);
assert.deepEqual(scale.rows.map(x=>x.lambda),[1,.5,.25,.1]);
assert.equal(new Set(scale.rejectedFaults).size,10);
for(const v of Object.values(scale.applicationMaxDifference))positive(v,1e-7);
for(const {actual:a,normalized:b} of scale.rows){
 assert.deepEqual([a.memberCases,a.columnCases,a.beamCases,a.exceedingAxes,a.intervals,a.firstZeroIntervals],
  [692,314,378,928,1186,1186]);
 assert.deepEqual([a.physicalEndIntervals,a.endExceedances,a.signedPeakExceedances],[0,0,0]);
 near(b.totalWidthOverLambdaM,1.418,.004);near(b.maxWidthOverLambdaM,.03048,.00003);
 near(b.maxExcessOverLambdaSquaredKNm,.2375,.0005);
}
const diagnostic=scale.rows[0].toleranceSensitivity.zeroAbsolute;
assert.equal(diagnostic.addedAxes,400);assert.equal(diagnostic.affectedAxesBothPeaksWithinDefaultAbsTol,400);
positive(diagnostic.largestSuchPeakKNm,1e-9);
assert.equal(scale.rows.at(-1).toleranceSensitivity.coarser.memberCases,684);
assert.ok(scale.summary.fullLoadCompatible&&scale.summary.analyticToyVerified&&scale.summary.sameMemberAndAxisSets);

const slide=json('slide');
assert.deepEqual([slide.sourceHash,slide.reviewDigest,slide.optionHash],[run.sourceHash,run.digest,run.optionHash]);
assert.ok(!slide.designTransferAllowed&&!slide.soilApproved);
assert.deepEqual([slide.B,slide.L,slide.h,slide.all.count],[4.24,3.178,.585,1560]);
near(slide.all.qMin[0],s.option.minimum.trialMinKPa);
near(slide.all.qMax[0],s.option.maximum.qMaxKPa);
near(slide.all.translation[0],.130226912);
near(slide.all.pressureRatio[0],.142171831);
near(slide.all.muLower[0],.13057875567);
near(slide.all.muUpper[0],.13057890022);
assert.deepEqual(slide.levels.map(r=>r.m),[16,48,128]);
assert.deepEqual(slide.all.muUpper.slice(1),['ASD-15-EY-NEG-N5','N002',-10,10]);
assert.ok(slide.all.translation[0]<slide.all.muLower[0]&&slide.all.muLower[0]<=slide.all.muUpper[0]&&
 slide.all.muUpper[0]<=slide.all.appCouple[0]);
for(const m of [slide.shearResidualKN,slide.torsionResidualKNm])positive(m,1e-8);
near(slide.all.normalMargin[0],10.093402,1e-5);
near(slide.all.extraVector[0],4.277879,1e-5);

const traction=json('traction');
assert.equal(traction.over,32);assert.equal(traction.over,slide.all.appOverOne);
assert.equal(traction.count,1560);positive(traction.err,1e-9);
assert.equal(traction.optionHash,run.optionHash);assert.equal(traction.sourceHash,run.sourceHash);
near(traction.app,slide.all.appAffine[0]);near(traction.couple,slide.all.appCouple[0]);
near(traction.app,2.57240450,1e-6);near(traction.couple,.141498853);

const lengthStudy=json('length');
assert.equal(lengthStudy.sourceHash,run.sourceHash);
assert.equal(lengthStudy.methodReviewRequired,true);
assert.ok(!lengthStudy.kAccepted&&!lengthStudy.bracingAccepted&&!lengthStudy.designTransferAllowed);
assert.equal(lengthStudy.directStabilityRetained,692);
assert.equal(lengthStudy.endStudy.undefinedQCount,60);
assert.equal(lengthStudy.provenance.officialRows,360);
assert.equal(lengthStudy.provenance.verifiedPublicCaptureSHA256,'a278a7529bf5e54a07a13af254ef1d0e956a51ac64ec5d3c9c0a907d2ad20d2d');
for(const method of ['chart','legacy'])assert.equal(lengthStudy.lengthSummary[method].over22Clear,36);
assert.equal(lengthStudy.buckling.meshes[8].states,36);
near(lengthStudy.buckling.meshes[8].minLambda,270.5146886,1e-5);
positive(lengthStudy.buckling.meshes[8].maxRelativeChangeFromPrevious,.00021);
const trialHashes={detail:run.sourceHash,C675:'9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3',...{"P":"11108a4337a04f6b585beb53ad72f0762f226cd2c0ecd7186ca42ec53288f97d","T":"c32254a2d2e8b5941e947f7a53d9b0887ead7a9eb1ed0c5ba2344ad607897372","W":"bbc152135fae54cb14c02106d0c8261d75d01be22a1f3ebd2f8312449734ca8e","J0":"82f3e48e7b7191d62195992bb160cd5d05d78dc68d135e3ede722cbf81b4acda","S40":"8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358"}};
const nominalEnds={detail:[8,18,8,0],P:[0,14,0,252],T:[0,14,0,0],W:[0,14,0,0],J0:[0,0,0,126],S40:[4,8,0,0],C675:[4,0,0,0]};
for(const [key,[basic,shift,above,extra]] of Object.entries(nominalEnds)){
 const trial=json('restraint-'+key);
 assert.equal(trial.trial,key);
 assert.equal(trial.sourceHash,trialHashes[key]);
 assert.equal(trial.selected,false);assert.equal(trial.designTransferAllowed,false);
 assert.equal(trial.engineeringQualification,'NOT_ESTABLISHED');assert.equal(trial.methodReviewRequired,true);
 const detailNG=extra?{'joint-confinement':extra,'joint-hoop-detail':extra}:{};
 for(const method of ['direct','linear']){
  const p=trial[method],direct=method==='direct';
  assert.deepEqual(p.ngByCheck,direct?{...detailNG,'rc-stability':692}:detailNG);
  assert.equal(p.counts.NG,(direct?692:0)+2*extra);
  assert.equal(p.counts.NOT_CHECKED,999);assert.equal(p.counts.FAILED,0);
  assert.equal(Object.values(p.counts).reduce((a,b)=>a+b,0),17010);
 }
 const {centredComparison:center,offsetComparison:off}=trial;
 assert.equal(center.sourceHash,trial.sourceHash);
 assert.equal(center.comparisons.endMomentKNm,9828);assert.equal(off.comparisons.endMomentKNm,3744);
 assert.equal(off.verifiedReportAxes,key==='detail'?1248:0);
 for(const p of [center,off]){
  assert.equal(Object.keys(p.absoluteMax).length,11);
  for(const [field,v] of Object.entries(p.absoluteMax)){
   assert.ok(p.comparisons[field]>0);
   positive(v,external.absoluteTolerances[field]);
  }
 }
 assert.equal(off.overLimit.length,above);assert.equal(off.overFive.length,shift);
 assert.deepEqual(Object.keys(trial.meshes),['4','8','12']);
 for(const m of Object.values(trial.meshes)){
  assert.deepEqual([m.strength.overFive,m.eccentric.overFive],[basic,shift]);
  for(const [part,n] of [['strength',18],['service',3],['eccentric',16]]){
   const g=m[part];
   assert.equal(g.columnEnds,72*n);assert.equal(g.combinations,n);
   assert.equal(g.finiteRatioEnds+g.undefinedRatioEnds+g.bothTiny,g.columnEnds);
   assert.ok(Number.isFinite(g.maxFiniteRatio.ratio));
   for(const residual of Object.values(g.maxResiduals))positive(residual,1e-6);
  }
  const x=m.strength.amplification,y=m.eccentric.amplification;
  assert.deepEqual([x.checked,x.cases,x.firstZeroIntervals,x.intervals,x.endsOverLimit.length],
   [702,692,center.strength.intervals,center.strength.intervals,0]);
  assert.deepEqual([y.checked,y.cases,y.firstZeroIntervals,y.intervals,y.endsOverLimit.length],
   [624,624,off.intervals-above,off.intervals,above]);
  assert.equal(x.signedPeaksOverLimit.length+y.signedPeaksOverLimit.length,0);
 }
 if(['J0','S40','C675'].includes(key)){
  const a=trial.sensitivity,bad=key==='J0';
  assert.equal(a.continuousQualification,false);assert.equal(a.designTransferAllowed,false);
  assert.equal(a.scaledAction,'E');assert.equal(a.mesh,8);
  assert.equal(a.solves,68*a.counts.length);assert.equal(a.counts.length,bad?9:7);
  assert.equal(a.linearZeros.length,bad?8:0);
  for(const v of a.linearZeros)assert.ok(v.overLimit&&Math.abs(v.first)<1e-9&&Math.abs(v.second)>.004);
  for(const scale of [.99,.999,.9999,1,1.0001,1.001,1.01]){
   const g=a.counts.find(v=>v.scale===scale);
   assert.equal(g.strength.ends,1296);assert.equal(g.eccentric.ends,1152);
   assert.equal(g.strength.overLimit,0);
   assert.equal(g.eccentric.overLimit,bad&&scale===1.001?8:0);
   if(key==='C675')assert.deepEqual([g.strength.overFive,g.eccentric.overFive],[4,0]);
   if(scale===1){
    assert.equal(g.strength.overFive,basic);assert.equal(g.eccentric.overFive,shift);
    assert.equal(g.strength.oppositeSigns+g.eccentric.oppositeSigns,bad?6:0);
    assert.equal(g.strength.bothTiny+g.eccentric.bothTiny,bad?0:60);
   }
  }
 }
}
verifyTrialStudies({json,sha,trialHashes,positive,near,isHash});
verifySupplements({json,trialHashes,near,positive,isHash});
// Repeat these checks on intentionally altered copies, never the files.
function trialMisstatementTests(){
 const mutations=[
  ['forces-detail',v=>{v.ends[0].physicalEnd=false;}],
  ['forces-detail',v=>{v.comparisons--;}],
  ['forces-detail',v=>{v.sectionMethodIndependentlyQualified=true;}],
  ['forces-S40',v=>{delete v.absoluteMax.Vy;}],
  ['candidate-summary',v=>{v.studies.J0.cases.direct.originalNG['rc-stability']=0;}],
  ['candidate-summary',v=>{v.withOffsets.P.linear.memberAxes--;}],
  ['S40-trial',v=>{v.fabricationApproved=true;}],
  ['J0-joint-layout',v=>{v.review[0].original.witness.lowerBound=0;}],
  ['S40-offset-panel',v=>{v.confinement.byNominalLegCount['4'].exceed=0;}],
  ['s40-review',v=>{v.pending.open=72;}],
  ['s40-review',v=>{v.alternatives.originalReclassified=108;}],
  ['s40-review',v=>{v.alternatives.expanded.serviceBasis='direct';}],
  ['s40-review',v=>{v.alternatives.plan.siteConfirmed=true;}],
  ['s40-review',v=>{delete v.alternatives.expanded.peaks.punching;}],
  ['s40-review',v=>{v.alternatives.replay.compared--;}],
  ['s40-review',v=>{v.alternatives.replay.excluded.bearing={OK:2040};}],
  ['s40-review',v=>{v.alternatives.sensitivity.atEndFiftyMm=0;}],
  ['tie-layout',v=>{v.status='OK';}],
  ['tie-layout',v=>{v.books.s40.proposals[3].farCoreMargin=5;}],
  ['tie-layout',v=>{v.books.base.proposals[3].eligibleCT[0]=['CT1'];}],
  ['moments-detail',v=>{v.sameCombinationRuleRetained=false;}],
  ['moments-detail',v=>{v.runs[1].combined.signed.intervals=0;}],
  ['moments-detail',v=>{v.sectionChecks.combined.ties.met--;}],
  ['moments-C675',v=>{v.sectionChecks.combined.individual.met--;}],
  ['moments-S40',v=>{v.signedInteractionVerified=true;}],
  ['scipy',v=>{v.models[0].native[0].signed.positions.inside=0;}],
  ['c675-joints',v=>{v.modes.linear.compared.unmatched++;}],
  ['c675-joints',v=>{v.legs[4].exceed=0;}],
  ['c675-mechanism',v=>{v.runs[2].overFive=0;}],
  ['c675-review',v=>{v.pending.computed=927;}],
  ['c675-review',v=>{v.alternatives.originalReclassified=108;}],
  ['grid-s40',v=>{v.options.dnn.detail.fixedEdge=1;}],
  ['grid-c675',v=>{v.options.d00.detail.fixedExtension=10;}],
  ['grid-c675',v=>{v.options.dpp.supplemental.partial=1;}],
  ['grid-c675',v=>{v.soilApproved=true;}],
  ['grid-c675',v=>{delete v.options.dpp.strength.peakRatios.distribution;}],
  ['forces-C675',v=>{v.criticalStations--;}]
 ];
 for(const [name,mutate] of mutations){
  const copy=json(name);
  mutate(copy);
  const check=/^(?:tie-layout|moments-|scipy|c675-|grid-)/.test(name)?verifySupplements:verifyTrialStudies;
  assert.throws(()=>check({json:id=>id===name?copy:json(id),sha,trialHashes,positive,near,isHash}),
   {code:'ERR_ASSERTION'},name);
 }
 return mutations.length;
}
assert.equal(trialMisstatementTests(),37);
const kd=json('kds-sources');
assert.deepEqual(kd.rows.map(r=>r.code),['KDS 14 20 10','KDS 14 20 20','KDS 14 20 22','KDS 14 20 52','KDS 14 20 80']);
assert.equal(kd.rows.reduce((n,r)=>r.rows+n,0),1738);
for(const r of kd.rows){
 isHash(r.publicSha256);isHash(r.localSha256);assert.equal(r.rows,r.localRows);assert.deepEqual(r.diff,[]);
}

const plane=json('plane'),energy=json('energy'),influence=json('influence');
for(const v of [plane,energy,influence]){
 assert.equal(v.sourceHash,run.sourceHash);assert.equal(v.designTransferAllowed,false);assert.equal(v.methodReviewRequired,true);
}
for(const method of ['direct','linear']){
 const r=plane[method];
 assert.deepEqual([r.memberCases,r.sectionSignCases,r.planes,r.panelCases,r.beamBarEnds],[1026,2052,36,648,456]);
 positive(r.maxDifferences.panel,1e-7);
}
assert.equal(energy.application.solutions,36);
assert.deepEqual(Object.keys(energy.summary.meshes),['1','4','6','8']);
positive(energy.application.maxDifferences.amplification,1e-9);
assert.ok(energy.summary.reportedMeshMaxAmplification>1&&energy.summary.reportedMeshMaxAmplification<1.004);
assert.equal(influence.application.rows,378);
for(const v of Object.values(influence.application.maxAbsoluteDifference))positive(v,1e-7);

const agreement=json('agreement');
assert.deepEqual(Object.keys(agreement).sort(),['chrome','edge']);
for(const v of Object.values(agreement)){
 const b=v.browser;
 assert.deepEqual(b.sibling,{identical:34,comparedWithoutSavedAt:['before-book.json','detail-book.json','selected-book.json']});
 assert.equal(v.model.changedBarCoordinates,168);
 positive(v.model.maxDifferenceM,1e-9);
 assert.ok(b.ok&&b.originalPreserved&&b.version&&b.pages===31&&b.saved===37);
 assert.deepEqual(b.errors,[]);assert.deepEqual(b.request,RC34_REQUEST);
 isHash(b.candidate.digest);isHash(b.candidate.sourceHash);
 assert.deepEqual(b.candidate.summary,s.pending);
 assert.deepEqual(b.candidate.inventory,{zones:1186,eccentric:1248,member:702,ties:57,joint:36,
  base:126,pressure:1560,option:2040,service:54,restraint:108,open:999});
 for(const r of [v.direct,v.linear,v.detail]){
  assert.equal(r.agreement,true);assert.equal(r.decisions,34020);assert.equal(r.designTransferAllowed,false);
 }
 assert.equal(v.direct.disposition,'NG');
 assert.equal(v.linear.disposition,'REVIEW_REQUIRED');
 assert.equal(v.detail.disposition,'REVIEW_REQUIRED');assert.equal(v.detail.stations,2372);
 assert.equal(v.detail.physicalComponents,9828);
 assert.ok(v.detail.samples.optionStrength>=20400&&v.detail.samples.contact>=15600);
 assert.deepEqual(v.detail.candidateLedger,s.pending);
}
const checks=json('checks');
assert.equal(checks.sourceHash,run.sourceHash);
assert.equal(checks.reviewDigest,run.digest);
assert.equal(checks.designTransferAllowed,false);
assert.equal(checks.joints.replayed,2);assert.equal(checks.joints.sourceHash,run.sourceHash);
assert.ok(checks.joints.boundaryTests>0);
assert.equal(checks.service.analyticTests,22);assert.ok(checks.service.negativeInputs>0);
assert.equal(checks.placement.scheduleHash,run.scheduleHash);
assert.ok(checks.negative.negative>=18);assert.equal(checks.base.geometryAlternatives,5);
console.log('RC34 evidence verified. Direct NG 692. Supplementary computations 927/999. External review required.');
