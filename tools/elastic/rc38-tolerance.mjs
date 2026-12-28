// C38 stand-alone preconstruction geometry sensitivities, all dimensions in mm.
// These checks do not modify a ProductBook or approve fabrication or capacity.
import {trial38,C38,columnSchedule38} from '../../src/design/rc31/rc38Model.js';
import {gap,line,self} from '../../src/design/rc31/rc38Paths.js';
import {contacts38} from '../../src/design/rc31/rc38Contacts.js';
import {base38} from '../../src/design/rc31/rc38Base.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import assert from 'node:assert/strict';
import {cageTol,columnsTol} from './rc38-tolerance-cage.mjs';
import {beamTrial,shifted} from './rc38-tolerance-beams.mjs';
import {verifyContacts38} from './rc38-audit-phase.mjs';
const {max,min,sqrt,hypot,abs,PI}=Math;
const G=80/3+1;
const near=(a,b,tol=1e-6)=>assert(abs(a-b)<tol,a+' != '+b);
const apply=(op,a,b)=>a.map((v,k)=>op(v,b[k])),add=(a,b)=>apply((v,w)=>v+w,a,b);
const mm=t=>t*1000,xyz=n=>[mm(n.z),mm(n.x),mm(n.y)];
let model,base;
assert.equal(C38,'99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83');
const z0=340,z1=396,length=4600;
function relief(start,sign,d){
 const t=[0,1,0],n=[sign,0,0],sc=(p,k)=>p.map(x=>x*k),span=z1-z0;
 const R=(span*span+d*d)/(4*d),th=2*Math.atan(d/span),C=Math.cos(th),S=Math.sin(th);
 const end=add(add(start,sc(t,span)),sc(n,d));
 return [{kind:'arc',center:add(start,sc(n,R)),u:sc(n,-1),v:t,sweep:th,radius:R},
  {kind:'arc',center:add(end,sc(n,-R)),u:add(sc(n,C),sc(t,-S)),v:add(sc(t,C),sc(n,S)),sweep:th,radius:R}];
}
// Input H, X and Y coordinates are referred to the X-beam lower face.
// All longitudinal axes remain straight within the confined core.
function beamRod(k,axis,p,opts){
 const d=p.diameter,ax=axis==='X',core=opts.face-22.2;
 const bent=ax&&(k===1||k===2),delta=bent?opts.d:0,sign=k===1?-1:1,z=p.y;
 const pos=(u,h=0)=>ax?[z+h,u,-p.z]:[z+h,p.z,u];
 const a=pos(-core,sign*delta),b=pos((ax?length:6800)+core,sign*delta);
 if(!delta)return line(a,b,d);
 assert(d===12.7&&z0>=core&&z1<400);
 const mid1=pos(z1),mid2=pos(length-z1);
 const local=bentBarPath3d([
  {kind:'line',start:a,end:pos(z0,sign*delta)},
  ...relief(pos(z0,sign*delta),-sign,delta),
  {kind:'line',start:mid1,end:mid2},
  ...relief(mid2,sign,delta),
  {kind:'line',start:pos(length-z0,sign*delta),end:b}
 ],{maxAngle:PI/90});
 assert.equal(local.status,'OK');
 assert(local.primitives[1].radius>=3.5*d);
 const units={length:'mm'};
 return {...local,units,reportSummary:{...local.reportSummary,units},diameter:d};
}
const beamLevels=(floor,opts)=>shifted(floor,opts);

