import {frameHash} from '../../src/design/rc31/analysis.js';
import {resolveMaterialRecord} from '../../src/materials/registry.js';
// Free Reissner-Mindlin plate. Independent global Ritz approximation,
// WITHOUT supports or soil springs. Suppress only the three rigid modes.
const {abs,max,sqrt}=Math;
const array=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const zeros=n=>new Float64Array(n);

function legendre(x,L,n){
 const v=[1,2*x/L];
 for(let k=2;k<=n;k++)v.push(((2*k-1)*v[1]*v[k-1]-(k-1)*v[k-2])/k);
 return v;
}
function patch(n,L,x,c){
 const primitive=y=>{
  const p=legendre(y,L,n+1);
  return array(n+1,i=>i?(p[i+1]-p[i-1])*L/(4*i+2):y);
 };
 const a=primitive(x-c/2),b=primitive(x),d=primitive(x+c/2);
 return array(n+1,i=>[(d[i]-a[i])/c,4*(2*b[i]-a[i]-d[i])/(c*c)]);
}

// Exact polynomial integrals by orthogonality. D is normalized to one.
// The shear stiffness remains gross when bending stiffness is reduced.
function system({B,L,h,column:c},nu,n,factor,axes){
 const gamma=5*(1-nu)/(h*h*factor),dim=(n+1)*(n+2)/2-3+n*(n+1);
 const terms=array((n+1)**2,()=>array(5,()=>[]));
 const groups=array(4,()=>[]),F=array(dim,()=>zeros(18)),x=[];
 const local=[];
 const patches=axes.map(([x,y])=>[patch(n,B,x,c),patch(n,L,y,c)]);
 let row=0;
 for(let type=0;type<3;type++)for(let i=0;i<=n;i++)for(let j=0;i+j<=n-(type?1:0);j++){
  if(!type&&i+j<2)continue;
  const group=groups[(i+(type===1))%2+2*((j+(type===2))%2)];
  local[row]=group.length;group.push(row);
  const link=(u,v,k,scale)=>terms[u*(n+1)+v][k].push([row,scale]);
  // k=0,1,2 for the curvatures. k=3,4 for the shear strains.
  for(let m=i-1;m>=0;m-=2)link(m,j,[3,0,2][type],(4*m+2)/B);
  for(let m=j-1;m>=0;m-=2)link(i,m,[4,2,1][type],(4*m+2)/L);
  if(type)link(i,j,type+2,-1);
  else patches.forEach(([x,y],p)=>{
   // Affine pressure is orthogonal to every retained deflection mode.
   const [a,b]=x[i],[d,e]=y[j];
   F[row].set([-a*d,-b*d,-a*e],p*3);
  });
  row++;
 }
 // Reflection symmetry partitions the matrix into four uncoupled blocks.
 const K=Array(dim);
 for(const G of groups)for(const i of G)K[i]=zeros(G.length);
 const add=(a,b,s)=>{
  for(const [i,u]of a)for(const [j,v]of b)K[i][local[j]]+=s*u*v;
 };
 const blocks=[];
 for(let i=0;i<n;i++)for(let j=0;i+j<n;j++){
  const t=terms[i*(n+1)+j],u=B*L/((2*i+1)*(2*j+1));
  for(let k=0;k<5;k++)add(t[k],t[k],u*[1,1,(1-nu)/2,gamma,gamma][k]);
  add(t[0],t[1],nu*u);add(t[1],t[0],nu*u);
  blocks.push({i,j,t});
 }
 // Cholesky solve, all six posts and three resultants per post.
 let residual=0;
 for(const G of groups){
  const A=array(G.length,i=>zeros(i+1));
  for(let i=0;i<G.length;i++){
   const a=A[i],q=K[G[i]],u=x[G[i]]=F[G[i]].slice();
   for(let j=0;j<=i;j++){
    const b=A[j];
    let v=q[j];
    for(let k=0;k<j;k++)v-=a[k]*b[k];
    if(j===i)a[j]=sqrt(v);
    else{
     a[j]=v/b[j];
     for(let k=0;k<18;k++)u[k]-=a[j]*x[G[j]][k];
    }
   }
   for(let k=0;k<18;k++)u[k]/=a[i];
  }
  for(let i=G.length-1;i>=0;i--){
   const u=x[G[i]];
   for(let j=i+1;j<G.length;j++){
    const z=A[j][i],v=x[G[j]];
    for(let k=0;k<18;k++)u[k]-=z*v[k];
   }
   for(let k=0;k<18;k++)u[k]/=A[i][i];
  }
  for(const i of G){
   for(let j=0;j<G.length;j++)if(K[i][j])
    for(let k=0;k<18;k++)F[i][k]-=K[i][j]*x[G[j]][k];
   residual=max(residual,...F[i].map(abs));
  }
 }
 for(const t of blocks){
  const [a,b,d]=t.t.map(list=>{
   const v=zeros(18);
   for(const [i,w]of list)for(let k=0;k<18;k++)v[k]+=x[i][k]*w;
   return v;
  });
  t.mx=a.map((v,i)=>v+nu*b[i]);t.my=b.map((v,i)=>v+nu*a[i]);t.mxy=d.map(v=>(1-nu)*v/2);
 }
 if(!(residual<1e-8))throw Error('RC39_RITZ_BALANCE');
 return {blocks,residual,dim};
}

