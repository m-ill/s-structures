// Independent fresh application replay. No external solver, browser,
// evidence import, approximate-station fallback or desktop account needed.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {request36,tasks36,bind36,packet36} from '../../src/design/rc31/rc36Results.js';
import {review36} from '../../src/design/rc31/rc36Review.js';
import {summary36} from '../../src/design/rc31/rc36Summary.js';
import {csv36} from '../../src/design/rc31/rc36Csv.js';
import {report36} from '../../src/report/danb/rc36Report.js';
import {example36} from '../../src/ui/rc36/example.js';

const [mode,dir]=process.argv.slice(2);
assert.ok(mode==='--check'&&process.argv.length===3||mode==='--export'&&process.argv.length===4,'--check | --export NEW_DIRECTORY');
function verify(actual,expected,key='root'){
 if(typeof expected==='number'){
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=(Number.isInteger(expected)?0:3e-7),
   key+' '+actual+' vs '+expected);
 }else if(expected!==null&&typeof expected==='object'){
  assert.ok(actual!==null&&typeof actual==='object'&&Array.isArray(actual)===Array.isArray(expected),key);
  assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort(),key);
  for(const k of Object.keys(expected))verify(actual[k],expected[k],key+'.'+k);
 }else assert.equal(actual,expected,key);
}
const data={};
for(const step of tasks36){
 const q=request36(step),events=[];
 console.log('Computing',step);
 const result=await review36(q,(i,n)=>events.push([i,n]));
 assert.ok(events.length>0&&events.every(([i,n])=>Number.isInteger(i)&&i>=0&&i<=n));
 const [done,total]=events.at(-1);assert.equal(done,total);
 for(const field of ['fabricationApproved','designTransferAllowed','groundVerified','bracingAccepted','kAccepted'])
  assert.throws(()=>bind36(step,{...result,[field]:true}));
 assert.throws(()=>bind36(step,{...result,sourceHash:'unknown'}));
 assert.throws(()=>bind36(step,{...result,status:'OK'}));
 data[step]=result;
 console.log(step,'computed, steps',events.length);
}
const packet=packet36(data),s=summary36(data);
assert.ok(packet.complete&&packet.sourceRowsReclassified===0);
assert.throws(()=>packet36({}));
assert.throws(()=>summary36({capacity:data.capacity}));
assert.throws(()=>csv36(data,'__proto__'));
assert.throws(()=>csv36(data,'toString'));
verify(s,example36);
const report=report36();
assert.ok(report.pages.length===8&&report.sourceHash===packet.sourceHash.R36&&report.designTransferAllowed===false);
for(const p of report.pages)assert.doesNotMatch(p,/NaN|undefined|Infinity/);
const write=(name,text)=>{if(dir)writeFileSync(join(dir,name),text,{flag:'wx'});};
if(dir)mkdirSync(dir);
write('summary.json',JSON.stringify(s,null,2)+'\n');
write('review.json',JSON.stringify(packet)+'\n');
const counts={positions:2808,intervals:8820,axes:3600,stories:600,ends:90,offset:400,
 ties35:1152,ties36:216,original:1384,sections:11580,alternatives:23400,alternativeZones:5554};
for(const [key,n]of Object.entries(counts)){
 const text=csv36(data,key);
 assert.ok(text.startsWith('\ufeff')&&text.endsWith('\r\n'));
 const [head,...lines]=text.trim().split('\r\n');
 assert.equal(lines.length,n,key);
 const fields=head.split(',').length;
 assert.ok(lines.every(l=>l.split(',').length===fields&&!/(^|,)[=+@]|NaN|undefined|Infinity/.test(l)));
 write(key+'.csv',text);
}
for(const group of ['sections','originalPoints']){
 for(const v of data.capacity[group]){
  assert.equal(v.met,v.ratio<=1);
  assert.ok(Math.abs(v.second-v[v.axis])<1e-9);
 }
}
assert.equal(data.stability.offset.probes.filter(p=>p.kind==='rounded'&&p.over14).length,52);
assert.equal(data.stability.restraint.summary.unexcitedRootExceeds,912);
assert.equal(data.stability.trial.sweep.all.direct.five,0);
assert.equal(data.stability.trial.sweep.all.sway.five,32);
console.log('Verified R36 inputs, report, review-only restrictions and CSV rows',JSON.stringify(counts));
