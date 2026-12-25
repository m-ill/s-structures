import {endMoment} from './rc34EndMoment.js';
import {require35 as need} from './rc35Models.js';
import {combine,motion} from './rc35Frame.js';
import {amplification,amplifiedEnds,bracedMoments,qRoute,storyRoute} from './rc35Limits.js';

const {abs,max}=Math;
const sum=v=>v.reduce((a,b)=>a+b,0);
const over=(a,b,f)=>a.map((m,i)=>endMoment(m,b[i],f).exceeds);
const count=(rows,field)=>sum(rows.map(r=>r[field].filter(Boolean).length));

function drift(frame,u,columns,j){
 const changes=columns.map(({m})=>{
  const lo=motion(frame,u,m.n1),hi=motion(frame,u,m.n2);
  return [hi[j]-lo[j],hi[2]-lo[2]];
 });
 const center=sum(changes.map(c=>c[0]))/6,rotation=changes[0][1];
 need(changes.every(c=>abs(c[1]-rotation)<1e-11),'DIAPHRAGM');
 return {maximum:max(...changes.map(c=>abs(c[0]))),center,rotation};
}

export function physicalEnds(e,axis){
 return axis==='Mz'?[-e[5],e[11]]:[e[4],-e[10]];
}

function column(g,context,analysis,dead,story){
 const {memberId:id,axis}=g;
 const {first,locked,sway,horizontal,direct}=analysis;
 const raw=first.end.get(id),v=horizontal.end.get(id);
 const end=r=>physicalEnds(r.end.get(id),axis);
 const one=end(first),two=end(direct),ns=end(locked),ms=end(sway),lateral=end(horizontal);
 const gravity=combine(one,lateral,-1);
 const P=raw[0],sustained=dead.end.get(id)[0]*context.combo.factors.D;
 const braced=bracedMoments(g,P,one,sustained);
 const amplified=amplifiedEnds(ns,ms,story.deltaS);
 const deltaQ=story.qFactor===null?null:amplifiedEnds(ns,ms,story.qFactor);
 const overFive=over(one,two,1.05),overLimit=over(one,two,1.4);
 const reversal=one.map((a,i)=>endMoment(a,two[i],1.05).signReversed);
 const tiny=one.map((a,i)=>abs(a)<=1e-9&&abs(two[i])<=1e-9);
 const splitGap=max(...combine(gravity,ns,-1).map(abs));
 return {memberId:id,axis,P,Pdirect:direct.end.get(id)[0],Plocked:locked.end.get(id)[0],
  Psway:sway.end.get(id)[0],Plateral:v[0],first:one,direct:two,locked:ns,sway:ms,
  gravity,lateral,splitGap,braced,amplified,deltaQ,overFive,overLimit,tiny,reversal,
  amplifiedOver:over(one,amplified,1.4)};
}

