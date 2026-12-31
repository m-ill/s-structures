import assert from 'node:assert/strict';
import {checkPileGroup,checkPileMat,comparePileCase,comparePileReactions} from '../../src/design/garage/pile.js';

import {comparePileMatTable,pileMatStrip} from '../../src/design/garage/pileMatTable.js';

import {reviewPileAnchorage,reviewPileMatBars} from '../../src/design/garage/pileMatBars.js';

import {compareGroundTable,reviewGroundSlab,comparePileFields} from '../../src/design/garage/pileGround.js';

function near(x,y,tolerance=1e-8) {
  assert.ok(Number.isFinite(x) && Math.abs(x-y)<tolerance, x+' vs '+y);
}
const bars={x:{diameter:19,spacing:150},y:{diameter:16,spacing:160}};
const spec={id:'test-cap',width:3600,length:3200,depth:900,cover:120,diameter:400,
  column:{width:600,length:600,x:0,y:0},allowCompression:1000,allowTension:0,
  fck:30,fy:500,bars,unitWeight:24,piles:[
    {x:-1000,y:800},{x:1000,y:800},{x:-1000,y:-800},{x:1000,y:-800}
  ]};
const svc={purpose:'service',N:2800,Mx:320,My:400,selfWeightFactor:0};
const ultimate={...svc,purpose:'strength',selfWeightFactor:1.2};
const get=(row,id)=>row.checks.find(c=>c.id===id);
const r=checkPileGroup(spec,svc);
assert.deepEqual(r.piles.map(p=>p.reaction),[500,700,700,900]);
assert.equal(get(r,'compression').status,'OK');
assert.equal(r.status,'NOT_CHECKED');
assert.equal(r.designTransferAllowed,false);
near(r.selfWeight,3.6*3.2*.9*24);
const fact=checkPileGroup(spec,ultimate);
near(fact.N,svc.N+1.2*r.selfWeight);
assert.ok(!get(fact,'compression'));
assert.ok(get(fact,'momentX').demand<get(fact,'momentX').gross);
assert.ok(get(fact,'oneWayY').capacity>0);
near(get(fact,'momentX').d,900-120-19.1/2);
near(get(fact,'momentY').d,900-120-19.1-15.9/2);
near(get(fact,'spaceX').area,286.5/0.15);
assert.ok(fact.piles.every(p=>p.punching.capacity>0));
const shifted=checkPileGroup({...spec,column:{...spec.column,x:100,y:-200}},{...svc,Mx:0,My:0});
near(shifted.Mx,560);
near(shifted.My,280);
near(shifted.max,945);
const lifted=checkPileGroup(spec,{...svc,N:200});
assert.equal(get(lifted,'tension').status,'NG');
assert.equal(lifted.status,'NG');
near(lifted.min,-150);
assert.equal(checkPileGroup({...spec,allowCompression:800},svc).status,'NG');

// Construct a tilted rigid plane, compute its resultants, and recover each spring.
const irregular=[[-1300,-1100,1],[500,-800,2],[950,700,1.3],[-500,1000,.7],[50,0,.4]]
  .map(([x,y,k])=>({x,y,k}));
const f=irregular.map(p=>p.k*(350+.05*p.x-.03*p.y));
const plane=checkPileGroup({...spec,piles:irregular},{...svc,N:f.reduce((a,b)=>a+b,0),
  Mx:-f.reduce((a,b,i)=>a+b*irregular[i].y/1000,0),
  My:f.reduce((a,b,i)=>a+b*irregular[i].x/1000,0)});
plane.piles.forEach((p,i)=>near(p.reaction,f[i]));
assert.equal(plane.piles.length,5);
for (const field of ['Mx','My','N']) near(plane.equilibrium[field],0);
const two={...spec,piles:[{x:-900,y:-1200},{x:900,y:1200}]};
const line=checkPileGroup(two,{...svc,N:1000,Mx:-240,My:180});
near(line.max,600);
assert.equal(checkPileGroup(two,{...svc,N:1000,Mx:240,My:180}).piles.length,0);
const bad=[
  {...spec,piles:[]},{...spec,piles:[spec.piles[0],spec.piles[0]]},
  {...spec,piles:[{x:NaN,y:1}]},{...spec,piles:[{x:1700,y:0}]},
  {...spec,piles:[{x:400,y:0,k:1},{x:-400,y:0}]},
  {...spec,depth:-50},{...spec,column:null}
];
for (const s of bad) assert.equal(checkPileGroup(s,svc).piles.length,0);
for (const action of [{...svc,N:NaN},{...svc,selfWeightFactor:-1},{...svc,Mx:null},{...svc,purpose:'unknown'}])
  assert.equal(checkPileGroup(spec,action).piles.length,0);
