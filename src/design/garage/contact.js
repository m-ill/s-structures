import * as numeric from './numeric.js';
import {areaWeights} from './matArea.js';
import {areaProps} from './strips.js';

function column(o) {
  const a=(o.rotation??0)*Math.PI/180,c=numeric.cos(a),s=numeric.sin(a);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>
    [o.x+(i*c*o.b-j*s*o.h)/2,o.y+(i*s*o.b+j*c*o.h)/2]);
}

function footprint(mesh,{id,index}) {
  const item=mesh.items.get(id);
  if (item?.kind==='column') return column(item.o);
  if (item?.kind!=='wall') return;
  const w=item.edges.find(e=>e.kind==='wall'&&e.i===index);
  if (!w?.stripEnds)return;
  const [a,b]=w.stripEnds;
  const h=item.o.t/2,t=numeric.atan2(b[1]-a[1],b[0]-a[0]);
  const move=(p,m)=>[p[0]*1000-m*h*numeric.sin(t),p[1]*1000+m*h*numeric.cos(t)];
  return [move(a,-1),move(b,-1),move(b,1),move(a,1)];
}

export function loadFootprints(mesh,sources) {
  const map=new Map();
  for (const s of sources) {
    const p=footprint(mesh,s);
    if (p)map.set(mesh.nodes[s.index].id,p);
  }
  return map;
}

// One scalar spring per pile. Its work-conjugate DOF is the average plate
// displacement over the pile head. Coupling the springs independently at
// each Gauss point would spuriously add rotational stiffness.
function mean(grid,region,locate) {
  const {area,w}=areaWeights(grid,region,locate);
  if (!(area>1e-9)) return;
  const ids=[],n=[];
  let x=0,y=0;
  for(const [id,m] of w)if(Math.abs(m)>1e-14) {
    const v=m/area,node=grid.nodes[(id-2)/6];
    ids.push(id);n.push(v);
    x+=v*node.x;y+=v*node.y;
  }
  return {ids,n,x,y,area};
}
export function headAverage(grid,p,diameter,locate) {
  const region=Array.from({length:24},(_,i)=>{
    const t=i*Math.PI/12;
    return [p.x+diameter*numeric.cos(t)/2,p.y+diameter*numeric.sin(t)/2];
  });
  const r=mean(grid,region,locate);
  if (!r || Math.hypot(r.x-p.x/1000,r.y-p.y/1000)>1e-7||r.ids.length>64)
    throw Object.assign(new Error('말뚝 두부 지지영역·단면 중심 확인'),{mesh:true});
  return r;
}

export function loadedArea(grid,a,locate) {
  const poly=grid.faces?.get(a.id);
  if (!poly)return locate(grid,a,.00801);
  if (!grid.pads.has(a.id)) {
    const q=mean(grid,poly,locate);
    if (!q)throw Object.assign(new Error('매트와 기둥·벽체 접촉면 확인'),{mesh:true});
    const {area}=areaProps({polygon:poly});
    const used=q.area;
    if (Math.abs(area-used)>1e-6) grid.clipped++;
    grid.pads.set(a.id,{...q,dx:a.x/1000-q.x,dy:a.y/1000-q.y});
  }
  return grid.pads.get(a.id);
}
