// KDS 41 17 00 7.2.6.4 and 7.2.8. A conditional check on the stated
// horizontal forces. It does not establish the hazard, IE or system class.
import {linearSolver,linearProfileHash} from './linearSolver.js';
import {frameHash} from './analysis.js';
import {response} from './frameResponse.js';
import {verifyMemberActions,eccentricFloorActions} from './linearActions.js';

const patterns=['EX','EX-NEG','EY','EY-NEG'];
const sum=a=>a.reduce((v,w)=>v+w,0);
function need(test,detail){
 if(!test)throw Error('RC34_SEISMIC_'+detail);
}
const close=(x,y,t=1e-8)=>need(Math.abs(x-y)<=t,'EQUILIBRIUM');
const axes=['x','y'],plan=[5,7.2],centre=[2.3,3.4];

// Translate the line of action without adding a resultant force. The floor
// extends 200 mm beyond the beam axes on all four sides in this example.
export function eccentricModel(model,pattern,offset){
 need(patterns.includes(pattern)&&[-.05,0,.05].includes(offset),'PATTERN');
 const clone=structuredClone(model),j=pattern[1]==='X'?0:1;
 const sign=pattern.endsWith('NEG')?-1:1,cross=axes[1-j],e=plan[1-j]*offset;
 const force=clone.loads.filter(l=>l.case===pattern),nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const arm=l=>nodes.get(l.node)[cross]-centre[1-j];
 need(force.length===18&&force.every(l=>l.type==='nodal'&&l.dir===(sign>0?'+':'-')+axes[j]&&l.P>0),'LATERAL');
 for(const s of model.stories){
  const loads=force.filter(l=>nodes.get(l.node).z===s.topZ),total=sum(loads.map(l=>l.P));
  const scale=sum(loads.map(l=>arm(l)**2));
  need(new Set(loads.map(l=>l.node)).size===6&&scale>0,'LATERAL_DISTRIBUTION');
  close(sum(loads.map(l=>l.P*arm(l))),0);
  for(const l of loads){
   l.P+=e*total*arm(l)/scale;
   need(l.P>0,'LATERAL_POSITIVE');
  }
  close(sum(loads.map(l=>l.P)),total);
  close(sum(loads.map(l=>l.P*arm(l))),total*e);
 }
 return clone;
}

function verticalLoads(model){
 const node=id=>model.nodes.find(n=>n.id===id);
 const loads=model.loads.filter(v=>['D','L','S'].includes(v.case)).map(v=>{
  need(v.dir==='-z','GRAVITY');
  if(v.type==='nodal')return {...node(v.node),p:v.P,id:v.case};
  const m=model.members.find(r=>r.id===v.member),i=node(m.n1),j=node(m.n2);
  need(v.type==='udl'&&i.z===j.z,'GRAVITY_UDL');
  return {x:(i.x+j.x)/2,y:(i.y+j.y)/2,z:i.z,p:v.w*Math.hypot(j.x-i.x,j.y-i.y),id:v.case};
 });
 for(const s of model.stories){
  const floor=loads.filter(l=>l.z===s.topZ&&l.id==='D');
  for(const [i,axis] of axes.entries())close(sum(floor.map(l=>l.p*l[axis]))/sum(floor.map(l=>l.p)),centre[i]);
 }
 return (z,id)=>sum(loads.filter(l=>l.z>=z&&l.id===id).map(l=>l.p));
}

function movement(model,r,z,j){
 const nodes=model.nodes.filter(n=>n.z===z),u=n=>r.displacements[n.id];
 need(nodes.length===6,'FLOOR');
 const mid=sum(nodes.map(n=>u(n)[j]))/6;
 const slope=(j===0?-1:1)*sum(nodes.map(n=>u(n)[5]))/6;
 for(const n of nodes)close(u(n)[j],mid+slope*(n[axes[1-j]]-centre[1-j]),1e-10);
 return [-1,0,1].map(v=>mid+slope*plan[1-j]/2*v);
}

export function seismicIndex(Px,V,height,drift,IE,Cd=5.5,beta=1){
 need([Px,V,height,IE,Cd,beta].every(v=>v>0&&Number.isFinite(v))&&drift>=0&&Number.isFinite(drift),'INDEX');
 const designDrift=Cd*drift/IE;
 const theta=Px*designDrift/(V*height*Cd),limit=Math.min(.25,.5/(beta*Cd));
 return {designDrift,theta,limit,belowUpperBound:theta<=limit,omissionLimitMet:theta<=.1};
}

// KDS 41 17 00 2.2-1, 7.2-13, 8.2-1. Keep base shear fixed in
// this sensitivity. Do not infer an occupancy or an actual seismic force.
export function driftSensitivity(IE,height,mid,edge,theta){
 const [grade,limit]=new Map([[1,['II',.020]],[1.2,['I',.015]],[1.5,['S',.010]]]).get(IE)??[];
 need(grade&&Number.isFinite(height)&&height>0&&[mid,edge,theta].every(v=>v>=0&&Number.isFinite(v))&&theta<1,
  'DRIFT_INPUT');
 const allowance=limit*height;
 const driftRatioBound=Math.max(mid,edge)/(1-theta)/allowance;
 return {grade,allowance,driftRatioBound,driftBoundMet:driftRatioBound<=1};
}