assert.ok(!get(checkPileGroup({...spec,bars:{...bars,x:{diameter:17,spacing:100}}},ultimate),'momentX'));
const F={x:850,y:1100};
const polygon=[[0,0],[3000,0],[3000,1500],[2000,1500],[2000,3000],[0,3000]];
const mat={...spec,id:'mat',polygon,columnIds:['c1','c2'],wallIds:['wall'],piles:[
  {x:400,y:400},{x:2600,y:400},{x:400,y:2600},{x:1600,y:2600}
]};
const applied={...svc,selfWeightFactor:1,actions:[
  {id:'c1',...F,N:500,Mx:25,My:-10},{id:'c2',x:1750,y:2200,N:650,Mx:80,My:50}
]};
const m=checkPileMat(mat,applied);
assert.deepEqual(m.missingIds,['wall']);
near(m.plan.area,7500000);
near(m.plan.x,1300);
near(m.plan.y,1350);
near(m.N,1150+7.5*.9*24);
near(m.piles.reduce((s,p)=>s+p.reaction*p.y/1000,0),500*1.1+650*2.2+1.35*m.selfWeight-105);
near(m.piles.reduce((s,p)=>s+p.reaction*p.x/1000,0),500*.85+650*1.75+1.3*m.selfWeight+40);
near(checkPileMat({...mat,polygon:[...polygon].reverse()},applied).max,m.max);
assert.equal(checkPileMat(mat,{...svc,actions:[]}).piles.length,0);
const comparison=comparePileCase({id:'c',spec,service:svc,strength:ultimate,
  printed:{compression:{demand:900,capacity:2000}},digits:{compression:[0,0]}});
assert.deepEqual(comparison.comparisons.map(c=>c.match),[true,false]);
near(comparison.service.max,900);
const tagged=checkPileGroup({...spec,piles:spec.piles.map(p=>({...p,reference:{printed:700,distance:8,combination:'A'}}))},svc);
assert.equal(comparePileReactions(tagged,{combination:'B'}).length,0);
assert.deepEqual(comparePileReactions(tagged,{combination:'A'}).map(c=>c.match),[false,true,true,false]);
assert.equal(comparePileReactions(fact,{combination:'A'}).length,0);

// A line of two vertical reactions cannot resist its longitudinal couple.
// Show the restraint demand and a possible force pair, without crediting it.
const tie={id:'tie',a:{x:-1000,y:0},b:{x:1000,y:0}};
const band={depth:600,diameter:400,unitWeight:24,allowCompression:1000,allowTension:0,
  weightRects:[[-500,-2000,500,-1000],[-500,1000,500,2000]],
  wallIds:['north','south'],piles:[{x:0,y:-1500},{x:0,y:1500}],
  lineOptions:[tie,{...tie,id:'north',sourceId:'north'},
    {...tie,id:'south',sourceId:'south'},{...tie,b:tie.a}]};
