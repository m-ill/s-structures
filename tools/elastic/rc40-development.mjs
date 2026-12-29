// C40 only. node tools/elastic/rc40-development.mjs (Node 24). mm, MPa.
// Example: vertical.groups[1].baseMargin = +12.306346, free5Margin = -61.919688.
// Straight SD400S. KDS 14 20 52 4.1.2/3, Ktr=0, no excess steel credit.
import assert from 'node:assert/strict';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {columns,cage} from './rc40-cage.mjs';
import {trial40} from './rc40-model.mjs';
const {abs,hypot,max,min,sqrt,ceil}=Math;
const hash='9f183995cbc2ce33cf3c03c8f401542943d275c6828debf73197ed40bc57cd87';
const bars=columns(),gap=80/3,near=(a,b)=>assert(abs(a-b)<1e-7);
const ld=(d,c,f=1)=>max(300,.9*d*400*f/(sqrt(40)*min(2.5,c/d)));
const diff=a=>a.slice(1).map((x,i)=>x-a[i]);

function vertical(){
 const model=trial40(),D=model.designDetails;
 assert.equal(frameHash(model),hash);
 const cols=D.reinforcement.filter(r=>r.memberId[0]==='C');
 assert(!D.splices?.length&&cols.length===18&&bars.length===16);
 for(const r of cols){
  const floor=r.memberId[1];
  near(1000*(r.startExtension-r.endSetbackStart),floor==='1'?705:0);
  near(1000*(r.endExtension-r.endSetbackEnd),floor==='3'?452.5:0);
  assert(r.barProductGrade==='SD400S'&&r.bars.length===bars.length);
  r.bars.forEach((p,i)=>{
   const b=bars[i];
   near(p.y*1000,b.x);near(p.z*1000,b.y);near(p.diameter*1000,b.diameter);
   assert.equal(p.designation,b.designation);
  });
 }
 assert(D.foundations.length===6&&D.foundations.every(f=>f.columnDevelopmentAbove===.75&&f.columnEmbedmentLength===.705));
 // Bound +/-2 by +/-5, keeping shoulder spacing >=110 throughout.
 // Jig +/-1 each, common motion +/-1 (sensitivity +/-4).
 const jigLower=hypot(78,78),base=705-25,above=750,roof=452.5+690/2-3;
 const stock=705+9600+452.5,overrun=452.5-3-401-3-15.9;
 assert(jigLower>=110&&overrun>0&&stock+25+3<12000);
 // The four representatives below cover all 16 only under quarter-turn symmetry.
 for(const {x,y,diameter} of bars)
  assert(bars.some(q=>q.x===-y&&q.y===x&&q.diameter===diameter));
 assert.deepEqual(bars.slice(0,4).map(t=>[t.x,t.y,t.diameter]),
  [[350,350,28.6],[253,173,25.4],[253,-173,22.2],[350,0,25.4]]);
 const groups=bars.slice(0,4).map((b,i)=>{
  const d=b.diameter,face=450-max(abs(b.x),abs(b.y))-5;
  const span=other=>hypot(...['x','y'].map(k=>max(0,abs(other[k]-b[k])-10)));
  const distances=bars.filter(o=>b!==o).map(span);
  const pairs=distances.filter(v=>v<110).length;
  assert.equal(pairs,Number(i===1||i===2));
  const free=min(face,min(...distances)/2),c=min(face,max(110,min(...distances))/2);
  const tension=ld(d,c),compression=max(200,.25*d*400/sqrt(40),.043*d*400);
  assert(min(...distances)-d>=max(40,1.5*d)&&compression<tension&&tension<=min(base,above,roof));
  // KDS 14 20 80 4.6.4 joint alternatives are sensitivities for vertical bars.
  const hook=max(150,8*d,400*d/(5.4*sqrt(40)));
  return {bar:b.designation,x:b.x,y:b.y,count:24,c,tension,compression,
   baseMargin:base-tension,aboveMargin:above-tension,roofMargin:roof-tension,
   free5Ld:ld(d,free),free5Margin:base-ld(d,free),tip50Margin:655-tension,
   free5Tip50:655-ld(d,free),free2Margin:pairs?base-ld(d,hypot(76,76)/2):null,
   base125:base-1.25*tension,roof125:roof-1.25*tension,
   roof25Hook:roof-2.5*hook,roof35Hook:roof-3.5*hook};
 });
 assert(groups[1].free5Margin<0&&groups[1].tip50Margin<0&&groups[0].base125<0);
 return {stock,base,above,roof,overrun,jigLower,count:6*bars.length,groups};
}

// The entire first pair of ties on each side, including both radii,
// fits inside 50 mm. Pitch and clearance take opposite error signs.
const levels=[32,161,289,385,465,540],errors=[1.5,1.5,3.5,4,4,4];
const mesh=[100,224.5,605,685],endCover=120;
function depth(){
 for(const reverse of [true,false])for(const t of cage(undefined,reverse,96)){
  near(t.diameter,15.9);
  assert([...t.bounds.min,...t.bounds.max].every((v,i)=>abs(v)<=(i%3?400:7.95)+1e-7));
 }
 const pitch=diff([-32,...levels]),first=levels[0]+errors[0],whole=first+15.9;
 const err=errors.map((e,i)=>e+(i?errors[i-1]:1.5));
 const pitchMax=max(...pitch.map((p,i)=>p+err[i]));
 const tieGap=min(...pitch.map((p,i)=>p-err[i]))-31.8,meshGap=min(...diff(mesh))-10-19.1;
 const separation=(e,b)=>min(...levels.flatMap((z,i)=>mesh.map(y=>abs(y-z)-e[i]-b-15.9-9.55)));
 const cross=separation(errors,5),cross13=separation(errors,13),crossTie5=separation(levels.map(()=>5),5);
 const cover=min(mesh[0]-13-9.55,840-mesh.at(-1)-13-9.55,840-705-25,endCover-25-10);
 assert(whole<=50&&pitchMax<=6*22.2&&min(tieGap,meshGap,cross)>gap&&cover>=75);
 assert(max(cross13,crossTie5)<gap);
 return {levels,errors,mesh,first,whole,endCover,pitchMax,tieGap,meshGap,cross,cover,cross13,crossTie5,
  hoopCover2:450-400-7.95-2,hoopCover5:450-400-7.95-5};
}

