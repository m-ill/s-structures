// Construct an optional small Cartesian product around the iterated layout.
// Only take values already allowed after the original locks. There is no
// widening of cover, bar choices or section limits, and no change to seed.
export function neighborhood(groups,specs,maxTrials,maxGeometries) {
  const ordered=groups.map(g=>{
    const s=specs[g.members[0]];
    const lists={};
    for(const k of g.keys) {
      const distance=v=>k==='sectionId'?Math.abs(g.shapes.get(v).area-s.area):Math.abs(v-s[k]);
      // Exact match wins if two sections have the same area.
      lists[k]=[...g.catalog[k]].sort((a,b)=>
        Number(b===s[k])-Number(a===s[k])||distance(a)-distance(b));
    }
    return lists;
  });
  const subset=groups.map((g,i)=>({...g,count:1,catalog:Object.fromEntries(
    g.keys.map(k=>[k,[ordered[i][k][0]]]))}));
  for(const g of subset)if(g.symmetric)g.catalog.bottom=g.catalog.top.slice();
  let total=1,geometries=1;
  // Spread the first changes across groups and both geometry and steel.
  // Keep every combination of the retained choices, not a diagonal sample.
  for(let round=1;total<maxTrials;round++) {
    let grew=false;
    for(const key of ['sectionId','h','bottom','b','top','spacing','diameter','side','tie','cover']){
      for(const [i,g] of subset.entries()) {
        const list=ordered[i][key];
        if(!list||round>=list.length||g.catalog[key].length!==round||
          (g.symmetric&&key==='bottom'))continue;
        const next=total/round*(round+1);
        const shapes=['sectionId','b','h'].includes(key)?geometries/round*(round+1):geometries;
        if(next>maxTrials||shapes>maxGeometries)continue;
        g.catalog[key].push(list[round]);
        if(g.symmetric&&key==='top')g.catalog.bottom=[...g.catalog.top];
        g.count=g.count/round*(round+1);
        total=next;geometries=shapes;grew=true;
      }
    }
    if(!grew)break;
  }
  return subset;
}