const wallLoads={purpose:'service',selfWeightFactor:1,actions:[
  {sourceId:'north',x:400,y:1500,N:100,Mx:0,My:10},
  {sourceId:'south',x:-200,y:-1500,N:100,Mx:0,My:20}
]};
const unresolved=checkPileMat(band,wallLoads);
assert.equal(unresolved.piles.length,0);
assert.equal(unresolved.status,'NOT_CHECKED');
near(unresolved.selfWeight,28.8);
near(unresolved.equilibrium.My,50);
near(unresolved.lineRestraint.requiredMy,-50);
near(unresolved.lineRestraint.appliedMoment,30);
near(unresolved.lineRestraint.eccentricityMoment,20);
near(unresolved.lineRestraint.meanHeadMoment,-25);
const opts=unresolved.lineRestraint.options;
assert.equal(opts.length,3);
near(opts[0].forceA,-25);
near(opts[1].forceA,-25);
near(opts[2].forceA,0);
assert.ok(opts[1].partial && !opts[0].partial);
for (const o of opts) {
  near(o.forceA+o.forceB,0);
  near(o.forceA*o.lever,o.requiredMoment);
  assert.equal(o.designTransferAllowed,false);
}
const counter=structuredClone(wallLoads);
counter.actions[0].My-=50;
near(checkPileMat(band,counter).max,114.4);
assert.equal(checkPileMat({...band,weightRects:[[0,0,20,20],[10,0,50,20]]},counter).piles.length,0);
assert.equal(checkPileMat({...mat,polygon:[[0,0],[100,60],[0,100],[50,0]]},applied).piles.length,0);
near(checkPileMat({...mat,polygon:[...polygon,polygon[0]]},applied).selfWeight,m.selfWeight);
const yFirst=checkPileGroup({...spec,firstLayer:'y'},ultimate);
near(get(yFirst,'momentY').d,900-120-15.9/2);
near(get(yFirst,'momentX').d,900-120-15.9-19.1/2);
assert.ok(!get(checkPileGroup({...spec,firstLayer:'z'},ultimate),'momentX'));
const auditSpec={...spec,column:{...spec.column,width:1720}};
const auditFact=checkPileGroup(auditSpec,ultimate);
const audit={spec:auditSpec,service:svc,strength:ultimate,axialDigits:0,worksheet:'circular-area-envelope',
  printed:{compression:{demand:900.1},columnPunching:{capacity:5}},digits:{compression:[1],columnPunching:[0,0]}};
const traced=comparePileCase(audit);
assert.equal(traced.comparisons[0].match,false);
assert.equal(traced.comparisons[0].withinResolution,true);
assert.equal(traced.envelope.paths.length,4);
assert.equal(traced.envelope.designTransferAllowed,false);
near(traced.comparisons[1].independent,get(auditFact,'columnPunching').capacity);
assert.deepEqual(traced.strength.checks,auditFact.checks);
assert.equal(comparePileCase({...audit,spec}).envelope,undefined);
assert.equal(comparePileCase({printed:null,digits:null}).comparisons.length,0);
assert.equal(comparePileCase({printed:{piles:[null]}}).comparisons.length,0);
assert.deepEqual(comparePileReactions({purpose:'service',piles:[null]},{combination:'A'}),[]);
assert.deepEqual(comparePileCase({...audit,printed:{}}).envelope,traced.envelope);
const panel={depth:750,cover:90,fc:28,fy:500,bars:[13,16],spacing:165,axis:'major',crossBar:19};
const section=pileMatStrip(panel);
near(section.d,750-90-(12.7+15.9)/4);
near(section.area,(126.7+198.6)*.5/0.165);
near(section.requiredArea,1200);
near(section.shear,.75*Math.sqrt(28)*section.d/6);
near(section.moment,.85*section.area*500*(section.d-section.area*500/(2*.85*28*1000))/1e6);
near(section.spacing10,130);
assert.equal(section.minimumStatus,'NG');
near(pileMatStrip({...panel,axis:'minor'}).d,section.d-19.1);
assert.equal(pileMatStrip({...panel,axis:'minor',crossBar:null}).moment,undefined);
assert.equal(pileMatStrip({...panel,bars:[18]}).status,'NOT_CHECKED');
const entries=[{id:'d',axis:'major',bars:[13,16]},{id:'e',axis:'minor',bars:[16]}];
const details={...panel,entries,spacings:[165],printed:{'d.spacing':[130,0,1],'e.m0':[0,1,1]}};
const table=comparePileMatTable(details);
assert.deepEqual(table.comparisons.map(c=>c.match),[true,false]);
near(table.rows[1].cases[0].d,750-90-15.9-19.1/2);
assert.deepEqual(comparePileMatTable({...details,printed:{}}).rows,table.rows);

// Synthetic schedule, independent of the project. Do not aggregate two
// faces into the demand on one tensile face or borrow adjoining slab bars.
const barBasis={kind:'raft',faces:['bottom','top'],firstAxis:'x',prestressed:false,coverTop:60,
  anchor:{fc:30,fy:500,bars:{16:{bottom:500,top:650,hook:310,hookFactor:1.4,
    minSpacing:90,minCover:45,bend:110,height:270}}}};
