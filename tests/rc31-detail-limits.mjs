import assert from 'node:assert/strict';
import {evaluateFootingPlanClearance} from '../src/design/foundation/footingPlanClearance.js';
import {createRc31Model} from '../src/design/rc31/model.js';
import {beamFaceProjections,contactLimit,marginNotes} from '../src/design/rc31/detailMargins.js';

const base=(id,B,x,y,offset=0)=>({node:{id,x,y},footing:{id,version:1,B,L:B,columnOffsetX:offset,
 footprintClearance:.2,footprintClearanceReference:'synthetic'}});
function pair(a,b,required=.2){
 let initial;
 for(const [x,y] of [[a,b],[b,a]]){
  x.footing.footprintClearance=required;
  const r=evaluateFootingPlanClearance({current:x,peers:new Map([[y.footing.id,y]])});
  assert.equal(r.comparedCount,1);
  assert.equal(r.incomplete,false);
  assert.equal(r.designTransferAllowed,false);
  if(x===a)initial=r;
  else assert.deepEqual([r.status,r.minimumClearance,r.governing.overlap,r.ratio],
   [initial.status,initial.minimumClearance,initial.governing.overlap,initial.ratio]);
 }
 return initial;
}
for(const [x,y] of [[0,3.4],[3.4,0],[-3.4,0],[0,-3.4]]){
 const r=pair(base('a',3.2,0,0),base('b',3.2,x,y));
 assert.equal(r.status,'OK');assert.equal(r.minimumClearance,.2);assert.equal(r.ratio,1);
 for(const width of [3.2000000000000006,3.200000001,3.201])
  assert.equal(pair(base('a',width,0,0),base('b',width,x,y)).status,'NG');
}
for(const [x,y] of [[3.3999999999999995,0],[0,-3.3999999999999995],[3.1199999999999997,0],[3.3199999999999994,3.36]])
 assert.equal(pair(base('a',3.2,0,0),base('b',3.2,x,y)).status,'NG');
