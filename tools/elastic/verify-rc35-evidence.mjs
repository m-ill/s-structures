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
 'band-R35.json','balance-R35.json','corners-R35.json'];
const series=['review','opensees','length','peaks','transfer','continuum','support','five'];
for(const t of keys(RC35_FRAMES))for(const name of series)files.push(name+'-'+t+'.json');
function sealed(){
 const manifest=read('manifest.json');
 assert.equal(sha(manifest),'a6a49b75055b75a978a133a39047735689b09fab9f18a4a044949994e185ccea');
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
function compareEnds(t,f,r,h){
 const u=f.ends,m=u.intersections,methods=['direct','deltaS','deltaS7','deltaCenter'];
 eq(f.schema,'rc35-column-five-v1');
 eq([f.ids.direct,f.sources[t+'-app'],f.sources[t+'-all']],
  [r.columnFiveIdentitySha256,h.sha256.input,h.sha256.length]);
 eq(keys(f.ids),methods);
 for(const v of [...Object.values(f.ids),...Object.values(f.sources)])assert.match(v,/^[a-f0-9]{64}$/);
 eq([u.tested,...methods.map(k=>u.over[k]),m.direct.deltaS,u.either],
  [7200,...{detail:[46,86,90,94,42,90],S40:[28,62,92,94,20,70],
   C675:[8,48,78,82,0,56],R35:[8,50,86,86,0,58]}[t]]);
 for(const a of methods){
  eq(m[a][a],u.over[a]);
  assert.ok(u.atVuZero[a]<=u.over[a]&&u.atVuZero[a]>=0);
  for(const b of methods){
   eq(m[a][b],m[b][a]);assert.ok(m[a][b]>=0&&m[a][b]<=u.over[a]);
  }
 }
 eq([u.over.direct,u.atVuZero.direct,u.directOnly+u.mainOnly+m.direct.deltaS],
  [r.summary.five,r.summary.fiveZeroShear,u.either]);
 const z=f.drifts.zero;
 eq([f.drifts.all.tested,z.tested,z.delta0,z.gravity,z.total,z.onlyAfterGravity],[600,336,120,66,162,42]);
 if(t==='R35')eq([...methods.map(k=>u.atVuZero[k]),u.offsetEndCount.deltaS,u.byCondition.deltaS],
  [8,50,76,76,48,25]);
 const fields=['storySumKN','shearKN','delta0M','deltaGravityM','deltaTotalM','deltaS','deltaS7',
  'deltaCenter','SciPyDelta8','SciPyDelta7','appliedDelta','firstKNm','lockedKNm','releasedKNm','appliedKNm',
  'directKNm','deltaSKNm','deltaS7KNm','deltaCenterKNm','continuousFirstKNm','continuousDirectKNm'];
 eq(keys(f.checks.checked),fields);eq(keys(f.checks.errors),fields);
 for(const [i,k]of fields.entries()){
  eq(f.checks.checked[k],i<11?600:7200);
  assert.ok(f.checks.errors[k]>=0);
  near(f.checks.errors[k],0,k==='continuousDirectKNm'?1e-6:k==='continuousFirstKNm'?1e-8:
   i>=5&&i<=10?1e-11:i>=2&&i<=4?1e-10:1e-7);
 }
}
function validate(t,{review,opensees:o,length:l,peaks:p,transfer:h,continuum:c,support:b,five:f}){
 const {frame:r,station:d}=review,s=r.summary,a=s.direct;
 for(const q of [r,d,o,l,p,h,c,b,f])common(q,t);
 eq([r.status,d.status,l.status,p.status,b.status],
  ['REVIEW_REQUIRED','REVIEW_REQUIRED','NOT_CHECKED','NOT_CHECKED','NOT_CHECKED']);
 eq([r.divisions,o.mesh,b.mesh],[8,8,8]);
 eq([s.cases,s.memberCases,s.storyDirections,s.qCount,s.qUnavailable,s.unexcited],
  [100,3900,600,264,336,174]);
 eq([s.bracedChecks,s.shortBraced,s.mcAboveRaw,s.mcMinimumAbove],[3600,3600,732,732]);
 eq([r.geometry.axes,r.geometry.shortUnbraced],[36,0]);
 assert.ok(r.geometry.k[0]>=1&&r.geometry.slenderness[0]>22&&s.equilibrium<1e-7&&s.axialResidual<1e-7);
 const width=t==='R35'||t==='C675'?.675:.66;
 compareEnds(t,f,r,h);
 assert.ok(matches35({...r,geometry:[{h:width}]},{over:f.ends.over.deltaS,alsoDirect:f.ends.intersections.direct.deltaS}));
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
function compareCorners(z,c){
 common(c,'R35');
 eq([c.version,c.status,c.methods,c.cases,c.nodes,c.corners,c.meshChecks,c.actions,c.checks],
  ['rc35-balance-corners-v1','NOT_CHECKED',z.methods,z.combinations,z.supports,z.corners,384,z.actions,z.checks]);
 eq([c.actions,c.checks,c.results.length,c.nativeAnchors,c.anchorChecks,c.anchorMethodPeaks,c.totals.directRows],
  [57600,576000,32,['c01','c02','c22'],54000,90,176]);
 eq([z.source,z.continuousBound,z.groundVerified,z.designTransferAllowed,z.selected,z.missing,z.over],
  ['verification/evidence/rc35/corners-R35.json',false,false,false,false,0,0]);
 eq([c.bad,c.geometryIssues,c.totals.notMet,c.fabricationApproved,c.groundVerified,c.stabilityFactorsVerified],
  [[],[],0,false,false,false]);
 eq(c.external.bearing,['NOT_CHECKED','SERVICE_REACTION_REQUIRED']);
 eq(c.external['ground-review'],['NOT_CHECKED','INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED']);
 eq(c.external.sliding,['N_A','CHECK_REQUIRES_SERVICE_COMBINATION']);eq(c.external.settlement,c.external.sliding);
 const base=[...z.dimensionsMm,0,0];
 eq(new Set(c.results.map(r=>r.dimensions.join('/'))).size,32);
 for(const [i,r] of c.results.entries()){
  eq(r.id,'c'+String(i+1).padStart(2,'0'));
  eq(r.dimensions.map((d,j)=>Math.abs(d-base[j])),z.perturbationMm);
  eq(r.notMet,Array(10).fill(0));assert.match(r.digest,/^[a-f0-9]{64}$/);
  assert.ok(r.minQ>0&&r.maxQ>=r.minQ);
  for(const key of ['regenerated','fixed'])assert.ok(r[key][1]>0);
 }
 const tot=c.totals;
 eq([tot.minQ[0],tot.maxQ[0],tot.minimumPlanClearance],[z.minimumKPa,z.maximumKPa,205]);
 eq(z.maxRatios,tot.peak.map(v=>v[0]));
 eq(z.maxRatios,c.items.map((_,i)=>Math.max(...c.results.map(r=>r.peak[i]))));
 eq([c.geometry.fixed.columnMargin,c.geometry.regenerated.columnMargin],[1.2304736,3.6179188]);
}
function details({frame:r,station:d},j,u,v,band,balance,corners){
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
 compareCorners(rec.corners,corners);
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
let rejected=0;
for(const t of keys(RC35_FRAMES)){
 const all=Object.fromEntries(series.map(name=>[name,load(name+'-'+t)]));
 validate(t,all);
 for(const mutate of [
  a=>a.review.frame.designTransferAllowed=true,a=>a.length.kAccepted=true,
  a=>a.peaks.pmmMaximumEstablished=true,a=>a.opensees.coverage.five--,
  a=>a.support.groundVerified=true,a=>a.transfer.sha256.input='0'.repeat(64),
  a=>a.review.station.summary.direct.cornerTests--,a=>a.continuum.errors.endM=.01,
  a=>a.review.frame.intervalIdentitySha256='0'.repeat(64),
  a=>a.five.ids.direct='0'.repeat(64),a=>a.five.ends.over.deltaS--,a=>a.five.ends.intersections.direct.deltaS++,
  a=>a.five.checks.checked.directKNm--,a=>a.five.drifts.zero.gravity++,a=>a.five.checks.errors.continuousDirectKNm=.01
 ]){
  const x=structuredClone(all);mutate(x);assert.throws(()=>validate(t,x));rejected++;
 }
}
const r35=[load('review-R35'),load('detail-R35'),load('footings-R35'),load('tolerance-R35'),load('band-R35'),load('balance-R35'),load('corners-R35')];
details(...r35);
for(const mutate of [a=>a[0].frame.foundation.witness.options[1].direct.failed=[],
 a=>a[1].candidate.summary.outerOnlyShortfalls--,a=>a[2].dimensions[1].overlap=0,
 a=>a[3].dimensions.minQ=-1,a=>a[3].options[0].results[0].notMet[0]++,
 a=>a[3].fabricationApproved=true,a=>a[4].dimensions.outerRequiredAreaVerified=true,
 a=>a[5].dimensions.minQ=-1,a=>a[0].frame.foundation.witness.options[9].split.bottom.maxSide=.5,
 a=>a[5].options[2].dimensions[1]--,a=>a[6].totals.peak[1][0]--,a=>a[6].groundVerified=true,
 a=>a[6].results[21].dimensions[4]++,a=>a[6].geometry.fixed.columnMargin--,a=>a[6].external.bearing[0]='OK',
 a=>a[6].results[31].notMet[0]++,a=>a[6].checks--]){
 const x=structuredClone(r35);mutate(x);assert.throws(()=>details(...x));rejected++;
}
console.log('RC35 sealed evidence',files.length,'files, 400 combinations,',rejected,'rejection cases OK');
