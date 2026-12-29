// C39 independent G20 mixed straight mesh. mm, MPa unless specified.
// Extra tiers cannot be sent to the scalar Book. No application or release.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {rebarCatalogProduct} from '../../src/materials/rebarProductCatalog.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {baseSection,development} from '../../src/design/rc31/rc34BaseStrength.js';
import {cagePaths39,cageStations39} from '../../src/design/rc39/cage.js';
import {soil39,plate39} from '../../src/design/rc39/foundationField.js';
import {checkFoundation39} from './rc39-foundation-check.mjs';
import {comparePlate39} from './rc39-foundation-ritz.mjs';

const {min,max,abs,hypot,sqrt}=Math,need=80/3;
const near=(a,b)=>assert.ok(abs(a-b)<1e-6,a+' != '+b);
const sum=(a,f)=>a.reduce((t,v)=>t+f(v),0);
const mesh=[96.8,386.1,458.6,531.1,603.6,720];
const old=[96,388,460.5,533,605.5,720];
const levels={X:[[255,680],[180,564]],Y:[[120,738],[313,622]]};
const bars=Object.fromEntries([13,16,19].map(d=>{
 const b=rebarCatalogProduct({designation:'D'+d,diameter:d});
 return [d,{designation:b.designation,d:b.diameterMm,A:b.areaMm2,m:b.unitMassKgPerM}];
}));
const signs=[-1,1];

function schedule(row){
 const {axis,axes}=row,lines=[];
 for(const v of row.lines){
  let x=1000*v,k=-1;
  for(const a of axes)for(const s of signs){
   const j=old.findIndex(p=>abs(v*1000-a*1000-s*p)<1e-5);
   if(j>=0){x=a*1000+s*mesh[j];k=j}
  }
  const add=tier=>lines.push({x,tier,k,...bars[k===0?16:k===1?13:19],z:levels[axis][tier]});
  add(0);
  if(k===2||k===3)add(1);
 }
 return lines.sort((a,b)=>a.x-b.x);
}

// One metre slides continuously. Count only bars guaranteed inside despite
// independent +/-5 errors. The larger set bounds strain and block depth.
// Both nominally aligned bars enter the guaranteed set together.
function windows(lines,W,e=5){
 let least=Infinity,most=0,n=0,maxBlock=0;
 const limits=[0,1].map(()=>({d:Infinity,phi:Infinity}));
 const lo=-W/2-10,hi=W/2-1000+10;
 const events=[...new Set([lo,hi,...lines.flatMap(b=>[-e,e].flatMap(t=>[b.x+t,b.x+t-1000]))])]
  .filter(v=>v>=lo&&v<=hi).sort((a,b)=>a-b);
 for(const start of [...events,...events.slice(1).map((v,i)=>(events[i]+v)/2)]){
  n++;
  const guaranteed=lines.filter(b=>b.x>=start+e&&b.x<=start+1000-e);
  const possible=lines.filter(b=>b.x>=start-e&&b.x<=start+1000+e);
  const As=sum(guaranteed,b=>b.A),limit=sum(possible,b=>b.A);
  const a=As*400/34000,big=limit*400/34000;
  least=min(least,As);most=max(most,limit);maxBlock=max(maxBlock,big);
  for(const face of [0,1]){
   const depth=b=>(face?b.z[1]:840-b.z[0])-13;
   // Every additional tensile bar has a positive marginal contribution.
   const smallest=min(...possible.map(depth));
   assert.ok(smallest>big&&.0033*(smallest/(big/.8)-1)>.005);
   const d=sum(guaranteed,b=>b.A*depth(b))/As;
   const phi=.85*As*400*(d-a/2)/1e6;
   const v=limits[face];v.d=min(v.d,d);
   if(phi<v.phi)Object.assign(v,{phi,at:start,area:As,depthAtPeak:d});
  }
 }
 return {n,least,most,maxBlock,limits,strength:min(...limits.map(b=>b.phi))};
}

