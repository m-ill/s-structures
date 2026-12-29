// All shop coordinates are in mm [elevation, X, Y]. This describes a
// measurable jig, not independent translations of free bent bars.
import assert from 'node:assert/strict';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {gap,line,self} from '../../src/design/rc31/rc38Paths.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
import {selfGap39} from '../../src/design/rc39/self.js';
import {arcBarContactCoverage} from '../../src/design/rc/arcBarContactCoverage.js';
const {abs,cos,sin,acos,asin,atan2,min,max,hypot,sqrt,PI}=Math;
const deg=PI/180,D=15.9,h=D/2,req=80/3,add=(u,v,t=1)=>u.map((x,i)=>x+t*v[i]);
const rot=(u,v,t)=>add(u.map(x=>x*cos(t)),v,sin(t));
const params=Object.freeze({a:350,m:350,b:173,c:253,P:400,theta:110,alpha:0.8,offset:30,r:40,tail:96.5,cornerEnd:100.5});
const specs={22:[22.2,387.1],25:[25.4,506.7],29:[28.6,642.4]};
function columns({a,m,b,c}=params){
 const bars=[];
 for(let i=0;i<4;i++){
  for(let [x,y,k] of [[a,a,29],[c,b,25],[c,-b,22],[m,0,25]]){
   for(let j=0;j<i;j++)[x,y]=[-y,x];
   bars.push({x,y,designation:'D'+k,diameter:specs[k][0],area:specs[k][1]});
  }
 }
 return bars;
}
function cage(z=params,reverse=false,n=96){
 const {a,m,b,c,P,theta,alpha,offset,r,tail,cornerEnd}=z;
 const bars=columns(z),ties=[];
 for(const axis of ['X','Y'])for(const index of [-2,-1,0,1,2]){
  const outer=abs(index)===2,edge=abs(index)===1;
  const axisX=axis==='X',plane=axisX?-h:h;
  const side=index<0?-1:1,rx=outer?a:edge?c:m,ry=outer?a:edge?b:0;
  const vec=(x,y)=>axisX?[0,x,side*y]:[0,side*y,x];
  const point=(x,y)=>add([plane,0,0],vec(x,y));
  function end(s){
   const q=point(s*rx,ry);
   const id=bars.findIndex(t=>t.x===q[1]&&t.y===q[2]);
   assert(id>=0);
   const T=(D+bars[id].diameter)/2;
   const t=outer?theta*deg:edge?acos((r-offset)/(r-T)):alpha*deg;
   const R=outer?T+(P-a-T)/(1-cos(t)):edge?r:T+(P-m-T)/(1-sin(t));
   // Four pieces of the internal overlapping hoop also have seismic
   // hooks at BOTH ends. Only the full-depth centre crosstie alternates.
   const sweep=outer||edge||((s===1)!==reverse)?135*deg:90*deg;
   const u=vec(0,1),v=vec(s,0),U=rot(u,v,sweep),V=rot(v,u,-sweep);
   const center=add(q,rot(u,v,t),T-R);
   const begin=add(center,u,R),root=add(center,U,R),tip=add(root,V,outer?cornerEnd:tail);
   const bend={kind:'arc',center,radius:R,u:s===1?u:U,v:s===1?v:V,sweep:s*sweep};
   const straight={kind:'line',start:s===1?root:tip,end:s===1?tip:root};
   return {id,begin,parts:s>0?[bend,straight]:[straight,bend],R,t};
  }
  const left=end(-1),right=end(1),stem={kind:'line',start:left.begin,end:right.begin};
  const path=bentBarPath3d([...left.parts,stem,...right.parts],{maxAngle:PI/n});
  assert.equal(path.status,'OK',path.reason);
  ties.push({...path,axis,index,role:outer?'hoop':edge?'edge':'center',plane,diameter:D,ids:[left.id,right.id]});
 }
 return ties;
}
export {columns,cage,params};
const near=(v,w)=>abs(v-w)<1e-7;
const {a,P,theta}=params, TA=(D+28.6)/2;
const R=TA+(P-a-TA)/(1-cos(theta*deg)),x0=a-(R-TA)*sin(theta*deg),y0=P-R;
const turns=PI/4+asin((y0-x0)/(R*sqrt(2))),corner=x0+R*sin(turns);
const check=(ok,key)=>assert(ok,'C40 '+key);
const minimumGap=req;
function binds(path,x,y){
 return path.primitives.some(p=>{
  if(p.kind==='line'){
   const v=[path.plane,x,y];
   return segmentClosest(p.start,p.end,v,v).distance<1e-7;
  }
  if(!near(hypot(x-p.center[1],y-p.center[2]),p.radius))return false;
  const dot=w=>(x-p.center[1])*w[1]+(y-p.center[2])*w[2];
  const h=atan2(dot(p.v),dot(p.u));
  return h>=min(0,p.sweep)-1e-7&&h<=max(0,p.sweep)+1e-7;
 });
}


