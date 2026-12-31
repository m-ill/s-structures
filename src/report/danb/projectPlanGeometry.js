// Draw from the revision being reviewed. Never infer a floor or a member
// direction from a name. Node/footing coordinates are metres; section input mm.
import {latestDetails} from '../../design/evaluation/practicalEvaluation.js';
import {memberAxes} from '../../core/memberAxes.js';
import {sectionOf} from '../../core/catalogs.js';

const positive = n => Number.isFinite(n) && n>0;
const order = (a,b) => a-b;
const distinct = values => [...new Set(values)].sort(order);
const group = (map,key,item) => {
  if(!map.has(key)) map.set(key,[]);
  map.get(key).push(item);
};
export const levelText = n => String(Number(n.toFixed(6)))+' m';
export const dimensions = n => Number((1000*n).toFixed(2)).toLocaleString('en-US',{maximumFractionDigits:2});
const support = n => ['fixed','pin','roller','spring','custom'].includes(n.support) ||
  n.prescribed!=null || n.prescribedDisplacement!=null;

function shape(model,id) {
  const s=sectionOf(model,id),p=s.params||{},b=p.B??p.D,h=p.H??b;
  if((s.dimensionUnit??'mm')!=='mm'||![b,h].every(positive)||
    !['H','BOX','RECT','SQUARE','CIRCLE','PIPE'].includes(s.shape))return null;
  return {name:s.shape,b:b/1000,h:h/1000,web:(p.tw??p.t)/1000,flange:(p.tf??p.t)/1000};
}
function levels(stories,atZ) {
  const names=new Map();
  for(const s of stories) if(Number.isFinite(s.topZ)) names.set(s.topZ,s.name||s.id);
  return [...atZ.keys()].sort(order).map(z=>({z,name:names.get(z)||'Z = '+levelText(z)}));
}

