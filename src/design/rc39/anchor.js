// RC39 synthetic beam schedule and joint anchorage. Local sizes in mm,
// nominal steel in mm². Explicit centerlines are not a fabrication release.

import {filletBarPath3d} from '../rc/filletBarPath3d.js';
import {bentBarPath3d} from '../rc/bentBarPath3d.js';
import {crossTieGeometry} from '../rc/crossTieGeometry.js';
import {rc34DetailHook} from '../rc31/rc34DetailHook.js';
import {contacts38,clear38} from '../rc31/rc38Contacts.js';
import {gap} from '../rc31/rc38Paths.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';
import {compressionDevelopment,hookDevelopment,tensionDevelopment} from '../rc/kdsAnchorage.js';

const {abs,max,min,sqrt,PI,sign,sin,cos,ceil}=Math;
const require39=(ok,code)=>{if(!ok)throw Error('RC39_BEAM_'+code)};
const pitchLevels={X:[-279.35,-145.95,-7.95,145.95,279.35],Y:[-266.65,-130.05,7.95,130.05,266.65]};
const firstStorey={X:[-271.85,-141.95,-7.95,141.95,271.85],Y:[-259.15,-126.05,7.95,126.05,259.15]};
const hookRadius=45,hookTail=158,barHalfWidth=60;
export function bars39(axis,floor=2){
 require39([1,2,3].includes(floor),'STOREY');
 require39(axis==='X'||axis==='Y','AXIS');
 return (floor===1?firstStorey:pitchLevels)[axis].flatMap((y,i)=>[-1,1].map(s=>{
  const [diameter,area,designation]=i===0||i===4?[12.7,126.7,'D13']:[15.9,198.6,'D16'];
  return {y,z:s*barHalfWidth,diameter,area,designation};
 }));
}

// At the two perimeter lines both axes terminate. At the middle grid
// line the same Y bar passes through the joint with no artificial splice.
// Return [height,X,Y] for the column verifier, sorted X then Y, bottom up.
export function jointBeams39(colB,cover,nodeX,nodeY,floor=2){
 require39([0,1].includes(nodeX)&&[0,1,2].includes(nodeY),'GRID');
 require39(Number.isFinite(colB)&&colB>0&&Number.isFinite(cover)&&cover>=40,'COLUMN');
 const half=colB/2,core=half-cover-15.9;
 return ['X','Y'].flatMap(axis=>bars39(axis,floor).map(({y,z,diameter},i)=>{
  const x=axis==='X',dir=x?2*nodeX-1:nodeY-1,hook=dir!==0&&(i<2||i>=8);
  const point=(a,b=z)=>[y,...(x?[a,-b]:[b,a])];
  const way=dir||1,reach=dir?core-(hook?diameter/2:0):half;
  const vertices=[point(-way*half),point(way*reach)];
  if(hook)vertices.push(point(dir*reach,z+sign(z)*(hookRadius+hookTail)));
  const path=filletBarPath3d(vertices,hookRadius,{maxAngle:PI/48});
  require39(path.status==='OK','JOINT_PATH');
  return {...path,axis,dir,index:i,diameter,units:{length:'mm'},kind:hook?'hook':dir?'straight':'through'};
 }));
}

