import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {evaluateProvidedKdsShear} from '../rc/kdsShear.js';
import {kdsTorsionThreshold} from '../rc/kdsTorsion.js';
import {seismicMembers,sectionProbe} from './rc34SeismicJointSection.js';
import {rc34JointBounds} from './rc34SeismicJoint.js';
import {frameHash} from './analysis.js';
import {seismicCages,jointShearTrial} from './rc34SeismicJointShear.js';
import {require35 as need} from './rc35Models.js';
import {physicalEnds} from './rc35Stories.js';
import {bracedMoments} from './rc35Limits.js';
import {columnMoments} from './rc35Frame.js';
import {segment,peakValues,scan35} from './rc35Intervals.js';
import {columnField,arrayMoment} from './rc35Fields.js';
import {endMoment} from './rc34EndMoment.js';

const {abs,max}=Math;
const axes=['My','Mz'];
const peak=(rows,get)=>rows.reduce((a,b)=>get(a)>=get(b)?a:b);
const values=(actions,axis)=>physicalEnds(actions,axis);
const valid=r=>Number.isFinite(r?.ratio)&&r.ratio>=0&&['OK','NG'].includes(r.status);

// Optional second pass. Retain every actual simultaneous section and each
// diagnostic scenario separately. The four artificial corner combinations
// below are stress tests, never actual forces or a proof of convexity.
export function stationChecks(model,frame,sections,geometry,details){
 const evaluate=createKdsSectionEvaluator(),members=seismicMembers(model),probe=sectionProbe();
 const cages=seismicCages(model,details,frameHash(model),members);
 const byAxis=new Map(geometry.map(g=>[g.memberId+g.axis,g]));
 function check(s,N,My,Mz){
  const r=evaluate(s.geometry,s.bars,s.mat,{N,My,Mz,signConvention:'solver-native'});
  need(valid(r),'POINT_CAPACITY');
  const b=r.rayRecovery;
  return {section:r.ratio,met:r.status==='OK'&&r.ratio<=1,
   momentCapacity:r.equilibrium?r.capacity:null,localSolutions:b?.verified??(r.equilibrium?1:0),
   recovered:b?.initiallyBalanced===false,
   lowerFound:b?.initiallyBalanced===true&&b.initialCapacity-r.capacity>1e-5};
 }
 function member(c,e,a,v,stories,method,lookup){
  const memberId=e.m.id,L=e.L,s=sections.get(memberId),m=members.get(memberId);
  const direct=method==='direct',action=(direct?a.direct:v).end.get(memberId);
  const first=a.first.end.get(memberId),N=e.col?-action[0]:0,T=-action[3];
  const w=e.col?0:a.loads.udl.get(memberId);
  need(abs(-action[1]+w*L-action[7])<1e-7&&abs(action[2]+action[8])<1e-7&&
   abs(action[3]+action[9])<1e-7&&abs(action[0]+N)<1e-7,'SECTION_FORCE');
  const field=e.col?columnField(e,action):null;
  const data=direct&&e.col?columnMoments(e,a.direct):null;
  const y=data?.My??values(action,'My'),z=data?.Mz??values(action,'Mz');
  const torsion=kdsTorsionThreshold({...s.geometry,N,T,fck:s.mat.fc,lambda:1});
  need(valid(torsion),'POINT_TORSION');
  const points=[],cuts=[];
  function point(x,type,meta={},smooth=false){
   const My=arrayMoment(y,x,L),Mz=arrayMoment(z,x,L)+w*x*(L-x)/2;
   const forces=smooth?field.at(x):{My,Mz};
   const r={type,x,N,My:forces.My,Mz:forces.Mz,Vy:-action[1]+w*x,Vz:-action[2],T,
    ...meta,...check(s,N,forces.My,forces.Mz)};
   points.push(r);
   return r;
  }
  for(const [i,axis]of axes.entries()){
   const q=scan35(L,values(first,axis),i?z:y,i?w:0);
   for(const {start,end,x,amount,before,after,zero}of q.zones){
    const r=point(x,'interval',{axis,start,end,amount,before,after,zero});
    need(abs(r[axis]-after)<1e-8,'COINCIDENT_MOMENT');
    cuts.push(r);
   }
  }
  let shearY,shearZ,pitch=0,local=null;
  const sec=probe(m,N),f={N,Vy:max(abs(action[1]),abs(action[7])),Vz:-action[2],Tq:T};
  const shearTrial=m.axes.map(axis=>{
   const result=jointShearTrial(m,axis,c.combo,f,sec[axis],cages?.get(memberId));
   lookup.set(memberId+'|'+axis,{cases:[result]});
   return result;
  });
  const plastic=max(...shearTrial.map(t=>t.perimeter.ratio));
  const candidate=shearTrial.every(t=>Number.isFinite(t.ratio))?max(...shearTrial.map(t=>t.ratio)):null;
  if(!e.col){
   for(const {t}of peakValues(segment(z[0],z[1],L,w)))point(t*L,'beam');
   const forces=points.map(p=>({...p,side:p.x===L?'left':'right',signConvention:'solver-native'}));
   const checks=evaluateProvidedKdsShear(model,e.m,s.details,forces,undefined,{clearLength:m.clear});
   const [sy,sz]=['rc-shear-y','rc-shear-z'].map(k=>checks[k]);
   need(valid(sy)&&valid(sz)&&m.clear>4*m.H,'POINT_BEAM_SHEAR');
   shearY=sy.ratio;shearZ=sz.ratio;
  }else{
   // Eight mesh lines for direct P-Delta, straight line for the prescribed
   // end increments. The interior extrema below are an independent local
   // solution with the respective ends, not the FE field used by scan35.
   for(let i=0;i<z.length;i++)point(L*i/(z.length-1),'mesh');
   const extrema=field.peaks.filter(p=>p.interior);
   for(const p of extrema)point(p.x,'local',{axis:p.axis,gain:p.gain},true);
   const shear=shearTrial;
   const [sy,sz]=shear.map(t=>t.analysis/t.perimeter.capacity);
   shearY=sy;shearZ=sz;
   pitch=max(...shear.map(t=>t.perimeter.spacingRatio));
   const weight=e.properties.A*L*24*c.combo.factors.D;
   const plus=-N+weight/2,minus=-N-weight/2;
   need(minus>0,'COLUMN_WEIGHT');
   // Sensitivity to half of the member self-weight lumped at each node.
   // Do not mix these axial forces into either equilibrium solution.
   const weightEnds=[plus,minus].map((Pu,i)=>({Pu,...check(s,-Pu,y.at(-i),z.at(-i))}));
   const magnified=axes.map(axis=>{
    const g=byAxis.get(memberId+axis);
    const k=stories.find(r=>r.story===g.story&&r.direction===g.direction);
    const row=k.columns.find(x=>x.memberId===memberId);
    // Braced check uses the actual first-order load. The local sway
    // sensitivity uses the transferred Pu and the transferred end moments.
    const b=direct?row.braced:bracedMoments(g,-N,values(action,axis),row.braced.sustained);
    need(b.delta!==null&&Number.isFinite(b.Mc),'LOCAL_LIMIT');
    const raw=max(...row.first.map(abs));
    return {axis,M2:b.M2,raw,Mc:b.Mc,minimum:b.minimum,Cm:b.Cm,
     minimumGoverns:b.minimumGoverns,delta:b.delta,over:endMoment(raw,b.Mc,1.4).exceeds};
   });
   const [cy,cz]=magnified.map(p=>p.Mc);
   const axial=direct?-first[0]:N;
   const corner=[-cy,cy].flatMap(My=>[-cz,cz].map(Mz=>({N:axial,My,Mz,...check(s,axial,My,Mz)})));
   const box=peak(corner,p=>p.section);
   local={weightEnds,magnified,box,extrema,fieldWave:field.wave,
    boxMet:corner.every(p=>p.met),weightMet:weightEnds.every(p=>p.met)};
  }
  need([shearY,shearZ,pitch].every(Number.isFinite),'POINT_SHEAR');
  const shear=max(shearY,shearZ,pitch);
  const governing=peak(points,p=>p.section);
  const shared=shear<=1&&torsion.status==='OK'&&torsion.ratio<=1;
  return {memberId,method,column:e.col,pointCount:points.length,governing,cuts,
   shearY,shearZ,pitch,torsion:torsion.ratio,plastic,candidate,local,commonMet:shared,
   met:shared&&points.every(r=>r.met)};
 }
 return (c,a,v,stories,method)=>{
  need(['direct','sway'].includes(method),'SECTION_METHOD');
  const lookup=new Map(),rows=frame.elements.map(e=>member(c,e,a,v,stories,method,lookup));
  const joints=rc34JointBounds(model,members,lookup).map(r=>({node:r.node,axis:r.axis,
   relation:r.relation.ratio,panel:r.panel.ratio,ratio:r.ratio,applicable:r.relation.applicable}));
  need(rows.length===39&&joints.length===36&&lookup.size===57,'SECTION_COUNT');
  return {rows,joints};
 };
}
