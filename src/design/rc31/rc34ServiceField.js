// Independent column reconstruction. Units kN, m. No frame solver matrices,
// recovery helpers, member station data or precomputed deflection ratios.
export function serviceCheck(ok,code) {
  if(!ok) throw Error('RC34_SERVICE_'+code);
}

const dot=(u,v)=>u.reduce((s,x,i)=>s+x*v[i],0);
const square=n=>Array.from({length:n},()=>Array(n).fill(0));
const rankOne=(K,q,f)=>q.forEach((x,i)=>q.forEach((y,j)=>K[i][j]+=f*x*y));

// Cholesky inversion is intentionally restricted to stable local subproblems.
export function serviceSolve(A,b) {
  const L=square(b.length),x=[];
  for(let i=0;i<b.length;i++){
    for(let j=0;j<=i;j++){
      const v=A[i][j]-dot(L[i],L[j]);
      if(i===j) serviceCheck(v>1e-12*A[i][i] && v>0,'TANGENT');
      L[i][j]=i===j?Math.sqrt(v):v/L[j][j];
    }
    x.push((b[i]-dot(x,L[i]))/L[i][i]);
  }
  for(let i=x.length-1;i>=0;i--){
    for(let j=i+1;j<x.length;j++) x[i]-=L[j][i]*x[j];
    x[i]/=L[i][i];
  }
  serviceCheck(x.every(Number.isFinite),'SOLUTION');
  return x;
}

// Total energy of a two-node shear-flexible element. The last term integrates
// N(v')² by three-point Gauss, exact for the quadratic Timoshenko slope.
function plane({L,n,EI,GA,N},a,b) {
  const h=L/n,p=12*EI/(GA*h*h),c=[-1/h,-.5,1/h,-.5],k=square(4);
  rankOne(k,[0,-1,0,1],EI/h);
  rankOne(k,c,12*EI/h/(1+p));
  for(const i of [-1,0,1]){
    const t=.5+i*Math.sqrt(.15),s=(p+6*t*(1-t))/(1+p);
    rankOne(k,c.map((x,j)=>s*x+[0,1-t,0,t][j]),N*h*(i?5/18:4/9));
  }
  const K=square(2*n+2);
  for(let j=0;j<n;j++) k.forEach((r,u)=>r.forEach((z,v)=>K[2*j+u][2*j+v]+=z));
  const C=K.slice(2,-2),free=serviceSolve(C.map(r=>r.slice(2,-2)),
    C.map(r=>-dot(a,r)-dot(b,r.slice(-2))));
  const u=[...a,...free,...b],end=[...K.slice(0,2),...K.slice(-2)].map(r=>dot(r,u));
  const parts=Array.from({length:n},(_,i)=>{
    const q=u.slice(i*2,i*2+4),force=k.map(r=>dot(r,q));
    return {q,force,gamma:p*dot(c,q)/(1+p)};
  });
  return {end,parts};
}

// Relative to the chord. Subtract signed fields before solving stationary
// points. gamma supplies the shear contribution omitted in Hermite recovery.
function peak(parts,L,base,shear) {
  const n=parts.length,h=L/n;
  const values=parts.map(({q,gamma},i)=>{
    const g=shear?gamma-(base?.[i].gamma??0):0;
    return q.map((x,j)=>x-(base?.[i].q[j]??0)+(j%2?g:0));
  });
  const start=values[0][0],rise=(values.at(-1)[2]-start)/n;
  let maximum=0;
  for(const [i,[u,r,v,s]] of values.entries()){
    const a=u-start-rise*i,b=h*r-rise,c=3*(v-u)-h*(2*r+s),d=2*(u-v)+h*(r+s);
    const root=Math.sqrt(c*c-3*b*d),q=-c-(c<0?-1:1)*root;
    for(const t of [0,1,q/(3*d),b/q]) if(t>=0 && t<=1)
      maximum=Math.max(maximum,Math.abs(a+t*(b+t*(c+t*d))));
  }
  return maximum*1000;
}

export function serviceChord(field,base,shear=true) {
  const [vMm,wMm]=field.axes.map((p,i)=>peak(p.parts,field.L,base?.axes[i].parts,shear));
  return {vMm,wMm,boundMm:Math.hypot(vMm,wMm)};
}

export function serviceField({L,B,E,G,J,n},a,b,geometric) {
  const A=B*B,N=E*A*(b[2]-a[2])/L;
  const params={L,n,EI:.7*E*B**4/12,GA:G*5*A/6,N:geometric?N:0};
  const v=plane(params,[a[0],a[4]],[b[0],b[4]]);
  const w=plane(params,[a[1],-a[3]],[b[1],-b[3]]);
  const torsion=G*J*(b[5]-a[5])/L;
  const end=[-N,v.end[0],w.end[0],-torsion,-w.end[1],v.end[1],
    N,v.end[2],w.end[2],torsion,-w.end[3],v.end[3]];
  return {L,axes:[v,w],end,shorteningMm:1000*(a[2]-b[2]),swayMm:1000*Math.hypot(b[0]-a[0],b[1]-a[1])};
}
