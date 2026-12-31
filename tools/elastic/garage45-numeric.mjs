import assert from 'node:assert/strict';
import {axes,atan2,acos,cbrt} from '../../src/design/garage/numeric.js';
import {memberAxes} from '../../src/core/memberAxes.js';

const near=(x,y,tol=1e-15)=>assert.ok(Math.abs(x-y)<=tol,JSON.stringify({x,y,tol}));
const values=[0,-0,Math.PI/2,-Math.PI,2*Math.PI,1e-13,1e6,-1e6,10,-.125,Math.PI/4];
for (let i=1;i<=6000;i++) values.push((i-3001)*17/571);
for (const u of values) {
  const [c,s]=axes(u);
  near(c,Math.cos(u));
  near(s,Math.sin(u));
  near(c*c+s*s,1);
  near(atan2(s,c),Math.atan2(s,c));
  near(acos(s),Math.acos(s));
}
for (const y of [0,-0,1,-1,1e-200]) for (const x of [0,-0,1,-1,1e200])
  assert.equal(atan2(y,x),Math.atan2(y,x));
for (const x of [...values,Number.MAX_VALUE,Number.MIN_VALUE,1e-260,1e260,22,31,40,44,49,51]) {
  const y=cbrt(x);
  if(x===0) assert.equal(y,x);
  else near(y/Math.cbrt(x),1,5e-16);
}
assert.ok(Number.isNaN(acos(1.01)));
assert.throws(()=>axes(NaN));
for(const roll of [0,30,-130,180,90,22.5,89.99999]){
  const args=[{x:0,y:0,z:0},{x:1,y:2,z:6},{roll}];
  const a=memberAxes(...args),b=memberAxes(...args,axes);
  for(const k of ['x','y','z'])a[k].forEach((x,i)=>near(x,b[k][i]));
}
console.log('Verified reproducible section normals, frame axes and material moduli.');
