// Compare two complete v3 exports without reissuing the in-process receipt.
// Also run rc31-compare-runs.mjs and rc33-compare-runs.mjs for the base pair.
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {stableHash} from '../../src/core/stableHash.js';
import {offsetSummary} from '../../src/design/rc31/rc34OffsetStability.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {verifyRows,summarizeRows} from '../../src/design/rc31/review.js';
import {stabilityReview} from '../../src/design/rc31/stabilityReview.js';
import {RC34_REQUEST,auditResultants} from '../../src/design/rc31/workflow.js';
import {validateLinearRun} from '../../src/design/rc31/linearWorkflow.js';
import {DETAIL_CHANGES,RC34_VERSION} from '../../src/design/rc31/rc34Workflow.js';
import {detailFiles} from '../../src/design/rc31/rc34Files.js';
import {detailLedger} from '../../src/design/rc31/rc34Ledger.js';
import {compareOpenSees} from '../../src/design/rc31/rc34Reference.js';
import {bearingStudy} from '../../src/design/rc31/rc34Bearing.js';
import {selectWiderBase} from '../../src/design/rc31/rc34BaseOption.js';
import {energyStudy,restraintRows} from '../../src/design/rc31/rc34Energy.js';

const [first,second,...rest]=process.argv.slice(2);
if(!first||!second||rest.length)throw Error('Supply two V3 export directories');
const samples={},maxError={};
function compare(kind,x,y,eps=1e-8,relative=false){
 if(typeof x==='number'){
  const err=Math.abs(x-y);
  assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&err<=eps*(relative?Math.max(1,Math.abs(x),Math.abs(y)):1),
   kind+' difference '+err+' ('+x+' vs '+y+')');
  samples[kind]=(samples[kind]??0)+1;
  maxError[kind]=Math.max(maxError[kind]??0,err);
 }else if(x&&typeof x==='object'){
  assert.ok(y&&typeof y==='object'&&Array.isArray(x)===Array.isArray(y),kind);
  assert.deepEqual(Object.keys(x).sort(),Object.keys(y).sort(),kind);
  for(const k of Object.keys(x))compare(kind,x[k],y[k],eps,relative);
 }else assert.equal(y,x,kind);
}
function load(folder){
 const raw=name=>read(join(folder,name),'utf8'),json=name=>JSON.parse(raw(name+'.json'));
 const book=json('detail-book'),model=extractProductModel(raw('detail-book.json'));
 const candidate=json('detail-review'),{digest,...v}=candidate;
 const previous=json('review'),study=json('first-order');
 assert.equal(stableHash(v),digest);
 assert.equal(v.version,RC34_VERSION);assert.equal(v.version,book.fixtureVersion);
 assert.deepEqual(v.request,RC34_REQUEST);
 assert.equal(v.firstOrderDigest,study.digest);assert.equal(v.baselineHash,previous.trial.sourceHash);
 assert.equal(v.sourceHash,frameHash(model));assert.equal(v.direct.sourceHash,v.sourceHash);
 assert.deepEqual(v.proposed,{...previous.proposed,...DETAIL_CHANGES});
 assert.equal(v.selected,false);assert.equal(v.disposition,'REVIEW_REQUIRED');
 assert.equal(v.engineeringQualification,'NOT_ESTABLISHED');assert.equal(v.designTransferAllowed,false);
 const expected=createRc31Model(v.proposed),actual=structuredClone(model);
 for(const [i,layout] of actual.designDetails.reinforcement.entries()){
  const ref=expected.designDetails.reinforcement[i];
  for(const [j,bar] of layout.bars.entries())for(const k of ['y','z']){
   compare('barCoordinateM',bar[k],ref.bars[j][k],1e-10);bar[k]=ref.bars[j][k];
  }
 }
 assert.deepEqual(actual,expected);
 for(const run of [v.direct,v.linear]){
  assert.equal(run.designTransferAllowed,false);
  assert.equal(run.globalMethodQualified,false);
  assert.deepEqual(run.summary,summarizeRows(run.rows));
  assert.deepEqual(run.coverage,verifyRows(model,run.rows));
  assert.equal(run.rows.length,17010);
 }
 validateLinearRun(model,v.direct,v.linear);
 assert.deepEqual(v.equilibrium,auditResultants(model,v.direct));
 assert.deepEqual(v.direct.stability,stabilityReview(model,v.direct.rows));
 const {direct,linear,service,transfer,seismic,cuts,joints,base,details,magnification}=v;
 assert.deepEqual(v.ledger,detailLedger(model,direct,linear,magnification,details,v.ties,seismic,joints,base,transfer,service));
 assert.deepEqual(v.external,compareOpenSees(extractProductModel(raw('selected-book.json')),previous.trial,model,direct,cuts,seismic));
 assert.deepEqual(v.energy,energyStudy(model,direct,linear));
 assert.deepEqual(v.restraint,restraintRows(direct,linear));
 assert.ok(v.external.matched&&!v.summary.candidateBoundsMet);
 assert.deepEqual(Object.entries(v.summary.protectedChecks).filter(([,ok])=>!ok),[['eccentricEndLimit',false]]);
 const eccentric=offsetSummary(model,v.baseSeismic);
 assert.deepEqual(eccentric,v.summary.eccentric);
 assert.deepEqual([eccentric.ng,eccentric.axes,eccentric.intervals,eccentric.zeroes,eccentric.endExcess,
  eccentric.overFive,eccentric.peakExcess],[624,1248,1004,996,8,18,0]);
 assert.deepEqual(v.summary.pending,{source:999,computed:927,open:72,directNGIncluded:692,reclassified:0,externalGround:54});
 assert.equal(v.direct.summary.counts.NG,692);assert.equal(v.linear.summary.counts.NG,0);
 assert.equal(v.ledger.rows.filter(r=>r.reviewRequired).length,999);
 assert.ok(v.cuts.detail.rows.every(r=>r.met)&&v.cuts.detail.rows.length===1186);
 assert.equal(v.details.candidate.fabricationApproved,false);
 assert.equal(v.details.candidate.appliedToModel,false);
 assert.equal(v.details.candidate.scheduleHash,stableHash([v.sourceHash,details.candidate.schedule,details.candidate.shapes]));
 assert.deepEqual(v.pressure,bearingStudy(model,linear,seismic));
 assert.deepEqual(v.option.proposal,selectWiderBase(model,v.pressure));
 assert.equal(v.option.optionHash,stableHash(v.option.proposal.foundations));
 assert.deepEqual([v.option.appliedToModel,v.option.designTransferAllowed,v.option.soilApproved],[false,false,false]);
 assert.equal(v.option.summary.partial,0);assert.equal(v.pressure.summary.total.partial,60);
 assert.equal(v.option.summary.checked,2040);assert.equal(v.option.summary.regenerated,4);
 assert.equal(v.option.status,'REVIEW_REQUIRED');
 assert.equal(v.pressure.rows.length,1560);assert.equal(v.baseSeismic.rows.length,16);
 assert.equal(v.option.checks.length,5);
 for(const c of v.option.checks){
  const all=Object.values(c.records).flatMap(t=>t.rows);
  assert.equal(c.checked,408);assert.equal(all.length,c.checked);
  for(const r of all){
   assert.ok(r.qmin>=0);assert.deepEqual(r.open,[]);
   assert.equal(Object.keys(r.ratios).length,10);
   assert.ok(Object.values(r.ratios).every(x=>Number.isFinite(x)&&x>=0&&x<=1+1e-10));
  }
 }
 const exports=detailFiles(candidate,()=>book);assert.equal(exports.length,23);
 for(const [name,make] of exports)assert.ok(raw(name)===make(),name+' bytes');
 const html=raw('danb.html');
 for(const value of [v.sourceHash.slice(0,12),'OpenSees','직접 2차 해석의 초과 위치','독립기초의 배근과 정착','허용응력 조합과 부분 접촉','직사각형 독립기초 검토안','지진 편심과 기둥 단부모멘트'])
  assert.ok(html.includes(value),value);
 assert.ok(!html.match(/\b(NaN|Infinity|undefined)\b/));
 return v;
}

