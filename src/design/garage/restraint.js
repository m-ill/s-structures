// Resolve bearings *after* all rigid links. Re-root at a real bearing so
// that its lever arm never disappears. Two vertical supports on one rigid
// region impose zero vertical translation and rotation about the normal
// to their line. A third non-collinear point also fixes the other tilt.
export const foundationColumns=f=>[...new Set([f.columnId,...f.columnIds??[]].filter(Boolean))];
export function resolveSupports(nodes,masters,root) {
  const groups=new Map(),supports=[];
  for(const [i,n] of nodes.entries()) if(n.fixed){
    const key=root(i);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(i);
  }
  for(const [k,indices] of groups) {
    const all=indices.filter(i=>nodes[i].fixed===true);
    const pool=all.length?all:indices;
    const j=pool.includes(k)?k:pool[0];
    if(j!==k){masters.delete(j);masters.set(k,j);}
    const b=nodes[j];
    if(indices.length<2)continue;
    if(!all.length) {
      if(indices.some(i=>nodes[i].fixed.some((v,k)=>!!v!==(k===2))))
        throw Error('병합 지점의 구속 자유도 확인 · '+b.id);
      for(const i of indices) {
        const dx=nodes[i].x-b.x,dy=nodes[i].y-b.y,d=Math.hypot(dx,dy);
        if(d<1e-9)continue;
        if(!b.bearingLine){
          b.fixed=[false,false,true,false,true,false];
          b.bearingLine=[dx/d,dy/d];
        }else if(Math.abs(dx*b.bearingLine[1]-dy*b.bearingLine[0])>1e-8){
          b.fixed=[false,false,true,true,true,false];
          delete b.bearingLine;
          break;
        }
      }
    }
    supports.push({master:b.id,level:b.level,full:!!all.length,line:b.bearingLine,
      points:indices.map(i=>({id:nodes[i].id,x:nodes[i].x,y:nodes[i].y,to:nodes[i].tower}))});
  }
  return supports;
}

export function rotateSupport(line,v,k,back=false) {
  if(!line)return;
  const c=line[0],s=back?-line[1]:line[1];
  const x=v[k+3],y=v[k+4];
  v[k+3]=c*x+s*y;
  v[k+4]=-s*x+c*y;
}
