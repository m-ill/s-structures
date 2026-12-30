import assert from 'node:assert/strict';
import {DESIGN_VERSION as version,runDesign,verifyDesign,evaluateSection} from '../../src/design/engine/index.js';
import {stableHash} from '../../src/core/stableHash.js';
import {designInput,fixedFrame} from '../../src/design/engine/input.js';
import {createLayout} from '../../src/design/engine/layout.js';
import {designReport} from '../../src/report/danb/designReport.js';
import {detail,audit} from '../../src/ui/design/views.js';
import {alternativeBook} from '../../src/ui/design/project.js';

const demand={comboId:'U',side:'point',x:0,N:-500,Vy:0,Vz:0,T:0,My:0,Mz:15};
const col={kind:'column',b:500,h:500,fc:35,fy:400,fyt:400,cover:45,aggregate:20,tolerance:0,
  diameter:22,top:3,bottom:3,side:1,tie:10,spacing:100,length:3};
function fixture(rows=[{}],overrides={}) {
 const schedule=rows.map((row,i)=>({...col,id:String.fromCharCode(65+i),demands:[{...demand}],comboIds:['U'],...row}));
 return {version,actionScope:'strength-cuts-mm-m-kN-MPa',schedule,
  settings:{mode:'both',columnSearch:'perimeter',goal:'steel',maxTrials:100,maxIterations:1},
  catalog:{column:{b:[500],h:[500],diameter:[22,25],top:[3],side:[1],tie:[10],spacing:[100,150],cover:[45],...overrides}}};
}
function check(q){
 const h=stableHash(q),r=runDesign(q);
 assert.equal(stableHash(q),h);assert.equal(r.sourceHash,h);
 verifyDesign(JSON.parse(JSON.stringify(r)),q);
 assert.equal(r.replayed,true);assert.equal(r.designTransferAllowed,false);
 assert.notEqual(r.status,'OK');assert(!alternativeBook(q,r).book);
 for(const g of r.columnReview?.items??[]){
  assert.equal(g.checked,g.ng+g.feasible+g.unknown+g.frameBlocked);
  assert.equal(g.total,g.rejected+g.checked+g.unavailable+g.dominated+g.deferred+g.shearRejected+g.repeatRejected);
  assert.equal(g.rejected,Object.values(g.details).reduce((a,b)=>a+b,0));
  assert.ok(g.checked<=g.trialLimit);
  assert.equal(g.trialLimit,q.settings.fixedColumnTrials??q.settings.maxTrials);
 }
 return r;
}

// A surveyed centroid remains specific to the as-read geometry. No
// pitch-only update can merge two different surveyed cages into one.
{
 const q=fixture([{centroidDepth:70},{centroidDepth:80}]);
 q.members=['A','B'].map(id=>({id,group:'AB'}));
 const r=check(q);
 assert.equal(r.after.summary.ng,0);
 assert.equal(r.columnReview.items[0].details.group,2);
 assert(r.after.rows.every(v=>v.spec.diameter===25&&v.spec.centroidDepth===undefined));
 q.catalog.column.diameter=[22];
 const blocked=check(q);
 assert.equal(blocked.changed.length,0);assert.equal(blocked.after.summary.ng,2);
 assert(blocked.after.problems.every(p=>p.reason==='GROUP_NOT_UNIFORM'));
}

