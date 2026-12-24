// Rebuild one physical cage for each grade/closure alternative. No frame solve.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const load=path=>import(pathToFileURL(resolve('src/design',path)).href);
const {fitSpatialHoopBars}=await load('rc/fitSpatialHoopBars.js');
const {perimeterBarLayout}=await load('rc/perimeterBarLayout.js');
const {detailCages,sectionAmount}=await load('rc31/rc34DetailCage.js');
const {locateCage}=await load('rc31/rc34DetailGeometry.js');
const {frameHash}=await load('rc31/analysis.js');
export const size={B:.66,H:.66};
export const read=path=>JSON.parse(fs.readFileSync(path));
export const write=(path,data)=>fs.writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});

export function column(old,db,closure,tail){
 const diameter=db/1000,area=(db===9.53?71.33:126.7)*1e-6;
 assert([9.53,12.7].includes(db)&&old.cover===.04&&old.bars.length===16&&old.bars.every(b=>Math.abs(b.diameter-.0191)<1e-10));
 const base={...old,stirrups:{...old.stirrups,diameter,area,geometricArea:Math.PI*diameter**2/4,
   unitMassKgPerM:db===9.53?.56:.995},tieBendInsideRadius:2*diameter,
   tieClosureSeparation:closure/1000,tieHookTail:tail/1000};
 if(db===9.53&&closure===18)return base;
 const ref=perimeterBarLayout([{diameter:19.1}],{...size,cover:.04,tieDiameter:diameter,
   insideRadius:base.tieBendInsideRadius,yCount:5,zCount:5});
 const bars=old.bars.map((b,i)=>({...b,y:ref.bars[i].y,z:ref.bars[i].z}));
 const fit=fitSpatialHoopBars({...base,bars},size);
 assert.equal(fit.status,'OK');
 return {...base,bars:old.bars.map((b,i)=>({...b,y:fit.bars[i].y,z:fit.bars[i].z}))};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [book,out]=process.argv.slice(2);
 assert(book&&out&&resolve(book)!==resolve(out));
 const model=read(book).pages[0].model;
 const old=model.designDetails.reinforcement.find(d=>d.memberId==='C100');
 const member=model.members.find(m=>m.id==='C100');
 const make=detailCages();
 const report={sourceHash:frameHash(model),variants:[],fabricationApproved:false,designTransferAllowed:false,
   positions:'Local primitives in metres. Each seed planeOffset is superseded by the trial offsets in mm.'};
 for(const [db,closure,tail]of [[9.53,18,75],[9.53,13,76],[12.7,14,80]]){
  const d=column(old,db,closure,tail);
  const offsets=(db>10?[-23,-23,-23,24,24,24]:[-18,-18,-19,20,20,20]).map(v=>v/1000);
  const {p,detail}=make(d,{...size,length:.84,count:12,offsets});
  const amount=sectionAmount(model,member,d,p);
  const shapes=[];
  const row={id:'N100',kind:'joint',detail,first:.035,spacing:.07};
  locateCage(model,member,d,row,p,shapes);
  const shift=Math.max(...d.bars.map((b,i)=>Math.hypot(b.y-old.bars[i].y,b.z-old.bars[i].z)));
  report.variants.push({db,closure,tail,shift,checks:detail.checks,seed:detail.status,
     support:detail.maxSupportedClear,shape:shapes[0],amount:amount.directions[0]});
  console.log(db,closure,detail.status,1000*shift,1000*detail.maxSupportedClear,
     Object.keys(detail.checks).filter(k=>detail.checks[k]!=='OK'));
 }
 assert(frameHash(model)===report.sourceHash);
 write(out,report);
}
