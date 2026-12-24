// The frame speed-up must preserve full-precision transforms and pivot order.
import assert from 'node:assert/strict';
import {CANONICAL_CONSTRAINT_VERSION,reduceConstraintMatrix} from '../src/solver/domain/constraintSystem.js';
import {evaluateConstrainedTangentStability} from '../src/solver/pdelta/stability.js';
const matrix=(n,m,make)=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>make(i,j)));
const transpose=a=>matrix(a[0].length,a.length,(i,j)=>a[j][i]);
const mul=(a,b)=>matrix(a.length,b[0].length,(i,j)=>a[i].reduce((s,x,k)=>s+x*b[k][j],0));
function densePivots(K){
 const n=K.length,L=matrix(n,n,()=>0),d=[];
 const scale=Math.sqrt(Math.max(...K.map((row,i)=>Math.abs(row[i]))));
 for(let i=0;i<n;i++){
  for(let j=i;j<n;j++){
   let v=(K[j][i]+K[i][j])*.5/(scale*scale);
   for(let k=0;k<i;k++)v-=L[j][k]*L[i][k]*d[k];
   if(i===j){
    d.push(v);
    if(v<=1e-9||!Number.isFinite(v))return d;
   }else L[j][i]=v/d[i];
  }
 }
 return d;
}
for(const n of [127,128,166]){
 const k=matrix(n,n,(i,j)=>i===j?20+i%17:Math.abs(i-j)<4?Math.cos(i+j):0);
 for(const m of [19,n-7]){
  const t=matrix(n,m,(i,j)=>i===0?0:i%m===j?1:j===0?-1e-14:j===2?(i%4-2)/7:0);
  if(m===19)t[1].fill(1/7); // dense fallback
  const input={ok:true,version:CANONICAL_CONSTRAINT_VERSION,storage:'dense-transform-and-sparse-rows',
   fullDofCount:n,reducedDofCount:m,transform:t,rows:[]};
  const exact=mul(transpose(t),mul(k,t));
  const actual=reduceConstraintMatrix(input,k);
  assert.deepEqual(actual,exact);
  const dofs=actual.map((_,i)=>i);
  for(const factor of [1,0,-1]){
   const a=actual.map(r=>r.slice());
   a[m-2][m-2]*=factor;
   const p=densePivots(a);
   const s=evaluateConstrainedTangentStability(a,dofs,{dofKinds:Array(m).fill('translation')});
   assert.deepEqual(s.scaledPivots,p);
   assert.equal(s.stable,p.length===m&&p.at(-1)>1e-9);
  }
  const bad=k.map(row=>row.slice());bad[0][0]=Infinity;
  assert.throws(()=>reduceConstraintMatrix(input,bad),{code:'CONSTRAINT_VALUE_NONFINITE'});
 }
}
console.log('PASS exact congruence reduction and stable/unstable scaled pivots at transform threshold');
