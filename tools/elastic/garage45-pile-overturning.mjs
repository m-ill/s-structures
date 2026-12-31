import assert from 'node:assert/strict';
import {comparePileCase} from '../../src/design/garage/pile.js';

const spec={width:3200,length:2400,depth:1100,unitWeight:23.75,diameter:450,
  column:{x:80,y:-40,width:650,length:700},allowCompression:1800,allowTension:0,
  piles:[-650,650].flatMap(y=>[-800,800].map(x=>({x,y})))};
const load={N:2600,Mx:70,My:-50,selfWeightFactor:0};
const base={id:'sample',spec,printed:{selfWeight:200.64},digits:{selfWeight:2},
  service:{...load,purpose:'service'},strength:{...load,purpose:'strength'}};
const common={weight:[200.64,2],armX:[1.6,3],armY:[1.2,3]};
const service={...common,factor:1,Rx:[321.02,2],Ry:[240.77,2]};
const strength={...common,factor:1.35,Rx:[433.38,2],Ry:[325.04,2]};
const sample={...base,overturning:{service,strength}};
const before=comparePileCase(base),result=comparePileCase(sample);
assert.deepEqual(result.service,before.service);
assert.deepEqual(result.strength,before.strength);
assert.equal(result.service.factoredWeight,0);
assert.equal(result.strength.factoredWeight,0);
assert.equal(result.comparisons.length,11);
assert.ok(result.comparisons.every(c=>c.match));
assert.equal(result.comparisons.filter(c=>c.basis==='repeat-layout').length,4);
assert.equal(result.overturning[1].reactionFactor,0);
assert.equal(result.overturning[1].factor,1.35);
assert.equal(result.overturning[1].designTransferAllowed,false);
assert.ok(result.holds.some(q=>q.includes('말뚝 반력 0 / 전도 저항 1.35')));
const changed=structuredClone(sample);
changed.overturning.service.Rx=[420,0];
const different=comparePileCase(changed);
assert.equal(different.comparisons.filter(q=>!q.match).length,1);
assert.deepEqual(different.overturning,result.overturning);
const denser=comparePileCase({...sample,spec:{...spec,unitWeight:25}});
assert.equal(denser.comparisons.filter(q=>q.match).length,4);
assert.equal(denser.strength.factoredWeight,0);
const unknown=comparePileCase({...base,overturning:{service:{...service,factor:null}}});
assert.equal(unknown.overturning[0].Rx,null);
assert.equal(unknown.comparisons.filter(q=>q.computed==null).length,2);
assert.ok(unknown.holds.some(q=>q.includes('전도 저항 단면')));
const zero=comparePileCase({...base,overturning:{strength:{...strength,factor:0}}});
assert.equal(zero.overturning[0].Ry,0);
assert.ok(zero.comparisons.some(q=>!q.match));
const malformed=comparePileCase({...base,overturning:{strength:{...strength,Rx:[12,-1]}}});
assert.ok(malformed.holds.some(h=>h.includes('자릿수')));
const bad=comparePileCase({...sample,spec:{...spec,unitWeight:0}});
assert.ok(bad.overturning.every(q=>q.weight===null&&q.Rx===null&&q.Ry===null));
console.log('garage pile concrete resistance worksheet checks passed');
