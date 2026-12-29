// RC39 synthetic flat mat. Units m, kN, kN m and kPa. A statically admissible
// trial field only. No compatibility, soil spring or construction approval.
const {abs,max,min,hypot,sqrt}=Math;
const clamp=u=>min(1,max(0,u));
const signs=[-1,1];

// All reactions are on the frame. Shift the column resultants from the
// footing top to the traction plane. Retain the two horizontal forces and Tz.
export function soil39({B,L,h,unitWeight},posts,D){
 const area=B*L,dead=unitWeight*h*D;
 let tx=0,ty=0,N=0,mx=0,my=0,tz=0;
 const patches=posts.map(({id,x,y,F:[rx,ry,w,Mx,My,T]})=>{
  const m=My+h*rx,n=-Mx+h*ry;
  tx+=rx;ty+=ry;N+=w;mx+=y*w-n;my+=m-x*w;tz+=T+x*ry-y*rx;
  return {id,x,y,w,m,n};
 });
 const q=N/area,s=-12*my/(area*B*B),t=12*mx/(area*L*L),k=12*tz/(area*(B*B+L*L));
 const gross=N+dead*area,delta=(abs(s)*B+abs(t)*L)/2;
 const check=[-tx,-ty,-gross,-mx,-my,-tz];
 let friction=0;
 // Integrate all six components independently with Gauss points. Convexity
 // gives a corner bound for ||tau|| <= mu*p when every corner is compressed.
 for(const i of signs)for(const j of signs){
  const x=i*B/2,y=j*L/2,p=dead+q+s*x+t*y;
  if(p>0)friction=max(friction,hypot(tx/area-k*y,ty/area+k*x)/p);
  const u=x/sqrt(3),v=y/sqrt(3),a=tx/area-k*v,b=ty/area+k*u,c=dead+q+s*u+t*v;
  [a,b,c,v*c,-u*c,u*b-v*a].forEach((z,r)=>check[r]+=z*area/4);
 }
 const low=dead+q-delta,high=dead+q+delta;
 return {q,s,t,patches,tx,ty,N,mx,my,tz,dead,low,high,netAbs:q+delta,
  balance:max(...check.map(abs)),contact:delta/(dead+q),
  overturn:2*max(abs(mx)/L,abs(my)/B)/gross,
  friction:low>0?friction:null,slide:hypot(tx,ty)/gross};
}

// Unit-width, full-cut shear and moment. On the two halves of a post,
// w/c +/- 4m/c^2 conserves force and first moment exactly. This is a
// resultant representation, not a material stress or bearing assumption.
function axisCuts(g,z,isX){
 const {B,L,column:c,cutDepth:d}=g,[W,R,K,P,G]=isX?[B,L,'x','m',z.s]:[L,B,'y','n',z.t];
 const posts=z.patches,sites=[...new Set(posts.map(p=>p[K]))];
 const grid=[-W/2,...sites.flatMap(x=>[x-c/2-d,x-c/2,x,x+c/2,x+c/2+d]),W/2].sort((a,b)=>a-b);
 const points=grid.map(x=>{
  const X=x/W+.5,e=x+W/2,a=z.q-G*W/2;
  let V=e*(a+G*e/2),M=e*e*(a/2+G*e/6);
  const terms=posts.map(p=>{
   const U=(x-p[K])/c+.5,u=clamp(U),r=min(u,1-u);
   const slope=4*p[P]/c,H=p.w*u+slope*r;
   V-=H/R;
   M-=c*(p.w*(u*u/2+max(0,U-1))+slope*(u<=.5?r*r/2:.25-r*r/2))/R;
   return [u-X,slope*r];
  });
  return {x,V,M,terms};
 });
 const intervals=points.slice(1).map((r,i)=>{
  const l=points[i],w=r.x-l.x;
  const m=[l.M,l.M+l.V*w/3,r.M-r.V*w/3,r.M];
  const v=[l.V,3*(m[2]-m[1])/w,r.V];
  return {w,m,v,separate:sites.every(s=>abs((l.x+r.x)/2-s)>c/2+d)};
 });
 const end=points.at(-1);
 return {points,intervals,closure:max(abs(end.M),abs(end.V))};
}

// With X=x/B+1/2, u=clipped local column coordinate, and Y,v analogous,
// Mxy = -1/2 sum[(w(u-X)+slopeX*r(u))(v-Y)+slopeY*r(v)(u-X)].
// Its mixed derivative supplies the zero-marginal remainder. On a cell
// between cuts Mxy is bilinear. Bound the full field by tensor Bernstein
// controls, not a finite sample of the plate or only a face envelope.
export function plate39(g,z){
 const X=axisCuts(g,z,true),Y=axisCuts(g,z,false);
 const cross=X.points.map(x=>Y.points.map(y=>{
  let value=0;
  for(let i=0;i<z.patches.length;i++){
   const [u,a]=x.terms[i],[v,b]=y.terms[i];
   value-=.5*((z.patches[i].w*u+a)*v+b*u);
  }
  return value;
 }));
 let mx=0,my=0,twist=0,one=0,strip=0,closure=max(X.closure,Y.closure);
 for(const [i,Xr] of cross.entries())for(let j=0;j<Xr.length;j++)
  if(!i||!j||i===X.intervals.length||j===Y.intervals.length)closure=max(closure,abs(Xr[j]));
 for(const {v} of [...X.intervals,...Y.intervals])one=max(one,...v.map(abs));
 for(const [i,x] of X.intervals.entries())for(const [j,y] of Y.intervals.entries()){
  const a=cross[i][j],b=cross[i+1][j],c=cross[i][j+1],d=cross[i+1][j+1];
  twist=max(twist,abs(a),abs(b),abs(c),abs(d));
  // At each cubic control the maximum in the transverse direction is
  // attained at a cell end. Include both moment signs and orthogonal grids.
  for(let k=0;k<=3;k++){
   const t=k/3,s=1-t;
   mx=max(mx,abs(x.m[k])+max(abs(a*s+b*t),abs(c*s+d*t)));
   my=max(my,abs(y.m[k])+max(abs(a*s+c*t),abs(b*s+d*t)));
  }
  // Extra directional shear screen outside the one-way face+d boxes.
  if(x.separate||y.separate){
   const vx=(c-a)/y.w,wx=(d-b)/y.w,vy=(b-a)/x.w,wy=(d-c)/x.w;
   const px=max(abs(x.v[0]+vx),abs(x.v[1]+(vx+wx)/2),abs(x.v[2]+wx));
   const py=max(abs(y.v[0]+vy),abs(y.v[1]+(vy+wy)/2),abs(y.v[2]+wy));
   strip=max(strip,hypot(px,py));
  }
 }
 return {mx,my,twist,one,strip,closure};
}