const diagonal=required=>pair(base('a',3.2,0,0),base('b',3.2,3.32,3.36),required);
assert.equal(diagonal(.2).minimumClearance,.2);
assert.equal(diagonal(.2).status,'OK');
assert.equal(diagonal(.20000000000000004).status,'NG');
assert.equal(pair(base('a',3.2,1e9,0),base('b',3.2,1e9+3.4,0)).status,'OK');
assert.equal(pair(base('a',3.2,0,0,-.1),base('b',3.2,3.6,0,.1)).status,'OK');
assert.equal(pair(base('a',3.2,0,0),base('b',3.2,3.2,0),0).status,'OK');
const overlap=pair(base('a',3.2,0,0),base('b',3.2,3.1999999999999997,0),0);
assert.equal(overlap.status,'NG');assert.equal(overlap.governing.overlap,true);
assert.equal(overlap.ratio,null);
assert.equal(pair(base('a',1e-8,0,0),base('b',1e-8,1.2e-8,0),2e-9).status,'OK');
assert.equal(pair(base('a',1e-8,0,0),base('b',1e-8,1.2e-8,0),2.000000000001e-9).status,'NG');
let tested=0;
for(const [width,ng] of [[3.15,0],[3.2,0],[3.200000000000001,4],[3.25,4]]){
 const model=createRc31Model({footingWidth:width,columnWidth:.66,mainX:13,sideX:13,sideY:13,footingBottomSpacing:100});
 const peers=new Map(model.designDetails.foundations.map(footing=>[footing.id,{footing,node:model.nodes.find(n=>n.id===footing.nodeId)}]));
 const checks=[...peers.values()].map(current=>evaluateFootingPlanClearance({current,peers}));
 assert.equal(checks.length,6);assert.equal(checks.reduce((s,r)=>s+r.violationCount,0)/2,ng);
 assert.ok(checks.every(r=>r.comparedCount===5&&!r.incomplete));tested+=15;
 if(width!==3.2)continue;
 const faces=beamFaceProjections(model);
 assert.equal(faces.length,42);
 assert.equal(faces.filter(x=>x.projectionCrosses).length,42);
 for(const r of faces){
  const x=r.member.startsWith('BX');
  assert.ok(Math.abs(r.hoop*1000-(x?-.894032258:-2.156304348))<1e-8);
  assert.ok(Math.abs(r.first-.004765-r.hoop)<1e-9&&r.crossTie>0);
 }
 const d=model.designDetails.reinforcement.find(a=>a.memberId==='BX10');
 const near=()=>beamFaceProjections(model).find(x=>x.member==='BX10'&&x.node==='N100');
 for(const delta of [-.012,0,.012]){
  d.tieFirstStart=.33+delta-4*d.stirrups.spacing;
  const r=near();
  assert.ok(Math.abs(r.hoop-(Math.abs(delta)-.004765))<1e-10);
  assert.equal(r.projectionCrosses,delta===0);
 }
 d.crossTiePlaneOffsets.fill('-.012');
 assert.ok(near().crossTie<0&&near().hoop>0&&near().projectionCrosses);
 d.crossTiePlaneOffsets=[];
 assert.throws(()=>beamFaceProjections(model),/HOOP_STATIONS/);
}
const comboIds=Array.from({length:21},(_,i)=>'c'+i),footings=Array.from({length:6},(_,i)=>({nodeId:'n'+i}));
const rows=comboIds.flatMap(comboId=>footings.map(({nodeId})=>({comboId,entityId:'foundation:'+nodeId,contact:{ok:true,contact:'full',qmin:2}})));
rows[65].contact.qmin=.7;
const run={comboIds,footingReview:{footings,rows}};
const p=contactLimit(run);
assert.deepEqual(p,{min:.7,governing:[{comboId:'c10',node:'n5'}]});
rows[64].contact.contact='partial';
assert.equal(contactLimit(run),null);
const range={before:p,selected:null};
const warnings=marginNotes({direct:range,linear:range,faces:beamFaceProjections(createRc31Model())});
assert.ok(warnings[0][1].includes('전면 접촉 미확인'));
rows[64]=rows[65];
assert.throws(()=>contactLimit(run),/CONTACT_SCOPE/);
console.log('PASS',tested,'footing pairs, exact decimal boundaries, 42 projected beam faces and incomplete pressure data');

// Independent integer-millimetre reference, including large survey coordinates.
const make=(id,x,y,b,h,o,p,min)=>({node:{x:x/1000,y:y/1000},footing:{id,B:b/1000,L:h/1000,columnOffsetX:o/1000,columnOffsetY:p/1000,footprintClearance:min/1000,footprintClearanceReference:'test'}});
let n=0,ng=0,edge=0;
for(const origin of [0,-13672,9876543,1e12])for(let i=1;i<=64;i++)for(const [x,y] of [[0,0],[3,4],[0,5],[5,0],[-1,-1],[6,8]])for(const delta of [-1,0,1])for (const direction of [-1,1]){
 const req=x===6?10*i:(x===-1||x===0&&y===0)?0:5*i,k=x*i+delta,l=y*i;
 const a=make('a',origin,origin-99,3150,3200,35,63,req),b=make('b',origin-35+direction*(3175+k)+42,origin-99-63+direction*(3250+l)-22,3200,3300,42,-22,req);
 const r=evaluateFootingPlanClearance({current:a,peers:new Map([['b',b]])});
 const expected=Math.max(0,k)**2+Math.max(0,l)**2-req**2,f=k<0&&l<0||expected<0;
 assert.equal(r.status,f?'NG':'OK');assert.equal(r.governing.overlap,k<0&&l<0);
 if(!f&&expected===0){assert.equal(r.minimumClearance,req/1000);edge++}
 ng+=Number(f);n++;
}
assert.deepEqual({n,ng,edge},{n:9216,ng:3064,edge:3592});
console.log('PASS',n,'independent grid comparisons including',edge,'exact limits');
