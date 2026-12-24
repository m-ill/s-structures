// Geometry-only trial for the synthetic RC34 Book. Run from repository root:
// node <this-file> test-book.json [report.json] [--s40]
// Independent output, not a replacement design, manufacturing release or analysis.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=path=>import(pathToFileURL(resolve('src',path)).href);
const {frameHash}=await load('design/rc31/analysis.js');
const {stableHash}=await load('core/stableHash.js');
const {validateModel}=await load('core/model.js');
const {fitSpatialHoopBars}=await load('design/rc/fitSpatialHoopBars.js');
const {perimeterBarLayout}=await load('design/rc/perimeterBarLayout.js');
const {rc34DetailReview}=await load('design/rc31/rc34DetailReview.js');
const {detailCages,sectionAmount}=await load('design/rc31/rc34DetailCage.js');
const {locateCage,panelWitness}=await load('design/rc31/rc34DetailGeometry.js');
const {evaluateJointCongestion}=await load('design/connection/jointCongestion.js');
const {jointTransverseLongitudinalAssembly}=await load('design/connection/jointTransverseLongitudinalAssembly.js');
const args=process.argv.slice(2);
const s40=args.at(-1)==='--s40';
if(s40)args.pop();
assert(args.length>=1&&args.length<=2);
const [input,output]=args;
assert(input&&(!output||resolve(input)!==resolve(output)),'expected book and optional different output');
const book=JSON.parse(fs.readFileSync(input,'utf8'));
assert(book.format==='s-structures-product-book'&&book.pages.length===1);
const original=book.pages[0].model,model=structuredClone(original),sourceHash=frameHash(original);
const {reinforcement,connections}=model.designDetails;
const lookup=(rows,key)=>new Map(rows.map(r=>[r[key],r]));
const details=lookup(reinforcement,'memberId'),joints=lookup(connections,'nodeId'),members=lookup(model.members,'id');
const offsets=s40?[-.017,-.017,-.018,.019,.019,.019]:[-.016,-.016,-.017,.019,.019,.019];
const size={B:.66,H:.66},old=details.get('C100');
assert(old.cover===.04&&Math.abs(old.stirrups.diameter-.00953)<1e-12&&old.bars.length===16&&old.tieClosureSeparation===.018);
const nominal=perimeterBarLayout([{diameter:old.bars[0].diameter*1000}],
 {...size,cover:old.cover,tieDiameter:old.stirrups.diameter,insideRadius:old.tieBendInsideRadius,yCount:5,zCount:5});
