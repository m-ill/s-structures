// Physical Y-beam end alternation across six through panels. Millimetres.
// A joint does not acquire a fictional cross-tie set. No strength credit.
import {need38 as need} from '../../src/design/rc31/rc38Model.js';
import {beamPaths38} from '../../src/design/rc31/rc38Beams.js';
import {clear38,contacts38} from '../../src/design/rc31/rc38Contacts.js';
import {gap} from '../../src/design/rc31/rc38Paths.js';
import {evaluateJointCongestion} from '../../src/design/connection/jointCongestion.js';
const {abs,min,max}=Math,near=(a,b)=>abs(a-b)<1e-6;
const at=(m,id)=>m.nodes.find(r=>r.id===id);
export function phaseStart38(id){
 need(/^BY[123][01][01]$|^BX[123][012]$/.test(id),'PHASE_ID');
 return id.startsWith('BY')?Number(id.at(-1)):0;
}
export function verifyPhase38(model,joints,coordinates){
 const cases=[];
 for(const floor of [1,2,3]){
  const {hoops,ties,bars,schedule}=beamPaths38(floor,'Y');
  const {first,last,n,s,offset,length}=schedule;
  const row=joints.beams.find(t=>t.axis==='Y'&&t.floor===floor);
  const exported=coordinates.beams.find(t=>t.axis==='Y'&&t.floor===floor);
  need(n===35&&near(length,2600)&&near(first+s*(n-1)+last,length),'PHASE_LENGTH');
  const phase=ties.map((row,i)=>row.map((p,j)=>{
   const q=contacts38(p,bars,{ct:true}),h=q.bends.findIndex(t=>near(t,90));
   need(q.ids.length===2&&h!==-1&&near(q.bends[1-h],135),'PHASE_BENDS');
   const k=q.hits[h].bar-1;
   need(k===2+2*j+(1-i),'PHASE_INDEX');
   return {index:k+3,z:bars[k].z};
  }));
  const group=i=>[hoops[i],...ties[i]];
  let transverse=Infinity;
  for(const i of [0,1])for(const [k,a]of group(i).entries()){
   for(const [j,b]of group(i).entries())if(j>k)transverse=min(transverse,gap(a,b,k?offset:0,j?offset:0).low);
   for(const [j,b]of group(1-i).entries())transverse=min(transverse,gap(a,b,k?offset:0,s+(j?offset:0)).low);
  }
  need(transverse>=clear38,'PHASE_INNER');
  for(const x of [0,1]){
   const key='BY'+floor+x,ids=[key+'0',key+'1'],node='N'+floor+x+'1';
   const [a,b]=ids.map(id=>model.members.find(t=>t.id===id));
   need(a.n2===node&&b.n1===node,'PHASE_ORDER');
   for(const d of [a,b]){
    const u=at(model,d.n1),v=at(model,d.n2);
    need(near(v.x,u.x)&&near(v.z,u.z)&&near((v.y-u.y)*1000,length+800)&&
     d.localAxis.roll===0&&d.localAxis.strongAxis==='z','PHASE_DIRECTION');
   }
   const through=evaluateJointCongestion(model,model.designDetails.connections.find(j=>j.nodeId===node));
   const lines=through.barPaths.filter(p=>p.id.startsWith('BY'));
   need(through.status==='OK'&&lines.length===10,'PHASE_THROUGH');
   for(const [i,j]of [0,1,8,9,2,3,4,5,6,7].entries()){
    const r=lines.find(t=>t.id.endsWith(':B'+(i+1)));
    const pts=r.segments.flat(),split=r.segments.map(t=>t.map(q=>q[1]*1000).sort((a,b)=>a-b)).sort((a,b)=>a[0]-b[0]);
    need(r.segments.length===2&&pts.every(([z,t,y])=>near(1000*z,bars[j].z)&&near(1000*y,bars[j].y))&&
      near(split[0][0],-400)&&near(split[0][1],0)&&near(split[1][0],0)&&near(split[1][1],400),'PHASE_TRACK');
   }
   const starts=ids.map(id=>row.phase[id]),set=ids.flatMap((id,k)=>{
    const segments=exported.stations[id];
    need(starts[k]===phaseStart38(id)&&segments.length===n&&
     segments.every((r,i)=>r.phase===(starts[k]+i)%2),'PHASE_TABLE');
    return segments.map(t=>t.phase);
   });
   const ends=[set[n-1],set[n]],sides=ends.map(i=>phase[i]);
   let alternations=0,missed=0,withoutShift=0;
   for(let k=1;k<set.length;k++)for(const [j,p]of phase[set[k]].entries()){
    const prev=phase[set[k-1]][j];
    if(p.z*prev.z<0&&p.index!==prev.index)alternations++;else missed++;
    if(phase[(k%n)%2][j].z*phase[((k-1)%n)%2][j].z>0)withoutShift++;
   }
   const delta=800+last+first;
   let bridge=Infinity;
   for(const [k,p]of group(ends[0]).entries())for(const [j,q]of group(ends[1]).entries())
    bridge=min(bridge,gap(p,q,k?offset:0,delta+(j?offset:0)).low);
   const beamColumn=min(first,last-offset)-9.53/2+40;
   need(bridge>=clear38&&beamColumn>=clear38&&missed===0&&withoutShift===3,'PHASE_BRIDGE');
   cases.push({ids,node,starts,ends,sides,alternations,missed,withoutShift,delta,bridge,transverse,beamColumn});
  }
 }
 need(cases.length===6,'PHASE_CASES');
 return {cases,repeatsBefore:cases.reduce((a,r)=>a+r.withoutShift,0),missing:cases.reduce((a,r)=>a+r.missed,0),alternations:cases.reduce((a,r)=>a+r.alternations,0),
    throughBars:cases.length*10,throughRows:cases.length*3};
}

