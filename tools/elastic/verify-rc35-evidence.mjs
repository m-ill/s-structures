// Sealed small comparisons. No analysis binary, user input or remote fetch.
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {footingRecord} from '../../src/design/rc31/rc35FoundationRecord.js';
import {matches35} from '../../src/ui/rc35/overview.js';

const path=new URL('../../verification/evidence/rc35/',import.meta.url);
const read=name=>readFileSync(new URL(name,path));
const sha=data=>createHash('sha256').update(data).digest('hex');
const load=name=>JSON.parse(read(name+'.json'));
const eq=(a,b)=>assert.deepEqual(a,b);
const near=(a,b,tol=1e-7)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol,a+' vs '+b);
const keys=Object.keys;
const files=['additional.json','r35-danb.pdf','detail-R35.json','tolerance-R35.json','footings-R35.json',
 'band-R35.json','balance-R35.json'];
const series=['review','opensees','length','peaks','transfer','continuum','support'];
for(const t of keys(RC35_FRAMES))for(const name of series)files.push(name+'-'+t+'.json');
function sealed(){
 const manifest=read('manifest.json');
 assert.equal(sha(manifest),'3c27919a33159f504f3112234b1df2c79094769266b7cd41501ae5f7f1a7f97d');
 const data=JSON.parse(manifest);
 eq(readdirSync(path).sort(),[...files,'manifest.json'].sort());
 eq(keys(data).sort(),files.sort());
 for(const name of files){
  const bytes=read(name);
  eq(data[name],{bytes:bytes.length,sha256:sha(bytes)});
  assert.ok(bytes.length<(name.endsWith('.pdf')?350000:25000),name);
 }
 const pdf=read('r35-danb.pdf').toString('latin1');
 assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
 eq(pdf.match(/\/Type\s*\/Page\b/g)?.length,11);
 eq(load('additional').length,66);
}
function common(q,t){
 eq([q.sourceHash,q.trial,q.designTransferAllowed],[RC35_FRAMES[t],t,false]);
 for(const key of ['groundVerified','fabricationApproved','selected','appliedToModel','qualifiedSeismicCredit',
  'stabilityFactorsVerified','bracingAccepted','kAccepted','pmmMaximumEstablished']){
  if(Object.hasOwn(q,key))eq(q[key],false);
 }
 if(Object.hasOwn(q,'sourceRowsReclassified'))eq(q.sourceRowsReclassified,0);
 if(Object.hasOwn(q,'engineeringQualification'))eq(q.engineeringQualification,'NOT_ESTABLISHED');
 if(Object.hasOwn(q,'methodReviewRequired'))eq(q.methodReviewRequired,true);
}
function validate(t,{review,opensees:o,length:l,peaks:p,transfer:h,continuum:c,support:b}){
 const {frame:r,station:d}=review,s=r.summary,a=s.direct;
 for(const q of [r,d,o,l,p,h,c,b])common(q,t);
 eq([r.status,d.status,l.status,p.status,b.status],
  ['REVIEW_REQUIRED','REVIEW_REQUIRED','NOT_CHECKED','NOT_CHECKED','NOT_CHECKED']);
 eq([r.divisions,o.mesh,b.mesh],[8,8,8]);
 eq([s.cases,s.memberCases,s.storyDirections,s.qCount,s.qUnavailable,s.unexcited],
  [100,3900,600,264,336,174]);
 eq([s.bracedChecks,s.shortBraced,s.mcAboveRaw,s.mcMinimumAbove],[3600,3600,732,732]);
 eq([r.geometry.axes,r.geometry.shortUnbraced],[36,0]);
 assert.ok(r.geometry.k[0]>=1&&r.geometry.slenderness[0]>22&&s.equilibrium<1e-7&&s.axialResidual<1e-7);
 const width=t==='R35'||t==='C675'?.675:.66;
 assert.ok(matches35({...r,geometry:[{h:width}]}));
 for(const field of ['intervalIdentitySha256','columnFiveIdentitySha256']){
  eq(l[field],o[field]);eq(o[field],r[field]);assert.match(r[field],/^[0-9a-f]{64}$/);
 }
 eq(l.coverage,{cases:100,memberCases:3900,zones:a.intervals,overLimit:a.memberCases,originalCases:34,
  additionalCases:66,columnAxes:36,storyRows:600,endPairs:15600});
 eq([l.bracingAccepted,l.kAccepted,p.pmmMaximumEstablished],[false,false,false]);
 eq([h.solver,o.solver,b.external.solver],Array(3).fill('OpenSees 3.8.0'));
 eq([o.transfer.sha256,h.sha256.additional,h.sha256.length],[h.sha256,sha(read('additional.json')),c.sha256.length]);
 eq([h.dofs,h.combinations,h.memberComponents,h.counts.deltaS],[54,100,46800,600]);
 const v=o.coverage;
 eq([v.storyDirections,v.columnEndPairs,v.memberEndPairs,v.qCount,v.qUnavailable,v.zeroShearDrift,v.five,v.fiveWithoutQ],
  [600,7200,15600,264,336,s.zeroShearMovement,s.five,s.fiveZeroShear]);
 near(v.qMax,s.qMax,1e-10);
 function covered(row,g){
  const m=g.direct;
  eq([row.combinations,row.checked,row.cases,row.axes,row.intervals,row.firstZeroIntervals,
   row.signedPeaksOverLimit,row.endsOverLimit,row.columnEnds,row.beamEnds],
   [g.cases,g.memberCases,m.memberCases,m.axes,m.intervals,m.zeroes,m.peakExceeds,m.ends,m.columnEnds,m.beamEnds]);
  eq(row.failedBeams+row.failedColumns,row.cases);
  eq(row.otherIntervals,0);
  eq(row.firstZeroIntervals+row.physicalIntervals,row.intervals);
 }
 covered(v,s);
 for(const [i,g] of ['base','offset','extra','extraOffset'].entries()){
  covered(o.groups[['strength','eccentric','extra','extraEccentric'][i]],r.groups[g]);
  eq(r.groups[g].cases,[18,16,42,24][i]);
 }
 eq(r.groups.base.direct.memberCases,692);
 eq([c.combinations,c.axes,c.ends,c.intervals,c.overLimit],[100,7800,15600,a.intervals,a.memberCases]);
 for(const v of [...Object.values(h.errors),...Object.values(o.maxAbsoluteDifferences)])near(v,0,1e-8);
 eq(keys(c.errors).sort(),keys(c.crossMethodLimits).sort());
 for(const [k,v]of Object.entries(c.errors))near(v,0,c.crossMethodLimits[k]);
 near(l.app8AbsoluteDifferences.k,0,1e-10);
 near(l.app8AbsoluteDifferences.secondEndKNm,0,1e-6);
 eq(p.coverage,{cases:100,columnCases:1800,axisCases:3600,stationPairs:16200});
 eq([d.summary.direct.axisInterior,d.summary.direct.vectorInterior],
  [p.interiorCounts.My+p.interiorCounts.Mz,p.interiorCounts.resultant]);
 eq([b.cases,b.supports,b.external.components,b.groundVerified],[100,6,14400,false]);
 for(const k of ['direct','sway']){
  const f=r.foundation[k],z=d.summary[k];
  eq([f.count,f.partial],[600,b[k].partial]);
  near(f.minFull,b[k].minPressure.trialKPa);
  eq([z.intervals,z.zeroes,z.memberCases,z.jointCases,z.axialCases,z.minChecks,z.cornerTests,z.mcOver,z.mcOverByMinimum],
   [s[k].intervals,s[k].zeroes,3900,3600,1800,3600,7200,s.mcAboveRaw,s.mcMinimumAbove]);
  eq(z.trialCount+z.trialMissing,3900);
 }
 for(const [i,k]of ['sensitivity','shifted'].entries()){
  const w=Math.max(...['direct','sway'].map(m=>b[m].widthSensitivity[i].firstWidthMm));
  const z=r.foundation[k];
  eq([z.count,z.partial,z.applied,z.reinforcementVerified],[1200,0,false,false]);
  near(z.B*1000,25*Math.ceil(w/25));
 }
 if(t==='detail'){
  const x=p.interior.find(q=>q.comboId==='K4_D1.2_WX'&&q.memberId==='C101'&&q.axis==='Mz');
  near(x.xM,1.806536);near(x.Mz,17.820226771);near(x.endPeak,17.786706508);assert.ok(x.peak>x.endPeak);
 }
 if(t==='R35'){
  eq([s.five,s.fiveZeroShear,a.ends,s.sway.ends,a.intervals,a.zeroes,s.sway.intervals,s.sway.zeroes],
   [8,8,0,0,6574,6574,4006,4006]);
  eq([s.sensitivity.deltaS7.ends,s.sensitivity.deltaCenter.ends],[0,0]);
  for(const z of [d.summary.direct,d.summary.sway]){
   eq([z.elasticIssues,z.intervalIssues,z.perimeterOver,z.trialCount,z.trialOver,z.jointBoundOpen,z.cornerIssues],
    [0,0,1800,3900,0,0,0]);
   assert.ok(z.perimeterMax>1&&z.trialMax<1&&z.panelBound<1);
  }
 }
}

