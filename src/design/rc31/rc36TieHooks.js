import {bentBarPath3d} from '../rc/bentBarPath3d.js';

// KDS 14 20 01 §1.4, 50 §§4.1, 4.4.2, 80 §4.5.4. Geometric
// evidence only. A hook contact is not proof of seismic development.
export function needTie(ok,reason){
 if(!ok)throw Error('RC36_TIE_'+reason);
}
const {abs,hypot,min,max}=Math;
export const closeTie=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<1e-9;
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const diff=(a,b)=>a.map((v,i)=>v-b[i]);
const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
const same=(a,b)=>vector(a)&&vector(b)&&a.every((v,i)=>closeTie(v,b[i]));
const direction=(a,t)=>a.u.map((x,i)=>x*Math.cos(t)+a.v[i]*Math.sin(t));
const point=(a,t)=>direction(a,t).map((x,i)=>a.center[i]+a.radius*x);
const positive=x=>Number.isFinite(x)&&x>0;
const pairs=['2:7','3:8','4:9','11:12','13:14','15:16'];
const faces=[[1,2,3,4,5],[6,7,8,9,10],[1,11,13,15,6],[5,12,14,16,10]];

// Compute bend, contact angle and actual straight tail from the primitive
// path. Check the contacted D19 is INSIDE the bend and its point of
// tangency lies on this finite sweep. A 90° hook can touch at its endpoint.
function hook(t,d,index,axis){
 const parts=t.path.primitives,db=t.diameter,bar=t.bars[index],b=d.bars[bar-1];
 const arc=parts[index?3:1],line=parts[index?4:0];
 const angle=abs(arc.sweep)*180/Math.PI,required=t.sourceIndexOffset===index?135:90;
 const tail=hypot(...diff(line.start,line.end)),minimum=max(6*db,required===135?.075:0);
 const radius=arc.radius-db/2;
 needTie(arc.kind==='arc'&&[arc.radius,b?.diameter].every(positive)&&
  [arc.u,arc.v,arc.center].every(vector)&&[arc.u[0],arc.v[0],arc.center[0],dot(arc.u,arc.v)].every(x=>closeTie(x,0))&&
  closeTie(dot(arc.u,arc.u),1)&&closeTie(dot(arc.v,arc.v),1)&&
  same(point(arc,0),arc.start)&&same(point(arc,arc.sweep),arc.end)&&
  closeTie(arc.length,arc.radius*abs(arc.sweep)),'BEND');
 needTie(closeTie(angle,required)&&t.hookAngles[index]===required&&
  radius>=2*db-1e-10&&closeTie(radius,t.insideRadius)&&closeTie(radius,d.tieBendInsideRadius)&&
  closeTie(tail,t.tails[index])&&tail>=minimum-1e-10,'HOOK_DIMENSIONS');
 const radial=diff([0,b.y,b.z],arc.center),distance=hypot(...radial);
 const theta=Math.atan2(dot(radial,arc.v),dot(radial,arc.u));
 const insideGap=radius-distance-b.diameter/2;
 needTie(distance>0&&closeTie(insideGap,0)&&theta/arc.sweep>=-1e-9&&theta/arc.sweep<=1+1e-9&&
  (index?1:-1)*radial[axis]>0,'ENCLOSURE');
 const touch=point(arc,theta),face=axis===1?'y':'z',edge=.675/2-abs(touch[axis])-db/2;
 const inward=(index?-1:1)*(line[index?'end':'start'][axis]-line[index?'start':'end'][axis])/tail;
 needTie(closeTie(edge,d.cover)&&closeTie(inward,required===135?Math.SQRT1_2:0),'TAIL_DIRECTION');
 return {bar,face,angle:required,tailMm:tail*1000,minimumMm:minimum*1000,
  insideRadiusMm:radius*1000,contactFraction:theta/arc.sweep,edgeMm:edge*1000};
}

function piece(t,d,i,phase){
 const db=d.stirrups.diameter,parts=t.path.primitives,axis=i<3?1:2;
 needTie(t.mark==='CT'+(i+1)+'-'+(phase+1)&&t.sourceMark==='CT'+(i+1)&&
  t.sourceIndexOffset===phase&&t.sourceIndexStride===2&&
  t.bars.length===2&&t.bars.join(':')===pairs[i]&&t.bars.every(Number.isInteger)&&
  closeTie(t.diameter,db)&&parts.length===5&&t.hookAngles.length===2&&t.tails.length===2,'PAIR');
 for(const [k,r] of parts.entries()){
  needTie(vector(r.start)&&vector(r.end)&&closeTie(r.start[0],0)&&closeTie(r.end[0],0)&&positive(r.length)&&
   (!k||same(r.start,parts[k-1].end)&&same(r.startTangent,parts[k-1].endTangent)),'PATH');
  if(k%2===0)needTie(r.kind==='line'&&same(diff(r.end,r.start).map(x=>x/r.length),r.startTangent)&&
   same(r.startTangent,r.endTangent),'LINE');
  else for(const end of [false,true]){
   const tangent=direction(r,(end?r.sweep:0)+Math.sign(r.sweep)*Math.PI/2);
   needTie(same(tangent,end?r.endTangent:r.startTangent),'TANGENT');
  }
 }
 needTie(closeTie(parts[2].startTangent[axis],1)&&closeTie(t.clearCover,d.cover)&&
  closeTie(parts.reduce((s,v)=>s+v.length,0),t.geometricLength),'BODY');
 const rebuilt=bentBarPath3d(parts),u=parts[2].startTangent,side=t.hookSide==='left'?1:-1;
 const normal=[0,-u[2]*side,u[1]*side];
 const bodyNormal=diff(parts[2].start,parts[1].center).map(x=>x/parts[1].radius);
 needTie(same(bodyNormal,normal)&&same([0,...t.path.n],normal)&&same([0,...t.path.u],u)&&
  rebuilt.status==='OK'&&t.points.length===rebuilt.points.length&&
  t.segmentErrors.length===rebuilt.segmentErrors.length&&
  t.points.every((v,j)=>same([0,...v],rebuilt.points[j]))&&
  t.segmentErrors.every((v,j)=>closeTie(v,rebuilt.segmentErrors[j])),'CONTACT_PATH');
 const ends=[hook(t,d,0,axis),hook(t,d,1,axis)];
 return {mark:t.mark,phase,axis:i<3?'X':'Y',side:t.hookSide,offsetMm:t.planeOffset*1000,
  ends,depthReachMm:675-max(...ends.map(e=>e.edgeMm))-500*db,
  anchorGeometry:'OK',shearQualification:'NOT_ESTABLISHED',creditedShearLegs:0};
}

