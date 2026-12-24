// Usage from the repository root. No files are written.
// node tools/elastic/rc34-base-test.mjs detail-book.json detail-review.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {stableHash} from '../../src/core/stableHash.js';
import {buildRc34BaseReview as build} from '../../src/design/rc31/rc34Base.js';
import {basePairs,baseWidths,baseAssembly,baseContactLimit} from '../../src/design/rc31/rc34BasePlan.js';
import {baseSection,baseStrength} from '../../src/design/rc31/rc34BaseStrength.js';

const [bookPath,reviewPath]=process.argv.slice(2);
if(bookPath==='--help' || process.argv.length!==4){
  console.log('node tools/elastic/rc34-base-test.mjs detail-book.json detail-review.json');
  process.exit(bookPath==='--help'?0:2);
}
const read=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const book=read(bookPath),detail=read(reviewPath),model=book.pages[0].model;
assert.equal(book.fixtureVersion,'rc34-kds-candidate-v1');
assert.equal(detail.version,book.fixtureVersion);
assert.equal(detail.sourceHash,frameHash(model));
assert.equal(detail.designTransferAllowed,false);
assert.equal(detail.selected,false);
assert.equal(detail.engineeringQualification,'NOT_ESTABLISHED');
assert.equal(detail.disposition,'REVIEW_REQUIRED');
assert.equal(detail.scope,undefined);
const {digest,...payload}=detail;
assert.equal(digest,stableHash(payload));

function inverseChecks(result){
  const {rows,assembly:{limits},summary:s}=result;
  const {contact,barEnd,position,depth}=limits;
  assert.deepEqual(limits.trialMm,{position:10,depth:13,barEnd:25});
  assert.equal(s.contactLimitMm,contact.perAxisMm);
  assert.equal(s.contactLimitMm,Math.min(...rows.map(r=>r.contactLimit.perAxisMm)));
  assert(s.contactLimitMm>10);
  assert.equal(contact.ties.length,4);
  assert.deepEqual(new Set(contact.ties.map(t=>t.entityId)),
    new Set(['N000','N002','N010','N012'].map(x=>'foundation:'+x)));
  const B=model.designDetails.foundations[0].B;
  for(const {contactLimit:v,N,columnN:P,mx,my} of rows){
    const q=(x,y)=>N/B**2-6*(Math.abs(mx+y*P/1000)+Math.abs(my-x*P/1000))/B**3;
    const worst=t=>Math.min(q(t,t),q(t,-t),q(-t,t),q(-t,-t));
    const r=v.perAxisMm;
    assert(Math.abs(worst(r))<1e-9 && worst(r-.0001)>0 && worst(r+.0001)<0);
    assert(Math.abs(v.radiusMm-Math.SQRT2*r)<1e-10);
    assert(Math.abs(v.oneAxisMm-2*r)<1e-10);
    for(const x of v.xRangeMm)assert(Math.abs(q(x,0))<1e-9);
    for(const y of v.yRangeMm)assert(Math.abs(q(0,y))<1e-9);
  }
  for(const [key,point] of Object.entries({barEnd,position,depth})){
    assert.equal(point.limitMm,Math.min(...Object.values(point.limitsMm)));
    assert.equal(point.limitMm,point.limitsMm[point.governing]);
    assert.equal(point.reserveMm,point.limitMm-limits.trialMm[key]);
    assert(point.reserveMm>0);
  }
  assert.equal(position.governing,'topCrossing');
  assert.equal(depth.governing,'cover');
  assert.equal(s.depthLimitMm,15);
  assert.equal(s.positionLimitMm,position.limitMm);
  assert.equal(s.endLimitMm,barEnd.limitMm);
  assert.equal(barEnd.governing,B===3.178?'punchingExtension':'bottomCrossing');
  assert(Math.abs(s.endLimitMm-(B===3.178?26.35:28+14/15))<1e-9);
}

