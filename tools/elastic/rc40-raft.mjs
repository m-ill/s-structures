// node tools/elastic/rc40-raft.mjs [--ritz]. Synthetic only, kN and m.
import assert from 'node:assert/strict';
import {trial39,C39} from '../../src/design/rc39/model.js';
import {ledger39} from '../../src/design/rc39/ledger.js';
import {foundation39} from '../../src/design/rc39/foundation.js';
import {soil39,plate39} from '../../src/design/rc39/foundationField.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {resolveMaterialRecord} from '../../src/materials/registry.js';
import {comparePlate39} from './rc39-foundation-ritz.mjs';
import {trial40,C40} from './rc40-model.mjs';
import {frame40} from './rc40-frame.mjs';
import {development40} from './rc40-development.mjs';
import {columns} from './rc40-cage.mjs';

const {abs,min,max,sqrt,hypot}=Math,near=(x,y)=>assert(abs(x-y)<1e-8);
const fc=40,bearing=.65*.85*fc*1000,shear=.75*min(.2*fc,3.3+.08*fc,11)*1000;
const shifts=[[0,0],[-1,-1],[-1,1],[1,-1],[1,1]];
function ledger(model,hash,solve){
 const run=ledger39(model);
 return run.finish(solve(model,hash,{observe:run.observe}));
}
function rows(model,native){
 const sites=new Map(model.nodes.filter(n=>n.support==='fixed').map(n=>[n.id,n]));
 return studyCases(model,true).flatMap(({comboId,offset,combo})=>{
  const key=comboId+'|'+Math.round(offset*100);
  return ['direct','sway'].map(method=>{
   const posts=Object.entries(native.cases[key][method].supports).map(([id,F])=>{
    const n=sites.get(id);
    assert(n.z===0&&F[2]>0&&F.every(Number.isFinite));
    return {id,F,x:n.x-2.3,y:n.y-3.4};
   });
   assert(posts.length===6);
   return {id:method+'/'+key,D:combo.factors.D,posts};
  });
 });
}

// Disjoint bearing square and shear rings. Use C40 steel properties.
// All projections may move independently by t per axis. Hold a small
// central square even if the available outer ring radius shrinks.
function post(states,t){
 const bars=columns().map(b=>({x:b.x/1000,y:b.y/1000,db:b.diameter/1000,A:b.area/1e6}));
 const sum=f=>bars.reduce((s,b)=>s+b.A*f(b),0);
 const area=sum(()=>1),I=sum(b=>b.x*b.x);
 near(area,.0081716);near(I,sum(b=>b.y*b.y));near(sum(b=>b.x*b.y),0);
 near(sum(b=>b.x),0);near(sum(b=>b.y),0);
 const e=sqrt(2)*t,loss=sqrt(area)*e;
 const flex=sqrt(I)-loss,torsion=sqrt(2*I)-loss;
 let core=.45,ring=Infinity,R=0;
 for(const b of bars){
  const half=min(...bars.filter(q=>q!==b).map(q=>hypot(b.x-q.x,b.y-q.y)/2));
  const r=max(abs(b.x),abs(b.y)),out=min(half-e,.45-r-t);
  assert(out>b.db);
  core=min(core,r-t-min(half,.45-r));
  ring=min(ring,Math.PI*(out*out-b.db*b.db));
  R=max(R,hypot(b.x,b.y)+2*e);
 }
 assert(core>0&&flex>0);
 const A=max(...bars.map(b=>b.A));
 let steel=0,contact=0,compression=0,at;
 for(const row of states)for(const {F:[x,y,w,M,N,T],id}of row.posts){
  const V=hypot(x,y),q=V/area+R*(abs(T)+e*V)/torsion**2;
  // Roughened 6 mm, friction coefficient 1. No axial compression credit.
  const clamp=q/.75,ratio=(R*hypot(M,N)/flex**2+clamp)/(.65*400000);
  if(ratio>steel){steel=ratio;at=row.id+'/'+id}
  contact=max(contact,(clamp/bearing+q/shear)*A/ring);
  compression=max(compression,w/(bearing*4*core**2));
 }
 assert(max(steel,contact,compression)<1);
 return {t,area,I,steel,at,contact,compression};
}

// KDS 14 20 22 4.11.2. Same lower mat d, thickness and rho floor.
// Bound all unbalanced moment by eccentric shear and perimeter torsion.
function punch(d,c,{w,m,n},q){
 const lo=d-.013,hi=d+.013,b=c+lo,B=c+hi;
 const r=.005/fc,cu=25*sqrt(r)-300*r,ft=.2*sqrt(fc);
 const ks=max(.75,min(1.1,(.3/hi)**.25)),kb=min(1.25,2*sqrt(lo/b));
 const limit=750*min(ks*kb*sqrt(ft*(ft+2*fc/3))*cu,.58*fc*cu,.63*sqrt(fc),.25*fc);
 const V=w+q*B**2,M=abs(m)+abs(n)+q*B**3/2;
 return (V+3*M/b)/(4*b*lo*limit);
}

