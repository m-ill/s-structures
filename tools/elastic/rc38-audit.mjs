// Sealed C38 geometry audit. Units are mm. Run from the project root.
// Exported stations and primitives drive the assembly. The original
// independent per-span phasing is retained only as a counterexample.
import assert from 'node:assert/strict';
import {trial38,dims38,C38} from '../../src/design/rc31/rc38Model.js';
import {cage38,columns38,line} from '../../src/design/rc31/rc38Paths.js';
import {beamPaths38} from '../../src/design/rc31/rc38Beams.js';
import {joints38} from '../../src/design/rc31/rc38Joints.js';
import {base38} from '../../src/design/rc31/rc38Base.js';
import {coordinates38} from '../../src/design/rc31/rc38Exports.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {rows} from './rc38-panel-cases.mjs';
import {phaseStart38,verifyPhase38,verifyContacts38} from './rc38-audit-phase.mjs';

const {max,min,abs,sqrt,hypot}=Math,G=80/3;
const near=(a,b,tol=1e-6)=>assert(abs(a-b)<tol,a+' != '+b);
const apply=(op,a,b)=>a.map((v,k)=>op(v,b[k])),add=(a,b)=>apply((v,w)=>v+w,a,b);
const mm=t=>t*1000,xyz=n=>[mm(n.z),mm(n.x),mm(n.y)];
const json=t=>JSON.parse(JSON.stringify(t));
const sequence=(a,b)=>{assert.equal(a.length,b.length);a.forEach((x,i)=>near(x,b[i]));};

