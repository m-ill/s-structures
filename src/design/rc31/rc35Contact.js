import {baseSection} from './rc34BaseStrength.js';
import {pressurePlane} from './rc34Pressure.js';
import {require35 as need} from './rc35Models.js';

// Support reactions on the structure, positive Z upwards. Do not confuse
// the flexural member force with the reaction at a directly loaded support.
// The footing is concentric. No backfill, water, soil spring, or passive
// resistance is inferred. Strength combinations are not service pressures.
export function supportChecks(model){
 const piers=model.designDetails.foundations.map(f=>{
  const n=model.nodes.find(x=>x.id===f.nodeId),loads=model.loads.filter(l=>l.node===n.id);
  const m=model.members.find(x=>x.id===f.columnMemberId);
  const top=model.nodes.find(x=>x.id===m.n2),length=top.z-n.z;
  const [weight]=loads;
  need(n.support==='fixed'&&m.n1===n.id&&top.x===n.x&&top.y===n.y&&length>0&&
   loads.length===1&&weight.type==='nodal'&&weight.case==='D'&&weight.dir==='-z'&&
   Math.abs(weight.P-12*length*f.columnWidth*f.columnDepth)<1e-9,'BASE_WEIGHT');
  const {density}=baseSection(model,f);
  const {nodeId,columnMemberId,B,L,thickness:h,footprintClearance:clearance}=f;
  return {nodeId,columnMemberId,x:n.x,y:n.y,B,L,h,clearance,baseDead:weight.P,density};
 });
 const [p]=piers;
 need(piers.length===6&&new Set(piers.map(r=>r.nodeId)).size===6&&
  piers.every(t=>['B','L','h','clearance','density'].every(k=>t[k]===p[k])),'FOOTINGS');
 const pairs=piers.flatMap((a,i)=>piers.slice(i+1).map(b=>({
  a:a.nodeId,b:b.nodeId,dx:Math.abs(a.x-b.x),dy:Math.abs(a.y-b.y)})));
 const gap=(B,offset=0)=>Math.min(...pairs.map(t=>Math.hypot(
  Math.max(0,t.dx-B-2*offset),Math.max(0,t.dy-p.L-2*offset))));
 need(pairs.length===15&&gap(p.B)>=p.clearance-1e-10,'FOOTPRINT');
 function check(c,run){
  const D=c.combo.factors.D;
  return piers.map(({nodeId,columnMemberId,B,L,h,density,baseDead})=>{
   const [p,rx,ry,rzMoment,mx,my]=run.end.get(columnMemberId);
   const rz=p+baseDead*D,factoredWeight=density*9.80665*h*B*L*D;
   const N=rz+factoredWeight,Mx=mx-h*ry,My=my+h*rx;
   const contact=pressurePlane(B,L,N,Mx,My);
   return {nodeId,columnMemberId,rx,ry,rz,mx,my,rzMoment,factoredWeight,
    N,Mx,My,...contact};
  });
 }
 function summarize(cases){
  const methods=['direct','sway'];
  const rows=methods.flatMap(method=>cases.flatMap(c=>c.support[method].map(row=>({
   comboId:c.comboId,offset:c.offset,method,...row}))));
  const envelope=data=>{
   const under=data.filter(r=>r.partial);
   const worst=data.reduce((a,b)=>a.trialMinKPa<=b.trialMinKPa?a:b);
   return {count:data.length,partial:under.length,minFull:worst.trialMinKPa,
    at:{comboId:worst.comboId,offset:worst.offset,nodeId:worst.nodeId},
    minAreaRatio:Math.min(...data.map(r=>r.areaRatio)),maxPressure:Math.max(...data.map(r=>r.qMaxKPa)),
    maxForceResidual:Math.max(...data.map(r=>r.forceResidualKN)),
    maxMomentResidual:Math.max(...data.map(r=>r.momentResidualKNm))};
  };
  need(rows.length===1200,'BEARING_COUNT');
  // Recalculate self-weight in 25 mm increments along X only.
  // This is a full-contact sensitivity, with no new reinforcement,
  // bearing approval, changed frame, or transfer to the study book.
  const minimumWidth=offset=>{
   for(let mm=25*Math.ceil(1000*p.B/25);mm<=5000;mm+=25){
    const B=mm/1000,spacing=gap(B,offset);
    if(spacing<p.clearance-1e-10)break;
    // Adverse corner of a rectangular position tolerance on the column.
    // Only the column reaction moves. The footing weight remains centred.
    const input=r=>[r.rz+r.factoredWeight*B/p.B,Math.abs(r.Mx)+offset*r.rz,Math.abs(r.My)+offset*r.rz];
    if(rows.some(r=>{
     const [n,x,y]=input(r);
     return n-6*(x/p.L+y/B)<=1e-8*B*p.L;
    }))continue;
    const bound=envelope(rows.map(r=>({...r,...pressurePlane(B,p.L,...input(r))})));
    need(bound.partial===0&&bound.minFull>1e-8,'TRIAL_CONTACT');
    return {B,L:p.L,gap:spacing,offset,...bound,applied:false,reinforcementVerified:false};
   }
   return null;
  };
  return {B:p.B,L:p.L,h:p.h,gap:gap(p.B),requiredGap:p.clearance,pairs:pairs.length,
   ...Object.fromEntries(methods.map(k=>[k,envelope(rows.filter(r=>r.method===k))])),
   sensitivity:minimumWidth(0),shifted:minimumWidth(.01),groundVerified:false};
 }
 return {check,summarize};
}
