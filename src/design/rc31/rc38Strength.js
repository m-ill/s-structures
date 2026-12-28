// Co-located strength checks on the two force histories. Keep a separate
// 45-degree shear/torsion reserve even when neglect of torsion is permitted.
import {frameHash} from './analysis.js';
import {studyCases} from './rc35Models.js';
import {sectionMembers,sectionProbe} from './rc34SeismicJointSection.js';
import {jointShearTrial} from './rc34SeismicJointShear.js';
import {rc34JointBounds} from './rc34SeismicJoint.js';
import {jointAnchorageEvidence} from './rc34SeismicJointAnchorage.js';
import {sectionTotals,recordRatio as add,sectionsAt} from './rc37Strength.js';
import {blocked37} from './rc37Scope.js';
import {createAxialCapacityCurve} from '../rc/providedSection.js';
import {createKdsSectionEvaluator,kdsStressBlock} from '../rc/kdsStrength.js';
import {kdsFlexuralMinimum} from '../rc/kdsDetailing.js';
import {C38,need38 as need,beamSchedule38} from './rc38Model.js';

const {abs,max,min,sqrt}=Math;
const stats=()=>({count:0,over:0,ratio:0,at:null});
const close=(a,b)=>need(Number.isFinite(a)&&abs(a-b)<1e-7,'EQUILIBRIUM');
const totals=()=>({...sectionTotals(),columnReserve:stats(),beamReserve:stats(),
 thresholdCount:0,axialColumn:stats(),nominalArea:stats(),elasticStress:stats(),
 elasticColumn:stats(),elasticBeam:stats(),biaxialColumn:stats(),steelFlow:stats()});

// KDS 14 20 22 (4.5-1), solid rectangle, Vc=0. Vu and Tu share a
// force vector. UDL shear peaks at an end and T is constant. Also keep
// the independent Ve envelope with elastic T as an adverse sensitivity.
// No claim of a plastic mechanism concurrent with the peak torque.
function simultaneous(r,m,t,mark,sec,f){
 const {B,H,cover,fc,fyt,tie}=m;
 const x=B-2*cover-tie.diameter,y=H-2*cover-tie.diameter,A=x*y,ph=2*(x+y);
 const tau=abs(f.Tq)*ph/(1.7*A*A);
 const stress=(V,d)=>Math.hypot(V/(B*d),tau)/(.75*2*sqrt(fc)/3*1000);
 const d=mark.dMm/1000;
 const flow=(t.Ve/(2*d)+abs(f.Tq)/(1.7*A))/(.75*fyt*1000)*tie.spacing/tie.area;
 close(t.torsion.combined,stress(t.Ve,d));
 close(t.torsion.transverse,flow);
 const ratio=stress(t.analysis,d);
 add(r.elasticStress,ratio,mark);
 add(m.column?r.elasticColumn:r.elasticBeam,ratio,mark);
 add(r.steelFlow,flow,mark);
 if(m.column&&mark.axis==='X'){
  // Additional vector screen only, square section, no load-path waiver.
  const resultant=Math.hypot(f.Vy,f.Vz),depth=min(sec.X.d,sec.Y.d);
  add(r.biaxialColumn,stress(resultant,depth),{...mark,axis:'XY',resultant,dMm:depth*1000});
 }
}

