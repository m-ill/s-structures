// Component and Euclidean comparisons are separate diagnostics. The vector
// comparison is never a waiver of KDS 14 20 20 4.4.2, including item (4).
import {normalizedQuadraticRoots as roots} from '../../core/normalizedQuadraticRoots.js';
import {segment,scan35} from './rc35Intervals.js';

const {abs,min,max,hypot}=Math;
const T=1e-9,R=1-T,C=1.4;
export function require36(ok,id){
 if(!ok)throw Error('RC36_'+id);
}
const need=require36;
const finite=Number.isFinite;
const unique=list=>[...new Set(list.filter(x=>x>=0&&x<=1))].sort((a,b)=>a-b);
const dot=(u,v)=>u[0]*v[0]+u[1]*v[1];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const at=(p,t)=>p[0]+t*(p[1]+p[2]*t);
const evaluate=(a,b,t)=>R*hypot(...b(t))-C*hypot(...a(t))-T;
const sign=(v,w)=>v<0&&w>0||v>0&&w<0;
function cut(f,l,h){
 let a=f(l),b=f(h);
 if(a===0)return l;
 if(b===0)return h;
 need(sign(a,b),'ROOT');
 for(let i=0;i<62;i++){
  const x=(l+h)/2;
  if(l===x||h===x)break;
  const y=f(x);
  need(finite(y),'NONFINITE');
  if(y===0)return x;
  if(sign(a,y)){h=x;b=y;}else{l=x;a=y;}
 }
 return abs(a)<abs(b)?l:h;
}
function pairs(knots,fn){
 const sorted=unique(knots);
 for(let i=1;i<sorted.length;i++)fn(sorted[i-1],sorted[i]);
}

// For the column cell put A=a+ut, B=b+vt. The sign to isolate is
// H=R² B.B-C² A.A-2CT |A|-T². Away from A=0,
// H''/2=R² v.v-C² u.u-CT cross(a,u)²/|A|³. Consequently its only
// possible turning radii are explicit. Split at closest approach too,
// then bracket stationary points on monotone derivative branches.
// Evaluate the unsquared expression at cuts to avoid cancellation.
function linearCuts(first,second){
 const a=first(0),u=sub(first(1),a),v=sub(second(1),second(0));
 const p=dot(u,u),h=R*R*dot(v,v)-C*C*p;
 const cross=a[0]*u[1]-a[1]*u[0];
 const center=p?-dot(a,u)/p:-1;
 const marks=[0,1,center];
 if(p&&h>0&&cross){
  const radius=Math.cbrt(C*T*cross**2/h);
  const d=(radius**2-cross**2/p)/p;
  if(d>0)marks.push(center-Math.sqrt(d),center+Math.sqrt(d));
 }
 const m=hypot(...u);
 function gradient(t,side){
  const A=first(t),B=second(t),n=hypot(...A),g=dot(A,u);
  const along=n&&!(t===center&&cross===0)?g/n:side*m;
  return R*R*dot(B,v)-C*C*g-C*T*along;
 }
 pairs(marks,(l,r)=>{
  const f=t=>gradient(t,t===r?-1:1);
  if(sign(f(l),f(r)))marks.push(cut(f,l,r));
 });
 return unique(marks);
}

// Uniformly loaded beams in this rigid-diaphragm frame have zero weak
// bending analytically. Retain the computed residual in the final root.
// Bound the error of using the strong-axis derivative to split branches.
function beamCuts(p,q,first,second){
 const ry=max(abs(first(0)[0]),abs(first(1)[0]));
 const rz=max(abs(second(0)[0]),abs(second(1)[0]));
 const bound=R*rz+C*ry;
 need(bound<1e-11,'BEAM_WEAK_AXIS');
 const points=[0,1,...roots(p[2],p[1],p[0]),...roots(q[2],q[1],q[0])];
 pairs(points,(l,r)=>{
  const x=(l+r)/2,i=C*Math.sign(at(p,x)),j=R*Math.sign(at(q,x));
  const a=j*q[2]-i*p[2],b=j*q[1]-i*p[1];
  const t=-b/(2*a);
  if(a&&l<t&&t<r)points.push(t);
 });
 const marks=unique(points);
 for(const t of marks){
  // Do not decide an ambiguous tangency from a planar approximation.
  need(!bound||abs(R*abs(at(q,t))-C*abs(at(p,t))-T)>bound+1e-12,'BEAM_NEAR_THRESHOLD');
 }
 return marks;
}

function vectorIntervals(a,b,knots){
 const f=t=>evaluate(a,b,t),parts=[];
 pairs(knots,(l,r)=>{
  const y=f(l),z=f(r);
  need(finite(y)&&finite(z),'FIELD');
  if(y<=0&&z<=0)return;
  const start=y>0?l:cut(f,l,r),end=z>0?r:cut(f,l,r);
  if(!(end>start))return;
  need(f((start+end)/2)>0,'INTERNAL_SIGN');
  const prior=parts.at(-1);
  if(prior&&prior.end===start&&y>0)prior.end=end;
  else parts.push({start,end});
 });
 return parts;
}

// Each axis carries physical moments in kN·m, not the solver's nodal signs.
// Columns are piecewise linear in this mesh. Uniformly loaded beams have
// one cell with the same transverse load in both analyses.
export function vector36(L,y,z,key){
 need(finite(L)&&L>0&&['mesh','amplified'].includes(key)&&y?.axis==='My'&&z?.axis==='Mz','VECTOR_INPUT');
 for(const e of [y,z]){
  need(Array.isArray(e.first)&&e.first.length===2&&Array.isArray(e[key])&&e[key].length>=2&&e[key].length<=65&&
   [e.udl,...e.first,...e[key]].every(finite),'VECTOR_DATA');
 }
 const n=y[key].length-1;
 need(n===z[key].length-1&&y.udl===0&&z.udl>=0&&(!z.udl||n===1),'VECTOR_MESH');
 const out=[],lerp=(a,t)=>a[0]+(a[1]-a[0])*t;
 for(let i=0;i<n;i++){
  const dx=L/n;
  const field=(axis,first)=>first?
   segment(lerp(axis.first,i/n),lerp(axis.first,(i+1)/n),dx,axis.udl):
   segment(axis[key][i],axis[key][i+1],dx,axis.udl);
  const Y=field(y,true),Z=field(z,true),U=field(y,false),V=field(z,false);
  const a=t=>[at(Y,t),at(Z,t)],b=t=>[at(U,t),at(V,t)];
  const marks=z.udl?beamCuts(Z,V,a,b):linearCuts(a,b);
  for(const p of vectorIntervals(a,b,marks)){
   const start=(i+p.start)*dx,end=(i+p.end)*dx,last=out.at(-1);
   if(last&&last.end===start&&p.start===0&&evaluate(a,b,0)>0)last.end=end;
   else out.push({start,end});
  }
 }
 return out;
}

export function fields36(member,method){
 const {length:L,axes}=member;
 need(['direct','sway'].includes(method)&&axes.length===2,'FIELD_METHOD');
 const [y,z]=axes,key=method==='direct'?'mesh':'amplified';
 const row={};
 for(const v of axes){
  const r=scan35(L,v.first,v[key],v.udl);
  const current=v[method];
  need(r.zones.length===current.intervals&&r.ends.every((f,i)=>current.ends[i]===f),'SOURCE_INTERVALS');
  row[v.axis]=r.zones;
 }
 row.vector=vector36(L,y,z,key);
 return row;
}
