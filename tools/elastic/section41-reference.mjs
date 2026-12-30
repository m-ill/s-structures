// Independent scalar checks for redacted numeric inputs. No production
// imports. Diagnostic hypotheses never feed a member or optimizer verdict.
// Units: mm, mm², MPa, kN, kN.m. One layer per face, no axial load.
import {pathToFileURL} from 'node:url';
const positive=values=>values.every(v=>Number.isFinite(v)&&v>0&&v<1e9);
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));

export function uniaxialReference({b,h,fc,fy,area,oppositeArea,depth:d,oppositeDepth:dp}){
 if(!positive([b,h,fc,fy,area,oppositeArea,d,dp])||fc<18||fc>40||fy>600||
    dp>=h/2||d<=h/2||d>=h||area+oppositeArea>=b*h)throw Error('REFERENCE_SCOPE');
 const alpha=.85,beta=.8,Es=200000,ecu=.0033,ey=fy/Es;
 const force=area*fy,block=alpha*fc*beta*b;
 // KDS 14 20 20 4.1.1(1)-(4),(8) and 4.1.2. These probes require
 // yielding at the designated tension face. Keep the force residual.
 function result(c,Cs){
  const et=ecu*(d/c-1),C=block*c,limit=fy<=400?.005:2.5*ey;
  if(et<ey)throw Error('REFERENCE_TENSION_YIELD_REQUIRED');
  const phi=et>=limit?.85:.65+.2*(et-ey)/(limit-ey);
  return {c,et,phi,secondaryKN:Cs/1000,imbalance:1-(C+Cs)/force,
   capacity:phi*(C*(d-beta*c/2)+Cs*(d-dp))/1e6};
 }
 const secondary=(c,inside)=>oppositeArea*(
  clamp(Es*ecu*(1-dp/c),-fy,fy)-(inside?alpha*fc:0));
 // A point bar entering the block changes displaced concrete by a
 // finite amount. Find both smooth roots independently and keep only
 // solutions that agree with their assumed block membership.
 const roots=[];
 for(const inside of [false,true]){
  let lo=0,hi=d;
  for(let i=0;i<70;i++){
   const c=(lo+hi)/2;
   if(block*c+secondary(c,inside)>force)hi=c;else lo=c;
  }
  const c=(lo+hi)/2;
  if((dp<=beta*c)!==inside)continue;
  const r=result(c,secondary(c,inside));
  if(Math.abs(r.imbalance)<1e-10)roots.push(r);
 }
 if(!roots.length)throw Error('REFERENCE_EQUILIBRIUM');
 const single=result(force/block,0);
 // Independent variants for explaining printed differences. The last
 // assumes a one-sided stopping window and can violate equilibrium.
 // These are NOT code rules or a claim about another program's internals.
 function clip(window){
  let lo=0,hi=d,c,Cs;
  for(let i=0;i<70;i++){
   c=(lo+hi)/2;
   Cs=Math.max(0,secondary(c,dp<=beta*c));
   if(block*c+Cs>force)hi=c;
   else if(block*c+Cs<(1-window)*force)lo=c;
   else break;
  }
  return c<=dp?single:result(c,Cs);
 }
 return {roots,single,compressionOnly:clip(0),stoppingHypothesis:clip(.01),
  designTransferAllowed:false};
}

// Diagnostic pitch alternatives. The caller must establish structural
// system, location, design force and the edition of the governing code.
export function pitchReference({b,d,db,dt,fc,fyt,Av,spacing,V}){
 if(!positive([b,d,db,dt,fc,fyt,Av,spacing])||fc<18||fc>90||fyt>500||
    !Number.isFinite(V)||V<0)throw Error('REFERENCE_SHEAR_SCOPE');
 const root=Math.min(Math.sqrt(fc),8.4),vc=root*b*d/6000;
 const vs=Math.min(Av*fyt*d/spacing/1000,.2*(1-fc/250)*fc*b*d/1000);
 const limit=v=>Math.min(d/2,600)*(v>root*b*d/3000?.5:1);
 return {phiVc:.75*vc,phiVs:.75*vs,phiVn:.75*(vc+vs),provided:limit(vs),
  demand:limit(Math.max(0,V/.75-vc)),endHoop:Math.min(d/4,8*db,24*dt,300),
  designTransferAllowed:false};
}

// Pipe one numeric JSON object on stdin. The CLI reads no project files.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const probe=process.argv[2]==='flexure'?uniaxialReference:process.argv[2]==='pitch'?pitchReference:null;
  if(!probe)throw Error('Expected flexure or pitch');
  let source='';
  for await(const chunk of process.stdin){
   if(source.length+chunk.length>8192)throw Error('REFERENCE_INPUT_LIMIT');
   source+=chunk;
  }
  console.log(JSON.stringify(probe(JSON.parse(source)),null,2));
 }catch(error){
  console.error(error instanceof SyntaxError?'REFERENCE_JSON_REQUIRED':error.message);
  process.exitCode=1;
 }
}
