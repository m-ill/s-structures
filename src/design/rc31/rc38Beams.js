import {filletBarPath3d} from '../rc/filletBarPath3d.js';
import {bentBarPath3d} from '../rc/bentBarPath3d.js';
import {crossTieGeometry} from '../rc/crossTieGeometry.js';
import {rc34DetailHook} from './rc34DetailHook.js';
import {bars38,gap} from './rc38Paths.js';
import {contacts38,clear38} from './rc38Contacts.js';
import {dims38,beamSchedule38,need38 as need} from './rc38Model.js';
const {cos,sin,min,max,PI,abs}=Math;
const db=9.53;
const add=(a,b,k)=>a.map((v,i)=>v+b[i]*k);
// Stagger two 135° D10 hooks axially by 14 mm. Keep both vertical
// sides planar with a tangent transition along the top edge.
function wrap(a,b,W,delta){
 const R=db*3.5,up=b+W-55,dn=a-W+55,h=PI*.75,base=[0,up-R,W-R];
 const p=filletBarPath3d([[delta,up,W-R],[delta,up,23],[0,up,-23],[0,up,-W],[0,dn,-W],[0,dn,W],[0,up-R,W]],R);
 if(p.status!=='OK')throw Error(p.reason);
 const first=[delta,up-R,W-R],end=base;
 const l=[0,cos(h),sin(h)],v=[0,sin(h),-cos(h)],t=[0,cos(h),-sin(h)];
 const s=add(first,l,R),e=add(end,[0,sin(h),cos(h)],R);
 const path=bentBarPath3d([{kind:'line',start:add(s,v,-75),end:s},
  {kind:'arc',center:first,radius:R,u:l,v,sweep:h},...p.primitives,
  {kind:'arc',center:end,radius:R,u:[0,0,1],v:[0,1,0],sweep:h},
  {kind:'line',start:e,end:add(e,t,75)}]);
 if(path.status!=='OK')throw Error(path.reason);
 return {...path,units:{length:'mm'},diameter:db}
}
export function beamPaths38(floor,axis,delta=14){
 const dims=dims38[floor-1],h=dims[1],size=axis==='X'?0:2;
 const B=dims[size],H=dims[size+1],sides=['right','left','left'],schedule=beamSchedule38(axis);
 const layout=bars38(h),bars=layout[axis],W=layout.beamHoopWidthCentreMm/2;
 const d={cover:.04,bars:bars.map(({y,z,diameter})=>({y:y/1000,z:z/1000,diameter:diameter/1000})),
  tieClosure:'standard-135',tieHookTail:.075,tieBendInsideRadius:.01906,stirrups:{diameter:.00953,spacing:schedule.s/1000},
  tieFirstStart:schedule.first/1000,tieFirstEnd:schedule.last/1000,crossTieBarPairs:['3:4','5:6','7:8'],
  crossTiePlaneOffsets:sides.map(()=>String(schedule.offset/1000)),crossTieHookSides:sides};
 const options={B:B/1000,H:H/1000,length:schedule.length/1000,cover:.04};
 const hoop=wrap(bars[0].y,bars.at(-1).y,W,delta);
 const pieces=crossTieGeometry(d,options).pieces;
 need(pieces.length===3&&pieces.every(p=>abs(p.planeOffset*1000-schedule.offset)<1e-8),
  'CROSS_TIE_COUNT');
 const ties=Array.from([0,1],i=>pieces.map(t=>{
  const c=rc34DetailHook(t,i,options);
  const path=bentBarPath3d(c.path.primitives.map(r=>r.kind==='line'?{kind:'line',start:r.start.map(v=>1000*v),end:r.end.map(v=>1000*v)}:{kind:'arc',center:r.center.map(v=>1000*v),u:r.u,v:r.v,radius:r.radius*1000,sweep:r.sweep}));
  if(path.status!=='OK')throw Error(path.reason);
  return {...path,units:{length:'mm'},diameter:db};
 }));
 // Mirror the closure across the width in successive sets. At the same
 // time swap the physical end with the 90-degree cross-tie hook.
 const reflect=([x,y,z])=>[x,y,-z];
 const mirror=bentBarPath3d(hoop.primitives.map(p=>p.kind==='line'?
  {kind:p.kind,start:reflect(p.start),end:reflect(p.end)}:
  {kind:p.kind,center:reflect(p.center),radius:p.radius,u:reflect(p.u),v:reflect(p.v),sweep:p.sweep}));
 need(mirror.status==='OK','BEAM_REFLECTION');
 return {hoops:[hoop,{...mirror,diameter:db,units:{length:'mm'}}],ties,W,bars,B,H,schedule};
}

function cover(path,B,H){
 const b=path.bounds;
 return min(H/2-max(-b.min[1],b.max[1]),B/2-max(-b.min[2],b.max[2]))-path.diameter/2;
}

export function beamAudit38(floor,axis){
 const {hoops,ties,bars,B,H,schedule}=beamPaths38(floor,axis);
 const {s,n,first,last,offset}=schedule;
 const covered=hoops.map(p=>contacts38(p,bars,{faces:true}));
 const anchors=ties.map(row=>row.map(p=>contacts38(p,bars,{ct:true})));
 for(const [i,r] of anchors.entries()){
  need(covered[i].ids.length===10&&covered[i].maxSupported<150&&
   r.every((t,j)=>t.ids.join()===([3+2*j,4+2*j]).join()&&abs(t.bends[i]-135)<1e-8),'BEAM_CONTACT');
 }
 const all=[...hoops,...ties.flat()];
 const edge=min(...all.map(p=>cover(p,B,H)));
 let least=Infinity;
 // Each period has four distinct pieces. Check both phases, every pair
 // within the set and all 16 ordered pairs at the adjacent set.
 for(const i of [0,1]){
  const group=k=>[hoops[k],...ties[k]];
  const other=group(1-i),row=group(i);
  for(const [k,a] of row.entries()){
   for(const [j,b]of row.entries())if(j>k)least=min(least,gap(a,b,k?offset:0,offset).low);
   for(const [j,b]of other.entries())least=min(least,gap(a,b,k?offset:0,s+(j?offset:0)).low);
  }
 }
 // Independent lower bounds for any non-neighbour and for the connection
 // with the column cage across the face. All CT paths are planar.
 const reach=max(offset,...hoops.map(p=>p.bounds.max[0]));
 need(hoops.every(p=>p.bounds.min[0]>=-1e-9)&&ties.flat().every(p=>p.points.every(v=>abs(v[0])<1e-8))&&
  abs(first+(n-1)*s+last-schedule.length)<1e-8&&last-reach>=db/2,'TRANSVERSE_EXTENT');
 const beyond=2*s-reach-db;
 const face=40+min(first,last-offset,last-max(...hoops.map(p=>p.bounds.max[0])))-db/2;
 need(max(first,last)<=50&&s<=min(...bars.map(b=>8*b.diameter))&&
   min(least,beyond,face)>clear38&&edge>=40,'BEAM_CAGE');
 const maxSupport=max(...covered.map(t=>t.maxSupported));
 return {floor,axis,B,H,...schedule,edge,face,beyond,least,maxSupport,numberOfTies:3*n,
  closure:min(...covered.map(t=>t.closure)),lengths:[hoops[0],...ties[0]].map(t=>t.centerlineLength)};
}
