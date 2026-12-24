// Cross-check two complete local v2 exports without rerunning the solve.
// No networks, no output files and no changes to design qualification.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createRc31Model,RC31_PRELIMINARY} from '../../src/design/rc31/model.js';
import {auditResultants,compareReanalysis,proposeCorrections,RC31_REQUEST,RC31_VERSION,rc31Csv} from '../../src/design/rc31/workflow.js';
import {stabilityReview,intervalCsv} from '../../src/design/rc31/stabilityReview.js';
import {verifyRows,summarizeRows,rowKey} from '../../src/design/rc31/review.js';

const [first,second,...rest]=process.argv.slice(2);
if(!first||!second||rest.length)throw Error('Usage: node tools/elastic/rc31-compare-runs.mjs FIRST SECOND');
const stages=[['before','before'],['trial','selected']];
const differences={};
function compare(key,x,y,limit){
 assert.ok(Number.isFinite(x)&&Number.isFinite(y),key);
 const delta=Math.abs(x-y);
 assert.ok(delta<=limit,key+' difference '+delta+' exceeds '+limit);
 differences[key]=Math.max(differences[key]??0,delta);
}
function verifyModel(model,options){
 // Browser and Node trigonometry may change the last digits of bar coordinates.
 // Check each Book's own unmodified hash first and normalize only a local copy.
 const expected=createRc31Model(options);
 const actual=structuredClone(model);
 for(const [i,layout] of actual.designDetails.reinforcement.entries()){
  const ref=expected.designDetails.reinforcement[i];
  for(const [j,bar] of layout.bars.entries())for(const key of ['y','z']){
   compare('barCoordinateM',bar[key],ref.bars[j][key],1e-10);
   bar[key]=ref.bars[j][key];
  }
 }
 assert.deepEqual(actual,expected);
}
function load(dir){
 const read=name=>readFileSync(join(dir,name),'utf8');
 const packet=JSON.parse(read('review.json'));
 assert.equal(packet.version,RC31_VERSION);
 assert.deepEqual(packet.request,RC31_REQUEST);
 assert.equal(packet.selected,'trial');
 assert.equal(packet.disposition,'NG');
 assert.equal(packet.designTransferAllowed,false);
 assert.equal(packet.engineeringQualification,'NOT_ESTABLISHED');
 const {before,trial,changes,comparison}=packet;
 assert.deepEqual(proposeCorrections(before.rows),changes);
 assert.deepEqual(packet.initial,RC31_PRELIMINARY);
 assert.deepEqual(packet.proposed,Object.assign({},RC31_PRELIMINARY,...changes.map(c=>c.patch)));
 assert.deepEqual(compareReanalysis(before,trial,changes),comparison);
 assert.equal(comparison.accepted,true);
 for(const [key,name] of stages){
  const run=packet[key],model=extractProductModel(read(name+'-book.json'));
  assert.equal(run.sourceHash,frameHash(model));
  verifyModel(model,key==='before'?packet.initial:packet.proposed);
  assert.equal(run.designTransferAllowed,false);
  assert.deepEqual(run.coverage,verifyRows(model,run.rows));
  assert.deepEqual(run.summary,summarizeRows(run.rows));
  assert.deepEqual(run.stability,stabilityReview(model,run.rows));
  assert.ok(read(name+'-checks.csv')===rc31Csv(run),name+' review CSV');
  assert.deepEqual(run.comboIds,model.loadCombinations.map(c=>c.id));
  assert.deepEqual(run.responses.map(x=>x.id),run.comboIds);
  assert.deepEqual(auditResultants(model,run),packet.equilibrium[key]);
  assert.ok(packet.equilibrium[key].maxImbalanceKN<=1e-6);
  assert.equal(run.globalMethodQualified,false);
  const g=run.footingReview;
  assert.equal(g.designTransferAllowed,false);
  assert.equal(g.status,key==='before'?'NG':'PENDING_REVIEW');
  assert.deepEqual(g.ground,model.designDetails.ground);
  assert.deepEqual(g.footings,model.designDetails.foundations);
  assert.equal(g.summary.externalReviewCount,18);
  const supports=model.nodes.filter(n=>n.support==='fixed').map(n=>n.id).sort();
  assert.equal(supports.length,6);
  const bearing=new Map(g.rows.map(v=>[v.comboId+'|'+v.entityId,v]));
  assert.equal(bearing.size,g.rows.length);
  assert.equal(bearing.size,supports.length*run.comboIds.length);
  for(const r of run.responses){
   assert.ok(r.mesh.converged&&Number.isFinite(r.mesh.maximumNormalizedChange)&&r.mesh.maximumNormalizedChange<=1);
   assert.deepEqual(r.forces.map(f=>f.id).sort(),model.members.map(m=>m.id).sort());
   assert.deepEqual(r.levels.map(l=>l.level).sort(),[1,2,3]);
   assert.equal(r.maximumDrift,Math.max(...r.levels.map(l=>l.ratio)));
   assert.deepEqual(r.reactions.map(v=>v.node).sort(),supports);
   assert.ok(Math.abs(r.vertical-r.reactions.reduce((total,v)=>total+v.rz,0))<=1e-6);
   for(const {node,...reaction} of r.reactions){
    const index=r.id+'|foundation:'+node;
    const v=bearing.get(index);
    assert.ok(v&&bearing.delete(index),index);
    const footing=g.footings.find(f=>f.nodeId===node);
    assert.equal(v.footingId,footing.id+'@'+footing.version);
    assert.deepEqual(v.reaction,reaction,index);
   }
  }
  assert.equal(bearing.size,0);
 }
 assert.deepEqual(JSON.parse(read('ground-review.json')),trial.footingReview);
 const csv=read('stability-intervals.csv');
 assert.ok(csv===intervalCsv(before,trial),'stability CSV');
 return {packet,csv};
}
const a=load(first),b=load(second);
assert.deepEqual(a.packet.comparison,b.packet.comparison);
assert.ok(a.csv===b.csv,'Different stability intervals');
let decisions=0,envelopeComponents=0,responses=0;
for(const [stage] of stages){
 const left=a.packet[stage],right=b.packet[stage];
 assert.deepEqual(left.stability,right.stability);
 assert.deepEqual(left.comboIds,right.comboIds);
 const index=new Map(left.rows.map(r=>[rowKey(r),r]));
 for(const r of right.rows){
  const s=index.get(rowKey(r));
  assert.ok(s&&index.delete(rowKey(r)),rowKey(r));
  for(const k of ['status','reason','review','incomplete','codeStatus','failed','missing'])
   assert.deepEqual(r[k],s[k],rowKey(r)+' '+k);
  for(const k of ['ratio','capacity','demand','x']){
   if(s[k]==null||r[k]==null)assert.equal(r[k],s[k]);
   else compare(k,s[k],r[k],k==='ratio'?1e-8:1e-8*Math.max(1,Math.abs(s[k]),Math.abs(r[k])));
  }
  decisions++;
 }
 assert.equal(index.size,0);
 for(const [i,r] of right.responses.entries()){
  const s=left.responses[i];
  assert.equal(r.mesh.divisions,s.mesh.divisions);
  for(const l of r.levels){
   const ref=s.levels.find(v=>v.level===l.level);
   for(const k of ['dx','dy','ratio'])compare(k,l[k],ref[k],1e-10);
  }
  for(const z of r.reactions){
   const ref=s.reactions.find(v=>v.node===z.node);
   for(const k of ['rx','ry','rz','rmx','rmy','rmz'])compare(k,z[k],ref[k],1e-6);
  }
  for(const z of r.forces){
   const ref=s.forces.find(v=>v.id===z.id);
   for(const k of ['N','Vy','Vz','Tq','My','Mz']){
    compare(k,z[k],ref[k],1e-6);
    envelopeComponents++;
   }
  }
  responses++;
 }
}
assert.equal(decisions,34020);
assert.equal(responses,42);
assert.equal(envelopeComponents,9828);
console.log(JSON.stringify({agreement:true,decisions,responses,envelopeComponents,intervalCsvIdentical:true,
 maximumAbsoluteDifferences:differences,disposition:a.packet.disposition,designTransferAllowed:false}));
