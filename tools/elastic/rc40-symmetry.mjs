// Check y -> 6.8-y reflection in the reduced frame and force recovery.
import assert from 'node:assert/strict';
import {trial40,C40} from './rc40-model.mjs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {matMul,matVec,matTrans} from '../../src/solver/linear3dElement.js';
const {max,abs,min}=Math,m=trial40(),f=frame35(m),cases=studyCases(m,true);
assert.equal(frameHash(m),C40);
const basic=new Set(m.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
const mirror=new Map([...f.nodes.values()].map(a=>[a.id,[...f.nodes.values()].find(b=>a.x===b.x&&a.z===b.z&&a.y+b.y===6.8&&a.support===b.support).id]));
const I=Array.from({length:63},(_,i)=>Array.from({length:63},(_,j)=>+(i===j)));
const R=I.map(r=>r.map(()=>0));
for(const {nodeIds}of m.diaphragms){
 const {d}=f.map.get(nodeIds[0]);
 assert.equal(f.nodes.get(nodeIds[0]).y,0);
 R[d][d]=1;R[d][d+2]=-6.8;R[d+1][d+1]=R[d+2][d+2]=-1;
 for(const k of nodeIds){
  const u=f.map.get(k),v=f.map.get(mirror.get(k));
  R[u.z][v.z]=1;R[u.z+1][v.z+1]=-1;R[u.z+2][v.z+2]=1;
 }
}
const trans=matTrans(R);
const norm=a=>max(...a.map(abs)),gap=(a,b)=>norm(a.map((v,i)=>v-b[i]));
assert.deepEqual(matMul(R,R),I);
const Kr=matMul(trans,matMul(f.K,R));
const dK=max(...f.K.map((row,i)=>gap(row,Kr[i])))/max(...f.K.map(norm));
assert(dK<1e-14);
const links=new Map();
for(const a of f.elements){
 const match=f.elements.filter(b=>[mirror.get(a.m.n1),mirror.get(a.m.n2)].every(id=>id===b.m.n1||id===b.m.n2));
 assert.equal(match.length,1);
 const b=match[0];
 assert.deepEqual(a.properties,b.properties);
 assert.equal(a.L,b.L);
 assert.equal(a.shear.phiY,b.shear.phiY);assert.equal(a.shear.phiZ,b.shear.phiZ);
 links.set(a.m.id,b.m.id);
}
const out=[];
for(const n of [4,8,16]){
 const sym=[];let large=0,tiny=0,base=0,pairs=0,maxRatio=0,minFirst=Infinity;
 let dForce=0,dP=0,dU=0,dEnd=0,firstOther=Infinity,reverse=0;
 for(const c of cases){
  const {first,direct,loads}=solve35(f,c,n);
  const {all,udl}=loads;
  const err=gap(matVec(trans,all),all);
  const isSym=err<1e-8&&[...udl].every(([a,w])=>udl.get(links.get(a))===w);
  if(isSym){
   assert.equal(c.offset,0);sym.push(c.comboId);dForce=max(dForce,err);
   for(const x of [first,direct])dU=max(dU,gap(matVec(R,x.u),x.u));
  }else firstOther=min(firstOther,err);
  for(const {m:{id}}of f.columns){
   if(isSym)for(const x of [first,direct]){
    const a=x.end.get(id),b=x.end.get(links.get(id));
    dP=max(dP,abs(a[0]-b[0]));
    dEnd=max(dEnd,abs(a[4]+b[4]),abs(a[10]+b[10]));
   }
   for(const i of [4,10,5,11]){
    const a=first.end.get(id)[i],b=direct.end.get(id)[i],u=abs(a),v=abs(b);
    const centre=isSym&&i%6===4&&links.get(id)===id;
    assert.equal(max(u,v)<1e-9,centre);
    if(centre){
     tiny++;large=max(large,u,v);if(c.offset===0&&basic.has(c.comboId))base++;
    }else{
     assert(v<=1.05*u);pairs++;maxRatio=max(maxRatio,v/u);minFirst=min(minFirst,u);if(a*b<=0)reverse++;
    }
   }
  }
 }
 assert.deepEqual([sym.length,tiny,base,pairs,reverse],[22,264,60,6936,0]);
 assert(large<1e-10&&dForce<1e-10&&dP<1e-8&&dU<1e-9&&dEnd<1e-8);
 out.push({n,dK,dForce,dP,dU,dEnd,firstOther,largestTiny:large,tiny,basicTiny:base,minFirst,maxRatio,sym});
}
console.log(JSON.stringify({source:C40,waiverApplied:false,sourceRowsReclassified:0,designTransferAllowed:false,out}))