// The distance between the next supported bars is at least their
// centre-to-centre chord less both radii. This alone disproves support
// after a missing hook even before following the actual perimeter.
function omission(d,i){
 const gap=(a,b)=>1000*(hypot(a.y-b.y,a.z-b.z)-(a.diameter+b.diameter)/2);
 const unsupported=pairs[i].split(':').map(Number).map(bar=>{
  const face=faces.find(f=>f.includes(bar)),k=face.indexOf(bar);
  const left=face[k-1],right=face[k+1],b=j=>d.bars[j-1];
  const gapMm=gap(b(left),b(right));
  needTie(max(gap(b(left),b(bar)),gap(b(bar),b(right)))<150&&gapMm>=150,'LOSS');
  return {bar,left,right,gapMm};
 });
 return {mark:'CT'+(i+1),axis:i<3?'X':'Y',unsupported,support:'NG',
  // An isolated lost phase doubles the distance between remaining ties
  // on this pair. Even where a sensitivity to area looks acceptable, no
  // permission to remove this bar is inferred.
  samePitch:false,designTransferAllowed:false};
}

export function auditHooks36(d,p){
 const {diameter:db,area}=d.stirrups;
 needTie((closeTie(db,.00953)&&closeTie(area,.00007133)||closeTie(db,.0127)&&closeTie(area,.0001267))&&
  d.stirrups.areaBasis==='specified-nominal'&&d.stirrups.legs===2&&
  d.bars.length===16&&d.bars.every(b=>closeTie(b.diameter,.0191)&&closeTie(b.area,.0002865))&&
  closeTie(d.cover,.04)&&closeTie(p.B,.675)&&closeTie(p.H,.675)&&
  d.crossTieBarPairs.length===6&&d.crossTieBarPairs.every((v,i)=>v===pairs[i])&&
  d.crossTieHookSides.length===6&&d.crossTieHookSides.every(s=>['left','right'].includes(s)),'SCOPE');
 const ties=p.crossTies.pieces,n=p.stirrupDistribution.count;
 needTie(ties.length===12&&Number.isInteger(n)&&n>1,'COUNT');
 const phases=[0,1].map(phase=>pairs.map((_,i)=>{
  const t=ties.find(v=>v.sourceIndexOffset===phase&&v.sourceMark==='CT'+(i+1));
  const dist=t?.distribution,levels=p.stirrupDistribution.positions;
  const groupCount=Math.ceil((n-phase)/2);
  needTie(t&&dist.count===groupCount&&Number.isFinite(t.planeOffset)&&
   closeTie(dist.first,levels[phase])&&closeTie(dist.last,levels[phase+2*(groupCount-1)])&&
   closeTie(dist.spacing,2*p.stirrupDistribution.spacing)&&
   (phase?t.hookSide!==d.crossTieHookSides[i]:t.hookSide===d.crossTieHookSides[i])&&
   ['left','right'].includes(t.hookSide),'ALTERNATION');
  return piece(t,d,i,phase);
 }));
 for(const [i,a] of phases[0].entries()){
  const b=phases[1][i];
  needTie(closeTie(a.offsetMm,b.offsetMm)&&a.ends.every((e,j)=>e.bar===b.ends[j].bar&&
   e.angle!==b.ends[j].angle),'END_SWAP');
 }
 const c=p.outerHoop.closureGeometry,arcs=c.path.primitives.filter(r=>r.kind==='arc');
 needTie(c.status==='OK'&&c.hookPair.status==='OK'&&c.contactCoverage.status==='OK'&&
  c.supportCoverage.status==='OK'&&arcs.length===5&&closeTie(c.diameter,db)&&
  arcs.every(r=>r.radius-db/2>=2*db-1e-10)&&[0,1].every(i=>{
   const bend=i?arcs.at(-1):arcs[0],line=i?c.path.primitives.at(-1):c.path.primitives[0];
   return closeTie(abs(bend.sweep),.75*Math.PI)&&line.kind==='line'&&
    hypot(...diff(line.start,line.end))>=max(6*db,.075)-1e-10;
  }),'CLOSED_HOOP');
 return {phases,omissions:pairs.map((_,i)=>omission(d,i)),
  outerHookGapMm:1000*(c.hookPair.centerlineLowerBound-db),nominalAreaMm2:area*1e6,
  yieldForceKN:area*500*1000,closedLegsPerAxis:2,crossTiesPerAxis:3,
  // A single straight cross tie is not itself a closed hoop or U-stirrup.
  shearCredit:'NOT_ESTABLISHED',approved:false};
}
