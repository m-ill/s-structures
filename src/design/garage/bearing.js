import {buildGrid} from './grid.js';
import {loadGrid,verifyLoads} from './loads.js';
import {solveAssembly} from './sequence.js';
import {foundationResults} from './foundations.js';

// Disconnect the wall head from adjoining members only. Keep wall weight,
// the vertical piers, the wall's own collectors and both frame load cases.
// The detached case may explicitly exclude direct slab bearing as well.
export function releaseWallHead(m,wall,mode,slabBearing=true) {
  const item=m.items.get(wall);
  if(item?.kind!=='wall'||!['gaps','all'].includes(mode)) throw Error('분리할 벽체 및 조건 확인');
  const strips=item.edges.filter(e=>e.kind==='wall');
  const upper=m.nodes[strips[0].j].level;
  const gaps=new Set(m.gaps.filter(g=>g.level===upper).map(g=>g.node));
  const others=new Set(m.edges.filter(e=>e.owner!==wall).flatMap(e=>[e.i,e.j]));
  const map=new Map();
  for(const e of strips){
    const j=e.j,n=m.nodes[j];
    if(mode==='gaps'&&!gaps.has(n.id)||!others.has(j))continue;
    if (!map.has(j)) {
      if(n.fixed) throw Error('외부 지지점의 강제 분리 금지');
      map.set(j,m.nodes.length);
      m.nodes.push({...n,id:n.id+'·'+wall,loads:{}});
    }
    e.j=map.get(j);
  }
  if(!map.size) throw Error('분리할 상부 공통 절점 없음');
  for(const e of item.edges)if(e.kind==='collector'&&e.level===upper) {
    e.i=map.get(e.i)??e.i;
    e.j=map.get(e.j)??e.j;
    if(!slabBearing)e.noBearing=true;
  }
  return [...map.keys()].map(i=>m.nodes[i].id);
}
function extract(f,monitor) {
  const r=f.rows.find(q=>q.id===monitor.foundation);
  if(!r)throw Error('비교할 기초 확인');
  const at=r.sourceActions.filter(x=>x.sourceId===monitor.member);
  const summary=t=>t?.passes?.at(-1)?.rows[0]?.peaksByCombo?.strength;
  const caps=f.rows.filter(x=>Number.isFinite(x.cases.service.max));
  return {located:at.length,from:at.length?at.reduce((v,x)=>v+x.N,0):null,N:r.cases.service.N,
    low:r.cases.service.min,high:r.cases.service.max,total:f.totals.allFixed,unmatched:f.unmatched.length,
    keys:caps.map(x=>[x.id,x.cases.service.max]),point:summary(r.plate),face:summary(r.spread)};
}

export function compareWallBearing(g,original) {
  const studies=[];
  for(const q of g.layout.wallStudies??[]) {
    const basis=extract(original.foundations,q);
    const {keys,...before}=basis,refs=new Map(keys);
    const out={...q,before,results:[],designTransferAllowed:false};
    studies.push(out);
    for(const m of q.modes) {
      const row={mode:m.mode,slabBearing:m.slabBearing!==false};
      out.results.push(row);
      const mesh=buildGrid(g);
      try{
        row.nodes=releaseWallHead(mesh,q.wall,row.mode,row.slabBearing);
        loadGrid(g,mesh);
        const frame=solveAssembly(g,mesh);
        verifyLoads(mesh,frame);
        const f=foundationResults(g,mesh,frame);
        const {keys:peaks,...after}=extract(f,q);
        const diff=peaks.filter(([id])=>refs.has(id)).map(([id,x])=>({id,from:refs.get(id),to:x,delta:x-refs.get(id)}));
        diff.sort((x,y)=>y.delta-x.delta);
        Object.assign(row,{after,increases:diff.filter(x=>x.delta>1e-5).slice(0,3),
          openArea:mesh.ledger.openArea,unseated:mesh.ledger.offsetArea,
          totalChange:after.total-before.total,loadDrift:mesh.ledger.total.E-original.ledger.total.E,
          residual:Math.max(...frame.diagnostics.flatMap(d=>d.cases.map(s=>s.rel)))});
      }catch(e){
        row.error=String(e.message).slice(0,120);
      }
    }
  }
  return studies;
}
