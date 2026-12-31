import * as numeric from './numeric.js';
// Plan integration in m. Sweep parallel strips, intersect exterior AND holes,
// and split each loaded interval at the actual girder/wall centre lines.
// The resultant and its first moments are audited separately from the solver.
export const xy = p => [p[0]/1000,p[1]/1000];
const dist = (a,b) => Math.hypot(b[0]-a[0],b[1]-a[1]);
const unit = x => Math.min(1,Math.max(0,x));
const mid = (a,b) => (a+b)/2;
const cross = (a,b) => a[0]*b[1]-a[1]*b[0];
const pair = (p,f) => p.map((a,i)=>f(a,p[(i+1)%p.length]));
const sub = (a,b) => [a[0]-b[0],a[1]-b[1]];
const tol = 1e-7;

function moments(p) {
  const edges = pair(p,(a,b)=>[a,b,cross(a,b)]);
  const A = edges.reduce((v,[,,c])=>v+c/2,0);
  return [Math.abs(A),...[0,1].map(i=>edges.reduce((v,[a,b,c])=>v+(a[i]+b[i])*c/6,0)*Math.sign(A))];
}
export function areaProps(p) {
  const rings = [p.polygon,...p.holes||[]].map(r=>r.map(xy));
  const [first,...holes] = rings.map(moments);
  const [area,X,Y] = holes.reduce((a,v)=>a.map((x,i)=>x-v[i]),first);
  if (!(area>tol)) throw new Error('바닥 순면적 확인 · '+p.id);
  return {area,X,Y,rings};
}

