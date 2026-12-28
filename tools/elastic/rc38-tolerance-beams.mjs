import {filletBarPath3d} from '../../src/design/rc/filletBarPath3d.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {crossTieGeometry} from '../../src/design/rc/crossTieGeometry.js';
import {rc34DetailHook} from '../../src/design/rc31/rc34DetailHook.js';
import {bars38} from '../../src/design/rc31/rc38Paths.js';
import {dims38,beamSchedule38,need38 as need} from '../../src/design/rc31/rc38Model.js';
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
export function shifted(floor,opt={}){
 const h=dims38[floor-1][1];
 const H=opt.H??[[68,206,337.5,472.5,604,742],[69.5,211,348,487,624,765.5],[70,210+(opt.raiseY3?opt.raiseY3-.25:0),350,490,630,770]][floor-1];
 const e=[115,118,118][floor-1];
 const x=opt.x??81,y=opt.y??43.75;
 const X=opt.X??[e,H[2]-x,H[2]+x,H[4]-45.5,h-e];
 const Y=opt.Y??[H[1]-47+(floor===3&&opt.raiseY3 ? .25 : 0),H[2]-y,H[2]+y,H[3]+45.5,H[4]+47];
 const layout=bars38(h);
 for(const [axis,v]of [['X',X],['Y',Y]])layout[axis].forEach((p,i)=>p.y=v[Math.floor(i/2)]-h/2);
 return {h,H,X,Y,layout};
}
function beamStations(axis,opt){
 const normal=beamSchedule38(axis);
 if(!opt.adjust)return normal;
 const {length,n}=normal,first=12,s=(length-2*first)/(n-.5),offset=s/2;
 return {length,n,first,last:first+offset,s,offset};
}
export function beamTrial(floor,axis,opt={},delta=14){
 const dims=dims38[floor-1],h=dims[1],size=axis==='X'?0:2;
 const B=dims[size],H=dims[size+1],sides=['right','left','left'],schedule=beamStations(axis,opt);
 const {layout}=shifted(floor,opt),bars=layout[axis],W=layout.beamHoopWidthCentreMm/2;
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