// Reconstruct the exact swept paths from the public JSON and confirm
// that the analytic primitives match their in-app counterparts.
function readShape(q,p){
 assert.equal(q.diameter,p.diameter);near(q.centerline,p.centerlineLength);
 const t=bentBarPath3d(q.primitives);
 assert.equal(t.status,'OK');
 assert.deepEqual(json(t.primitives),json(p.primitives));
 near(t.centerlineLength,q.centerline);
 return {...t,diameter:q.diameter,units:{length:'mm'}};
}
function validate(model,j,base,data){
 assert.equal(data.schema,'rc38-coordinates-review-v1');
 assert.equal(data.source,C38);assert.equal(data.schedule,j.schedule);
 assert.equal(data.status,'REVIEW_REQUIRED');
 assert(data.fabricationApproved===false&&data.appliedToModel===false&&data.designTransferAllowed===false);
 assert.deepEqual(data.units,['mm','mm2','rad']);
 assert.deepEqual(data.base,json(base));
 assert.equal(base.count,6);assert.equal(base.embedment,620);
 assert.equal(base.stockLength,10660);
 assert.deepEqual(data.footingLevels,[68,171,274,377,480]);
 assert.deepEqual(data.interfaces,json(j.interfaces));
 const cage=cage38(),cols=columns38(cage),all={},roof=[];
 assert.deepEqual(data.columnBars,json(cols));assert.equal(data.columnHoops.length,3);
 const hoops=data.columnHoops.map((p,i)=>readShape(p,cage.hoops[i]));
 const half=max(...hoops.map(p=>max(abs(p.bounds.min[0]),p.bounds.max[0])+p.diameter/2));
 near(j.half,half);
 assert.equal(data.columns.length,18);assert.equal(data.panels.length,18);assert.equal(j.roof.length,6);
 const barCover=400-max(...cols.map(b=>max(abs(b.y),abs(b.z))+b.diameter/2));
 const sideCover=400-max(...hoops.map(t=>max(...t.bounds.min.slice(1).map(abs),...t.bounds.max.slice(1))+t.diameter/2));
 near(sideCover,40);near(j.cover,sideCover);assert(barCover>=40);
 const details=model.designDetails.reinforcement;
 for(const row of rows){
  const {floor:f,h,node,origin,bars}=row,key=node.slice(2);
  const current=data.panels.find(t=>t.id===node),column=data.columns.find(t=>t.id==='C'+node.slice(1));
  assert(current&&column&&current.floor===f&&column.floor===f);
  near(current.h,h);near(current.pitch,h/6);
  sequence(current.H,Array.from({length:6},(_,i)=>(i+.5)*h/6));
  for(const axis of ['X','Y']){
   const raw=bars.filter(p=>p.id.startsWith('B'+axis)).map(p=>p.seg[0][0]);
   const unique=raw.sort((a,b)=>a-b).filter((v,i,a)=>!i||abs(v-a[i-1])>1e-6);
   sequence(current[axis],unique);
  }
  const below=f===1?null:rows.find(t=>t.floor===f-1&&t.node.slice(2)===key);
  const z=below?below.origin+below.h:0,len=origin-z;
  const [n,start,end]=[[32,35,35],[22,35,34],[22,34,34]][f-1];
  const s=(len-start-end)/(n-1);
  sequence([column.base,column.length,column.n,column.start,column.end,column.s],[z,len,n,start,end,s]);
  sequence(column.levels,Array.from({length:n},(_,i)=>start+i*s));
  const d=details.find(t=>t.memberId===column.id);
  assert(d.bars.length===16&&!d.lapRequired&&d.barStockLength===12);
  cols.forEach((b,i)=>sequence([mm(d.bars[i].y),mm(d.bars[i].z),mm(d.bars[i].diameter)],[b.y,b.z,b.diameter]));
  if(f===3){
   const top=origin+h/2+mm(d.endExtension),tip=top-mm(d.endSetbackEnd);
   const high=origin+current.H.at(-1)+half,r=j.roof.find(t=>t.id===node);
   sequence([top,tip,r.top,r.tip,r.highest,r.barCover,r.hoopCover],[10080,10040,top,tip,high,40,top-high]);
   assert(tip>=high&&top-high>=40);
   assert.equal(model.loads.filter(l=>l.node===node&&l.case==='D'&&l.dir==='-z'&&abs(l.P-.9216)<1e-8).length,1);
   roof.push({id:node,tip,top,high,level:origin+current.H.at(-1)});
  }
 }
 assert.equal(data.beams.length,6);assert.equal(roof.length,6);
 let stationCount=0;
 const covers=[];
 for(const [index,dims]of dims38.entries())for(const axis of ['X','Y']){
  const floor=index+1,id=axis+floor;
  const b=data.beams.find(t=>t.floor===floor&&t.axis===axis);
  const link=j.beams.find(t=>t.floor===floor&&t.axis===axis);
  const ref=beamPaths38(floor,axis),bars=b.bars;
  assert.deepEqual(bars,json(ref.bars));assert.equal(b.phases.length,2);
  const outer=b.phases.map((p,i)=>readShape(p.outer,ref.hoops[i]));
  const ties=b.phases.map((p,i)=>{
   assert.equal(p.ties.length,3);
   return p.ties.map((q,k)=>readShape(q,ref.ties[i][k]));
  });
  const {B,H}=b,ix=axis==='X'?0:2;
  sequence([B,H],[dims[ix],dims[ix+1]]);
  const cover=[Infinity,Infinity,Infinity,Infinity];
  function update(y,z,Y,Z,r){
   const gaps=[H/2+y-r,H/2-Y-r,B/2+z-r,B/2-Z-r];
   gaps.forEach((v,i)=>{cover[i]=min(cover[i],v);});
  }
  for(const t of bars)update(t.y,t.z,t.y,t.z,t.diameter/2);
  for(const t of [...outer,...ties.flat()])update(...t.bounds.min.slice(1),...t.bounds.max.slice(1),t.diameter/2);
  near(min(...cover),link.edge);assert(min(...cover)>=40);covers.push({id,cover});
  const n=ix?35:51,length=ix?2600:3800,first=12.5,s=(length-2*first)/(n-.5),offset=s/2;
  sequence([link.n,link.length,link.s,link.offset,link.first,link.last],[n,length,s,offset,first,first+offset]);
  const ids=model.members.map(t=>t.id).filter(k=>k.startsWith('B'+id)).sort();
  assert.deepEqual([...b.ids].sort(),ids);
  assert.deepEqual(Object.keys(link.phase).sort(),ids);
  assert.deepEqual(Object.keys(b.stations).sort(),ids);
  for(const k of ids){
   assert.equal(link.phase[k],phaseStart38(k));
   assert.equal(b.stations[k].length,n);
   b.stations[k].forEach((t,i)=>{
    near(t.outer,first+i*s);near(t.ties,first+i*s+offset);
    assert.equal(t.phase,(link.phase[k]+i)%2);
    stationCount++;
   });
  }
  all[id]={hoops:outer,ties,bars,stations:b.stations,length};
 }
 assert.equal(stationCount,879);
 return {hoops,cols,all,roof,barCover,sideCover,covers};
}