const raft={id:'A',depth:750,fck:30,fy:500,cover:110,
  bars:{x:{diameter:16,spacing:180},y:{diameter:16,spacing:150}},barBasis};
const add={groupId:'A',axis:'x',face:'bottom',diameter:13,spacing:180,fy:500};
const reviewed=reviewPileMatBars(raft,{additions:[add,{...add,groupId:'B'},{...add,fy:400}]});
const [lo,hi,Y]=reviewed.rows;
near(lo.area,198.6/.18);
near(lo.requiredArea,1200);
near(lo.deficit,1200-lo.area);
near(lo.supplement.area,126.7/.18);
near(lo.supplement.deficit,0);
assert.equal(lo.supplement.credited,false);
assert.equal(hi.supplement,undefined);
assert.equal(lo.minimumStatus,'NG');
assert.equal(Y.minimumStatus,'OK');
assert.equal(lo.status,'NOT_CHECKED');
assert.equal(lo.spacing10,160);
assert.equal(lo.trial.combinedSpacing,90);
assert.equal(lo.trial.meetsTablePitch,true);
near(reviewed.directional[0].total,lo.area*2);
assert.equal(reviewed.directional[0].status,'NOT_CHECKED');
const stripBars={...raft,barBasis:{...barBasis,kind:'strip',firstAxis:'y',faces:['bottom'],
  uniform:true,severeRestraint:false,tension:{bottom:['y']}}};
const swapped=reviewPileMatBars(stripBars);
assert.deepEqual(swapped.rows.map(x=>x.status),['NOT_CHECKED','NOT_CHECKED','NG','NOT_CHECKED']);
assert.equal(swapped.directional.length,0);
assert.equal(swapped.rows[0].spacing,150);
assert.equal(reviewPileMatBars(null).status,'NOT_CHECKED');
assert.equal(reviewPileMatBars({...raft,bars:{}}).status,'NOT_CHECKED');
assert.equal(reviewPileMatBars({...raft,fy:1000}).status,'NOT_CHECKED');
assert.equal(reviewPileMatBars({...raft,depth:2200}).rows[0].requiredArea,1800);

const anchorTest={...raft,width:1700,length:1300,column:{x:-100,y:100,width:500,length:500}};
const directional={...barBasis,firstAxis:'y',anchor:{...barBasis.anchor,
  bars:{...barBasis.anchor.bars,19:{...barBasis.anchor.bars[16],bottom:650}}}};
const asymmetric={...anchorTest,firstLayer:'y',bars:{x:{diameter:19,spacing:160},y:raft.bars.y}};
const isolated=reviewPileAnchorage({id:'test',spec:asymmetric,barBasis:directional});
assert.deepEqual(isolated.rows.map(r=>r.bar),[19,19,16,16]);
assert.deepEqual(isolated.rows.map(r=>r.straightRequired),[650,650,500,500]);
const local=reviewPileAnchorage({id:'test',spec:asymmetric,barBasis:{
  ...directional,layers:{bottom:{x:asymmetric.bars.y,y:asymmetric.bars.x}}}});
assert.deepEqual(local.rows.map(r=>r.bar),[19,19,16,16]);
const anchored=reviewPileAnchorage(anchorTest);
assert.deepEqual(anchored.rows.map(r=>r.availableStraight),[455,655,455,255]);
assert.deepEqual(anchored.rows.map(r=>r.branch),['hook','straight','hook','short']);
assert.ok(anchored.rows.every(r=>r.reference&&r.status==='NOT_CHECKED'));
const index=anchored.rows[0].independent;
near(index.straight,.9*15.9*500/Math.sqrt(30)*.8/2.5);
near(index.hook,.24*15.9*500/Math.sqrt(30));
near(index.reduced,.7*index.hook);
assert.equal(anchored.rows[0].diagnostic.db,16);
assert.equal(anchored.rows[0].diagnostic.match,false);
assert.equal(reviewPileAnchorage(anchorTest,{face:'top'}).rows[1].diagnostic.straight,550);
assert.equal(reviewPileAnchorage(anchorTest,{face:'top',endCover:80}).rows[1].branch,'hook');
assert.equal(reviewPileAnchorage(anchorTest,{endCover:40}).status,'NOT_CHECKED');
assert.equal(reviewPileAnchorage({...anchorTest,depth:350}).rows[0].branch,'short');
assert.equal(reviewPileAnchorage({...anchorTest,fy:550}).status,'NOT_CHECKED');
assert.equal(reviewPileAnchorage({...anchorTest,column:{...anchorTest.column,y:1000}}).status,'NOT_CHECKED');
assert.equal(reviewPileAnchorage(null).status,'NOT_CHECKED');
const sectionCut={axis:'x',direction:[-1,0],point:[200,0],wall:true,thickness:400};
const folded={...raft,polygon:[[0,-1400],[2000,-1400],[2000,1400],[1200,1400],[1200,-500],[1100,-500],[1100,1400],[0,1400]],
  barBasis:{...barBasis,sections:[sectionCut]}};
