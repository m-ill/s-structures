import {arcBarContactCoverage} from '../rc/arcBarContactCoverage.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';
import {gap,line,self} from './rc38Paths.js';
import {need38 as need} from './rc38Model.js';

const {abs,min,max,PI}=Math;
export const G38=20, clear38=4*G38/3;

// Contact is by a specific arc or straight side, not by proximity to an
// idealised perimeter. Other primitives of the same shape still may not
// cut a longitudinal bar. Bars that the shape does not support must clear G.
export function contacts38(path,bars,{minimumAngle=PI/2,faces=false,ct=false}={}){
 const {diameter:db,primitives}=path;
 const longitudinal=bars.map(({y,z,diameter:d})=>line([-.2e3,y,z],[.2e3,y,z],d));
 const detail={bars:bars.map(b=>({y:b.y/1000,z:b.z/1000,diameter:b.diameter/1000}))};
 const prepared={stirrupDistribution:{status:'OK',explicitEnds:true,count:1,first:0,last:0,spacing:1},
  bars:detail.bars.map(b=>({points:[[-.2,b.y],[.2,b.y]],cutLength:.4,segmentErrors:[0]}))};
 const hits=[],ids=new Set(),registry=new Map();
 let length=0,minOther=Infinity;
 const add=(bar,k,s)=>{
  ids.add(bar);
  if(!registry.has(k))registry.set(k,new Set());
  registry.get(k).add(bar);hits.push({bar,k,s:length+s});
 };
 for(const [k,p]of primitives.entries()){
  if(p.kind==='arc'){
   need(p.radius>=(ct?2.5:3.5)*db-1e-8,'BEND');
   if(abs(p.sweep)>=minimumAngle-1e-9){
    const arc={...p,center:p.center.map(v=>v/1000),radius:p.radius/1000};
    const r=arcBarContactCoverage(detail,prepared,{arcs:[arc],diameter:db/1000});
    const check=r.checks?.[0];
    need(r.status==='OK'&&check.contactedBarIndices.length===1,'BEND_CONTACT_'+k);
    const bar=check.contactedBarIndices[0];
    const angle=check.candidates.find(t=>t.bar===bar).contacts[0].angle;
    need(angle/p.sweep>=-1e-8&&angle/p.sweep<=1+1e-8,'CONTACT_ANGLE');
    add(bar,k,abs(angle)*p.radius);
   }
  }else if(faces&&abs(p.start[1]-p.end[1])>100){
   for(const [i,b]of longitudinal.entries()){
    const {distance,s}=segmentClosest(p.start,p.end,...b.points);
    if(abs(distance-(db+b.diameter)/2)<1e-7&&s>0&&s<1)add(i+1,k,s*p.length);
   }
  }
  length+=p.length;
 }
 hits.sort((a,b)=>a.s-b.s);
 for(const [i,b] of longitudinal.entries()){
  if(!ids.has(i+1)){
   minOther=min(minOther,gap(path,b).low);
   continue;
  }
  for(const [j,k]of path.primitiveIndices.entries()){
   if(registry.get(k)?.has(i+1))continue;
   const {distance}=segmentClosest(path.points[j],path.points[j+1],...b.points);
   need(distance-(db+b.diameter)/2-path.segmentErrors[j]>=-1e-6,'LONGITUDINAL_OVERLAP_'+(i+1)+'_'+k);
  }
 }
 const bends=[primitives[1],primitives.at(-2)].map(t=>abs(t.sweep)*180/PI);
 const tails=[primitives[0].length,primitives.at(-1).length];
 for(const [i,a]of bends.entries()){
  const angle=ct&&a<120?90:135;
  need(abs(a-angle)<1e-8&&tails[i]>=max(angle===90?0:75,6*db)-1e-8,'HOOK');
 }
 const closure=self(path);
 need(closure>0&&minOther>=clear38,'CONTACT_CLEARANCE');
 need(ct?bends.some(v=>v<100)&&ids.size===2:hits[0].bar===hits.at(-1).bar,'CLOSURE');
 const maxSupported=ct?null:max(...hits.slice(1).map((r,i)=>r.s-hits[i].s-
  (bars[r.bar-1].diameter+bars[hits[i].bar-1].diameter)/2));
 return {ids:[...ids],hits,bends,tails,length,closure,minOther:Number.isFinite(minOther)?minOther:null,maxSupported};
}

// Projected spacing along the three-dimensional hoop. Keep an explicit
// per-hoop route and a separate chord between adjacent supported bars.
export function columnContacts38(g,columns){
 const check=g.hoops.map((p,i)=>contacts38(p,columns,{minimumAngle:i===1?PI/4:PI/2}));
 const ids=check.flatMap(t=>t.ids);
 need(ids.length===16&&new Set(ids).size===16&&check.map(r=>r.ids.length).join()==='4,8,4','COLUMN_SUPPORT');
 const ordered=columns.slice().sort((a,b)=>Math.atan2(a.z,a.y)-Math.atan2(b.z,b.y));
 const chords=ordered.map((a,i)=>{
  const b=ordered[(i+1)%ordered.length];
  return Math.hypot(a.y-b.y,a.z-b.z);
 });
 const hx=max(...chords),longitudinalClear=hx-25.4,alternative=2*columns[4].z;
 const spacing=x=>min(200,6*25.4,min(150,max(100,100+(350-x)/3)));
 const sameHoop=max(...check.map(t=>t.maxSupported));
 const origin=g.hoops[2];
 const middle=origin.bounds.max[1]-origin.bounds.min[1];
 need(longitudinalClear<150&&alternative>hx&&sameHoop>=150&&middle>350,'SUPPORT_CASES');
 return {check,hx,longitudinalClear,sameHoop,middle,noDiamond:alternative,withAllLimit:spacing(hx),
  noDiamondLimit:spacing(alternative),sameHoopStatus:'NG',overlapStatus:'NOT_CHECKED'};
}