// The C38 source screens 6 x 25.4 mm for a uniform D25 column.
// For mixed columns show both diameter interpretations explicitly.
// Do not count a pass under the larger diameter as an approved waiver.
function mixedSupport(g,cols,opts){
 const check=g.hoops.map((p,i)=>contacts38(p,cols,{minimumAngle:i===1?PI/4:PI/2}));
 const ordered=cols.slice().sort((a,b)=>Math.atan2(a.z,a.y)-Math.atan2(b.z,b.y));
 const chords=ordered.map((a,i)=>{
  const b=ordered[(i+1)%ordered.length],distance=hypot(a.y-b.y,a.z-b.z);
  return {distance,net:distance-(a.diameter+b.diameter)/2};
 });
 const small=opts.small??0;
 for(const [i,b]of cols.entries()){
  const d22=i>=4&&i<4+small;
  assert.equal(b.designation,d22?'D22':'D25');
  near(b.diameter,d22?22.2:25.4);near(b.area,d22?387.1:506.7);
 }
 const area=cols.reduce((n,b)=>n+b.area,0);
 const dMin=min(...cols.map(b=>b.diameter)),dMax=max(...cols.map(b=>b.diameter));
 const chord=max(...chords.map(c=>c.distance)),chordClear=max(...chords.map(c=>c.net));
 const sameHoop=max(...check.map(s=>s.maxSupported));
 assert(chordClear<150&&sameHoop>150&&check.map(t=>t.ids.length).join()==='4,8,4');
 const hx=hypot(opts.face-11.1-cols[4].y,opts.face-11.1-cols[4].z);
 const envelope=h=>min(150,max(100,100+(350-h)/3));
 const conditional=min(800/4,6*dMax,envelope(hx),envelope(chord));
 const limit=min(6*dMin,conditional);
 return {check,screen:{small,area,ratio:area/640000,chord,chordClear,sameHoop,dMin,dMax,hx,conditional,limit}};
}
function build(opts){
 model??=trial38();base??=base38(model);
 const g=cageTol(opts),cols=columnsTol(g),hoops=g.hoops,closure=min(...hoops.map(self));
 const support=mixedSupport(g,cols,opts);
 const {hx,limit,conditional}=support.screen;
 const half=max(...hoops.map(p=>p.diameter/2+max(-p.bounds.min[0],p.bounds.max[0])));
 const covers=[],all={},panels=[],columns=[],roof=[];
 const footingLevels=opts.levels;
 const ranges=[],shaftPitches=[];
 for(const floor of [1,2,3]){
  const ref=beamLevels(floor,opts);
  if(floor===3)near(ref.Y[0],163+(opts.raiseY3??0));
  for(const axis of ['X','Y']){
   const {hoops,ties,bars,B,H,schedule}=beamTrial(floor,axis,opts);
   const {n,s,first,offset,length}=schedule;
   const stations={};
   if(floor===3&&axis==='Y')near(bars[0].y+ref.h/2,ref.Y[0]);
   for(const d of model.members.filter(p=>p.id.startsWith('B'+axis+floor))){
    const begin=axis==='Y'&&d.id.endsWith('1')?1:0;
    stations[d.id]=Array.from({length:n},(_,i)=>({outer:first+i*s,ties:first+i*s+offset,phase:(i+begin)%2}));
   }
   const pieces=[...hoops,...ties.flat()];
   const faceCover=[1,2].flatMap(k=>[-1,1].map(sign=>{
    const depth=k===1?H:B;
    return min(...pieces.map(p=>depth/2-(sign<0?-p.bounds.min[k]:p.bounds.max[k])-p.diameter/2),
     ...bars.map(p=>depth/2-sign*(k===1?p.y:p.z)-p.diameter/2));
   }));
   const cover=min(...faceCover);
   const longest=max(...hoops.map(p=>contacts38(p,bars,{faces:true}).maxSupported));
   assert(cover>=40&&longest<=150);
   const tail=max(first,schedule.last);
   const minClosure=min(...hoops.map(self),...ties.flat().map(self));
   assert(minClosure>1&&tail<=50&&s<=8*min(...bars.map(t=>t.diameter)));
   for(const phase of [0,1])for(const [k,t]of ties[phase].entries()){
    const q=contacts38(t,bars,{ct:true}),i=q.bends.findIndex(v=>abs(v-90)<1e-7);
    assert(i===1-phase&&q.hits[i].bar===4+2*k-phase);
   }
   covers.push({floor,axis,faceCover,cover,longest,tail,s,first,offset,minClosure});
   all[axis+floor]={hoops,ties,bars,B,H,length,stations};
  }
  for(const n of model.nodes.filter(v=>v.id[1]===String(floor))){
   const origin=n.z*1000-ref.h/2,key=n.id.slice(2);
   const previous=panels.find(t=>t.id==='N'+(floor-1)+key),bottom=previous?previous.origin+previous.h:0;
   const col=columnSchedule38(floor,origin-bottom);
   if(opts.adjust&&floor>1){
    // Keep shaft-to-panel pitches <=103 across the two tight interfaces.
    col.start-=.5;
    col.end-=floor===3?1:.5;
    col.s=(origin-bottom-col.start-col.end)/(col.n-1);
    col.levels=Array.from({length:col.n},(_,i)=>col.start+i*col.s);
   }
   columns.push({id:'C'+floor+key,base:bottom,...col});
   panels.push({id:n.id,origin,floor,h:ref.h,H:ref.H,X:ref.X,Y:ref.Y});
   if(floor===3)roof.push({id:n.id,top:10080,tip:opts.tip,level:origin+ref.H.at(-1)});
   const reference=[...col.levels.map(t=>bottom+t),...ref.H.map(t=>origin+t)];
   const end=previous?previous.origin+previous.H.at(-1):-footingLevels[0];
   assert(min(ref.H[0],ref.h-ref.H.at(-1))>half);
   for(const [i,a]of reference.entries()){
    const s=a-(i?reference[i-1]:end);
    if(i<=col.n){assert(s<=104+1e-7);shaftPitches.push(s);}
    ranges.push(s);assert(s<=conditional+1e-7);
   }
  }
 }
 const closureCheck=verifyContacts38(hoops,cols,all);
 const measured=min(...roof.map(t=>t.tip-t.level-closureCheck.highest));assert(measured>0);
 const coverFoot=opts.coverFoot,edge=1589-coverFoot;
 const depths=[790-coverFoot-6.35];
 const clear=(790-coverFoot-opts.embed-25.4)/2;
 depths.push(depths[0]-12.7-clear);
 const ext=edge-12.7,side=[90,403,...Array.from({length:4},(_,i)=>403+(ext-403)*(i+1)/4)];
 const top=[...side.map(v=>-v).reverse(),...side];
 const foot={count:base.count,topDiameter:base.topDiameter,bottomDiameter:base.bottomDiameter,
  embedment:opts.embed,edge,stockLength:opts.tip+opts.embed,layers:base.layers.map((r,i)=>({...r,top,
  topDepth:(footingLevels[i]+footingLevels[i+1])/2,bottomDepth:depths[i],bottom:r.bottom.map(t=>t+coverFoot-90)}))};
 assert(base.required<=opts.embed&&clear>=G&&foot.layers.every(l=>l.top.length===12&&l.bottom.length===40));
 const peak=max(...ranges),hc=opts.face*2-22.2;
 const area=max(.3*((400/opts.face)**2-1),.09)*peak*hc*40/500;
 assert(area<=774.2&&peak<=conditional);
 const panelPitches=panels.flatMap(p=>p.H.slice(1).map((h,i)=>({id:p.id,layer:i+2,s:h-p.H[i]})));
 const panelOver=panelPitches.filter(t=>t.s>limit+1e-7);
 const overCount=t=>panelPitches.filter(p=>p.s+2*t>limit+1e-7).length;
 const overPanels=new Set(panelOver.map(t=>t.id)).size;
 assert.equal(panelPitches.length,90);
 assert.equal(overCount(0),opts.small?78:0);assert.equal(overPanels,opts.small?18:0);
 const shafts=columns.map(c=>[c.levels[0],c.levels.at(-1)]);
 assert(shafts.length===18&&panels.length===18&&roof.length===6&&shaftPitches.length===474);
 const columnBars=cols.map((b,i)=>{
  const sources=support.check.map((q,j)=>q.ids.includes(i+1)?j:-1).filter(j=>j>=0);
  assert.equal(sources.length,1);
  const nonSupport=min(...hoops.filter((p,j)=>j!==sources[0]).map(p=>gap(p,g.bars[i]).low));
  assert(nonSupport>=G);
  return {index:i+1,...b,hoop:sources[0],cover:400-max(abs(b.y),abs(b.z))-b.diameter/2,nonSupport};
 });
 const columnFaces=[1,2].flatMap(k=>[-1,1].map(sign=>
  min(...hoops.map(p=>400-(sign<0?-p.bounds.min[k]:p.bounds.max[k])-p.diameter/2))));
 const trueCover=min(...columnFaces);
 near(trueCover,400-opts.face);
 const endPitches=footingLevels.slice(1).map((t,i)=>t-footingLevels[i]);
 const topDepths=foot.layers.map(r=>r.topDepth),bottomDepths=foot.layers.map(r=>r.bottomDepth);
 const barCover=min(...foot.layers.flatMap(r=>[
  1589-max(...r.top.map(abs))-12.7,1589-max(...r.bottom.map(abs))-6.35,
  r.topDepth-12.7,790-r.bottomDepth-6.35,1589-edge]));
 near(barCover,coverFoot);
 const lowerTipReserve=opts.embed-(footingLevels.at(-1)+half);
 assert(lowerTipReserve>0&&opts.tip+opts.embed<=12000);
 return {cols,columnHoops:hoops,all,foot,footingLevels,panels,columns,roof,opts,metrics:{
  columnBars,columnFaces,covers,closure,screen:support.screen,panelOver,overPanels,overHalf:overCount(.5),shaftMax:max(...shaftPitches),footPitch:max(...endPitches),topDepths,bottomDepths,lowerTipReserve,minLP:closureCheck.other,measured,coverCol:400-opts.face,coverFoot,coverRoof:10080-opts.tip,
  half,limit,hx,peak,area,ashRequiredAtPeak:area,clear,referenceRequired:base.required,roofHoopCover:10080-roof[0].level-half,contactCount:closureCheck.count}};
}

