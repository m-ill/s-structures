// Local 1D warping recovery for a doubly symmetric prismatic H section.
// Input: one combination's signed torque diagram. No change to the frame
// stiffness and no inference of warping support from a nodal rotation fixity.
// SCI P385, 2.2–2.3 and Appendix B. Units here: N, mm, MPa.
const positive=n=>Number.isFinite(n)&&n>0;
const order={left:-1,point:0,right:1};

// In each cell u = GJ θ' satisfies u - a²u'' = T. A point torque changes T
// while u and the bimoment (-a²u') stay continuous. A jump must be supplied
// explicitly as two cuts at the same position; never interpolate torque.
function cells(rows,L) {
 const sorted=rows.slice().sort((p,q)=>p.x-q.x||order[p.side]-order[q.side]);
 const parts=[],at=new Map();
 let segment,prev;
 for(const d of sorted){
  if(!Number.isFinite(d.x)||d.x<0||d.x>L||!Number.isFinite(d.T))return null;
  // Compare against the cell's first value so tiny drifts cannot accumulate.
  // Always retain a real jump explicitly supplied by the force recovery.
  const jump=prev&&prev.side==='left'&&d.side==='right'&&d.x===prev.x&&d.T!==prev.T;
  const changed=segment&&Math.abs(d.T-segment.value)>128*Number.EPSILON*Math.max(1,Math.abs(segment.value));
  if(!segment||jump||changed){
   if(segment){
    if(d.x!==prev.x||prev.side!=='left'||d.side!=='right'||d.x<=0||d.x>=L)return null;
    segment.end=d.x;
   }
   segment={start:segment?d.x:0,end:L,T:d.T*1e6,value:d.T};
   parts.push(segment);
  }
  at.set(d,segment);
  prev=d;
 }
 return {parts,at};
}

// The exact tridiagonal operator has off-diagonal -csch(s), s = Δx/a.
// Store the extra diagonal coth(s)-csch(s) as tanh(s/2). Eliminate the
// shared link by series combination to avoid large-number cancellation.
function solve(parts,a,ends) {
 const nodes=Array.from({length:parts.length+1},()=>({spring:0,rhs:0,link:0,u:0}));
 nodes[0].fixed=ends==='restrained'||ends==='fixed-free';
 nodes.at(-1).fixed=ends==='restrained'||ends==='free-fixed';
 for(const [i,p] of parts.entries()){
  const s=(p.end-p.start)*1000/a;
  if(!Number.isFinite(s)||s<1e-8)return false;
  const k=Math.tanh(s/2);
  p.startNode=nodes[i];p.endNode=nodes[i+1];
  p.startNode.link=2*Math.exp(-s)/-Math.expm1(-2*s);
  for(const n of [p.startNode,p.endNode]){n.spring+=k;n.rhs+=k*p.T;}
 }
 for(let i=0;i<nodes.length-1;i++){
  const n=nodes[i],next=nodes[i+1],r=n.link/(n.spring+n.link);
  next.spring+=n.fixed?n.link:r*n.spring;
  if(!n.fixed)next.rhs+=r*n.rhs;
 }
 for(let i=nodes.length-1;i>=0;i--){
  const n=nodes[i];
  if(!n.fixed)n.u=(n.rhs+n.link*(nodes[i+1]?.u??0))/(n.spring+n.link);
  if(!Number.isFinite(n.u))return false;
 }
 return true;
}

function sample({start,end,T,startNode,endNode},x,a) {
 const h=(end-start)*500/a;
 const z=Math.max(-h,Math.min(h,(x-start)*1000/a-h));
 const az=Math.abs(z),s=Math.exp(az-h);
 const C=1+Math.exp(-2*h),S=-Math.expm1(-2*h);
 const ch=s*(1+Math.exp(-2*az)),sh=Math.sign(z)*s*-Math.expm1(-2*az);
 const oneMinusCh=Math.expm1(z-h)*Math.expm1(-z-h)/C;
 const mean=(endNode.u+startNode.u)/2,diff=(endNode.u-startNode.u)/2;
 const u=x===start?startNode.u:x===end?endNode.u:T*oneMinusCh+mean*ch/C+diff*sh/S;
 const w=(mean-T)*sh/C+diff*ch/S;
 return {u,w};
}

