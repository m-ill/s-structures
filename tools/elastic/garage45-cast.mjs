// Fictitious drawings, dimensions and lengths. All strength evidence is absent.
import assert from 'node:assert/strict';
import {reviewCastJoint} from '../../src/design/garage/castJoint.js';
const sheet={
  version:1,pages:{single:10,through:11,panel:12},
  returnOffsetMm:125,examplePassageMm:185,basementOpeningMm:145,
  schedules:[{mark:'P',page:7}],panel:{limitsMm:[100,200,300,400],counts:[0,1,2,3]},
  spacing:{minMm:25,aggregateFactor:4/3,layerMinMm:25,coverMm:40},
  development:{fc:27,fy:500,ratio:2.1,topCastBelowMm:300,sideCoverMm:65,returnCoverMm:55,hookPenalty:1.25,
    bars:[{bar:19,upperMm:950,lowerMm:710,upperLapMm:1240,lowerLapMm:930,hookMm:360,bendInsideMm:115,hookOverallMm:300}]}
};
const station={name:'Both End',top:{bar:19,layers:[8]},bottom:{bar:19,layers:[6]}};
const spec={id:'D',fc:27,fy:500,widthMm:900,depthMm:670,centerMm:65,stations:[station]};
const g={fabrication:{cast:sheet},rc:{beams:[spec]},design:{aggregateMm:21}};
const col={kind:'column',level:'L0',o:{id:'C',material:'PC',b:600,h:500,x:0,y:0}};
const beam=(o,detail)=>({kind:'beam',level:'L1',
  o:{material:'PC',width:750,depth:670,calc:'P',schedule:7,supportA:'C',...o},
  review:{detail,actions:{reactions:[{dead:25,strength:50,erection:19},{dead:26,strength:-47,erection:13}]}}});
