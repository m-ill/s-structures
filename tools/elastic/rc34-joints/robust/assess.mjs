// Node 24, from repository root. Inputs are synthetic Books, never updated.
// A regular shape proves the two phases. Physical stations are checked
// independently below. Read no member force records and never solve a frame.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {column,size,read,write} from './shape.mjs';
const load=path=>import(pathToFileURL(resolve('src',path)).href);
const {frameHash}=await load('design/rc31/analysis.js');
const {validateModel}=await load('core/model.js');
const {stableHash}=await load('core/stableHash.js');
const {detailCages,sectionAmount}=await load('design/rc31/rc34DetailCage.js');
const {panelWitness}=await load('design/rc31/rc34DetailGeometry.js');
const {evaluateJointCongestion}=await load('design/connection/jointCongestion.js');
const {evaluateJointHookAnchorage}=await load('design/connection/jointHookAnchorage.js');
const {jointTransverseLongitudinalAssembly}=await load('design/connection/jointTransverseLongitudinalAssembly.js');
const {spatialHoopSelfAssembly}=await load('design/rc/spatialHoopSelfAssembly.js');
const eps=1e-9;
const min=(rows,k)=>rows.reduce((a,b)=>a[k]<=b[k]?a:b);
const even=n=>n+n%2,eq=(x,y)=>assert(Math.abs(x-y)<eps);
const uniform=(L,n)=>Array.from({length:n},(_,i)=>L*(i+.5)/n);
const plateau=()=>[.0148,.0504,...Array.from({length:11},(_,i)=>.113+.06925*i)];
const reduced=()=>[34,102,170,238,306,374,442,510,578,647,716,786].map(x=>x*.001);
const options=[
 {name:'D10-reference',db:9.53,closure:18,tail:75,legs:5,mm:[-18,-18,-19,20,20,20]},
 {name:'D10-four',db:9.53,closure:13,tail:76,legs:4,mm:[9.8,9.8,16,-9.8,-9.8,-9.8]},
 {name:'D13-three',db:12.7,closure:14,tail:80,legs:3,mm:[17,17,20,-17,-17,-17]},
 {name:'D13-shift',db:12.7,closure:14,tail:80,legs:3,mm:[17,17,20.5,-16.5,-16.5,-16.5]}
];

function distribution(xs){
 const first=xs[0],last=xs.at(-1),spacing=xs.length>1?xs[1]-first:.070;
 assert(xs.length>0&&spacing>0);
 xs.forEach((x,i)=>eq(x,first+i*spacing));
 return {first,last,count:xs.length,spacing,status:'OK',explicitEnds:true,positions:xs};
}