// Between concentrated torques w'' = w/a². The peak of |w| is at an
// endpoint. For |u| and |T-u| also include the unique interior zero of w
// when it exists. Bisect scaled exponentials, never cosh(L/a) in isolation.
function extrema(parts,a) {
 const out=[];
 for(const p of parts){
  let x=p.start,y=p.end;
  const dx=sample(p,x,a).w,dy=sample(p,y,a).w;
  if(p.startNode===parts[0].startNode&&!p.startNode.fixed||
     p.endNode===parts.at(-1).endNode&&!p.endNode.fixed)continue;
  if(!dx||!dy||Math.sign(dx)===Math.sign(dy))continue;
  for(let i=0;i<56;i++){
   const mid=(x+y)/2,d=sample(p,mid,a).w;
   if(mid===x||mid===y)break;
   if(d===0){x=y=mid;break;}
   if(Math.sign(d)===Math.sign(dx))x=mid;
   else y=mid;
  }
  const position=(x+y)/2;
  if(position>p.start&&position<p.end)out.push(position);
 }
 return out;
}

// Include the union for all support cases: a frame is recovered before
// member review settings are applied. Each added cut must be queried from
// the original six-component force field, not an interpolated envelope.
export function hWarpingPeakCuts(row,section,material,rows) {
 const cuts=rows.filter(d=>!(d.x===0&&d.side==='left'||d.x===row.length&&d.side==='right'));
 if(!cuts.some(d=>Math.abs(d.T)>1e-8))return [];
 const found=new Set();
 for(const warping of ['free','restrained','fixed-free','free-fixed']){
  const field=hWarping(section,material,{...row,warping},cuts);
  if(!field.reason)for(const x of field.peaks())found.add(x);
 }
 return [...found].sort((a,b)=>a-b);
}

export function hWarping(section,material,spec,rows) {
 const {b,h,tw,tf,length,warping='unknown'}=spec;
 const E=material.E/1000,G=material.G/1000,J=section.J*1e12;
 const Cw=section.Cw==null?tf*b**3*(h-tf)**2/24:section.Cw*1e18;
 const a=Math.sqrt(E*Cw/(G*J));
 if(![b,h,tw,tf,length,E,G,J,Cw,a].every(positive)||2*tf>=h||tw>=b)
  return {reason:'STEEL_TORSION_GEOMETRY_REQUIRED'};
 if(!['unknown','free','restrained','fixed-free','free-fixed'].includes(warping))
  return {reason:'STEEL_TORSION_WARPING_REQUIRED'};
 const diagram=cells(rows,length);
 if(!diagram||!solve(diagram.parts,a,warping))return {reason:'STEEL_TORSION_DIAGRAM_REQUIRED'};
 const Wn=b*(h-tf)/4,Sw=tf*b**2*(h-tf)/16;
 const settings={shape:'H',method:'SCI P385 2.2–2.3',warping,b,h,tw,tf,J,Cw,a,
  segments:diagram.parts.length,scope:warping==='unknown'?'free-reference':'local-warping',
  CwBasis:section.Cw==null?'flanges':'section'};
 return {peaks:()=>extrema(diagram.parts,a),at(d){
  const uniform=diagram.parts.length===1&&(warping==='free'||warping==='unknown');
  const {u,w}=uniform?{u:d.T*1e6,w:0}:sample(diagram.at.get(d),d.x,a),Tw=d.T*1e6-u;
  const tauSV=Math.abs(u)*Math.max(tw,tf)/J;
  const tauW=Math.abs(Tw)*Sw/(tf*Cw),sigmaW=Math.abs(a*w)*Wn/Cw;
  return {...settings,torqueSV:u/1e6,torqueW:Tw/1e6,bimoment:-a*w/1e9,
   twistRate:u*1000/(G*J),tauSV,tauW,sigmaW};
 }};
}
