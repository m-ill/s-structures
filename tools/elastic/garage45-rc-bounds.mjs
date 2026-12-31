// Synthetic column. Independent interval checks on the printed K, Cm,
// slenderness and threshold of a single worksheet. No project files.
import assert from 'node:assert/strict';
import {rcReferences} from '../../src/design/garage/rc.js';

const digits=Object.fromEntries(['KX','KY','CmX','CmY','beta','Pu','MX','MY'].map(k=>[k,[3,1]]));
const sample={
  id:'sample',kind:'column',method:'tied',page:1,widthMm:350,depthMm:500,spanM:5.4,
  centerMm:55,fc:30,fy:500,fys:400,ec:26500,unitWeight:25,
  bars:{bar:19,count:8,rows:3},
  tie:{bar:10,spacingMm:125,middleMm:160,crossBar:10,crossFy:400,crossX:1,crossY:1},
  kx:.9,ky:.65,cmx:.9,cmy:.6,betaDns:.6,inputMoments:[160,35],inputDigits:digits,
  reference:{compressionKN:1200,mxKNm:171.2,myKNm:35,shearXKN:40,shearYKN:50,compressionXKN:1200,compressionYKN:1200}
};

function run(printed={},overrides={}) {
  const o={...sample,printed:{actualx:[171.2,2,2],deltax:[1.07,4,2],...printed},...overrides};
  const snapshot=JSON.stringify(o);
  const [row]=rcReferences({columnCases:[o],beamCases:[]});
  assert.equal(JSON.stringify(o),snapshot);
  const fields=Object.fromEntries(row.comparisons.map(v=>[v.id,v]));
  assert.equal(row.designTransferAllowed,false);
  return {fields,row};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,'received '+a+', expected '+b);
const slender={klrX:[32.4,2,2]},limit={limitX:[25,2,2]};
const raw=run(),both=run({...slender,...limit});
for(const input of [raw,run(slender),run(limit)]) {
  // Each constraint alone still permits both printed output cells.
  for(const key of ['actualx','deltax']) {
    assert.equal(input.fields[key].match,false);
    assert.equal(input.fields[key].withinResolution,true);
  }
}
// K, Cm are printed to .001. L/(.3h) = 36. The two adjacent cells
// restrict their half-widths to .005/36 and .005/30 respectively.
for(const s of [-1,1]) {
  const k=.9+s*.005/36,cm=.9+s*.005/30;
  const critical=Math.PI**2*.4*26500*350*500**3/(12*(1.6+s*.0005)*(5400*k)**2)/1000;
  const zoom=cm/(1-(1200+s*.0005)/(.75*critical)),i=(s+1)/2;
  near(both.fields.deltax.inputBand[i],zoom);
  near(both.fields.actualx.inputBand[i],zoom*(160+s*.0005));
}
for(const key of ['actualx','deltax']) {
  assert.equal(both.fields[key].withinResolution,false);
  assert.equal(both.fields[key].computed,raw.fields[key].computed);
  assert.equal(both.fields[key].match,false);
}
assert.deepEqual(both.row.checks,raw.row.checks);
assert.deepEqual(both.row.capacity,raw.row.capacity);
assert.equal(run({...slender,...limit,actualx:[171.16,2,2]}).fields.actualx.withinResolution,true);

// Inconsistent companion cells cannot justify a rounding explanation.
for(const companion of [{klrX:[29,2,2]},{limitX:[41,2,2]}]) {
  assert.ok(!run(companion).fields.actualx.withinResolution);
}
// The flat part min(40,52-30 Cm) includes every Cm below .4.
const flat=run({limitX:[40,2,2],actualx:[160.0004,4,2]},{cmx:.3});
assert.equal(flat.fields.actualx.withinResolution,true);
near(flat.fields.actualx.inputBand[0],159.9995);
near(flat.fields.actualx.inputBand[1],160.0005);
// Only the same axis and worksheet basis are admissible.
assert.ok(run({klrY:[29,2,2],limitY:[41,2,2]}).fields.actualx.withinResolution);
assert.ok(run({klrX:[29,2,2,'model']}).fields.actualx.withinResolution);
// The comparison must not reconstruct an unrecorded input or cross
// the branch boundary KL/r = 52 - 30 Cm.
assert.ok(!run({...slender,...limit},{inputDigits:{...digits,KX:undefined}}).fields.actualx.withinResolution);
assert.ok(!run({},{kx:.75,cmx:.833}).fields.actualx.withinResolution);
console.log('PASS garage RC column limits and simultaneous input precision');
