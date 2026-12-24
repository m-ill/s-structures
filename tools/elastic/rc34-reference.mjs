// node tools/elastic/rc34-reference.mjs <OpenSees directory> <v3 export> [new JS file]
// The browser compares compact fingerprints. Full-precision comparison is
// done by rc34-opensees.py, never delegated to the binned fingerprints.
import assert from 'node:assert/strict';
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {cutIdentity,externalFingerprint,fingerprint,inputIdentity} from '../../src/design/rc31/rc34Reference.js';
import {record} from '../../src/design/rc31/rc34ReferenceData.js';
import {frameHash} from '../../src/design/rc31/analysis.js';

const [directory,run,out,...extra]=process.argv.slice(2);
assert.ok(directory&&run&&!extra.length,'<OpenSees directory> <v3 export> [new JS file]');
const sha=v=>createHash('sha256').update(v).digest('hex');
const raw=read(join(directory,'summary.json')),data=JSON.parse(raw);
assert.equal(data.format,'rc34-opensees-v1');
assert.equal(data.designTransferAllowed,false);
assert.equal(data.version,'3.8.0');
function table(name){
 const input=read(join(directory,name+'.csv'));
 assert.equal(sha(input),data.evidence[name+'.csv']);
 return input.toString('utf8').trim().split(/\r?\n/).slice(1).map(r=>r.split(','));
}
const a=table('axes'),z=table('intervals');
const json=name=>JSON.parse(read(join(run,name+'.json')));
const result={solver:data.solver,version:data.version,receipt:sha(raw),stages:{},
 eccentricity:data.eccentricity,releasedDiaphragmSensitivity:data.releasedDiaphragmSensitivity};
for(const [key,file,v] of [['trial','selected-book',json('review').trial],
 ['detail','detail-book',json('detail-review').direct]]){
 const model=json(file).pages[0].model,s=data.stages[key];
 assert.equal(frameHash(model),v.sourceHash);
 if(out)assert.equal(v.sourceHash,s.sourceHash);
 for(const [k,x] of Object.entries(s.absoluteMax))
  assert.ok(x>=0&&x<=data.absoluteTolerances[k]&&s.comparisons[k]>0,k);
 const group=rows=>rows.filter(r=>r[0]===key);
 const axes=group(a).map(([,c,id,m,n,status,count,p,q,r,t,flag])=>{
  assert.equal(status,+count?'NG':'OK');
  return [[c,id,m].join('|'),+count,+n,flag,+p,+q,+r,+t];
 });
 const zones=group(z).map(([,c,id,m,i,,p,q,zero,end,x,y])=>
  [[c,id,m,i].join('|'),zero==='True',end==='True',+p,+q,+x,+y]);
 for(const rows of [axes,zones])assert.equal(rows.length,new Set(rows.map(r=>r[0])).size);
 const actions=group(z).map(([,comboId,memberId,axis,index,...values])=>{
  const [N,Vy,Vz,T,My,Mz]=values.slice(11).map(Number);
  assert.ok([N,Vy,Vz,T,My,Mz].every(Number.isFinite));
  return {comboId,memberId,axis,index,N,Vy,Vz,T,My,Mz};
 });
 const bins={input:inputIdentity(model),...fingerprint(axes,zones),actions:cutIdentity({rows:actions})};
 const cuts=json('detail-review').cuts[key];
 assert.deepEqual({...externalFingerprint(model,v),actions:cutIdentity(cuts)},bins,key+' OpenSees receipt');
 assert.equal(bins.axisCount,1404);
 assert.equal(bins.zoneCount,s.strength.intervals);
 result.stages[key]={...bins,sourceHash:s.sourceHash,strength:s.strength,absoluteMax:s.absoluteMax};
}
if(out)write(out,'// Derived from the public OpenSees comparison. See tools/elastic/rc34-reference.mjs.\n'+
 'export const record='+JSON.stringify(result,null,1)+';\n',{flag:'wx'});
else assert.deepEqual(result,record);
console.log('OpenSees receipt',result.receipt);
