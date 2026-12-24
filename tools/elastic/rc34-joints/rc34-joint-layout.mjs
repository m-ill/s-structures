// Read-only study of second-storey joint cages. Run from repository root:
// node <file> BOOK DIRECT [LINEAR] --out NEW.json
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=path=>import(pathToFileURL(resolve('src/design',path)).href);
const {frameHash}=await load('rc31/analysis.js');
const {detailCages,sectionAmount}=await load('rc31/rc34DetailCage.js');
const {panelWitness}=await load('rc31/rc34DetailGeometry.js');
const {evaluateRcJoint}=await load('connection/rcJoint.js');
const {jointTransverseLongitudinalAssembly}=await load('connection/jointTransverseLongitudinalAssembly.js');
const args=process.argv.slice(2),output=args.pop();
assert(args.pop()==='--out'&&[2,3].includes(args.length)&&args.every(f=>resolve(f)!==resolve(output)));
const read=path=>JSON.parse(fs.readFileSync(path));
const model=read(args.shift()).pages[0].model,sourceHash=frameHash(model);
const records=args.map(read);
const joints=model.designDetails.connections.filter(v=>v.nodeId.startsWith('N2'));
const K=['joint-confinement','joint-hoop-detail'];
assert(joints.length===6&&records.every(r=>r.sourceHash===sourceHash&&r.responses.length===21));
const summaries=records.map(r=>Object.fromEntries(K.map(k=>{
 const rows=r.rows.filter(t=>t.checkId===k&&joints.some(j=>'joint:'+j.nodeId===t.entityId));
 assert(rows.length===126&&new Set(rows.map(t=>t.entityId+'-'+t.comboId)).size===126);
 return [k,{cases:rows.length,NG:rows.filter(t=>t.status==='NG').length,OK:rows.filter(t=>t.status==='OK').length}];
})));
const count=Object.fromEntries(records.map((r,i)=>[r.responses[0].displacements?'linear':'direct',summaries[i]]));
assert(Object.keys(count).length===records.length);
const make=detailCages(),review=[];
for(const j of joints){
 const m=model.members.find(v=>v.id===j.columnMemberId);
 const d=model.designDetails.reinforcement.find(v=>v.memberId===m.id);
 const raw=evaluateRcJoint(model,j,null),paths=raw['joint-bar-congestion'];
 const current=raw['joint-hoop-detail'].transverseLongitudinalAssembly;
 assert(paths.status==='OK'&&raw['joint-anchorage'].status==='OK');
 for(const record of records)for(const key of K){
  const src=record.rows.filter(t=>t.entityId==='joint:'+j.nodeId&&t.checkId===key);
  assert(src.length===21&&src.every(t=>t.status===raw[key].status));
 }
 const original={status:current.status,witness:panelWitness(j.nodeId,current),
  areaCheck:raw['joint-confinement'].status,areaRatio:raw['joint-confinement'].directions[0].ratio,
  collisions:current.checks.filter(t=>t.status==='NG').map(t=>[t.barId,t.witness.transverseMark])};
 const cases={};
 for(const [label,offsets] of Object.entries({anglesOnly:d.crossTiePlaneOffsets.map(Number),
       standardTrial:[-.018,-.018,-.019,.020,.020,.020]})){
  const length=j.jointPanelHeight;
  const {p,detail}=make(d,{B:j.jointWidth,H:j.jointDepth,length,count:Math.round(length/j.reinforcement.spacing),offsets});
  const amount=sectionAmount(model,m,d,p),assembly=jointTransverseLongitudinalAssembly(p,paths);
  assert(amount.directions.every(v=>v.legs===5));
  const a=amount.directions[0];
  cases[label]={offsets,detail:detail.status,assembly:assembly.status,
    hoopToTie:detail.hoopCrossTieClearanceLowerBound,witness:panelWitness(j.nodeId,assembly),
    nominalRatio:a.ratio,required:a.required,provided:a.nominal,nominalStatus:amount.nominalStatus,
    combined:[detail.status,assembly.status,amount.nominalStatus].every(s=>s==='OK')?'geometric-and-quantity-only':'unresolved'};
 }
 if(current.status==='NG'&&j.nodeId==='N200'){
  const alternate=structuredClone(d);
  alternate.crossTieHookSides[1]='right';
  const length=j.jointPanelHeight;
  const {p,detail}=make(alternate,{B:j.jointWidth,H:j.jointDepth,length,
   count:Math.round(length/j.reinforcement.spacing),offsets:alternate.crossTiePlaneOffsets.map(Number)});
  const eq=jointTransverseLongitudinalAssembly(p,paths);
  cases.flippedCT2Test={detail:detail.status,assembly:eq.status,witness:panelWitness(j.nodeId,eq)};
 }
 review.push({node:j.nodeId,original,...cases});
}
assert(frameHash(model)===sourceHash);
const result={sourceHash,status:'NOT_CHECKED',methodReviewRequired:true,appliedToModel:false,
 designTransferAllowed:false,fabricationApproved:false,qualifiedSeismicCredit:false,
 units:{length:'m',area:'m2'},count,review,scope:
 'Six panel geometries. Original cover, bar positions, 18 mm closure, 75 mm tail. No shared or analysis input modified. Alternating 135/90 details are hypothetical. Full interfaces, materials, seismic method and fabrication separate.'};
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({sourceHash,count,example:review[0],
 totalCollisions:review.reduce((s,v)=>s+v.original.collisions.length,0),
 alternationPassed:review.filter(v=>v.anglesOnly.combined!=='unresolved').length,
 standardPassed:review.filter(v=>v.standardTrial.combined!=='unresolved').length}));