// Global axes are [elevation, X, Y]. A full Y line has two spans and
// one physical through bar. Count the through bar once along the complete two-span route.
function assemble(m,data,{hoops:columnHoops,cols,all,roof},variant){
 const node=id=>m.nodes.find(n=>n.id===id);
 const stock=[],ids=new Set();
 function emit(key,id,owner,type,source,o,rotate=([a,b,c])=>[a,b,c],contact=[]){
  const points=source.points.map(q=>add(rotate(q),o));
  const r=source.diameter/2,u=source.bounds?.min??apply(min,...source.points),v=source.bounds?.max??apply(max,...source.points);
  const lo=add(apply(min,rotate(u),rotate(v)),o).map(w=>w-r),hi=add(apply(max,rotate(u),rotate(v)),o).map(w=>w+r);
  assert(!ids.has(id),id);ids.add(id);
  stock.push({key,id,owner,type,o,points,r,lo,hi,source,contact});
 }
 const beams=new Map();
 for(const row of rows){
  const n=node(row.node);
  for(const t of row.bars.filter(p=>p.id[0]==='B')){
   const [id,k]=t.id.split(':'),owner=id.substring(0,4),mark=owner+':'+k,axis=id[1]==='X'?1:2;
   const coords=t.seg.map(([h,x,y])=>[row.origin+h,n.x*1000+x,n.y*1000+y]);
   const group=beams.get(mark)??{owner,mark,coords:[],axis,d:t.path.diameter};
   near(group.d,t.path.diameter);
   group.coords.push(...coords);
   beams.set(mark,group);
  }
 }
 for(const {owner,mark,coords,axis,d}of beams.values()){
  const a=coords[0],v=3-axis;
  for(const p of coords){near(p[0],a[0]);near(p[v],a[v]);}
  const points=coords.map(p=>p[axis]),lo=min(...points),hi=max(...points);
  near(lo,-337.8);near(hi,axis===1?4937.8:7137.8);
  const end=t=>a.map((value,index)=>axis===index?t:value);
  emit('B',mark,owner,mark,line(end(lo),end(hi),d),[0,0,0]);
 }
 assert.equal(beams.size,150);
 for(const d of m.members.filter(p=>p.id[0]==='B')){
  const {id}=d,ax=id[1],ix=ax==='X'?1:2,rot=ix===1?([a,b,c])=>[b,a,-c]:([a,b,c])=>[b,c,a];
  const owner=id.substring(0,4),base=xyz(node(d.n1)),end=xyz(node(d.n2));
  const {stations,hoops,ties,bars,length}=all[id.slice(1,3)];
  near(end[ix]-base[ix],800+length);
  near(end[0],base[0]);near(end[3-ix],base[3-ix]);
  assert(d.localAxis.roll===0&&d.localAxis.strongAxis==='z');
  for(const [j,b]of bars.entries()){
   const idx=[1,2,5,6,7,8,9,10,3,4][j],mark=owner+':B'+idx;
   const loc=add(rot([0,b.y,b.z]),base);
   const p=beams.get(mark);
   near(p.coords[0][0],loc[0]);near(p.coords[0][3-ix],loc[3-ix]);near(p.d,b.diameter);
  }
  for(const [k,t]of stations[id].entries()){
   const p=variant?t.phase:k%2;
   for(const [j,path]of [hoops[p],...ties[p]].entries()){
    const h=400+(j?t.ties:t.outer),o=add(base,rot([h,0,0])),mark=id+'-'+k+'-'+j;
    const intended=(j?[3+2*j,4+2*j]:[1,2,3,4,5,6,7,8,9,10]).map(t=>owner+':B'+t);
    emit('T',mark,owner,ax+id[2]+'.'+p+'.'+j,path,o,rot,intended);
   }
  }
 }
 const foot=data.base;
 for(const n of m.nodes.filter(z=>z.id[1]==='0')){
  const k=n.id.slice(2),root=xyz(n);
  for(const [idx,c]of cols.entries()){
   const start=[-foot.embedment,c.y,c.z],end=[roof.find(v=>v.id.slice(2)===k).tip,c.y,c.z];
   emit('L','L'+k+':'+(idx+1),k,'L'+idx,line(start,end,c.diameter),root);
  }
  const tiers=data.footingLevels.map((z,i)=>['F'+i,-z]);
  for(const p of rows.filter(t=>t.node.slice(2)===k)){
   const sec=data.columns.find(t=>t.id==='C'+p.node.slice(1));
   const panel=data.panels.find(t=>t.id===p.node);
   for(const [i,h]of sec.levels.entries())tiers.push(['C'+p.floor+'-'+i,sec.base+h]);
   for(const [i,h]of panel.H.entries())tiers.push(['P'+p.floor+'-'+i,p.origin+h]);
  }
  for(const [name,x]of tiers)for(const [i,a]of columnHoops.entries()){
   const contact=([ [1,2,3,4],[5,6,7,8,9,10,11,12],[13,14,15,16] ][i]).map(v=>'L'+k+':'+v);
   emit('P',k+name+':'+i,k,'P'+i,a,add(root,[x,0,0]),undefined,contact);
  }
  for(const [i,layer]of foot.layers.entries())for(const flag of ['top','bottom']){
   const z=-layer[flag+'Depth'],diam=foot[flag+'Diameter'];
   for(const [idx,x]of layer[flag].entries()){
    const pts=[-1499,1499].map(w=>[z,...(i?[x,w]:[w,x])]);
    emit('F',k+flag+i+'-'+idx,k,flag+'-'+idx+'-'+i,line(...pts,diam),root);
   }
  }
 }
 const byType=stock.reduce((o,t)=>(o[t.key]=(o[t.key]??0)+1,o),{});
 assert.deepEqual(byType,{B:150,T:3516,L:96,P:1782,F:624});
 return {stock,byType};
}