// Continuous bars, no cutoffs in the clear span. Reserve only two rows
// at each face for the 1.4 bw d / fy check. Verify their tensile strains
// with the nominal material curve. Print the four-corner-only sensitivity
// separately. No excess-steel waiver, slab participation or lap credit.
function longitudinal(m,probe){
 const {B,H,bars,fc,fy,Es,axis,clear}=m,p=probe(m,0)[axis];
 const curve=createAxialCapacityCurve({B,H},bars,{fc,fy,Es},kdsStressBlock(fc),0,x=>x);
 const minimum=kdsFlexuralMinimum({B,H,fck:fc,lambda:1,designMomentCapacity:p.minDesign});
 const calc=(list,sign)=>{
  const area=list.reduce((s,b)=>s+b.area,0);
  const d=list.reduce((s,b)=>s+b.area*(H/2+sign*b.y),0)/area;
  return {n:list.length,area:area*1e6,d:d*1000,minArea:1.4*B*d/fy*1e6,
   ratio:1.4*B*d/(fy*area),rho:area/(B*d)};
 };
 const groups=[-1,1].map(sign=>{
  const state=curve({My:0,Mz:sign});
  const order=bars.map((b,i)=>({i,b})).sort((a,b)=>sign*(b.b.y-a.b.y));
  const selected=order.slice(0,4);
  need(state.ok&&order.length===10&&selected.every(({i})=>state.steel[i].strain>0),'FACE_TENSION');
  const group=calc(selected.map(r=>r.b),sign),corners=calc(selected.slice(0,2).map(r=>r.b),sign);
  const allTension=calc(bars.filter((_,i)=>state.steel[i].strain>0),sign);
  return {sign,...group,corners,allTension,indices:selected.map(t=>t.i+1)};
 });
 const depth=H/2+max(...bars.map(t=>abs(t.y)));
 const schedule=beamSchedule38(axis);
 const sLimit=min(p.d/4,8*min(...bars.map(t=>t.diameter)),24*m.tie.diameter,.30);
 const limitRatio=max(.25/B,.3*H/B,4*depth/clear,schedule.last/50,m.tie.spacing/sLimit);
 need(minimum.status==='OK'&&min(p.positive.design,p.negative.design)>=.5*p.maxDesign&&
  abs(schedule.length/1000-clear)<1e-8&&B<.8+1.5*H,'BEAM_BOUNDS');
 return {id:m.id,groups,Bmm:B*1000,Hmm:H*1000,minStrength:p.minDesign,maxStrength:p.maxDesign,
  minimumRatio:minimum.ratio,depthBound:depth*1000,clear:clear*1000,pitchLimit:sLimit*1000,
  limitRatio,areaRatio:max(...groups.map(t=>max(t.ratio,t.allTension.rho/.025))),
  cornersOnly:max(...groups.map(t=>t.corners.ratio))};
}

