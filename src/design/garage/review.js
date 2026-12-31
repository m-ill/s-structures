import { checkGarageWall, checkGarageWallSegment, garageWallLoads } from './wall.js';
import { combinations } from './loads.js';
import { linearCombination } from './frame.js';
import { pours } from './sequence.js';
import { summarize } from './members.js';

// Keep the out-of-plane reference strips separate from simultaneous vertical
// pier actions. A sorting envelope has neither a common P,M,V tuple nor the
// station map required to apply its extrema to the reconstructed frame.
export function reviewWalls(g,mesh,F) {
  const index=new Map(g.walls.segments.map(s=>[s.id,s])),refs=new Map(g.walls.references.map(q=>[q.id,q]));
  const rows=[];
  for (const item of mesh.items.values()) {
    if (item.kind!=='wall') continue;
    const {o,level}=item, {id,mark,t,a,b}=o, segment={...index.get(id),id,mark,t,a,b,level};
    const schedule=Object.hasOwn(g.walls.schedule,mark)?g.walls.schedule[mark]:null;
    const detail=checkGarageWallSegment(segment,schedule);
    const checks=[...detail.checks],holds=[...item.holds,...detail.holds,...(segment.flags??[])];
    const strips=item.edges.filter(e=>e.kind==='wall');
    const cases=['service','strength','dead'].map(id=>({id,frame:F,factors:combinations[id]}));
    cases.push(...pours(F,strips[0]?.step).map(s=>({...s,factors:combinations.erection})));
    const actions=cases.map(({id:combo,frame,factors})=>{
      const v=strips.map(e=>linearCombination(factors,k=>frame.results[k].ends[e.index])[0]);
      return {combo,compressionKN:v.reduce((s,x)=>s+x,0),minKN:Math.min(...v),maxKN:Math.max(...v)};
    });
    const lateral=[],sources=[];
    for (const key of segment.caseIds??[]) {
      const q=refs.get(key);
      if (!q || q.mark!==mark || (q.level && q.level!==level)) {
        holds.push('벽체 계산서 위치 확인 · '+key);
        continue;
      }
      sources.push({id:key,page:q.page,kind:q.kind});
      if (q.kind==='sorting') continue;
      const stories=q.stories.filter(s=>s.level===level);
      if (!stories.length || !schedule) {holds.push('토압 산정 구간·일람 확인');continue;}
      const {resultant,centroid,baseMoment,combination,holds:notes}=garageWallLoads(segment,q);
      lateral.push({key,resultant,centroid,baseMoment,combination});
      const r=checkGarageWall({...q,stories,schedule,printed:null},{level,thickness:t});
      for (const c of r.checks) if (!detail.checks.some(d=>c.id===d.id)) checks.push({...c,source:key,page:q.page});
      holds.push(...notes,...r.holds);
    }
    holds.push('수직 띠요소 축력 · 면내 횡력 및 토압과의 동시작용 검토');
    if (lateral.length) holds.push('토압은 원표 구간·경계력 기준 별도 검산');
    if (!detail.checks.length) checks.push({id:'geometry',status:'NOT_CHECKED',label:'일람 배근 확인'});
    rows.push({id,mark,level,kind:'wall',material:'RC',length:Math.hypot(b[0]-a[0],b[1]-a[1])/1000,
      width:t,detail:schedule?.mark,page:schedule?.page,footings:[...mesh.links.get(id)??[]],
      strips:strips.length,sources,lateral,actions,...summarize(checks,holds)});
  }
  return rows;
}
