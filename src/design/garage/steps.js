// Check vertical continuity independently of the algebraic rigid arm.
// Compare the intervals occupied by the members at each shared station.
// A third member may bridge two non-overlapping intervals.
export function levelGaps(nodes,edges,items) {
  const stations=nodes.map(()=>new Map()),found=[];
  for(const e of edges) {
    if(e.kind==='collector')continue;
    const o=items.get(e.owner).o;
    for(const [k,p] of [[e.i,e.a],[e.j,e.b]]) {
      const z=p[2]*1000,s=stations[k];
      const vertical=e.kind!=='beam';
      const top=vertical?Math.max(e.a[2],e.b[2])*1000:z;
      const bottom=vertical?Math.min(e.a[2],e.b[2])*1000:z-o.depth;
      const prev=s.get(e.owner);
      s.set(e.owner,{id:e.owner,top:Math.max(prev?.top??-Infinity,top),bottom:Math.min(prev?.bottom??Infinity,bottom)});
    }
  }
  for(const [i,group] of stations.entries()){
    const ordered=[...group.values()].sort((a,b)=>a.bottom-b.bottom);
    let prev=ordered[0];
    for(const row of ordered.slice(1)){
      const gap=row.bottom-prev.top;
      if(gap>1e-4){
        const node=nodes[i];
        found.push({node:node.id,level:node.level,x:node.x*1000,y:node.y*1000,
          low:prev.id,high:row.id,lowerTop:prev.top,upperBottom:row.bottom,gap});
        for (const key of group.keys())items.get(key).holds.push('접합면 높이 이격 · 강체 연결 가정 및 단차 보강 확인');
      }
      if(row.top>prev.top) prev=row;
    }
  }
  return found;
}
