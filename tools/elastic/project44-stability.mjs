import assert from 'node:assert/strict';
import {evaluateConstrainedTangentStability} from '../../src/solver/pdelta/stability.js';
import {CANONICAL_CONSTRAINT_VERSION,reduceConstraintVector} from '../../src/solver/domain/constraintSystem.js';
import {compareChecks} from '../../src/design/project/scope.js';
import {momentControls,comparisonRow} from '../../src/report/danb/projectStability.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {projectReport} from '../../src/report/danb/projectReport.js';

// Dense lower-triangle oracle. Nothing is dropped for zeros or bandwidth.
function verify(K,free,referenceMatrix=K,dofKinds){
 const got=evaluateConstrainedTangentStability(K,free,{referenceMatrix,dofKinds});
 const sym=M=>free.map(i=>free.map(j=>.5*((Number(M[i]?.[j])||0)+(Number(M[j]?.[i])||0))));
 const translation=i=>dofKinds?dofKinds[i]==='translation':i%6<3;
 const R=sym(referenceMatrix),A=sym(K),scale=value=>Math.max(1e-30,
  ...free.map((i,k)=>translation(i)===value?Math.abs(R[k][k]||0):0));
 const t=scale(true),r=scale(false);
 const scales=free.map(i=>Math.sqrt(translation(i)?t:r));
 const L=free.map(()=>free.map(()=>0)),D=[];
 let stable=true;
 for(let i=0;i<A.length;i++){
  let p=A[i][i]/(scales[i]*scales[i]);
  for(let k=0;k<i;k++)p-=L[i][k]**2*D[k];
  D.push(p);
  if(!Number.isFinite(p)||p<=1e-9){stable=false;break;}
  L[i][i]=1;
  for(let j=i+1;j<A.length;j++){
   let x=A[j][i]/(scales[j]*scales[i]);
   for(let k=0;k<i;k++)x-=L[j][k]*L[i][k]*D[k];
   L[j][i]=x/p;
  }
 }
 assert.deepEqual(got.scaledPivots,D);
 assert.equal(got.stable,stable);
 assert.deepEqual(got.dimensionalScales,{translation:t,rotation:r});
}
for(const n of [1,3,6,15,37,83,137,250]){
 const labels=Array.from({length:n},(_,i)=>i);
 const K=labels.map(i=>labels.map(j=>i===j?n+1:(i+j)%4===0?Math.sin((i+1)*(j+3)):0));
 const ref=K.map((row,i)=>row.map((x,j)=>i===j?x*(i%2?13:5):x));
 const free=labels.filter(i=>i%7!==6).reverse();
 verify(K,free);
 verify(K,free,ref,labels.map(i=>i%3?'rotation':'translation'));
 const unstable=structuredClone(K);
 unstable[0][0]=-1;
 verify(unstable,free,ref);
 const transform=labels.map(i=>free.map((j,k)=>i===j?1:(i+k)%7===0?Math.sin(i-k):0));
 if(n>10)delete transform[8][3];
 const v=labels.map(i=>i%9?Math.cos(i):0);
 const w=free.map(()=>0);
 transform.forEach((row,i)=>row.forEach((z,j)=>{w[j]+=z*Number(v[i]||0);}));
 const c={ok:true,version:CANONICAL_CONSTRAINT_VERSION,fullDofCount:n,transform};
 assert.deepEqual(reduceConstraintVector(c,v),w);
 assert.throws(()=>reduceConstraintVector(c,[Infinity,...v.slice(1)]),{code:'CONSTRAINT_VALUE_NONFINITE'});
}
verify([[1,0,Infinity],[0,1,0],[Infinity,0,1]],[0,1,2]);
verify([[Number.MAX_VALUE]],[0]);
verify([[1,0],[0,1e-11]],[0,1]);
assert.ok(evaluateConstrainedTangentStability([],[]).stable);

const before={entityId:'B',comboId:'G',checkId:'rc-confinement',category:'concrete',status:'NG',ratio:1.3,methodReviewRequired:true};
const after={...before,status:'OK',ratio:.9};
const pending=compareChecks([before],[after]);
assert.equal(pending.improved.length+pending.regressions.length,0);
assert.equal(pending.deferred.length,1);
assert.equal(compareChecks([{...before,methodReviewRequired:false}],[after]).regressions.length,1);
assert.equal(compareChecks([before],[{...after,ratio:null}]).regressions.length,1);
assert.equal(compareChecks([before],[{...after,methodReviewRequired:false}]).improved.length,1);
const {model,basis}=projectBay({planar:true,span:5.4});
model.analysisSettings.pDeltaMethod='direct';
model.analysisSettings.includeGeometricStiffness=true;
const req=projectRequest(model,{analysis:'kds',basis});
const result=verifyProject(await runProject(req),req);
const q=momentControls(result.base);
assert.ok(q.cases>0&&q.failed>0&&q.zero>0&&q.groups.length>0);
for(const g of q.groups){
 const d=g.control.governing;
 assert.ok(d.excess>d.tolerance);
 assert.equal(comparisonRow(g.control)[0],g.control.axis);
 if(Math.abs(d.firstOrder)<=1e-9)assert.equal(comparisonRow(g.control)[4],'—');
 else assert.equal(d.ratio,Math.abs(d.secondOrder)/(1.4*Math.abs(d.firstOrder)));
}
const html=projectReport(result).pages.join('');
assert.ok(html.includes('1차와 2차 모멘트의 동일 위치 비교')&&html.includes('부재별 2차 모멘트 초과 위치'));
console.log('Dense stability pivots, constraint loads, method review and direct project comparison verified.');
