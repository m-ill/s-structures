// Compare two full R35 UI runs locally. Raw exports are never published.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {request35} from '../../src/design/rc31/rc35Results.js';

const [a,b,out,...extra]=process.argv.slice(2);
assert.ok(a&&b&&realpathSync(a)!==realpathSync(b)&&!extra.length,'RUN1 RUN2 [new summary.json]');
const meta=dir=>JSON.parse(readFileSync(join(dir,'browser.json')));
const first=meta(a),second=meta(b);
for(const m of [first,second]){
 assert.equal(m.full,true);assert.equal(m.sourceUnchanged,true);
 assert.deepEqual(m.errors,[]);assert.match(m.browser,/^\d+(\.\d+){3}$/);
}
const counts={ends:15600,columns:7200,bases:1200,cuts:10580};
const exports={};
for(const kind of ['packet','html',...Object.keys(counts)]){
 const name='RC35-R35-'+(kind==='html'?'danb.html':kind==='packet'?'review.json':kind+'.csv');
 const x=readFileSync(join(a,name)),y=readFileSync(join(b,name));
 assert.equal(x.length,first.downloads[kind]);assert.equal(y.length,second.downloads[kind]);
 assert.ok(x.equals(y),name+' differs');
 if(kind==='packet'){
  const q=JSON.parse(x);
  assert.deepEqual(q.request,request35('R35'));
  assert.deepEqual(q.stations.request,request35('R35','stations'));
  assert.equal(q.designTransferAllowed,false);assert.equal(q.engineeringQualification,'NOT_ESTABLISHED');
  assert.equal(q.summary.five,8);assert.equal(q.ends.length,8);
  assert.deepEqual(q.fivePercent.totals.sway,{over:50,alsoDirect:0,zeroShear:50});
  assert.equal(q.fivePercent.drift.combined,162);
  assert.equal(q.batchFootingRecord.corners.checks,576000);
  assert.equal(q.batchFootingRecord.corners.groundVerified,false);
  assert.equal(q.foundation.witness.options.length,12);
  assert.equal(q.stations.summary.direct.intervals,6574);
 }else if(kind==='html'){
  assert.equal(x.toString().split('class="page').length-1,11);
  for(const phrase of ['최소 전면 접촉압 검산','5% 초과량 최대 조합','중복 제외 58건','576,000회'])assert.ok(x.includes(phrase),phrase);
 }else assert.equal(x.toString().trim().split(/\r?\n/).length,counts[kind]+1);
 exports[name]={bytes:x.length,sha256:createHash('sha256').update(x).digest('hex')};
}
const summary={schema:'rc35-browser-comparison-v1',sourceHash:request35('R35').sourceHash,
 browsers:[first.browser,second.browser],full:true,sourceUnchanged:true,designTransferAllowed:false,
 engineeringQualification:'NOT_ESTABLISHED',rows:counts,pages:11,exports};
if(out)writeFileSync(out,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
console.log('R35 identical exports',summary.browsers, Object.keys(exports).length);
