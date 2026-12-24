import {resolveSectionRecord} from '../../materials/registry.js';
import {stableHash} from '../../core/stableHash.js';
import {verifyMemberActions,floorActions} from './linearActions.js';
import {responseLevels} from './frameResponse.js';

const axes=['X','Y'],levels=[1,2,3],finite=Number.isFinite;
function requireStudy(ok,issue){
 if(!ok)throw Error('RC33_'+issue);
}
const near=(a,b,t=1e-6)=>finite(a)&&finite(b)&&Math.abs(a-b)<=t;
const split=combo=>{
 const lateral=Object.keys(combo.factors).filter(k=>!['D','L','S'].includes(k));
 if(!lateral.length)return {};
 const [id]=lateral;
 requireStudy(lateral.length===1&&/^[EW][XY](-NEG)?$/.test(id)&&combo.factors[id]===1,'PATTERN_SCOPE');
 const gravity=Object.fromEntries(Object.entries(combo.factors).filter(([k])=>k!==id));
 return {lateral:id,gravity:'G-'+JSON.stringify(gravity),factors:gravity};
};
export function extraCombinations(model){
 const out=new Map();
 for(const c of model.loadCombinations){
  const {lateral,gravity,factors}=split(c);
  if(!lateral)continue;
  out.set(lateral,{id:lateral,factors:{[lateral]:1}});
  out.set(gravity,{id:gravity,factors});
 }
 requireStudy(out.size===11,'COMPONENT_LOADS');
 return [...out.values()];
}

function validateResponse(model,r,combo,hash){
 const {id}=combo;
 const mesh=r?.mesh;
 requireStudy(r?.id===id&&r.profileHash===hash&&/^[a-f0-9]{64}$/.test(hash)&&mesh?.converged===true&&
  mesh.tolerance===.01&&mesh.comparisons>0&&mesh.maximumNormalizedChange>=0&&
  finite(mesh.maximumNormalizedChange)&&mesh.maximumNormalizedChange<=1&&
  ({4:3,6:4,8:6})[mesh.divisions]===mesh.previousDivisions,'LINEAR_EVIDENCE');
 const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(finite);
 const forceKeys=['N','Vy','Vz','Tq','My','Mz'],supportIds=new Set(model.nodes.filter(n=>n.support==='fixed').map(n=>n.id));
 requireStudy(r.forces.length===39&&r.forces.every((f,i)=>f.id===model.members[i].id&&
  vector(f.end,12)&&forceKeys.every(k=>finite(f[k])))&&r.reactions.length===6&&
  r.reactions.every(v=>supportIds.delete(v.node)&&['rx','ry','rz','rmx','rmy','rmz'].every(k=>finite(v[k])))&&
  model.nodes.every(n=>vector(r.displacements[n.id],6)),'RESPONSE_SCOPE');
 const levels=responseLevels(model,r.displacements);
 requireStudy(stableHash(levels)===stableHash(r.levels)&&r.maximumDrift===Math.max(...levels.map(l=>l.ratio))&&
  r.vertical===r.reactions.reduce((s,v)=>s+v.rz,0),'STORED_DRIFT');
 verifyMemberActions(model,r,combo);
 return floorActions(model,r,combo);
}
function checkSuperposition(model,total,lateral,gravity){
 for(const {id} of model.nodes){
  const u=r=>r.displacements[id];
  requireStudy(u(total).every((v,i)=>near(v,u(lateral)[i]+u(gravity)[i],1e-9)),'COMPONENT_DISPLACEMENT');
 }
 for(const [i,f] of total.forces.entries())
  requireStudy(f.end.every((v,j)=>near(v,lateral.forces[i].end[j]+gravity.forces[i].end[j])),'COMPONENT_FORCE');
 for(const r of total.reactions){
  const a=lateral.reactions.find(v=>v.node===r.node),b=gravity.reactions.find(v=>v.node===r.node);
  requireStudy(['rx','ry','rz','rmx','rmy','rmz'].every(k=>near(r[k],a[k]+b[k])),'COMPONENT_REACTION');
 }
}