// Use the specified available dimensions for automatically generated
// bar counts. The starting member alone gives a much too small range.
{
 const q=fixture([{b:350,h:350,tie:13,length:8}],
  {b:[1600],h:[1600],diameter:[32],tie:[13],spacing:[150]});
 delete q.catalog.column.top;delete q.catalog.column.side;
 q.settings.maxTrials=1;q.settings.fixedColumnTrials=2000;
 const r=check(q),c=r.groups[0].catalog;
 assert(c.top.includes(10)&&c.side.includes(7));
 assert.equal(r.after.summary.ng,0);assert.equal(r.after.rows[0].spec.b,1600);
 assert(r.columnReview.items[0].conclusive);
}
// The full user-designated lists are immutable. Large automatically
// generated ranges thin only unrequested hints, and disclose the reduction.
{
 const q=fixture([{b:1000,h:1000,length:8}],{});
 delete q.catalog;
 Object.assign(q.settings,{span:2,step:50});
 const g=createLayout(null,fixedFrame(q.schedule),designInput(q)).groups[0];
 assert.equal(g.hintsBeforeLimit,281250);
 assert(g.count<=250000&&g.count>0&&g.catalog.top.includes(3)&&g.catalog.top.includes(16));
 assert.deepEqual(g.catalog.top,g.catalog.bottom);
 q.catalog={column:{top:Array.from({length:15},(_,i)=>2+i),side:Array.from({length:15},(_,i)=>i)}};
 assert.throws(()=>runDesign(q),{code:'DESIGN_CATALOG_LIMIT'});
}
// Unequal existing faces can be retained as-is. Pairing governs proposals.
{
 const q=fixture([{top:3,bottom:5,spacing:150}],{top:[3,5],bottom:[5],spacing:[150]});
 const r=check(q);
 assert.equal(r.before.summary.ng,0);assert.deepEqual(r.changed,[]);
 assert.deepEqual(r.groups[0].retainedUnequal,['A']);assert.deepEqual(r.groups[0].catalog.top,[5]);
 q.members=[{id:'A',locks:['bottom']}];
 const held=check(q);
 assert.deepEqual(held.groups[0].catalog.top,[5]);
 q.members[0].locks.push('top');
 assert.throws(()=>runDesign(q),{code:'DESIGN_COLUMN_FACE_CONFLICT'});
 q.members[0].locked=true;
 const locked=check(q);
 assert.equal(locked.columnReview,undefined);assert.equal(locked.after.rows[0].spec.bottom,5);
}
{
 const q=fixture([{}],{top:[2,3,4],bottom:[2,4,5]});
 let r=check(q);
 assert.deepEqual(r.groups[0].catalog.top,[2,4]);
 assert.deepEqual(r.groups[0].catalog.bottom,[2,4]);
 assert.equal(r.after.rows[0].spec.top,r.after.rows[0].spec.bottom);
 delete q.catalog.column.bottom;q.members=[{id:'A',locks:['bottom','h']}];
 r=check(q);assert.deepEqual(r.groups[0].catalog.top,[3]);
 q.settings.mode='reinforcement';delete q.catalog.column.b;
 assert.deepEqual(check(q).groups[0].catalog.b,[500]);
 q.settings.mode='section';
 assert(!check(q).columnReview);
 q.settings.mode='evaluate';q.members=[];
 assert.deepEqual(check(q).changed,[]);
}
{
 const q=fixture([{demands:[{...demand,My:300,Mz:0}],spacing:150},{demands:[{...demand,My:300,Mz:0}],spacing:150,length:30}],
  {b:[450,500],spacing:[150]});
 q.members=[{id:'B',locked:true}];
 q.settings.goal='cost';
 for(const concrete of [300159,300160,300160.001,300161]){
  q.settings.prices={concrete,rebar:1050,steel:1050};
  const r=check(q);
  assert.equal(r.after.summary.ng,0);assert(!r.changed.includes('B'));
  if(concrete===300160.001){
   assert(r.columnReview.items[0].noGain);
   assert.equal(r.columnReview.changed,0);assert.deepEqual(r.changed,[]);
  }
 }
}
// At a fixed Nu, a small moment ratio must not hide a high axial ratio.
{
 const q=fixture([{demands:[{...demand,N:-3350,Mz:.1}]}]);
 Object.assign(q.settings,{mode:'evaluate',target:.75});
 const r=check(q),row=r.after.rows[0],bound=row.checks.find(c=>c.id==='rc-axial-bound');
 const As=8*387.1,capacity=.8*.65*(.85*35*(500**2-As)+400*As)/1000;
 assert.ok(Math.abs(bound.capacity-capacity)<1e-9);
 assert.ok(bound.ratio>.75&&bound.ratio<1);
 assert.equal(row.checks.find(c=>c.id==='reserve').at.sourceCheck,'rc-axial-bound');
 assert.equal(r.after.summary.ng,1);
 assert(evaluateSection(col,q.schedule[0].demands).forceRatio>=bound.ratio);
}
{
 const q=fixture([{demands:[{...demand,My:1800}]}],{b:[400,450,500,550],h:[450,500],side:[0,1,2]});
 q.settings.maxTrials=1;
 const capped=check(q);
 assert.equal(capped.truncated,true);assert.equal(capped.stop,'COLUMN_BUDGET');
 assert(capped.columnReview.items[0].deferred>0);assert.equal(capped.changed.length,0);
 for(const [k,v,code] of [['columnStrain','auto','DESIGN_COLUMN_POLICY'],['columnSearch',true,'DESIGN_COLUMN_POLICY'],
  ['fixedColumnTrials',25001,'DESIGN_COLUMN_TRIALS'],['fixedColumnTrials',0,'DESIGN_COLUMN_TRIALS']])
  assert.throws(()=>runDesign({...q,settings:{...q.settings,[k]:v}}),{code});
 const unsafe='<img src=x onerror=1>';
 q.schedule[0].id=unsafe;q.members=[{id:unsafe,group:unsafe}];
 const r=check(q),html=designReport(r).pages.join('\n')+detail(r,0)+audit(r);
 assert(!html.includes(unsafe));assert(html.includes('&lt;img'));
 for(const phrase of ['기둥 단면·주근 수 탐색','최소 인장변형률 적용 범위','주근 횡지지 추가 확인'])assert(html.includes(phrase));
 const clone=structuredClone(r);
 clone.after.rows[0].strainAudit.qualified=!clone.after.rows[0].strainAudit.qualified;
 assert.throws(()=>designReport(clone),{code:'DESIGN_RESULT_CHANGED'});
}
console.log('Paired column search, locks, budgets, reserve, grouping and reports passed');
