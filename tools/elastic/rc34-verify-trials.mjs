// Internal consistency of independent pressure, force and detailing studies.
// Invoked by verify-rc34-evidence.mjs with the same manifest and input hashes.
import assert from 'node:assert/strict';

export function verifyTrialStudies({json,sha,trialHashes,positive,near,isHash}){
 const locked=(r,fields=[])=>{
  assert.equal(r.methodReviewRequired,true);
  for(const field of ['designTransferAllowed',...fields])assert.equal(r[field],false,field);
 };
 const get=(key,f,fields=[])=>{
  const r=json(f);
  locked(r,fields);
  assert.equal(r.sourceHash,trialHashes[key],f);
  return r;
 };
 for(const [key,stations,ends,ratios] of [
   ['detail',1004,8,[.2170955755,.1194441064,.4343086178,.1346182581]],
   ['S40',1000,0,[.1728866038,.1214861055,.4384362949,.1344135041]],
   ['C675',1000,0,[.1767425151,.1146039528,.4341196484,.1326928334]]
 ]){
  const r=get(key,'forces-'+key,['sectionMethodIndependentlyQualified']);
  isHash(r.cutsSHA256);
  assert.equal(r.trial,key);
  assert.deepEqual([r.criticalStations,r.comparisons,r.metAtStations,r.memberCases,r.firstZero,r.ends.length],
    [stations,6*stations,stations,624,stations-ends,ends]);
  assert.deepEqual(Object.keys(r.absoluteMax).sort(),['My','Mz','N','T','Vy','Vz']);
  for(const e of Object.values(r.absoluteMax))positive(e,1e-7);
  for(const [i,id] of ['section','torsion','shearY','shearZ'].entries()){
   near(r.sectionChecksByApplication[id].ratio,ratios[i]);
  }
  const ids=new Set();
  for(const a of r.ends){
   assert.equal(a.met,true);
   assert.ok(!a.firstZero&&a.physicalEnd&&Math.abs(a.first)>1e-9);
   assert.ok(Math.abs(a.second)>1.4*Math.abs(a.first)+1e-9);
   near(a.excess,Math.abs(a.second)-1.4*Math.abs(a.first));
   near(a[a.axis],a.second);
   ids.add([a.comboId,a.offset,a.member,a.axis,a.ends].join('/'));
  }
  assert.equal(ids.size,ends);
  if(ends)assert.deepEqual([...new Set(r.ends.map(x=>x.member))].sort(),
    ['C100','C102','C110','C112','C202','C212']);
 }
 const panels=json('candidate-summary');
 locked(panels,['independentFrameSolve','fabricationApproved']);
 assert.equal(panels.status,'NOT_CHECKED');
 let axes=0,planes=0;
 for(const key of ['P','T','W','J0','S40']){
  const p=panels.studies[key],r=json('restraint-'+key);
  assert.equal(p.sourceHash,trialHashes[key]);
  assert.equal(p.anchorOutOfRange.nominal,0);
  for(const mode of ['direct','linear']){
   const n=p.cases[mode],a=panels.withOffsets[key][mode];
   assert.deepEqual(n.originalNG,r[mode].ngByCheck);
   assert.deepEqual([n.memberAxes,n.planes,n.originalPerimeterOver,n.candidateOver],[1026,648,648,0]);
   assert.deepEqual([a.strengthCombos,a.memberAxes,a.planes,a.perimeterOver,a.trialOver],
    [34,1938,1224,1224,0]);
   axes+=a.memberAxes;planes+=a.planes;
   positive(n.maxMprError,.0001);
   positive(a.offsetResidualMax,1e-6);
   for(const v of Object.values(a.maxima))positive(v,1);
  }
 }
 assert.equal(axes,19380);assert.equal(planes,12240);
 const fabrication=['appliedToModel','qualifiedSeismicCredit','fabricationApproved'];
 for(const key of ['J0','S40']){
  const j=get(key,key+'-joint-layout',fabrication);
  const t=get(key,key+'-trial',fabrication);
  const j0=key==='J0';
  assert.equal(t.status,'NOT_CHECKED');assert.equal(j.status,'NOT_CHECKED');
  assert.equal(t.geometryStatus,'OK');
  assert.deepEqual([t.faces,t.columns,t.quantity.levels,t.quantity.ties,t.hookContacts],
    [42,18,1932,9000,18000]);
  assert.deepEqual(j.review.map(v=>v.node).sort(),['N200','N201','N202','N210','N211','N212']);
  for(const mode of ['direct','linear'])for(const name of ['joint-confinement','joint-hoop-detail']){
   const row=j.count[mode][name];
   assert.deepEqual([row.cases,row.NG,row.OK],[126,j0?126:0,j0?0:126]);
  }
  for(const row of j.review){
   near(row.original.witness.lowerBound,j0?-.00009202705:.00078295978);
   near(row.anglesOnly.witness.lowerBound,row.original.witness.lowerBound);
   near(row.standardTrial.witness.lowerBound,j0 ? .00090797295:.00161664335);
  }
  near(t.panelBar.lowerBound,j0 ? .00270866359:.00261664335);
  near(t.hoopTie.lowerBound,j0 ? .00238618385:.00338433157);
 }
 const d=get('S40','S40-offset-panel',['appliedToModel','independentFrameSolve','designSettingsApproved']);
 const c=d.confinement,b=c.byNominalLegCount;
 assert.equal(d.status,'NOT_CHECKED');assert.equal(d.offsets.length,16);
 assert.equal(c.trialFile,sha('S40-trial.json'));assert.equal(c.trialHash,json('S40-trial').trialHash);
 assert.deepEqual([c.regions,c.levels,c.ties,b[4].exceed,b[5].exceed],[66,1932,9000,6,0]);
 assert.deepEqual(b[4].locations,['N300','N301','N302','N310','N311','N312']);
 near(b[4].providedMM2,285.32);near(c.requiredMM2At70[1],287.51688);
 const max=panels.withOffsets.S40.direct.maxima;
 near(max.panel,.9431999308);near(max.trial,.7945282483);
 near(max.columnBeam,.6828514576);near(max.torque,.1214861055);
 const w=get('S40','s40-review',['appliedToModel','soilApproved','fabricationApproved','selected','issued']);
 isHash(w.sourceDigest);isHash(w.scheduleHash);isHash(w.optionHash);
 assert.equal(w.trial,'S40');
 const c40=json('restraint-S40');
 assert.deepEqual(w.direct,c40.direct.counts);assert.deepEqual(w.linear,c40.linear.counts);
 assert.deepEqual(w.pending,{source:999,computed:819,open:180,directNGIncluded:692,reclassified:0,externalGround:54});
 assert.deepEqual(w.groups.baseStrength,{source:108,computed:0,open:108});
 assert.equal(w.groups.externalGround.open+w.groups.baseService.open,72);
 assert.deepEqual(w.coverage,{rows:702,numericPass:702,geometryCovered:702,methodReview:702});
 const ee=w.eccentric;
 assert.deepEqual([ee.cases,ee.ng,ee.axes,ee.ngAxes,ee.intervals,ee.zeroes,ee.overFive,ee.endExcess,ee.signReversals],
  [624,624,1248,836,1000,1000,8,0,0]);
 const m=w.magnification;
 assert.deepEqual([m.directNG,m.linked,m.memberEndAboveFive,m.minimumControls,m.rawExcess,m.amplificationNG],
  [692,692,4,144,140,0]);
 assert.deepEqual([w.transfer.cases,w.transfer.met,w.transfer.torsionExceeded,w.transfer.duplicateTransferExceeded],
  [378,378,0,40]);
 assert.deepEqual([w.placement.quantity.levels,w.placement.quantity.ties,w.placement.hookContacts],
  [1932,9000,18000]);
 near(w.placement.criticalClearance.lowerBound,.00161664335);
 for(const r of [w.joints,w.linearJoints]){
  assert.deepEqual([r.memberCases,r.panelCases,r.candidateExceeded,r.anchorage.noShorteningEnds],
    [1026,648,0,336]);
  positive(r.panel.ratio,1);
 }
 near(w.joints.panel.ratio,.9431999222);
 const alt=w.alternatives,ex=alt.expanded,sd=alt.square.direct;
 locked(alt,['appliedToModel','soilApproved']);
 assert.equal(alt.sourceHash,w.sourceHash);assert.equal(alt.optionHash,w.optionHash);
 assert.equal(alt.originalReclassified,0);isHash(ex.strengthKeysHash);
 assert.deepEqual([sd.issues.length,alt.square.linear.issues.length],[4,0]);
 assert.deepEqual(sd.issues.map(x=>x.comboId+'/'+x.node).sort(),
  ['MIN-EY-N/N002','MIN-EY-N/N012','MIN-EY-P/N000','MIN-EY-P/N010']);
 near(sd.limitMm,9.169780425,1e-6);near(sd.offsetMinKPa,-.04603475,1e-6);
 assert.deepEqual([ex.strengthRows,ex.serviceRows,ex.matchedCaseKeys,ex.checks,Object.keys(ex.peaks).length],
  [2040,1560,108,10,10]);
 assert.equal(ex.serviceBasis,'linear');assert.equal(alt.plan.siteConfirmed,false);
 assert.equal(alt.plan.pairs,15);near(alt.plan.minGapMm,202);
 assert.equal(alt.replay.compared,20400);
 for(const id of ['punching','column-transfer'])assert.equal(alt.replay.methodReview[id],2040);
 for(const id of ['bearing','ground-review','settlement','sliding']){
  const excluded=alt.replay.excluded[id];
  assert.equal((excluded.NOT_CHECKED??0)+(excluded.N_A??0),2040);
 }
 near(alt.sensitivity.atTwoPointFiveMm,1.35);
 near(alt.sensitivity.atEndFiftyMm,-23.65);
 assert.equal(alt.sensitivity.regenerationReview,false);
 for(const peak of Object.values(ex.peaks))positive(peak.ratio,1);
 near(ex.peaks.distribution.ratio,w.option.maxDistribution);
 near(ex.strengthMinKPa,2.11082888,1e-6);near(ex.strengthMaxKPa,76.26507892,1e-6);
 assert.deepEqual([w.pressure.partial,w.option.partial,w.option.widthMm,w.option.checked],[60,0,4240,2040]);
 near(w.option.minimum.qMinKPa,.590851396,1e-6);near(w.option.maximum.qMaxKPa,58.064970093,1e-6);
}
