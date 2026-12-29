import {requiresOffsetAwareDesign} from '../../core/memberDesignGeometry.js';
import {memberAxes} from '../../core/memberAxes.js';
import {resolveSectionRecord,resolveMaterialRecord} from '../../materials/registry.js';
import {createKdsSectionEvaluator,kdsStressBlock} from '../rc/kdsStrength.js';
import {createAxialCapacityCurve} from '../rc/providedSection.js';
import {stirrupDistribution} from '../rc/stirrupDistribution.js';

export function requireJoint(ok,issue) {
 if(!ok)throw Error('RC34_SEISMIC_'+issue);
}
export const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
export const sum=(rows,fn)=>rows.reduce((n,v)=>n+fn(v),0);
export const largest=(rows,fn)=>rows.reduce((a,b)=>fn(b)>fn(a)?b:a);
const valid=x=>Number.isFinite(x)&&x>0;

// This calculation is limited to the centred, fully connected, prismatic
// synthetic pilot. It cannot infer slab reinforcement from the floor loads.
export function seismicMembers(model) {
 return sectionMembers(model,'D10');
}

// C38 and C39 store only the outer closed D22 and D16 pairs, respectively.
// Any credit for additional legs requires separate geometry and anchorage checks.
// Read the actual product, spacing and bars from the same analysis model.
export function sectionMembers(model,columnProduct){
 requireJoint(['D10','D16','D22'].includes(columnProduct),'COLUMN_PRODUCT');
 const {reinforcement,connections,profiles,splices}=model.designDetails;
 requireJoint(model.members.length===39&&model.nodes.length===24&&reinforcement.length===39&&
  connections.length===18&&profiles.length===1&&profiles[0].structuralSystem==='special-rc-frame'&&
  !model.shells?.length&&!splices?.length&&!model.links?.length,'FRAME_SCOPE');
 const joints=new Map(connections.map(j=>[j.nodeId,j])),result=new Map();
 for(const m of model.members) {
  const id=m.id,column=id.startsWith('C'),axis=id[1],node=k=>model.nodes.find(v=>v.id===k);
  const a=node(m.n1),b=node(m.n2),ax=memberAxes(a,b,m.localAxis);
  const field=column?2:axis==='X'?0:1;
  requireJoint(!result.has(id)&&m.type==='frame'&&!m.taper&&!requiresOffsetAwareDesign(m)&&
   m.releases?.i==='rigid'&&m.releases?.j==='rigid'&&m.localAxis?.roll===0&&
   near(ax.x[field],1)&&near(ax.y[column?0:2],1)&&(column||/^B[XY]/.test(id)),'AXES');
  const section=resolveSectionRecord(model,m.secId),d=reinforcement.find(v=>v.memberId===id);
  requireJoint(section?.shape==='RECT'&&d?.start===0&&d.end===1&&d.strengthStandard==='KDS-142020-2022'&&
   d.reinforcementForm==='single-deformed'&&d.stirrups?.legs===2&&!d.torsionDesignMode&&
   d.bars.length>=4&&d.bars.every(bar=>valid(bar.area)&&valid(bar.diameter)&&
    near(bar.area,bar.nominalArea)&&Number.isFinite(bar.y)&&Number.isFinite(bar.z)),'REINFORCEMENT_SCOPE');
  const B=section.params.B/1000,H=section.params.H/1000;
  const mat=id=>resolveMaterialRecord(model,id),fc=mat(m.matId)?.strength?.concrete?.fck;
  const fy=mat(d.barMaterialId)?.strength?.steel?.Fy,Es=mat(d.barMaterialId)?.elastic?.E;
  const fyt=mat(d.stirrupMaterialId)?.strength?.steel?.Fy;
  requireJoint([B,H,fc,fy,Es,fyt,d.stirrups.area,d.stirrups.spacing].every(valid)&&
   [36,40].includes(fc)&&fy===400&&Es===200000&&fyt===500&&
   (column&&columnProduct==='D22'?
    near(d.stirrups.diameter,.0222)&&near(d.stirrups.area,.0003871):
    column&&columnProduct==='D16'?
    near(d.stirrups.diameter,.0159)&&near(d.stirrups.area,.0001986):near(d.stirrups.area,.00007133))&&
   (!column||near(B,H)),'MATERIAL_SCOPE');
  const faces=[a,b].map((n,i)=>{
   if(column&&i===0&&n.support==='fixed')return 0;
   const j=joints.get(n.id);
   requireJoint(j?.memberIds?.includes(id)&&j.restraint==='rigid'&&j.concreteWeight==='normal'&&
    j.capacityBeamScope==='rectangular-no-slab-participation'&&j.jointDesignStandard==='KDS-142080-2021-special-frame'&&
    j.jointMaterialId===m.matId&&near(j.jointWidth,j.jointDepth),'CONNECTION_SCOPE');
   return (column?j.jointPanelHeight:j.jointWidth)/2;
  });
  const clear=ax.L-faces[0]-faces[1],distribution=stirrupDistribution(d,ax.L);
  requireJoint(valid(clear)&&distribution.status==='OK'&&distribution.positions?.length>1,'CLEAR_SPAN');
  const inside=distribution.positions.filter(x=>x>=faces[0]&&x<=ax.L-faces[1]);
  requireJoint(inside.length>=2,'HOOP_COUNT');
  const firstHoop=Math.max(inside[0]-faces[0],ax.L-faces[1]-inside.at(-1));
  const loads=model.loads.filter(v=>v.member===id);
  requireJoint(column?!loads.length:loads.length>0&&loads.every(v=>v.type==='udl'&&
   v.dir==='-z'&&valid(v.w)&&['D','L','S'].includes(v.case)&&!v.shape),'LOAD_SCOPE');
  result.set(id,{id,column,axis,nodes:[a.id,b.id],B,H,fc,fy,Es,fyt,clear,firstHoop,loads,
   cover:d.cover,bars:d.bars,tie:d.stirrups,axialLimit:B*H*fc*100,axes:column?['X','Y']:[axis]});
 }
 requireJoint([...result.values()].filter(v=>v.column).length===18&&joints.size===18,'COUNT');
 return result;
}