function plate({geometry,checks:prior,loads},states,mat){
 const {B,L,h,column,unitWeight}=geometry;
 const g={B,L,h,column,unitWeight,cutDepth:mat.cutDepth/1000};
 const [X,Y]=[mat.layouts[0],mat.layouts.find(a=>a.axis==='Y'&&a.W===1000*B)];
 g.layers=[X,Y].map(r=>({strength:r.phiMn,d:r.effective/1000}));
 const d=mat.ends[0].d/1000;
 near(d,geometry.lower);near(column,.90);near(h,.84);near(L,11.9);near(unitWeight,2.4*9.80665);
 assert(max(X.rho,Y.rho)<.005&&min(B/2-2.3,L/2-3.4)-.01>(column+d+.013)/2+h);
 const resistance=750*sqrt(fc)/6*g.cutDepth;
 const checks={},at={},previous={};
 let count=0;
 for(const {id,posts,D}of states)for(const [x,y]of shifts){
  count++;
  const z=soil39(g,posts.map(p=>({...p,x:p.x+.01*x,y:p.y+.01*y})),D);
  assert(z.low>0&&z.balance<1e-8);
  const a=plate39(g,z);
  assert(a.closure<1e-8);
  const update=(k,v,name='')=>{
   assert(Number.isFinite(v)&&v>=0);
   if(!(k in checks)||v>checks[k]){checks[k]=v;at[k]=id+'/'+[x,y]+name}
  };
  update('maxGrossKPa',z.high);
  update('oneWay',a.one/resistance);
  update('stripShear',a.strip/resistance);
  update('flexureX',a.mx/X.phiMn);
  update('flexureY',a.my/Y.phiMn);
  for(const p of z.patches)update('punching',punch(d,column,p,z.netAbs),'/'+p.id);
 }
 near(checks.punching,prior.punching);
 near(checks.maxGrossKPa,loads.maxGrossKPa);
 for(const k of ['oneWay','stripShear','flexureX','flexureY','punching']){
  assert(checks[k]<1);
  previous[k]=prior[k];
 }
 assert(count===1000);
 return {geometry:g,count,checks,previous,at};
}

// Uncracked member analysis, fully cracked singly reinforced strip stress.
function service(m,results){
 const frame=frame35(m),f=m.designDetails.foundations;
 const E=id=>resolveMaterialRecord(m,id).elastic.E,A=.001719,k=A*E(f[0].reinforcement.materialId)/E(f[0].materialId);
 const combos=m.loadCombinations.filter(c=>c.type==='service');
 assert(combos.length===3);
 for(const result of results){
  const g=result.geometry;
  const [sx,sy]=g.layers.map(({d})=>1/(1000*A*(d-(sqrt(k*k+2*k*d)-k)/3)));
  let moment=0,steelMPa=0,maxGrossKPa=0;
  for(const combo of combos){
   const run=solve35(frame,{model:m,combo});
   for(const method of ['first','direct'])for(const [u,v]of shifts){
    const posts=f.map(p=>{
     const id=p.nodeId,{x,y}=m.nodes.find(n=>n.id===id);
     const [w,a,b,T,M,N]=run[method].end.get(p.columnMemberId);
     const load=m.loads.filter(l=>l.node===id);
     assert(load.length===1&&load[0].case==='D'&&load[0].dir==='-z'&&combo.factors.D===1);
     return {id,F:[a,b,w+load[0].P,M,N,T],x:x-2.3+.01*u,y:y-3.4+.01*v};
    });
    const z=soil39(g,posts,1),r=plate39(g,z);
    assert(z.low>0&&z.balance<1e-8&&r.closure<1e-8);
    moment=max(moment,r.mx,r.my);
    steelMPa=max(steelMPa,sx*r.mx,sy*r.my);
    maxGrossKPa=max(maxGrossKPa,z.high);
   }
  }
  result.service={moment,steelMPa,maxGrossKPa};
 }
}

export function raft40(ritz=false){
 const detail=development40(),m=trial40(),b=trial39();
 assert.equal(typeof ritz,'boolean');
 const base=ledger(b,C39,frameScope),trial=ledger(m,C40,frame40);
 assert.equal(detail.hash,C40);
 assert.deepEqual(base.cases,trial.cases);
 assert.deepEqual(b.designDetails.foundations,m.designDetails.foundations);
 const old=foundation39(b,base),s=rows(m,trial),g=detail.alternativeRafts;
 assert(s.length===200);
 const rectangle=plate(old,s,g),square=plate(old.square,s,g);
 service(m,[rectangle,square]);
 if(ritz){
  const data=comparePlate39(m,trial,{sourceHash:C40,...rectangle,square});
  for(const [k,r]of Object.entries({rectangle,square})){
   const q=data[k];
   r.ritz=[...q.gross,q.reduced].map(e=>{
    assert(e.peak>0&&e.peak<1&&e.states===200&&e.work<1e-6&&e.residual<1e-8);
    return e.peak;
   });
  }
 }
 return {source:C40,reference:C39,states:s.length,reactions:s.length*6,
  post:post(s,.002),sensitivity:post(s,.005),rectangle,square,
  status:'REVIEW_REQUIRED',appliedToModel:false,groundVerified:false,
  designTransferAllowed:false,sourceRowsReclassified:0,open:old.open};
}
if(import.meta.main)console.log(JSON.stringify(raft40(process.argv.includes('--ritz')),(_,v)=>typeof v==='number'?+v.toFixed(10):v,2));