const ends=reviewPileAnchorage(folded).rows;
assert.deepEqual(ends.map(r=>r.availableGross),[700,400]);
assert.deepEqual(ends.map(r=>r.origin),['near-face','opposite-face']);
assert.deepEqual(ends.map(r=>r.branch),['straight','conditionalHook']);
assert.equal(reviewPileAnchorage({...folded,polygon:null}).status,'NOT_CHECKED');
assert.equal(reviewPileAnchorage({...folded,barBasis:{...barBasis,
  sections:[{...sectionCut,direction:[0,0]}]}}).status,'NOT_CHECKED');

// Worksheet comparisons must not fill missing inputs or change the model.
const chart={fc:27,depth:330,cover:45,crossBar:16,strengths:{13:400,16:500},
  spacings:[180,210],entries:[{id:'a',axis:'major',bars:[13,16]},{id:'b',axis:'minor',bars:[13]}],
  printed:{'a.m0':[0,1,1],'b.spacing':[190,0,1],shear:[0,1,1]}};
const chartAudit=compareGroundTable(chart);
const chartT=(126.7*400+198.6*500)/2/.18;
near(chartAudit.rows[0].cases[0].moment,.85*chartT*(330-45-(12.7+15.9)/4-.59*chartT/27000)/1e6);
near(chartAudit.rows[1].d,330-45-12.7-15.9/2);
assert.deepEqual(chartAudit.comparisons.map(a=>a.match),[false,true,false]);
assert.deepEqual(chartAudit.rows,compareGroundTable({...chart,printed:null}).rows);
assert.equal(compareGroundTable({...chart,strengths:{}}).rows.length,0);
assert.equal(compareGroundTable(null).status,'NOT_CHECKED');

const panelRef={id:'base',thickness:330,area:36};
const piece={id:'e',polygon:[[0,0],[2000,0],[2000,4000],[0,4000]],area:8,
  supportKind:'mat',support:'matA',live:10,liveLow:8,dead:2};
const otherPiece={...piece,id:'w',support:'supportB',supportKind:'tower',polygon:[[0,0],[-2000,0],[-2000,4000],[0,4000]]};
const rooms=[{id:'service',groupId:'matA',area:16,parts:[piece,otherPiece]}];
const props={depth:330,cover:45,bar:16,fy:500,fc:27,spacing:250,density:23,gammaWater:10,head:.8,
  anchor:{bar:16,fy:500,fc:27,minPitch:95,minCover:40,topCast:300,ordinary:400,top:510},
  supplement:{bar:16,spacing:250},capWidth:1600,grid:6700};