// Project the exact bends into the cross section of the straight bars.
// A chord error bounds the minimum on both sides. Refine whenever that
// enclosure does not rule out penetration or a false registered contact.
const {hypot,sin,cos,PI}=Math;
const around=(p,k,t)=>p.kind==='line'?p.start[k]+(p.end[k]-p.start[k])*t:
 p.center[k]+p.radius*(p.u[k]*cos(t*p.sweep)+p.v[k]*sin(t*p.sweep));
function pointRod(p,b,u,v){
 const a=around(p,1,u)-b.y,c=around(p,2,u)-b.z;
 const d=around(p,1,v)-b.y,e=around(p,2,v)-b.z;
 const x=d-a,y=e-c,den=x*x+y*y;
 const t=den>1e-24?max(0,min(1,-(x*a+y*c)/den)):0;
 return hypot(a+t*x,c+t*y);
}
function verifyPrimitive(p,b,r,u=0,v=1,depth=0,cut=35){
 const rho=pointRod(p,b,u,v)-r,er=p.kind==='arc'?2*p.radius*sin((u-v)*p.sweep/4)**2:0;
 if(er<1e-8||rho-er>cut||rho+er< -1e-5||depth>22)return [rho-er,rho+er];
 const w=(u+v)*.5,a=verifyPrimitive(p,b,r,u,w,depth+1,min(cut,rho+er)),c=verifyPrimitive(p,b,r,w,v,depth+1,min(cut,rho+er,a[1]));
 return [min(a[0],c[0]),min(a[1],c[1])];
}

export function verifyContacts38(hoops,cols,all){
 let pairs=0,count=0,registered=0,other=Infinity,highest=-Infinity;
 function check(path,bars,options,ids,column=false){
  const c=contacts38(path,bars,options);
  need([...c.ids].sort((a,b)=>a-b).join()===ids.join(),'CONTACT_BAR_ID');
  const map=new Map(c.hits.map(t=>[t.k+'-'+t.bar,t]));
  need(map.size===c.hits.length,'CONTACT_RECORD');
  for(const [i,b]of bars.entries()){
   pairs++;
   const r=(b.diameter+path.diameter)/2,connected=ids.includes(i+1);
   if(connected)registered++;
   let length=0;
   for(const [k,p]of path.primitives.entries()){
    const [low,high]=verifyPrimitive(p,b,r,0,1,0,connected?1e-5:35);
    need(low>=-2e-7,'CONTACT_OVERLAP');
    if(!connected)other=min(other,low);
    const hit=map.get(k+'-'+(i+1));
    if(hit){
     count++;
     need(high<2e-7&&connected,'CONTACT_MISSED');
     const at=(hit.s-length)/p.length;
     need(at>=-1e-8&&at<=1+1e-8&&abs(pointRod(p,b,at,at)-r)<2e-7,'CONTACT_LOCATION');
     if(column)highest=max(highest,around(p,0,at));
    }
    length+=p.length;
   }
  }
 }
 const target=[[1,2,3,4],[5,6,7,8,9,10,11,12],[13,14,15,16]];
 for(const [i,h]of hoops.entries())check(h,cols,{minimumAngle:i===1?PI/4:PI/2},target[i],true);
 for(const {bars,hoops,ties}of Object.values(all))for(const i of [0,1]){
  check(hoops[i],bars,{faces:true},[1,2,3,4,5,6,7,8,9,10]);
  for(const [k,t]of ties[i].entries())check(t,bars,{ct:true},[3+2*k,4+2*k]);
 }
 need(pairs===528&&registered===208&&count===223&&other>clear38,'CONTACT_COUNT');
 return {pairs,registered,count,other,highest};
}