export function project(a,b,p) {
  const [x,y] = sub(b,a);
  const t = unit(((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y));
  const q = [a[0]+t*x,a[1]+t*y];
  return {q,t,d:dist(q,p)};
}
function line(a,b,e) {
  const dy = b[1]-a[1];
  const t = y => (y-a[1])/dy;
  const x = y => a[0]+t(y)*(b[0]-a[0]);
  return {a,b,e,x,t,lo:Math.min(a[1],b[1]),hi:Math.max(a[1],b[1])};
}
// Divide at all changes of intersection order. This also handles diagonal
// members, re-entrant corners and a support crossing an opening.
function cuts(lines,lo,hi) {
  const ys = new Set([lo,hi]);
  for (let i=0;i<lines.length;i++) {
    const a = lines[i];
    ys.add(a.lo); ys.add(a.hi);
    for (let j=0;j<i;j++) {
      const b = lines[j], y=Math.max(a.lo,b.lo), z=Math.min(a.hi,b.hi);
      if (z-y<tol) continue;
      const u=a.x(y)-b.x(y), v=a.x(z)-b.x(z);
      if (u*v<0) ys.add(y+(z-y)*u/(u-v));
    }
  }
  return [...ys].filter(y=>y>=lo && y<=hi).sort((a,b)=>a-b);
}

const quadrature = [[.5,4/9],[(1-Math.sqrt(.6))/2,5/18],[(1+Math.sqrt(.6))/2,5/18]];
// A supported transverse path is optional for irregular RC panels. Require
// two real parallel lines and a continuous material strip through the load.
// No transfer across an intervening hole, joint or missing member.
function transverse(p,A,rings,near,emit) {
  const points=near.filter(e=>e.kind!=='columnSeat').map(e=>({...project(e.a,e.b,p),e}))
    .filter(v=>v.t>tol && v.t<1-tol && v.d>tol).sort((a,b)=>a.d-b.d);
  let best;
  for (const a of points) for (const b of points) {
    const L=a.d+b.d;
    if (L>=(best?.L??Infinity)||Math.abs(dist(a.q,b.q)-L)>1e-9) continue;
    const axis=sub(b.q,a.q).map(z=>z/L);
    const hit=rings.some(r=>pair(r,(i,j)=>{
      const h=sub(j,i),d=cross(axis,h);
      if (Math.abs(d)<tol) return false;
      const k=sub(i,a.q),t=cross(k,axis)/d,x=cross(k,h)/d;
      return t>=-tol && t<=1+tol && x>a.e.width/2000+tol && x<L-b.e.width/2000-tol;
    }).some(Boolean));
    if (!hit) best={a,b,L};
  }
  if (!best) return false;
  const {a,b,L}=best;
  // Preserve both first moments exactly, even at nearly parallel edges.
  const off=p.map((v,i)=>v-(a.q[i]*b.d+b.q[i]*a.d)/L);
  for (const v of [a,b]) emit(v.e,v.t,v.t,A*(1-v.d/L),0,L,off,'transverse',(a.e.width+b.e.width)/2);
  return true;
}

// A narrow band between openings may be entirely on a member parallel
// to the span. Cover it only if its *whole* width is over real members.
// Send its area to the actual beam lengths with first-moment offsets.
function seat(intervals,x1,x2,y,A,world,emit,a,b) {
  let x=x1;
  const list=[];
  for (const {lo,hi,v,e} of intervals) {
    if (hi<=x || Math.abs(v-y)>e.width/2000+tol) continue;
    if (lo>x+tol && !(a && x>=a.x(y)-a.e.width/2000-tol && lo<=a.x(y)+a.e.width/2000+tol)) continue;
    const z=hi<x2&&b&&hi>=b.x(y)-b.e.width/2000-tol&&x2<=b.x(y)+b.e.width/2000+tol?x2:Math.min(x2,hi),p=world(x,y),q=world(z,y);
    const u=project(e.a,e.b,p),w=project(e.a,e.b,q);
    list.push([e,Math.min(u.t,w.t),Math.max(u.t,w.t),A*(z-x)/(x2-x1),0,0,
      [0,1].map(i=>(p[i]+q[i]-u.q[i]-w.q[i])/2),'seated']);
    x=z;
    if (x>=x2) {for (const item of list) emit(...item);return true;}
  }
  return false;
}

// A square column cap or a wall interrupted by a column can receive the
// strip over its physical face. This is a finite support, not a beam.
function face(c,map,world) {
  const [x,y]=map(c.a);
  const theta=numeric.atan2(...world(1,0).reverse())-(c.roll||0)*Math.PI/180;
  const h=(Math.abs(numeric.cos(theta))*c.h+Math.abs(numeric.sin(theta))*c.bMm)/2000;
  const width=Math.abs(numeric.cos(theta))*c.bMm+Math.abs(numeric.sin(theta))*c.h;
  const e={...c,a:world(x,y-h),b:world(x,y+h),width};
  return line([x,y-h],[x,y+h],e);
}

function sweep(rings,near,angle,factor,emit,missing) {
  const c=numeric.cos(angle), s=numeric.sin(angle);
  const map = ([x,y]) => [x*c+y*s,y*c-x*s], world=(x,y)=>[x*c-y*s,y*c+x*s];
  const poly=rings.map(r=>r.map(map));
  const border=poly.flatMap(r=>pair(r,(a,b)=>line(a,b))).filter(l=>l.hi-l.lo>tol);
  const lo=Math.min(...border.map(l=>l.lo)), hi=Math.max(...border.map(l=>l.hi));
  const raw=near.filter(e=>e.kind!=='columnSeat').map(e=>line(map(e.a),map(e.b),e));
  const cols=near.filter(e=>e.kind==='columnSeat').map(e=>face(e,map,world));
  const intervals=raw.filter(l=>l.hi-l.lo<tol && l.e.width>0).map(({a,b,e})=>({
    lo:Math.min(a[0],b[0]),hi:Math.max(a[0],b[0]),v:a[1],e})).sort((a,b)=>a.lo-b.lo);
  const beams=raw
    .filter(l=>l.lo<hi && l.hi>lo && l.hi-l.lo>.35*dist(l.a,l.b));
  const ys=cuts([...border,...beams,...cols],lo,hi);
  for (const r of intervals) for (const z of [r.v-r.e.width/2000,r.v+r.e.width/2000]) if (z>lo&&z<hi) ys.push(z);
  ys.sort((a,b)=>a-b);
  for (let i=1;i<ys.length;i++) {
    const v=ys[i-1], w=ys[i], dy=w-v, y=mid(v,w);
    if (dy<=1e-11) continue;
    const active=l=>l.lo<=y && y<l.hi, order=(a,b)=>a.x(y)-b.x(y);
    const sides=border.filter(active).sort(order), grid=beams.filter(active).sort(order);
    if (sides.length%2) throw new Error('바닥 영역 경계 확인');
    for (let j=0;j<sides.length;j+=2) {
      const left=sides[j], right=sides[j+1], u=left.x(y), t=right.x(y);
      const axes=[];
      for (const l of grid) {
        const d=l.e.width/2000*dist(l.a,l.b)/(l.hi-l.lo)+.12, x=l.x(y);
        if (x<u-d || x>t+d) continue;
        const prev=axes.at(-1);
        if (prev && Math.abs(prev.x(y)-x)<.025) {
          if (prev.e.kind==='collector') axes[axes.length-1]=l;
        } else axes.push(l);
      }
      if (axes.length<2) {
        for (const l of cols.filter(active)) {
          const x=l.x(y),d=l.e.width/2000;
          if (x<u-d-tol||x>t+d+tol||axes.some(z=>Math.abs(z.x(y)-x)<d)) continue;
          axes.push(l);
        }
        axes.sort(order);
      }
      const count=Math.max(1,axes.length-1);
      for (let k=0;k<count;k++) {
        const a=axes[k], b=axes[k+1], loads = [[],[]];
        for (const [f,h] of quadrature) {
          const z=v+f*dy, x1=left.x(z), x2=right.x(z);
          const begin=k?Math.min(x2,Math.max(x1,a.x(z))):x1;
          const end=k+1<count?Math.max(x1,Math.min(x2,b.x(z))):x2;
          if (end<=begin) continue;
          const A=(end-begin)*dy*h*factor, x=mid(begin,end);
          if (intervals.length && seat(intervals,begin,end,z,A,world,emit,a,b)) continue;
          const span=b && b.x(z)-a.x(z);
          if (!b || span<tol || x<a.x(z)-tol || x>b.x(z)+tol) {
            missing(A,world(x,z),a?.e);
            continue;
          }
          const effective=l=>l.e.width*dist(l.a,l.b)/(l.hi-l.lo);
          const supportMm=(effective(a)+effective(b))/2;
          const fraction=unit((x-a.x(z))/span);
          loads[0].push([f,A*(1-fraction),span,supportMm]);
          loads[1].push([f,A*fraction,span,supportMm]);
        }
        // Use an equivalent trapezoid with the same total and first moment.
        // If that gives a negative ordinate, keep the quadrature forces.
        for (const [h,axis] of [a,b].entries()) {
          const group=loads[h], A=group.reduce((v,p)=>v+p[1],0);
          if (!axis || !(A>1e-14)) continue;
          const mean=group.reduce((v,p)=>v+p[0]*p[1],0)/A;
          const t0=unit(axis.t(v)),t1=unit(axis.t(w)),skew=(mean-.5)*6*Math.sign(t1-t0);
          const length=Math.max(...group.map(p=>p[2]));
          const mm=group[0][3];
          if (Math.abs(skew)<=1+tol) emit(axis.e,Math.min(t0,t1),Math.max(t0,t1),A,Math.min(1,Math.max(-1,skew)),length,[0,0],'span',mm);
          else for (const [f,B] of group) {
            const t=unit(axis.t(v+f*dy));
            emit(axis.e,t,t,B,0,length,[0,0],'span',mm);
          }
        }
      }
    }
  }
}

export function distributePanel(panel,supports,record) {
  const {area,X,Y,rings}=areaProps(panel), x=rings[0].map(p=>p[0]),y=rings[0].map(p=>p[1]);
  const xmin=Math.min(...x),xmax=Math.max(...x),ymin=Math.min(...y),ymax=Math.max(...y);
  const near=supports.filter(({a,b})=>Math.min(a[0],b[0])<=xmax+2 && Math.max(a[0],b[0])>=xmin-2 &&
    Math.min(a[1],b[1])<=ymax+2 && Math.max(a[1],b[1])>=ymin-2);
  let total=0, sx=0, sy=0, offsetArea=0, openArea=0, maxOffset=0, spanM=0;
  const paths=new Map(),dirs=[{},{}];
  let crossArea=0,crossSpanM=0,seated=0,direction=0;
  function emit(e,a,b,A,skew,span,offset=[0,0],mode='edge',supportMm=0) {
    if (mode==='transverse') crossSpanM=Math.max(crossSpanM,span);
    if (mode==='seated') seated+=A;
    if (mode==='span') {
      const v=dirs[direction];
      v.area=(v.area??0)+A;
      const clearM=span-supportMm/1000;
      if (clearM>(v.clearM??0)) Object.assign(v,{spanM:span,supportMm,clearM});
    }
    const t=mid(a,b)+skew*(b-a)/6;
    total+=A;
    sx+=A*(e.a[0]+(e.b[0]-e.a[0])*t+offset[0]);
    sy+=A*(e.a[1]+(e.b[1]-e.a[1])*t+offset[1]);
    const v=paths.get(e.owner)||{id:e.owner,area:0,spanM:0};
    v.area+=A;
    v.spanM=Math.max(v.spanM,span);
    spanM=Math.max(spanM,span);
    paths.set(e.owner,v);
    record(e,{a,b,area:A,skew,offset});
  }
  function missing(A,p) {
    // An edge strip without two opposing lines gets an explicit eccentric
    // transfer and a hold. Never spread it silently over the other spans.
    if (panel.crossSupport===true && transverse(p,A,rings,near,emit)) {
      crossArea+=A;
      return;
    }
    let best=null;
    for (const e of near) {
      if (e.kind==='columnSeat') continue;
      const r=project(e.a,e.b,p);
      if (!best||r.d<best.d) best={...r,e};
    }
    if (!best || best.d>(panel.edgeLimitM??2)) {
      openArea+=A; total+=A; sx+=A*p[0]; sy+=A*p[1];
      return;
    }
    maxOffset=Math.max(maxOffset,best.d);
    offsetArea+=A;
    emit(best.e,best.t,best.t,A,0,0,sub(p,best.q));
  }
  const angle=(panel.angle??(panel.span==='Y'?90:0))*Math.PI/180;
  const f=panel.span==='XY'?(panel.share??.5):1;
  if (f) sweep(rings,near,angle,f,emit,missing);
  direction=1;
  if (f<1) sweep(rings,near,angle+Math.PI/2,1-f,emit,missing);
  const error=Math.max(Math.abs(total-area),Math.abs(sx-X),Math.abs(sy-Y));
  if (!(error<1e-6*Math.max(1,area))) throw new Error('순면적·하중 도심 불일치 · '+panel.id+' · '+error);
  return {area,X,Y,spanM,dirs,seated,crossArea,crossSpanM,offsetArea,openArea,maxOffset,error,paths:[...paths.values()]};
}
