import assert from 'node:assert/strict';
import {columnLateral} from '../../src/design/engine/columnLateral.js';

// D22 = 22.2 mm. With a known 75 mm centroid the 150 mm boundary
// is b = 150 + 2*75 + 22.2 = 322.2 mm, irrespective of intermediate bars.
const base=Object.freeze({material:'rc',kind:'column',top:3,bottom:2,side:0,b:310,h:310,
 diameter:22,tie:10,spacing:100,length:3,cover:45,centroidDepth:75,tolerance:0});
const gap='CORNER_CLEAR_150',reserve=gap+'_TOLERANCE',alternate='ALTERNATE_BAR_UNSUPPORTED';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' vs '+b);
let count=0;
function check(patch,reasons){
 const spec=Object.freeze({...base,...patch}),result=columnLateral(spec);
 assert.equal(result.status,'NOT_CHECKED');
 assert.equal(result.designTransferAllowed,false);
 assert.equal(result.scope,'corners-only');
 assert.equal(result.limitMm,150);
 assert.equal(Object.hasOwn(result,'steelKg'),false);
 assert.equal(result.requiresAdditionalReview,reasons===null?null:!!reasons.length);
 assert.deepEqual(result.reasons,reasons??['LATERAL_GEOMETRY_UNAVAILABLE']);
 assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
 if(reasons===null){
  assert.deepEqual(result.faces,[]);
  for(const k of ['maxClearMm','maxClearLowerMm','maxClearUpperMm'])assert.equal(result[k],null);
 }else{
  const [top,bottom,side]=result.faces;
  assert.deepEqual(result.faces.map(f=>f.face),['top','bottom','side']);
  assert.deepEqual(result.faces.map(f=>f.multiplicity),[1,1,2]);
  assert.deepEqual([top.bars,bottom.bars,side.bars],[spec.top,spec.bottom,spec.side+2]);
  for(const key of ['clearMm','lowerMm','upperMm'])assert.equal(top[key],bottom[key]);
  close(result.maxClearLowerMm,result.maxClearMm-2*spec.tolerance);
  close(result.maxClearUpperMm,result.maxClearMm+2*spec.tolerance);
 }
 count++;
 return result;
}
assert.equal(columnLateral(),null);
assert.equal(columnLateral({...base,kind:'beam'}),null);
assert.equal(columnLateral({...base,material:'steel'}),null);
check({},[]);
for(const delta of [-1e-7,0,1e-7]){
 const r=check({b:322.2+delta},delta<0?[]:[gap]);
 const t=check({h:312.2+delta,tolerance:5},delta<0?[]:[reserve]);
 close(r.maxClearMm,150+delta);
 close(t.maxClearUpperMm,150+delta);
 if(delta===0){
  assert.equal(r.maxClearMm,150);
  assert.equal(t.maxClearUpperMm,150);
 }
}
check({top:2,bottom:2,side:0,h:400},[gap]);
assert.deepEqual(check({top:4},[alternate]).faces.map(f=>f.reasons),[[alternate],[],[]]);
assert.deepEqual(check({bottom:4,side:2},[alternate]).faces.map(f=>f.reasons),[[],[alternate],[alternate]]);
const large={top:4,bottom:5,side:2,b:450,h:500,tolerance:5};
const full=check(large,[alternate,gap]);
assert.deepEqual(check({...large,legs:4},[alternate,gap]),full);
close(full.maxClearMm,327.8);
close(check({centroidDepth:undefined},[gap]).maxClearMm,310-2*(45+9.53+19.06-(19.06-11.1)/Math.SQRT2)-22.2);
for(const invalid of [{tolerance:-1},{tolerance:NaN},{tolerance:45},{diameter:23},
 {side:1.5},{top:10},{centroidDepth:65},{centroidDepth:150}])check(invalid,null);
console.log(JSON.stringify({suite:'column-lateral-review',ok:true,count}));
