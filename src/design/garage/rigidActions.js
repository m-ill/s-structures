// Condensed beam stubs share one master. Their raw end actions contain
// their own loading only. Walk from an elastic cut towards a physical end,
// carrying the joint force once. No reaction, nodal load or other member's
// force is added. Each source result (including each pour) stays separate.
export const physicalEnds=(e,result)=>e.recover?e.recover(result):result.ends[e.index];

function carry(stubs,anchor,forward){
  let prev=anchor;
  const out=[];
  for (const e of forward?stubs:stubs.slice().reverse()) {
    const neighbor=prev,cache=new WeakMap(),inside=forward?0:6,outside=6-inside;
    // The mesh splits a straight beam without changing its local axes.
    if (neighbor[forward?'j':'i']!==e.i || e.i!==e.j)
      throw new Error('강역 조각 연결 확인 · '+e.id);
    const recover=result=>{
      if (cache.has(result)) return cache.get(result);
      const pair=result.ends[e.index].slice(),near=physicalEnds(neighbor,result);
      const arm=forward?-e.len:e.len;
      for (let k=0;k<6;k++) {
        const change=pair[inside+k]+near[outside+k];
        pair[inside+k]=-near[outside+k];
        pair[outside+k]+=change;
        // Couple of the transported force, r cross F in the beam axes.
        if (k===1) pair[outside+5]+=arm*change;
        if (k===2) pair[outside+4]-=arm*change;
      }
      cache.set(result,pair);
      return pair;
    };
    prev={...e,recover};
    out.push(prev);
  }
  return forward?out:out.reverse();
}

// A common master does not tell us where an internal load enters. Resolve
// the jump only if every physical attachment locates it at the same cut.
function attachment(mesh,item,stubs) {
  const e=stubs[0],last=stubs.at(-1),n=mesh.nodes[e.i],contacts=[];
  const fixed=Array.isArray(n.fixed)?n.fixed.some(Boolean):n.fixed;
  if (fixed||Object.values(n.loads??{}).some(v=>v.some(Boolean))) contacts.push([n.x,n.y]);
  for (const v of mesh.edges??[]) {
    if ((v.i!==e.i&&v.j!==e.i)||item.edges.includes(v)) continue;
    if (v.i===e.i) contacts.push(v.a);
    if (v.j===e.i) contacts.push(v.b);
  }
  if (!contacts.length) return null;
  const [x,y]=e.a,dx=last.b[0]-x,dy=last.b[1]-y,L=Math.hypot(dx,dy);
  if (!(L>0)) return;
  const [a,b]=contacts[0]??[];
  const t=((a-x)*dx+(b-y)*dy)/(L*L);
  if (!(t>=-1e-8&&t<=1+1e-8)||!contacts.every(p=>p&&Math.hypot(p[0]-x-dx*t,p[1]-y-dy*t)<1e-7)) return;
  return e.t0+Math.min(1,Math.max(0,t))*(last.t1-e.t0);
}

function continuous(e,next,F){
  const cases=[F,...(F.history??[])];
  return cases.every(frame=>Object.values(frame.results).every(v=>{
    if (!v.ends[next.index]) return true;
    const a=physicalEnds(e,v),b=v.ends[next.index];
    for (let k=0;k<6;k++) if (Math.abs(a[k+6]+b[k])>1e-7*(1+Math.abs(b[k]))) return false;
    return true;
  }));
}

export function beamPath(mesh,item,F) {
  const raw=item.edges;
  if (!raw.some(e=>e.rigid)) return item;
  const edges=[],rigidZones=[];
  for(let i=0;i<raw.length;){
    if (!raw[i].rigid) { edges.push(raw[i++]);continue; }
    const start=i;
    while (raw[i]?.rigid) i++;
    const left=raw[start-1],right=raw[i],stubs=raw.slice(start,i);
    if (!left&&!right) throw new Error('보 전체 강역 · '+item.o.id);
    const zone={from:stubs[0].t0,to:stubs.at(-1).t1,node:stubs[0].i};
    rigidZones.push(zone);
    const a=left&&carry(stubs,left,true);
    // A zero resultant cannot rule out opposing transfers at distinct
    // contacts. Only assume continuity at an unattached intermediate cut.
    const contact=left&&right?attachment(mesh,item,stubs):undefined;
    if (!right||(a&&contact===null&&continuous(a.at(-1),right,F))){
      zone.kind=right?'through':'end-J';
      edges.push(...a);
      continue;
    }
    const b=carry(stubs,right,false);
    if (!left) {zone.kind='end-I';edges.push(...b);continue;}
    const cut=contact??undefined;
    if (cut===undefined) {
      // Bound the two single-sided continuations without summing them.
      // Mesh loads and reaction totals still use the original edge list.
      zone.kind='unresolved';
      const why='내부 강역의 전달 위치 불명확 · 양방향 단면력 별도 포락, 접합부 분담 확인';
      if (item.holds&&!item.holds.includes(why)) item.holds.push(why);
    } else {zone.kind='transfer';zone.cut=cut;}
    for (const [j,e] of stubs.entries()) {
      if (cut===undefined||e.t0<cut) edges.push({...a[j],origin:'I',until:cut});
      if (cut===undefined||e.t1>cut) edges.push({...b[j],origin:'J',from:cut});
    }
  }
  return {...item,edges,rigidZones};
}
