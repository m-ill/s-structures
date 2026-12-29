// Co-located strength checks on the two force histories. Keep a separate
// 45-degree shear/torsion reserve even when neglect of torsion is permitted.
import {frameHash} from '../rc31/analysis.js';
import {studyCases} from '../rc31/rc35Models.js';
import {sectionMembers,sectionProbe} from '../rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../rc31/rc34SeismicJointShear.js';
import {rc34JointBounds} from '../rc31/rc34SeismicJoint.js';
import {sectionTotals,recordRatio as add,sectionsAt} from '../rc31/rc37Strength.js';
import {blocked37} from '../rc31/rc37Scope.js';
import {createAxialCapacityCurve} from '../rc/providedSection.js';
import {createKdsSectionEvaluator,kdsStressBlock} from '../rc/kdsStrength.js';
import {kdsFlexuralMinimum} from '../rc/kdsDetailing.js';
import {C39,need,detail39} from './model.js';
import {beamSchedule39} from './anchor.js';
import {transfer39,transferStats39} from './transfer.js';
import {dense39,denseRow39} from './dense.js';
import {geometry39,reserve39} from './bounds.js';

const {abs,max,min,sqrt}=Math;
const stats=()=>({count:0,over:0,ratio:0,at:null});
const close=(a,b)=>need(Number.isFinite(a)&&abs(a-b)<1e-7,'EQUILIBRIUM');
const measures=['stress','flow','pair','residual','closedOnly','spacing','elastic','ratio'];
const envelope=()=>({...Object.fromEntries(measures.map(k=>[k,stats()])),minD:Infinity,minMargin:Infinity,
 maxVe:0,maxLongitudinal:0,independentUnproved:0,threshold:stats()});
const totals=()=>({...sectionTotals(),dense:dense39(),transfer:transferStats39(),axialColumn:stats(),biaxialColumn:stats(),column:envelope(),beam:envelope()});

function collect(r,m,v,g,t,where,f){
 const set=m.column?r.column:r.beam;
 const mark={...where,axis:g.axis,pitch:g.s,topPitch:g.st,d:v.d,Ve:v.Ve,nominalVe:t.Ve,
  analysis:t.analysis,Pu:m.column?-f.N:0,T:f.Tq,capacity:v.capacity,net:v.residualKN,
  Av:g.Av,S:g.S,p:g.p,thetaDeg:45,upperSum:v.upper,VSteel:v.VSteel,At:v.At,tau:v.tau,criticalPu:g.threshold};
 set.minD=min(set.minD,v.d);
 set.minMargin=min(set.minMargin,v.depthMargin);
 set.maxVe=max(set.maxVe,v.Ve);
 set.maxLongitudinal=max(set.maxLongitudinal,v.longitudinal);
 set.independentUnproved+=Number(mark.Pu<=g.free);
 for(const key of measures)add(set[key],v[key],mark);
 add(set.threshold,t.torsion.ratio,mark);
 add(r.torsion,t.torsion.ratio,mark);
 add(m.column?r.columnShear:r.beamShear,v.shear,mark);
 if(m.column){
  denseRow39(r.dense,g,v,t,f.Tq);
  add(r.sensitivity,v.closedOnly,mark);
  if(g.axis==='X'){
   // Supplemental elastic resultant only. No concurrent biaxial Mpr credit.
   const resultant=Math.hypot(f.Vy,f.Vz);
   const ratio=Math.hypot(resultant*1000/(g.B*v.d),v.tau)/(.75*2*sqrt(m.fc)/3);
   add(r.biaxialColumn,ratio,{...mark,axis:'XY',resultant});
  }
 }
}