const adjusted={tieClosureSeparation:.013,tieHookTail:.076};
const place=(bars,points)=>bars.map((b,i)=>({...b,y:points[i].y,z:points[i].z}));
const fit=fitSpatialHoopBars({...old,...adjusted,bars:place(old.bars,nominal.bars)},size);
assert.equal(fit.status,'OK');
let maxMainShift=0;
for(const d of reinforcement){
 if(d.memberId.startsWith('B')){d.crossTiePlaneOffsets=d.crossTiePlaneOffsets.map(()=>'-0.019');continue;}
 assert.equal(d.cover,.04);assert.equal(d.tieClosureSeparation,.018);
 for(const [i,b] of d.bars.entries()){
  assert.equal(b.diameter,fit.bars[i].diameter);
  maxMainShift=Math.max(maxMainShift,Math.hypot(b.y-fit.bars[i].y,b.z-fit.bars[i].z));
 }
 Object.assign(d,adjusted,{bars:place(d.bars,fit.bars)});
}
for(const j of connections)Object.assign(j,{jointClosureSeparation:.013,jointHookTail:.076});
assert(maxMainShift<8e-7&&validateModel(model).ok);
const trialHash=frameHash(model);
// The existing review provides section, path, original pitch, face, continuity
// and quantity checks. Moving only the six ties requires fresh cages,
// end clearances, column-to-panel interfaces and every panel crossing.
const control=rc34DetailReview(model),c=control.candidate,make=detailCages();
assert(c.status==='OK'&&control.sourceHash===trialHash&&c.schedule.length===57&&c.appliedToModel===false);
// Transverse cover from exact extrema of each arc, both hook phases included.
function cover(shape){
 const {B,H,diameter:db}=shape;
 let minimum=Infinity;
 for(const part of [shape.hoop,...shape.phases.flat()].flatMap(q=>q.primitives)){
  for(const k of [1,2]){
   const half=(k===1?H:B)/2;
   let values;
   if(part.kind==='line')values=[part.start[k],part.end[k]];
   else{
    const t=Math.atan2(part.v[k],part.u[k]);
    const angles=[0,part.sweep,...[-2,-1,0,1,2].map(n=>t+n*Math.PI)
     .filter(a=>a>=Math.min(0,part.sweep)&&a<=Math.max(0,part.sweep))];
    values=angles.map(a=>part.center[k]+part.radius*(part.u[k]*Math.cos(a)+part.v[k]*Math.sin(a)));
   }
   minimum=Math.min(minimum,half-Math.max(...values.map(Math.abs))-db/2);
  }
 }
 assert(minimum>=shape.cover-1e-10);
 return minimum;
}
const cages=c.shapes.map(s=>{
 const key=c.schedule.find(r=>r.shapeId===s.shapeId);
 return {id:key.id,B:s.B,H:s.H,nominalCover:s.cover,transverseCover:cover(s),
  maxSupportedClear:key.detail.maxSupportedClear};
});
const positions=new Map(),mixed=[],witness=[],seams=[];
for(const row of c.schedule){
 if(row.kind==='beam'){mixed.push(row.hoopCrossTie);continue;}
 const joint=joints.get(row.id),member=members.get(joint?.columnMemberId??row.id),d=details.get(member.id);
 const length=row.end-row.start,{count,spacing}=row;
 const {p,detail}=make(d,{...size,length,count,offsets});
 const amount=sectionAmount(model,member,d,p);
 assert(detail.status==='OK'&&detail.hookContacts===row.detail.hookContacts&&count%2===0);
 assert(amount.nominalStatus==='OK'&&amount.directions.every(z=>z.legs===5));
 const hoop=p.outerHoop.closureGeometry,r=hoop.diameter/2;
 const start=spacing/2+Math.min(hoop.path.bounds.min[0],...offsets)-r;
 const end=spacing/2-Math.max(hoop.path.bounds.max[0],...offsets)-r;
 assert(start>0&&end>0&&start>=row.clearStart-1e-10&&end>=row.clearEnd-1e-10);
 const total=p.crossTies.pieces.reduce((s,t)=>s+t.distribution.count*t.geometricLength,count*hoop.geometricCutLength);
 assert(Math.abs(total-row.proposed.length)<1e-8);
 const trial={...row,offsets,detail};
 locateCage(model,member,d,trial,p,[]);
 mixed.push(trial.hoopCrossTie);
 positions.set(row.id,{start,end,spacing,cap:amount.maxPitch});
 if(!joint)continue;
 const paths=evaluateJointCongestion(model,joint);
 const assembly=jointTransverseLongitudinalAssembly(p,paths);
 assert(paths.status==='OK'&&assembly.status==='OK');
 witness.push(panelWitness(row.id,assembly));
 for(const m of joint.memberIds.filter(id=>id.startsWith('C'))){
  const bottom=positions.get(member.id===m?m:row.id),top=positions.get(member.id===m?row.id:m);
  const gap=bottom.end+top.start,pitch=(bottom.spacing+top.spacing)/2;
  assert(gap>0&&pitch<=Math.min(bottom.cap,top.cap)+1e-10);
  seams.push({node:row.id,member:m,gap,pitch});
 }
}
assert(witness.length===18&&seams.length===30&&mixed.length===57&&frameHash(original)===sourceHash);
const worst=rows=>rows.reduce((v,w)=>v.lowerBound<=w.lowerBound?v:w);
const report={sourceHash,trialHash,controlScheduleHash:c.scheduleHash,units:{length:'m',mass:'kg'},
 geometryStatus:'OK',status:'NOT_CHECKED',methodReviewRequired:true,qualifiedSeismicCredit:false,
 appliedToModel:false,designTransferAllowed:false,fabricationApproved:false,
 layout:{...adjusted,beamPlane:-.019,offsets,maxMainShift},
 cages,quantity:c.summary.quantity,faces:c.summary.verifiedFaces,columns:c.summary.verifiedColumns,
 hookContacts:c.summary.hookContacts,maxSupportedClear:c.summary.maxSupportedClear,
 minSupportFace:c.summary.minimumFaceClearance,hoopTie:worst(mixed),panelBar:worst(witness),
 byStorey:[1,2,3].map(n=>worst(witness.filter(r=>r.id[1]===String(n)))),
 minimumInterface:Math.min(...seams.map(r=>r.gap)),interfaces:seams.length,
 evidenceHash:stableHash([sourceHash,trialHash,c.scheduleHash,offsets,mixed,witness,seams]),
 scope:'Separate offset study. Control schedule identifies the input to rechecks only. No prior analysis or approval transferred.'};
if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report));
