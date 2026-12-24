// Supplemental pressure on the 52 restricted, linear combinations only.
// Recover the shifted earthquakes two ways. Never superpose direct solutions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function writeBearing(fit,off,out){
 const product=p=>import(pathToFileURL(resolve('src',p+'.js')).href);
 const {stableHash}=await product('core/stableHash');
 const {bearingCombinations}=await product('design/rc31/rc34Bearing');
 const {pressurePlane}=await product('design/rc31/rc34Pressure');
 const read=(dir,p)=>JSON.parse(fs.readFileSync(join(dir,p+'.json')));
 const {digest,...meta}=read(out,'inputs');
 assert.equal(stableHash(meta),digest);
 const {cases,sourceHash,positions}=meta;
 const shifted=read(off,'offsets'),linear=read(fit,'linear');
 assert.equal(sourceHash,shifted.sourceHash);assert.equal(sourceHash,linear.sourceHash);
 const refs=new Map([...linear.responses,...linear.extra].map(r=>[r.id,r]));
 const data=Object.fromEntries(Object.keys(cases).map(k=>[k,[]]));
 const loadCases=bearingCombinations();
 assert.equal(loadCases.length,52);
 const vectors=[];
 let forceError=0;
 const compare=(x,y)=>{forceError=Math.max(forceError,...x.map((v,i)=>Math.abs(v-y[i])));};
 for(const node of linear.responses[0].reactions.map(r=>r.node)){
  function vector(r){
   const v=r.reactions.find(p=>p.node===node);
   return ['rx','ry','rz','rmx','rmy','rmz'].map(k=>v[k]);
  }
  const [D,DL,G]=['D-ONLY','SLS-DL','SLS-G'].map(k=>vector(refs.get(k)));
  const pure=(k,t)=>{
   if(!t)return vector(refs.get(k));
   const trial=prefix=>vector(shifted.rows.find(r=>r.pattern===k&&r.offset===t&&r.comboId.startsWith(prefix+'-')).linear);
   const min=trial('MIN'),max=trial('MAX');
   const force=max.map((v,i)=>v-DL[i]-.2*D[i]);
   compare(force,min.map((v,i)=>v-.9*D[i]));
   return force;
  };
  for(const k of ['EX','EY','EX-NEG','EY-NEG']){
   const minus=pure(k,-.05),plus=pure(k,.05);
   compare(pure(k,0),plus.map((v,i)=>(v+minus[i])/2));
  }
  for(const {d,l,s,pattern,offset,k,comboId} of loadCases){
   const hForce=pattern?pure(pattern,offset):[];
   const reaction=D.map((v,i)=>(d-l)*v+(l-s)*DL[i]+s*G[i]+(pattern?k*hForce[i]:0));
   const [hx,hy,p,mx,my,mz]=reaction;
   vectors.push({comboId,node,reaction});
   for(const [name,dims] of Object.entries(cases)){
    const [B,L,h]=dims.map(n=>n/1000);
    const N=p+d*2.4*9.80665*h*B*L;
    for(const [x,y] of positions){
     const Mx=mx-h*hy+y*p/1000,My=my+h*hx-x*p/1000,Mz=mz+(x*hy-y*hx)/1000;
     const {qMinKPa,qMaxKPa,partial}=pressurePlane(B,L,N,Mx,My);
     assert(!partial&&qMinKPa>0,[name,comboId,node,x,y,'compression contact',qMinKPa].join(' '));
     data[name].push({comboId,node,dxMm:x,dyMm:y,N,Mx,My,Mz,qMinKPa,qMaxKPa,partial});
    }
   }
  }
 }
 assert(forceError<1e-7&&vectors.length===312&&Object.values(data).every(z=>z.length===1560));
 const record={sourceHash,forceError,vectors,data,designTransferAllowed:false,soilApproved:false};
 fs.writeFileSync(join(out,'bearing.json'),JSON.stringify({...record,digest:stableHash(record)})+'\n',{flag:'wx'});
}