// Global axes are [elevation, X, Y]. A full Y line has two spans and
// one physical through bar. Count the through bar once along the complete two-span route.
function assemble(m,{cols,columnHoops,all,foot,footingLevels,panels,columns,roof,opts}){
 const node=id=>m.nodes.find(n=>n.id===id);
 const stock=[],ids=new Set();
 function emit(key,id,owner,type,source,o,rotate=([a,b,c])=>[a,b,c],contact=[]){
  const points=source.points.map(q=>add(rotate(q),o));
  const r=source.diameter/2,u=source.bounds?.min??apply(min,...source.points),v=source.bounds?.max??apply(max,...source.points);
  const lo=add(apply(min,rotate(u),rotate(v)),o).map(w=>w-r),hi=add(apply(max,rotate(u),rotate(v)),o).map(w=>w+r);
  assert(!ids.has(id),id);ids.add(id);
  stock.push({key,id,owner,type,o,points,r,lo,hi,source,contact});
 }
 const longitudinal=new Set();
 const bends=[];
 for(const d of m.members.filter(p=>p.id[0]==='B')){
  const {id}=d,ax=id[1],ix=ax==='X'?1:2,rot=ix===1?([a,b,c])=>[b,a,-c]:([a,b,c])=>[b,c,a];
  const owner=id.substring(0,4),base=xyz(node(d.n1)),end=xyz(node(d.n2));
  const {stations,hoops,ties,bars,length}=all[id.slice(1,3)];
  near(end[ix]-base[ix],800+length);near(end[0],base[0]);near(end[3-ix],base[3-ix]);
  assert(d.localAxis.roll===0&&d.localAxis.strongAxis==='z');
  if(!longitudinal.has(owner)){
   assert(base[ix]===0);longitudinal.add(owner);
   for(const [j,p]of bars.entries()){
    const k=Math.floor(j/2),idx=[1,2,5,6,7,8,9,10,3,4][j],mark=owner+':B'+idx;
    const q=beamRod(k,ax,p,opts);
    emit('B',mark,owner,mark,q,base);
    if(q.primitives)bends.push({mark,start:base,cutLength:q.centerlineLength,R:q.primitives[1].radius,
      sweep:q.primitives[1].sweep,straight:q.primitives[0].length,primitives:q.primitives});
   }
  }
  for(const [k,t]of stations[id].entries()){
   const p=t.phase;
   for(const [j,path]of [hoops[p],...ties[p]].entries()){
    const h=400+(j?t.ties:t.outer),o=add(base,rot([h,0,0])),mark=id+'-'+k+'-'+j;
    // Every intended beam support lies on a straight portion of the bar.
    if(ax==='X')assert(h+path.bounds.min[0]>z1&&h+path.bounds.max[0]<4600-z1);
    const intended=(j?[3+2*j,4+2*j]:[1,2,3,4,5,6,7,8,9,10]).map(t=>owner+':B'+t);
    emit('T',mark,owner,ax+id[2]+'.'+p+'.'+j,path,o,rot,intended);
   }
  }
 }
 for(const n of m.nodes.filter(z=>z.id[1]==='0')){
  const k=n.id.slice(2),root=xyz(n);
  for(const [idx,c]of cols.entries()){
   const start=[-foot.embedment,c.y,c.z],end=[roof.find(v=>v.id.slice(2)===k).tip,c.y,c.z];
   emit('L','L'+k+':'+(idx+1),k,'L'+idx,line(start,end,c.diameter),root);
  }
  const tiers=footingLevels.map((z,i)=>['F'+i,-z]);
  for(const p of panels.filter(t=>t.id.slice(2)===k)){
   const sec=columns.find(t=>t.id==='C'+p.id.slice(1));
   for(const [i,h]of sec.levels.entries())tiers.push(['C'+p.floor+'-'+i,sec.base+h]);
   for(const [i,h]of p.H.entries())tiers.push(['P'+p.floor+'-'+i,p.origin+h]);
  }
  for(const [name,x]of tiers)for(const [i,a]of columnHoops.entries()){
   const contact=([ [1,2,3,4],[5,6,7,8,9,10,11,12],[13,14,15,16] ][i]).map(v=>'L'+k+':'+v);
   emit('P',k+name+':'+i,k,'P'+i,a,add(root,[x,0,0]),undefined,contact);
  }
  for(const [i,layer]of foot.layers.entries())for(const flag of ['top','bottom']){
   const z=-layer[flag+'Depth'],diam=foot[flag+'Diameter'];
   for(const [idx,x]of layer[flag].entries()){
    const pts=[-foot.edge,foot.edge].map(w=>[z,...(i?[x,w]:[w,x])]);
    emit('F',k+flag+i+'-'+idx,k,flag+'-'+idx+'-'+i,line(...pts,diam),root);
   }
  }
 }
 const byType=stock.reduce((o,t)=>(o[t.key]=(o[t.key]??0)+1,o),{});
 assert.deepEqual(byType,{B:150,T:3516,L:96,P:1782,F:624});
 assert.equal(longitudinal.size,15);
 return {stock,byType,bends};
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
    // A column end is a flat cut. A hemispherical cap there
    // would falsely eat another 12.7 mm of the lower-mat clearance.
    const axis=f.type.endsWith('1')?1:2;
    const lateral=max(0,abs(h.points[0][axis]-f.points[0][axis])-h.r);
    dist=hypot(lateral,h.points[0][0]-f.points[0][0])-f.r;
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

 assert.equal(omitted.BT,879*16);
 assert.equal(omitted.LP,594*16);
 assert.equal(seen,stock.length*(stock.length-1)/2);

 return {pieces:stock.length,byType,seen,narrow,consider,contacts:omitted,proof,below:issues.length,issues:issues.slice(0,10)};
}
const robust={face:359.5,beta:31.75,q:23.2,w:154,adjust:true,x:80.8,d:2.2,embed:618,coverFoot:90.5,tip:10039.5,levels:[68,171.5,275,378.5,482]};
export const options={
 plain:{face:360,beta:32,x:80.8,d:2.2,embed:619,coverFoot:90,tip:10040,levels:[68,171,274,377,480]},
 robust,
 robust103:{...robust,levels:[68,171,274,377,480],raiseY3:1.5},
 mixed8:{...robust,levels:[68,171,274,377,480],raiseY3:1.5,small:8},
 mixed12:{...robust,levels:[68,171,274,377,480],raiseY3:1.5,small:12}
};

