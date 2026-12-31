import assert from 'node:assert/strict';
import {checkGarageWall,checkGarageWallSegment,garageWallLoads,wallStripForces} from '../../src/design/garage/wall.js';

function near(a,b) { assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' vs '+b); }
const span={top:1000,bottom:6000,Mtop:0,Mbottom:0};
const uniform=[{depth:0,pressure:30},{depth:7000,pressure:30}];
const strip=wallStripForces(uniform,span);
near(strip.force,150);
near(strip.Vtop,75);
near(strip.Mmid,30*5**2/8);
near(strip.peakDepth,3500);
near(strip.at(1800).V,51);
near(strip.equilibrium.M,0);
const trapezoid=[{depth:0,pressure:9},{depth:1000,pressure:0},{depth:6000,pressure:60}];
const tri=wallStripForces(trapezoid,span);
near(tri.force,150);
near(tri.Vtop,50);
near(tri.Vbottom,100);
near(tri.at(6000).M,0);
const partial=wallStripForces(uniform,{...span,top:-2000});
near(partial.force,180);
near(partial.first,900);
near(partial.at(-500).V,partial.Vtop);
near(partial.at(0).M,2*partial.Vtop);
assert.equal(wallStripForces([...uniform].reverse(),span),null);
assert.equal(wallStripForces(uniform,{...span,bottom:7500}),null);
const segment={id:'test',mark:'test',t:320,level:'L',a:[0,0],b:[3000,4000]};
const v={diameter:16,spacing:180,fy:500},h={diameter:13,spacing:190,fy:500};
const schedule={mark:'test',v,h,thickness:320,layers:2};
const item={id:'example',kind:'strip',mark:'test',fc:28,cover:45,schedule,profile:trapezoid,
  zones:[{level:'L',...span}],referenceDiameters:[13,16],referenceFy:500,
  stories:[{...span,level:'L',thickness:320,divisions:10,
    moments:['Upper','Middle','Lower'].map((position,k)=>({
      id:'m'+k,position,face:k===1?'inner':'outer',Mu:k===1?60:0,axis:'V'
    })),shears:['Upper','Lower'].map((position,k)=>({id:'s'+k,position,critical:20,axis:'V'}))
  }],printed:{'m1.moment':[1000,2,1]}};
const load=garageWallLoads(segment,item);
near(load.resultant,750);
near(load.centroid,5000/3);
near(load.baseMoment,1250);
assert.equal(load.designTransferAllowed,false);
assert.equal(garageWallLoads({...segment,mark:'other'},item).resultant,null);
const example=checkGarageWall(item);
near(example.stories[0].Mmid,tri.Mmid);
assert.ok(example.stories[0].sampledPeak<tri.Mmid);
assert.equal(example.comparisons[0].match,false);
assert.equal(example.designTransferAllowed,false);
const changed=structuredClone(item);
changed.printed['m1.moment'][0]=0;
assert.deepEqual(checkGarageWall(changed).checks,example.checks);
const weaker=checkGarageWall(item,{thickness:220});
assert.ok(weaker.checks[1].capacity<example.checks[1].capacity);
assert.equal(checkGarageWall({...item,profile:[]}).status,'NOT_CHECKED');
const actual=checkGarageWallSegment(segment,schedule);
near(actual.checks[0].capacity,2*198.6*1000/180);
near(actual.checks[1].capacity,2*126.7*1000/190);
const sparse={...schedule,h:{...h,spacing:500}};
assert.equal(checkGarageWallSegment(segment,sparse).status,'NG');
const review=checkGarageWallSegment({...segment,detailAmbiguous:'기호 확인'},sparse);
assert.equal(review.status,'NOT_CHECKED');
assert.ok(review.checks.some(c=>c.assumedStatus==='NG'));
const sorted=checkGarageWall({...item,kind:'sorting',provided:{v,h},N:600,thickness:320,
  moment:{value:430,length:2500,member:1,combination:'U1'},shear:{value:9000,length:3000,member:2,combination:'U2'}});
assert.equal(sorted.status,'NG');
assert.ok(sorted.holds.some(s=>s.includes('조합')));
assert.equal(checkGarageWall(null,null).status,'NOT_CHECKED');
assert.equal(checkGarageWallSegment(null,schedule).status,'NOT_CHECKED');
assert.equal(checkGarageWall({...item,stories:[null]}).status,'NOT_CHECKED');
assert.equal(garageWallLoads(segment,{...item,zones:[null]}).resultant,null);
assert.equal(wallStripForces(trapezoid,null),null);
assert.equal(wallStripForces([{depth:0,pressure:-2},uniform[1]],span),null);
const reversed=structuredClone(item);
reversed.stories[0].moments.reverse();
assert.equal(checkGarageWall(reversed).checks.length,0);
const large=checkGarageWallSegment(segment,{...schedule,v:{...v,diameter:19}});
near(large.checks[0].demand,.0015*320*1000);
near(large.checks[1].demand,.0016*320*1000);
console.log('garage wall pressure and detail checks passed');
