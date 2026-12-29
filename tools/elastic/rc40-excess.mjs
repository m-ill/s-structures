// Exact on the reported piecewise fields. No denominator is assigned at zero.
import assert from 'node:assert/strict';
import {trial40,C40} from './rc40-model.mjs';
import {frame40} from './rc40-frame.mjs';
import {moment37} from '../../src/design/rc31/rc37Scope.js';
import {normalizedQuadraticRoots as roots} from '../../src/core/normalizedQuadraticRoots.js';

const {min,max,abs,sign}=Math;
const TIE=1e-10;
const key=t=>t.member+'/'+t.combo;
const above=(a,b)=>a.extra>b.extra?a:b;
const at=(p,x)=>p[2]+x*(p[1]+x*p[0]);
const only=p=>({x:p.x,first:p.one,second:p.two,extra:p.extra});

export function peak40(row,axis){
 const {lo,hi,length:L}=row,{first,total,w}=row.fields[axis];
 const n=total.length-1,h=L/n;
 assert(n===1||w===0);
 // In physical metres, both fields have the same x² coefficient.
 const p=[-w/2,(first[1]-first[0])/L+w*L/2,first[0]];
 const zeros=roots(...p),pts=[];
 for(let i=0;i<n;i++){
  const a=max(lo,i*h),b=min(hi,(i+1)*h);
  if(b<a)continue;
  const slope=(total[i+1]-total[i])/h;
  const q=[-w/2,slope+w*L/2,total[i]-i*h*slope];
  // Each open branch of |q|-1.4|p| is ±(q±1.4p). Include
  // both possible stationary points, all cusps and clipped cell edges.
  const candidates=[a,b,...zeros,...roots(...q)];
  if(w)for(const s of [-1.4,1.4])candidates.push(-(q[1]+s*p[1])/(2*(q[0]+s*p[0])));
  for(const x of candidates)if(x>=a&&x<=b){
   const v=moment37(row,axis,x);
   assert(abs(at(p,x)-v.one)<1e-9&&abs(at(q,x)-v.two)<1e-9);
   pts.push({...v,axis});
  }
 }
 const best=pts.reduce(above);
 const zones=row.zones.filter(z=>z.axis===axis&&z.overClear);
 assert.equal(zones.length>0,best.exceeds);
 if(!best.exceeds)return best;
 const peaks=zones.map(z=>{
  const a=max(z.start,lo),b=min(z.end,hi);
  const local=pts.filter(t=>t.x>=a&&t.x<=b).reduce(above);
  const atRoot=zeros.includes(local.x);
  const side=[(a+local.x)/2,(b+local.x)/2].map(x=>moment37(row,axis,x));
  const crossed=side[0].one*side[1].one<0;
  const finite=side.every(v=>v.exceeds&&abs(v.one)>v.tolerance&&sign(v.two)===sign(local.two));
  assert(local.exceeds&&atRoot&&finite&&crossed);
  return {...local,width:b-a,crossed,finite,side:side.map(only),atRoot};
 });
 // Symmetric beams can exchange winners at roundoff scale. Keep every
 // tied station, display the lowest x, and retain the unrounded maximum.
 const ties=peaks.filter(v=>best.extra-v.extra<=TIE).sort((a,b)=>a.x-b.x);
 assert(ties.length&&ties.length<=2);
 if(ties.length===2)assert(abs(ties[0].x+ties[1].x-L)<1e-9);
 return {...ties[0],xs:ties.map(t=>t.x),maximum:best.extra};
}
export function result(row){
 const a=peak40(row,'My'),b=peak40(row,'Mz');
 const p=(a.maximum??a.extra)>(b.maximum??b.extra)?a:b;
 assert.equal(p.exceeds,row.clear);
 assert.equal(row.over,row.clear);
 if(!p.exceeds)return;
 const area=row.zones.filter(t=>t.overClear);
 const maxOld=max(...area.map(t=>t.amount));
 const axes=[a,b].filter(t=>t.exceeds);
 return {member:row.member,combo:row.combo,lo:row.lo,hi:row.hi,L:row.length,w:row.fields[p.axis].w,
  axis:p.axis,xs:p.xs,maximum:p.maximum,clearAxes:axes.map(t=>t.axis),vector:row.vector,zoneDelta:maxOld-p.maximum,
  zones:area.length,axisCross:axes.every(t=>t.crossed&&t.finite&&t.atRoot),
  ...only(p),crossed:p.crossed,finite:p.finite,atRoot:p.atRoot,width:p.width,side:p.side};
}
export function measure40(divisions=16){
 const run=frame40(trial40(),C40,{divisions,extended:false});
 const sway=new Map(run.sway.ledger.map(t=>[key(t),t]));
 const rows=run.direct.ledger.map(result).filter(Boolean);
 assert.equal(rows.length,686);
 for(const item of rows){
  const alt=sway.get(key(item)),x=moment37(alt,item.axis,item.x);
  item.sway={over:alt.over,clear:alt.clear,...only(x),atPeak:x.exceeds};
 }
 return rows;
}