export function storyResults(frame,context,geometry,analysis,dead){
 const {comboId,offset,model,combo}=context;
 const {first,horizontal,loads}=analysis;
 const gravity=combine(first.u,horizontal.u,-1),stories=[];
 for(const s of model.stories){
  const ids=s.nodeIds,columns=frame.columns.filter(e=>ids.includes(e.m.n2));
  const P=sum(columns.map(e=>first.end.get(e.m.id)[0]));
  const weight=sum(columns.map(e=>e.properties.A*e.L*24*combo.factors.D));
  need(columns.length===6&&P>weight/2,'STOREY_SUM');
  for(const [j,direction]of ['X','Y'].entries()){
   const geom=geometry.filter(g=>g.story===s.index&&g.direction===direction);
   const forces=loads.wind.filter(r=>r.z>=s.topZ&&r.j===j);
   const Vu=sum(forces.map(r=>r.p)),absVu=sum(forces.map(r=>abs(r.p)));
   const residual=Vu+sum(columns.map(({m})=>first.end.get(m.id)[j+1]));
   need(geom.length===6&&abs(residual)<1e-7,'FLOOR_SHEAR');
   const d=drift(frame,horizontal.u,columns,j);
   const q=qRoute(P,Vu,s.height,d.maximum,absVu);
   // Nominal slab is 5 x 7.2 m. Its edge projects 0.2 m beyond each
   // column line. Keep the separate edge sensitivity even when Vu = 0.
   const slabEdge=abs(d.center)+(j?2.5:3.6)*abs(d.rotation);
   need(slabEdge+1e-12>=d.maximum,'SLAB_EDGE');
   const sumPc=sum(geom.map(g=>g.pc8)),sumPc7=sum(geom.map(g=>g.pc7));
   const sumPcCenter=sum(geom.map(g=>g.pcCenter));
   const primary=amplification(P,sumPc),alternate=amplification(P,sumPc7);
   const centerline=amplification(P,sumPcCenter);
   need(primary.delta!==null&&alternate.delta!==null&&centerline.delta!==null,'UNSTABLE_STORY');
   const story={comboId,offset,story:s.index,direction,height:s.height,weight,sumPu:P,Vu,
    delta0:d.maximum,delta0Center:d.center,delta0Rotation:d.rotation,
    deltaGravity:drift(frame,gravity,columns,j).maximum,deltaTotal:drift(frame,first.u,columns,j).maximum,
    ...q,slabEdge,edgeQ:qRoute(P,Vu,s.height,slabEdge,absVu).Q,Qcenter:qRoute(P,Vu,s.height,abs(d.center),absVu).Q,sumPc,sumPc7,sumPcCenter,
    deltaS:primary.delta,deltaS7:alternate.delta,deltaCenter:centerline.delta};
   const rows=geom.map(g=>column(g,context,analysis,dead,story));
   const overFive=count(rows,'overFive'),tiny=count(rows,'tiny');
   const unexcited=q.Q===null&&rows.every(c=>max(...c.sway.map(abs))<=1e-9);
   const byEnd=overFive===0&&tiny<12&&!unexcited;
   const route=unexcited&&!overFive?'NO_EXCITATION':storyRoute(q.Q,byEnd);
   stories.push({...story,overFive,byEnd,unexcited,tiny,overLimit:count(rows,'overLimit'),route,columns:rows});
  }
 }
 return stories;
}

// Preserve global tests, story-level candidates and conservative fallbacks.
// Mixed evidence does not automatically qualify an entire structure.
export function storyEnvelope(stories){
 const rows=[];
 for(let level=1;level<=3;level++)for(const direction of ['X','Y']){
  const group=stories.filter(s=>s.story===level&&s.direction===direction);
  const known=group.filter(s=>s.Q!==null);
  need(known.length>0&&group.length*6===stories.length,'ENVELOPE_COVERAGE');
  const maxQ=known.reduce((a,b)=>a.Q>=b.Q?a:b);
  const maxEdgeQ=max(...known.map(r=>r.edgeQ));
  const maxS=group.reduce((a,b)=>a.deltaS>=b.deltaS?a:b);
  const critical=r=>({comboId:r.comboId,offset:r.offset});
  rows.push({story:level,direction,cases:group.length,observed:known.length,
   qMax:maxQ.Q,maxEdgeQ,qAt:critical(maxQ),sMax:maxS.deltaS,sAt:critical(maxS),
   maxVu:max(...group.map(g=>abs(g.Vu))),sustainedShear:0,betaDs:0,
   overFive:sum(group.map(r=>r.overFive)),unknownQ:group.length-known.length,
   zeroShearMovement:group.filter(r=>r.Q===null&&r.delta0>1e-10).length,
   neither:group.filter(r=>r.route==='SWAY').length,
   unexcited:group.filter(r=>r.route==='NO_EXCITATION').length,
   allByEnds:group.every(r=>r.byEnd),allByQ:group.every(r=>r.byQ===true)});
 }
 return rows;
}
