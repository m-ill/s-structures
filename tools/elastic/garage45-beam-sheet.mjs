// Fictitious beam. The printed reference and any applied moment are deliberately absent.
import assert from 'node:assert/strict';
import {beamWorksheet} from '../../src/design/garage/beamWorksheet.js';

const near=(got,want)=>assert.ok(Number.isFinite(got) &&
  Math.abs(got-want)<1e-9*Math.max(1,Math.abs(want)),got+' vs '+want);
const section={
  widthMm:475,depthMm:660,fc:32,fy:500,centerMm:61,layerClearMm:29,
  top:{bar:22,layers:[5,4]},bottom:{bar:16,layers:[3]}
};
const before=structuredClone(section);
const a=beamWorksheet(section),b=beamWorksheet(section,'bottom');
assert.equal(a.branch,'compression-centroid');
assert.equal(a.steps,8);
const d=660-61-4*(22.2+29)/9,c=d*65/256;
near(a.d,d);
near(a.c,c);
near(a.a,.8*c);
near(a.dp,61);
const cc=.85*32*475*.8*c,cs=3*198.6*(660*(1-61/c)-.85*32);
const t=9*387.1*500;
near(a.residual,(t-cc-cs)/t);
near(a.capacity,.85*(cc*(d-.4*c)+cs*(d-61))/1e6);
near(a.tensionKN,t/1000);
near(a.compressionSteelKN,cs/1000);
assert.equal(b.branch,'single');
const ts=3*198.6*500,depth=ts/(.85*32*475);
near(b.a,depth);
near(b.capacity,.85*ts*(599-depth/2)/1e6);
near(b.residual,0);
near(b.compressionSteelKN,0);

const transition=beamWorksheet({...section,fc:28,fy:600});
const et=.0033*(599/transition.c-1);
near(transition.strain,et);
near(transition.phi,.65+.2*(et-.003)/.0045);
assert.ok(transition.phi>.65 && transition.phi<.85);
for (const v of [a,b,transition]) {
  assert.equal(v.settingsConfirmed,false);
  assert.equal(v.designTransferAllowed,false);
  assert.ok(v.searchResidual>=0 && v.searchResidual<=.01);
  near(v.capacity,v.phi*v.nominal);
}
assert.deepEqual(beamWorksheet({...section,top:section.bottom,bottom:section.top},'bottom'),a);
assert.deepEqual(beamWorksheet({...section,printed:{phiMnTop:[1,0,1]},negativeKNm:1}),a);
assert.deepEqual(section,before);

for (const patch of [
  {centerMm:undefined},{layerClearMm:-1},{fc:NaN},{fy:0},{widthMm:80},
  {depthMm:Infinity},{bottom:null},{top:{bar:22,layers:[]}},
  {top:{bar:22,layers:[2.2]}},{top:{bar:22,layers:[30]}},
  {top:{bar:22,layers:[5],centerMm:4}},{top:{bar:15,layers:[5]}},
  {top:{bar:41,layers:[9,9,9]},bottom:{bar:10,layers:[2]}}
]) assert.equal(beamWorksheet({...section,...patch}),undefined);
assert.equal(beamWorksheet(section,'side'),undefined);
assert.equal(beamWorksheet(),undefined);
console.log('PASS garage beam worksheet comparison');