function verify(run,saved){
  const original=JSON.stringify([model,run]);
  const result=build(model,run),s=result.summary;
  assert.equal(JSON.stringify([model,run]),original);
  assert.equal(result.designTransferAllowed,false);
  assert.equal(result.siteFitVerified,false);
  assert.equal(result.overturningFactorVerified,false);
  assert.equal(result.methodReviewRequired,true);
  assert.equal(result.assembly.siteToleranceVerified,false);
  assert.equal(result.assembly.exposureVerified,false);
  assert.equal(result.assembly.endClassificationVerified,false);
  assert.equal(result.assembly.layers.length,4);
  assert.equal(result.assembly.crossings*6,result.assembly.totalCrossings);
  assert(result.assembly.clearanceMet && result.assembly.anchorageRatio<1);
  if(result.assembly.fullContactAtOffset)assert(Object.values(result.assembly.maxShearBounds).every(v=>v>0 && v<1));
  assert.equal(result.widthsAreSensitivityOnly,true);
  assert.deepEqual([s.strength,s.service,s.aggregatePending,s.externalGround,s.planPairs],[108,18,126,54,15]);
  assert.deepEqual([s.strengthBoundsMet,s.slidingBoundsMet],[108,18]);
  assert.equal(result.strengthEvidence.punching.flexuralCredit,0);
  const story=result.storyOverturning;
  assert.equal(story.loadPatternQualified,false);
  assert.equal(story.seismicTau,1);
  assert.equal(story.results.length,16);
  assert.equal(story.results.filter(r=>r.type==='seismic').length,8);
  assert(story.results.every(r=>r.moments.length===3 && r.moments.every(Number.isFinite)));
  if(run.screen)assert(story.results.every(r=>Math.abs(r.difference)<1e-6));
  assert(result.strengthEvidence.checks.every(c=>c.met===108 && c.pending));
  assert.equal(s.sourceFailures,run.footingReview.summary.failedCheckCount);
  assert.equal(result.widths.find(w=>w.sideMm===3200).pairsAtLimit,4);
  assert.equal(result.widths.find(w=>w.sideMm===3200).clearMm,0);
  assert.equal(result.widths.find(w=>w.sideMm===3150).clearMm,25);
  assert(result.widths.every(w=>w.qMin>w.qMinAt10mm && w.qMinAt10mm>w.qMinAt15mm));
  let negatives=0;
  function reject(edit,reason) {
    const v={...run,footingReview:structuredClone(run.footingReview)};
    const m=structuredClone(model),r=v.footingReview.rows;
    edit(v,m,r,r.find(x=>x.purpose==='strength'),r.find(x=>x.purpose==='service'));
    assert.throws(()=>build(m,v),new RegExp('RC34_BASE_'+reason)); negatives++;
  }
  reject(v=>v.sourceHash='stale','STALE');
  reject((_,m)=>m.designDetails.foundations[0].B+=.001,'STALE');
  reject((v,m,r)=>r.pop(),'SCOPE');
  reject((v,m,r)=>r[1]=r[0],'IDENTITY');
  reject((v,m,r,a)=>a.reaction.rmz+=.1,'IDENTITY');
  reject((v,m,r,a)=>a.contact.qmin=-1,'FULL_CONTACT');
  reject((v,m,r,a)=>a.contact.pressurePlane[2]*=-1,'PRESSURE');
  reject((v,m,r,a)=>a.loadLedger.totalMx+=1,'totalMx');
  reject((v,m,r,a)=>a.checks.pop(),'COVERAGE');
  const by=(x,id)=>x.checks.find(c=>c.checkId==='foundation-'+id);
  reject((v,m,r,a)=>by(a,'code-compliance').missingCheckIds=[],'AGGREGATE');
  reject((v,m,r,a)=>by(a,'punching').shearRatio*=.5,'SHEAR');
  reject((v,m,r,a)=>by(a,'punching').extensionRatio=0,'EXTENSION');
  reject((v,m,r,a)=>by(a,'column-transfer').requiredBelow=0,'BELOW');
  reject((v,m,r,a,b)=>b.scopeHash='accepted','GROUND_SCOPE');
  reject((v,m,r,a,b)=>by(b,'plan-clearance').minimumClearance+=.001,'PLAN');
  reject((v,m,r,a,b)=>by(b,'differential-settlement').pairs.pop(),'PEERS');
  reject((v,m,r,a,b)=>by(b,'differential-settlement').pairs[1].distance+=1,'PAIR_DISTANCE');
  reject((v,m,r,a,b)=>by(b,'ground-review').status='OK','CHECK');
  reject((v,m,r,a)=>{by(a,'anchorage').ratio=0;
    v.rows=v.rows.map(x=>x.comboId===a.comboId && x.entityId===a.entityId && x.checkId==='foundation-anchorage'?
      {...x,ratio:0}:x);},'MAT_ANCHORAGE');
  const missing=[
    f=>delete f.aggregateMaxSize, f=>delete f.columnDevelopmentAbove, f=>delete f.reinforcement.topB,
    f=>f.reinforcement.bottomL.area=0, f=>f.reinforcement.bottomB.diameter=.01,
    f=>f.columnInterfaceClean=false, f=>f.cover=0, f=>f.columnEmbedmentLength+=.001
  ];
  for(const mutate of missing){
    const f=structuredClone(model.designDetails.foundations[0]);mutate(f);
    assert.throws(()=>baseSection(model,f),/RC34_BASE_/);
    negatives++;
  }
  const details=model.designDetails,f=details.foundations[0],sec=baseSection(model,f);
  const load={rx:0,ry:0,rz:100,rmx:0,rmy:0,rmz:0};
  const punch=baseStrength(sec,f,load,0,0).punching;
  const m=(punch.MS+punch.MT)/(1-(sec.b/f.B)**4);
  assert(Math.abs(baseStrength(sec,f,load,m/2,-m/2).punching.interaction-1)<1e-12);
  assert(baseStrength(sec,f,load,m/2,-m*.51).punching.interaction>1);
  assert(baseStrength(sec,f,{...load,rmz:1000},0,0).transfer.ratio>1);
  assert.equal(baseStrength(sec,f,{...load,rz:1e5},0,0).punching.interaction,null);
  assert.equal(stableHash(result),stableHash(saved),'saved footing evidence changed');
  assert.equal(result.assembly.totalCrossings,10368);
  assert.equal(result.assembly.fullContactAtOffset,true);
  assert.deepEqual(result.assembly.scenarios[0].negativeMargins,[]);
  assert(result.assembly.scenarios[1].negativeMargins.includes('punchingExtension'));
  inverseChecks(result);
  return {negativeMutations:negatives,contactBoundaries:result.rows.length,summary:s};
}