export async function seismicStudy(model,linear,{signal,onProgress=()=>{}}={}){
 const sourceHash=frameHash(model),mass=model.massSources;
 need(linear.sourceHash===sourceHash&&mass.length===1&&mass[0].components.length===1&&
  mass[0].components[0].caseId==='D'&&mass[0].components[0].factor===1&&model.stories.length===3&&
  model.designDetails.profiles[0].structuralSystem==='special-rc-frame'&&
  model.diaphragms.every(d=>d.type==='rigid'),'FRAME');
 const cut=verticalLoads(model),baseShear=.15*cut(model.stories[0].topZ,'D');
 const runs=[],rows=[];
 for(const pattern of patterns)for(const offset of [-.05,0,.05]){
  if(signal?.aborted)throw Error('CANCELLED');
  const m=eccentricModel(model,pattern,offset),combo={id:pattern,factors:{[pattern]:1}};
  const r=offset===0?linear.extra.find(v=>v.id===pattern):response(m,linearSolver(m)(combo));
  need(r.id===pattern&&r.mesh.converged&&r.profileHash===linearProfileHash(m),'MESH');
  verifyMemberActions(m,r,combo);
  const constraints=eccentricFloorActions(m,r,combo);
  const j=pattern[1]==='X'?0:1,sign=pattern.endsWith('NEG')?-1:1;
  const loads=m.loads.filter(l=>l.case===pattern);
  close(sum(loads.map(l=>l.P)),baseShear);
  for(const s of model.stories){
   const V=sum(loads.filter(l=>m.nodes.find(n=>n.id===l.node).z>=s.topZ).map(l=>l.P));
   const columns=r.forces.filter(f=>f.id.startsWith('C'+s.index));
   need(columns.length===6,'STOREY');
   close(sum(columns.map(f=>f.end[j+1])),-sign*V,1e-6);
   const Px=sum(['D','L','S'].map(id=>cut(s.topZ,id)));
   const bottom=movement(m,r,s.baseZ,j),top=movement(m,r,s.topZ,j);
   const [left,mid,right]=top.map((d,k)=>Math.abs(d-bottom[k]));
   const edge=Math.max(left,right),driftRatio=2*edge/(left+right);
   const floorRatio=2*Math.max(Math.abs(top[0]),Math.abs(top[2]))/(Math.abs(top[0])+Math.abs(top[2]));
   need(mid>1e-9&&Number.isFinite(floorRatio)&&Number.isFinite(driftRatio),'DRIFT');
   for(const IE of [1,1.2,1.5]){
    const centreValue=seismicIndex(Px,V,s.height,mid,IE),corner=seismicIndex(Px,V,s.height,edge,IE);
    const displacement=driftSensitivity(IE,s.height,centreValue.designDrift,corner.designDrift,Math.max(centreValue.theta,corner.theta));
    rows.push({...displacement,pattern,offset,level:s.index,IE,Px,V,height:s.height,mid,edge,driftRatio,floorRatio,
     theta:centreValue.theta,edgeTheta:corner.theta,designMid:centreValue.designDrift,
     designEdge:corner.designDrift,limit:corner.limit,
     boundsMet:corner.belowUpperBound&&corner.omissionLimitMet});
   }
  }
  runs.push({pattern,offset,arm:plan[1-j]*offset,inputHash:frameHash(m),profileHash:r.profileHash,mesh:r.mesh.divisions,
   constraints,displacements:r.displacements,forces:r.forces.map(f=>({id:f.id,end:f.end}))});
  onProgress({stage:'eccentricity',pass:'detail',done:runs.length,total:12,comboId:pattern});
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 need(sourceHash===frameHash(model)&&runs.length===12&&rows.length===108,'COVERAGE');
 const peak=k=>Math.max(...rows.map(r=>r[k]));
 return {sourceHash,rows,runs,summary:{limit:rows[0].limit,maxTheta:peak('theta'),maxEdgeTheta:peak('edgeTheta'),
  maxDriftRatio:peak('driftRatio'),maxFloorRatio:peak('floorRatio'),baseShear,
  torsionReview:peak('driftRatio')>1.2||peak('floorRatio')>1.2,
  independentDrifts:runs.length*model.stories.length,maxDriftRatioBound:peak('driftRatioBound'),
  driftAbove:rows.filter(r=>!r.driftBoundMet).length,scenarios:rows.length,above:rows.filter(r=>!r.boundsMet).length},
  assumptions:{plan,IE:[1,1.2,1.5],Cd:5.5,beta:1,Px:'D+L+S',mass:'D',seismicShear:'0.15 D',
   eccentricity:'nominal and +/-5% of perpendicular plan dimension, same sign on all floors'},
  designTransferAllowed:false,seismicDesignQualified:false,methodReviewRequired:true};
}