const left=beam({id:'H1',a:[0,0],b:[-4800,0],faces:[[-300,0],[-4500,0]]});
const right=beam({id:'H2',a:[0,0],b:[4800,0],faces:[[300,0],[4500,0]]});
const rc=beam({id:'R',material:'RC',width:900,a:[0,0],b:[0,-5000],faces:[[0,-375],[0,-4650]]},'D');
const peer=beam({id:'S',material:'RC',width:900,a:[0,5200],b:[0,0],faces:[[0,4800],[0,375]],supportA:'X',supportB:'C'},'D');
const beamMesh=(...items)=>({items:new Map(items.map(t=>[t.o.id,t]))});
const run=(r=rc,s=col,rest=[left,right],model=g,i=0)=>reviewCastJoint(model,beamMesh(col,s,r,...rest),r,i,s);
const get=(v,k)=>v.checks.find(c=>c.id.endsWith(k));
const before=structuredClone({g,col,rc,peer,left,right});
const a=run(),x=a.evidence;
assert.equal(a.method,'cast');
assert.equal(x.page,10);
assert.equal(x.panel.page,12);
assert.equal(x.openingSchedule,7);
assert.equal(x.openingMm,145);
assert.equal(x.panel.count,2);
assert.deepEqual(x.panel.sides.map(v=>v.aMm),[150,150]);
assert.equal(get(a,'field').demand,2);
assert.equal(get(a,'width0').demand,19.1);
assert.equal(get(a,'jointStrength').demand,50);
assert.equal(get(a,'temporary').demand,19);
assert.equal(get(a,'pass').capacity,7); // slot fits 3, and 2 on each side
assert.equal(get(a,'pass').demand,8);
assert.equal(x.stations[0].top.minRelocate,1);
assert.equal(x.stations[0].top.equalSpacingInterference,4);
assert.equal(get(a,'replace').demand,4);
assert.equal(get(a,'topLd').demand,950);
assert.equal(get(a,'topLd').capacity,585);
assert.equal(get(a,'hook').demand,450);
assert.equal(get(a,'hook').capacity,585);
assert.equal(get(a,'bottomLap').capacity,4235);
assert.equal(get(a,'bottomLap').demand,930);
assert.equal(x.returnOffsetMm,125);
assert.equal(x.designTransferAllowed,false);
for (const c of a.checks) assert.ok(['NOT_CHECKED','REVIEW'].includes(c.status));
assert.equal(get(a,'jointStrength').status,'NOT_CHECKED');
assert.equal(get(a,'temporary').status,'NOT_CHECKED');
assert.equal(get(a,'replace').status,'NOT_CHECKED');
assert.equal(run(rc,col,[]).evidence.openingMm,185);
const through=run(rc,col,[peer]);
assert.equal(through.evidence.page,11);
assert.equal(through.evidence.throughCandidate,true);
assert.equal(through.evidence.stations[0].matchTop,true);
assert.equal(get(through,'topLd').capacity,5135);
assert.equal(get(through,'topLap').demand,1240);
assert.equal(run(peer,col,[rc],g,1).evidence.page,11);
assert.equal(get(run(peer,col,[rc],g,1),'jointStrength').demand,47);
const changed=structuredClone(peer);
changed.o.endOffset=40;
assert.equal(run(rc,col,[changed]).evidence.throughCandidate,false);
delete changed.o.endOffset;
changed.review.detail='F';
const alt={...spec,id:'F',stations:[{...station,top:{bar:19,layers:[5]}}]};
const different=run(rc,col,[changed],{...g,rc:{beams:[spec,alt]}});
assert.equal(different.evidence.stations[0].matchTop,false);
assert.equal(get(different,'topLd').capacity,585);
const combined=structuredClone(rc);
combined.o.supportA='H1';
const j=run(combined,left,[right]);
assert.equal(j.method,'combined');
assert.equal(j.support,'H1');
assert.equal(j.evidence.columnId,'C');
assert.equal(j.evidence.panel.count,2);
combined.o.a=[-2300,0];
assert.equal(run(combined,left,[right]),null); // a real midspan bearing
assert.equal(run(rc,left),null);
assert.equal(run(rc,col,[],{}),null);
assert.equal(run(rc,col,[],g,2),null);
for (const f of [null,{...sheet,panel:{}},{...sheet,openingMm:-1,examplePassageMm:0},
  {...sheet,development:{...sheet.development,bars:[null]}},{...sheet,schedules:[{}]}])
  assert.equal(run(rc,col,[],{...g,fabrication:{cast:f}}),null);
const conflict=structuredClone(rc);
conflict.o.faceWidth=850;
assert.equal(run(conflict).evidence.panel.matched,false);
for (const [aMm,n] of [[-1,null],[0,0],[99,0],[100,1],[200,2],[300,3],[400,null]]) {
  const e=structuredClone(right);
  e.o.faces[0][0]=450-aMm;
  const r=run(rc,col,[left,e]);
  assert.equal(r.evidence.panel.sides[1].nominal,n);
  assert.equal(r.evidence.panel.matched,n!==null);
}
const ends=structuredClone(g);
ends.rc.beams[0].stations=[{...station,name:'End(I)'},{...station,name:'End(J)'}];
assert.equal(run(rc,col,[],ends).evidence.stations.length,2);
const reversed=structuredClone(rc);
reversed.o.reverse=true;
assert.equal(run(reversed,col,[],ends).evidence.stations[0].name,'End(J)');
const bad=structuredClone(g);
bad.rc.beams[0].fc=40;
assert.equal(get(run(rc,col,[],bad),'hook'),undefined);
bad.rc.beams[0].stations[0].top.layers=[];
assert.equal(get(run(rc,col,[],bad),'schedule').status,'NOT_CHECKED');
const tighter=run(rc,col,[left,right],{...g,design:{aggregateMm:40}});
assert.ok(get(tighter,'pass').capacity<get(a,'pass').capacity);
assert.deepEqual({g,col,rc,peer,left,right},before);
console.log('PASS garage cast and shared-column detailing screens');
