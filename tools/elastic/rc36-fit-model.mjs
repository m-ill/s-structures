// Rebuild the rejected ALT3 trial with D13 column hoops and adjusted side bars.
// Individual hoop planes remain a separate schedule, never an implicit edit.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {centres36} from '../../src/design/rc31/rc36Centres.js';
import {studyOptions} from '../../src/design/rc31/rc35Models.js';
import {sections35} from '../../src/design/rc31/rc35Limits.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {validateModel} from '../../src/core/model.js';

export const sourceHash='97e971820fb77abcfdd53932bbf32fe1a5ac570f7d136d713e7ada91964ac843';
export const d13Hash='f8a2437b4279caaa19712b9608271a8e567e31b17aa77abfe0cf1bbda725b632';
export const fitHash='e1ab2fc9b750414b8c1f8f2f1b9fb321ec1866e115b5132ff1adddae5198ccb7';
export const layer1=Object.freeze([28,101.5,201,298.5,396,493,551.5,622]);
// These supplemental coordinates are never stored in the solver Book.
export const fitCounts=Object.freeze([56,40,38]);
export const fitSchedule='1e0fb7a66fed797e0d8ff5d2cb233a8e1c954bc7468d0e8489d9202d8e589680';
export function insetPanels(levels,height){
 return levels.map((v,i,a)=>i===0 ? .0285 : i===a.length-1?height-.0285:v);
}
export function frameD13(){
 const opts=studyOptions('R35'),source=alternative36('ALT3');
 assert.equal(frameHash(source),sourceHash);
 const ref=sections35(source);
 for(const [id,v] of Object.entries(opts.beamDimensions)){
  const {B,H}=ref.get(id).geometry;
  v.B=Math.round(B*1000);v.H=Math.round(H*1000);
 }
 const alt=createRc31Model({...opts,columnHoop:13,closureSeparation:.016});
 // Roundoff in independently constructed centres varies across platforms.
 // Check before snapping to the exact reference. No fabrication tolerance.
 for(const d of alt.designDetails.reinforcement){
  const id=d.memberId;
  const positions=id.startsWith('C')?centres36(id,13)
   :source.designDetails.reinforcement.find(r=>r.memberId===id).bars.map(b=>[b.y,b.z]);
  assert.equal(positions.length,d.bars.length);
  d.bars.forEach((bar,i)=>{
   const [y,z]=positions[i];
   assert.ok(Math.max(Math.abs(bar.y-y),Math.abs(bar.z-z))<=1e-10,id+' bar '+i);
   bar.y=y;bar.z=z;
  });
 }
 assert.equal(frameHash(alt),d13Hash);
 return alt;
}

export function fit36(alt=frameD13()){
 assert.equal(frameHash(alt),d13Hash);
 const model=structuredClone(alt);
 let moved=0;
 for(const d of model.designDetails.reinforcement){
  if(!/^B[XY]1/.test(d.memberId))continue;
  const y=d.memberId[1]==='X'?[-152.5,-55,42.5,140]:[-96,1.5,99];
  assert.equal(d.bars.length,4+y.length*2);
  for(let i=4;i<d.bars.length;i++){
   const next=y[Math.floor((i-4)/2)]/1000;
   assert.notEqual(d.bars[i].y,next);
   d.bars[i].y=next;moved++;
  }
 }
 assert.equal(moved,48);
 assert.equal(frameHash(model),fitHash);
 assert.equal(frameHash(alt),d13Hash);
 return model;
}

if(import.meta.main){
 const args=process.argv.slice(2);
 const save=args.length===2&&args[0]==='--book'&&!!args[1];
 if(!save)assert.deepEqual(args,['--check'],'Use --check or --book NEW_DIRECTORY');
 const model=fit36(),test=validateModel(model);
 assert.ok(test.ok,JSON.stringify(test.errors));
 const book=JSON.stringify(createProductBook(model,{fixtureVersion:'rc34-column-study-v1',
  title:'3층 RC ALT3 1층 배근 재배치 검산 · 미채택'}));
 assert.equal(frameHash(extractProductModel(book)),fitHash);
 const other=structuredClone(model);
 other.designDetails.reinforcement[0].bars[0].z+=.0001;
 assert.notEqual(frameHash(other),fitHash);
 assert.throws(()=>fit36(other));
 if(save){
  mkdirSync(args[1]);
  writeFileSync(join(args[1],'test-book.json'),book,{flag:'wx'});
 }
 console.log(JSON.stringify({sourceHash,d13Hash,fitHash,sideBarsChanged:48,bookWritten:save,
  scheduleEmbedded:false,status:'REVIEW_REQUIRED',designTransferAllowed:false}));
}
