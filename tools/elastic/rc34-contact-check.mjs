// node tools/elastic/rc34-contact-check.mjs RUN ground-envelope.json
// Verifies the JS export against Python's independent contact field.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {bearingStudy} from '../../src/design/rc31/rc34Bearing.js';
import {selectWiderBase} from '../../src/design/rc31/rc34BaseOption.js';

const [dir,file,...rest]=process.argv.slice(2);
assert.ok(file&&!rest.length,'Expected RUN ground-envelope.json');
const read=name=>JSON.parse(readFileSync(name));
const model=read(join(dir,'detail-book.json')).pages[0].model;
const {digest,...v}=read(join(dir,'detail-review.json')),f=read(file);
const {pressure,option:o}=v;
assert.equal(digest,stableHash(v));assert.equal(digest,f.reviewDigest);
assert.equal(frameHash(model),f.sourceHash);assert.equal(v.sourceHash,f.sourceHash);
assert.equal(f.preflight,false);assert.equal(f.externalPending,54);
for(const r of [v,f,pressure,o])assert.equal(r.designTransferAllowed,false);
assert.deepEqual(pressure,bearingStudy(model,v.linear,v.seismic));
assert.deepEqual(o.proposal,selectWiderBase(model,pressure));
assert.equal(o.optionHash,stableHash(o.proposal.foundations));
assert.ok(!o.appliedToModel&&!o.soilApproved&&o.methodReviewRequired);
const key=r=>[r.equation,r.pattern,r.offset,r.node,r.dxMm,r.dyMm].join('|');
const independent=new Map(f.rows.map(r=>[key(r),r]));
assert.equal(independent.size,1560);assert.equal(f.rows.length,1560);
assert.equal(pressure.rows.length,1560);assert.equal(o.service.length,1560);
const errors={};
function near(k,a,b,tol=1e-7){
 const diff=Math.abs(a-b);
 assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&diff<=tol,k+' difference '+diff);
 errors[k]=Math.max(errors[k]??0,diff);
}
const {B,L,H}=f.alternative;
assert.equal(B*1000,o.summary.widthMm);assert.equal(L,3.178);assert.equal(H,.585);
for(const [i,r] of pressure.rows.entries()){
 const ref=independent.get(key(r));assert.ok(ref&&independent.delete(key(r)));
 for(const k of ['P','N','Hx','Hy','Mx','My','Mz','areaRatio','areaM2','trialMinKPa','qMinKPa','qMaxKPa'])
  near(k,ref[k],r[k]);
 assert.equal(r.partial,ref.partial);
 for(let j=0;j<3;j++)near('plane',ref.planeKPa[j],r.planeKPa[j]);
 assert.ok(ref.muNecessary>=0&&ref.muSufficient>=ref.muNecessary-1e-10);
 const w=o.service[i];
 for(const k of ['comboId','dxMm','dyMm','node'])assert.equal(w[k],r[k]);
 const selfWeightKPa=(ref.N-ref.P)/(3.178*3.178);
 near('deadFactor',r.d*H*2.4*9.80665,selfWeightKPa);
 near('baseWeightKPa',r.weightKPa,selfWeightKPa);
 const n=ref.P+selfWeightKPa*B*L;
 const g=6*(Math.abs(ref.Mx)/L+Math.abs(ref.My)/B)/(B*L);
 assert.ok(n/(B*L)>g&&!w.partial);
 near('optionN',w.N,n);near('optionMin',w.qMinKPa,n/(B*L)-g);near('optionMax',w.qMaxKPa,n/(B*L)+g);
}
assert.equal(independent.size,0);
for(const [a,b] of [[pressure.summary.total,f.summary.all],[o.summary,f.alternative.summary.all]]){
 assert.equal(a.partial,b.partial);assert.equal(a.rows,b.count);
 near('minimum',a.minimum.trialMinKPa,b.minTrialKPa.value);near('maximum',a.maximum.qMaxKPa,b.maxGrossKPa.value);
}
assert.equal(o.checks.length,5);
const tests=new Set(),maxima={};
for(const p of o.checks)for(const group of Object.values(p.records))for(const r of group.rows){
 const id=[p.dxMm,p.dyMm,r.mode,r.comboId,r.offset,r.node].join('|');
 assert.ok(!tests.has(id)&&r.open.length===0);tests.add(id);
 const base=v.baseSeismic.rows.find(e=>e.comboId===r.comboId&&e.offset===r.offset);
 const response=r.offset===0?v[r.mode].responses.find(m=>m.id===r.comboId):base[r.mode];
 const action=response.reactions.find(a=>a.node===r.node);
 const d=model.loadCombinations.find(c=>c.id===r.comboId).factors.D;
 const avg=action.rz/(B*L)+d*H*2.4*9.80665;
 const mx=action.rmx-H*action.ry+p.dyMm*action.rz/1000;
 const my=action.rmy+H*action.rx-p.dxMm*action.rz/1000;
 const limit=6*(Math.abs(mx)/L+Math.abs(my)/B)/(B*L);
 near('strengthMin',r.qmin,avg-limit);near('strengthMax',r.qmax,avg+limit);
 assert.ok(r.qmin>0&&Object.keys(r.ratios).length===10);
 for(const [name,x] of Object.entries(r.ratios)){
  assert.ok(Number.isFinite(x)&&x>=0&&x<=1);
  maxima[name]=Math.max(maxima[name]??0,x);
 }
}
assert.equal(tests.size,2040);
assert.equal(o.summary.checked,tests.size);assert.equal(o.status,'REVIEW_REQUIRED');
assert.ok(o.risks.former.every(s=>s.intersects)&&o.risks.regenerated.every(s=>!s.intersects));
const e=o.risks.extension;
assert.deepEqual([e.previousCount,e.bottomCount,e.previousInputMm,e.bottomSpacingMm],[70,56,95,115]);
near('bottomPitch',e.pitchMm,3178/48);
near('previousPitch',e.previousPitchMm,3178/60);
assert.ok(e.previousAtTwoPointFiveMm< -4.88&&e.previousAtTwoPointFiveMm> -4.90);
near('improvedExtension',e.atTwoPointFiveMm,1.35);
near('fiftyExtension',e.atEndFiftyMm,-23.65);
assert.ok(e.eachClosingMm>8.73&&e.eachClosingMm<8.74);
console.log(JSON.stringify({version:'rc34-contact-agreement-v1',sourceHash:v.sourceHash,reviewDigest:digest,
 independent:f.summary,alternative:f.alternative,proof:f.proof,externalPending:f.externalPending,
 placement:o.proposal.placement,risks:o.risks,servicePressure:3120,originalServiceScopes:f.service.length,
 structure:tests.size,maxima,errors,disposition:o.status,designTransferAllowed:false}));