function crossing(x,y){
 // Opposing hooks and the four centre contact zones require a wired,
 // surveyed seat. Each projected intersection is on two paths exactly
 // one diameter apart. The shoulder bars stop short of the perimeter.
 const u=x.role==='hoop',v=y.role==='hoop';
 if((u&&y.role==='edge')||(v&&x.role==='edge'))return null;
 let point;
 if(u&&v)point=[corner*Math.sign(y.index),corner*Math.sign(x.index)];
 else if(u||v){
  const center=u?y:x,side=Math.sign(u?x.index:y.index);
  const arc=center.primitives.find(t=>t.kind==='arc'&&t.center[u?2:1]*side>0);
  point=u?[arc.center[1],side*P]:[side*P,arc.center[2]];
 }else point=[y.primitives[2].start[1],x.primitives[2].start[2]];
 check(near(y.plane-x.plane,D)&&binds(x,...point)&&binds(y,...point),'MISSING_TIE');
 return point;
}
function contactProof(reverse,assemblyError){
 const bars=columns().map(b=>({...b,z:b.y,y:b.x})),paths=cage(params,reverse);
 const axes=bars.map(({y,z,diameter})=>line([-200,y,z],[200,y,z],diameter));
 const detail={bars:bars.map(({y,z,diameter})=>({y:y/1000,z:z/1000,diameter:diameter/1000}))};
 const prepared={stirrupDistribution:{status:'OK',explicitEnds:true,count:1,first:0,last:0,spacing:1},
  bars:detail.bars.map(p=>({points:[[-.2,p.y],[.2,p.y]],cutLength:.4,segmentErrors:[0]}))};
 const supports=[],knots=[];
 let minOther=Infinity,minBetween=Infinity,parallelEnds=Infinity,returnClear=Infinity,control=null;
 for(const [i,p] of paths.entries()){
  const pp=p.primitives;
  const k=p.axis==='X'?1:2;
  const reach=min(p.bounds.max[k],-p.bounds.min[k]);
  if(p.role==='center')check(near(reach,P),'FULL_DEPTH');
  if(p.role==='hoop')check(reach>=corner&&reach>a+TA,'CORNER_ENCLOSURE');
  const arcs=[pp[1],pp[3]].map(q=>({...q,radius:q.radius/1000,center:q.center.map(z=>z/1000)}));
  const result=arcBarContactCoverage(detail,prepared,{arcs,diameter:D/1000});
  check(result.status==='OK'&&result.checks.every(r=>r.contactedBarIndices.length===1),'CONTACT');
  const ids=result.checks.map(q=>q.contactedBarIndices[0]-1);
  assert.deepEqual(ids,p.ids);
  assert(p.points.every(q=>near(q[0],p.plane)&&max(abs(q[1]),abs(q[2]))<=P+1e-7));
  const bends=arcs.map(q=>abs(q.sweep)*180/PI);
  const required=p.role!=='center'?270:225;
  check(ids[0]!==ids[1]&&near(bends[0]+bends[1],required)&&bends.every(h=>near(h,90)||near(h,135)),'BEND');
  const hookLengths=[pp[0].length,pp[4].length];
  check(min(...hookLengths)-(p.role==='hoop'?5:1)>=max(75,6*D)-1e-8&&min(pp[1].radius,pp[3].radius)>=2.5*D,'HOOK');
  check(self(p)>minimumGap&&selfGap39(p).low>2*assemblyError,'SELF_CLEARANCE');
  for(const [k,axis] of axes.entries()){
   const side=ids.indexOf(k);
   if(side===-1){minOther=min(minOther,gap(p,axis).low);continue}
   // For the intended arc the analytic contact above is exact.
   // Test every other piece against this same longitudinal rod.
   for(const [j,part] of p.primitiveIndices.entries()){
    if(part===1+2*side)continue;
    const {distance}=segmentClosest(p.points[j],p.points[j+1],...axis.points);
    check(distance-p.segmentErrors[j]>=(axis.diameter+D)/2-1e-7,'BAR_OVERLAP');
   }
  }
  supports.push({axis:p.axis,role:p.role,index:p.index,ids,bends,hookLengths,cutLength:p.centerlineLength,
   radii:[pp[1].radius,pp[3].radius],reach,stem:pp[2].length});
  for(let j=0;j<i;j++){
   const q=paths[j],hit=p.axis===q.axis?null:crossing(q,p);
   if(hit){
    knots.push({pair:[j,i],point:hit});
    // Only wire seats may be closer than the aggregate gap. Check
    // both tail ends against each other even on crossed pieces.
    for(const a of [0,4])for(const b of [0,4]){
     const m=p.primitives[a],n=q.primitives[b];
     const l=segmentClosest(m.start,m.end,n.start,n.end).distance-D;
     if(p.role==='hoop'&&q.role==='hoop')parallelEnds=min(parallelEnds,l);
     else returnClear=min(returnClear,l);
    }
    continue;
   }
   const dist=gap(p,q);
   if(dist.low<minBetween){minBetween=dist.low;control={pair:[i,j],...dist}}
  }
 }
 check(new Set(supports.flatMap(h=>h.ids)).size===16&&knots.length===17,'COVERAGE');
 const nominal=min(minOther,minBetween,parallelEnds,returnClear);
 return {reverse,supports,knots,minOther,minBetween,parallelEnds,returnClear,control,nominal,
  clear:nominal-2*assemblyError,independent4:nominal-8,independent5:nominal-10,independent10:nominal-20};
}


