// Synthetic plate, drawing revision, and orthogonal opening surround.
import assert from 'node:assert/strict';
import {reviewPanels,applyPanelCandidates} from '../../src/design/garage/plateReview.js';
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-8,x+' vs '+y);
const hollow={id:'panel',mark:'panel',kind:'slab',method:'hollow',fc:40,castFc:32,fy:400,fys:400,largeFy:500,
 widthMm:1000,depthMm:320,pcDepthMm:240,plankMm:240,toppingMm:80,unitWeight:25,ecOffset:4,castOffset:4,
 pcArea:150000,pcY:120,pcI:960000000,webCount:5,webThicknessMm:40,flangeMm:42,
 strandCoverMm:35,strandTopCoverMm:30,coverMm:30,supportMm:400,seatMm:60,releaseRatio:.75,
 fpu:1860,fpy:1670,strands:[{count:5,face:'bottom',diameterMm:12.7,areaMm2:100}],
 jackingPct:70,initialLossPct:8,additionalLossPct:12,spanM:6.4,tributaryM:1,
 negativeBars:[{bar:13,spacingMm:200}],sustainedLivePct:40,frameLiveKPa:3.5,
 load:{topping:2,finish:1.25,soil:0,working:2,live:5},factors:{dead:1.2,soil:1.2,live:1.6},
 printed:{'er.service.vSeat':[900,1,3]},reference:{positiveKNm:999999}};
const archive={id:'trial',detail:'panel',source:'prior section',revision:'withdrawn',seatMm:60,maxSpanM:6.5,
 extraShear:{bar:13,legs:1,spacingMm:95,fillMm:1800,hookBar:13,grouted:true,cores:4,filled:1},
 hollowDetail:{roughnessMm:7,bondStartMm:0,normalWeight:true,uniformTop:true,bearingCompression:true},
 strandTopCoverMm:32,jackingPct:65,lowerFc:35};
const rect=(x,y,u,v)=>[[x,y],[u,y],[u,v],[x,v]];
const hole=rect(200,300,5800,3900),top=rect(0,0,6000,4200);
const slab={mark:'panel',material:'HCS',depth:320,span:'X'};
const slabs=[{...slab,id:'trial'},{...slab,id:'rim',polygon:top,holes:[hole]},
 {...slab,id:'inside',polygon:hole.slice().reverse()}];
const beams=[{id:'south',a:[0,150],b:[6000,150],width:300},
 {id:'north',a:[6000,4050],b:[0,4050],width:300}];
const walls=[{id:'west',a:[100,0],b:[100,4200],t:200},{id:'east',a:[5900,300],b:[5900,3600],t:200}];
const columns=[{id:'corner',x:5900,y:3750,b:300,h:200,rotation:90}];
const band={id:'rim',interior:'inside',source:'floor sketch',beams:['south','north'],walls:['west','east'],columns:['corner']};
const g={plates:{slabs:[],alternates:[archive],seatBands:[band]},precast:{slabs:[hollow]},material:{weight:25},
 layout:{levels:[{id:'lower',slabs:[],verticalTo:'roof',columns,walls},{id:'roof',beams,slabs}]}};
const load={values:{E:5.75,D:14.25,L:6,W:2},designLive:11};
const patch={id:'trial',level:'roof',area:19.2,load,dirs:[{spanM:6.4,clearM:6,supportMm:400,area:19.2}],paths:[]};
const paths=['south','north','west','east','corner'].map((id,i)=>({id,area:[1.8,1.8,.72,.66,.06][i]}));
const rim={id:'rim',level:'roof',area:5.04,load,dirs:[{area:4}],seated:.7,offsetArea:.34,paths};
const body={...patch,id:'inside',area:20.16,dirs:[{spanM:5.8,clearM:5.6,supportMm:200,area:20.16}]};
const mesh={panels:[patch,rim,body]};
const snap=structuredClone({g,mesh});
const normal={...g,plates:{slabs:[]}};
const [r,s,t]=reviewPanels(g,mesh),raw=reviewPanels(normal,mesh);
const {detailStudy:study,...original}=r;
assert.deepEqual(original,raw[0]);
assert.equal(study.adopted,false);
assert.equal(study.designTransferAllowed,false);
assert.deepEqual(study.cases.map(v=>v.id),['archive','smooth','filled','lower']);
assert.ok(study.cases.every(v=>v.status!=='OK'));
assert.ok(study.cases[1].ng.includes('hcs.interface'));
assert.ok(study.cases[0].checks.some(v=>v.id==='hcs.interface'&&v.ratio<1));
near(study.cases[2].extraKPa,(.24-.15)*25/4);
near(study.cases[3].fc,35);
assert.equal(t.detailStudy,undefined);
assert.deepEqual(applyPanelCandidates(g,mesh).edits,applyPanelCandidates(normal,mesh).edits);
assert.deepEqual(reviewPanels(g,mesh,{candidates:true})[0].detailStudy,study);
for(const change of [{maxSpanM:6},{detail:'other'},{seatMm:220},{extraShear:null},{hollowDetail:null}]){
 const input={...g,plates:{slabs:[],alternates:[{...archive,...change}]}};
 const [test]=reviewPanels(input,mesh);
 assert.equal(test.detailStudy.status,'NOT_CHECKED');
 assert.deepEqual(test.checks,raw[0].checks);
}
const {seatBand:v}=s;
assert.equal(v.verified,true);
assert.equal(s.status,'NOT_CHECKED');
assert.equal(s.spanExcluded,true);
assert.equal(s.actions,undefined);
assert.deepEqual(s.quantities,raw[1].quantities);
near(v.covered.beam,3.6);
near(v.covered.wall,1.38);
near(v.covered.column,.06);
near(v.uncovered,0);
near(v.area+v.interiorArea,v.outerArea);
near(v.transferredArea,s.area);
for(const [k,q] of Object.entries(load.values))near(v.loads[k],s.area*q);
for(const change of [
 (x,m)=>{x.layout.levels[0].columns[0].h--;},
 (x,m)=>{x.layout.levels[0].verticalTo='other';},
 (x,m)=>{x.plates.seatBands.push(band);},
 (x,m)=>{m.panels[1].paths[0].area+=.01;},
 (x,m)=>{m.panels[2].area+=.1;},
 (x,m)=>{m.panels[2].dirs=[];},
 (x,m)=>{x.layout.levels[1].slabs[2].polygon[0]=[1,2];}
]){
 const {g:x,mesh:m}=structuredClone(snap);
 change(x,m);
 const row=reviewPanels(x,m)[1];
 assert.equal(row.seatBand.verified,false);
 assert.equal(row.spanExcluded,undefined);
 assert.equal(row.status,'NOT_CHECKED');
}
assert.deepEqual({g,mesh},snap);
console.log('Verified non-adopted detail comparisons, seating geometry and load preservation.');
