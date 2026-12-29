// node tools/elastic/rc40-contacts.mjs. C40 surveyed-seat schedule only.
import assert from 'node:assert/strict';
import {cage,cage40} from './rc40-cage.mjs';
import {elevations40} from './rc40-layout.mjs';
const {abs,max,min,hypot,sqrt,atan2,sin,cos,ceil}=Math;
const eps=1e-7,D=15.9,G=80/3,jig=2*sqrt(2);
const add=(a,b,t=1)=>a.map((v,i)=>v+t*b[i]),sub=(a,b)=>add(a,b,-1),dot=(a,b)=>a[1]*b[1]+a[2]*b[2];
const n=a=>hypot(a[1],a[2]),cross=(a,b)=>a[1]*b[2]-a[2]*b[1],unit=a=>a.map(v=>v/n(a));
const perp=a=>[0,-a[2],a[1]];
const line=p=>p.kind==='line';
function parameter(p,x){
 if(line(p))return dot(sub(x,p.start),p.startTangent);
 const d=sub(x,p.center);
 return atan2(dot(d,p.v),dot(d,p.u))*p.length/p.sweep;
}
function at(p,u){
 if(line(p))return add(p.start,p.startTangent,u);
 const t=p.sweep*u/p.length;
 return add(add(p.center,p.u,p.radius*cos(t)),p.v,p.radius*sin(t));
}
function dist(p,x){
 const d=parameter(p,x);
 if(d>=0&&d<=p.length)return line(p)?abs(cross(sub(x,p.start),p.startTangent)):abs(n(sub(x,p.center))-p.radius);
 return min(n(sub(x,p.start)),n(sub(x,p.end)));
}
// Intersect finite projections, including tangencies and both endpoints
// of a collinear overlap. Path vectors are [elevation,x,y] in mm.
function hits(a,b){
 if(line(b)&&!line(a))return hits(b,a);
 const yes=x=>dist(a,x)<eps&&dist(b,x)<eps;
 const roots=[];
 if(line(a)&&line(b)){
  const g=cross(a.startTangent,b.startTangent);
  if(abs(g)>eps)roots.push(at(a,cross(sub(b.start,a.start),b.startTangent)/g));
  else roots.push(a.start,a.end,b.start,b.end);
 }else if(line(a)){
  const t=parameter(a,b.center),s=n(sub(at(a,t),b.center)),u=b.radius**2-s*s;
  if(u>=-eps)for(const k of [-1,1])roots.push(at(a,t+k*sqrt(max(0,u))));
 }else {
  const v=sub(b.center,a.center),d=n(v);
  assert(d>eps);
  const s=(a.radius**2-b.radius**2+d*d)/(2*d),h=a.radius**2-s*s;
  if(h>=-eps)for(const k of [-1,1])roots.push(add(add(a.center,unit(v),s),perp(unit(v)),k*sqrt(max(0,h))));
 }
 return roots.filter(yes);
}
function path(p){
 let s=0;
 assert(p.diameter===D&&p.primitives.length===5);
 for(const q of p.primitives)assert(q.start[0]===p.plane&&q.end[0]===p.plane&&
  (line(q)||(!q.u[0]&&!q.v[0]&&q.center[0]===p.plane&&abs(q.sweep)<Math.PI)));
 return p.primitives.map(c=>{const start=s;s+=c.length;return {...c,s:start}});
}
function intersections(A,B){
 const roots=[];
 for(const a of A)for(const b of B)for(const x of hits(a,b))
  if(!roots.some(k=>n(sub(k.x,x))<1e-5))
   roots.push({x,u:a.s+parameter(a,x),v:b.s+parameter(b,x)});
 return roots;
}

