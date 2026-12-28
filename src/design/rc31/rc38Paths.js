// C38 synthetic trial. Every coordinate, diameter, nominal area and path
// returned by this module is in mm or mm². Component order [axial, y, z].
// Primitive lengths, not display chords, define the schedule. No shop release.
import {filletBarPath3d} from '../rc/filletBarPath3d.js';
import {bentBarPath3d} from '../rc/bentBarPath3d.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';
const {max,hypot,sqrt,sin,cos,PI}=Math, ang=PI/4;
const unit=v=>v.map(x=>x/hypot(...v)),sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i]);
// Offset the closure of each inner hoop axially. The ramps start and
// finish on a straight portion so every longitudinal contact stays planar.
function inner(r,w,d,s,isDiamond=false){
 const R=d*3.5,tail=max(75,6*d),q=s/2;
 const base=isDiamond?[[r,0],[0,r],[-r,0],[0,-r]]:[[-r,-w],[-w,-r],[w,-r],[r,-w],[r,w],[w,r],[-w,r],[-r,w]];
 const z=isDiamond?[0,q,-q,-q]:[0,q,q,q,-q,-q,-q,-q];
 const poly=base.map((_,i)=>[z[i],...base[i]]);
 const vc=poly[0],ux=unit(sub([0,...poly[1].slice(1)],vc)),uy=unit(sub(vc,[0,...poly.at(-1).slice(1)]));
 const n=v=>[0,-v[2],v[1]],start=add(add(vc,ux,R*Math.tan((isDiamond?2:1)*ang/2)),[q,0,0]),end=add(add(vc,uy,-R*Math.tan((isDiamond?2:1)*ang/2)),[-q,0,0]);
 const mid=isDiamond?1:3,lo=poly[mid],hi=poly[mid+1],at=(p,h)=>[h,...add(lo,sub(hi,lo),p).slice(1)];
 const body=filletBarPath3d([start,...poly.slice(1,mid+1),at(.33,q),at(.67,-q),...poly.slice(mid+1),end],R);
 if(body.status!=='OK')throw Error(body.reason);
 const c1=add(start,n(ux),R),c2=add(end,n(uy),R);
 const ua=n(ux).map(x=>-x),ub=n(uy).map(x=>-x),h=3*ang;
 const sample=(u,v,t)=>add(u.map(x=>x*cos(t)),v,sin(t));
 const f1=sample(ua,ux,-h),f2=sample(ub,uy,h),l1=sample(ua,ux,PI/2-h),l2=sample(ub,uy,PI/2+h);
 const a=add(c1,f1,R),b=add(c2,f2,R);
 const path=bentBarPath3d([{kind:'line',start:add(a,l1,-tail),end:a},{kind:'arc',center:c1,radius:R,u:f1,v:l1,sweep:h},...body.primitives,{kind:'arc',center:c2,radius:R,u:ub,v:uy,sweep:h},{kind:'line',start:b,end:add(b,l2,tail)}]);
 if(path.status!=='OK')throw Error(path.reason);
 return {...path,units:{length:'mm'},diameter:d};
}
// Chord distance minus BOTH sagitta bounds is a conservative lower
// bound. Retain the actual chord pair for the drawing, audit and exports.
export function gap(a,b,ax=0,bx=0){
 let best={low:Infinity};
 const shift=([x,y,z],s)=>[x+s,y,z];
 const p=a.points.map(v=>shift(v,ax)),q=b.points.map(v=>shift(v,bx));
 const radius=(a.diameter+b.diameter)/2;
 for(let i=0;i<a.segmentErrors.length;i++)for(let j=0;j<b.segmentErrors.length;j++){
  const err=a.segmentErrors[i]+b.segmentErrors[j];
  const {distance,s,t}=segmentClosest(p[i],p[i+1],q[j],q[j+1]);
  const low=distance-err-radius;
  if(low<best.low)best={low,high:distance+err-radius,i,j,
    a:add(p[i],sub(p[i+1],p[i]),s),b:add(q[j],sub(q[j+1],q[j]),t)};
 }
 if(!Number.isFinite(best.low))throw Error('RC38_EMPTY_PATH');
 return best;
}