const divisions=[4,8,16];
const priority=list=>list.filter(r=>r.maximum>=.05).map(key).sort();
export function check40(mesh=divisions.map(measure40)){
 assert.equal(mesh.length,3);
 const summary=mesh.map((rows,i)=>{
  assert.equal(new Set(rows.map(key)).size,686);
  const count=f=>rows.filter(f).length;
  const peak=max(...rows.map(t=>t.maximum));
  const sides=rows.flatMap(t=>t.side);
  const bins=[.05,.01,.001].map(k=>count(r=>r.maximum>=k));
  const tied=count(t=>t.xs.length===2);
  const zones=rows.reduce((n,t)=>n+t.zones,0);
  const same=count(r=>r.sway.atPeak);
  const other=count(r=>!r.sway.atPeak&&r.sway.clear);
  const panel=count(r=>!r.sway.clear&&r.sway.over);
  const quiet=count(r=>!r.sway.over);
  assert.deepEqual([rows.length,zones,tied,same,other,panel,quiet,...bins],
   [686,1094,90,388,20,24,254,12,136,326]);
  assert(rows.every(t=>t.axisCross&&t.atRoot&&t.finite&&t.crossed&&abs(t.first)<1e-9&&
   t.extra>1e-9&&t.width>0&&abs(t.zoneDelta)<1e-9&&abs(t.maximum-t.extra)<=TIE&&
   (t.maximum<.05||t.sway.atPeak)));
  assert.deepEqual(priority(rows),priority(mesh[2]));
  return {divisions:divisions[i],peak,zones,tied,same,other,panel,quiet,bins,
   smallest:min(...rows.map(t=>t.maximum)),minFirst:min(...sides.map(t=>abs(t.first))),
   minExtra:min(...sides.map(t=>t.extra))};
 });
 const change=mesh.slice(1).map((rows,i)=>{
  const previous=new Map(mesh[i].map(t=>[key(t),t]));
  let extra=0,width=0;
  for(const t of rows){
   const p=previous.get(key(t));
   assert(p&&p.axis===t.axis&&t.xs.length===p.xs.length&&t.xs.every((x,j)=>abs(x-p.xs[j])<TIE));
   extra=max(extra,abs(t.maximum-p.maximum));
   width=max(width,abs(t.width-p.width));
  }
  return {from:divisions[i],to:divisions[i+1],extra,width};
 });
 assert(change[0].extra<1.38e-4&&change[1].extra<1.8e-5);
 return {source:C40,pairs:686,summary,change,priority:priority(mesh[2]),
  waiverApplied:false,sourceRowsReclassified:0,designTransferAllowed:false};
}

if(import.meta.main){
 const [mode='--check',...extra]=process.argv.slice(2);
 assert(!extra.length&&['--rows','--check','--meshes'].includes(mode));
 if(mode==='--rows')console.log(JSON.stringify(measure40()));
 else{
  const mesh=divisions.map(measure40),summary=check40(mesh);
  console.log(JSON.stringify(mode==='--meshes'?mesh:summary));
 }
}