function locations(width,c,sites,n){
 const xs=array(19,i=>width*(i/18-.5));
 for(const a of sites)for(let i=-8;i<=8;i++)xs.push(a+c*i/8);
 return [...new Set(xs)].map(x=>[x,legendre(x,width,n)]);
}

function elasticPlate39(g,rows,n,factor,nu){
 const {B,L,h,column:c}=g;
 const axes=rows[0].posts.map(p=>[p.x,p.y]);
 const states=rows.map(({posts,key,method})=>({
  id:method+'/'+key,
  loads:new Float64Array(posts.flatMap(({F:[a,b,P,M,N]})=>[P,N+h*a,-M+h*b]))
 }));
 const {blocks,dim,residual}=system(g,nu,n,factor,axes);
 // Exact virtual work of x²/2, y²/2 and xy/2. Include the affine
 // pressure and all first moments, even though they drop out of F.
 const mean=blocks[0],area=B*L;
 let work=0;
 for(const {loads}of states){
  const err=[0,0,0];
  axes.forEach(([a,b],i)=>{
   const [p,m,r]=loads.subarray(3*i,3*i+3);
   err[0]+=p*((B*B-c*c)/12-a*a)+2*a*m;
   err[1]+=p*((L*L-c*c)/12-b*b)+2*b*r;
   err[2]+=b*m+a*r-a*b*p;
  });
  [mean.mx,mean.my,mean.mxy].forEach((v,i)=>{
   for(let k=0;k<18;k++)err[i]-=2*area*v[k]*loads[k];
  });
  work=max(work,...err.map(abs));
 }
 if(!(work<1e-6))throw Error('RC39_RITZ_WORK');
 const px=locations(B,c,axes.map(p=>p[0]),n),py=locations(L,c,axes.map(p=>p[1]),n);
 const [X,Y]=g.layers;
 let mx=0,my=0,twist=0,peak=0,governing;
 for(const [x,u]of px)for(const [y,v]of py){
  const a=zeros(18),b=zeros(18),d=zeros(18);
  for(const p of blocks){
   const z=u[p.i]*v[p.j];
   for(let k=0;k<18;k++){
    a[k]+=z*p.mx[k];b[k]+=z*p.my[k];d[k]+=z*p.mxy[k];
   }
  }
  for(const {id,loads}of states){
   let A=0,C=0,H=0;
   for(let k=0;k<18;k++){
    A+=a[k]*loads[k];C+=b[k]*loads[k];H+=d[k]*loads[k];
   }
   const p=abs(A)+abs(H),q=abs(C)+abs(H);
   mx=max(mx,p);my=max(my,q);twist=max(twist,abs(H));
   const ratio=max(p/X.strength,q/Y.strength);
   if(ratio>peak){peak=ratio;governing={id,x,y,A,C,H}}
  }
 }
 return {n,factor,dim,points:px.length*py.length,states:rows.length,mx,my,twist,peak,governing,residual,work};
}

// Verification only, at nominal support locations. The reduced stiffness
// is a sensitivity case, not a prescribed effective stiffness or soil data.
export function comparePlate39(model,native,result){
 const material=model.designDetails.foundations[0].materialId;
 const nu=resolveMaterialRecord(model,material).elastic.nu;
 const rows=Object.entries(native.cases).flatMap(([key,row])=>['direct','sway'].map(method=>{
  const posts=Object.keys(row[method].supports).sort().map(id=>{
   const {x,y}=model.nodes.find(p=>p.id===id);
   return {x:x-2.3,y:y-3.4,F:row[method].supports[id]};
  });
  return {method,key,posts};
 }));
 if(result.sourceHash!==frameHash(model)||result.sourceHash!==native.sourceHash||
   nu!==.2||rows.length!==200||rows.some(v=>v.posts.length!==6))throw Error('RC39_RITZ_INPUT');
 const run=({geometry:g})=>{
  const gross=[44,52,60].map(n=>elasticPlate39(g,rows,n,1,nu));
  const reduced=elasticPlate39(g,rows,60,.35,nu);
  return {gross,reduced,lastChange:abs(gross[2].peak-gross[1].peak)};
 };
 return {rectangle:run(result),square:run(result.square)};
}
