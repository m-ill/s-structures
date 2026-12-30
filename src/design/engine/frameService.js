import {buildFixedDofs,collectPrescribedDofs} from '../../solver/domain/supportConstraints.js';
import {ensure} from './frameInput.js';

// A terminal node can be restrained in one direction and completely free
// in another. Use the same translational DOFs as the frame solver.
function restraints(nodes) {
 const fixed=buildFixedDofs(nodes),motions=collectPrescribedDofs(nodes,fixed);
 ensure(motions.ok,'FRAME_SUPPORT_MOTION_INVALID',motions.errors);
 return new Map(nodes.map((n,i)=>[n.id,['kx','ky','kz'].map((key,k)=>fixed.has(6*i+k)?0:
  n.support==='spring'&&n.spring?.[key]>0?2:1)]));
}

const axes=r=>r.kind==='beam'?[2]:[0,1];
const inward=(r,id)=>r.localAxes.x.map(v=>r.n1===id?v:-v);
const opposite=(r,id)=>r.n1===id?r.n2:r.n1;
function straight(a,b,id) {
 if(!a||!b||a.kind!==b.kind)return false;
 const x=inward(a,id),y=inward(b,id);
 return Math.hypot(...x.map((v,k)=>v+y[k]))<=1e-7;
}

// A mesh node on a straight run is not automatically a support. Reassemble
// unambiguous two-member joints once, independently of input order and local
// axis sense. Stops include branches, a change of direction and supports.
export function servicePaths(model,rows) {
 const masks=restraints(model.nodes),ends=new Map(),through=new Map(),review=new Set();
 const nodes=new Map(model.nodes.map(n=>[n.id,[]])),lookup=new Map(rows.map(r=>[r.id,r]));
 for(const item of model.members)for(const id of [item.n1,item.n2])nodes.get(id).push(lookup.get(item.id));
 for(const link of model.links??[])for(const id of [link.n1,link.n2])nodes.get(id)?.push(null);
 for(const [id,inc] of nodes){
  const mask=masks.get(id);
  if(inc.length===1)ends.set(id,mask);
  if(inc.length!==2||!straight(inc[0],inc[1],id))continue;
  const motion=axes(inc[0]).map(k=>mask[k]);
  if(motion.every(v=>v===1))through.set(id,inc);
  else if(motion.some(v=>v!==0)){
   // The two directions may not have the same span. Intermediate
   // elastic restraints also need a separate support-movement check.
   for(const m of inc)review.add(m.id);
  }
 }
 const spans=new Map();
 for(const row of rows){
  if(spans.has(row.id))continue;
  let start=row.n1;
  if(through.has(start))start=row.n2;
  if(through.has(start)||!through.has(opposite(row,start)))continue;
  const chain=[];
  let node=start,m=row,total=0;
  while(m){
   ensure(chain.length<rows.length,'FRAME_SERVICE_PATH_INVALID',row.id);
   chain.push({id:m.id,forward:node===m.n1,offset:total});
   total+=m.length;
   node=opposite(m,node);
   m=through.get(node)?.find(next=>next!==m);
  }
  // A flexible or direction-dependent boundary affects every piece that
  // uses this span, including pieces not touching that boundary.
  if(chain.some(p=>review.has(p.id)))for(const p of chain)review.add(p.id);
  const boundary=(piece,first)=>({id:piece.id,end:piece.forward===first?0:-1});
  const span={n1:start,n2:node,length:total};
  const first=boundary(chain[0],true),last=boundary(chain.at(-1),false);
  for(const piece of chain)spans.set(piece.id,{...piece,first,last,span});
 }
 return {ends,spans,review};
}

// With a single unrestrained end, subtract only the connected end's
// translation. For springs take the conservative envelope with the moving
// chord. Two mobile terminal ends have no unique reference. Check both.
// Samples use the span reference, keeping each cut local to its member.
function reference(ends,row,k) {
 const a=ends.get(row.n1)?.[k],b=ends.get(row.n2)?.[k];
 if(!a&&!b)return 'chord';
 if(a&&b)return 'both';
 if(a)return a===2?'spring-i':'free-i';
 return b===2?'spring-j':'free-j';
}
function relative(point,t,k,ref,start,end) {
 const v=point[k],a=start[k],b=end[k];
 if(ref==='free-i')return Math.abs(v-b);
 if(ref==='free-j')return Math.abs(v-a);
 if(ref==='both')return Math.max(Math.abs(v-b),Math.abs(v-a));
 const chord=Math.abs(v-(1-t)*a-t*b);
 return ref==='chord'?chord:Math.max(chord,Math.abs(v-(ref==='spring-i'?b:a)));
}
export function serviceSample(row,results,{ends,spans,review}) {
 const {shape,L}=results[row.id],piece=spans.get(row.id);
 const bound=piece?.span??row;
 const endpoint=part=>results[part.id].shape.at(part.end);
 const start=piece?endpoint(piece.first):shape?.[0],end=piece?endpoint(piece.last):shape?.at(-1);
 ensure(shape?.length>=3&&shape.every(v=>v?.length===3&&v.every(Number.isFinite)),
  'FRAME_SERVICE_SHAPE',row.id);
 const beam=row.kind==='beam',refs=axes(row).map(k=>reference(ends,bound,k));
 const kind=refs.some(r=>r==='both'||r.startsWith('spring'))?'envelope':
  refs[0]!==refs.at(-1)?'mixed':refs[0]==='chord'?'chord':'support';
 const basis=(beam?'gravity-':'horizontal-')+kind;
 let mm=-1,x=null;
 for(let i=0;i<shape.length;i++){
  const local=i/(shape.length-1);
  const t=piece?(piece.offset+L*(piece.forward?local:1-local))/bound.length:local;
  const d=1000*(beam?relative(shape[i],t,2,refs[0],start,end):
   Math.hypot(relative(shape[i],t,0,refs[0],start,end),relative(shape[i],t,1,refs[1],start,end)));
  ensure(Number.isFinite(d),'FRAME_SERVICE_SHAPE',row.id);
  if(d>mm){mm=d;x=L*local;}
 }
 ensure(Number.isFinite(mm),'FRAME_SERVICE_SHAPE',row.id);
 return {mm,x,basis,samples:shape.length,span:piece?.span,review:review.has(row.id)};
}