const a=load(first),b=load(second);
for(const mode of ['direct','linear']){
 const x=a[mode],y=b[mode];assert.deepEqual(x.comboIds,y.comboIds);
 assert.deepEqual(x.summary.counts,y.summary.counts);
 for(const [i,r] of x.rows.entries()){
  const s=y.rows[i];
  for(const k of ['comboId','entityId','checkId','status','reason','incomplete','review','codeStatus','failed','missing'])
   assert.deepEqual(r[k],s[k],mode+' row '+i+' '+k);
  for(const k of ['ratio','x','capacity','demand'])compare('checks',r[k],s[k],1e-8,true);
 }
 for(const [i,r] of x.responses.entries()){
  const s=y.responses[i];assert.equal(r.id,s.id);assert.equal(r.mesh.divisions,s.mesh.divisions);
  compare('levels',r.levels,s.levels,1e-10);
  compare('reaction',r.reactions,s.reactions,1e-6);
  compare('force',r.forces,s.forces,1e-6);
 }
}
for(const c of a.direct.comboIds){
 const x=a.physical[c],y=b.physical[c];assert.equal(x.method,'direct');assert.equal(y.method,'direct');
 compare('displacements',x.disp,y.disp,1e-10);compare('ends',x.memberResults,y.memberResults,1e-6);
}
for(const key of ['trial','detail'])compare('cuts',a.cuts[key].rows,b.cuts[key].rows,1e-8,true);
for(const key of ['transfer','energy','restraint','service','seismic','ledger','base','linearBase','magnification'])
 compare(key,a[key].rows,b[key].rows,1e-8,true);
