import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {evaluateProvidedKdsShear} from '../rc/kdsShear.js';
import {kdsTorsionThreshold} from '../rc/kdsTorsion.js';
import {physicalEnds} from './rc35Stories.js';
import {peakValues,segment} from './rc35Intervals.js';
import {require35 as need} from './rc35Models.js';

function sectionRatio(check,s,demand){
 const o=check(s.geometry,s.bars,s.mat,demand);
 need(Number.isFinite(o.ratio)&&['NG','OK'].includes(o.status),'STRENGTH_RESULT');
 return {ratio:o.ratio,met:o.status==='OK'};
}

export function strengthChecks(model,sections){
 const evaluate=createKdsSectionEvaluator();
 const depth=sections.get('C100').geometry.B;
 need([...sections].every(([id,s])=>!id.startsWith('C')||
  (s.geometry.B===depth&&s.geometry.H===depth)),'COMMON_COLUMN_WIDTH');
 return (frame,analysis,transfer,stories)=>{
  const columns=[],beams=[];
  for(const e of frame.elements){
   const memberId=e.m.id,s=sections.get(memberId),a=transfer.end.get(memberId);
   const N=-a[0],T=-a[3],y=physicalEnds(a,'My'),z=physicalEnds(a,'Mz');
   const common={N,T,signConvention:'solver-native'};
   if(e.col){
    // At each physical end preserve the simultaneous axial load and both
    // signed moments. These two sections do not bound the entire column.
    const ends=y.map((My,i)=>sectionRatio(evaluate,s,{...common,My,Mz:z[i]}));
    const axialChange=transfer.change.get(memberId)[0];
    const row={memberId,Pu:-N,axialChange,i:ends[0].ratio,j:ends[1].ratio,met:ends.every(x=>x.met)};
    columns.push(row);
    continue;
   }
   const w=analysis.loads.udl.get(memberId),L=e.L;
   need(Math.max(...y.map(Math.abs),Math.abs(N),Math.abs(a[2]),Math.abs(a[8]))<1e-7,'IN_PLANE_BEAM');
   const demands=peakValues(segment(z[0],z[1],L,w)).map(({t,value})=>({
    ...common,N:0,My:y[0]*(1-t)+y[1]*t,Mz:value,x:t*L,side:t===1?'left':'right',
    Vy:-a[1]+w*t*L,Vz:-a[2]}));
   need(Math.abs(demands.at(-1).Vy-a[7])<1e-7,'BEAM_ACTION');
   const checked=demands.map(d=>({...sectionRatio(evaluate,s,d),x:d.x,Mz:d.Mz}));
   const max=checked.reduce((a,b)=>a.ratio>=b.ratio?a:b);
   const clearLength=L-depth;
   const shear=evaluateProvidedKdsShear(model,e.m,s.details,demands,undefined,{clearLength});
   const sy=shear['rc-shear-y'],sz=shear['rc-shear-z'];
   const torsion=kdsTorsionThreshold({...s.geometry,N:0,T,fck:s.mat.fc,lambda:1});
   need([sy,sz,torsion].every(r=>Number.isFinite(r?.ratio)),'BEAM_RESISTANCE');
   const ok=[sy,sz,torsion].every(r=>r?.status==='OK'&&Number.isFinite(r.ratio)&&r.ratio<=1);
   const d=transfer.change.get(memberId);
   beams.push({memberId,first:physicalEnds(analysis.first.end.get(memberId),'Mz'),
    moments:z,change:physicalEnds(d,'Mz'),shear:[-a[1],a[7]],T,twistChange:-d[3],
    clearLength,positions:checked.length,section:max.ratio,x:max.x,Mz:max.Mz,
    shearY:sy.ratio,shearZ:sz.ratio,torsion:torsion.ratio,
    met:ok&&checked.every(r=>r.met)&&clearLength>4*s.geometry.H});
  }
  need(columns.length===18&&beams.length===21&&stories.length===6,'STRENGTH_COUNT');
  return {columns,beams};
 };
}