// Two tangent reverse arcs return each offset D22 hook to the nominal plane.
// 3db clear inside radius, two 135 degree hooks and 6db free extensions.
function square(d,q,a,tilt,c){
 const R=d*3.5,Y=360-d/2,beta=a*PI/180;

 const gamma=Math.acos((cos(beta)+1-q/R)/2),tr=R*(sin(beta)+2*sin(gamma)),tailStart=c-tr;
 const arc1={kind:'arc',center:[q-R*cos(beta),c-R*sin(beta),Y],radius:R,u:[cos(beta),sin(beta),0],v:[sin(beta),-cos(beta),0],sweep:beta+gamma};
 const arc2={kind:'arc',center:[R,tailStart,Y],radius:R,u:[-cos(gamma),sin(gamma),0],v:[-sin(gamma),-cos(gamma),0],sweep:gamma};
 const reverse=p=>{
  const f=([x,y,z])=>[-x,z,y],n=(a,b)=>a.map((x,i)=>x*cos(p.sweep)+b[i]*sin(p.sweep));
  return {...p,center:f(p.center),u:f(n(p.u,p.v)),v:f(n(p.v.map(x=>-x),p.u))};
 };
 const body=filletBarPath3d([[0,tailStart,Y],[0,-Y,Y],[0,-Y,-Y],[0,Y,-Y],[0,Y,tailStart]],d*3.5);
 body.primitives=[arc1,arc2,...body.primitives,reverse(arc2),reverse(arc1)];
 if(body.status!=='OK')throw Error(body.reason);
 const theta=tilt*PI/180, ua=[sin(theta)*cos(beta),sin(theta)*sin(beta),cos(theta)],ub=[-sin(theta)*cos(beta),cos(theta),sin(theta)*sin(beta)],c1=add([q,c,Y],ua,-R),c2=add([-q,Y,c],ub,-R),ux=[sin(beta),-cos(beta),0],uy=[sin(beta),0,cos(beta)],h=3*PI/4,tail=6*d;
 const sample=(u,v,t)=>add(u.map(x=>x*cos(t)),v,sin(t));
 const f1=sample(ua,ux,-h),f2=sample(ub,uy,h),l1=sample(ua,ux,PI/2-h),l2=sample(ub,uy,PI/2+h);
 const p1=add(c1,f1,R),p2=add(c2,f2,R);
 const path=bentBarPath3d([{kind:'line',start:add(p1,l1,-tail),end:p1},{kind:'arc',center:c1,radius:R,u:f1,v:l1,sweep:h},...body.primitives,{kind:'arc',center:c2,radius:R,u:ub,v:uy,sweep:h},{kind:'line',start:p2,end:add(p2,l2,tail)}]);
 if(path.status!=='OK')throw Error(path.reason);
 return {...path,units:{length:'mm'},diameter:d};
}
export function line(p1,p2,diameter=12.7){return{points:[p1,p2],segmentErrors:[0],primitiveIndices:[0],diameter}}
function beam(dir,y,z,db=12.7){return line(...[-400,400].map(i=>[y,...(dir==='X'?[i,z]:[z,i])]),db)}
function supports(r,w,di,d,dl){
 const ac=360-d/2-3.5*d+(3.5*d-(dl+d)/2)/sqrt(2);
 const vr=3.5*di-(dl+di)/2;
 const u=r-3.5*di+vr*cos(PI/8),v=w-3.5*di*Math.tan(PI/8)+vr*sin(PI/8);
 return [[ac,ac],[-ac,ac],[-ac,-ac],[ac,-ac],[u,v],[u,-v],[-u,v],[-u,-v],[v,u],[-v,u],[v,-u],[-v,-u]];
}