// KDS 14 20 80 §1.5 and §§4.4.4, 4.5.5. At the same factored axial force
// solve the two signs separately. Mpr uses phi=1 and tensile yield 1.25fy.
// The trial is rejected if a compression bar would need the raised yield.
export function sectionProbe() {
 const evaluate=createKdsSectionEvaluator(),beamCache=new Map();
 return (m,N)=>{
  const {id,B,H,bars,fc,fy,Es,column}=m;
  if(!column&&beamCache.has(id))return beamCache.get(id);
  const sec={B,H},mat={fc,fy,Es},law=kdsStressBlock(fc);
  const probable=createAxialCapacityCurve(sec,bars,{...mat,fy:1.25*fy},law,N,x=>x);
  const results={};
  for(const axis of m.axes) {
   const bendY=column&&axis==='Y',h=bendY?B:H;
   const values=[-1,1].map(sign=>{
    const direction=bendY?{My:sign,Mz:0}:{My:0,Mz:sign};
    const design=evaluate(sec,bars,mat,{N,...direction}),pr=probable(direction);
    requireJoint(design.status==='OK'&&valid(design.capacity)&&pr.ok&&valid(pr.capacity)&&
     pr.steel.length===bars.length&&pr.steel.every(s=>s.stress>=-fy-1e-8)&&
     Math.abs(pr.N-N)<=1e-5*Math.max(1,Math.abs(N)),'AXIAL_EQUILIBRIUM');
    const tension=bars.filter((_,i)=>pr.steel[i].strain>0);
    const area=sum(tension,b=>b.area);
    const d=sum(tension,b=>b.area*(h/2+sign*(bendY?-b.z:b.y)))/area;
    requireJoint(valid(d)&&d<h,'TENSION_CENTROID');
    return {sign,design:design.capacity,probable:pr.capacity,d,tensionBars:tension.length,
     tensionArea:area,neutralDepth:pr.c};
   });
   results[axis]={negative:values[0],positive:values[1],
    minDesign:Math.min(...values.map(v=>v.design)),maxDesign:Math.max(...values.map(v=>v.design)),
    sumMpr:sum(values,v=>v.probable),d:Math.min(...values.map(v=>v.d))};
  }
  if(!column)beamCache.set(id,results);
  return results;
 };
}
