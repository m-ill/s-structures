// Apply the same section checks to simultaneous OpenSees loads at each
// directional envelope exceedance maximum. The controlling combination
// supplies the entire vector, including the signed weak-axis moment.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {caseSection} from '../../src/design/rc31/rc34Magnification.js';
import {eccentricModel} from '../../src/design/rc31/rc34Seismic.js';
import {checkConcurrentSections} from './rc34-concurrent.mjs';

const [book,summary,forces,out,full,...extra]=process.argv.slice(2);
assert.ok(full&&!extra.length,'BOOK SUMMARY ACTIONS COMPACT.json ROWS.json');
const model=extractProductModel(readFileSync(book,'utf8'));
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const report=read(summary),audit=read(forces),hash=frameHash(model);
assert.equal(report.version,'rc34-envelopes-v1');
assert.equal(audit.version,'rc34-envelope-actions-v1');
assert.equal(report.trial,audit.trial);
assert.equal(hash,report.sourceHash);
assert.equal(hash,audit.sourceHash);
assert.equal(report.status,'NOT_CHECKED');
assert.equal(report.sameCombinationRuleRetained,true);
assert.equal(audit.mesh,8);
for(const item of [report,audit])assert.equal(item.designTransferAllowed,false);
const check=checkConcurrentSections(model);
const seen=new Set();
const shifted=new Map();
const rows=audit.rows.map(r=>{
 const {member,axis,count,sign,x,start,end,second:[cid,offset]}=r;
 assert.ok(['envelope','tie','each'].includes(r.trialPeak));
 const key=JSON.stringify([count,member,axis,sign,start,r.trialPeak,cid,offset]);
 assert.ok(!seen.has(key));seen.add(key);
 assert.ok(['My','Mz'].includes(axis)&&['positive','negative'].includes(sign));
 assert.ok([18,34].includes(count)&&[-.05,0,.05].includes(offset)&&(count===34||!offset));
 assert.ok([start,x,end,r.firstKNm,r.secondKNm,r.excessKNm,r.firstConcurrent].every(Number.isFinite));
 assert.ok(r.excessKNm>0&&Math.abs(r.excessKNm-r.secondKNm+1.4*r.firstKNm)<1e-9);
 assert.ok(start<=x+1e-12&&end>=x-1e-12&&end>start);
 const combo=model.loadCombinations.find(c=>c.id===cid);
 let actual=model;
 if(offset){
  const patterns=Object.keys(combo.factors).filter(k=>/^E[XY](-NEG)?$/.test(k));
  assert.equal(patterns.length,1);
  const id=patterns[0]+'|'+offset;
  if(!shifted.has(id))shifted.set(id,eccentricModel(model,patterns[0],offset));
  actual=shifted.get(id);
 }
 const s=caseSection(actual,actual.members.find(m=>m.id===member));
 assert.ok(start>=-1e-12&&end<=s.length+1e-10);
 assert.equal(r.actions.length,6);
 const [N,Vy,Vz,Tq,My,Mz]=r.actions;
 const f={N,Vy,Vz,Tq,My,Mz};
 assert.ok(Math.abs(f[axis]*(sign==='positive'?1:-1)-r.secondKNm)<=1e-9*(1+Math.abs(r.secondKNm)));
 assert.equal(r.over,Math.abs(f[axis])-1.4*Math.abs(r.firstConcurrent)>
  1e-9*(1+Math.max(Math.abs(f[axis]),Math.abs(r.firstConcurrent))));
 const side=x<s.length?'right':'left';
 return {...r,...check(actual,member,combo,s,x,side,f)};
});
assert.equal(hash,frameHash(model));
const totals={};
const run=report.runs.find(r=>r.mesh===8);
function peaks(group){
 const maximum=group.length?Object.fromEntries(['section','shearY','shearZ','torsion'].map(k=>{
  const r=group.reduce((u,v)=>v[k]>u[k]?v:u);
  return [k,{ratio:r[k],member:r.member,axis:r.axis,x:r.x,second:r.second}];
 })):null;
 return {stations:group.length,met:group.filter(r=>r.met).length,maximum,
  zeroFirstEnvelope:group.filter(r=>Math.abs(r.firstKNm)<=1e-9).length};
}
for(const t of ['nominal','combined']){
 const cases=rows.filter(r=>r.count===run[t].cases);
 const group=cases.filter(r=>r.trialPeak==='envelope');
 const ties=cases.filter(r=>r.trialPeak==='tie');
 const sub=cases.filter(r=>r.trialPeak==='each');
 const signed=run[t].signed;
 assert.equal(group.length,signed.intervals);
 assert.equal(ties.length,signed.tiedAtPeak);
 assert.equal(sub.length,signed.individual.peakCount);
 assert.equal(sub.filter(r=>!r.leads).length,signed.individual.notControlling);
 assert.equal(sub.filter(r=>r.over).length,signed.individual.ownOver);
 for(const r of ties)assert.ok(group.some(a=>a.member===r.member&&a.axis===r.axis&&a.sign===r.sign&&
    a.x===r.x&&a.start===r.start&&a.end===r.end&&a.secondKNm===r.secondKNm&&
    (r.second[0]!==a.second[0]||r.second[1]!==a.second[1])));
 assert.equal(group.filter(r=>r.over).length,signed.atPeakSameCombinationOver);
 assert.ok(Math.abs(group.reduce((s,r)=>s+r.end-r.start,0)-signed.totalWidthM)<1e-9);
 if(group.length)assert.ok(Math.abs(Math.max(...group.map(r=>r.excessKNm))-signed.maximum.excessKNm)<1e-9);
 else assert.equal(signed.maximum,null);
 totals[t]={...peaks(group),ties:peaks(ties),individual:peaks(sub)};
}
const archive=JSON.stringify({version:'rc34-envelope-cuts-v1',trial:report.trial,sourceHash:hash,
 mesh:8,designTransferAllowed:false,methodReviewRequired:true,rows})+'\n';
const evidence={...report,sectionChecks:totals,checksMesh:8,
 checkScope:'Concurrent actions at peak moment excess only, including tied cases. No bound on section utilization over the interval.',
 rowsSha256:createHash('sha256').update(archive).digest('hex'),methodReviewRequired:true};
writeFileSync(full,archive,{flag:'wx'});
writeFileSync(out,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log(report.trial,JSON.stringify(totals));
