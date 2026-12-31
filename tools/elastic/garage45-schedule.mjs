import assert from 'node:assert/strict';
import {comparableSchedules,demandComparison} from '../../src/design/garage/references.js';
import {governing,panelStudyRows} from '../../src/design/garage/summary.js';

const common={widthMm:500,depthMm:750,fc:30,fy:500,fys:400,centerMm:65};
const bar={bar:19,layers:[4,2]};
const s={name:'All Section',page:12,closed:true,top:bar,bottom:{bar:22,layers:[5]},
  tie:{legs:2,bar:10,spacingMm:150}};
const detail=(id,page)=>({id,mark:id,...common,stations:structuredClone([s]),page});
const rc={beamCases:[{id:'Table',mark:'A',...common,...s,position:s.name,negativeKNm:125,positiveKNm:110,shearKN:85}],
  beams:[detail('A',4),detail('B',5)],columnCases:[],
  companions:[{id:'B',reference:'A',source:'별도 일람의 동일 배근'}]};
const links=comparableSchedules(rc);
assert.equal(links.length,1);
assert.equal(links[0].adopted,false);
const member={id:'N1',kind:'beam',material:'RC',detail:'B',width:500,depth:750,actions:{
  stations:[{name:s.name,negativeKNm:155,positiveKNm:195,shearKN:95}]}};
const compare=(g,refs)=>demandComparison({rc:g,precast:{columns:[]}},{rows:[],companions:refs},[member],{rows:[]});
const q=compare(rc,links);
assert.equal(q.summary.beam.located,0);
assert.equal(q.groups[0].count,0);
assert.equal(q.companions[0].fields[0].member,'N1');
assert.equal(q.companions[0].fields[0].delta,30);
assert.equal(compare(rc,[]).companions.length,0);
for (const change of [
  v=>v.beams[1].fc++,v=>v.beams[1].centerMm++,v=>v.beams[1].stations[0].tie.spacingMm++,
  v=>v.beams[1].stations[0].top.layers.reverse(),v=>v.beamCases[0].fys++,
  v=>v.beamCases[0].page++,v=>v.beams[0].stations[0].closed=false,
  v=>v.companions[0].reference='B'
]){
  const a=structuredClone(rc);
  change(a);
  assert.equal(comparableSchedules(a).length,0);
}
const ng={id:'v0.shear',status:'NG',ratio:1.11};
const hold={id:'v0.interface',status:'REVIEW',ratio:1.21};
const row={mark:'Z',status:'NG',checks:[hold,ng],peak:hold,detailStudy:{
  cases:[{id:'archive',label:'이력',checks:[{id:'hcs.end',ratio:.7,status:'REVIEW'}]}]}};
assert.equal(governing(row),ng);
assert.equal(panelStudyRows(row).length,3);
assert.equal(row.peak,hold);
console.log('Verified schedule comparisons, hold separation and governing failure.');