// Independent storey cut through the columns, just below the diaphragm.
// Do not include the lower half of this storey's column weight placed at
// the node below the cut. Explicit support loads belong to base equilibrium.
function cutForces(model,combo,z,nodes,members){
 const total=[0,0,0];
 for(const load of model.loads){
  const factor=combo.factors[load.case]??0;
  if(!factor)continue;
  let p=load.P,node=nodes.get(load.node);
  if(load.type==='udl'){
   const m=members.get(load.member),a=nodes.get(m.n1),b=nodes.get(m.n2);
   requireStudy(a.z===b.z&&load.dir==='-z','DISTRIBUTED_LOAD');
   node=a;p=load.w*Math.hypot(a.x-b.x,a.y-b.y);
  }else requireStudy(load.type==='nodal','LOAD_TYPE');
  requireStudy(node&&/^[+-][xyz]$/.test(load.dir)&&p>0&&finite(p),'LOAD_DIRECTION');
  if(node.z>=z)total['xyz'.indexOf(load.dir[1])]+=factor*p*(load.dir[0]==='-'?-1:1);
 }
 return total;
}
function drift(set,columns,j){
 if(!set)return 0;
 return Math.max(...columns.map(m=>Math.abs(set.displacements[m.n2][j]-set.displacements[m.n1][j])));
}