export function cage40(){
 const phases=[false,true].map(r=>contactProof(r,1)),bars=columns(),paths=cage();
 const station=min(...phases.map(r=>r.clear));
 assert(station>=req);
 for(const [i,t] of phases[0].supports.entries()){
  const q=phases[1].supports[i];
  assert.deepEqual(t.ids,q.ids);
  if(t.role==='center')assert(t.bends.every((b,j)=>!near(b,q.bends[j])));
 }
 // Actual intersection of the two corner arcs. The torsion bounds
 // are ALSO imposed independently on the surveyed, closed perimeter.
 assert(turns>0&&turns<PI/2);
 const Aoh=8*(x0*P+R*sin(turns)*(y0+R*cos(turns)/2)+R**2*turns/2-corner**2/2);
 const ph=8*x0+8*R*turns,Ach=Aoh+8*x0*(h-5);
 const S=Aoh-5*ph,p=ph+10*PI;
 assert(S>=590000&&p<=3200);
 const area=bars.reduce((s,b)=>s+b.area,0),rho=area/900**2;
 assert(rho>=.01&&rho<=.06);
 const clearance=bars.flatMap((b,i)=>bars.slice(0,i).map(v=>hypot(v.x-b.x,v.y-b.y)-(b.diameter+v.diameter)/2));
 const axial=min(...clearance)-2;
 assert(axial>=max(40,1.5*28.6,req));
 const around=bars.slice().sort((u,v)=>atan2(u.y,u.x)-atan2(v.y,v.x));
 const largestChord=max(...around.map((b,i)=>{
  const q=around[(i+1)%around.length];
  return hypot(b.x-q.x,b.y-q.y)-(q.diameter+b.diameter)/2+2;
 }));
 // 14 20 50 4.4.2. No reliance on alternate unsupported bars. Every
 // longitudinal bar has direct engagement. The stricter chord screen
 // remains visible, even though there is no intermediate free bar.
 assert(largestChord>=150);
 const projection=[],hx=[];
 for(const axis of ['X','Y']){
  const run=paths.filter(t=>t.axis===axis),k=axis==='X'?1:2;
  const stem=run.map(t=>t.primitives[2]);
  assert(stem.every(t=>near(t.start[3-k],t.end[3-k])&&t.start[k]<0&&t.end[k]>0));
  const positions=stem.map(t=>t.start[3-k]);
  hx.push(max(...positions.slice(1).map((v,i)=>v-positions[i]))+2);
  const leg=t=>198.6*cos(atan2(2,t.primitives[2].length-2))**2;
  projection.push({axis,positions,all:run.reduce((n,t)=>n+leg(t),0),
   full:run.filter(t=>t.role!=='edge').reduce((n,t)=>n+leg(t),0)});
 }
 const spacing=max(...hx),s0=min(150,max(100,100+(350-spacing)/3));
 const pitchLimit=min(900/4,6*22.2,s0),bc=820; // envelope even of the outer faces at P+2
 assert(2*(P+2+h)<=bc);
 const need=[.3*(900**2/Ach-1),.09].map(f=>f*pitchLimit*bc*40/500);
 const shaftNeed=.09*97*bc*40/500;
 assert(shaftNeed<590&&.3*(900**2/Ach-1)<.09);
 const cover=450-P-h;
 assert(spacing<=350&&pitchLimit>=133.1&&cover-2>=40&&450-corner-h+5<=100);
 assert(projection.every(t=>t.full>=590&&t.all>=max(...need)));
 return {station,axial,largestChord,allDirect:true,area,rho,R,corner,Aoh,ph,Ach,S,p,spacing,s0,
  pitchLimit,need,shaftNeed,bc,projection,cover,looseCover:cover-5,phases,conditional:true,fabricationApproved:false};
}