export function strength38(model){
 need(frameHash(model)===C38,'STRENGTH_SOURCE');
 const members=sectionMembers(model,'D22'),probe=sectionProbe(),check=createKdsSectionEvaluator();
 const routes={direct:totals(),sway:totals()},pending=new Set(),planes=new Map();
 const development=jointAnchorageEvidence(model,members);
 const beams=[...members.values()].filter(m=>!m.column).map(m=>longitudinal(m,probe));
 need(beams.length===21&&development.straightBars===300&&development.throughPairs===60&&
  development.status==='OK','LONGITUDINAL');
 for(const c of studyCases(model,true))for(const method of Object.keys(routes))
  pending.add([method,c.comboId,c.offset].join('/'));
 need(pending.size===200,'STRENGTH_CASES');

 function observe({source,divisions,extended,c,method,rows,a,state,sections,isBase}){
  const r=routes[method],lookup=new Map(),{comboId:combo,offset}=c;
  need(source===C38&&divisions===8&&extended&&pending.delete([method,combo,offset].join('/'))&&
   rows.length===39&&new Set(rows.map(t=>t.member)).size===39,'CONCURRENT_CASE');
  for(const row of rows){
   const id=row.member,m=members.get(id),s=sections.get(id),v=state.end.get(id),where={member:id,combo,offset};
   need(m&&s&&row.method===method&&row.combo===combo&&row.offset===offset,'CASE_MEMBER');
   const N=-v[0],T=-v[3],w=m.column?0:a.loads.udl.get(id);
   close(w*row.length-v[1],v[7]);close(-v[2],v[8]);close(T,v[9]);close(row.P,v[0]);close(T,row.T);
   const f={N,Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:T};
   const sec=probe(m,m.column?N:0),spacing=m.tie.spacing;
   if(m.column)add(r.axialColumn,-N/m.axialLimit,where);
   for(const axis of m.axes){
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing});
    need(t.torsion.neglectPermitted&&t.ratio!==null,'TORSION_SCOPE');
    r.thresholdCount++;
    const mark={...where,axis,pitchMm:spacing*1000,dMm:sec[axis].d*1000,Ve:t.Ve,Pu:-N,T,
     capacity:t.proposed.capacity,combined:t.torsion.combined,analysis:t.analysis};
    // Separate Vs, spacing, and the optional combined-stress sensitivity.
    // No inner polygon, beam cross-tie, Vc or beam-mechanism reduction.
    const steel=2*m.tie.area,b=m.B;
    const minimum=max(sqrt(m.fc)/16,.35)*b*spacing/m.fyt;
    close(t.proposed.Vs,steel*m.fyt*mark.dMm/spacing);
    close(t.proposed.capacity,.75*min(t.proposed.Vs,.2*(1-m.fc/250)*m.fc*b*mark.dMm));
    add(r.nominalArea,minimum/steel,mark);
    add(m.column?r.columnShear:r.beamShear,max(t.proposed.ratio,minimum/steel),mark);
    add(m.column?r.columnReserve:r.beamReserve,t.ratio,mark);
    add(r.torsion,t.torsion.ratio,mark);
    simultaneous(r,m,t,mark,sec,f);
    if(m.column){
     const before=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing:.14});
     add(r.sensitivity,before.proposed.ratio,{...mark,pitchMm:140,capacity:before.proposed.capacity});
    }
    lookup.set(id+'|'+axis,{cases:[t]});
   }
   sectionsAt(row,s,check,r,where,isBase);
  }
  const joints=rc34JointBounds(model,members,lookup);
  need(lookup.size===57&&joints.length===36,'PANEL_COUNT');
  for(const {node,axis,panel,relation,axialThresholdCases} of joints){
   const tag=node+'/'+axis,mark={node,axis,combo,offset,method};
   if(!planes.has(tag))planes.set(tag,{node,axis,shear:stats(),hierarchy:stats()});
   const ref=planes.get(tag),shear={...mark,demand:panel.envelope,capacity:panel.capacity,
    adjacent:panel.adjacent,allBars:panel.allForce},moment={...mark,column:relation.column,beam:relation.beam};
   close(panel.capacity,.75*sqrt(40)*.8**2*1000);
   close(panel.envelope,panel.allForce+panel.adjacent);
   for(const set of [r.panel,ref.shear])add(set,panel.ratio,shear);
   for(const set of [r.hierarchy,ref.hierarchy])add(set,relation.ratio,moment);
   r.axialTrigger+=axialThresholdCases;
  }
 }
 function finish(){
  need(!pending.size&&planes.size===36&&frameHash(model)===C38,'COVERAGE');
  for(const r of Object.values(routes))need(r.sections.count>0&&r.atFaces.count===7800&&
    r.columnShear.count===3600&&r.beamShear.count===2100&&r.thresholdCount===5700&&
    r.panel.count===3600&&r.hierarchy.count===3600&&r.columnReserve.count===3600&&
    r.sensitivity.count===3600&&r.elasticStress.count===5700&&r.elasticColumn.count===3600&&
    r.elasticBeam.count===2100&&r.biaxialColumn.count===1800&&r.steelFlow.count===5700,'STRENGTH_COVERAGE');
  return {source:C38,development,routes,beams,planes:[...planes.values()],creditedVcKN:0,
   combinedReserve:Object.values(routes).some(r=>r.columnReserve.over+r.beamReserve.over>0)?'NG':'OK',
   creditedInnerHoops:0,qualifiedShear:false,slabIncluded:false,...blocked37};
 }
 return {observe,finish};
}