// Distance to an entire opposing path is 1-Lipschitz in arc length. Each
// sample covers half a cell either way. Include +/-1 per horizontal axis
// on each cage piece. The two planes MUST remain one diameter apart.
function screen(A,B,dz){
 const bands=[];
 let clear=Infinity;
 for(const a of A){
  const steps=ceil(a.length/.25),d=a.length/steps;
  for(let i=0;i<=steps;i++){
   const x=at(a,i*d),s=a.s+i*d;
   const r=min(...B.map(b=>dist(b,x)));
   const low=hypot(dz,r)-D-jig-d/2;
   clear=min(clear,low);
   if(low>G+eps)continue;
   const lo=max(a.s,s-d/2),hi=min(a.s+a.length,s+d/2);
   if(!bands.length||bands.at(-1)[1]<lo-eps)bands.push([lo,hi]);
   else bands.at(-1)[1]=hi;
  }
 }
 return {bands,clear};
}
const outside=([a,b])=>[Math.floor(a*100)/100,ceil(b*100)/100];
const inside=([a,b],s)=>s>=a-eps&&s<=b+eps;
function phase(control){
 const pieces=cage(undefined,control.reverse),paths=pieces.map(path),locations=[];
 assert.equal(pieces.length,10);
 pieces.forEach((p,i)=>assert(p.axis===(i<5?'X':'Y')&&p.plane===(i<5?-D/2:D/2)));
 let same=Infinity,pairs=0,checks=0;
 for(let i=0;i<10;i++)for(let j=i+1;j<10;j++){
  const A=paths[i],B=paths[j],dz=pieces[j].plane-pieces[i].plane;
  const q=screen(A,B,dz);
  checks++;
  if(dz===0){
   assert(q.clear>G);same=min(same,q.clear);continue;
  }
  assert(dz===D);
  const u=q.bands,v=screen(B,A,D).bands,roots=intersections(A,B);
  const knot=control.knots.find(k=>k.pair[0]===i&&k.pair[1]===j);
  assert.equal(!!roots.length,!!knot);
  if(knot)pairs++;
  assert.equal(u.length,v.length);
  const used=new Set();
  for(const band of u){
   const matched=roots.filter(t=>inside(band,t.u));
   assert(matched.length===1||matched.length===2);
   const other=v.find(r=>inside(r,matched[0].v));
   assert(other&&!used.has(other)&&matched.every(t=>inside(other,t.v)));
   used.add(other);
   const [x,y]=matched.map(t=>t.x);
   const listed=matched.some(t=>n(sub(t.x,[0,...knot.point]))<eps);
   if(y){
    // Both roots must be the endpoints of one continuous straight seat.
    const center=add(x,sub(y,x),.5);
    assert(listed&&abs(n(sub(x,y))-96.5)<eps);
    for(const run of [A,B])assert(run.some(t=>line(t)&&
     [x,y,center].every(w=>dist(t,w)<eps)));
   }
   const outer=[pieces[i],pieces[j]].filter(p=>p.role==='hoop').length;
   const type=y?'line':!listed?'tail-stem':['stem','tangent','corner'][outer];
   if(!listed)assert([A,B].some(t=>min(dist(t[0],x),dist(t[4],x))<eps)&&
     [A,B].some(t=>dist(t[2],x)<eps));
   locations.push({pair:[i,j],type,listed,point:x.slice(1),to:y?.slice(1),
    alongX:outside(band),alongY:outside(other)});
  }
  assert(roots.every(t=>u.some(b=>inside(b,t.u))));
 }
 const lines=locations.filter(r=>r.to).length,extra=locations.filter(r=>!r.listed).length;
 assert.deepEqual([checks,pairs,locations.length,lines,extra],[45,17,25,2,8]);
 const count=k=>locations.filter(r=>r.type===k).length;
 assert.deepEqual([count('corner'),count('tangent'),count('stem')],[4,2,9]);
 const maxBand=+max(...locations.flatMap(p=>[p.alongX,p.alongY].map(([a,b])=>b-a))).toFixed(2);
 return {reverse:control.reverse,pairs,lines,extra,sameLayerLower:same,maxBand,locations};
}

// Local counterexamples for independently varied shop dimensions.
function adverse(){
 const p=cage(),tail=p[7].primitives[4],arc=p[6].primitives[3];
 const gap=e=>dist(arc,add(add(tail.end,tail.endTangent,e),[0,-2,-2]))-D;
 assert(gap(0)>G&&gap(1)<G);
 // At the 135 degree side a 1 mm normal shift of the opposite stem
 // splits the nominal tangent or opens a gap. Recheck closure as built.
 const stem=p[9].primitives[2],hook=p[2].primitives[3];
 const contacts=[-1,0,1].map(t=>{
  const move=x=>add(x,[0,t,0]);
  const a=hits(hook,{...stem,start:move(stem.start),end:move(stem.end)});
  return a.filter((x,i)=>!a.slice(0,i).some(y=>n(sub(x,y))<1e-5)).length;
 });
 assert.deepEqual(contacts,[2,1,0]);
 return {tipGap:gap(0),extraLength1Gap:gap(1),contacts,verticalError1Overlap:2};
}

export function contacts40(){
 const phases=cage40().phases.map(phase),{rows}=elevations40();
 const stations=phases.map(p=>rows.filter(v=>v.reverse===p.reverse).length*6);
 assert.deepEqual(stations,[390,390]);
 const total=k=>phases.reduce((s,p,i)=>s+stations[i]*k(p),0);
 return {phases,stations,points:total(p=>p.locations.length-p.lines),
  lines:total(p=>p.lines),extra:total(p=>p.extra),clearanceOutsideBands:G,
  nominalPenetration:0,requiredPlaneDistance:D,adverse:adverse(),
  status:'REVIEW_REQUIRED',asBuilt:'NOT_CHECKED',seatClearanceApproved:false,
  fabricationApproved:false,designTransferAllowed:false,sourceRowsReclassified:0};
}
if(import.meta.main)console.log(JSON.stringify(contacts40(),null,2));
