import assert from 'node:assert/strict';
import {compareGarage,groundScope} from '../../src/design/garage/summary.js';
import {demandComparison} from '../../src/design/garage/references.js';

const base={ledger:{total:{E:5}},summary:{counts:{}},joints:[],walls:[],panels:[],
  members:[{id:'A',status:'NG',actions:[{compressionKN:100,ratios:{axial:1.2}}],
    checks:[{id:'axial',combo:'U',status:'NG',ratio:1.2},{id:'bar',combo:'D',status:'OK'}]}],
  foundations:{rows:[{id:'P',status:'REVIEW',cases:{service:{N:100,piles:[{x:100,y:0,reaction:51},{x:-100,y:0,reaction:49}]}}}],
    ground:{id:'Z',status:'REVIEW',loads:{area:12,net:2.3,groundMatched:true}}}};
const compare=edit=>{const t=structuredClone(base);edit(t);return compareGarage(base,t);};
assert.equal(groundScope(base).status,'REVIEW');
assert.equal(compare(t=>t.foundations.ground.loads.groundMatched=false).regressions[0].id,'Z');
assert.throws(()=>compare(t=>delete t.foundations.ground),/지반판/);
for(const ratio of [null,undefined,1.4]){
  const c=compare(t=>t.members[0].checks.push({id:'axial',combo:'U',status:'NG',ratio}));
  assert.equal(c.regressions.length,1);
}
assert.equal(compare(t=>t.members[0].checks.push({id:'bar',combo:'D',status:'NOT_CHECKED'})).regressions.length,1);
assert.equal(compare(t=>t.members[0].actions[0].ratios.axial=1.01).actionsChanged,false);
assert.equal(compare(t=>t.members[0].actions[0].compressionKN+=1).actionsChanged,true);
const redistributed=compare(t=>{
  const p=t.foundations.rows[0].cases.service.piles;
  p[0].reaction+=3;
  p[1].reaction-=3;
});
assert.equal(redistributed.loadsChanged,false);
assert.equal(redistributed.actionsChanged,true);

const mark='B',position='Middle',widthMm=500,depthMm=900;
const g={rc:{beams:[{id:'D',mark,widthMm,depthMm}],beamCases:[{id:'F',mark,widthMm,depthMm,position,shearKN:78}],
  columnCases:[]},precast:{columns:[]}};
const m={id:'R',kind:'beam',material:'RC',detail:'D',width:widthMm,depth:depthMm,actions:{stations:[{name:position,shearKN:91}]}};
const demand=()=>demandComparison(g,{rows:[]},[m],{rows:[]}).groups[0];
assert.equal(demand().fields[0].member,m.id);
assert.equal(demand().fields[0].computed,91);
m.depth++;
assert.equal(demand().wrongSection,1);
assert.equal(demand().count,0);
console.log('Verified action redistribution, ground scope, NG regressions and reference geometry.');