function bandCheck(rows,offset,record,archive,key){
 common(archive,'R35');
 const options=rows.slice(offset,offset+3),m=archive.dimensions,s=options[0].split;
 eq([s.designTransferAllowed,s.codeAcceptance,s.layouts,s.grids,s.fy],[false,false,242,484,400]);
 eq([s.top.count,s.top.center,s.bottom.count,s.bottom.center],[24,22,48,44]);
 eq([m.outerRequiredAreaVerified,m.adopted,m.fabricationApproved],[false,false,false]);
 eq([record.source,record.checks,record.layouts,record.pressureCases,record.minTrialKPa,
  record.maxDistribution,record.minSpacingMm,record.clearFixedMm,record.clearRegeneratedMm],
  ['verification/evidence/rc35/'+key+'-R35.json',archive.checks,m.layouts,m.actions,
   m.minQ,m.ratio,m.plan,m.fixed,m.regenerated]);
 eq([m.layouts,m.actions,archive.checks,archive.records],[484,57600,54000,5400]);
 const results=archive.options.flatMap(o=>o.results);
 for(const z of results)eq([z.complete,z.partial,...z.notMet],[600,0,...Array(10).fill(0)]);
 eq(record.maxRatios,archive.items.map((_,i)=>Math.max(...results.map(z=>z.maxRatios[i]))));
 for(const [i,z]of options.entries())eq([z.W,z.L,z.H,z.x,z.y],archive.options[i].dimensions);
 near(options[1].sway.minFull,m.minQ);
 options[1].sway.ratios.forEach((ratio,i)=>near(ratio,m.minimum.ratios[archive.items[i]]));
 near(Math.max(s.top.maxDistribution,s.bottom.maxDistribution),m.ratio);
 for(const face of ['top','bottom']){
  const z=s[face],g=z.governing;
  near(g.required,.002*g.B*g.H);
  near(g.demand,.002*g.B*g.H*(g.B-g.L+2*Math.abs(g.x))/(2*(g.B+g.L)));
  near(z.maxSide,g.demand/g.available);
  near(g.available,z.counts[0]*z.barMm2);
  eq(z.over,key==='balance'?0:484);
 }
}
function details({frame:r,station:d},j,u,v,band,balance){
 for(const x of [j,u,v])common(x,'R35');
 const g=d.geometryTrial,a=j.candidate,b=a.summary;
 eq([g.status,g.scheduleHash,g.verifiedFaces,g.verifiedColumns,g.verifiedJoints,g.sourceCrossings],
  [a.status,a.scheduleHash,42,18,18,21]);
 eq([b.verifiedFaces,b.verifiedColumns,b.verifiedJoints,b.outerOnlyShortfalls,j.source.summary.projectionCrossings],
  [42,18,18,36,21]);
 near(g.minBeamClearance,b.criticalClearance.lowerBound,1e-12);
 assert.ok(g.minBeamClearance>0&&g.minBeamClearance<.00054);
 const rec=footingRecord(r),old=u.dimensions[1],q=v.dimensions,prev=rec.previous;
 eq([u.records,u.checks,v.records,v.checks],[14400,144000,5400,54000]);
 eq([prev.pressureCases,prev.layouts,prev.lossOfContact,prev.interference],[old.count,old.layouts,old.notFull,old.overlap]);
 eq([rec.memberCases,rec.checks,rec.layouts,rec.pressureCases,rec.minTrialKPa,rec.minSpacingMm,rec.maxDistribution,
  rec.clearFixedMm,rec.clearRegeneratedMm],[v.records,v.checks,q.layouts,q.actions,q.minQ,q.plan,q.ratio,q.fixed,q.regenerated]);
 assert.ok(q.ratio>.99999&&q.ratio<1&&q.minQ>0&&q.minQ<.016&&old.notFull>0&&old.overlap>0);
 const results=v.options.flatMap(o=>o.results);
 eq(results.length,9);
 for(const z of results)eq([z.complete,z.partial,...z.notMet],[600,0,...Array(10).fill(0)]);
 eq(rec.maxRatios,v.items.map((_,i)=>Math.max(...results.map(z=>z.maxRatios[i]))));
 const w=r.foundation.witness;
 eq([w.nodeId,w.comboId,w.offset,w.selected,w.groundVerified,w.designTransferAllowed],['N002','MIN-EY-N',-.05,false,false,false]);
 eq(w.options.map(q=>q.name),['source','x3650','x3750','nominal','leastContact','shortExtension',
  'band','bandContact','bandExtension','balance','balanceContact','balanceExtension']);
 bandCheck(w.options,6,rec.band,band,'band');
 bandCheck(w.options,9,rec.balance,balance,'balance');
 eq(w.options[3].split.top.over,160);
 near(w.options[3].split.top.maxSide,1.0141343874);
 near(w.options[6].split.top.maxSide,1.3274869702);
 near(w.options[9].split.bottom.maxSide,.9634061746);
 for(const [i,opt]of w.options.entries())for(const k of ['direct','sway']){
  const z=opt[k];
  eq([z.incomplete,z.ratios.length,z.partial,z.failed],[Number(i===1||i===2),10,i===0,i===1||i===2?['distribution']:[]]);
 }
}

