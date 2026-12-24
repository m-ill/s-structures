// Additional screening alternatives have their own evidence and limits.
// These checks must never turn provisional data into approval.
import assert from 'node:assert/strict';

export function verifySupplements({json,trialHashes,near,positive,isHash}){
 const hold=(record,more=[])=>{
  for(const flag of ['designTransferAllowed',...more])assert.equal(record[flag],false,flag);
 };
 const study=json('tie-layout');
 hold(study,['appliedToModel','fabricationApproved','qualifiedSeismicCredit']);
 assert.equal(study.status,'NOT_CHECKED');
 for(const [key,original,four] of [['base','detail',24],['s40','S40',6]]){
  const data=study.books[key];
  assert.equal(data.sourceHash,trialHashes[original]);
  assert.deepEqual(data.proposals.map(p=>p.name),['D10-reference','D10-four','D13-three','D13-shift']);
  for(const p of data.proposals){
   isHash(p.scheduleHash);
   assert.deepEqual([p.coveredZones,p.coveredInterfaces,p.terminalCount,p.throughPairs,p.farCoreMargin],
    [36,30,336,60,0]);
   positive(p.ratio,1);positive(p.maxPitch,70);positive(p.hx,350);
   assert.ok(p.minimum>0&&p.minPitch>0&&p.kg>0);
  }
  const [standard,d10,unchanged,d13]=data.proposals;
  assert.deepEqual([standard.creditedLegs,standard.fourLegShortfalls.length,d10.creditedLegs,d13.creditedLegs],
   [5,four,4,3]);
  near(standard.ratioByLegs[4],1.007699706);
  near(d10.ratio,.996902923);near(d10.minimum,.218988846);
  near(d10.hx,309.06);near(d10.terminalShortening,0);
  near(d13.ratio,.752220994);near(d13.minimum,.9748282);
  near(d13.hx,315.4);near(d13.terminalShortening,3.17);near(d13.columnBarShift,7.109277975);
  assert.deepEqual(d13.eligibleCT,[['CT2'],['CT5']]);
  assert.ok(d13.minimum>unchanged.minimum&&d13.kg/standard.kg>1.83);
 }

 // End growth, original open items and the rejection of the inherited
 // footing detail must stay visible even though the larger column helps.
 const requireTrial=(name,key='C675',flags=[])=>{
  const r=json(name);
  assert.equal(r.sourceHash,trialHashes[key],name);
  assert.equal(r.methodReviewRequired,true,name);
  hold(r,flags);
  return r;
 };
 const mech=requireTrial('c675-mechanism','C675',['appliedToModel']);
 assert.equal(mech.comparedAppCases,21);positive(mech.maxComparedAppDifference,1e-6);
 assert.deepEqual(mech.runs.map(r=>r.divisions),[4,6,8]);
 let solved=0;
 for(const run of mech.runs){
  solved+=run.appComparisons.length;
  assert.deepEqual([run.evaluated,run.overFive,run.overOnePointFour],[1512,4,0]);
  positive(run.maxInteractionClosure,1e-7);
  assert.deepEqual(run.rows.map(r=>r.combo+'/'+r.column).sort(),
   ['MAX-EX-N/C111','MAX-EX-N/C301','MAX-EX-P/C101','MAX-EX-P/C311']);
  for(const r of run.rows){
   const high=mech.runs[2].rows.find(v=>v.combo===r.combo&&v.column===r.column);
   near(r.ratio,high.ratio,.00005);
   near(r.incrementKNm,high.incrementKNm,.000001);
   assert.ok(r.LHoddKNm/r.incrementKNm>.81&&r.LHoddKNm/r.incrementKNm<.92);
   if(run.divisions!==8)continue;
   assert.equal(r.component,'My-i');assert.equal(r.firstZeroInMember,false);
   const p=r.firstKNm[0],q=r.secondKNm[0];
   near(r.ratio,Math.abs(q/p));near(r.incrementKNm,q-p);
   near(r.excessKNm,Math.abs(q)-1.05*Math.abs(p));assert.ok(r.excessKNm>0&&r.ratio<1.4);
   near(Object.values(r.interactionKNm).reduce((a,b)=>a+b),q-p,1e-7);
   near(r.LHoddKNm+r.LHrestKNm,r.interactionKNm.LH);
  }
 }
 assert.equal(solved,21);
 const z=requireTrial('c675-review','C675',['selected','fabricationApproved','soilApproved','issued','appliedToModel']);
 assert.deepEqual([z.direct.NG,z.linear.NG,z.direct.NOT_CHECKED,z.linear.NOT_CHECKED],[692,0,999,999]);
 assert.deepEqual(z.pending,{source:999,computed:819,open:180,directNGIncluded:692,reclassified:0,externalGround:54});
 assert.deepEqual(z.coverage,{rows:702,numericPass:702,geometryCovered:702,methodReview:702});
 assert.deepEqual([z.eccentric.intervals,z.eccentric.zeroes,z.eccentric.ng,z.eccentric.ngAxes,
  z.eccentric.overFive,z.eccentric.endExcess],[1000,1000,624,836,0,0]);
 const b=z.placement;
 assert.deepEqual([b.verifiedFaces,b.verifiedColumns,b.verifiedJoints,b.panelInterfaces,
   b.hookContacts,b.projectionCrossings,b.outerOnlyShortfalls],[42,18,18,30,18000,0,36]);
 near(b.maxSupportedClear,.149541754);near(b.criticalClearance.lowerBound,.001616643);
 for(const q of [z.joints,z.linearJoints]){
  const a=q.anchorage;
  hold(a);assert.equal(a.methodReviewRequired,true);
  assert.deepEqual([a.straightBars,a.throughPairs,a.noShorteningEnds],[336,60,336]);
  near(a.minDevelopmentSurplus,.08189625);
 }
 near(z.joints.panel.ratio,.911011579);
 assert.equal(z.option,null);assert.equal(z.optionHash,null);
 const original=z.alternatives;
 hold(original,['appliedToModel','soilApproved']);
 assert.equal(original.sourceHash,z.sourceHash);
 assert.equal(original.originalLayout,'NO_CANDIDATE_IN_RANGE');
 assert.equal(original.originalReclassified,0);
 near(z.base.contactLimitMm,1.14470278773);
 assert.equal(z.pressure.partial,60);
 for(const q of [original.square.direct,original.square.linear]){
  assert.ok(q.offsetMinKPa<0&&q.fullContactAtOffset===false);
 }
 assert.equal(original.widthSearch.strengthRechecked,false);
 assert.deepEqual([original.widthSearch.previous.widthMm,original.widthSearch.candidate.widthMm],[4090,4100]);
 assert.ok(original.widthSearch.previous.qMin<0&&original.widthSearch.candidate.qMin>0);

 for(const [key,normal,both] of [
    ['detail',1.088448295,1.094853170],['S40',1.086950406,1.093003150],['C675',1.085146263,1.091731896]]){
  const r=requireTrial('moments-'+key,key,['signedInteractionVerified']);
  const base=key==='detail';
  assert.equal(r.status,'NOT_CHECKED');assert.equal(r.sameCombinationRuleRetained,true);
  assert.equal(r.externalSolver,'OpenSees 3.8.0');assert.equal(r.trial,key);isHash(r.rowsSha256);
  assert.equal(r.checksMesh,8);assert.deepEqual(r.runs.map(a=>a.mesh),[4,8,12]);
  for(const run of r.runs){
   assert.equal(run.solves,68);
   assert.equal(Object.keys(run.residuals).length,4);
   for(const f of Object.values(run.residuals))positive(f,1e-6);
   for(const label of ['nominal','combined']){
    const all=label==='combined',h=run[label],s=h.signed,detail=r.sectionChecks[label];
    assert.deepEqual([h.cases,h.axes,h.comparedMemberCases,h.failedMemberCases,
     h.controllingFailedMemberCases,h.controllingFailedAxes,h.overEnvelopeAxes,h.undefinedAxes,h.bothTinyAxes],
     [all?34:18,78,all?1326:702,all?1316:692,0,0,0,21,21]);
    assert.deepEqual(h.intervals,{nominal:base?1186:1184,...all&&{eccentric:base?1004:1000}});
    assert.deepEqual(h.failedAxes,{nominal:928,...all&&{eccentric:base?844:836}});
    near(h.amplification.value,all?both:normal,run.mesh===8?1e-8:.001);
    near(h.amplification.value,h.amplification.secondKNm/h.amplification.firstKNm);
    assert.ok(h.maximumEnvelopeExcessKNm<1e-9&&h.nominalMaximumShare.value<.36);
    if(all)assert.ok(h.eccentricMaximumShare.value<.38);
    const count=base?86:84;
    assert.equal(h.matchedApplicationAxes,h.axes*h.cases);
    const extra=all?(base?10:12):0,each=all?(base?122:116):count;
    assert.deepEqual([s.tiedAtPeak,s.individual.peakCount,s.individual.ownOver],[extra,each,each]);
    assert.equal(s.individual.notControlling,all?(base?26:20):0);
    for(const [p,n] of [[detail.ties,extra],[detail.individual,each]]){
     assert.deepEqual([p.stations,p.met,p.zeroFirstEnvelope],[n,n,n]);
     if(n===0)assert.equal(p.maximum,null);
     else for(const v of ['section','shearY','shearZ','torsion'])positive(p.maximum[v].ratio,1);
    }
    assert.deepEqual([s.overAxes,s.overSignedAxes,s.intervals,s.atPeakSameCombinationOver,s.atPeakSignChange,
        s.controllingFailedMemberCases,s.nominalControlling],
        [47,base?48:47,count,count,0,all?(base?94:96):84,all?(base?10:12):84]);
    near(s.maximum.firstKNm,0,1e-9);
    assert.ok(s.maximum.excessKNm>.05&&s.maximum.excessKNm<.08);
    assert.deepEqual([detail.stations,detail.met,detail.zeroFirstEnvelope],[count,count,count]);
    for(const type of ['section','torsion','shearY','shearZ'])positive(detail.maximum[type].ratio,1);
   }
  }
 }

 const alt=json('scipy');
 hold(alt,['appliedToModel','changesIndividualStatus']);
 assert.equal(alt.version,'rc34-scipy-envelope-v1');assert.equal(alt.methodReviewRequired,true);
 assert.deepEqual(alt.models.map(r=>r.model),['C660','C675']);
 for(const [i,m] of alt.models.entries()){
  const key=i?'C675':'detail';
  assert.equal(m.sourceHash,trialHashes[key]);
  const op=json('moments-'+key);
  assert.deepEqual(m.native.map(k=>k.cases),[18,34]);
  for(const aux of m.native){
   const a=aux.absolute,s=aux.signed;
   assert.equal(a.axes,78);assert.equal(a.tinyBeamMyAxes,21);
   assert.deepEqual([s.positions.inside,s.positions.endZone,s.positions.acrossFace],[78,i?6:8,0]);
   assert.deepEqual(s.positions.insideByMember,{columns:36,beams:42});
   assert.deepEqual([s.intervals,s.soleSomewhere,s.onlyShared,s.emptyFirstAtPeak],
    [i?84:86,aux.cases===18?84:74,aux.cases===18?0:i?22:20,i?84:86]);
  }
  assert.deepEqual(m.sensitivity.map(s=>[s.divisions,s.cases]),[[4,18],[4,34],[6,18],[6,34],[8,18],[8,34]]);
  for(const h of m.sensitivity){
   assert.ok(h.sameControllerSetsAndZoneCounts);
   assert.equal(h.signedInside,78);
   assert.deepEqual([h.absoluteExceedances,h.absoluteControllers],[0,0]);
   if(h.divisions===6)continue;
   const r=op.runs.find(r=>r.mesh===h.divisions)[h.cases===18?'nominal':'combined'];
   near(h.absoluteMaxRatio,r.amplification.value);
   near(h.lengthSumM,r.signed.totalWidthM);
   assert.equal(h.signedIntervals,r.signed.intervals);
   assert.equal(h.signedLeaders,r.signed.controllingFailedMemberCases);
  }
  positive(m.solverChecks.maxAppEndErrorKNm,1e-6);
  for(const v of Object.values(m.solverChecks.maxAppIntervalError))positive(v,1e-6);
 }

 const cj=requireTrial('c675-joints','C675',['appliedToModel','independentFrameSolve','fabricationApproved','qualifiedSeismicCredit']);
 assert.equal(cj.status,'NOT_CHECKED');isHash(cj.digest);
 assert.equal(cj.sourceRowsReclassified,0);
 const {geometry:geo,legs}=cj;
 assert.deepEqual([geo.zones,geo.levels,geo.crossTies,geo.hookContacts,geo.crossingsBefore,
  geo.crossingsAfter,geo.overlapRemoved,geo.minBeamClearMinus4H],[57,1932,9000,18000,21,0,390,5]);
 near(geo.minBeamToCage,b.criticalClearance.lowerBound*1000);
 near(cj.pitchStudy.maximumPitch,67.68541134);
 assert.deepEqual([legs[2].exceed,legs[3].exceed,legs[4].exceed,legs[5].exceed],[66,66,54,0]);
 assert.deepEqual([cj.anchorage.straight,cj.anchorage.throughPairs,cj.anchorage.farCoreMargin],[336,60,0]);
 for(const m of ['direct','linear']){
  const tests=cj.modes[m],u=tests.fullStrength,sol=tests.compared;
  assert.deepEqual(tests.sourceNG,m==='direct'?{'rc-stability':692}:{});
  assert.deepEqual([tests.savedCases,u.memberAxes,u.panelPlanes,sol.compared,sol.unmatched],
   [21,1938,1224,1938,0]);
  assert.deepEqual([sol.beforeSplitLayerTest.aboveTolerance,sol.beforeSplitLayerTest.tolerance],[56,.002]);
  positive(sol.kernelDeltas.design,.002);
  assert.deepEqual(u.over,{trial:0,originalPerimeter:1224,panel:0,relation:0,axialThreshold:0,torsion:0});
  assert.ok(u.columnShearAt70[4].peak>.99&&u.columnShearAt70[4].peak<1);
  near(u.maxima.panel,m==='direct'?.9110115898:.9109970891);
  near(u.maxima.trial,m==='direct'?.7985929975:.7985421568);
 }
 for(const name of ['S40','C675']){
  const c=name==='C675';
  const g=requireTrial('grid-'+name.toLowerCase(),name,['selected','soilApproved','fabricationApproved']);
  assert.equal(g.schema,'rc34-'+name.toLowerCase()+'-isolated-footing-grid-v1');
  assert.deepEqual([g.originalGroundPending,g.originalAggregatePending],[54,126]);
  const pairs={d00:[0,0],dnn:[-2,-2],dnp:[-2,2],dpn:[2,-2],dpp:[2,2]};
  if(!c)pairs.base=null;
  assert.deepEqual(Object.keys(g.options).sort(),Object.keys(pairs).sort());
  const fields=['anchorage','distribution','depth','spacing','column-transfer','punching','flexure',
   'one-way-shear','reinforcement','overturning'];
  for(const [key,change] of Object.entries(pairs)){
   const v=g.options[key],a=v.strength,d=v.detail,h=v.supplemental;
   assert.deepEqual(v.size,change?[4244+change[0],(c?3177:3176)+change[1],c?580:583]:[4240,3178,585]);
   isHash(v.optionHash);
   assert.deepEqual([a.count,a.checks,h.count,h.partial],[2040,10,1560,0]);
   assert.deepEqual(Object.keys(a.peakRatios).sort(),[...fields].sort());
   for(const code of fields)positive(a.peakRatios[code],1);
   assert.ok(a.maxKPa>a.minKPa&&a.minKPa>0&&h.maxKPa[0]>h.minKPa[0]&&h.minKPa[0]>0);
   assert.ok(h.affineOverOne>0&&h.muBounds[0]>0&&h.muBounds[1]>=h.muBounds[0]);
   assert.ok(d.bottom>0&&d.extensionL>0);
   if(c){
    near(d.bottom,.933333);near(d.fixedEdge,key==='d00'?2.413333:1.413333);
    near(d.fixedExtension,key==='d00'?1.35:.35);
    assert.ok(d.endCoverIf25Longer<75&&d.extensionLIf50Shorter<0);
   }else if(key==='base')near(d.extraApproach,-4.082081);
   else{
    near(d.fixedEdge,key==='d00'?.746667:-.253333);near(d.fixedCenter,.746667);
    assert.ok(d.extraApproach>=.538);
   }
  }
  if(c)near(Math.max(...Object.values(g.options).map(o=>o.strength.peakRatios.distribution)),.999551);
 }
}