export function projectGeometry(model,{changedIds=[]}={}) {
  if(!model?.members?.length || !model.nodes?.length) throw Error('PLAN_FRAME_REQUIRED');
  if([model.units?.length,model.unitSystem?.internal?.length].some(u=>u!=null&&u!=='m'))
    throw Error('PLAN_LENGTH_UNIT');
  const changes=new Set(changedIds),changed=r=>changes.has(r.id)||changes.has(r.id+'@'+r.version);
  const layouts=new Map(),sections=new Map(),nodes=new Map();
  for(const n of model.nodes) {
    if(nodes.has(n.id)||![n.x,n.y,n.z??0].every(Number.isFinite)) throw Error('PLAN_NODE_INVALID');
    nodes.set(n.id,{...n,z:n.z??0,supportPoint:support(n)});
  }
  const get=id=>{
    if(!nodes.has(id)) throw Error('PLAN_NODE_REFERENCE');
    return nodes.get(id);
  };
  for(const r of latestDetails(model,'reinforcement'))group(layouts,r.memberId,r);
  for(const rows of layouts.values())rows.sort((a,b)=>a.start-b.start);
  const members=[],byZ=new Map(),bases=new Map(),joints=new Map(),footings=new Map();
  for(const r of model.members) {
    if(r.enabled===false)continue;
    const a=get(r.n1),b=get(r.n2),ax=memberAxes(a,b,r.localAxis);
    if(!positive(ax.L)||![...ax.x,...ax.y,...ax.z].every(Number.isFinite)) throw Error('PLAN_AXES_INVALID');
    const top=a.z>b.z?a:b;
    const kind=a.z===b.z?'beam':a.x===b.x&&a.y===b.y?'column':'slope';
    if(!sections.has(r.secId))sections.set(r.secId,shape(model,r.secId));
    const regions=layouts.get(r.id)||[];
    const m={id:r.id,a,b,top,ax,kind,sectionId:r.secId,regions,
      section:r.taper||r.foundation?null:sections.get(r.secId),
      changed:changed(r)||regions.some(changed)};
    members.push(m);
    group(byZ,top.z,m);
  }
  if(!members.length) throw Error('PLAN_FRAME_REQUIRED');
  for(const node of nodes.values()) if(node.supportPoint)group(bases,node.z,node);
  for(const j of latestDetails(model,'connections')) {
    if(j.nodeId==null)continue;
    const node=get(j.nodeId);
    group(joints,node.z,{id:j.id,node,changed:changed(j)||changes.has('joint:'+node.id)});
  }
  for(const r of latestDetails(model,'foundations')) {
    if(r.nodeId==null)continue;
    const node=get(r.nodeId),x=node.x-(r.columnOffsetX??0),y=node.y-(r.columnOffsetY??0);
    const rect=r.foundationType==='isolated'&&[r.B,r.L].every(positive)&&[x,y].every(Number.isFinite);
    const f={id:r.id,r,node,x:rect?x:node.x,y:rect?y:node.y,b:rect?r.B:0,h:rect?r.L:0,changed:changed(r)||changes.has('foundation:'+node.id)};
    group(footings,node.z,f);
    if(!node.supportPoint)group(bases,node.z,node);
  }
  const grid={};
  for(const k of ['x','y','z'])grid[k]=new Map(distinct([...nodes.values()].map(n=>n[k]))
    .map((v,i)=>[v,k.toUpperCase()+(i+1)]));
  // The level sheet shows the members ending from below plus the in-plane beams.
  const plans=levels(model.stories||[],byZ).map(({z,name})=>({
    kind:'floor',title:'구조평면도',label:name,z,x:'x',y:'y',members:byZ.get(z),
    joints:joints.get(z)||[],footings:[],supports:[],
  }));
  const foundations=[...bases.keys()].sort(order).map(z=>({
    kind:'foundation',title:'기초 및 지점 배치도',label:'Z = '+levelText(z),z,x:'x',y:'y',members:[],
    joints:byZ.has(z)?[]:joints.get(z)||[],footings:footings.get(z)||[],supports:bases.get(z),
  }));
  const elevations=[];
  if(grid.z.size>1) {
    for(const [x,cut] of [['x','y'],['y','x']]) {
      if(grid[x].size===1 && (grid[cut].size>1||elevations.length))continue;
      const slices=new Map();
      for(const m of members) if(m.a[cut]===m.b[cut])group(slices,m.a[cut],m);
      // Prefer a true frame cut with the widest membership. Otherwise label the
      // projection explicitly; crossing lines are not proof of connectivity.
      const best=[...slices].filter(([,ms])=>ms.some(m=>m.a.z!==m.b.z)&&
        (grid[x].size===1||ms.some(m=>m.a[x]!==m.b[x]))).sort(([a,A],[b,B])=>
        B.length-A.length || B.filter(m=>m.changed).length-A.filter(m=>m.changed).length || a-b)[0];
      const axis=best?grid[cut].get(best[0]):'전체 투영';
      const rows=best?best[1]:members,points=new Set(rows.flatMap(m=>[m.a,m.b]));
      elevations.push({kind:'elevation',title:'골조 입면도',label:axis+' · '+x.toUpperCase()+'-Z',
        x,y:'z',members:rows,joints:[],footings:[],supports:[...points].filter(n=>n.supportPoint),projected:!best});
    }
  }
  const flat=grid.x.size===1||grid.y.size===1;
  const views=flat?[...elevations,...plans,...foundations]:[...plans,...foundations,...elevations];
  return {grid,views,members};
}

// Project physical section thickness onto the sheet normal to the drawn axis.
// A sloping member is shown by a dashed centreline rather than a false section.
export function projectedWidth({section:s,ax},view,dx,dy) {
  if(!s||!Math.hypot(dx,dy))return 0;
  if(['PIPE','CIRCLE'].includes(s.name))return s.b;
  const i='xyz'.indexOf(view.x),j='xyz'.indexOf(view.y);
  const project=v=>Math.abs(-dy*v[i]+dx*v[j])/Math.hypot(dx,dy);
  return s.h*project(ax.y)+s.b*project(ax.z);
}