function geometryAlternatives(){
  const result=detail.base;
  for(const [side,h,e,top,extension] of [[3175,580,396,141.8,7.35],[3175,585,400,141.8,-.15],
      [3175,600,410,141.8,-22.65],[3178,585,400,142,1.35],[3178,602,407,142,-24.15]]) {
    const m=structuredClone(model);
    for(const f of m.designDetails.foundations){
      f.B=f.L=side/1000;
      f.thickness=h/1000;
      f.columnEmbedmentLength=e/1000;
      for(const face of ['topB','topL']) f.reinforcement[face].spacing=top/1000;
      const c=m.designDetails.reinforcement.find(r=>r.memberId===f.columnMemberId);
      c.startExtension=e/1000+c.endSetbackStart;
    }
    const fs=m.designDetails.foundations,a=fs[0],section=baseSection(m,a);
    const w=baseWidths(a,section,basePairs(m,fs),result.rows).find(x=>x.isInput);
    const assembly=baseAssembly(a,section,w,fs.length);
    assert.equal(assembly.totalCrossings,10368);
    assert(Math.abs(assembly.scenarios[0].marginsMm.punchingExtension-extension)<1e-8);
    assert.equal(assembly.scenarios[0].negativeMargins.length,extension>0?0:1);
    assert(assembly.scenarios[1].negativeMargins.includes('punchingExtension'));
  }
}

const direct=verify(detail.direct,detail.base);
const linear=verify(detail.linear,detail.linearBase);
geometryAlternatives();
for(const args of [[3,10,0,0,0],[3,10,11,0,0],[3,10,8,3,2],[3,10,8,4,4],[NaN,10,8,0,0]])
  assert.throws(()=>baseContactLimit(...args),/RC34_BASE_OFFSET_DOMAIN/);
assert.equal(baseContactLimit(3,10,10,0,0).perAxisMm,250);
console.log(JSON.stringify({direct,linear,geometryAlternatives:5,invalidOffsets:5,designTransferAllowed:false}));
