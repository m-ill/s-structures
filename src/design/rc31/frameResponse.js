// Compact physical records shared by the two analysis paths.
export function responseLevels(model,displacements){
 const levels=[];
 for(let k=1;k<=3;k++){
  const members=model.members.filter(m=>m.id.startsWith('C'+k));
  const points=members.map(({n1,n2})=>{
   const u=displacements[n1],v=displacements[n2];
   const h=model.nodes.find(n=>n.id===n2).z-model.nodes.find(n=>n.id===n1).z;
   if(u?.length!==6||v?.length!==6||!Array.from(u).every(Number.isFinite)||!Array.from(v).every(Number.isFinite)||!(h>0))throw Error('RC31_DRIFT_SOURCE');
   return {node:n2,dx:v[0]-u[0],dy:v[1]-u[1],height:h,ratio:Math.hypot(v[0]-u[0],v[1]-u[1])/h};
  });
  if(points.length!==6)throw Error('RC31_STOREY_COVERAGE');
  levels.push({level:k,...points.reduce((a,b)=>a.ratio>=b.ratio?a:b)});
 }
 return levels;
}

export function response(model,set){
 const displacements=set.disp,levels=responseLevels(model,displacements);
 const reactions=Object.entries(set.reactions).filter(([node])=>model.nodes.some(n=>n.id===node&&n.support==='fixed'))
  .map(([node,r])=>({node,...Object.fromEntries(['rx','ry','rz','rmx','rmy','rmz'].map(k=>[k,r[k]]))}));
 if(reactions.length!==6||reactions.some(r=>Object.entries(r).some(([k,v])=>k!=='node'&&!Number.isFinite(v))))throw Error('RC31_REACTIONS_INVALID');
 const forces=model.members.map(({id})=>{
  const result=set.memberResults[id];
  if(!result?.refinement?.cutEquilibriumVerified||!result.xs?.length)throw Error('RC31_FORCE_SOURCE '+id);
  const envelope={id};
  for(const k of ['N','Vy','Vz','Tq','My','Mz']){
   if(result[k].length!==result.xs.length||!result[k].every(Number.isFinite))throw Error('RC31_FORCE_VALUES');
   envelope[k]=result[k].reduce((a,b)=>Math.abs(a)>=Math.abs(b)?a:b);
  }
  if(set.method==='off')envelope.end=Array.from(result.structuralEnd);
  return envelope;
 });
 return {id:set.combo.id,levels,reactions,forces,...(set.method==='off'
  ?{displacements:Object.fromEntries(model.nodes.map(n=>[n.id,Array.from(displacements[n.id])]))}
  :{iterations:set.secondOrderTrace.iterations}),
  mesh:set.stiffnessProvenance.frameRefinement,profileHash:set.stiffnessProvenance.appliedProfileHash,
  maximumDrift:Math.max(...levels.map(l=>l.ratio)),vertical:reactions.reduce((s,r)=>s+r.rz,0)};
}