// Keep independent three-dimensional perturbations even though vertical
// alignment of stacked bars requires separate survey and design acceptance.
function geometry(model,g){
 const sets=g.layers.map(schedule);
 const posts=model.designDetails.foundations.map(f=>{
  const n=model.nodes.find(r=>r.id===f.nodeId);
  return {x:n.x*1000-2300,y:n.y*1000-3400,bars:baseSection(model,f).bars};
 });
 const paths=cageStations39().filter(p=>p.zone==='embed').flatMap(p=>cagePaths39(p.reverse,p.z));
 assert.equal(paths.length,50);
 const postGap={D25:Infinity,D29:Infinity};
 let parallel=Infinity,perpendicular=Infinity,stack=Infinity,hoop=Infinity,cover=140-50-10;
 let close=Infinity,far=0,paired=0,flat=0;
 const inventory={},stats=[];
 const lower=Object.values(levels).map(([p,q])=>[p[1],q[1]]);
 const lo=sum(lower,([p,q])=>min(p,(p+q)/2)-13)/2000,hi=sum(lower,([p,q])=>max(p,q)+13)/2000;
 near(lo,.638);near(hi,.722);
 let rho=0;
 for(const [i,lines]of sets.entries()){
  const row=g.layers[i],axis=row.axis,key=i?'x':'y',width=1000*(i?g.B:g.L);
  const list=lines.filter(b=>b.tier===0);
  assert.equal(list.length,row.count);
  for(let j=1;j<list.length;j++){
   close=min(close,list[j].x-list[j-1].x-10);
   far=max(far,list[j].x-list[j-1].x+10);
  }
  for(const [j,b]of lines.entries()){
   const v=inventory[b.designation]??={count:0,lengthM:0,kg:0};
   v.count+=2;v.lengthM+=2*row.cut;v.kg+=2*row.cut*b.m;
   const [top,bottom]=b.z;
   assert.ok(840-top-13>300&&840-bottom+13<300);
   cover=min(cover,top-13-b.d/2,840-bottom-13-b.d/2,width/2-abs(b.x)-15-b.d/2);
   for(const c of lines.slice(j+1))for(const face of [0,1]){
    const x=max(0,c.x-b.x-10),z=max(0,abs(c.z[face]-b.z[face])-10);
    const d=hypot(x,z);
    parallel=min(parallel,d-(c.d+b.d)/2);
    if(c.x===b.x){
     paired++;
     stack=min(stack,d-(c.d+b.d)/2);
    }
    close=min(close,d);
   }
   for(const p of posts){
    for(const c of p.bars){
     const x=abs(b.x-p[key]-c[key]*1000)-10-c.diameter*500;
     const gap=x-b.d/2;
     postGap[c.designation]=min(postGap[c.designation],gap);
     for(const z of [655,680,730,755]){
      const clear=hypot(max(0,x),max(0,bottom-z-5))-b.d/2;
      assert.ok(clear>=max(need,c.diameter*1000));flat++;
     }
    }
    for(const path of paths){
     const k=i?1:2,L=path.bounds.min[k],U=path.bounds.max[k];
     const x=b.x-p[key],plan=max(0,L-x-10,x-U-10);
     for(const z of b.z){
      const dz=max(0,abs(z+path.plane)-10);
      hoop=min(hoop,hypot(plan,dz)-(b.d+path.diameter)/2);
     }
    }
   }
  }
  const w=900+1000*lo+1680,span=900+1000*hi+1680;
  for(const a of row.axes){
   const nearPost=lines.filter(b=>abs(b.x-1000*a)<=span/2+5);
   assert.ok(nearPost.filter(b=>b.tier).every(b=>abs(b.x-1000*a)<w/2-5));
   const A=sum(nearPost,b=>b.A);
   rho=max(rho,A/(w*(i?657:599)));
  }
  const design=windows(lines,width),single=windows(list,width),loss=windows(lines,width,5.2);
  near(single.least,1223.6);near(loss.least,1223.6);
  assert.ok(design.least>=1719&&design.strength+1e-8>=row.strength);
  assert.ok(design.limits.every(r=>r.d>=572));
  stats.push({axis,...design,singleTier:single.least,free52:loss.least});
 }
 for(const a of sets[0])for(const b of sets[1])for(const x of a.z)for(const y of b.z)
  perpendicular=min(perpendicular,abs(x-y)-10-(a.d+b.d)/2);
 near(close,62.5);near(far,299.3);near(postGap.D25,27.05);near(postGap.D29,28.85);
 assert.equal(paired,40);
 assert.ok(min(parallel,perpendicular,hoop,stack,postGap.D25)>=need&&postGap.D29>=28.6);
 assert.ok(cover>=75&&rho<=.005&&far<=300);
 const ld=[];
 for(const b of Object.values(bars))for(const top of [false,true]){
  // Normalize catalog tenths of a mm exactly at the D19 gamma boundary.
  const bar={designation:b.designation,diameter:Math.round(10*b.d)/10000,area:b.A/1e6};
  const length=1000*development(bar,40,close/2000,top);
  const d=top?720:738,U=2550-10-140-50-(900+d+13)/2;
  const margin=U-840-length;
  near(length,max(300,.9*b.d*400*.8*(top?1.3:1)/(sqrt(40)*min(2.5,close/(2*b.d))),.25*b.d*400/sqrt(40),.043*b.d*400));
  assert.ok(margin>0,JSON.stringify({bar,top,close,margin}));
  ld.push({bar:b.designation,top,length,U,margin,margin25:margin+25});
 }
 near(inventory.D19.lengthM,g.matLength);
 const addedKg=inventory.D16.kg+inventory.D13.kg;near(addedKg,526.33);
 return {stats,inventory,addedKg,postGap,paired,flat,parallel,perpendicular,stack,hoop,cover,
  close,far,rho,lo,hi,ld};
}