// Continuous bars, no cutoffs in the clear span. Reserve only two rows
// at each face for the 1.4 bw d / fy check. Verify their tensile strains
// with the nominal material curve. Print the four-corner-only sensitivity
// separately. No excess-steel waiver, slab participation or lap credit.
function longitudinal(m,probe,g){
 const {B,H,bars,fc,fy,Es,axis,clear}=m,p=probe(m,0)[axis];
 const curve=createAxialCapacityCurve({B,H},bars,{fc,fy,Es},kdsStressBlock(fc),0,x=>x);
 const minimum=kdsFlexuralMinimum({B,H,fck:fc,lambda:1,designMomentCapacity:p.minDesign});
 const calc=(list,sign)=>{
  const area=list.reduce((s,b)=>s+b.area,0);
  const d=list.reduce((s,b)=>s+b.area*(H/2+sign*b.y),0)/area;
  return {n:list.length,area:area*1e6,d:d*1000,minArea:1.4*B*(d+.013)/fy*1e6,
   ratio:1.4*B*(d+.013)/(fy*area),rho:area/(B*(d-.013))};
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
 const depth=H/2+.013+max(...bars.map(t=>abs(t.y)));
 const schedule=beamSchedule39(axis,detail39.colB);
 const sLimit=min(g.d/4000,8*min(...bars.map(t=>t.diameter)),24*m.tie.diameter,.30);
 const limitRatio=max(.25/B,.3*H/B,4*depth/clear,(schedule.last+16)/50,g.st/1000/sLimit);
 need(minimum.status==='OK'&&min(p.positive.design,p.negative.design)>=.5*p.maxDesign&&
  abs(schedule.length/1000-clear)<1e-8&&B<.9+1.5*H,'BEAM_BOUNDS');
 return {id:m.id,groups,Bmm:B*1000,Hmm:H*1000,minStrength:p.minDesign,maxStrength:p.maxDesign,
  minimumRatio:minimum.ratio,depthBound:depth*1000,clear:clear*1000,pitchLimit:sLimit*1000,
  limitRatio,areaRatio:max(...groups.map(t=>max(t.ratio,t.allTension.rho/.025))),
  cornersOnly:max(...groups.map(t=>t.corners.ratio))};
}

export function strength39(model){
 need(frameHash(model)===C39,'STRENGTH_SOURCE');
 const members=sectionMembers(model,'D16'),probe=sectionProbe(),check=createKdsSectionEvaluator();
 const routes={direct:totals(),sway:totals()},pending=new Set(),planes=new Map();
 const geometry=new Map(),beams=[];
 for(const m of members.values()){
  for(const axis of m.axes)geometry.set(m.id+'|'+axis,geometry39(m,axis));
  if(!m.column)beams.push(longitudinal(m,probe,geometry.get(m.id+'|'+m.axis)));
 }
 need(beams.length===21&&geometry.size===57,'LONGITUDINAL');
 for(const c of studyCases(model,true))for(const method of Object.keys(routes))
  pending.add([method,c.comboId,c.offset].join('/'));
 need(pending.size===200,'STRENGTH_CASES');

 function observe({source,divisions,extended,c,method,rows,a,state,sections,isBase}){
  const r=routes[method],lookup=new Map(),{comboId:combo,offset}=c;
  need(source===C39&&divisions===8&&extended&&pending.delete([method,combo,offset].join('/'))&&
   rows.length===39&&new Set(rows.map(t=>t.member)).size===39,'CONCURRENT_CASE');
  for(const row of rows){
   const id=row.member,m=members.get(id),s=sections.get(id),v=state.end.get(id),where={member:id,combo,offset};
   need(m&&s&&row.method===method&&row.combo===combo&&row.offset===offset,'CASE_MEMBER');
   const N=-v[0],T=-v[3],w=m.column?0:a.loads.udl.get(id);
   close(w*row.length-v[1],v[7]);close(-v[2],v[8]);close(T,v[9]);close(row.P,v[0]);close(T,row.T);
   const f={N,Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:T};
   const sec=probe(m,m.column?N:0);
   if(m.column)add(r.axialColumn,-N/m.axialLimit,where);
   for(const axis of m.axes){
    const g=geometry.get(id+'|'+axis);
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],null);
    const v=reserve39(g,{...t,clear:m.clear},m.column?-N:0,T);
    collect(r,m,v,g,t,where,f);
    lookup.set(id+'|'+axis,{cases:[{...t,g,proof:v,T,Ve:v.Ve,signedV:state.end.get(id)[axis==='Y'?2:1]}]});
   }
   sectionsAt(row,s,check,r,where,isBase);
  }
  transfer39(r.transfer,members,lookup,{combo,offset});
  const joints=rc34JointBounds(model,members,lookup);
  need(lookup.size===57&&joints.length===36,'PANEL_COUNT');
  for(const {node,axis,panel,relation,axialThresholdCases} of joints){
   const tag=node+'/'+axis,mark={node,axis,combo,offset,method};
   if(!planes.has(tag))planes.set(tag,{node,axis,shear:stats(),hierarchy:stats()});
   const ref=planes.get(tag),shear={...mark,demand:panel.envelope,capacity:panel.capacity,
    adjacent:panel.adjacent,allBars:panel.allForce},moment={...mark,column:relation.column,beam:relation.beam};
   close(panel.capacity,.75*sqrt(40)*.9**2*1000);
   close(panel.envelope,panel.allForce+panel.adjacent);
   for(const set of [r.panel,ref.shear])add(set,panel.ratio,shear);
   for(const set of [r.hierarchy,ref.hierarchy])add(set,relation.ratio,moment);
   r.axialTrigger+=axialThresholdCases;
  }
 }
 function finish(){
  need(!pending.size&&planes.size===36&&frameHash(model)===C39,'COVERAGE');
  const sets=Object.values(routes);
  for(const r of sets)need(r.dense.floors.every(x=>x.count===1200)&&r.sections.count>0&&r.atFaces.count===7800&&
    r.columnShear.count===3600&&r.beamShear.count===2100&&r.torsion.count===5700&&
    r.panel.count===3600&&r.hierarchy.count===3600&&r.sensitivity.count===3600&&
    r.column.ratio.count===3600&&r.beam.ratio.count===2100&&r.biaxialColumn.count===1800,'STRENGTH_COVERAGE');
  return {source:C39,routes,beams,planes:[...planes.values()],geometry:[...geometry.values()],creditedVcKN:0,
   combinedReserve:sets.some(r=>r.column.ratio.over+r.beam.ratio.over>0)?'NG':'CONDITIONAL',
   qualifiedShear:false,slabIncluded:false,...blocked37};
 }
 return {observe,finish};
}
