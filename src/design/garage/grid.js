import * as numeric from './numeric.js';
import {foundationColumns,resolveSupports} from './restraint.js';
import {levelGaps} from './steps.js';
import {mergeJoints} from './zones.js';
import { xy, project } from './strips.js';
import { precastLoads } from './precast.js';

export const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const point=(a,b,t)=>a.map((x,k)=>x+t*(b[k]-x));
const planar=p=>p.slice(0,2);
const requireSize = (v,id) => {
  if (!Number.isFinite(v) || v<=0) throw new Error('치수·재료 입력 확인 · '+id);
  return v;
};
export function inside(p,poly) {
  let hit=false;
  for (let j=0,k=poly.length-1;j<poly.length;k=j++) {
    const [x,y]=poly[k], [u,v]=poly[j];
    if ((y>p[1])!==(v>p[1]) && p[0]<x+(u-x)*(p[1]-y)/(v-y)) hit=!hit;
  }
  return hit;
}
export function bearingAt(f,level,p,id,tol=8) {
  if (level!==f.level) return 0;
  if (f.spec) return Math.abs(p[0]-(f.centerX??f.x))<=f.spec.width/2+tol &&
    Math.abs(p[1]-(f.centerY??f.y))<=f.spec.length/2+tol?1:0;
  if (id && f.wallSegments?.some(s=>s.id===id && project(s.a,s.b,p).d<=tol)) return 2;
  return f.polygon?.length && (inside(p,f.polygon) ||
    f.polygon.some((a,i)=>project(a,f.polygon[(i+1)%f.polygon.length],p).d<=tol))?1:0;
}

function rectangle(width,depth,Ec,A0) {
  const b=requireSize(width,'폭')/1000, h=requireSize(depth,'춤')/1000;
  const x=Math.max(b,h), y=Math.min(b,h), E=requireSize(Ec,'E')*1000;
  return {E,G:E/2.4,A:A0?.A??b*h,Iy:A0?.Iy??b**3*h/12,Iz:A0?.Iz??b*h**3/12,
    J:x*y**3*(1/3-.21*y/x*(1-(y/x)**4/12))};
}
function beamData(o,c,m,L) {
  const pc=c && precastLoads(c,{spanM:L});
  const dim=pc?.composite;
  const fc=c?.fc??o.fc??m.fc, E=c?(dim?.ecMPa??8500*numeric.cbrt(fc+4)):o.ec??m.ec;
  const section=rectangle(o.width,o.depth,E,dim), early=rectangle(o.width,pc?.pc?.h??o.depth,E,pc?.pc);
  const pins=[5,11], isPC=o.material==='PC';
  if (isPC && c && (c.widthMm!==o.width || c.depthMm!==o.depth)) throw new Error('제작 단면 불일치 · '+o.id);
  // Dimensions of the transformed flange must not enlarge Saint-Venant J.
  if (o.pinned||c?.simple) section.release=pins;
  if (isPC || o.pinned) early.release=pins;
  const w=c?.unitWeight??m.weight;
  const own=pc?.selfKNm??(o.width*o.depth*w/1e6);
  return {section,early,fc,own,web:pc?.castWebKNm??0,staged:c?.method==='staged',
    reserve:pc?.webMm,valid:!isPC || !!dim};
}

