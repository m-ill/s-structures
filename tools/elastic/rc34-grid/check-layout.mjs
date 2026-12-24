// No frame or load result required. Probe only the experimental positions.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {C675,dimensions675,connectTrial,product,layoutModule,proposal675,complete} from './study.mjs';
const [fit,out,...rest]=process.argv.slice(2);
assert(fit&&out&&!rest.length&&!fs.existsSync(out),'C675_INPUT NEW_GEOMETRY.json');
for(const q of [{incomplete:true},{incompleteReasons:['pending']},{ratio:NaN},{ratio:1.01},{status:'NOT_CHECKED'}])
 assert.throws(()=>complete({status:'OK',ratio:.75,...q},'negative control'));
assert.equal(complete({status:'OK',incomplete:false,ratio:.75},'complete'),.75);
connectTrial();
const {footingBarLayout,footingDistribution}=await import(layoutModule);
const {footingBarLayout:standard}=await import(layoutModule+'?original');
const {frameHash}=await import(product('design/rc31/analysis'));
const {stableHash}=await import(product('core/stableHash'));
const {evaluateFootingSpacing}=await import(product('design/foundation/footingSpacing'));
const {evaluateFootingBarAnchorage}=await import(product('design/foundation/footingAnchorage'));
const model=JSON.parse(fs.readFileSync(join(fit,'test-book.json'))).pages[0].model;
assert.equal(frameHash(model),C675);
const records={};
for(const name of Object.keys(dimensions675)){
 const bases=model.designDetails.foundations.map(f=>proposal675(f,name));
 const mats=[];
 const m={...model,designDetails:{...model.designDetails,foundations:bases}};
 for(const [dx,dy] of [[0,0],[-10,-10],[-10,10],[10,-10],[10,10]]){
  let first;
  for(const b of bases){
   const f={...b,columnOffsetX:dx/1000,columnOffsetY:dy/1000};
   const layout={};
   for(const layer of ['topB','topL','bottomB','bottomL']){
    const args=[layer.slice(0,-1),layer.slice(-1)];
    const g=footingBarLayout(f,...args),original=standard(f,...args);
    assert.equal(g.status,'OK');
    if(layer.startsWith('bottom'))assert.deepEqual(g,original);
    const noTrial={...f};delete noTrial.experimentalTopBCentre;delete noTrial.experimentalTopLCenterPitchMm;
    assert.deepEqual(footingBarLayout(noTrial,...args),original);
    layout[layer]=g.positions.map(x=>x*1000);
   }
   assert.deepEqual(Object.values(layout).map(v=>v.length),[22,28,32,56]);
   assert(Math.abs(layout.topB[0]+layout.topB.at(-1)-f.L*1000)<1e-8);
   for(let i=0;i<24;i++)
    assert(Math.abs(layout.topL[2+i]-(f.B*500+dx+(i-11.5)*136))<1e-8);
   complete(footingDistribution(f),'distribution');
   complete(evaluateFootingSpacing(f),'spacing');
   complete(evaluateFootingBarAnchorage(m,f),'development');
   first??=layout;assert.deepEqual(layout,first);
  }
  mats.push({dx,dy,layout:first});
 }
 records[name]={bases,mats,optionHash:stableHash(bases)};
}
assert.equal(frameHash(model),C675);
const evidence={sourceHash:C675,geometryOnly:true,strengthChecked:false,soilApproved:false,
 designTransferAllowed:false,selected:false,records};
fs.writeFileSync(out,JSON.stringify({...evidence,digest:stableHash(evidence)})+'\n',{flag:'wx'});
console.log('C675 probe: 6 supports x 5 positions x 5 dimensions x 4 layers. No force replay.');
