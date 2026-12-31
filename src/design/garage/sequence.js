import {solveFrame} from './frame.js';
import {combinations} from './loads.js';

const add=(u,v)=>u.map((x,i)=>x+v[i]);
const peak=(u)=>u.reduce((a,v,i)=>i%6===2?Math.max(a,Math.abs(v)):a,0);
const pick=(q,keys)=>Object.fromEntries(keys.filter(k=>q?.[k]).map(k=>[k,q[k]]));

// Activate floors bottom up. At each pour the newly placed beams use their
// erection properties. Previously cast beams have composite stiffness. Carry
// forward locked-in dead actions, remove the previous working load, and do
// not let a future storey shore a lower floor. D and L follow completion.
function viewOf(mesh,level,keys) {
  const early=Number.isFinite(level);
  const edges=mesh.edges.filter(e=>e.step<=level);
  const used=new Set(edges.flatMap(e=>[e.i,e.j])),map=new Map();
  const nodes=[];
  for (const [i,n] of mesh.nodes.entries()) if (used.has(i)) {
    map.set(i,nodes.length);
    nodes.push({...n,loads:early&&n.step!==level?{}:pick(n.loads,keys)});
  }
  const work=edges.map(e=>({...e,i:map.get(e.i),j:map.get(e.j),
    early:e.step===level?e.early:undefined,
    patches:early&&e.step!==level?[]:e.patches.map(p=>({...p,q:pick(p.q,keys)}))}));
  const slice={nodes,edges:work,stages:{[early?'early':'section']:keys}};
  return {slice,map};
}
function expand(mesh,{slice,map},v,prev) {
  const place=(key)=>{
    const data=prev?prev[key].slice():new Float64Array(mesh.nodes.length*6);
    for (const [old,i] of map) for(let j=0;j<6;j++) data[6*old+j]+=v[key][6*i+j];
    return data;
  };
  const u=place('u'),reactions=place('reactions'),ends=prev?prev.ends.slice():Array(mesh.edges.length);
  for (const [i,e] of slice.edges.entries()) ends[e.index]=ends[e.index]?add(ends[e.index],v.ends[i]):v.ends[i];
  const info={...v.info,maxNodalUzMm:peak(u)*1000};
  if (prev) {
    for (const key of ['applied','support','gap']) info[key]=add(prev.info[key],v.info[key]);
    info.rel=Math.max(prev.info.rel,v.info.rel);
  }
  return {key:v.key,u,reactions,ends,info};
}

export function solveAssembly(g,mesh,observe) {
  if (g.sequence!=='floor') {
    const r=solveFrame(mesh);
    observe?.('single',mesh,r);
    return r;
  }
  if (g.continuous) throw new Error('시공 단계와 일괄 합성 설정 중복');
  const levels=g.layout.levels.map(l=>l.id);
  for (const n of mesh.nodes) n.step=levels.indexOf(n.level);
  for (const e of mesh.edges) {
    const owner=mesh.items.get(e.owner);
    e.step=e.kind==='collector'?levels.indexOf(owner.level)+1:Math.max(mesh.nodes[e.i].step,mesh.nodes[e.j].step);
    if (e.kind==='column'&&owner.o.erectWith) {
      // A through column is lifted as one piece. Only its self-weight and
      // stiffness are introduced early. Future floor loads remain inactive.
      const lower=mesh.items.get(owner.o.erectWith);
      if (!lower || lower.kind!=='column'||lower.j!==e.i||lower.o.erectWith||
          !(lower.o.material==='PC'&&owner.o.material==='PC')||lower.o.b!==owner.o.b||lower.o.h!==owner.o.h||
          lower.o.x!==owner.o.x||lower.o.y!==owner.o.y) throw new Error('일체 제작 기둥의 연속성 확인 · '+e.id);
      e.step=mesh.nodes[e.i].step;
      owner.holds.push('일체 제작 중 상부 미지지 구간의 가새·양중 안정 확인');
    }
  }
  const diagnostics=[],results={},history=[];
  for (const step of [...levels.keys(),Infinity]) {
    const early=Number.isFinite(step), keys=early?['E','W']:['D','L'];
    // A through column can already exist when an otherwise empty floor
    // receives nodal construction loads. Its pour still has to be solved.
    if (early&&!mesh.edges.some(e=>e.step===step)&&
        !mesh.nodes.some(n=>n.step===step&&keys.some(k=>n.loads?.[k]?.some(x=>x!==0)))) continue;
    const part=viewOf(mesh,step,keys),level=levels[step]??'complete';
    const solved=solveFrame(part.slice);
    observe?.(level,part.slice,solved);
    diagnostics.push({...solved.diagnostics[0],level});
    for (const k of keys) results[k]=expand(mesh,part,solved.results[k],results[k]);
    if (early) {
      const W=expand(mesh,part,solved.results.W);
      history.push({step,level,results:{E:results.E,W}});
    }
  }
  return {results,diagnostics,history};
}

// Construction checks are simultaneous cases. Only the floor being placed
// has W in its distributed loading. Older members still receive the induced
// end forces due to that live load via the connected structure.
export function pours(F,from=0) {
  if (!F.history) return [{id:'erection',frame:F,patch:combinations.erection}];
  // Use the global pour ID even for a beam first present on a later floor.
  // Otherwise its own first lift and the first foundation reaction get the same ID.
  return F.history.filter(s=>s.step>=from).map(s=>({id:s===F.history[0]?'erection':'erection-'+s.level,
    level:s.level,frame:s,patch:s.step===from?combinations.erection:{E:1.2}}));
}
