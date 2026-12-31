import * as numeric from './numeric.js';
import {areaProps} from './strips.js';

const tol=1e-9;
const close=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b));
const rc=o=>o.material==='RC' && !/hold|conflict|unmarked|review/i.test(o.confidence)
  && !(o.flags??[]).some(f=>/step-check|opening-height|slope-section/.test(f))
  && !o.openings?.length && !o.erectWith;
const mid=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
function rectangle(a,b,w) {
  const t=numeric.atan2(b[1]-a[1],b[0]-a[0]);
  const offset=(p,s)=>[p[0]-s*w*numeric.sin(t)/2,p[1]+s*w*numeric.cos(t)/2];
  return [offset(a,-1),offset(b,-1),offset(b,1),offset(a,1)];
}
function footprint(e,o) {
  if (e.kind==='wall') {
    if (!e.stripEnds || !(o.t>0)) return;
    const [a,b]=e.stripEnds;
    return {ring:rectangle(a,b,o.t/1000),area:Math.hypot(b[0]-a[0],b[1]-a[1])*o.t/1000};
  }
  const t=(o.rotation??0)*Math.PI/180;
  const end=s=>[e.a[0]+s*o.b*numeric.cos(t)/2000,e.a[1]+s*o.b*numeric.sin(t)/2000];
  if (o.b>0 && o.h>0) return {ring:rectangle(end(-1),end(1),o.h/1000),area:o.b*o.h/1e6};
}
function region(kind,id,rings,bottom,top,trimmed) {
  const xs=rings[0].map(p=>p[0]),ys=rings[0].map(p=>p[1]);
  return {kind,id,rings,bottom,top,trimmed,
    left:Math.min(...xs),right:Math.max(...xs),low:Math.min(...ys),high:Math.max(...ys)};
}
const meets=(a,b)=>a.left<b.right-tol && b.left<a.right-tol && a.low<b.high-tol && b.low<a.high-tol;

// The horizontal owner is counted only over the loaded clear span. A slab
// with uncertain weight cannot justify taking an already trimmed beam in full.
function solids(level,items,panels,weight,skip) {
  const result=[];
  const openings=level.voids??[];
  let uncertain=false;
  for (const v of openings) {
    // A reference to an opening without a measured outline is insufficient
    // to establish the net concrete area at any support on that floor.
    const valid=ring=>Array.isArray(ring)&&ring.length>=3&&ring.every(p=>Number.isFinite(p?.[0])&&Number.isFinite(p?.[1]));
    if (!valid(v?.polygon)||v.holes?.some(h=>!valid(h))) {uncertain=true;continue;}
    result.push(region('void',v.id,areaProps(v).rings));
  }
  for (const s of level.slabs) {
    const p=panels.get(s.id);
    if (s.bearing==='ground'||p?.ground||s.role==='stair') continue;
    const {rings,area}=areaProps(s), d=p?.load.thickness;
    const top=(level.z+(s.offset??0))/1000;
    const ok=!uncertain && rc(s) && p?.level===level.id && d>0 && Number.isFinite(top) &&
      [s.t,s.thickness,s.depth].every(x=>x==null||close(x,d)) && !s.slope && s.role!=='ramp' &&
      [s.startOffset,s.endOffset].every(x=>x==null||x===(s.offset??0)) &&
      close(p.load.values.E,d*weight/1000) && close(p.area,area) && p.openArea<=tol;
    if (!ok) skip('slabs');
    result.push(region(ok?'slab':'uncertain',s.id,rings,top-d/1000,top));
  }
  for (const o of level.beams) {
    const item=items.get(o.id), {mass,line,faces,edges}=item;
    const z=edges[0]?.a[2], w=o.width/1000, d=o.depth/1000;
    if (!rc(o) || !mass || !faces || !(w>0&&d>0) ||
        !edges.every(e=>close(e.a[2],z)&&close(e.b[2],z)) ||
        (o.levelZones?.length && o.offset==null && o.startOffset==null) ||
        !close(mass.body,(faces[1]-faces[0])*line.L*w*d*weight) ||
        !(mass.deduction>=0 && mass.deduction<=mass.body+tol)) {
      skip('beams');continue;
    }
    const [a,b]=faces.map(t=>mid(line.a,line.b,t));
    result.push(region('beam',o.id,[rectangle(a,b,w)],z-d,z,mass.deduction>tol));
  }
  return result;
}