function stationMap(tol) {
  const nodes=[], grid=new Map(), on=new Map();
  function find(l,p) {
    const a=Math.floor(p[0]/tol),b=Math.floor(p[1]/tol);
    const k=(x,y)=>l.id+'/'+x+'/'+y;
    for (let x=a-1;x<=a+1;x++) for (let y=b-1;y<=b+1;y++) {
      for (const i of grid.get(k(x,y))||[]) if (distance(nodes[i].xy,p)<=tol) return i;
    }
    const i=nodes.length;
    nodes.push({id:l.id+'·'+(i+1),level:l.id,xy:p,x:p[0],y:p[1],z:l.z/1000,loads:{}});
    if (!grid.has(k(a,b))) grid.set(k(a,b),[]);
    grid.get(k(a,b)).push(i);
    if (!on.has(l)) on.set(l,[]);
    on.get(l).push(i);
    return i;
  }
  return {nodes,on,find};
}
function segmentsCross(r,s) {
  const [x,y]=r.a,[x1,y1]=s.a, u=r.b[0]-x,v=r.b[1]-y, h=s.b[0]-x1,k=s.b[1]-y1;
  const d=u*k-v*h;
  if (Math.abs(d)<1e-10) return;
  const t=((x1-x)*k-(y1-y)*h)/d,z=((x1-x)*v-(y1-y)*u)/d;
  if (t>0 && t<1 && z>0 && z<1) return point(r.a,r.b,t);
}

