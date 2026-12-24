// Companion to c675.py. The original model is immutable and is never solved.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=p=>import(pathToFileURL(resolve('src/design/rc31',p+'.js')).href);
const {frameHash}=await load('analysis');
const {rc34DetailReview,rc34DetailCoverage}=await load('rc34DetailReview');
const {rc34SeismicJoint}=await load('rc34SeismicJoint');
const {seismicMembers,sectionProbe}=await load('rc34SeismicJointSection');
const {seismicCages,jointShearTrial}=await load('rc34SeismicJointShear');
const [folder,out]=process.argv.slice(2);
const read=(p,n)=>JSON.parse(fs.readFileSync(resolve(p,n+'.json')));
const model=read(folder,'test-book').pages[0].model;
const sourceHash=frameHash(model),events=read(out,'C675-recovered');
assert.equal(sourceHash,'9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3');
assert.equal(sourceHash,events.sourceHash);
const detail=rc34DetailReview(model);
const scheduleHash=detail.candidate.scheduleHash;
assert.equal(detail.candidate.status,'OK');
assert.equal(detail.candidate.appliedToModel,false);
const members=seismicMembers(model),cages=seismicCages(model,detail,sourceHash,members);
const probe=sectionProbe(),runs={};
const byId=new Map(model.loadCombinations.filter(q=>q.type==='strength').map(q=>[q.id,q]));
for(const mode of ['direct','linear']){
 const analysis=read(folder,mode),coverage=rc34DetailCoverage(model,detail,analysis);
 const native=rc34SeismicJoint(model,analysis,detail);
 assert.equal(native.sourceHash,sourceHash);
 assert.equal(native.scheduleHash,scheduleHash);
 assert(!native.appliedToModel&&!native.designTransferAllowed&&native.methodReviewRequired);
 assert.equal(coverage.sourceRowsReclassified,0);
 // The 18 nominal combinations always read their native output. Only the
 // 16 eccentric cases use independently recovered simultaneous force vectors.
 const cases=analysis.responses.filter(r=>byId.has(r.id)).map(r=>({
   key:r.id,forces:Object.fromEntries(r.forces.map(f=>[f.id,f]))}));
 cases.push(...events[mode]);
 assert.equal(cases.length,34);assert.equal(new Set(cases.map(t=>t.key)).size,34);
 const rows={};
 for(const {key,forces}of cases){
  const combo=byId.get(key.split('@')[0]);assert(combo);
  const axes={};
  for(const m of members.values()){
   const f=forces[m.id];assert(f&&[f.N,f.Vy,f.Vz,f.Tq].every(Number.isFinite));
   const sec=probe(m,m.column?f.N:0),cage=cages.get(m.id);
   for(const axis of m.axes){
    const ctx=sec[axis];
    const check=jointShearTrial(m,axis,combo,f,ctx,cage);
    const four=m.column?jointShearTrial(m,axis,combo,f,ctx,{...cage,legs:4}):null;
    assert(Number.isFinite(check.ratio)&&(!m.column||Number.isFinite(four.ratio)));
    const sides=[ctx.negative,ctx.positive].map(v=>[v.probable,v.neutralDepth,v.design,v.tensionBars,v.tensionArea,v.d]);
    axes[m.id+'-'+axis]={sides,Ve:check.Ve,ratio:check.ratio,perimeter:check.perimeter.ratio,
       four:four?.ratio,torsion:check.torsion.ratio};
   }
  }
  assert.equal(Object.keys(axes).length,57);
  rows[key]=axes;
 }
 runs[mode]={coverage,summary:native.summary,joints:native.joints,rows};
}
assert.equal(frameHash(model),sourceHash);
const emit=(k,x)=>fs.writeFileSync(resolve(out,k+'.json'),JSON.stringify(x)+'\n',{flag:'wx'});
emit('C675-geometry',detail);
emit('C675-native',{sourceHash,scheduleHash,runs,status:'NOT_CHECKED',
  designTransferAllowed:false,methodReviewRequired:true,appliedToModel:false});
