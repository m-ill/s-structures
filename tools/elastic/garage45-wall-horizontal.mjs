import assert from 'node:assert/strict';
import {checkGarageWall} from '../../src/design/garage/wall.js';

const h={diameter:10,spacing:240,fy:500},v={diameter:13,spacing:230,fy:500};
const axis={length:5000,member:8,combination:'ULS'};
const item={kind:'sorting',mark:'W',thickness:350,fc:25,N:-400,
  schedule:{mark:'W',thickness:350,layers:2,h,v},provided:{h,v},
  moment:{value:1400,...axis},shear:{value:1150,...axis},
  printed:{horizontal:[700,0,1]}};
const run=(extra={},actual)=>checkGarageWall({...item,...extra},actual);
const sample=run(), c=sample.comparisons[0];
assert.equal(c.match,false);
assert.equal(c.worksheet.match,true);
assert.equal(c.worksheet.settingsConfirmed,false);
assert.equal(sample.status,'NG');
assert.equal(sample.checks.find(q=>q.id==='horizontal-shear-minimum').status,'NG');
assert.equal(sample.designTransferAllowed,false);
const t=.375*(.28*5*350*5000/1000+400/4);
assert.equal(sample.capacity.horizontalMinimum.threshold,t);
assert.equal(run({N:400}).capacity.horizontalMinimum.threshold,t);
assert.ok(run({shear:{...axis,value:t+.01}}).capacity.horizontalMinimum);
for (const result of [run({shear:{...axis,value:t}}),run({shear:{...axis,value:t-1}}),
  run({shear:{...item.shear,length:4999}}),run({shear:{...item.shear,member:4}}),
  run({shear:{...item.shear,combination:'ALT'}}),run({}, {thickness:350})]) {
  assert.equal(result.capacity.horizontalMinimum,undefined);
  assert.equal(result.comparisons[0].worksheet,undefined);
}
for (const [fy,required] of [[350,875],[400,875],[450,350000/450],[500,700],[600,700]]) {
  const q=run({provided:{v,h:{...h,fy,spacing:140}}});
  assert.ok(Math.abs(q.capacity.horizontalMinimum.required-required)<1e-8);
  assert.equal(q.checks.find(x=>x.id==='horizontal-shear-minimum').status,'OK');
  assert.equal(q.status,'NOT_CHECKED');
}
const other=run({printed:{horizontal:[880,0,1]}});
assert.equal(other.comparisons[0].worksheet.match,false);
assert.deepEqual(other.checks,sample.checks);
assert.deepEqual(run({printed:null}).checks,sample.checks);
const short=(sh,sv)=>run({thickness:200,printed:null,
  moment:{...item.moment,length:1500},shear:{...item.shear,length:1500,value:520},
  provided:{v:{...v,diameter:10,spacing:sv},h:{...h,diameter:13,spacing:sh}}});
const status=(r,id)=>r.checks.find(q=>q.id===id)?.status;
assert.equal(status(short(300,350),'horizontal-shear-spacing'),'OK');
assert.equal(status(short(350,350),'horizontal-shear-spacing'),'NOT_CHECKED');
assert.equal(status(short(455,350),'horizontal-shear-spacing'),'NG');
assert.equal(status(short(250,350),'vertical-shear-minimum'),'OK');
assert.equal(status(short(250,370),'vertical-shear-minimum'),'NG');
assert.equal(status(short(250,460),'vertical-shear-spacing'),'NG');
console.log('garage sorted wall horizontal minimum checks passed');