// Intersect one vertical prism with the UNION of the proven horizontal
// solids. Between every vertex and segment crossing, the order of all
// boundaries is fixed. Two Gauss stations integrate area and first moments
// exactly on each such strip, including concave rings and openings.
function intersect(base,neighbors) {
  const lines=[],cuts=new Set([base.left,base.right]);
  for (const s of [base,...neighbors]) for (const ring of s.rings) for (const [i,[x,y]] of ring.entries()) {
    const [u,v]=ring[(i+1)%ring.length];
    const a=Math.max(base.left,Math.min(x,u)),b=Math.min(base.right,Math.max(x,u));
    if (b-a<=tol) continue;
    const m=(v-y)/(u-x), at=t=>y+m*(t-x);
    cuts.add(a);cuts.add(b);
    for(const q of lines) {
      const lo=Math.max(a,q.a),hi=Math.min(b,q.b);
      if (hi-lo<=tol || q.m===m) continue;
      const t=lo+(q.at(lo)-at(lo))/(m-q.m);
      if (lo+tol<t && t<hi-tol) cuts.add(t);
    }
    lines.push({a,b,s,at,m});
  }
  const xs=[...cuts].sort((a,b)=>a-b);
  const beams=new Set(),slabs=new Set();
  let V=0,X=0,Y=0,Z=0;
  for (let j=1;j<xs.length;j++) {
    const w=(xs[j]-xs[j-1])/2,c=xs[j]-w;
    if (w<=tol) continue;
    const order=lines.filter(e=>e.a<c&&c<e.b).sort((a,b)=>a.at(c)-b.at(c));
    const inside=new Set();
    for (let i=1;i<order.length;i++) {
      const lo=order[i-1],hi=order[i];
      if (!inside.delete(lo.s)) inside.add(lo.s);
      if (!inside.has(base) || hi.at(c)-lo.at(c)<=tol) continue;
      const here=[...inside],hole=here.some(s=>s.kind==='void');
      const unknown=here.some(s=>s.kind==='uncertain');
      const solids=here.filter(s=>s.kind==='slab'?!hole:s.kind==='beam'&&!(s.trimmed&&unknown))
        .sort((a,b)=>a.bottom-b.bottom);
      let bottom=base.bottom,depth=0,first=0;
      for (const s of solids) {
        const b=Math.max(bottom,s.bottom), t=Math.min(base.top,s.top);
        if (t<=b+tol) continue;
        depth+=t-b;
        first+=(t-b)*(t+b)/2;
        bottom=t;
        (s.kind==='beam'?beams:slabs).add(s.id);
      }
      if (depth<=tol) continue;
      for (const x of [c-w/Math.sqrt(3),c+w/Math.sqrt(3)]) {
        const a=lo.at(x),b=hi.at(x),area=w*(b-a),v=area*depth;
        V+=v; X+=x*v; Y+=(a+b)/2*v; Z+=area*first;
      }
    }
  }
  if (V>tol) return {volume:V,centroid:[X/V,Y/V,Z/V],beams,slabs};
}

// Run after all clear-span beam masses and panel loads, before summing the
// ledger. The top pour owns the overlap. Footings and grade slabs stay on
// their separate load path. Coordinates are metres, forces kN, volumes m³.
export function deductOverlap(g,mesh) {
  const {items,nodes,ledger}=mesh;
  if (ledger.overlap) return ledger.overlap;
  const weight=g.material.weight,panels=new Map(mesh.panels.map(p=>[p.id,p]));
  const skipped={columns:0,walls:0,beams:0,slabs:0};
  const skip=k=>skipped[k]++;
  const out={columns:0,walls:0,total:0,volume:0,count:0,rows:[],skipped,holds:[]};
  const levels=new Map(g.layout.levels.map(l=>[l.id,solids(l,items,panels,weight,skip)]));
  for (const {kind,o,edges} of items.values()) {
    if (kind!=='wall' && kind!=='column') continue;
    const key=kind+'s';
    if (!rc(o)||o.holes?.length) {skip(key);continue;}
    const edits=[],beams=new Set(),slabs=new Set(),first=[0,0,0];
    let volume=0,mx=0,my=0;
    for (const e of edges) if (e.kind===kind) {
      const node=nodes[e.j],targets=levels.get(node.level),f=footprint(e,o);
      const H=e.b[2]-e.a[2],p=e.patches[0],q=p?.q.E;
      if (!f || !targets || !(H>0 && q>0) || !close(e.a[0],e.b[0]) || !close(e.a[1],e.b[1]) ||
          p.a!==0 || p.b!==1 || !close(q,weight*f.area*H)) {skip(key);continue;}
      const base=region('vertical',o.id,[f.ring],e.a[2],e.b[2]);
      const near=targets.filter(s=>meets(base,s) && (s.kind==='void'||s.kind==='uncertain'||
        (s.bottom<base.top-tol&&s.top>base.bottom+tol)));
      if (!near.some(s=>s.kind==='beam'||s.kind==='slab')) continue;
      const r=intersect(base,near);
      if (!r) continue;
      const force=r.volume*weight;
      if (force>q+tol || ![force,...r.centroid].every(Number.isFinite))
        throw new Error('수직재 자중 공제량 확인 · '+o.id);
      volume+=r.volume;
      r.centroid.forEach((v,j)=>first[j]+=v*r.volume);
      for (const id of r.beams) beams.add(id);
      for (const id of r.slabs) slabs.add(id);
      mx+=force*(r.centroid[1]-e.a[1]);
      my-=force*(r.centroid[0]-e.a[0]);
      edits.push({p,node,force});
    }
    if (!edits.length) continue;
    // The wall's end strips use tributary weights at their vertical axes.
    // Correct only the net eccentricity of the removed volume. Symmetric
    // coverage must not introduce opposing artificial local couples.
    const deducted=volume*weight;
    for (const {p,node,force} of edits) {
      p.q.E=Math.max(0,p.q.E-force);
      const E=node.loads.E??=[0,0,0,0,0,0];
      E[3]+=mx*force/deducted;
      E[4]+=my*force/deducted;
    }
    out[key]+=deducted;
    out.volume+=volume;
    out.rows.push({id:o.id,level:edits[0].node.level,kind,volume,deducted,centroid:first.map(v=>v/volume),
      beams:[...beams],slabs:[...slabs]});
  }
  out.count=out.rows.length;
  out.total=out.columns+out.walls;
  if (Object.values(skipped).some(Boolean))
    out.holds.push('PC·중공판·단차·개구 등 중복 근거 미확정 부분의 기존 자중 유지');
  ledger.columns-=out.columns;
  ledger.walls-=out.walls;
  ledger.overlap=out;
  return out;
}
