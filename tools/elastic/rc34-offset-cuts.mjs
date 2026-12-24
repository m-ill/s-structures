// Supplementary section checks for the same eccentric actions that governed
// the footing review. Recalculate the effective depth for the concurrent Pu.
// node tools/elastic/rc34-offset-cuts.mjs BOOK OFFSET_FOLDER NEW_FILE.json
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {memberForceFromRecovery} from '../../src/solver/memberForceField.js';
import {checkConcurrentSections} from './rc34-concurrent.mjs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {offsetSummary,offsetAxes} from '../../src/design/rc31/rc34OffsetStability.js';
import {eccentricModel} from '../../src/design/rc31/rc34Seismic.js';
import {caseSection} from '../../src/design/rc31/rc34Magnification.js';
const [book,folder,out,...rest]=process.argv.slice(2);
assert.ok(out&&!rest.length);
const origin=extractProductModel(readFileSync(book,'utf8'));
const sourceHash=frameHash(origin),detail='5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948';
assert.ok([detail,'8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358',
 '9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3'].includes(sourceHash));
const read=f=>JSON.parse(readFileSync(join(folder,f+'.json'),'utf8'));
const packet=read('offsets'),scope=offsetSummary(origin,packet);
const check=checkConcurrentSections(origin);
const rows=[];
for(const record of packet.rows){
 const {pattern,offset,comboId,sourceHash:hash}=record;
 const model=eccentricModel(origin,pattern,offset),actual=read(comboId+'-'+hash);
 assert.equal(frameHash(model),hash);
 assert.equal(actual.sourceHash,hash);assert.equal(actual.comboId,comboId);
 assert.equal(actual.designTransferAllowed,false);
 const combo=model.loadCombinations.find(c=>c.id===comboId);
 assert.deepEqual(actual.physical.combo,combo);
 assert.deepEqual(record.axes,actual.rows.flatMap(r=>offsetAxes(r.entityId,r.status,r.moments)));
 assert.equal(Object.keys(actual.recovery).length,39);
 for(const r of actual.rows){
  const member=r.entityId,info=actual.recovery[member];
  const s=caseSection(model,model.members.find(x=>x.id===member));
  assert.ok(info.version==='member-force-recovery-v3-piecewise'&&Math.abs(info.L-s.length)<1e-12);
  for(const {axis,diagnostic:z} of r.moments){
   for(const [i,p] of z.intervals.entries()){
    const {x,side}=p;
    const f=memberForceFromRecovery(info,x,side);
    const {N,Vy,Vz,Tq:T,My,Mz}=f;
    assert.ok([N,Vy,Vz,T,My,Mz].every(Number.isFinite)&&Math.abs(f[axis]-p.secondOrder)<1e-8);
    const ends=z.ends.filter(e=>e.exceeds&&e.x>=p.start&&e.x<=p.end);
    rows.push({comboId,offset,member,axis,index:i+1,start:p.start,end:p.end,x,side,
     firstZero:p.firstZero,physicalEnd:p.physicalEnd,ends:ends.map(q=>q.x===0?'i':'j').join(''),
     first:p.firstOrder,second:p.secondOrder,excess:p.maxExcess,N,Vy,Vz,T,My,Mz,
     ...check(model,member,combo,s,x,side,f)});
   }
  }
 }
}
const ends=rows.filter(r=>r.ends);
assert.equal(rows.length,scope.intervals);
assert.equal(ends.length,scope.endExcess);
assert.equal(new Set(rows.map(r=>[r.comboId,r.offset,r.member].join('|'))).size,scope.ng);
const peaks=group=>group.length?Object.fromEntries(['section','torsion','shearY','shearZ'].map(
 k=>[k,Math.max(...group.map(r=>r[k]))])):null;
const summary={stations:rows.length,met:rows.filter(r=>r.met).length,maximum:peaks(rows),
 endpointIntervals:ends.length,endpointMaximum:peaks(ends)};
assert.equal(frameHash(origin),sourceHash);
writeFileSync(out,JSON.stringify({sourceHash,scope,summary,rows,methodReviewRequired:true,designTransferAllowed:false})+'\n',{flag:'wx'});
console.log(JSON.stringify(summary));