const lines=[{edge:5,points:[[500,3200],[500,1200]]},{edge:6,points:[[900,3200],[900,1200]]}];
const slabInput={design:props,rooms,panels:[panelRef],extras:[{axis:'y',pairs:[lines]}]};
const meshPanels={panels:[{...panelRef,ground:true}]};
const groundResult=reviewGroundSlab(slabInput,meshPanels);
near(groundResult.loads.netKN,(11.3-.33*23)*36);
near(groundResult.loads.rooms[0].liveLow,64);
near(groundResult.loads.rooms[0].dead,16);
near(groundResult.loads.rooms[0].adjacent,8);
near(groundResult.loads.service[0].M,(11.3-.33*23)*5.1**2/8);
assert.equal(groundResult.loads.transfer,false);
assert.equal(groundResult.loads.groundMatched,true);
assert.equal(groundResult.rows.length,2);
assert.deepEqual(groundResult.rows[0].start,[500,3600]);
assert.deepEqual(groundResult.rows[0].end,[500,800]);
assert.equal(groundResult.rows[0].atStep,3020);
near(groundResult.sections[1].major.area,groundResult.sections[0].major.area*2);
assert.equal(groundResult.designTransferAllowed,false);
assert.equal(reviewGroundSlab(slabInput,{panels:[panelRef]}).loads.groundMatched,false);
assert.equal(reviewGroundSlab({...slabInput,extras:[...slabInput.extras,...slabInput.extras]}).rows.length,2);
assert.equal(reviewGroundSlab({...slabInput,design:{...props,head:-1}}).loads.pressure,0);
assert.equal(reviewGroundSlab({...slabInput,design:{...props,fc:32}}).rows.length,0);
assert.equal(reviewGroundSlab({...slabInput,rooms:[{...rooms[0],parts:[piece,piece]}]}).loads.rooms.length,0);
assert.equal(reviewGroundSlab({...slabInput,panels:[panelRef,panelRef]}).status,'NOT_CHECKED');
assert.equal(reviewGroundSlab(null).status,'NOT_CHECKED');
const maps={reference:{axis:'major',bars:[13,16],spacing:180},fields:[
  {axis:'xx',nx:2,ny:2,values:[10,200,-220,10],max:200.1,min:-219.9,hi:1,lo:-1}
]};
const viewMaps=reviewGroundSlab({...slabInput,table:chart,maps,design:{...props,waterCase:{pressure:1.3,dead:.8}}});
near(viewMaps.loads.waterCase.q,1.3*11.3-.8*23*.33);
assert.equal(viewMaps.maps[0].count,4);
assert.equal(viewMaps.maps[0].above,1);
assert.equal(viewMaps.maps[0].below,1);
assert.equal(viewMaps.maps[0].minMatch,true);
assert.equal(viewMaps.maps[0].thresholdMatch,false);
assert.equal(reviewGroundSlab({...slabInput,table:chart,maps:{...maps,fields:[{...maps.fields[0],ny:1}]}}).maps.length,0);

const support={id:'plate',piles:[
  {reference:{combination:'D+L',page:7,printed:300,distance:20}},
  {reference:{combination:'D+L',page:99,printed:200,distance:0}},
  {reference:{combination:'D+L',page:7,printed:150,distance:70}}
]};
const platePass={peaksByCombo:{strength:{Mx:{value:-90,combo:'strength',at:[5,6]}}},
  combos:{service:{reactions:[306,355,147]}}};
const modelPlate={id:'plate',passes:[{rows:[platePass]}]};
const contour={page:9,axis:'Mxx',unit:'kN·m/m',combination:'1.2D+1.6L',min:-80.25,max:35,
  lengths:[2,1],values:[35,-80,20]};
const sourcePlate={id:'plate',servicePage:7,parallel:true,fields:[contour]};
const mapped=comparePileFields(support,modelPlate,[sourcePlate]);
near(mapped.rows[0].printed,80.25);
near(mapped.rows[0].delta,9.75);
assert.equal(mapped.rows[0].scope,'magnitude-only');
assert.equal(mapped.service.count,2);
near(mapped.service.bias,1.5);
near(mapped.service.meanAbsolute,4.5);
assert.equal(comparePileFields(support,modelPlate,[{...sourcePlate,parallel:false}]).rows[0].computed,null);
assert.equal(comparePileFields(support,null,[sourcePlate]).rows[0].computed,null);
assert.equal(comparePileFields(support,modelPlate,[{...sourcePlate,fields:[{...contour,combination:'D+L'}]}]).rows[0].computed,null);
assert.equal(comparePileFields(support,modelPlate,[{...sourcePlate,fields:[{...contour,lengths:[2]}]}]).rows.length,0);
assert.equal(comparePileFields(support,modelPlate,[sourcePlate,sourcePlate]).status,'NOT_CHECKED');
assert.equal(comparePileFields(null,null,null).status,'NOT_CHECKED');
console.log('garage pile group and mat checks passed');
