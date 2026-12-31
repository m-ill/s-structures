import { xy } from './strips.js';

// Signed clipping retains re-entrant patches. A fan about the element centre
// can cross the loaded region. Its signed sub-triangles cancel on the exterior.
// Three points integrate bilinear N over affine cells. The same isoparametric
// map as the springs guarantees resultant force and both first moments on
// skew quadrilaterals. Never lump room loads at a single joint.
function clip(poly,a,b) {
  const side=p=>(b.x-a.x)*(p[1]-a.y)-(b.y-a.y)*(p[0]-a.x);
  const out=[];
  let u=poly.at(-1),p=side(u);
  for (const v of poly) {
    const q=side(v);
    if ((p>=0)!==(q>=0)) out.push(u.map((x,i)=>x+(v[i]-x)*p/(p-q)));
    if (q>=0) out.push(v);
    u=v;p=q;
  }
  return out;
}
const cross=(a,b,o)=>(a[0]-o[0])*(b[1]-o[1])-(b[0]-o[0])*(a[1]-o[1]);

export function areaWeights(grid,region,locate) {
  const poly=region.map(xy),xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const w=new Map();
  const dir=Math.sign(poly.reduce((a,p,i)=>a+cross(p,poly[(i+1)%poly.length],poly[0]),0));
  let area=0;
  for (const c of grid.cells) {
    if (c.x1<=x0||c.x0>=x1||c.y1<=y0||c.y0>=y1)continue;
    let points=poly;
    for (const [i,a] of c.corners.entries()) if(points.length)points=clip(points,a,c.corners[(i+1)%4]);
    for (const [j,a] of points.entries()) {
      const b=points[(j+1)%points.length],q=c.center;
      const A=dir*cross(a,b,q)/2;
      if (Math.abs(A)<1e-12)continue;
      area+=A;
      for (const p of [a,b,q]) {
        const [x,y]=p.map((v,i)=>(3*v+a[i]+b[i]+q[i])*1000/6);
        const {n,ids}=locate({cells:[c]},{x,y});
        for(const [i,id] of ids.entries())w.set(id,(w.get(id)??0)+n[i]*A/3);
      }
    }
  }
  return {w,area};
}