sealed();
for(const t of keys(RC35_FRAMES)){
 const all=Object.fromEntries(series.map(name=>[name,load(name+'-'+t)]));
 validate(t,all);
 for(const mutate of [
  a=>a.review.frame.designTransferAllowed=true,a=>a.length.kAccepted=true,
  a=>a.peaks.pmmMaximumEstablished=true,a=>a.opensees.coverage.five--,
  a=>a.support.groundVerified=true,a=>a.transfer.sha256.input='0'.repeat(64),
  a=>a.review.station.summary.direct.cornerTests--,a=>a.continuum.errors.endM=.01,
  a=>a.review.frame.intervalIdentitySha256='0'.repeat(64)
 ]){
  const x=structuredClone(all);mutate(x);assert.throws(()=>validate(t,x));
 }
}
const r35=[load('review-R35'),load('detail-R35'),load('footings-R35'),load('tolerance-R35'),load('band-R35'),load('balance-R35')];
details(...r35);
for(const mutate of [a=>a[0].frame.foundation.witness.options[1].direct.failed=[],
 a=>a[1].candidate.summary.outerOnlyShortfalls--,a=>a[2].dimensions[1].overlap=0,
 a=>a[3].dimensions.minQ=-1,a=>a[3].options[0].results[0].notMet[0]++,
 a=>a[3].fabricationApproved=true,a=>a[4].dimensions.outerRequiredAreaVerified=true,
 a=>a[5].dimensions.minQ=-1,a=>a[0].frame.foundation.witness.options[9].split.bottom.maxSide=.5,
 a=>a[5].options[2].dimensions[1]--]){
 const x=structuredClone(r35);mutate(x);assert.throws(()=>details(...x));
}
console.log('RC35 sealed evidence',files.length,'files, 400 combinations, 46 rejection cases OK');
