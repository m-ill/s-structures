import assert from 'node:assert/strict';
import {createKdsSectionEvaluator,evaluateKdsSection} from '../../src/design/rc/kdsStrength.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b)),a+' vs '+b);
const light={b:300,h:600,u:65,fc:27,A:387.1,n:5};
const heavy={b:700,h:350,u:70,fc:18,A:794.2,n:8};

// Independent axial reference in mm and N. Prescribe which face compresses.
// Integrate a rectangular strip and two steel layers. Bisect on moment alone.
function axial({b,h,u,fc,A,n},bottom,lo,hi){
 const dir=bottom?-1:1;
 function result(c){
  const a=Math.min(h,.8*c),S=.85*fc;
  let N=-b*a*S,M=N*(h-a)/2,et=-Infinity;
  for(const [d,num] of [[u,bottom?n:2],[h-u,bottom?2:n]]){
   const e=.0033*(d/c-1);
   const f=A*num*(Math.max(-400,Math.min(400,200000*e))+(d<=a?S:0));
   N+=f;M+=f*(h/2-d);et=Math.max(et,e);
  }
  const phi=.65+.20*Math.max(0,Math.min(1,(et-.002)/.003));
  return {N:N*phi/1000,M:M*dir/1e6,c:c/1000,phi};
 }
 assert.ok(result(lo).M*result(hi).M<0);
 for(let j=0;j<65;j++){
  const mid=(lo+hi)/2;
  if(result(lo).M*result(mid).M<=0)hi=mid;else lo=mid;
 }
 const ref=result((lo+hi)/2);
 close(ref.M,0);
 const As=(n+2)*A;
 const max=bottom?.85*400*As/1000:.52*(.85*fc*(b*h-As)+400*As)/1000;
 return {...ref,max,capacity:Math.min(max,Math.abs(ref.N))};
}

function input({b,h,u,fc,A,n},sign,rotate){
 const bars=[];
 for(const [y,count] of [[h/2-u,2],[u-h/2,n]])for(let i=0;i<count;i++){
  const z=(b/2-u)*(2*i-count+1)/(count-1),a=sign*y/1000,t=z/1000;
  bars.push({y:rotate?t:a,z:rotate?a:t,area:A/1e6});
 }
 const section={B:(rotate?h:b)/1000,H:(rotate?b:h)/1000};
 return [section,bars,{fc,fy:400,Es:200000}];
}

export function axialCases(){
 const cached=createKdsSectionEvaluator({reuseSaturatedCompression:true});
 let count=0;
 function run(geometry,N,Mz=0){
  const args=[...geometry,{N,My:0,Mz}];
  const r=evaluateKdsSection(...args);
  assert.deepEqual(cached(...args),r);
  assert.equal(r.designTransferAllowed,false);
  ++count;
  return r;
 }
 const T=axial(light,true,40,50),C=axial(light,false,710,770),D=axial(heavy,false,380,420);
 close(T.capacity,568.112624825683);
 close(C.capacity,2679.4000402);
 close(D.capacity,3346.756709010865);
 assert.ok(T.capacity<T.max&&D.capacity<D.max&&C.capacity===C.max);
 for(const [s,ref] of [[light,T],[light,C],[heavy,D]])for(const sign of [-1,1])for(const rotate of [false,true]){
  const geometry=input(s,sign,rotate);
  for(const delta of [-1e-5,1e-5]){
   const N=Math.sign(ref.N)*(ref.capacity+delta),r=run(geometry,N);
   assert.equal(r.status,delta>0?'NG':'OK');
   close(r.capacity,ref.capacity);
   if(ref===C&&delta>0){
    assert.equal(r.reason,'TIED_AXIAL_CAP_EXCEEDED');
    continue;
   }
   close(r.axialEquilibrium.N,ref.N);
   close(r.axialEquilibrium.c,ref.c);
   close(r.axialEquilibrium.residual,0);
  }
 }
 const p=input(light,1,false);
 assert.equal(run(p,800).status,'NG');
 for(const Mz of [1e-8,-1e-8]){
  const bad=run(p,800,Mz),ok=run(p,450,Mz);
  assert.equal(bad.status,'NOT_CHECKED');
  assert.equal(bad.reason,'CENTRIC_AXIAL_INTERCEPT_OUTSIDE_RAY_SCOPE');
  assert.equal(ok.status,'OK');close(ok.centricCapacityKN,T.capacity);
 }
 const skew=input(light,1,false);
 skew[1][0].z+=.002;
 for(const N of [-500,500]){
  const r=run(skew,N);
  assert.equal(r.status,'NOT_CHECKED');
  assert.equal(r.reason,'CENTRIC_AXIAL_EQUILIBRIUM_UNRESOLVED');
 }
 // Reuse of an equilibrium result must not survive mutations, a material
 // change, or a different displaced area, even with identical active steel.
 p[1][0].physicalArea=1.1*p[1][0].area;
 assert.equal(run(p,-500).status,'NOT_CHECKED');
 assert.equal(run(p,500).status,'NOT_CHECKED');
 p[1][0].physicalArea=p[1][0].area;
 p[2].fc=45;
 assert.equal(run(p,-500).status,'NOT_CHECKED');
 p[2].fc=27;
 close(run(p,500).capacity,T.capacity);
 return count;
}