// Independent point/segment and skew pair distances. Solve the four edge
// minima and the unconstrained interior via vector products.
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function edge(w,v){
 const t=max(0,min(1,dot(w,v)/dot(v,v)));
 return (w[0]-t*v[0])**2+(w[1]-t*v[1])**2+(w[2]-t*v[2])**2;
}
function pair(a,b,c,d){
 const u=sub(b,a),v=sub(d,c),z=cross(u,v),z2=dot(z,z),w=sub(c,a);
 if(z2>0){
  const s=dot(cross(w,v),z),t=dot(cross(w,u),z);
  if(s>=0&&s<=z2&&t>=0&&t<=z2)return abs(dot(w,z))/sqrt(z2);
 }
 return sqrt(min(edge(sub(c,a),u),edge(sub(d,a),u),edge(sub(a,c),v),edge(sub(b,c),v)));
}
function chordDistance(a,b){
 const d=a.r+b.r;
 let low=Infinity;
 for(let i=1;i<a.points.length;i++)for(let j=1;j<b.points.length;j++){
  const r=pair(a.points[i-1],a.points[i],b.points[j-1],b.points[j]);
  low=min(low,r-d-a.source.segmentErrors[i-1]-b.source.segmentErrors[j-1]);
 }
 return low;
}

function compare({stock,byType},fresh){
 const caches=new Map(),issues=[],consider={},omitted={},proof={};
 let narrow=0,seen=0;
 function update(code,n,a,b){
  if(!proof[code]||n<proof[code].n)proof[code]={n,a:a.id,b:b.id};
 }
 for(let i=1;i<stock.length;i++){
  const a=stock[i],lo=a.lo,hi=a.hi;
  for(let j=0;j<i;j++){
   const b=stock[j],bl=b.lo,bh=b.hi;
   seen++;
   const box=max(lo[0]-bh[0],bl[0]-hi[0],lo[1]-bh[1],bl[1]-hi[1],lo[2]-bh[2],bl[2]-hi[2]);
   // Expanded analytic bounds include the physical radii.
   if(box>80)continue;
   const code=a.key<b.key?a.key+b.key:b.key+a.key;
   if(a.contact.includes(b.id)||b.contact.includes(a.id)){omitted[code]=(omitted[code]??0)+1;continue;}
   const type=code==='TT'&&a.owner!==b.owner?'TT-separate':code;
   if(box>35&&!['PT','BL','BP','FL','LT','FT','FP','BT'].includes(code)){
    continue;
   }
   narrow++;
   consider[type]=(consider[type]??0)+1;
   if(box>G&&proof[type]&&box>proof[type].n)continue;
   let dist;
   const f=a.key==='F'?a:b,h=a.key==='L'?a:b;
   if(code==='FL'&&f.type.startsWith('bottom')){
    // A D25 column end is flat at -620 mm. A hemispherical cap there
    // would falsely eat another 12.7 mm of the lower-mat clearance.
    const axis=f.type.endsWith('1')?1:2;
    const lateral=max(0,abs(h.points[0][axis]-f.points[0][axis])-h.r);
    dist=hypot(lateral,-620-f.points[0][0])-f.r;
   }else{
    // Keys include every local shape and the exact relative translation.
    const key=a.type+'/'+b.type+'/'+sub(a.o,b.o).join();
    if(fresh)dist=chordDistance(a,b);
    else{
     if(!caches.has(key))caches.set(key,chordDistance(a,b));
     dist=caches.get(key);
    }
   }
   update(type,dist,a,b);
   assert(Number.isFinite(dist));
   if(dist<G)issues.push({code:type,n:dist,a:a.id,b:b.id});
  }
 }
 assert.deepEqual(issues,[]);
 assert.equal(omitted.BT,879*16);
 assert.equal(omitted.LP,594*16);
 assert.equal(seen,stock.length*(stock.length-1)/2);
 near(proof.PT.n,47.735);
 near(proof.TT.n,27.737829426);
 near(proof.BP.n,26.81);
 near(proof.BB.n,26.81);
 near(proof.BT.n,53.15300658466);
 near(proof.LP.n,27.46901960499);
 near(proof.FL.n,27.3);
 near(proof.FP.n,27.7);
 return {pieces:stock.length,byType,seen,narrow,consider,contacts:omitted,proof,below:issues.length};
}

