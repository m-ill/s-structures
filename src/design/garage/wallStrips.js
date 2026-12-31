import {buildGrid,bearingAt} from './grid.js';
import {project} from './strips.js';
import {loadGrid,verifyLoads} from './loads.js';
import {solveAssembly} from './sequence.js';
import {foundationResults} from './foundations.js';

const need=(x,why)=>{if(!x)throw Error(why);};
const finite=Number.isFinite;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const pt=p=>Array.isArray(p)&&p.length===2&&p.every(finite);
const one=(rows,id)=>{
  const a=(rows??[]).filter(x=>x.id===id);
  need(a.length===1,'연결띠와 기초·벽체 식별자 확인');
  return a[0];
};

// A concave footprint can contain both ends and miss the middle.
// Split at all boundary crossings, including collinear edge endpoints.
function contained(polygon,a,b){
  const v=sub(b,a),cuts=[0,1];
  for(const [i,p] of polygon.entries()){
    const edge=sub(polygon[(i+1)%polygon.length],p),d=cross(v,edge);
    const w=sub(p,a);
    if(Math.abs(d)<1e-10){
      const x=project(a,b,p);
      if(x.d<1e-5)cuts.push(x.t);
      continue;
    }
    const t=cross(w,edge)/d,u=cross(w,v)/d;
    if(t>0&&t<1&&u>=-1e-9&&u<=1+1e-9)cuts.push(t);
  }
  const inPlan=t=>bearingAt({level:0,polygon},0,[a[0]+t*v[0],a[1]+t*v[1]],null,1e-5)>0;
  return cuts.sort((x,y)=>x-y).every((t,i)=>inPlan(t)&&(!i||inPlan((t+cuts[i-1])/2)));
}

// The wall width must also fit the connected footprint. Segment ends
// are cut normal to the axis. This check cannot establish embedment.
function coversWall(poly,a,b,t){
  const [x,y]=sub(b,a),h=t/(2*Math.hypot(x,y));
  const offset=(p,s)=>[p[0]-y*h*s,p[1]+x*h*s];
  const corners=[offset(a,1),offset(b,1),offset(b,-1),offset(a,-1)];
  return contained(poly,a,b)&&corners.every((p,i)=>contained(poly,p,corners[(i+1)%4]));
}

// Only existing piers may gain restraints. No new pile, footing weight,
// wall length or collector load may be inferred from an annotation.
export function extendStrip(g,q){
  const {piles:p}=g,level=g.layout.levels[0],f=one(p.walls,q.strip);
  const c=one(p.continuity,q.connected);
  need(g.wallBase==='mapped'&&f.level===level.id&&!c.hold&&c.ids.includes(f.id)&&
    Array.isArray(c.polygon)&&c.polygon.length>=3&&c.polygon.length<=3000&&c.polygon.every(pt),
    '기초층 직접지지·연결판 범위 확인');
  need(Array.isArray(q.segments)&&q.segments.length>0&&q.segments.length<=8,'벽체 추가 지지 구간 수 확인');
  const wallSegments=[...f.wallSegments??[]],wallIds=new Set(f.wallIds??[]);
  for(const {wall:id,a,b} of q.segments){
    const w=one(level.walls,id);
    need(!w.fixedBase&&pt(a)&&pt(b)&&Math.hypot(...sub(a,b))>(g.snapMm??8),'기존 고정·구간 좌표 확인');
    const x=project(w.a,w.b,a),y=project(w.a,w.b,b);
    need(x.d<1e-4&&y.d<1e-4&&coversWall(c.polygon,a,b,w.t),'벽체 축선 또는 연결판 밖의 지지 구간');
    const [lo,hi]=[x.t,y.t].sort((i,j)=>i-j);
    const adjacent=[...p.walls,...p.mats,...p.towerInterfaces??[]]
      .filter(x=>x!==f&&x.level===level.id).flatMap(x=>x.wallSegments??[]);
    for(const z of [...wallSegments,...adjacent].filter(z=>z.id===id)){
      const i=project(w.a,w.b,z.a).t,j=project(w.a,w.b,z.b).t;
      need(Math.min(Math.max(i,j),hi)<=Math.max(Math.min(i,j),lo)+1e-9,'벽체 직접지지 구간 중복');
    }
    wallSegments.push({id,a,b});
    wallIds.add(id);
  }
  const copy={...f,wallSegments,wallIds:[...wallIds]};
  return {...g,piles:{...p,walls:p.walls.map(v=>v===f?copy:v)}};
}

function summary(f,q) {
  const group=one(f.continuity,q.connected),{totals:t}=f;
  need(group.variants.length,'연결판 두께 확인');
  const groups=group.ids.map(id=>{
    const r=one(f.rows,id),s=r.cases.service;
    return {id,N:s.N??null,max:s.max??null,min:s.min??null,count:r.count,calculated:s.piles.length};
  });
  const plates=group.variants.map(v=>{
    const fine=v.plate?.passes?.at(-1)?.rows;
    if(fine)need(fine.length===1,'세분 탄성판 강성 조합 확인');
    const pass=fine?.[0]?.combos.service;
    return {depth:v.depth,limit:v.limit??null,weight:v.weight??null,rigid:v.max??null,
      rigidMin:v.min??null,ratio:fine?.[0]?.ratio??null,fine:pass?.max??null,low:pass?.min??null,residual:pass?.residual??null};
  });
  const total=t.allFixed,held=t.all-t.calculated;
  return {total,held,groups,plates};
}

// Rebuild the complete frame and all load stages. Keep the independent
// ledger and alternate connected footprint strictly separate.
export function stripStudies(g,base,progress=()=>{}){
  return (g.wallStripStudies??[]).map(q=>{
    progress('analysis');
    const model=extendStrip(g,q),mesh=buildGrid(model);
    loadGrid(model,mesh);
    const frame=solveAssembly(model,mesh);
    verifyLoads(mesh,frame);
    progress('foundations');
    const f=foundationResults(model,mesh,frame),before=summary(base.foundations,q),after=summary(f,q);
    const tol=g.snapMm??8;
    const addrs=a=>new Map(a.flatMap(r=>r.sourceActions.map(t=>[t.id,r.id])));
    const was=addrs(base.foundations.rows),now=addrs(f.rows);
    const added=one(f.rows,q.strip).sourceActions.filter(x=>!was.has(x.id));
    const on=(x,s)=>s.wall===x.sourceId&&project(s.a,s.b,[x.x,x.y]).d<=tol;
    need(q.segments.every(s=>added.some(x=>on(x,s)))&&added.every(x=>q.segments.some(s=>on(x,s)))&&
      now.size===was.size+added.length&&[...was].every(([id,group])=>now.get(id)===group),'추가 구간의 독립 지지 절점과 공점 귀속 확인');
    const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x.id===b[i].id&&x.to===b[i].to);
    need(same(f.unmatched,base.foundations.unmatched)&&same(f.tower,base.foundations.tower)&&
      Math.abs(after.total-before.total)<1e-6*Math.max(1,Math.abs(before.total))&&
      Object.entries(base.ledger.total).every(([k,x])=>Math.abs(x-mesh.ledger.total[k])<1e-7*Math.max(1,Math.abs(x))),
      '벽체 지지 변경 시 하중·기초 연결 차이 확인');
    return {id:q.id,source:q.source,strip:q.strip,connected:q.connected,adopted:false,
      before,after,added:added.map(({id,sourceId,x,y,N})=>({id,sourceId,x,y,N})),
      elements:mesh.edges.length,residual:Math.max(...frame.diagnostics.flatMap(d=>d.cases.map(c=>c.rel)))};
  });
}