// 4.4.5(3) and 4.4.1 screening for the fixed, aligned, rectangular RC31
// frame only. Rebuild from serialized physical responses at report time too.
export function screenFirstOrder(model,run){
 const {responses,extra}=run,comboList=model.loadCombinations,components=extraCombinations(model);
 requireStudy(comboList.length===21&&responses.length===21&&extra.length===components.length,'STUDY_SCOPE');
 const hash=responses[0]?.profileHash;
 const diaphragms=comboList.flatMap((c,i)=>validateResponse(model,responses[i],c,hash));
 requireStudy(diaphragms.length===63&&diaphragms.every(d=>d.forces.length===6),'DIAPHRAGM_SCOPE');
 for(const [i,c] of components.entries()){
  validateResponse(model,extra[i],c,hash);
  requireStudy(stableHash(extra[i].factors)===stableHash(c.factors),'COMPONENT_FACTORS');
 }
 const byId=new Map(extra.map(r=>[r.id,r])),nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const members=new Map(model.members.map(m=>[m.id,m])),columns=[],stories=[],floors=[];
 let maxBeamAxial=0;
 for(const [i,m] of model.members.entries()){
  const a=nodes.get(m.n1),b=nodes.get(m.n2),s=resolveSectionRecord(model,m.secId);
  requireStudy(s?.shape==='RECT'&&!m.taper&&m.type==='frame','MEMBER_SCOPE');
  if(m.id.startsWith('C')){
   const length=b.z-a.z;
   requireStudy(a.x===b.x&&a.y===b.y&&length>0&&s.params.B===s.params.H,'ALIGNED_SQUARE_COLUMN');
   for(const axis of axes){
    // Centre spacing bounds the unsupported clear length. For M1/M2 <= 1
    // the braced limit is at least 22, including unknown/zero end ratios.
    const radius=.3*s.params.B/1000;
    requireStudy(finite(radius)&&radius>0,'RADIUS');
    columns.push({memberId:m.id,axis,length,radius,k:1,slenderness:length/radius,limit:22});
   }
  }else{
   requireStudy(/^B[XY]/.test(m.id)&&a.z===b.z&&(a.x===b.x||a.y===b.y)&&
    model.diaphragms.some(d=>d.type==='rigid'&&[a,b].every(n=>d.nodeIds.includes(n.id))),'BEAM_RESTRAINT');
   for(const r of [...responses,...extra]){
    const f=r.forces[i];
    maxBeamAxial=Math.max(maxBeamAxial,Math.abs(f.N),Math.abs(f.end[0]),Math.abs(f.end[6]));
   }
  }
 }
 requireStudy(columns.length===36&&maxBeamAxial<=1e-8,'AXIAL_SCOPE');
 for(const [i,combo] of comboList.entries()){
  const set=responses[i],{lateral,gravity}=split(combo),horizontal=byId.get(lateral),vertical=byId.get(gravity)??set;
  if(lateral)checkSuperposition(model,set,horizontal,vertical);
  for(const level of levels){
   const cols=model.members.filter(m=>m.id.startsWith('C'+level));
   requireStudy(cols.length===6,'COLUMN_COUNT');
   const z=nodes.get(cols[0].n2).z,h=z-nodes.get(cols[0].n1).z;
   const loads=cutForces(model,combo,z,nodes,members);
   const sum=[0,0,0];
   for(const m of cols){
    const f=set.forces.find(f=>f.id===m.id),end=f.end;
    requireStudy(nodes.get(m.n2).z===z&&nodes.get(m.n1).z===z-h&&end[0]>0&&
     near(f.N,-end[0])&&[0,1,2].every(j=>near(end[j],-end[6+j])),'COLUMN_FORCE');
    // Column local x,y,z coincide with global Z,X,Y in this fixture.
    sum[0]+=end[1];sum[1]+=end[2];sum[2]+=end[0];
   }
   requireStudy(sum.every((v,j)=>near(v,-loads[j])),'STOREY_EQUILIBRIUM');
   if(combo.type!=='strength')continue;
   for(const [j,axis] of axes.entries()){
    const active=lateral?.[1]===axis,shear=loads[j],sumPu=sum[2],d=drift(horizontal,cols,j);
    requireStudy(active?Math.abs(shear)>1e-8&&d>0:shear===0&&d<1e-9,'INACTIVE_DIRECTION');
    const flexibility=active?d/(Math.abs(shear)*h):null;
    stories.push({comboId:combo.id,level,axis,height:h,sumPu,shear,drift:active?d:0,
     totalDrift:drift(set,cols,j),gravityDrift:drift(vertical,cols,j),
     pattern:active?lateral:null,flexibility,q:active?sumPu*flexibility:null});
   }
  }
 }
 for(const level of levels)for(const axis of axes){
  const group=stories.filter(r=>r.level===level&&r.axis===axis),observed=group.filter(r=>r.pattern);
  const expected=new Set(['E','W'].flatMap(k=>[k+axis,k+axis+'-NEG']));
  requireStudy(group.length===18&&observed.length===8&&[...expected].every(id=>
   observed.filter(r=>r.pattern===id&&finite(r.q)&&r.q>0).length===2),'DIRECTION_COVERAGE');
  const peak=observed.reduce((a,b)=>a.flexibility>=b.flexibility?a:b);
  for(const r of group){
   r.envelope=r.sumPu*peak.flexibility;
   r.governingPattern=peak.pattern;
  }
  // This is an envelope for the declared lateral patterns only. It is
  // not a computed Q for gravity or an unloaded orthogonal direction.
  floors.push({level,axis,maxQ:Math.max(...observed.map(r=>r.q)),flexibility:peak.flexibility,
   pattern:peak.pattern,maxEnvelope:Math.max(...group.map(r=>r.envelope))});
 }
 const maxQ=Math.max(...floors.map(f=>f.maxQ)),maxEnvelope=Math.max(...floors.map(f=>f.maxEnvelope));
 const maxSlenderness=Math.max(...columns.map(c=>c.slenderness)),limitQ=.05,limitSlenderness=22;
 const eligible=maxQ<=limitQ&&maxEnvelope<=limitQ&&maxSlenderness<=limitSlenderness;
 return {eligible,stories,floors,columns,diaphragms,maxQ,maxEnvelope,maxBeamAxial,maxSlenderness,limitQ,limitSlenderness,
  observed:stories.filter(r=>r.q!==null).length,undefinedQ:stories.filter(r=>r.q===null).length,
  scope:'fixed three-storey frame and declared lateral patterns only',globalStabilityQualified:false};
}