for(const [i,x] of a.baseSeismic.rows.entries()){
 const y=b.baseSeismic.rows[i];
 compare('eccentricMembers',x.axes,y.axes,1e-6,true);
 assert.equal(y.comboId,x.comboId);assert.equal(y.offset,x.offset);assert.equal(y.pattern,x.pattern);
 for(const mode of ['linear','direct'])compare('eccentricReaction',x[mode],y[mode],1e-6);
}
compare('contact',a.pressure.rows,b.pressure.rows,1e-8,true);
compare('optionService',a.option.service,b.option.service,1e-8,true);
compare('optionPlacement',a.option.proposal.placement,b.option.proposal.placement,1e-9);
compare('optionRisks',a.option.risks,b.option.risks,1e-8);
for(const [i,x] of a.option.checks.entries()){
 const y=b.option.checks[i];
 assert.equal(x.dxMm,y.dxMm);assert.equal(x.dyMm,y.dyMm);
 for(const [group,t] of Object.entries(x.records))compare('optionStrength',t.rows,y.records[group].rows,1e-8,true);
}
compare('columnEnvelopes',a.transfer.columns,b.transfer.columns,1e-8,true);
for(const key of ['joints','linearJoints']){
 for(const [i,x] of a[key].members.entries()){
  const y=b[key].members[i];assert.equal(x.member,y.member);assert.equal(x.axis,y.axis);
  assert.equal(x.status,y.status);compare('seismicShear',x.ratio,y.ratio);
 }
 for(const [i,x] of a[key].joints.entries()){
  const y=b[key].joints[i];assert.equal(x.node,y.node);assert.equal(x.axis,y.axis);
  assert.equal(x.status,y.status);
  for(const k of ['panel','relation'])compare('jointBounds',x[k].ratio,y[k].ratio);
 }
}
for(const [i,x] of a.details.candidate.schedule.entries()){
 const y=b.details.candidate.schedule[i];assert.equal(x.id,y.id);assert.equal(x.status,y.status);
 for(const k of ['start','end','first','last','count','spacing','proposed'])compare('schedule',x[k],y[k],1e-9,true);
}
for(const [i,x] of a.details.candidate.shapes.entries()){
 const y=b.details.candidate.shapes[i];
 for(const k of ['B','H','cover','bars','diameter','hoop','phases'])compare('geometry',x[k],y[k],1e-9);
}
assert.equal(samples.ends,21*39*12);
console.log(JSON.stringify({agreement:true,version:a.version,decisions:34020,physicalComponents:samples.ends,
 stations:2*1186,candidateLedger:a.ledger.summary,samples,maximumAbsoluteDifferences:maxError,
 disposition:a.disposition,designTransferAllowed:false}));
