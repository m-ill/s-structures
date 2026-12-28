// Frozen C38 geometry with optional trial changes. Millimetres.
import {filletBarPath3d} from '../../src/design/rc/filletBarPath3d.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {rebarCatalogProduct} from '../../src/materials/rebarProductCatalog.js';
import {line} from '../../src/design/rc31/rc38Paths.js';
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
// Two tangent reverse arcs return each offset D22 hook to the nominal plane.
// 3db clear inside radius, two 135 degree hooks and 6db free extensions.
function square(d,q,a,tilt,c,face){
 const R=d*3.5,Y=face-d/2,beta=a*PI/180;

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
function supports(r,w,di,d,dl,face,oct){
 const ac=face-d/2-3.5*d+(3.5*d-(dl+d)/2)/sqrt(2);
 const vr=3.5*di-(oct+di)/2;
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
function custom(t,q,d,r,w,dl,beta,face,oct){
 const pts=supports(r,w,9.53,d,dl,face,oct),bb=pts.map(([y,z],i)=>line([-350,y,z],[350,y,z],i<4?dl:oct));
 let lo=235,hi=302;
 for(let i=0;i<33;i++){
  const a=square(d,q,beta,t,(lo+hi)/2,face);
  if(arcGap(a.primitives[1],pts[0],(dl+d)/2)<0)lo=(lo+hi)/2;else hi=(lo+hi)/2;
 }
 const a=square(d,q,beta,t,(lo+hi)/2,face),b=inner(r,w,9.53,11.5);
 return{a,b,bb,lo:(lo+hi)/2};
}

export function cageTol({t=26.25,face=360,q=23.2,r=300,w=155,beta=31,rd=245,small=0}={}){
 if(![0,8,12].includes(small))throw Error('C38_MIXED_COUNT');
 const dia=9.53,dl=25.4,oct=small>=8?22.2:dl,diamond=small===12?22.2:dl;
 const {a,b,bb,lo}=custom(t,q,22.2,r,w,dl,beta,face,oct);
 const m=inner(rd,0,dia,11.5,true),R=rd-(sqrt(2)-1)*dia*3.5-(dia+diamond)/2;
 for(const [y,z]of [[R,0],[-R,0],[0,R],[0,-R]])bb.push(line([-500,y,z],[500,y,z],diamond));
 return {hoops:[a,b,m],bars:bb,lo};
}

// Do not call the source model's columns38 here. Its D25 designation
// and area are constants. Mixed bars use nominal catalogue properties.
export function columnsTol(g){
 return g.bars.map(p=>{
  const diameter=p.diameter,designation=diameter===25.4?'D25':'D22';
  const spec=rebarCatalogProduct({designation,diameter:Number(designation.slice(1))});
  if(spec.diameterMm!==diameter)throw Error('C38_MIXED_PRODUCT');
  return {y:p.points[0][1],z:p.points[0][2],diameter,designation,area:spec.areaMm2};
 });
}
