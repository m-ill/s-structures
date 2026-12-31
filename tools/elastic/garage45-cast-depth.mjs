// Synthetic joint sections. No installation or capacity can be inferred
// from the overlap of two elevations.
import assert from 'node:assert/strict';
import {reviewCastJoint} from '../../src/design/garage/castJoint.js';

const f={
  version:1,pages:{single:4,through:5,panel:6},
  returnOffsetMm:120,examplePassageMm:175,basementOpeningMm:135,
  schedules:[{mark:'H',page:9}],panel:{limitsMm:[100,200,300],counts:[0,1,2]},
  spacing:{minMm:25,aggregateFactor:4/3,layerMinMm:30,coverMm:40},
  development:{fc:27,fy:500,ratio:2.1,topCastBelowMm:300,sideCoverMm:65,returnCoverMm:55,hookPenalty:1.25,
    bars:[{bar:16,upperMm:890,lowerMm:610,upperLapMm:1170,lowerLapMm:790,hookMm:340,bendInsideMm:100,hookOverallMm:270}]}
};
const spec={id:'bar',fc:27,fy:500,widthMm:760,depthMm:650,centerMm:55,
  stations:[{name:'Both End',top:{bar:16,layers:[4,3]},bottom:{bar:16,layers:[4,2]}}]};
function sample({rise=0,baseOffset=0,topOffset=0,reverse=false,girder,opposite=false,layout=true,mesh=false}={}) {
  const g={fabrication:{cast:f},rc:{beams:[spec]}};
  if (layout)g.layout={levels:[{id:'low',z:0},{id:'high',z:3700}]};
  const col={kind:'column',level:'low',o:{id:'col',material:'PC',x:0,y:0,b:620,h:520,baseOffset,topOffset}};
  const host=girder&&{kind:'beam',level:'high',o:{id:'host',material:'PC',calc:'H',schedule:9,width:710,
    depth:650,supportA:'col',a:[0,0],b:[4000,0],faces:[[310,0],[3700,0]],...girder}};
  const support=host||col,x=host?200:0;
  const beam={kind:'beam',level:'high',o:{id:'beam',material:'RC',width:760,depth:650,
    supportA:support.o.id,a:[x,0],b:[x,4200],faces:[[x,260],[x,3940]],startOffset:rise,endOffset:-40},
    review:{detail:'bar',actions:{reactions:[{dead:31,strength:47,erection:18},{dead:35,strength:51,erection:16}]}}};
  const peer=opposite&&{...beam,o:{...beam.o,id:'peer',b:[x,-4200],faces:[[x,-260],[x,-3940]]}};
  if (reverse)Object.assign(beam.o,{a:beam.o.b,b:beam.o.a,faces:beam.o.faces.toReversed(),
    supportA:'far',supportB:support.o.id,startOffset:-40,endOffset:rise});
  if (mesh) {
    // Physical section endpoints are independent of the node's reference z.
    col.edges=[{a:[0,0,.2],b:[0,0,4.8]}];
    beam.edges=[{a:[0,0,5.4],b:[0,2,5.2]},{a:[0,2,5.2],b:[0,4.2,4.8]}];
  }
  const items=new Map([col,beam,peer,host].filter(Boolean).map(v=>[v.o.id,v]));
  const before=structuredClone({g,items});
  const out=reviewCastJoint(g,{items},beam,Number(reverse),support);
  assert.deepEqual({g,items},before);
  assert.ok(out.checks.every(v=>['REVIEW','NOT_CHECKED'].includes(v.status)));
  const get=key=>out.checks.find(v=>v.id===key||v.id==='Both End.'+key);
  assert.equal(get('jointStrength').status,'NOT_CHECKED');
  assert.equal(out.evidence.designTransferAllowed,false);
  const station=out.evidence.stations[0];
  return {out,get,contact:out.evidence.vertical,station,bars:station.vertical};
}