export function audit38({fresh=false}={}){
 const m=trial38(),j=joints38(m),b=base38(m);
 const data=json(coordinates38({joints:j,base:b})),ctx=validate(m,j,b,data);
 const phase=verifyPhase38(m,j,data),contacts=verifyContacts38(ctx.hoops,ctx.cols,ctx.all);
 assert.equal(phase.repeatsBefore,18);
 assert.equal(phase.missing,0);
 assert.equal(phase.alternations,1242);
 const previous=compare(assemble(m,data,ctx,false),fresh);
 const revised=compare(assemble(m,data,ctx,true),fresh);
 for(const key of Object.keys(previous.proof))near(previous.proof[key].n,revised.proof[key].n);
 const distances=revised.proof;
 near(min(...Object.values(distances).map(t=>t.n)),j.main.lower);
 near(distances.BP.n,j.minBeamHoop);
 near(distances.BB.n,j.minBars);
 near(distances.TT.n,min(...j.beams.map(r=>r.least)));
 near(distances.PT.n,min(...j.beams.map(r=>r.face)));
 near(distances.LP.n,j.other);
 near(distances.PP.n,j.adjacentMin,2e-6);
 near(min(distances.FL.n,distances.FP.n,distances.FF.n),b.minGap);
 const end=min(...ctx.roof.map(r=>r.tip-r.level-contacts.highest));
 assert(end>66.72);
 // Each mutation is isolated. None is applied to the source model.
 const mutations=[
  q=>{q.beams.find(t=>t.ids.includes('BY101')).stations.BY101[0].phase=0;},
  q=>{q.panels[0].H[1]+=.01;},
  q=>{q.columns[0].levels[0]+=.01;},
  q=>{q.columnHoops[0].primitives[0].start[0]+=.01;},
  q=>{q.beams[0].phases[1].ties.pop();}
 ];
 for(const mutate of mutations){
  const q=structuredClone(data);
  mutate(q);
  assert.throws(()=>validate(m,j,b,q),assert.AssertionError);
 }
 const bad=json(j);
 bad.beams.find(t=>t.ids.includes('BY101')).phase.BY101=0;
 assert.throws(()=>validate(m,bad,b,data),assert.AssertionError);
 return {source:C38,schedule:j.schedule,qualification:'REVIEW_REQUIRED',approved:false,
  before:{below:previous.below,repeats:phase.repeatsBefore},revised,
  phase,contacts,roofBarEndReserve:end,cover:{column:ctx.barCover,hoop:ctx.sideCover,roof:j.roof[0],beams:ctx.covers},
  mutationChecks:mutations.length+1};
}
if(import.meta.main){
 const args=process.argv.slice(2);
 assert(args.includes('--check')&&args.every(t=>['--check','--fresh','--details'].includes(t)));
 const result=audit38({fresh:args.includes('--fresh')});
 const {revised:r,phase:p}=result;
 console.log(JSON.stringify(args.includes('--details')?result:{
  source:result.source,schedule:result.schedule,approved:false,
  pieces:r.pieces,pairs:r.seen,nearPairs:r.narrow,below:r.below,
  prior:result.before,alternations:p.alternations,remaining:p.missing,
  minima:Object.fromEntries(Object.entries(r.proof).map(([k,v])=>[k,Number(v.n.toFixed(6))])),
  contacts:result.contacts.count,mutationChecks:result.mutationChecks
 },null,2));
}