for(const t of Object.values(options)){Object.freeze(t.levels);Object.freeze(t);}
Object.freeze(options);
export function layoutTolerance38(name){
 assert(Object.hasOwn(options,name));
 const out=build(options[name]);
 return {...out,approved:false,fabricationApproved:false,designTransferAllowed:false};
}

// If the two middle X bars are straight, fitting the same two Y bars
// around a D22 crossing would require a gap greater than the support limit.
function bound(){
 const count=2*9.53+22.2+4*G;
 // Two successive layers parallel to one another may be offset
 // transversely, unlike a crossing pair. Bound that effect explicitly.
 const spread=max(...['X','Y'].map(a=>{
  const z=beamTrial(3,a).bars.map(p=>abs(p.z));
  return max(...z)-min(...z);
 }));
 const reduction=G+9.53-sqrt((G+9.53)**2-spread**2);
 const shortestThree=3*9.53+22.2+4*G-2*reduction;
 const firstY=70+150-(G+19.05)-(G+(15.9+9.53)/2)+reduction;
 const minimumY=(840-696)/2+40+beamTrial(3,'Y').W-55+9.53/2;
 const footMax=(790-90-620-2*12.7)/2;
 assert(count-reduction>150&&shortestThree>150&&firstY<minimumY&&footMax<G);
 return {rigidMiddleGap:count,spread,reduction,threeIntervening:count-reduction,threePerPitch:shortestThree,firstY,minimumY,footMax};
}
function reliefLoads(a,v){
 const {opts,metrics}=v,b=a.bends[0],d=12.7;
 assert.equal(a.bends.length,36);
 for(const t of a.bends){
  assert(/^BX[123][012]:B[5-8]$/.test(t.mark)&&t.primitives.length===7);
  near(t.R,b.R);near(t.sweep,b.sweep);near(t.cutLength,b.cutLength);
  near(t.primitives[6].length,t.straight);
  for(const p of t.primitives.filter(x=>x.kind==='arc'))near(p.radius,t.R);
 }
 const theta=b.sweep,fy=400,bar=126.7,T=bar*fy/1000;
 assert(model.designDetails.reinforcement.filter(t=>t.memberId.startsWith('BX')).every(t=>
  [4,5,6,7].every(i=>abs(t.bars[i].area*1e6-bar)<1e-6&&abs(t.bars[i].diameter*1000-d)<1e-6)));
 const stations=metrics.covers.filter(t=>t.axis==='X');
 const plane=min(...stations.map(r=>400+r.first-z1));
 const axialClear=plane-(12.7+9.53)/2;
 // At the bend the nearest intended transverse piece lies entirely on
 // the straight side. Its normal support and construction tolerances
 // cannot be credited as a reaction to the curvature without a design.
 assert(axialClear>1&&plane>(G+(d+9.53)/2)*Math.tan(theta));
 const core=opts.face-22.2;
 near(b.straight,core+z0);
 const ld=d=>3.5*max(8*d,150,400*d/(5.4*sqrt(40)));
 const forces=[1,1.25].map(k=>({factor:k,barTension:k*T,axialAtTurn:k*T*Math.cos(theta),
  transverse:k*T*Math.sin(theta),turnResultant:2*k*T*Math.sin(theta/2),
  couple:k*T*opts.d/1000,radialPerMetre:1000*k*T/b.R}));
 return {diameter:d,R:b.R,inside:b.R-d/2,angle:theta*180/PI,maxSlope:Math.tan(theta),
  oneRodMm:b.cutLength,addedPerRodMm:b.cutLength-length-2*core,straightThroughCore:2*core,
  straightToCurve:b.straight,outsideCoreBeforeCurve:z0-core,toFace:400-z1,
  nearestSupportPlane:plane,axialClear,ld13StraightReference:ld(d),ld16StraightReference:ld(15.9),
  straight16Equivalent:2*core+(400-core)/1.6,forces,localForceEvidence:false,anchorageCredit:false};
}
function phases(v){
 let transitions=0;
 for(const f of [1,2,3])for(const x of [0,1]){
  const s=v.all['Y'+f].stations,key='BY'+f+x;
  const chain=[...s[key+'0'],...s[key+'1']];
  assert(chain.length===70&&chain.every((p,i)=>p.phase===i%2));
  transitions+=(chain.length-1)*3;
 }
 assert.equal(transitions,1242);
 return transitions;
}
function exactMovement(a,tolerance){
 // Separate non-supporting straight bars at N100. The horizontal
 // projections intersect within both segments. Move them toward each
 // other in elevation; the clearance below is exact, not a chord bound.
 const x=a.stock.find(t=>t.id==='BX10:B9'),y=a.stock.find(t=>t.id==='BY10:B9');
 assert(x.points.length===2&&y.points.length===2);
 const X=x.points[0],Y=y.points[0];
 assert(X[1]<Y[1]&&x.points[1][1]>Y[1]&&Y[2]<X[2]&&y.points[1][2]>X[2]);
 const initial=abs(X[0]-Y[0])-x.r-y.r;
 near(initial,27.8);
 return {members:['BX10:B9','BY100:B9'],intersection:[Y[1],X[2]],elevations:[X[0],Y[0]],
   each:tolerance,initial,actual:initial-2*tolerance};
}
// Additional direct comparisons. F0 is the shallowest embedded cage.
// Include all 3 x 3 ordered pairs at each boundary, without reusing distances.
function buriedChecks(v,a){
 const first=[],buried=[],mat=[],pitches=[],byStack=[];
 for(const p of v.columns.filter(t=>t.id[1]==='1')){
  const owner=p.id.slice(2),parts=a.stock.filter(t=>t.owner===owner);
  const layers=v.footingLevels.map((_,i)=>parts.filter(t=>t.id.startsWith(owner+'F'+i+':')));
  const above=parts.filter(t=>t.id.startsWith(owner+'C1-0:'));
  const steel=parts.filter(t=>t.id.startsWith(owner+'top'));
  assert(above.length===3&&steel.length===24&&layers.every(t=>t.length===3));
  const pitch=p.start+v.footingLevels[0];
  pitches.push(pitch);
  const local=[];
  for(const [i,group]of layers.entries())for(const t of group){
   for(const q of i?layers[i-1]:above){
    const d=chordDistance(t,q);
    if(i)buried.push(d);else{first.push(d);local.push(d);}
   }
   for(const q of steel)mat.push(chordDistance(t,q));
  }
  byStack.push({column:p.id,pitch,minimum:min(...local)});
 }
 assert(first.length===54&&buried.length===216&&mat.length===2160);
 const crossingLimit=(v.metrics.footPitch-v.foot.topDiameter-22.2)/2;
 near(min(...mat),crossingLimit);
 assert(min(...first,...buried,...mat)>=G);
 return {firstPitch:max(...pitches),firstPairs:first.length,firstGap:min(...first),buriedPairs:buried.length,
  buriedGap:min(...buried),matPairs:mat.length,matGap:min(...mat),crossingLimit,byStack};
}

