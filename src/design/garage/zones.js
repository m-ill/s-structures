// Collapse the part of two *intersecting* lines wholly inside a common
// joint. Keep the original physical coordinates and gravity patches. Never
// conflate different supports, opposite member ends or an erection hinge.
export function mergeJoints(nodes,edges,items,root,masters,arms) {
  const groups=new Map();
  const get=i=>{
    const k=root(i);
    if (!groups.has(k)) groups.set(k,{indices:[],ends:new Set(),rank:0,held:false});
    return groups.get(k);
  };
  for (const [i,n] of nodes.entries()) {
    const p=get(i); p.indices.push(i); if(n.fixed) p.held=true;
  }
  const pool=[];
  for (const e of edges) {
    const a=get(e.i),b=get(e.j);
    if (e.kind==='column') {a.rank=b.rank=3;a.held=b.held=true;}
    if (e.kind==='wall') {
      a.rank=Math.max(2,a.rank);b.rank=Math.max(2,b.rank);
      continue;
    }
    if (e.kind==='beam') {
      if (e.t0===0) a.ends.add(e.owner);
      if (e.t1===1) b.ends.add(e.owner);
      if (e.early?.release?.length||e.section?.release?.length) {
        if (e.t0===0) a.held=true;
        if (e.t1===1) b.held=true;
      }
      if (items.get(e.owner).o.material==='PC') continue;
    }
    if (!['beam','collector'].includes(e.kind)) continue;
    const L=1000*Math.hypot(e.a[0]-e.b[0],e.a[1]-e.b[1]);
    if (L<=e.width/2) pool.push({L,e});
  }
  const d=(i,j)=>1000*Math.hypot(nodes[i].x-nodes[j].x,nodes[i].y-nodes[j].y);
  for (const {e} of pool.sort((a,b)=>a.L-b.L)) {
    let i=root(e.i),j=root(e.j);
    if (i===j) continue;
    if (get(i).held || (!get(j).held&&get(i).rank>get(j).rank)) [i,j]=[j,i];
    const from=get(i),to=get(j);
    if (from.held || [...from.ends].some(id=>to.ends.has(id))) continue;
    if (from.indices.some(n=>to.indices.some(k=>d(n,k)>e.width/2+1e-4))) continue;
    masters.set(i,j);
    to.indices.push(...from.indices);
    for (const id of from.ends) to.ends.add(id);
    to.rank=Math.max(from.rank,to.rank);
    arms.push({level:nodes[j].level,member:e.owner,to:nodes[j].id,mm:d(i,j),joint:true});
  }
}