const full=sample({opposite:true});
assert.equal(full.contact.state,'full');
assert.equal(full.contact.overlapMm,650);
assert.equal(full.contact.gapMm,0);
assert.equal(full.get('verticalContact').status,'REVIEW');
assert.equal(full.bars.topInside,7);
assert.equal(full.bars.bottomInside,6);
assert.equal(full.station.matchTop,true);
// D16 diameter = 15.9. Innermost centre = 55 + 15.9 + 30.
assert.equal(full.bars.bendAvailableMm,418.2);
assert.equal(full.get('bend').capacity,418.2);

// At +50 the upper row's centre lies below the column top, but its
// upper surface is above the column top. Only the inner layer can pass.
const raised=sample({rise:50,opposite:true});
assert.equal(raised.contact.state,'partial');
assert.equal(raised.contact.overlapMm,600);
assert.equal(raised.bars.topInside,3);
assert.equal(raised.bars.topPath,false);
assert.equal(raised.station.matchTop,false);
assert.equal(raised.out.evidence.throughCandidate,false);
for (const id of ['pass','topLap','topLd'])assert.equal(raised.get(id).status,'NOT_CHECKED');
assert.equal(raised.get('hook').status,'REVIEW');
assert.deepEqual(sample({reverse:true,rise:50}).contact,raised.contact);
const low=sample({baseOffset:3100});
assert.equal(low.bars.bottomInside,2);
assert.equal(low.bars.bottomPath,false);
assert.equal(low.get('hook').status,'NOT_CHECKED');
assert.equal(low.get('bend').capacity,null);

const step=sample({rise:470});
assert.equal(step.contact.overlapMm,180);
assert.equal(step.bars.topInside,0);
assert.equal(step.bars.bottomInside,6);
assert.equal(step.bars.bendAvailableMm,87.05); // 180 - (100.9 - 15.9 / 2)
assert.equal(step.get('bend').capacity,87.05);
assert.ok(step.get('bend').ratio>1);
assert.equal(sample({rise:470,topOffset:470}).contact.state,'full');

for (const [rise,state,gap] of [[650,'face',0],[690,'gap',40],[-3700,'face',0],[-3730,'gap',30]]) {
  const v=sample({rise,opposite:true});
  assert.equal(v.contact.state,state);
  assert.equal(v.contact.overlapMm,0);
  assert.equal(v.contact.gapMm,gap);
  assert.equal(v.bars.topInside,0);
  assert.equal(v.bars.bottomInside,0);
  for(const key of ['verticalContact','pass','topLd','hook','bend']) {
    assert.equal(v.get(key).status,'NOT_CHECKED');
    assert.equal(v.get(key).capacity,null);
  }
}

const mixed=sample({girder:{startOffset:-90,endOffset:-290}});
assert.equal(mixed.out.method,'combined');
assert.equal(mixed.contact.columnState,'full');
assert.equal(mixed.contact.girder.topMm,3600); // projected seat at 200/4000
assert.equal(mixed.contact.overlapMm,550);
assert.equal(mixed.contact.state,'partial');
// Each pair overlaps the RC beam but no common interval exists.
const split=sample({rise:400,topOffset:-100,girder:{offset:800,depth:500}});
assert.equal(split.contact.girder.overlapMm,100);
assert.equal(split.contact.columnState,'partial');
assert.equal(split.contact.state,'gap');
assert.equal(split.contact.gapMm,400);

const unknown=sample({layout:false});
assert.equal(unknown.contact.state,'unknown');
assert.equal(unknown.bars.topPath,null);
assert.equal(unknown.get('verticalContact').status,'NOT_CHECKED');
const geometry=sample({layout:false,mesh:true});
assert.equal(geometry.contact.source,'mesh');
assert.equal(geometry.contact.overlapMm,50);
assert.equal(sample({layout:false,mesh:true,reverse:true}).contact.overlapMm,650);
console.log('PASS garage vertical joint contact and bar envelope');
