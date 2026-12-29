// Screening only. An interior first-order zero is neither sufficient nor
// necessary evidence to reclassify an exceedance. No structural approval.
import assert from 'node:assert/strict';
import {C40,trial40} from './rc40-model.mjs';
import {C39,dims39,trial39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {RC31_PRELIMINARY} from '../../src/design/rc31/model.js';
import {baseRcFrame} from '../../src/design/rc31/profile.js';
import {studyCases,studyOptions} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';

const {min,max,abs,floor}=Math,n=63,c=18,F=Float64Array;
const initial=trial40(),ref=frame35(initial);
assert.equal(frameHash(initial),C40);
assert.deepEqual(ref.K,frame35(trial39()).K);
const cases=studyCases(initial).slice(0,c),loads=cases.map(t=>solve35(ref,t,1).loads);
const prior=frameScope(trial39(),C39,{extended:false}).direct.ledger.filter(t=>t.over);
const keys=new Set(prior.map(t=>t.member+'/'+t.combo));
assert.equal(keys.size,686);
function group(id){
 return id[0]==='C'?0:1+3*(id[2]-1)+(id[1]==='Y'?2:Number(id[3]==='1'));
}
const def=[0,...dims39.flatMap(([w,h,y,k])=>[[w,h],[w,h],[y,k]])];
const dims=(g,i)=>[def[g][0]+5*(i%5),def[g][1]+(g===6&&i>=5?5:0)];
function shape(a){
 const opt={...RC31_PRELIMINARY,...studyOptions('R35'),columnWidth:.9,roofHead:.12};
 for(const [id,v]of Object.entries(opt.beamDimensions))[v.B,v.H]=dims(group(id),a[group(id)]);
 const m=baseRcFrame(opt);
 m.analysisSettings=initial.analysisSettings;
 for(const e of m.members){
  e.localAxis={roll:0,strongAxis:'z'};e.releases={i:'rigid',j:'rigid'};
 }
 return m;
}
const D=F.from(cases,t=>t.combo.factors.D),raw=new F(n*c),seismic=new F(n*c);
for(let i=0;i<n;i++)for(let j=0;j<c;j++){
 raw[i*c+j]=loads[j].all[i];
 if(Object.keys(cases[j].combo.factors).some(k=>k.startsWith('E')))seismic[i*c+j]=loads[j].lateral[i];
}
function sparse(a){
 const u=[];
 for(let i=0;i<a.length;i++)if(a[i])u.push(i,a[i]);
 return F.from(u);
}
const z=[3.6,6.6,9.6];
function part(frame,g,index){
 const K=new F(n*n),df=new F(n),members=[];
 let weight=0;
 for(const {m,kb,bt,L,col}of frame.elements)if(group(m.id)===g){
  for(let i=0;i<n;i++)for(let k=0;k<12;k++)if(bt[i][k])
   for(let j=0;j<=i;j++)K[i*n+j]+=bt[i][k]*kb[k][j];
  let h=null;
  if(!col){
   const [w,d]=dims(g,index),[w0,d0]=def[g],dw=24*(w*(d-150)-w0*(d0-150))/1e6;
   for(let i=0;i<n;i++)df[i]-=dw*((bt[i][1]+bt[i][7])*L/2+(bt[i][5]-bt[i][11])*L**2/12);
   weight+=24*w*(d-150)*L/1e6;
   h=F.from(loads,(r,j)=>(r.udl.get(m.id)+dw*D[j])*L**2/2);
  }
  const indices=cases.flatMap((t,i)=>keys.has(m.id+'/'+t.comboId)?[i]:[]);
  members.push({id:m.id,indices,h,rows:(col?[5,11,4,10]:[5,11]).map(k=>sparse(kb[k]))});
 }
 return {K:sparse(K),df:sparse(df),weight,members};
}
const options=Array.from({length:10},()=>[]);
options[0].push(part(ref,0,0));
for(let i=0;i<10;i++){
 const frame=frame35(shape(Array(10).fill(i)));
 for(let g=1;g<=9;g++)if(i<5||g===6)options[g].push(part(frame,g,i));
}
const wk=(a,t)=>(t===2?6:8)*36+6*24*.9**2*[3.3,3,1.62][t]+
 a[1+t*3].weight+a[2+t*3].weight+a[3+t*3].weight;
const original=options.map(v=>v[0]);
const w0=z.map((_,t)=>wk(original,t)),sum=a=>a[0]+a[1]+a[2],sumZ=a=>a[0]*z[0]+a[1]*z[1]+a[2]*z[2];
const K=new F(n*n),u=new F(n*c),delta=new F(n),w=new F(3),moms=new F(4*c);
function solve(a){
 K.fill(0);delta.fill(0);
 for(let g=0;g<10;g++){
  const {K:k,df:f}=a[g];
  for(let i=0;i<k.length;i+=2)K[k[i]]+=k[i+1];
  for(let i=0;i<f.length;i+=2)delta[f[i]]+=f[i+1];
 }
 for(let t=0;t<3;t++)w[t]=wk(a,t);
 const scale=sum(w)/sum(w0)*sumZ(w0)/sumZ(w);
 for(let i=0;i<n;i++){
  const p=floor(i/21),r=scale*w[p]/w0[p]-1;
  for(let j=0;j<c;j++)u[i*c+j]=raw[i*c+j]+D[j]*delta[i]+r*seismic[i*c+j];
 }
 // In-place LDL^T, solving all 18 right hand sides at once.
 for(let i=0;i<n;i++){
  const k=i*n,d=i*c;
  for(let j=0;j<i;j++){
   const v=K[k+j];if(!v)continue;
   const q=j*n,s=j*c,b=v*K[q+j];
   for(let t=j+1;t<i;t++)K[k+t]-=v*K[t*n+j];
   K[k+i]-=b*v;K[k+j]=b;
   for(let r=0;r<c;r++)u[d+r]-=b*u[s+r];
  }
  if(!(K[k+i]>0))throw Error('nonpositive pivot');
  K[k+i]=1/K[k+i];
 }
 for(let i=n-1;i>=0;i--){
  const k=i*n,d=i*c;
  for(let r=0;r<c;r++)u[d+r]*=K[k+i];
  for(let j=i+1;j<n;j++){
   const v=K[j*n+i];if(!v)continue;
   for(let r=0;r<c;r++)u[d+r]-=v*u[j*c+r];
  }
 }
}
let low=Infinity,at=null,checked=0,maxDelta=0;
function scan(a,code,check){
 solve(a);
 let trials=0;
 for(let g=0;g<10;g++)for(const p of a[g].members){
  moms.fill(0);
  for(let t=0;t<p.rows.length;t++){
   const row=p.rows[t];
   for(let j=0;j<row.length;j+=2){
    const s=row[j]*c,b=row[j+1];
    for(let r=0;r<c;r++)moms[t*c+r]+=b*u[s+r];
   }
  }
  for(let j=0;j<p.indices.length;j++){
   const i=p.indices[j],h=p.h?p.h[i]:0;
   const x=-moms[i]-h/6,y=moms[c+i]-h/6;
   let score;
   if(!p.h){
    const v=moms[2*c+i],q=-moms[3*c+i];
    score=max(min(max(x,y),-min(x,y)),min(max(v,q),-min(v,q)));
   }else{
    const t=(y-x+h)/(2*h);
    score=min(-min(x,y),t>0&&t<1?x+t*(y-x+h*(1-t)):max(x,y));
   }
   if(check){
    const v=check[i].get(p.id);
    maxDelta=max(maxDelta,abs(x+v[5]),abs(y-v[11]),abs(moms[2*c+i]-v[4]),abs(moms[3*c+i]-v[10]));
   }
   if(score<low){low=score;at={code,id:p.id,combo:cases[i].comboId};}
   if(!(score>1e-8))throw Error('full reanalysis needed '+JSON.stringify({code,id:p.id,i,score}));
   trials++;
  }
 }
 assert.equal(trials,686);
 checked+=trials;
}
const decode=i=>options.map(v=>{const t=i%v.length;i=floor(i/v.length);return t;});
const choose=i=>decode(i).map((v,k)=>options[k][v]);
const size=options.reduce((s,v)=>s*v.length,1);
assert.equal(size,3906250);
// Check signed member end moments using the unmodified production solver.
for(const i of [0,1,12345,153629,760001,1105083,2028629,2350012,size-1]){
 const m=shape(decode(i)),frame=frame35(m);
 scan(choose(i),i,studyCases(m).slice(0,c).map(t=>solve35(frame,t,1).first.end));
}
assert(maxDelta<1e-8);
const start=Number(process.argv[2]??0),end=Number(process.argv[3]??size);
assert(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=size);
low=Infinity;checked=0;at=null;
for(let i=start;i<end;i++)scan(choose(i),i);
assert.equal(checked,686*(end-start));
console.log(JSON.stringify({source:C40,start,end,checked,maxDelta,low,at,shape:decode(at.code).slice(1).map((i,k)=>dims(k+1,i)),
 sourceRowsReclassified:0,designTransferAllowed:false}));