function sensitivity(v,out,a,each){
 const m=v.metrics,lower=min(...Object.values(out.proof).map(q=>q.n))-2*each;
 const residualCover=min(m.coverCol-40,m.coverFoot-90,m.coverRoof-40,
  ...m.covers.map(q=>q.cover-40))-each;
 const endMargin=50-max(...m.covers.map(q=>q.tail))-each;
 const shaftMargin=104-m.shaftMax-2*each,footMargin=104-m.footPitch-2*each;
 const pitchMargin=min(shaftMargin,footMargin);
 const supports=150-max(...m.covers.map(q=>q.longest))-2*each;
 const panelMargin=m.limit-m.peak-2*each,largeBarPanelMargin=m.screen.conditional-m.peak-2*each;
 const allPitchMargin=min(pitchMargin,panelMargin);
 const closure=m.closure-2*each;
 const witness=exactMovement(a,each);
 return {each,lower,margin:lower-80/3,coverMargin:residualCover,firstMargin:endMargin,
  shaftMargin,footMargin,pitchMargin,allPitchMargin,panelMargin,largeBarPanelMargin,supportMargin:supports,closure,witness};
}

// Fixed upright outer D22 legs unavoidably cross both straight D16 rows.
// Their forbidden axial intervals overlap. No seventh identical planar
// tier can subdivide that interval. Do not generalize to a changed route.
function endBands(v,a){
 const [outer]=v.columnHoops;
 for(const i of [4,6,8,10]){
  const p=outer.primitives[i],k=abs(p.startTangent[1])>.99?1:2;
  assert(p.kind==='line'&&p.start[k]*p.end[k]<0);
  assert(min(abs(p.start[k]),abs(p.end[k]))>=55);
  near(p.start[0],0);near(p.end[0],0);
 }
 // Check the member-facing leg, even at exterior joints where the D16
 // terminates before reaching the opposite leg. Test both rods in each row.
 const projections=[];
 for(const panel of v.panels){
  const node=xyz(model.nodes.find(t=>t.id===panel.id));
  const beams=model.members.filter(t=>t.id[0]==='B'&&(t.n1===panel.id||t.n2===panel.id));
  assert([2,3].includes(beams.length)&&new Set(beams.map(t=>t.id[1])).size===2);
  for(const beam of beams){
   const axis=beam.id[1],k=axis==='X'?1:2,j=3-k;
   const s=beam.n1===panel.id?1:-1,owner=beam.id.slice(0,4);
   assert(v.all[axis+panel.floor].B<.75*800);
   const leg=outer.primitives.find(t=>t.kind==='line'&&abs(t.startTangent[j])>.99&&s*t.start[k]>0);
   near(s*leg.start[k],v.opts.face-11.1);near(leg.start[k],leg.end[k]);
   near(leg.start[0],0);near(leg.end[0],0);
   for(const id of [1,2,3,4]){
    const rod=a.stock.find(t=>t.id===owner+':B'+id),[p,q]=rod.points;
    assert(rod.points.length===2&&rod.r===15.9/2);
    const delta=p[j]-node[j],face=node[k]+leg.start[k],height=p[0]-panel.origin;
    near(abs(delta),55);near(p[j],q[j]);near(p[0],q[0]);
    near(height,panel[axis][id<3?0:4]);
    assert(p[k]<face&&q[k]>face&&(leg.start[j]-delta)*(leg.end[j]-delta)<0);
    projections.push({panel:panel.id,beam:beam.id,bar:id,height,face,offset:delta});
   }
  }
 }
 assert.equal(projections.length,168);
 const rows=[];
 for(const {floor,X,Y,H}of v.panels.filter(t=>t.id.endsWith('00'))){
  for(const [end,lower,upper]of [['lower',X[0],Y[0]],['upper',Y[4],X[4]]]){
   const radius=(15.9+22.2)/2;
   const lo=lower-G-radius,hi=upper+G+radius;
   assert(upper-lower<2*(G-1+radius)&&lower<upper);
   assert(H[0]<=lo+1e-7&&H.at(-1)>=hi-1e-7);
   const width=hi-lo;
   assert(width-2>6*22.2);
   rows.push({floor,end,lo,hi,width,withoutMovement:width-2});
  }
 }
 assert.equal(rows.length,6);
 return {bands:rows,projections};
}
function verifyMixed(v){
 const {opts,metrics:m,cols}=v;
 const origins=columnsTol(cageTol(options.robust103));
 const stale=cols.map((b,i)=>({...b,y:origins[i].y,z:origins[i].z}));
 const reassigned=[];
 for(const [i,b]of cols.entries()){
  const shift=hypot(b.y-origins[i].y,b.z-origins[i].z);
  if(b.designation==='D22'){near(shift,1.6);reassigned.push(i+1);}else near(shift,0);
 }
 assert.equal(reassigned.length,opts.small);
 const noContact=()=>contacts38(v.columnHoops[1],stale,{minimumAngle:PI/4});
 assert.throws(noContact,/BEND_CONTACT/);
 if(opts.small===12)assert.throws(()=>contacts38(v.columnHoops[2],stale),/BEND_CONTACT/);
 return {reassigned,rejectedUnmoved:true,area:m.screen.area,ratio:m.screen.ratio,
  gapAtUnmovedSupport:1.6,largeBarLimit:m.screen.conditional,strictLimit:m.screen.limit};
}