function arcGap(p,bar,dl){
 const f=t=>hypot(...bar.map((x,i)=>p.center[i+1]+p.radius*(p.u[i+1]*cos(t)+p.v[i+1]*sin(t))-x));
 let a=0,b=p.sweep;
 for(let i=0;i<64;i++){
  const l=(2*a+b)/3,r=(a+2*b)/3;
  if(f(l)<f(r))b=r;else a=l;
 }
 return f((a+b)/2)-dl;
}
// Locate the contact in the tilted hook without displacing the vertical
// corner bars. The assembled geometry is independently checked at 1 nm.
function custom(t,q,d,r,w,dl,beta){
 const pts=supports(r,w,9.53,d,dl),bb=pts.map(([y,z])=>line([-350,y,z],[350,y,z],dl));
 let lo=235,hi=302;
 for(let i=0;i<33;i++){
  const a=square(d,q,beta,t,(lo+hi)/2);
  if(arcGap(a.primitives[1],pts[0],(dl+d)/2)<0)lo=(lo+hi)/2;else hi=(lo+hi)/2;
 }
 const a=square(d,q,beta,t,(lo+hi)/2),b=inner(r,w,9.53,11.5);
 return{a,b,bb,lo:(lo+hi)/2};
}

function part(p,start,end){
 const i=p.primitiveIndices.findIndex(x=>x===start),j=p.primitiveIndices.findLastIndex(x=>x===end);
 return {...p,points:p.points.slice(i,j+2),segmentErrors:p.segmentErrors.slice(i,j+1),primitiveIndices:p.primitiveIndices.slice(i,j+1)};
}
export function self(p){const e=p.primitives.length-1;return gap(part(p,0,1),part(p,e-1,e)).low}

export function cage38(){
 const r=300,w=155,rd=245,t=26.25;
 const dia=9.53,dl=25.4;
 const {a,b,bb,lo}=custom(t,23.2,22.2,r,w,dl,31);
 const m=inner(rd,0,dia,11.5,true),R=rd-(sqrt(2)-1)*dia*3.5-(dia+dl)/2;
 for(const [y,z]of [[R,0],[-R,0],[0,R],[0,-R]])bb.push(line([-500,y,z],[500,y,z],dl));
 return {hoops:[a,b,m],bars:bb,lo};
}
export function levels38(h=810){
 const s=h/6,H=Array.from({length:6},(_,i)=>(i+.5)*s);
 const dx=h>=835?48.05:46.05;
 const X=[H[0]+dx,H[2]-80.6,H[2]+80.6,H[4]-45.25,H[5]-dx],Y=[H[1]-46.05,H[2]-42.675,H[2]+42.675,H[3]+45.25,H[4]+46.05];
 const R=9.53*3.5,W=55+R-(R-(15.9+9.53)/2)/sqrt(2);
 const plane=(d,dir,h,z)=>[-z,z].map(z=>beam(dir,h,z,d));
 const beams=[...X.flatMap((v,i)=>plane(i%4===0?15.9:12.7,'X',v,i%4===0?55:W-(9.53+12.7)/2)),
 ...Y.flatMap((v,i)=>{let d=i%4===0?15.9:i===3?12.7:9.53;return plane(d,'Y',v,i%4===0?55:W-(9.53+d)/2)})];
 return {s,H,X,Y,beams,W};
}

// Local axial, y, z coordinates and all diameters in millimetres.
// Exact case only. 3D hooks are experimental and have not been shop-validated.
export function bars38(h=810){
 const {X,Y,H,W,beams}=levels38(h),axis=(list,i0)=>list.flatMap((y,i)=>[-1,1].map((sign,k)=>{
  const p=beams[i0+2*i+k],diameter=p.diameter,z=sign*(i%4===0?55:W-(9.53+diameter)/2);
  const [area,designation]=diameter===15.9?[198.6,'D16']:diameter===12.7?[126.7,'D13']:[71.33,'D10'];
  return {y:y-h/2,z,diameter,designation,area};
 }));
 return {H,X:axis(X,0),Y:axis(Y,10),beamHoopWidthCentreMm:2*W};
}
export function columns38(g=cage38()){
 return g.bars.map(p=>({y:p.points[0][1],z:p.points[0][2],diameter:p.diameter,designation:'D25',area:506.7}));
}