export function buildGrid(g) {
  const {levels}=g.layout, m=g.material, tol=(g.snapMm??8)/1000;
  const {nodes,on,find}=stationMap(tol), edges=[], items=new Map(), issues=[], links=new Map();
  const catalog=new Map([...g.precast.beams,...g.precast.columns,...g.precast.slabs].map(o=>[o.id,o]));
  const bases=new Set([...g.piles.caps,...g.piles.mats,...g.piles.walls].flatMap(foundationColumns));
  const lines=levels.map(()=>[]), walls=[], beams=[];
  function attach(target,o,kind,level) {
    const item={o,kind,level:level.id,edges:[],holds:[],ref:o.material==='PC'?catalog.get(o.calc):undefined};
    items.set(o.id,item);
    if (/hold|conflict/i.test(o.confidence)) item.holds.push('도면·일람표 상충');
    target?.push(item);
    return item;
  }
  function add(item,kind,i,j,a,b,data,roll=0) {
    if (i===j) throw new Error('겹치는 절점 · '+item.o.id);
    const index=edges.length, owner=item.o.id;
    const edge={index,id:owner+'/'+(item.edges.length+1),owner,kind,i,j,a,b,
      width:item.o.width??item.o.t,roll,patches:[],...data};
    edges.push(edge);item.edges.push(edge);
    return edge;
  }
  function makeLine(o,k,type) {
    const wall=type==='wall', item=attach(wall?walls:beams,o,type,levels[k]);
    const a=xy(o.a), b=xy(o.b), L=distance(a,b);
    if (!(L>tol)) throw new Error('해석선 길이 확인 · '+o.id);
    const line={a,b,L,k,wall,item};
    lines[k].push(line);
    if (wall) lines[k+1].push(line);
    Object.assign(item,{line,L});
    for (const l of wall?[levels[k],levels[k+1]]:[levels[k]]) {
      find(l,a); find(l,b);
    }
  }
  for (const [k,l] of levels.entries()) {
    for (const o of l.columns) {
      const item=attach(null,o,'column',l), upper=levels[k+1];
      const c=item.ref, p=xy([o.x,o.y]), i=find(l,p), j=find(upper,p);
      const from=nodes[i],to=nodes[j];
      if (!k || bases.has(o.id) || o.fixedBase) from.fixed=true;
      const a=[...p,from.z+(o.baseOffset||0)/1000], b=[...p,to.z+(o.topOffset||0)/1000];
      const L=b[2]-a[2], fc=c?.fc??o.fc??m.fc;
      if (!(L>tol)) throw new Error('층고 확인 · '+o.id);
      const section=rectangle(o.h,o.b,c?(c.ec??8500*numeric.cbrt(fc+4)):o.ec??m.ec);
      const e=add(item,'column',i,j,a,b,{section,fc},o.rotation);
      e.patches.push({a:0,b:1,q:{E:section.A*L*(c?.unitWeight??m.weight)}});
      Object.assign(item,{i,j,L});
      if (!o.mark || (o.material==='PC' && !c)) item.holds.push('기둥 형식 확인');
    }
  }
  for (const [k,l] of levels.entries()) {
    for (const o of l.walls) makeLine(o,k,'wall');
    for (const o of l.beams) makeLine(o,k,'beam');
  }
  // Named bearing faces may terminate short of the support centre. Create
  // both physical stations before splitting, then apply exact rigid offsets.
  const masters=new Map(),arms=[];
  function root(i) {
    while (masters.has(i)) i=masters.get(i);
    return i;
  }
  function join(l,item,p,tag) {
    if (!tag) return;
    const i=find(l,p);
    if (l.cores?.some(c=>c.id===tag)) {
      if (!g.towerSupport) throw new Error('인접 구조 지지 가정 확인 · '+item.o.id);
      if (!nodes[i].fixed) {
        nodes[i].fixed=g.towerSupport==='fixed'?true:[false,false,true,false,false,false];
        nodes[i].tower=tag;
      }
      return;
    }
    const t=items.get(tag);
    if (!t) {item.holds.push('지지 부재 확인 · '+tag);return;}
    const q=t.line?project(t.line.a,t.line.b,p).q:xy([t.o.x,t.o.y]);
    const d=distance(q,p);
    const bound=((t.o.width??t.o.t??Math.hypot(t.o.b,t.o.h))+(item.o.width??item.o.t))/2000;
    if (d>bound+tol) {item.holds.push('지지면 이격 · '+tag);return;}
    const j=find(l,q), a=root(i),b=root(j);
    if (a===b) return;
    if (distance(nodes[a].xy,nodes[b].xy)>bound+tol) {item.holds.push('편심 중첩 확인');return;}
    masters.set(a,b);
    arms.push({level:l.id,member:item.o.id,to:tag,mm:d*1000});
  }
  for (const member of [...beams,...walls]) {
    const {o,line:{a,b,k,wall}}=member;
    for (const l of wall?[levels[k],levels[k+1]]:[levels[k]]) {
      const tags=!wall?[o.supportA,o.supportB]:l===levels[k]?
        [o.belowA??o.supportA,o.belowB??o.supportB]:[o.aboveA??o.supportA,o.aboveB??o.supportB];
      for (const [j,tag] of tags.entries()) {
        const p=j?b:a;
        if (typeof tag==='string') join(l,member,p,tag);
        if (o[j?'alsoSupportB':'alsoSupportA']) join(l,member,p,o[j?'alsoSupportB':'alsoSupportA']);
        if (!wall||l!==levels[k]) continue;
        for (const key of o.bearingBelow||[]) {
          const t=items.get(key);
          if (!t?.line) continue;
          const {d}=project(t.line.a,t.line.b,p);
          if (d>(t.o.width??t.o.t)/2000+tol) continue;
          join(l,member,p,key);
          break;
        }
      }
    }
  }
  for (const w of walls) {
    const {a,b,k}=w.line;
    for (const cap of g.piles.caps) if (cap.level===levels[k].id && cap.wallIds?.includes(w.o.id)) {
      const {q}=project(a,b,xy([cap.x,cap.y]));
      find(levels[k],q);
    }
  }
  for (const [k,rows] of lines.entries()) {
    const l=levels[k];
    for (let i=0;i<rows.length;i++) for (let j=0;j<i;j++) {
      const a=rows[i],b=rows[j];
      if (a.item.o.noCross || b.item.o.noCross) continue;
      const p=segmentsCross(a,b);
      if (p) find(l,p);
    }
  }
  // Only explicit connections verified on the plan. A parallel line in
  // projection alone is not evidence of physical bearing or continuity.
  const wallTies=[];
  for (const p of g.layout.wallTies??[]) {
    const w=items.get(p.wall),b=items.get(p.beam);
    const bad=()=>{throw new Error('벽체·보 접합 위치 확인 · '+p.beam+' / '+p.wall);};
    if (w?.kind!=='wall'||b?.kind!=='beam'||b.o.material!=='RC'||b.o.pinned||
        b.line.k!==w.line.k+(p.role==='top'?1:0)) bad();
    const l=levels[b.line.k],a=project(b.line.a,b.line.b,xy(p.plane)),v=project(w.line.a,w.line.b,xy(p.target));
    const offset=b.o.offset??0,z=(1-a.t)*(b.o.startOffset??offset)+a.t*(b.o.endOffset??offset);
    if (a.d>tol||v.d>tol||distance(a.q,v.q)>(b.o.width+w.o.t)/2000+tol||
        Math.abs(z-((p.role==='top'?w.o.topOffset:w.o.baseOffset)??0))>tol*1000) bad();
    const from=find(l,a.q),to=find(l,v.q);
    const i=root(from),j=root(to);
    if (i!==j) {
      const d=distance(nodes[i].xy,nodes[j].xy);
      if(d>(b.o.width+w.o.t)/2000+tol) {
        b.holds.push('기존 지지점과 편심 중첩 · 벽체 접합 미적용');
        w.holds.push('기존 지지점과 편심 중첩 · 보 접합 미적용');
        wallTies.push({...p,held:true,connected:false,excessMm:1000*d});
        continue;
      }
      masters.set(j,i);
      arms.push({level:l.id,member:p.wall,to:p.beam,mm:d*1000,tie:true});
    }
    wallTies.push({...p,from,to,connected:i!==j});
    b.holds.push('벽체와 보 일체 거동 가정 · 이음 상세 및 국부 강성 확인');
    w.holds.push('보와 일체 거동 가정 · 이음 상세 및 국부 강성 확인');
  }
  function stations(line,ls) {
    const {a,b,L}=line;
    const ts=[0,1];
    for (const l of ls) for (const i of on.get(l)) {
      const {t,d}=project(a,b,nodes[i].xy);
      if (d<=tol) ts.push(t);
    }
    ts.sort((a,b)=>a-b);
    const out=[0];
    for (const t of ts) if ((t-out.at(-1))*L>tol && (1-t)*L>tol) out.push(t);
    return [...out,1];
  }
  // Plan every shared cut before emitting piers. A beam or a discontinuity
  // at the top of an upper wall must split the collector below as well.
  // Do this before the regular 3 m spacing so it cannot depend on input order.
  const orderedWalls=[...walls].sort((a,b)=>a.o.id<b.o.id?-1:a.o.id===b.o.id?0:1);
  function completeStations(split) {
    for(let pass=0;pass<2*levels.length+8;pass++){
      const before=nodes.length;
      for(const {line} of orderedWalls){
        const {k,a,b,L}=line,ls=[levels[k],levels[k+1]],ts=stations(line,ls);
        for(const [i,t] of ts.entries()){
          const count=split&&i?Math.ceil((t-ts[i-1])*L/3):1;
          for(let j=0;j<count;j++){
            const x=point(a,b,j?t-j*(t-ts[i-1])/count:t);
            for(const l of ls)find(l,x);
          }
        }
      }
      if(before===nodes.length)return;
    }
    throw new Error('벽체 경계 분할 반복 · 수직선과 절점 병합거리 확인');
  }
  completeStations(false);
  completeStations(true);
  // Discretize an idealized wall into tributary vertical piers. Include
  // coincident beam joints on both floors, with collectors at the top edge.
  // The strips do not supply a shell or a lateral wall capacity check.
  for (const item of walls) {
    const {line,o,L}=item, {a,b,k}=line, lower=levels[k], upper=levels[k+1];
    const ts=stations(line,[lower,upper]), angle=numeric.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
    const bottom=(lower.z+(o.baseOffset??0))/1000,top=(upper.z+(o.topOffset??0))/1000,H=top-bottom;
    requireSize(H,o.id);
    const thickness=requireSize(o.t,o.id), steel=o.ec??m.ec;
    const mapped=g.wallBase==='mapped'&&!k;
    const groups=[...g.piles.mats,...g.piles.walls,...mapped?[...g.piles.caps,...(g.piles.towerInterfaces||[])]:[]]
      .filter(f=>f.level===lower.id);
    const limits=ts.flatMap((t,n)=>{
      if (!n) return [t];
      const count=Math.ceil((t-ts[n-1])*L/3);
      return Array.from({length:count},(_,h)=>ts[n-1]+(t-ts[n-1])*(h+1)/count);
    });
    let last;
    for (const [n,t] of limits.entries()) {
      const p=point(a,b,t), i=find(lower,p),j=find(upper,p);
      if ((!k&&!mapped) || o.fixedBase || groups.some(f=>bearingAt(f,lower.id,p.map(x=>x*1000),o.id,tol*1000))) nodes[i].fixed=true;
      const len=((limits[n+1]??1)-(limits[n-1]??0))*L/2;
      const section=rectangle(thickness,len*1000,steel);
      const e=add(item,'wall',i,j,[...p,bottom],[...p,top],{section,fc:m.fc},angle);
      e.stripEnds=[point(a,b,(t+(limits[n-1]??0))/2),point(a,b,(t+(limits[n+1]??1))/2)];
      e.patches.push({a:0,b:1,q:{E:section.A*H*m.weight}});
      if (last) {
        const chord=rectangle(thickness,Math.min(1000,H*500),steel);
        if (last.j!==j) add(item,'collector',last.j,j,[...last.p,top],[...p,top],{section:chord,level:upper.id});
        if ((k||mapped) && (o.transfer || !(nodes[last.i].fixed && nodes[i].fixed)) && last.i!==i) {
          add(item,'collector',last.i,i,[...last.p,bottom],[...p,bottom],{section:chord,level:lower.id});
          if (mapped && !item.baseTransfer) {
            item.baseTransfer=true;
            item.holds.push('기초판 경계 밖 벽체 하단 전달보 가정 · 연결·강성 검토');
          }
        }
      }
      last={i,j,p};
    }
  }
  for (const item of beams) {
    const {line,o,L}=item, {a,b,k}=line,l=levels[k];
    const ref=item.ref;
    if (ref?.alternate && (ref.widthMm!==o.width || ref.depthMm!==o.depth)) {
      item.ref={...ref,...ref.alternate};
      item.holds.push('제작 일람표와 계산 상세 차이 · 일람표 형상으로 검토');
    }
    const ts=stations(line,[l]);
    const data=beamData(o,item.ref,m,L);
    if (!data.valid) item.holds.push('제작 단면 입력 확인');
    item.data=data;
    const z=l.z/1000;
    const u=[...a,z+(o.startOffset??o.offset??0)/1000],v=[...b,z+(o.endOffset??o.offset??0)/1000];
    item.L=Math.hypot(...u.map((x,h)=>v[h]-x));
    const releases=(s,start,end)=>({...s,release:(s.release||[]).filter(r=>r<6?start:end)});
    for (let h=1;h<ts.length;h++) {
      const t0=ts[h-1],t1=ts[h],p=point(u,v,t0),q=point(u,v,t1);
      const i=find(l,planar(p)),j=find(l,planar(q));
      if (i===j) throw new Error('절점 병합거리 확인 · '+o.id);
      const e=add(item,'beam',i,j,p,q,{t0,t1,level:l.id,section:releases(data.section,!t0,t1===1),
        early:releases(data.early,!t0,t1===1),fc:data.fc});
      e.len=(t1-t0)*item.L;
    }
    item.i=item.edges[0].i;item.j=item.edges.at(-1).j;
  }
  for (const p of wallTies) {
    if(p.held)continue;
    const touches=(id,index)=>items.get(id).edges.some(e=>root(e.i)===index||root(e.j)===index);
    if (!touches(p.beam,root(p.from)) || !touches(p.wall,root(p.to)) || root(p.from)!==root(p.to))
      throw new Error('벽체·보 분할 절점 누락 · '+p.beam+' / '+p.wall);
  }
  if (g.jointZones==='overlap') mergeJoints(nodes,edges,items,root,masters,arms);
  // Reference nodes can coincide with cuts within tolerance. Compact unused
  // stations only. A connected component without restraint must be resolved.
  const bearings=resolveSupports(nodes,masters,root);
  for (const e of edges) {
    e.i=root(e.i);e.j=root(e.j);
    if (e.i===e.j) {
      if (e.kind!=='collector' && (e.kind!=='beam'||items.get(e.owner).edges.length===1))
        throw new Error('지지 강역 중복 · '+e.id);
      e.rigid=true;
      if (e.kind==='beam') items.get(e.owner).holds.push('부재 일부 지지 강역 내 포함');
    }
  }
  const used=new Set(edges.flatMap(e=>[e.i,e.j])), map=new Map();
  const active=nodes.filter((n,i)=>{
    if (!used.has(i)) return false;
    map.set(i,map.size);
    return true;
  });
  const adj=active.map(()=>[]);
  for (const e of edges) {
    e.i=map.get(e.i); e.j=map.get(e.j);
    adj[e.i].push(e.j);adj[e.j].push(e.i);
  }
  for (const item of items.values()) {
    if (item.i!=null) {
      item.i=map.get(root(item.i)); item.j=map.get(root(item.j));
    }
    if (item.kind==='beam' && (adj[item.i].length<2 || adj[item.j].length<2)) item.holds.push('자유단·경계 지지 확인');
  }
  for (const o of items.values()) {
    if (o.kind==='column'&&o.o.transferTo) {
      const b=items.get(o.o.transferTo);
      if (active[o.i].fixed || b?.kind!=='beam' || !b.edges.some(e=>[e.i,e.j].includes(o.i)))
        throw new Error('전이보·상부 기둥 연결 확인 · '+o.o.id);
      o.holds.push('하부 전이보 집중하중·접합부 확인');
    }
    if (o.kind==='beam' && o.edges.some(e=>e.rigid)) {
      const first=o.edges.find(e=>!e.rigid),last=o.edges.findLast(e=>!e.rigid);
      if (!first) throw new Error('보 전 구간 강역 · '+o.o.id);
      for (const key of ['early','section']) {
        const initial=o.edges[0][key],end=o.edges.at(-1)[key];
        if (first!==o.edges[0]) first[key].release.push(...initial.release.filter(k=>k<6));
        if (last!==o.edges.at(-1)) last[key].release.push(...end.release.filter(k=>k>=6));
      }
    }
  }
  // A centred two-pile cap cannot resist a couple about its pile line
  // by axial forces. Release that rotation in the *global* solution.
  for (const f of g.piles.caps) {
    const col=items.get(f.columnId),s=f.spec;
    if (!col || s.piles.length!==2 || !s.column || g.lineBase!=='axial-piles') continue;
    for (const [axis,dof] of [['x',4],['y',3]]) if (s.piles.every(p=>p[axis]===s.column[axis])) {
      const n=active[col.i];
      n.fixed=[true,true,true,true,true,true];
      n.fixed[dof]=false;
      col.holds.push('일렬 말뚝 축반력 기준 기초 회전 허용 · 횡강성 확인');
    }
  }
  const seen=new Set(), floating=[];
  for (let first=0;first<active.length;first++) {
    if (seen.has(first)) continue;
    const region=new Set([first]);
    for (const i of region) {seen.add(i);for (const j of adj[i]) region.add(j);}
    if (![...region].some(i=>active[i].fixed)) {
      const ids=[...new Set(edges.filter(e=>region.has(e.i)).map(e=>e.owner))];
      floating.push(ids);
    }
  }
  if (floating.length) throw Object.assign(new Error('미지지 골조 · '+floating.flat().slice(0,15).join(' ')),{floating});
  const gaps=levelGaps(active,edges,items);
  return {nodes:active,edges,items,issues,catalog,links,arms,wallTies,gaps,bearings};
}