// Same six supports and 100 simultaneous reaction sets, both paths.
// Plate self-weight stays at the Book density; no additional stabilising weight.
function replay(model,native,base,grid){
 const {lo,hi}=grid,fc=40,b=.9+lo,H=.9+hi;
 const g=structuredClone(base.geometry);
 near(g.cutDepth,.572);near(g.unitWeight,2.4*9.80665);
 for(const [i,a]of grid.stats.entries())g.layers[i].strength=a.strength;
 const cu=25*sqrt(.005/fc)-300*.005/fc;
 const ft=.2*sqrt(fc),ks=max(.75,min(1.1,(.3/hi)**.25)),kb=min(1.25,2*sqrt(lo/b));
 const punch=750*min(ks*kb*sqrt(ft*(ft+2*fc/3))*cu,.58*fc*cu,.63*sqrt(fc),.25*fc);
 const shear=750*sqrt(fc)/6*g.cutDepth;
 const maxes={},update=(key,v)=>maxes[key]=max(maxes[key]??0,v);
 let low=Infinity,nn=0,posts=0,cuts=0;
 for(const {combo,offset}of studyCases(model,true)){
  const key=combo.id+'|'+Math.round(100*offset);
  for(const method of ['direct','sway'])for(const [dx,dy]of [[0,0],[-10,-10],[-10,10],[10,-10],[10,10]]){
   const set=Object.entries(native.cases[key][method].supports).map(([id,F])=>{
    const n=model.nodes.find(p=>p.id===id);
    return {id,F,x:n.x-2.3+dx/1000,y:n.y-3.4+dy/1000};
   });
   const z=soil39(g,set,combo.factors.D),panel=plate39(g,z);
   assert.ok(z.balance<1e-8&&panel.closure<1e-8&&z.low>0);
   low=min(low,z.low);nn++;
   update('maxGrossKPa',z.high);update('requiredFriction',z.friction);
   update('oneWay',panel.one/shear);update('stripShear',panel.strip/shear);
   update('flexureX',panel.mx/g.layers[0].strength);update('flexureY',panel.my/g.layers[1].strength);
   for(const {w,m,n}of z.patches){
    const V=w+z.netAbs*H*H,M=abs(m)+abs(n)+z.netAbs*H**3/2;
    update('punchingV',V/(4*b*lo*punch));
    update('punching',(V+3*M/b)/(4*b*lo*punch));posts++;
   }
   // Independent point-force cut using exact integrals of q=a+bx.
   for(const [K,P,W,T,gradient,capacity]of [['x','m',g.B,g.L,z.s,panel.mx],['y','n',g.L,g.B,z.t,panel.my]]){
    for(const centre of new Set(set.map(v=>v[K])))for(const sign of signs){
     const cut=centre+sign*.45,l=cut+W/2,start=z.q-gradient*W/2;
     let M=start*l*l/2+gradient*l**3/6,V=start*l+gradient*l*l/2;
     for(const p of z.patches)if(p[K]<cut){
      V-=p.w/T;M-=(p.w*(cut-p[K])+p[P])/T;
     }
     assert.ok(abs(M)<=capacity+1e-7&&abs(V)<=panel.one+1e-7);cuts++;
    }
   }
  }
 }
 near(low,base.loads.minGrossKPa);
 for(const k of ['oneWay','stripShear','flexureX'])near(maxes[k],base.checks[k]);
 for(const k of ['oneWay','stripShear','flexureX','flexureY','punchingV','punching'])assert.ok(maxes[k]<1);
 assert.ok(nn===1000&&posts===6000&&cuts===10000);
 return {geometry:g,replayed:{placements:nn,punchChecks:posts,cuts,minGrossKPa:low,...maxes}};
}


