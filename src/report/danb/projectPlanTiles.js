import {drawProjectView} from './projectPlanDrawing.js';

// The overview owns all geometry. Extra sheets only repeat complete objects
// in shared-edge windows. A cut beam is never shortened to fit a window.
function windows(values,maxBays) {
  const v=[...new Set(values)].sort((a,b)=>a-b),n=v.length-1;
  const count=Math.ceil(n/maxBays)||1,at=i=>v[Math.round(i*n/count)];
  return Array.from({length:count},(_,i)=>[at(i),at(i+1)]);
}
const range=(grid,[a,b])=>grid.get(a)+(a===b?'':'–'+grid.get(b));
export function enlargedPlans(v,overview,grid) {
  const none={groups:[],missing:overview.missing};
  if(overview.missing.length<20)return none;
  const nodes=[...v.members.flatMap(m=>[m.a,m.b]),...v.supports,...v.joints.map(j=>j.node)];
  const x=nodes.map(n=>n[v.x]),y=nodes.map(n=>n[v.y]);
  const strips=new Set(y).size<=2&&v.kind==='elevation';
  const X=windows(x,strips?4:6),Y=windows(y,8);
  // Sparse skew grids could otherwise produce quadratically many empty cuts.
  if(X.length*Y.length<2||X.length*Y.length>Math.min(80,overview.missing.length/5))return none;
  const shown=new Set(),details=[];
  for(const yRange of Y)for(const xRange of X) {
    const has=n=>n[v.x]>=xRange[0]&&n[v.x]<=xRange[1]&&n[v.y]>=yRange[0]&&n[v.y]<=yRange[1];
    const part={...v,members:v.members.filter(m=>has(m.a)&&has(m.b)),
      joints:v.joints.filter(j=>has(j.node)),supports:v.supports.filter(has),footings:v.footings.filter(f=>has(f.node))};
    if(!part.members.length&&!part.supports.length&&!part.joints.length)continue;
    const tile=drawProjectView(part,grid,strips?234:770);
    for(const ref of tile.shown)shown.add(ref);
    details.push({art:tile.art,label:range(grid[v.x],xRange)+' / '+range(grid[v.y],yRange)});
  }
  const missing=overview.missing.filter(t=>!shown.has(t.kind==='support'?t.r.node:t.r));
  const size=strips?3:1,groups=[];
  if(overview.missing.length-missing.length<details.length*5)return none;
  for(let i=0;i<details.length;i+=size)groups.push(details.slice(i,i+size));
  return {groups,missing};
}