// D19 two faces. Sweep both ends and sixth successors, including +/-10
// relative shift of the whole frame and mat reinforcement within the raft.
function grid(axis,W,axes,P,j,t){
 const x=axes.flatMap(a=>P.flatMap(p=>[a-p,a+p]));
 function fill(l,r,edge){
  const n=ceil((r-l)/(edge?154:159));
  for(let i=1;i<n+edge;i++){
   const t=l+i*(r-l)/n;
   x.push(t);if(edge)x.push(-t);
  }
 }
 for(let i=1;i<axes.length;i++)fill(axes[i-1]+720,axes[i]-720,0);
 fill(axes.at(-1)+720,W/2-210,1);
 x.sort((a,b)=>a-b);
 const window=max(x[5]+W/2+j+10,W/2-x.at(-6)+j+10,...x.slice(6).map((u,i)=>u-x[i]+2*j));
 const clear={};
 for(const a of axes)for(const b of bars){
  const q=a+(axis==='X'?b.y:b.x),k=b.designation;
  clear[k]=min(clear[k]??Infinity,...x.map(v=>abs(v-q)-(19.1+b.diameter)/2-j-t));
 }
 const minPitch=min(...diff(x))-2*j,maxPitch=max(...diff(x))+2*j;
 const [top,bottom]=axis==='X'?[mesh[1],mesh[2]]:[mesh[0],mesh[3]];
 const effective=min(840-top,bottom)-13;
 // Updated depth for a 1 m strip. Reactions and punching not imported.
 const steel=6*286.5,block=steel*400/(.85*40*1000);
 const phiMn=.85*steel*400*(effective-block/2)/1e6;
 const strip=900+(mesh[2]+mesh[3])/2+2*840;
 const n=max(...axes.map(a=>x.filter(u=>abs(u-a)<=(strip+13)/2+j).length));
 const rho=n*286.5/((strip-13)*(bottom-13));
 return {axis,W,count:x.length,window,minPitch,maxPitch,clear,effective,phiMn,rho};
}

function raft(){
 const P=[55,118,410,480,550,720];
 const run=(p,j,t=5)=>[grid('X',11900,[-3400,0,3400],p,j,t),...[9700,11900].map(w=>grid('Y',w,[-2300,2300],p,j,t))];
 const controlled=run(P,1,2);
 const layouts=run(P,1),legacy=run([96,388,460.5,533,605.5,720],3)[0],free=run(P,5)[0];
 assert(legacy.clear.D29<28.6&&free.clear.D25<gap&&free.maxPitch>300);
 for(const r of layouts)assert(r.rho<=.005&&r.window<=1000&&r.maxPitch<=300&&r.minPitch-19.1>=gap&&
  r.clear.D29>=28.6&&min(...Object.values(r.clear))>=gap&&6*286.5>=.002*840*1000);
 for(const [i,r] of layouts.entries()){
  r.clear2=controlled[i].clear;
  for(const k of Object.keys(r.clear))near(r.clear2[k]-r.clear[k],3);
 }
 near(legacy.clear.D29,6.15);
 near(layouts[0].clear.D25,26.75);
 const cutDepth=min(...layouts.map(r=>r.effective));
 assert(cutDepth===592);
 // Check h+ld from face+d/2. Each mat extends 2550 from the outer
 // post axis or farther. Deduct frame shift, end cover and both errors.
 const c=min(...layouts.map(r=>r.minPitch))/2;
 const ends=[[mesh[2],mesh[3]],[840-mesh[0],840-mesh[1]]].map(([x,y],i)=>{
  const length=ld(19.1,c,.8*(i?1.3:1));
  const margin=d=>2550-10-endCover-25-(900+d+13)/2-840-length;
  const d=(x+y)/2,deepest=margin(max(x,y));
  assert(deepest>0);
  return {face:i?'top':'bottom',d,maxD:max(x,y),length,margin:margin(d),deepest,deepest50:deepest-25};
 });
 assert(ends[1].deepest50<0);
 return {P,c,cutDepth,layouts,ends,oldD29:legacy.clear.D29,free5:free};
}

export function development40(){
 return {hash,status:'REVIEW_REQUIRED',designTransferAllowed:false,sourceRowsReclassified:0,
  fabricationApproved:false,groundVerified:false,specialRoofRuleConfirmed:false,
  appliedToModel:false,templatesConfirmed:false,raftForcesRechecked:false,
  tolerances:{column:2,sensitivityXY:5,pairJig:1,pairShift:1,pairMinimum:110,tip:25,roofTip:3,
   matXY:1,matZ:5,matDepth:13,matEnd:25,matShift:10,embeddedZ:errors},
  vertical:vertical(),depth:depth(),alternativeRafts:raft()};
}
if(import.meta.main)console.log(JSON.stringify(development40(),(_,x)=>typeof x==='number'?+x.toFixed(6):x,2));
