// Guard the separate drift / second-order checks and complete offset exports.
// node tools/elastic/rc34-offset-tests.mjs --self-test | <rc31 output folder>
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {stableHash} from '../../src/core/stableHash.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {offsetSummary,offsetAxes,offsetRows} from '../../src/design/rc31/rc34OffsetStability.js';

for(const limit of [1.05,1.4]){
 const zero=endMoment(0,0,limit);
 assert.equal(zero.ratio,null);
 assert.equal(zero.exceeds,false);
 assert.equal(zero.signReversed,false);
 assert.equal(endMoment(0,1e-9,limit).exceeds,false);
 assert.equal(endMoment(0,1.01e-9,limit).exceeds,true);
 assert.equal(endMoment(-1,-limit,limit).exceeds,false);
 assert.equal(endMoment(-1,limit,limit).signReversed,true);
 assert.equal(endMoment(1,limit+2e-9,limit).exceeds,false);
 assert.equal(endMoment(1,limit+3e-9,limit).exceeds,true);
 assert.equal(endMoment(-1,-limit-3e-9,limit).exceeds,true);
}
for(const args of [[0,null,1.4],[Infinity,1,1.05],[0,NaN,1.05],[0,0,1.41]])
 assert.throws(()=>endMoment(...args),/RC34_END_MOMENT_INPUT/);
const sample=['My','Mz'].map(axis=>({axis,
 diagnostic:{length:3,ends:[{x:0,firstOrder:0,secondOrder:0,exceeds:false},
  {x:3,firstOrder:-1,secondOrder:1.2,exceeds:false}],intervals:[]},
 peaks:[1,-1].map(sign=>({sign,first:{value:2},second:{value:2.01}}))}));
const [a,b]=offsetAxes('C100','OK',sample);
assert.ok(a.ends[1].signReversed&&b.ends[1].overFive&&!a.ends[1].overLimit);
assert.equal(offsetAxes('BX10','OK',sample)[0].ends[1].overFive,null);
assert.throws(()=>offsetAxes('C100','OK',sample.toReversed()));
assert.throws(()=>offsetAxes('C100','NG',sample));
sample[0].diagnostic.ends[1].secondOrder=2;
assert.throws(()=>offsetAxes('C100','OK',sample));
const [folder,...rest]=process.argv.slice(2);
assert.ok(folder&&!rest.length);
if(folder!=='--self-test'){
 const raw=name=>readFileSync(join(folder,name),'utf8');
 const model=extractProductModel(raw('detail-book.json'));
 const {digest,...v}=JSON.parse(raw('detail-review.json'));
 assert.equal(stableHash(v),digest);
 const packet=v.baseSeismic,s=offsetSummary(model,packet);
 assert.deepEqual(s,v.summary.eccentric);
 assert.deepEqual([s.cases,s.ng,s.axes,s.ngAxes,s.intervals,s.zeroes,s.onlyEnds,s.endExcess,s.overFive,
  s.peakExcess,s.zeroAndEnd,s.other,s.signReversals],[624,624,1248,844,1004,996,8,8,18,0,0,0,0]);
 assert.equal(offsetRows(packet).length,1248);
 assert.equal(v.summary.candidateBoundsMet,false);
 assert.equal(v.summary.protectedChecks.eccentricEndLimit,false);
 const rejected=change=>{
  const p=structuredClone(packet),axes=p.rows[0].axes;
  change(p,axes,axes.find(r=>r.intervals.length).intervals[0]);
  assert.throws(()=>offsetSummary(model,p),/RC34_/);
 };
 rejected(p=>p.rows.pop());
 rejected(p=>p.sourceHash='stale');
 rejected(p=>p.rows[0].sourceHash=p.rows[1].sourceHash);
 rejected(p=>p.designTransferAllowed=true);
 rejected(p=>p.rows[0].direct.reactions.pop());
 rejected((p,axes)=>axes.pop());
 rejected((p,axes)=>axes[0]=axes[1]);
 rejected((p,axes)=>axes[0].ends[0].signReversed=true);
 rejected((p,axes)=>axes[0].ends[0].ratio=-1);
 rejected((p,axes)=>axes[0].peakLimits[0]=true);
 rejected((p,axes)=>axes[0].ends[0].overLimit=!axes[0].ends[0].overLimit);
 rejected((p,axes,i)=>i.firstZeroX=-1);
 rejected((p,axes,i)=>i.maxExcess=0);
 rejected((p,axes,i)=>i.end=i.start);
 rejected(p=>{
  const r=p.rows.flatMap(c=>c.axes).find(a=>a.ends.some(e=>e.overLimit));
  r.intervals=r.intervals.filter(i=>!i.physicalEnd);
 });
}
console.log('RC34 eccentric frame and end moment checks passed');
