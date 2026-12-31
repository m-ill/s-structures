import {inside,distance} from './grid.js';
import {areaProps,project,xy} from './strips.js';
const each=(ring,f)=>ring.map((v,i)=>f(v,ring[(i+1)%ring.length],i));
const point=(a,b,t)=>a.map((v,i)=>v+t*(b[i]-v));
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=a=>a[0]**2+a[1]**2;
const check=(val,why)=>{if(!val) throw Object.assign(new Error(why),{mesh:true});};
const key=(a,b)=>a<b?a+'/'+b:b+'/'+a;

function rectangleNet(poly,h,append) {
  const steps=poly[0].map((_,i)=>[...new Set(poly.map(p=>p[i]))].sort((a,b)=>a-b));
  const sizes=[h,h];
  for (let k=0;k<4;k++) {
    for (const [i,s] of steps.entries()) for (let j=1;j<s.length;j++) {
      const d=s[j]-s[j-1],n=Math.ceil(d/sizes[i]);
      sizes[1-i]=Math.min(sizes[1-i],3.98*d/n);
    }
  }
  const [x,y]=steps.map((list,i)=>{
    const size=sizes[i];
    const row=[list[0]];
    for (const v of list.slice(1)) {
      const a=row.at(-1), n=Math.ceil((v-a)/size);
      check(n<=300,'매트 경계의 미소 단차 확인');
      for (let i=1;i<=n;i++) row.push(a+i*(v-a)/n);
    }
    return row;
  });
  check(x.length*y.length<30000,'매트 분할 개수 한도');
  for (let i=1;i<x.length;i++) for (let j=1;j<y.length;j++) {
    const a=[x[i-1],y[j-1]],b=[x[i],y[j]];
    if (inside(point(a,b,.5),poly)) append([a,[b[0],a[1]],b,[a[0],b[1]]]);
  }
}

// For skew boundaries use a Delaunay triangulation of the sampled perimeter
// and interior. Require every boundary edge explicitly before dividing each
// triangle into three compatible quadrilaterals. Do not fill across a notch.
function skewNet(poly,h,append) {
  const scale=2.25*h;
  const samples=each(poly,(a,b)=>{
    const n=Math.max(1,Math.round(distance(a,b)/scale));
    check(n<=256,'비정형 매트 경계 분할 한도');
    return Array.from({length:n},(_,j)=>point(a,b,j/n));
  }).flat();
  const border=samples.length;
  const bounds=poly[0].map((_,i)=>[Math.min(...poly.map(p=>p[i])),Math.max(...poly.map(p=>p[i]))]);
  const [[x0,x1],[y0,y1]]=bounds,L=Math.max(x1-x0,y1-y0);
  check(border<800 && (x1-x0)*(y1-y0)/(scale*scale)<2500,'비정형 매트 분할 개수 한도');
  for(let j=0;;j++) {
    const y=y0+(j+1)*scale*Math.sqrt(.75);
    if (y>=y1) break;
    for(let x=x0+(j%2?.5:1)*scale;x<x1;x+=scale)
      if (inside([x,y],poly)&&Math.min(...each(poly,(a,b)=>project(a,b,[x,y]).d))>=.6*scale) samples.push([x,y]);
  }
  const n=samples.length;
  check(n<=1250,'비정형 매트 해석점 한도');
  samples.push([x0-24*L,y0-16*L],[x0+24*L,y0-16*L],[x0,y0+24*L]);
  function tri(i,j,k) {
    const a=samples[i],u=sub(samples[j],a),v=sub(samples[k],a);
    const d=2*(u[0]*v[1]-u[1]*v[0]);
    if (Math.abs(d)<1e-10) return;
    const c=[(norm(u)*v[1]-norm(v)*u[1])/d,(norm(v)*u[0]-norm(u)*v[0])/d];
    return {ids:d>0?[i,j,k]:[j,i,k],x:a[0]+c[0],y:a[1]+c[1],r:norm(c)};
  }
  let cells=[tri(n,n+1,n+2)];
  for (let k=0;k<n;k++) {
    const [x,y]=samples[k],edges=new Map(),kept=[];
    for (const c of cells) {
      if ((x-c.x)**2+(y-c.y)**2>c.r*(1+1e-12)) {kept.push(c);continue;}
      each(c.ids,(i,j)=>{
        const id=key(i,j);
        if (edges.has(id)) edges.delete(id);else edges.set(id,[i,j]);
      });
    }
    for (const a of edges.values()) {
      const t=tri(...a,k);
      if (t) kept.push(t);
    }
    cells=kept;
  }
  const used=new Map();
  for(const {ids} of cells) {
    if (ids.some(i=>i>=n)) continue;
    const pts=ids.map(i=>samples[i]),center=[0,1].map(i=>pts.reduce((s,p)=>s+p[i],0)/3);
    if (!inside(center,poly)) continue;
    const mids=each(pts,(a,b)=>point(a,b,.5));
    each(ids,(i,j,k)=>{
      const id=key(i,j);
      used.set(id,(used.get(id)??0)+1);
      append([pts[k],mids[k],center,mids[(k+2)%3]]);
    });
  }
  for(let i=0;i<border;i++) check(used.get(key(i,(i+1)%border))===1,'매트 절곡부 분할 확인');
  check([...used.values()].filter(x=>x===1).length===border,'비정형 매트 경계 불연속');
}