// Optimistic upper bound on steel in a 1 m window centred on a support.
// A single straight layer, D13/16/19. Relax the end error to 25 and take
// d=572 including depth allowance. Larger d only tightens the bound.
function oneTier(aggregate){
 const req=max(25,4*aggregate/3),gap25=max(req,25.4);
 const U=2550-10-140-25-(900+572)/2;
 const minimum=d=>2*.9*d*d*400*.8*1.3/(sqrt(40)*(U-840));
 // There is at most one line per side between 0 and 154.5 and none
 // between the next column-bar projections, even with the smallest bar.
 const r=(12.7+25.4)/2+gap25+10;
 assert.ok(154.5-2*r<12.7+req+10&&249-154.5<2*r&&326.6-249<2*r);
 let best=0,visited=0,sequence;
 const catalog=Object.values(bars);
 function extend(last,x,A,path){
  visited++;
  if(A>best){best=A;sequence=path}
  for(const t of catalog){
   const next=x+10+max(req+(last.d+t.d)/2,minimum(last.d),minimum(t.d));
   if(next<=495)extend(t,next,A+t.A,[...path,t.designation]);
  }
 }
 for(const i of catalog)for(const j of catalog){
  const inner=154.5-(i.d+25.4)/2-gap25-10;
  const outer=326.6+(j.d+28.6)/2+28.6+10;
  if(outer-inner+10<=300)extend(j,outer,i.A+j.A,[i.designation,j.designation]);
 }
 // Even dropping the inner line would violate the pitch across the axis.
 assert.ok(2*best<1680);
 return {aggregate,U,visited,sequence,maximumAreaBound:2*best};
}

export function mixedAudit39(model,native,plate=false){
 const base=checkFoundation39(model,native),g=base.geometry;
 assert.equal(base.sourceHash,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
 near(g.B,9.7);near(g.L,11.9);near(g.h,.84);near(g.endCover,.14);near(g.embedment,.705);
 const grid=geometry(model,g);
 const single=[oneTier(20),oneTier(19)];
 near(single[0].maximumAreaBound,1445);near(single[1].maximumAreaBound,1620.8);
 const top=grid.ld.find(b=>b.bar==='D19'&&b.top);
 const eExtension=(grid.close+10-grid.close*top.length/(top.U-840))/2;
 const eWindow=(1000-mesh[2]-mesh[3])/2;
 const topAt52=top.U-840-top.length*grid.close/(grid.close-.4);
 assert.ok(eExtension>5&&eExtension<eWindow&&eWindow<5.2&&topAt52<0);
 const {geometry:trial,replayed}=replay(model,native,base,grid);
 const answer={source:base.sourceHash,status:'REVIEW_REQUIRED',adopted:false,
  appliedToModel:false,designTransferAllowed:false,fabricationApproved:false,
  groundVerified:false,sourceRowsReclassified:0,aggregate:20,mesh,levels,grid,replayed,single,sensitivity:{eExtension,eWindow,topAt52},
  open:[...base.open,'STACK_ALIGNMENT','MEASUREMENT_ERROR','WEIGHT_AND_SERVICE_REVIEW']};
 if(plate){
  const r=comparePlate39(model,native,{...base,geometry:trial}).rectangle;
  for(const q of [...r.gross,r.reduced])assert.ok(q.peak<1&&q.states===200&&q.work<1e-6&&q.residual<1e-8);
  answer.ritz={gross:r.gross.map(q=>[q.n,q.peak]),reduced:r.reduced.peak,states:r.reduced.states};
 }
 return answer;
}

if(import.meta.main){
 const [dir,flag,...rest]=process.argv.slice(2);
 assert.ok(dir&&(!flag||flag==='--plate')&&!rest.length,'rc39-mixed.mjs <C39 ledger directory> [--plate]');
 const read=name=>readFileSync(join(dir,name+'.json'),'utf8');
 const answer=mixedAudit39(extractProductModel(read('test-book')),JSON.parse(read('native')),!!flag);
 console.log(JSON.stringify(answer,(_,v)=>typeof v==='number'?Math.round(v*1e9)/1e9:v,2));
}