export function beamSchedule39(axis,colB){
 require39((axis==='X'||axis==='Y')&&Number.isFinite(colB)&&colB>0&&colB<3400,'SPAN');
 const length=(axis==='X'?4600:3400)-colB;
 const first=27,last=27,offset=-db,n=ceil((length-first-last)/60)+1;
 const s=(length-first-last)/(n-1);
 return {n,s,first,last,offset,offsets:[offset,-offset,offset],length};
}
const db=9.53,R=db*3.5,W=barHalfWidth+(15.9+db)/2;
// Solve external tangency of the D13 corner and the D16 rows to one hoop.
const U=R-sqrt((R-(12.7+db)/2)**2-(R-(15.9+db)/2)**2);
const add=(a,b,k)=>a.map((v,i)=>v+b[i]*k);
// Form the closure using a tangent transition above the highest CT.
// This leaves the three contact points on each vertical leg in one plane.
function wrap(a,b,W,delta){
 const R=db*3.5,up=b+U,dn=a-U,h=PI*.75,base=[0,up-R,W-R];
 const p=filletBarPath3d([[0,up,W-R],[0,up,-W],[0,dn,-W],[0,dn,W],[0,up-R-35,W],[delta,up-R-10,W],[delta,up-R,W]],R);
 if(p.status!=='OK')throw Error(p.reason);
 const first=base,end=[delta,up-R,W-R];
 const l=[0,cos(h),sin(h)],v=[0,sin(h),-cos(h)],t=[0,cos(h),-sin(h)];
 const s=add(first,l,R),e=add(end,[0,sin(h),cos(h)],R);
 const path=bentBarPath3d([{kind:'line',start:add(s,v,-75),end:s},
  {kind:'arc',center:first,radius:R,u:l,v,sweep:h},...p.primitives,
  {kind:'arc',center:end,radius:R,u:[0,0,1],v:[0,1,0],sweep:h},
  {kind:'line',start:e,end:add(e,t,75)}]);
 if(path.status!=='OK')throw Error(path.reason);
 return {...path,units:{length:'mm'},diameter:db}
}
export function beamPaths39(axis,colB,B,H,floor=2,delta=11,sides=['right','right','left']){
 const schedule=beamSchedule39(axis,colB),bars=bars39(axis,floor);
 const d={cover:.04,bars:bars.map(({y,z,diameter})=>({y:y/1000,z:z/1000,diameter:diameter/1000})),
  tieClosure:'standard-135',tieHookTail:.075,tieBendInsideRadius:.01906,stirrups:{diameter:.00953,spacing:schedule.s/1000},
  tieFirstStart:schedule.first/1000,tieFirstEnd:schedule.last/1000,crossTieBarPairs:['3:4','5:6','7:8'],
  crossTiePlaneOffsets:schedule.offsets.map(v=>String(v/1000)),crossTieHookSides:sides};
 const options={B:B/1000,H:H/1000,length:schedule.length/1000,cover:.04};
 const hoop=wrap(bars[0].y,bars.at(-1).y,W,delta);
 const pieces=crossTieGeometry(d,options).pieces;
 require39(pieces.length===3&&pieces.every((p,i)=>abs(p.planeOffset*1000-schedule.offsets[i])<1e-8),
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
 require39(mirror.status==='OK','BEAM_REFLECTION');
 return {hoops:[{...mirror,diameter:db,units:{length:'mm'}},hoop],ties,W,bars,B,H,schedule};
}

function cover(path,B,H){
 const b=path.bounds;
 return min(H/2-max(-b.min[1],b.max[1]),B/2-max(-b.min[2],b.max[2]))-path.diameter/2;
}
// Projection of the actual closed outline. A sharp rectangle would add
// concrete at all four radii. CT steel receives no vertical shear credit.
export function beamHoop39(axis,floor=2){
 const h=2*(bars39(axis,floor).at(-1).y+U),w=2*W;
 return {w,h,outerW:w+db,outerH:h+db,R,
  Aoh:w*h-(4-PI)*R**2,ph:2*(w+h)-(8-2*PI)*R};
}
const shifted=(p,d)=>[p[0]+d,p[1],p[2]];
const near=(a,b)=>abs(a-b)<1e-7;
function part(p,index){
 const from=p.primitiveIndices.indexOf(index),to=p.primitiveIndices.lastIndexOf(index)+1;
 require39(from>=0&&to>from,'PART');
 return {diameter:p.diameter,points:p.points.slice(from,to+1),segmentErrors:p.segmentErrors.slice(from,to)};
}

// Every CT is wired to each vertical leg and the corresponding two D16s.
// The upper 135° tail crosses one closure tail. Check this seventh contact
// directly, including the intersection on both finite straight lengths.
function contactSet(hoop,ties,offsets){
 const p=hoop.primitives;
 require39(p.length===15&&p[4].kind==='line'&&p[8].kind==='line','HOOP_SEGMENTS');
 let least=Infinity,contacts=0;
 for(const [i,t]of ties.entries()){
  const off=offsets[i];
  require39(near(abs(off),db)&&t.points.every(q=>near(q[0],0)),'CT_PLANE');
  const parts=t.primitives;
  for(const k of [4,8]){
   const {start,end}=p[k],arcs=[parts[1],parts[3]];
   const a=arcs.find(r=>sign(r.center[2])===sign(start[2]));
   // The outward apex of both CT arcs lies on a side leg in projection.
   const point=[0,a.center[1],a.center[2]+sign(start[2])*a.radius];
   const hit=segmentClosest(start,end,point,point);
   require39(hit.distance<1e-7&&hit.s>0&&hit.s<1&&near(start[0],0)&&near(end[0],0)&&
    t.points.some(q=>q.every((v,j)=>near(v,point[j]))),'CT_LEG_BEARING');
   contacts++;
  }
  for(const [k,r]of p.entries()){
   if(k===4||k===8)continue;
   if(k===0&&i===2){
    const a=[parts[0],parts.at(-1)].find(l=>l.length>=75-1e-7);
    const {distance,s,t:q}=segmentClosest(r.start,r.end,shifted(a.start,off),shifted(a.end,off));
    require39(near(distance,db)&&min(s,q)>0&&max(s,q)<1&&near(r.start[0],0)&&near(r.end[0],0),'CT_TAIL_BEARING');
    contacts++;
   }else least=min(least,gap(part(hoop,k),t,0,off).low);
  }
 }
 require39(contacts===7,'CT_BEARINGS');
 return {contacts,least};
}

// Check every ordered neighbour under ±5 mm independent axial placement.
// At non-overlapping x bounds the pair distance is monotone in pitch.
// Internal contacts require an assembled jig, not six loose bar offsets.
export function beamAudit39(axis,colB,B,H,floor=2){
 const {hoops,ties,bars,schedule}=beamPaths39(axis,colB,B,H,floor);
 const {n,s,length,first,last,offsets}=schedule;
 const hoop=beamHoop39(axis,floor),tol=5,jig=2;
 const covered=hoops.map(p=>contacts38(p,bars,{faces:true}));
 const phases=ties.map(row=>row.map(p=>abs(p.primitives[1].sweep)<2?'negative-z':'positive-z'));
 const anchors=ties.map(row=>row.map(p=>contacts38(p,bars,{ct:true})));
 const edge=min(...[...hoops,...ties.flat()].map(p=>cover(p,B,H)));
 const reach=max(...hoops.map(p=>p.bounds.max[0]));
 const advance=max(reach,...offsets.map(abs)),face=min(first,last)-advance-db/2-tol;
 const firstMax=max(first,last)+advance+tol,interval=s+2*tol,local=interval+reach;
 const width=2*barHalfWidth-max(...bars.map(b=>b.diameter));
 const height=min(...bars.slice(2).map(({y,diameter},i)=>y-bars[i].y-(diameter+bars[i].diameter)/2));
 const group=i=>[hoops[i],...ties[i]],shift=[0,...offsets];
 const far=2*s-2*tol+min(...shift)-advance-db;
 let adjacent=Infinity,internal=Infinity,maxSupport=0,unbound5=Infinity,adjacent7=Infinity;
 for(const i of [0,1]){
  const row=group(i),other=group(1-i),a=anchors[i],h=covered[i];
  require39(h.ids.length===10&&h.maxSupported<150&&a.every((c,j)=>
    c.ids.join()===[3+j*2,4+j*2].join()&&near(c.bends[i],135)&&near(c.bends[1-i],90)),'TRANSVERSE_SUPPORT');
  maxSupport=max(maxSupport,h.maxSupported);
  internal=min(internal,contactSet(hoops[i],ties[i],offsets).least,...a.map(c=>c.minOther));
  for(const [k,p]of row.entries()){
   for(const [j,q]of row.entries())if(k>0&&j>k){
    const r=gap(p,q,shift[k],shift[j]);
    internal=min(internal,r.low);
    // Upper distance at a particular witness after independently
    // displacing loose CTs along their original shortest chord.
    unbound5=min(unbound5,r.high-2*tol);
   }
   for(const [j,q]of other.entries()){
    const delta=s-2*tol+shift[j];
    require39(p.bounds.max[0]+shift[k]<q.bounds.min[0]+delta,'ORDER');
    // The first bound allows arbitrary movement within a 5 mm
    // spatial radius. Retain the explicit all-axial check as well.
    adjacent=min(adjacent,gap(p,q,shift[k],delta+2*tol).low-2*tol,
     gap(p,q,shift[k],delta).low);
    adjacent7=min(adjacent7,gap(p,q,shift[k],delta-4).high);
   }
  }
 }
 const supportGap=face+40-tol,supportAt2=maxSupport+2*jig;
 const reserve=min(width-2*tol,height-2*tol,far,adjacent,internal-2*jig,supportGap)-clear38;
 require39(near(length,first+last+(n-1)*s)&&near(edge,min(B-hoop.outerW,H-hoop.outerH)/2),'ENVELOPE');
 require39(supportAt2<150&&face>=0&&firstMax<=50&&B>=max(250,.3*H)&&B<colB+1.5*H&&
  edge-tol>=40&&local<=min(8*12.7,24*db,300)&&reserve>=0,'COVER_OR_GAP');
 return {axis,floor,B,H,hoop,...schedule,interval,local,edge,coverAt5:edge-tol,firstMax,maxSupport,adjacent,
  internal,jig,supportAt2,phases,face,supportGap,far,width,height,reserve,contacts:n*7,crossTies:n*3,
  unbound5,coverAt7:edge-7,adjacent7,
  closure:min(...covered.map(h=>h.closure)),cut:group(0).map(p=>p.centerlineLength),
  status:'OK',fabricationApproved:false};
}
// Each X/Y pair bearing in the same layer is tied at the actual 3-D
// intersection of the two straight portions. Test all remaining pieces,
// including the hooks on a pair with a designated crossing.
function beamCrossings(paths){
 let contacts=0,least=Infinity,pairs=0,freeAt5=Infinity;
 for(const [i,a] of paths.entries())for(const b of paths.slice(i+1)){
  const tied=a.axis!==b.axis&&Math.floor(a.index/2)===Math.floor(b.index/2);
  pairs++;
  for(const [j,p]of a.primitives.entries())for(const [k,q]of b.primitives.entries()){
   if(tied&&!j&&!k){
    const {distance,s,t}=segmentClosest(p.start,p.end,q.start,q.end);
    require39(min(s,t)>0&&max(s,t)<1&&near(distance,(a.diameter+b.diameter)/2),'PAIR_CONTACT');
    // Counterexample: move both loose crossing layers toward each
    // other by 5 mm in height before the bearing ties are installed.
    freeAt5=min(freeAt5,distance-10-(a.diameter+b.diameter)/2);
    contacts++;
   }else least=min(least,gap(part(a,j),part(b,k)).low);
  }
 }
 // Three independent ±5 mm components per non-contact piece plus up
 // to 5 mm tail extension on each hook. Rigid tied crossings stay seated.
 const at5=least-10*sqrt(3)-10;
 require39(pairs===190&&contacts===20&&at5>=clear38,'JOINT_BEAM_GAP');
 return {contacts,pairs,least,at5,freeAt5};
}

// The outer surface of a bend, or the cut end of a straight bar, is
// gauged from the actual inside face of the opposite column hoop. Free
// tip errors have a separate sensitivity, never a fabricated tolerance.
export function checkEnd39(path,{colB,cover,panelH,above,below,floor=2}){
 const {dir,kind,diameter:d,axis,index,primitives:p}=path;
 const a=axis==='X'?1:2,b=3-a,h=colB/2,core=h-cover-15.9;
 const width=i=>max(-path.bounds.min[i],path.bounds.max[i]);
 const hook=kind==='hook',through=kind==='through',bar=bars39(axis,floor)[index];
 const key={axis,index,kind,d};
 require39(path.status==='OK'&&bar&&near(d,bar.diameter)&&near(p[0].start[0],bar.y)&&
  near(p[0].start[b],axis==='X'?-bar.z:bar.z)&&
  p[0].kind==='line'&&near(abs(p[0].endTangent[a]),1)&&near(abs(p[0].start[a]),h)&&
  width(0)+d/2+5<=panelH/2&&width(b)+d/2+10<=core-5,'ENCLOSURE');
 if(through){
  require39(!dir&&axis==='Y'&&p.length===1&&near(p[0].length,colB),'THROUGH_PATH');
  const required=20*d,ratio=required/colB;
  require39(ratio<=1,'THROUGH_DEPTH');
  return {...key,required,available:colB,ratio};
 }
 require39((dir===1||dir===-1)&&p[0].endTangent[a]===dir&&p.length===(hook?3:1)&&
  (hook?d===12.7:kind==='straight'&&d===15.9),'END_TYPE');
 const reach=(dir===1?path.bounds.max[a]:-path.bounds.min[a])+(hook?d/2:0);
 require39(near(reach,core),'FAR_FACE');
 const x={db:d,fy:400,fck:40,lambda:1,coating:'uncoated'};
 const compression=compressionDevelopment(x).requiredMm;
 // c = 40 is a floor below both half the minimum parallel centre
 // spacing and the cover to bar centre. No Ktr or excess-steel credit.
 const general=(hook?hookDevelopment({...x,hookAngle:90}):tensionDevelopment({
  ...x,topBar:true,c:40,Ktr:0,sizeFactor:.8})).requiredMm;
 const seismic=max(150,8*d,x.fy*d/(5.4*sqrt(x.fck)))*(hook?1:3.5);
 require39(general>0&&compression>0&&seismic>0,'MATERIAL');
 const required=max(general,seismic);
 const envelope=t=>{
  const inside=2*core-5-t;
  const available=hook?h+reach-t:inside+(h-core-5)/1.6;
  // Only straight, confined length can count in load reversal.
  const confined=p[0].length-(h-core)-5-t;
  return {available,confined,ratio:required/available,compressionRatio:compression/confined};
 };
 const at5=envelope(5),at25=envelope(25);
 require39(at5.available>0&&at5.confined>0&&max(at5.ratio,at5.compressionRatio)<=1,'LENGTH');
 const result={...key,reach,required,general,seismic,compression,...at5,at25,
  straightAt25:p[0].length-25};
 if(hook){
  const bend=p[1],tail=p[2];
  require39(bend.kind==='arc'&&near(abs(bend.sweep),PI/2)&&bend.radius>=3.5*d&&
   tail.kind==='line'&&near(tail.endTangent[b],sign(p[0].start[b]))&&tail.length-5>=12*d,'L90');
  const side=h-width(b)-d/2-10;
  const vertical=min(above-path.bounds.max[0],below+path.bounds.min[0])-d/2-5;
  const beyond=h-reach-5;
  // KDS 14 20 52 §4.1.5(5). Do not take the 0.7 or 0.8 reductions.
  require39(min(side,vertical)>=70&&beyond>=40,'END_COVER');
  Object.assign(result,{side,vertical,beyond,insideRadius:bend.radius-d/2,tail:tail.length});
 }
 return result;
}

export function jointAudit39(nodeX,nodeY,options){
 const {colB,cover,floor}=options,paths=jointBeams39(colB,cover,nodeX,nodeY,floor);
 const crossings=beamCrossings(paths),records=paths.map(p=>checkEnd39(p,options));
 return {crossings,records,lengths:paths.map(p=>p.centerlineLength)};
}
