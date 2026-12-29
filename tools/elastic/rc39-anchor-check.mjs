// Stand-alone geometry regression. Optionally test a real C39 Book and its
// native linear/direct/sway comparator from the same run. No file writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {contacts38} from '../../src/design/rc31/rc38Contacts.js';
import {filletBarPath3d} from '../../src/design/rc/filletBarPath3d.js';
import {bars39,beamPaths39,beamAudit39,checkEnd39,jointBeams39,jointAudit39} from '../../src/design/rc39/anchor.js';
import {anchorAudit39,beamDemands39} from '../../src/design/rc39/anchorAudit.js';

import {detail39 as opt,dims39 as sizes} from '../../src/design/rc39/model.js';
const [dir,...extra]=process.argv.slice(2);
assert(!extra.length);
const g=80/3;
let joints=0,hooks=0,through=0,straight=0;
for(const [i,[wx,hx,wy,hy]]of sizes.entries()){
 const floor=i+1;
 for(const [axis,B,H]of [['X',wx,hx],['Y',wy,hy]]){
  const a=beamAudit39(axis,opt.colB,B,H,floor);
  assert.equal(a.n,axis==='X'?62:42);
  assert(a.coverAt5>=40&&a.adjacent>=g&&a.internal-2*a.jig>=g&&a.supportAt2<150);
  assert(a.firstMax<=50&&a.local<81&&a.adjacent7<g);
  assert.equal(a.unbound5<g,i===0);
  assert.equal(a.contacts,7*a.n);
  assert.equal(a.crossTies,3*a.n);
  const {bars,hoops,ties}=beamPaths39(axis,opt.colB,B,H,floor);
  for(let phase=0;phase<2;phase++){
   const h=contacts38(hoops[phase],bars,{faces:true});
   assert.equal(h.ids.length,10);
   for(const p of ties[phase]){
    const c=contacts38(p,bars,{ct:true});
    assert(Math.abs(c.bends[phase]-135)<1e-7&&Math.abs(c.bends[1-phase]-90)<1e-7);
   }
  }
 }
 for(const x of [0,1])for(const y of [0,1,2]){
  const r=jointAudit39(x,y,{...opt,floor,panelH:hx,above:hx/2+opt.roofHead,below:3000});
  assert.equal(r.crossings.contacts,20);
  assert(r.crossings.at5>=g&&Math.abs(r.crossings.freeAt5+10)<1e-7);
  for(const t of r.records){
   assert(t.ratio<1);
   if(t.kind==='through'){through++;continue}
   assert(t.compressionRatio<1&&t.at25.ratio<1);
   if(t.kind==='hook'){hooks++;assert(t.tail-5>=12*t.d&&t.side>=70&&t.vertical>=70)}
   else straight++;
  }
  joints++;
 }
}
assert.deepEqual([joints,hooks,straight,through],[18,120,180,60]);
assert.throws(()=>bars39('X',0),/STOREY/);
assert.throws(()=>beamAudit39('X',900,250,693,1),/COVER_OR_GAP/);
assert.throws(()=>beamAudit39('Y',900,249,690,2),/COVER_OR_GAP/);
assert.throws(()=>jointBeams39(900,51.3,2,1,1),/GRID/);
const settings={...opt,floor:1,panelH:695,above:407.5,below:3000};
const modelPaths=jointBeams39(900,opt.cover,1,2,1),bar=modelPaths[0];
const alter=(shift,tail,radius,dir=1)=>{
 const [first,bend]=bar.primitives,start=first.start.slice();
 const corner=[start[0],bar.bounds.max[1]+shift,start[2]];
 const end=[corner[0],corner[1],corner[2]+dir*(tail+radius)];
 assert.equal(bend.kind,'arc');
 return {...bar,...filletBarPath3d([start,corner,end],radius)};
};
for(const shift of [-5,5])assert.throws(()=>checkEnd39(alter(shift,158,45),settings),/FAR_FACE/);
assert.throws(()=>checkEnd39(alter(0,158,45,-1),settings),/L90/);
assert.throws(()=>checkEnd39(alter(0,157,45),settings),/L90/);
assert.throws(()=>checkEnd39(alter(0,158,44),settings),/L90/);
assert.throws(()=>checkEnd39(bar,{...settings,below:340}),/END_COVER/);
assert.throws(()=>checkEnd39(modelPaths[2],{...settings,colB:700}),/ENCLOSURE/);
const loose=beamPaths39('X',900,250,695,1,9);
assert.throws(()=>contacts38(loose.hoops[0],loose.bars,{faces:true}),/CONTACT_CLEARANCE/);
// Independent 2-D exact check. A vertical D25 or D29 projects to a point.
// Evaluate the orthogonal foot on each finite line and the radial foot
// on a quarter circle. Include 5 mm of possible extra free tail.
function columnCheck(model){
 const {abs,hypot,min,max}=Math;
 const axisGap=(beam,[x,y],diameter)=>{
  const lengths=beam.primitives.map((p,i)=>{
   const v=p.kind==='arc'?p.center:p.start,dx=x-v[1],dy=y-v[2];
   const dot=q=>q[1]*dx+q[2]*dy;
   if(p.kind==='line'){
    const u=p.startTangent,t=max(0,min(p.length+(i===2?5:0),dot(u)));
    return hypot(dx-t*u[1],dy-t*u[2]);
   }
   assert.equal(p.sweep,Math.PI/2);
   const u=dot(p.u),w=dot(p.v);
   return min(hypot(u-p.radius,w),hypot(u,w-p.radius),
    u>=0&&w>=0?abs(hypot(u,w)-p.radius):Infinity);
  });
  return min(...lengths)-(diameter+beam.diameter)/2-10;
 };
 let pairs=0,least=Infinity,failed=0;
 for(const j of model.designDetails.connections){
  const [f,x,y]=j.nodeId.slice(1).split('').map(Number);
  const current=jointBeams39(900,opt.cover,x,y,f),rejected=jointBeams39(900,51.3,x,y,f);
  const bars=model.designDetails.reinforcement.find(r=>r.memberId===j.columnMemberId).bars;
  assert.equal(bars.length,16);
  assert.equal(bars.filter(b=>b.designation==='D29').length,4);
  for(const b of bars){
   const point=[b.y,b.z].map(t=>Math.round(t*1e4)/10);
   const corner=point.every(v=>abs(v)===326.6),diameter=b.diameter*1000;
   assert.equal(b.designation,corner?'D29':'D25');
   assert(abs(diameter-(corner?28.6:25.4))<1e-8);
   const trial=point.map(v=>Math.sign(v)*({0:0,154.5:156,326.6:327,249:258}[abs(v)]));
   assert(trial.every(Number.isFinite));
   for(const [i,p]of current.entries()){
    pairs++;
    least=min(least,axisGap(p,[b.y*1000,b.z*1000],diameter));
    if(axisGap(rejected[i],trial,diameter)<g)failed++;
   }
  }
 }
 assert.equal(pairs,5760);assert.equal(failed,120);
 assert(least>=g&&abs(least-26.85)<1e-7&&least-.5<g);
 console.log('RC39 axial comparison',{pairs,least,failedInRejectedCase:failed});
}

if(dir){
 const get=f=>readFileSync(join(dir,f),'utf8');
 const model=extractProductModel(get('test-book.json')),native=JSON.parse(get('native.json'));
 const result=anchorAudit39(model,native,opt);
 columnCheck(model);
 assert.equal(result.counts.demandCases,6300);
 assert.equal(result.beam.stock.pieces,150);
 assert.equal(result.beam.stock.changes,3141);
 assert.equal(result.beam.extra2.status,'NG');
 assert.equal(result.companionSchedule,'OK');
 assert.equal(result.designTransferAllowed,false);
 assert.throws(()=>beamDemands39(model,{...native,sourceHash:''}),/SOURCE/);
 const one=Object.values(native.cases)[0];
 one.sway.ends.BX10[0]=.1;
 assert.throws(()=>beamDemands39(model,native),/UNIAXIAL_SCOPE/);
 delete one.sway.ends.BX10;
 assert.throws(()=>beamDemands39(model,native),/ACTIONS/);
}
console.log('RC39 beam anchorage', {joints,hooks,straight,through,book:!!dir});