export function auditTolerance38(name,{fresh=false,details=false}={}){
 const v=layoutTolerance38(name),a=assemble(model,v),out=compare(a,fresh),m=v.metrics;
 const phase=phases(v),curve=reliefLoads(a,v),straightBound=bound(),footing=buriedChecks(v,a);
 assert.equal(out.below,0);assert.equal(out.seen,19019028);assert.equal(out.pieces,6168);
 const minGap=min(...Object.values(out.proof).map(q=>q.n));
 const half=sensitivity(v,out,a,.5),six=sensitivity(v,out,a,.6);
 near(half.lower,minGap-1);near(six.witness.actual,26.6);
 assert(half.margin>0&&six.witness.actual<80/3&&half.closure>0&&half.supportMargin>0);
 if(name==='plain'){
  near(minGap,27.7);assert(half.coverMargin<0&&half.firstMargin<0&&half.shaftMargin<0);
  near(half.shaftMargin,-1);near(half.footMargin,0);
 }else{
  assert(half.coverMargin>=0&&half.firstMargin>0&&half.shaftMargin>=-1e-7);
  near(footing.firstPitch,103);near(footing.firstGap,31.23245735);
  if(name==='robust'){
   near(minGap,27.75232218);near(half.footMargin,-.5);near(footing.matGap,27.95);
  }else{
   near(minGap,27.7);near(half.footMargin,0);near(half.pitchMargin,0);near(half.margin,1/30);
   near(footing.buriedGap,footing.firstGap);near(footing.matGap,27.7);
   assert.deepEqual(m.topDepths,[119.5,222.5]);assert.deepEqual(m.bottomDepths,[693.15,652.4]);
   const unchanged=[119.75,223.25].map((t,i)=>v.footingLevels[i+1]-t-(25.4+22.2)/2);
   near(unchanged[0],27.45);near(unchanged[1],26.95);
   footing.ifTopDepthsUnchanged=unchanged;
  }
 }
 const panelPitchStatus=m.overPanels?'NG':'NOMINAL_ONLY';
 const {bands,projections}=endBands(v,a),mixed=v.opts.small?verifyMixed(v):null;
 if(v.opts.small){
  near(m.limit,133.2);near(half.panelMargin,-9.3);near(half.allPitchMargin,-9.3);
  assert(m.overHalf===78&&half.largeBarPanelMargin>0&&half.pitchMargin===0);
  near(m.screen.area,name==='mixed8'?7150.4:6672);
 }
 if(v.opts.raiseY3){
  near(out.proof.BP.n,27.7);
  near(v.all.Y3.bars[0].y+420,164.5);
  near(v.all.Y3.bars[1].y+420,164.5);
  near(m.covers.at(-1).faceCover[0],68.974683964);
 }
 const summary={source:C38,name,panelPitchStatus,bandCrossings:projections.length,panelPitchLimit:m.limit,peak:m.peak,overPanels:m.overPanels,
  panelOver:m.panelOver.length,overHalf:m.overHalf,area:m.screen.area,raisedY3:v.opts.raiseY3??0,scope:'OFF_MODEL_GEOMETRY_SENSITIVITY',approved:false,
  fabricationApproved:false,designTransferAllowed:false,qualification:'REVIEW_REQUIRED',
  gap:minGap,threshold:G,aggregate:20,contactLocations:m.contactCount,phase,
  positionsExamined:out.pieces,pairs:out.seen,below:out.below,half,six,
  footPitch:m.footPitch,firstPitch:footing.firstPitch,firstGap:footing.firstGap,matGap:footing.matGap,
  excluded:['FIELD_TOLERANCE','CONTACT_AFTER_MOVEMENT','FABRICATION','BEND_FORCE_SUPPORT',
   'CYCLIC_QUALIFICATION','NEW_STRENGTH','ANCHORAGE','GROUND','TOPOLOGY','TORSION','PUNCHING']};
 if(!details)return summary;
 return {...summary,metrics:m,footing,bands,projections,mixed,curve,proof:out,straightBound,options:v.opts,
  stock:a.bends,columns:v.columns,panels:v.panels,roof:v.roof,foot:v.foot,
  cage:v.columnHoops.map(t=>({diameter:t.diameter,primitives:t.primitives})),
  beamCages:Object.fromEntries(Object.entries(v.all).map(([k,t])=>[k,{bars:t.bars,stations:t.stations,
    phases:t.hoops.map((p,i)=>[p,...t.ties[i]].map(q=>q.primitives))}]))};
}
if(import.meta.main){
 const args=process.argv.slice(2);
 assert(args.includes('--check')&&args.every(t=>['--check','--fresh','--details'].includes(t)));
 const details=args.includes('--details'),fresh=args.includes('--fresh');
 const results=Object.keys(options).map(name=>auditTolerance38(name,{fresh,details}));
 console.log(JSON.stringify(results,null,details?0:2));
}