function checkPanel(base,L,xs,phase,paths,node){
 // Preserve full-panel station indices across arithmetic subgroups.
 // Neighbouring groups use the vertical envelope bound in review.
 const ids=xs.map((_,i)=>i);
 const groups=xs.length===13?[ids.slice(0,2),ids.slice(2)]:
   Math.abs(xs[0]-.034)<eps?[ids.slice(0,8),ids.slice(8,10),ids.slice(10)]:[ids];
 const evidence=[];
 for(const g of groups){
  const pieces=base.crossTies.pieces.map(t=>{
   const selected=g.filter(i=>(phase+i)%2===t.sourceIndexOffset);
   assert(selected.length>0);
   return {...t,sourceIndexOffset:selected[0],sourceIndexStride:2,
      distribution:distribution(selected.map(i=>xs[i]))};
  });
  for(const i of g){
   const active=pieces.filter(t=>t.distribution.positions.includes(xs[i]));
   assert.equal(active.length,6);
   assert(active.every(t=>t.hookAngles[0]===((phase+i)%2?90:135)));
  }
  const p={...base,length:L,hoops:{height:L},stirrupDistribution:distribution(g.map(i=>xs[i])),
           crossTies:{...base.crossTies,pieces}};
  const result=jointTransverseLongitudinalAssembly(p,paths);
  assert.equal(result.status,'OK',node+' '+result.reason);
  assert.equal(result.checks.length,paths.barPaths.length);
  const w=panelWitness(node,result);
  if(w.mark==='outer-hoop')w.level+=g[0];
  eq(w.station,xs[w.level]);
  evidence.push(w);
 }
 return min(evidence,'lowerBound');
}
function review(original,opt,make){
 const {db,closure,tail,mm,legs}=opt;
 const offsets=mm.map(t=>t/1000);
 const sourceHash=frameHash(original),model=structuredClone(original);
 const {reinforcement,connections}=model.designDetails;
 const member=id=>model.members.find(t=>t.id===id);
 const d0=reinforcement.find(v=>v.memberId==='C100'),d=column(d0,db,closure,tail);
 const barShift=Math.max(...d.bars.map((b,i)=>Math.hypot(b.y-d0.bars[i].y,b.z-d0.bars[i].z)));
 const delta=(db-9.53)/1000;
 let terminals=0;
 for(const detail of reinforcement){
  if(detail.memberId.startsWith('B')){
   for(const side of ['start','end'])if(detail[side+'Extension']){
    detail[side+'Extension']-=delta;
    const setback=detail['endSetback'+side[0].toUpperCase()+side.slice(1)];
    eq(detail[side+'Extension']-setback,.33-d.cover-db/1000);
    terminals+=detail.bars.length;
   }
   continue;
  }
  for(const k of ['bars','tieHookTail','tieClosureSeparation','tieBendInsideRadius'])detail[k]=d[k];
  detail.stirrupNominalAreaMm2=d.stirrups.area*1e6;
  detail.stirrups={...d.stirrups,spacing:detail.stirrups.spacing};
  detail.crossTiePlaneOffsets=offsets.map(String);
 }
 assert.equal(terminals,336);
 const joints=new Map();
 for(const j of connections){
  j.reinforcement={...j.reinforcement,...d.stirrups,designation:db>10?'D13':'D10',spacing:j.reinforcement.spacing};
  j.jointHookTail=d.tieHookTail;j.jointClosureSeparation=d.tieClosureSeparation;
  j.jointCrossTiePlaneOffsets=offsets.map(String);j.jointBendInsideRadius=d.tieBendInsideRadius;
  joints.set(j.nodeId,j);
 }
 assert.equal(validateModel(model).ok,true);
 const {p,detail}=make(d,{...size,length:.84,count:12,offsets});
 assert.equal(detail.status,'OK',JSON.stringify(detail.checks));
 const assembly=spatialHoopSelfAssembly(p.outerHoop.closureGeometry,p.stirrupDistribution);
 assert.equal(assembly.status,'OK');
 const hoop=p.outerHoop.closureGeometry;
 const selfGap=assembly.sameStation.centerlineLowerBound-db/1000;
 const amount=sectionAmount(model,member('C100'),d,p);
 assert(amount.nominalStatus==='OK'&&amount.directions.every(v=>v.legs===5)&&amount.hx<.35);
 const required=amount.directions[0].required/.07;
 const limit=legs*d.stirrups.area/required;
 const lo=Math.min(...offsets,hoop.path.bounds.min[0])-db/2000;
 const hi=Math.max(...offsets,hoop.path.bounds.max[0])+db/2000;
 const zones=[],links=[],panels=[];
 const unitLength=hoop.geometricCutLength+p.crossTies.pieces.reduce((a,t)=>a+t.geometricLength/2,0);
 const detailFor=id=>reinforcement.find(v=>v.memberId===id);
 for(const base of model.nodes.filter(n=>n.z===0)){
  let a=base,firstPhase=0,prev;
  for(let floor=1;floor<=3;floor++){
   const m=model.members.find(q=>q.id.startsWith('C')&&q.n1===a.id);
   const b=model.nodes.find(n=>n.id===m.n2),j=joints.get(m.n2);
   const L=j.jointPanelHeight;
   const cL=b.z-a.z-L/2-(joints.get(a.id)?.jointPanelHeight??0)/2;
   const originalCount=even(Math.ceil(cL/detailFor(m.id).stirrups.spacing-eps));
   const cx=uniform(cL,originalCount+firstPhase);
   const px=opt.name==='D10-four'&&Math.abs(L-.84)<eps?plateau():
     opt.name==='D13-shift'&&L<.839?reduced():uniform(L,12);
   for(const [key,len,xs]of [[m.id,cL,cx],[j.nodeId,L,px]]){
    const steps=xs.slice(1).map((x,i)=>x-xs[i]);
    const last=len-xs.at(-1),s=Math.max(...steps);
    const face=Math.min(xs[0]+lo,last-hi),between=Math.min(...steps)+lo-hi;
    const zone={id:key,count:xs.length,firstPhase,first:xs[0],last,peakPitch:s,
       ratio:s/limit,face,between,positions:key===j.nodeId?xs:undefined};
    assert(xs[0]<=steps[0]/2+eps&&last<=steps.at(-1)/2+eps&&face>0&&between>0&&s<=limit+eps);
    assert(s<=Math.min(.07,amount.spacingLimit)+eps);
    if(prev){
     const pitch=prev.last+xs[0];
     const gap=pitch+lo-hi;
     assert(pitch<=Math.min(.07,limit)+eps&&gap>0&&(prev.firstPhase+prev.count)%2===firstPhase);
     links.push({from:prev.id,to:zone.id,pitch,gap,ratio:pitch/limit});
    }
    if(key===j.nodeId){
     assert.equal(firstPhase,0);
     const anchors=evaluateJointHookAnchorage(model,j);
     const paths=evaluateJointCongestion(model,j);
     assert.equal(paths.status,'OK',j.nodeId+' '+paths.reason);
     assert.equal(anchors.status,'OK',j.nodeId+' '+anchors.reason);
     const witness=checkPanel(p,L,xs,firstPhase,paths,key);
     panels.push({node:key,anchor:anchors.ratio,paths:paths.barPaths.length,witness});
    }
    zones.push(zone);prev=zone;
    firstPhase=(firstPhase+xs.length)%2;
   }
   a=b;
  }
 }
 assert(zones.length===36&&links.length===30&&panels.length===18&&sourceHash===frameHash(original));
 const critical=min(panels.map(v=>v.witness),'lowerBound');
 const levels=zones.reduce((s,v)=>s+v.count,0);
 const physicalShape={db,closure,tail,mm,mainBars:d.bars};
 return {...opt,sourceHash,geometryBaseHash:frameHash(model),
    scheduleHash:stableHash([sourceHash,physicalShape,zones,links]),barShift,anchorShortening:delta,
    terminalCount:terminals,seedChecks:detail.checks,hookGap:detail.hoopCrossTieClearanceLowerBound,
    selfGap,maxSupportedClear:detail.maxSupportedClear,firstContact:critical,
    levels,hoops:levels,ties:levels*6,hookContacts:levels*12,
    candidateMassKg:unitLength*levels*d.stirrups.unitMassKgPerM,
    maxPitch:Math.max(...zones.map(t=>t.peakPitch),...links.map(t=>t.pitch)),pitchLimitByAmount:limit,
    maxQuantityRatio:Math.max(...[...zones,...links].map(t=>t.ratio)),
    maxAnchorRatio:Math.max(...panels.map(t=>t.anchor)),
    minZoneClear:min(zones,'face').face,minInterLevel:min(zones,'between').between,minInterface:min(links,'gap').gap,
    zones,links,panels};
}
const [book,out]=process.argv.slice(2);
assert(book&&out&&resolve(book)!==resolve(out));
const original=read(book).pages[0].model,make=detailCages();
assert(['5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948',
  '8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358'].includes(frameHash(original)));
const trials=options.map(o=>review(original,o,make));
const result={sourceHash:frameHash(original),status:'NOT_CHECKED',appliedToModel:false,designTransferAllowed:false,
  methodReviewRequired:true,fabricationApproved:false,qualifiedSeismicCredit:false,
  units:'m for geometry, except db, closure, tail, mm in mm. Mass in kg, ratios unitless.',
  scope:'Isolated column and panel cage proposals. Seed shapes only. No frame solve, footing or fabrication qualification. Nonuniform and odd stations are outside the regular production schedule.',
  trials};
write(out,result);
console.log('Checked',trials.length,'schedules',result.sourceHash);
