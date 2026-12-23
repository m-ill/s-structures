import {memberForceFromRecovery} from '../memberForceField.js';
export function compareFrameRefinements(before,after,tolerance,{memberNorm=false}={}){
 // For explicitly requested frame studies, normalize the infinity norm of
 // each force component by its own scale on this member. A shift of a zero
 // crossing still contributes the full absolute difference. The pointwise
 // test remains the default. This is distinct from the 1.4 moment check.
 const deflectionTolerance=memberNorm?1e-6:1e-9;
 let largestForceChange=0,largestMomentChange=0,largestDeflectionChange=0;
 let maximumNormalizedChange=0,comparisons=0;
 const compare=(a,b,absolute,scale=0)=>{
  if(![a,b].every(Number.isFinite))throw Error('REFINEMENT_NONFINITE_RESPONSE');
  maximumNormalizedChange=Math.max(maximumNormalizedChange,Math.abs(a-b)/(absolute+tolerance*Math.max(Math.abs(a),Math.abs(b),scale)));comparisons++;
 };
 for(const [id,values] of Object.entries(before.disp||{})){
  if(!after.disp?.[id]||values.length!==6)throw Error('REFINEMENT_NODE_COVERAGE_REQUIRED');
  values.forEach((v,i)=>compare(v,after.disp[id][i],i<3?1e-9:1e-10));
 }
 for(const [id,row] of Object.entries(before.memberResults||{})){
  const next=after.memberResults?.[id];if(!next)throw Error('REFINEMENT_MEMBER_COVERAGE_REQUIRED');
  const positions=new Map();
  for(const r of [row,next])r.xs.forEach((x,i)=>positions.set(JSON.stringify([x,r.stationSides?.[i]??'point']),[x,r.stationSides?.[i]??'point']));
  if(positions.size>1200)throw Error('REFINEMENT_COMPARISON_WORK_LIMIT');
  const keys=['N','Vy','Vz','Tq','My','Mz'],componentScale={};
  if(memberNorm)for(const k of keys){
   const vectors=[row[k],next[k]];
   if(vectors.some((arr,i)=>!arr||arr.length!==[row,next][i].xs.length||!arr.every(Number.isFinite)))
    throw Error('REFINEMENT_NONFINITE_RESPONSE');
   componentScale[k]=Math.max(...vectors[0].map(Math.abs),...vectors[1].map(Math.abs));
  }
  for(const [x,side] of positions.values()){
   const a=memberForceFromRecovery(row.forceRecoveryInput,x,side),b=memberForceFromRecovery(next.forceRecoveryInput,x,side);
   for(const k of keys){
    const moment=['My','Mz','Tq'].includes(k),change=Math.abs(a[k]-b[k]);
    if(moment)largestMomentChange=Math.max(largestMomentChange,change);
    else largestForceChange=Math.max(largestForceChange,change);
    compare(a[k],b[k],moment?1e-7:1e-6,componentScale[k]);
   }
  }
 }
 for(const [id,response] of Object.entries(before.memberServiceResponses||{})){
  const next=after.memberServiceResponses?.[id];
  if(!next)throw Error('REFINEMENT_SERVICE_COVERAGE_REQUIRED');
  for(const boundary of ['chord','cantilever-start','cantilever-end'])for(const axis of ['v','w']){
   const a=response[boundary]?.[axis]?.maxAbs,b=next[boundary]?.[axis]?.maxAbs;
   compare(a,b,deflectionTolerance);
   largestDeflectionChange=Math.max(largestDeflectionChange,Math.abs(a-b));
  }
 }
 return {...(memberNorm?{forceNorm:'member-component-infinity',largestForceChange,largestMomentChange,largestDeflectionChange,deflectionTolerance}:{}),converged:maximumNormalizedChange<=1,maximumNormalizedChange,comparisons,tolerance,absoluteTolerances:{translation:1e-9,rotation:1e-10,force:1e-6,moment:1e-7},scope:'physical nodal response, union of recovered force stations and relative deflection extrema; independent method qualification separate'};
}