export function matMesh(mat,h) {
  check(!mat.holes?.length && mat.polygon.length<300 && Number.isFinite(h)&&h>0,'매트 유효 분할·개구부 확인');
  const poly=mat.polygon.map(xy),cells=[],nodes=[],map=new Map();
  const node=([x,y])=>{
    const id=Math.round(x*1e8)+'/'+Math.round(y*1e8);
    if (!map.has(id)) {
      map.set(id,nodes.length);
      nodes.push({id,x,y,fixed:[true,true,false,false,false,true]});
    }
    return map.get(id);
  };
  let A=0,X=0,Y=0,aspect=1;
  const append=pts=>{
    check(cells.length<5000,'매트 요소 한도');
    const lens=each(pts,distance);
    aspect=Math.max(aspect,Math.max(...lens)/Math.min(...lens));
    const indices=pts.map(node);
    const center=pts[0].map((_,i)=>pts.reduce((t,p)=>t+p[i],0)/4);
    const ids=indices.flatMap(i=>[6*i+2,6*i+3,6*i+4]);
    const corners=indices.map(i=>nodes[i]);
    const weights=pts.map(()=>0);
    // Exact consistent nodal forces of a unit pressure for a bilinear cell.
    const d=1/Math.sqrt(3);
    for (const u of [-d,d]) for(const v of [-d,d]) {
      const e=[[-1,-1],[1,-1],[1,1],[-1,1]];
      const gradient=(i,j)=>pts.reduce((s,p,k)=>s+p[j]*e[k][i]*(1+e[k][1-i]*(i?u:v)),0)/4;
      const det=gradient(0,0)*gradient(1,1)-gradient(0,1)*gradient(1,0);
      check(det>0,'매트 요소 방향 확인');
      for (const [j,[a,b]] of e.entries()) weights[j]+=(1+u*a)*(1+v*b)*det/4;
    }
    for (const [j,w] of weights.entries()) {A+=w;X+=w*pts[j][0];Y+=w*pts[j][1];}
    cells.push({indexDofs:ids,corners,center,weights});
  };
  const orthogonal=each(poly,(a,b)=>a[0]===b[0]||a[1]===b[1]).every(Boolean);
  (orthogonal?rectangleNet:skewNet)(poly,h,append);
  const {area,X:x,Y:y}=areaProps(mat);
  const err=Math.max(Math.abs(area-A),Math.abs(X-x),Math.abs(Y-y));
  check(err<1e-7*Math.max(1,area),'매트 면적·도심 적분 확인');
  return {poly,cells,nodes,aspect,area,centroid:[x/area,y/area],error:err};
}
