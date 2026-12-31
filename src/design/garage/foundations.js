import {capLayerStudy} from './capLayer.js';
import {foundationColumns} from './restraint.js';
import {studySupportPlan} from './matStudy.js';
import { loadFootprints } from './contact.js';
import {comparePileFields,roomIntensity} from './pileGround.js';
import { reviewPileAnchorage,reviewPileMatBars } from './pileMatBars.js';
import {reviewElasticMat} from './elasticMat.js';
import {pours} from './sequence.js';
import {areaProps} from './strips.js';
import {bearingAt} from './grid.js';
import {linearCombination} from './frame.js';
import {combinations} from './loads.js';
import {checkPileGroup,checkPileMat,comparePileReactions} from './pile.js';

const centroid=f=>[f.centerX??f.x,f.centerY??f.y];
function outline(f) {
  if (!f.spec) return f.polygon;
  const [x,y]=centroid(f), a=f.spec.width/2,b=f.spec.length/2;
  return [[x-a,y-b],[x+a,y-b],[x+a,y+b],[x-a,y+b]];
}
function asGroup(f) {
  if (f.spec?.column || !f.spec) return f;
  const [x,y]=centroid(f);
  return {...f,...f.spec,polygon:outline(f),piles:f.spec.piles.map(p=>({...p,x:x+p.x,y:y+p.y})),spec:null};
}
function combine(actions,x,y) {
  return actions.reduce((a,r)=>({
    N:a.N+r.N,Mx:a.Mx+r.Mx-r.N*(r.y-y)/1000,My:a.My+r.My+r.N*(r.x-x)/1000,
    Fx:a.Fx+r.Fx,Fy:a.Fy+r.Fy,Mz:a.Mz+r.Mz+((r.x-x)*r.Fy-(r.y-y)*r.Fx)/1000
  }),{N:0,Mx:0,My:0,Fx:0,Fy:0,Mz:0});
}
function applied(mesh,F,index,values,id) {
  const n=mesh.nodes[index];
  const r=linearCombination(values,key=>F.results[key].reactions.subarray(index*6,index*6+6));
  return {id:n.id,sourceId:id,x:n.x*1000,y:n.y*1000,N:r[2],Mx:-r[3],My:-r[4],Fx:-r[0],Fy:-r[1],Mz:-r[5]};
}
function groupResult(f,key,actions) {
  const factors=combinations[key]??combinations.erection, purpose=key==='service'?'service':'strength';
  const loads={purpose,selfWeightFactor:factors.E};
  const [x,y]=f.spec?centroid(f):[0,0];
  const origin=f.spec?[x+f.spec.column.x,y+f.spec.column.y]:[x,y];
  const resultant=combine(actions,...origin);
  const out=f.spec?checkPileGroup(f.spec,actions.length?{...resultant,...loads}:null):
    checkPileMat(f,{...loads,actions});
  if (actions.length) out.input=f.spec?resultant:{...combine(actions,out.plan?.x??0,out.plan?.y??0)};
  if (!actions.length) out.holds.push('상부 지지점과 미연결');
  return out;
}

function alternateCases(row,source,actions) {
  const alt=[];
  if (!source) return alt;
  for (const key of ['spec','alternateSpec']) {
    if (!source[key]) continue;
    const f=key==='spec'?source:{...source,spec:source[key],centerX:source.alternateCenterX,centerY:source.alternateCenterY};
    // The resultant at the column axis must not move with the cap.
    const at=r=>[r.centerX+r.spec.column.x,r.centerY+r.spec.column.y];
    if (!at(row).every((v,i)=>Math.abs(v-at(f)[i])<.5)) throw new Error('변경 도면 기둥 위치 불일치 · '+row.id);
    const cases=Object.fromEntries(Object.entries(actions).map(([id,loads])=>[id,groupResult(f,id,loads)]));
    alt.push({id:f.spec.id,mark:f.mark,source:source.source,issues:source.issues,count:f.spec.piles.length,
      diameter:f.spec.diameter,cases});
  }
  return alt;
}

export function foundationResults(g,mesh,F) {
  const {caps,mats,walls,towerInterfaces=[],revisions}=g.piles;
  const changes=new Map(revisions?.capChanges?.map(r=>[r.id,r]));
  const groups=[...caps,...mats,...walls].map(raw=>{
    const f=asGroup(raw);
    const holds=[];
    if(raw.spec&&!raw.spec.column){
      holds.push('기둥 치수·위치 미확인 · 군말뚝 반력만 검토, 파일캡 적층·위험단면 미검토');
      if(raw.spec.layerNote)holds.push('최초 입력 기록 · '+raw.spec.layerNote);
    }
    return {f,poly:outline(f),sources:[],holds};
  });
  const byCol=new Map(),bound=new Map();
  for (const group of groups) {
    const {f}=group;
    for (const id of foundationColumns(f)) {
      if (byCol.has(id)) throw new Error('중복 기초 연결 · '+id);
      byCol.set(id,group);
    }
  }
  for (const e of mesh.edges) if (e.kind==='column'||e.kind==='wall') {
    if (!bound.has(e.i) || e.kind==='column') bound.set(e.i,e.owner);
  }
  const unmatched=[],tower=mesh.boundary.map(v=>({...v,Mx:0,My:0,Fx:0,Fy:0,Mz:0,
    N:Object.entries(combinations.service).reduce((sum,[k,m])=>sum+v.q[k]*m,0)}));
  for (const [index,n] of mesh.nodes.entries()) {
    if (!n.fixed) continue;
    const id=bound.get(index), x=n.x*1000,y=n.y*1000;
    const direct=byCol.get(id);
    const fit=f=>bearingAt(f,n.level,[x,y],id,g.snapMm);
    const spatial=groups.filter(w=>fit(w.f)>0),named=spatial.filter(w=>fit(w.f)===2);
    if (direct && !spatial.includes(direct)) throw new Error('기초·기둥 위치 불일치 · '+id);
    const group=direct || (named.length===1?named[0]:spatial.length===1?spatial[0]:null);
    const adjacent=towerInterfaces.filter(f=>fit(f));
    const target=adjacent.find(f=>f.columnIds?.includes(id))??(adjacent.length===1?adjacent[0]:null);
    // A foundation specifically assigned to this wall/column has priority
    // at a shared edge with an adjacent structure. Record the ambiguity.
    const owned=group&&(direct||named.includes(group))&&n.fixed===true;
    if (owned&&n.tower)group.holds.push('인접 구조와 경계 공점 · 명시된 기초에 반력 배정, 분담 확인');
    if ((n.tower&&!owned) || (!group && !spatial.length && target)) {
      const to=n.tower??target.id;
      tower.push({...applied(mesh,F,index,combinations.service,id),level:n.level,to});
      if (id) mesh.links.set(id,[...new Set([...(mesh.links.get(id)||[]),to])]);
      continue;
    }
    if (!group) {
      unmatched.push({...applied(mesh,F,index,combinations.service,id),level:n.level,
        cause:spatial.length?'지지 영역 중첩':'연결된 기초 없음'});
      continue;
    }
    if (spatial.length>1) group.holds.push('지지판 중첩 · 벽체 분할선에 배분, 강성분배 별도');
    if (!direct && group.f.spec) group.holds.push('주변 벽체 등 추가 하중의 전달 위치 확인');
    if (id) mesh.links.set(id,[...new Set([...(mesh.links.get(id)||[]),group.f.id])]);
    group.sources.push({id,index});
  }
  const totals={all:0,linked:0,calculated:0,allFixed:0,assigned:0,applied:0,selfWeight:0,reaction:0};
  const linked=new Map();
  const rows=groups.map(({f,sources,holds})=>{
    const count=(f.spec??f).piles.length;
    const cases={},byCombo={},direct=[...f.direct||[]];
    const patches=g.piles.ground?.rooms?.flatMap(r=>r.parts).filter(p=>p.support===f.id)??[];
    if (patches.length) {
      if (f.surface||f.spec) throw new Error('기초 부분 하중 구역 중복 · '+f.id);
      for (const p of patches) {
        const {area,X,Y}=areaProps(p),{dead:D,live:L}=roomIntensity(p,g.zones);
        if (![D,L].every(q=>Number.isFinite(q)&&q>=0))throw new Error('기초 추가 하중 구역 확인 '+p.id);
        direct.push({id:p.id,zone:p.loadZone??p.zone??p.id,uniform:true,region:p.polygon,area,
          x:X/area*1000,y:Y/area*1000,q:{D:area*D,L:area*L},reducedL:Math.min(L,p.liveLow??L)*area});
      }
      holds.push('실별 순면적·설비 중량과 설계 수위 확인');
    }
    if (f.surface) {
      const z=g.zones.find(a=>a.id===f.surface),{area,X,Y}=areaProps(f);
      if (!z || z.wet || z.depth) throw new Error('기초 상면 하중 · 판 자중 중복 확인 '+f.id);
      direct.push({zone:z.id,uniform:true,area,x:X/area*1000,y:Y/area*1000,q:{D:area*(z.finish+z.soil),L:area*z.live}});
      holds.push('기초 상면 사하중·활하중은 판 전체 투영면적 · 실제 재하 범위 확인');
    }
    const steps=['service','strength','dead'].map(id=>({id,frame:F})).concat(pours(F));
    for (const {id:key,frame} of steps) {
      const factors=combinations[key]??combinations.erection;
      const actions=sources.map(({id,index})=>applied(mesh,frame,index,factors,id));
      for (const input of direct) {
        const N=Object.entries(factors).reduce((v,[k,m])=>v+m*(input.q[k]??0),0);
        actions.push({...input,N,Fx:0,Fy:0,Mx:0,My:0,Mz:0});
      }
      byCombo[key]=actions;
      cases[key]=groupResult(f,key,actions);
    }
    const r=cases.service, comparisons=comparePileReactions(r,{combination:'D+L'});
    totals.all+=count;
    if (sources.length) totals.linked+=count;
    totals.calculated+=r.piles.length;
    if (r.piles.length) {
      totals.reaction+=r.piles.reduce((s,p)=>s+p.reaction,0);
      totals.applied+=r.input.N;
      totals.selfWeight+=r.selfWeight;
    }
    const sourceActions=sources.map(({id,index})=>applied(mesh,F,index,combinations.service,id));
    totals.assigned+=sourceActions.reduce((s,v)=>s+v.N,0);
    const status=Object.values(cases).some(c=>c.status==='NG')?'NG':'NOT_CHECKED';
    linked.set(f.id,{f,byCombo});
    const plate=g.matAnalysis&&mats.includes(f)?reviewElasticMat(f,byCombo,cases,g.matAnalysis):undefined;
    const spread=plate&&g.matAnalysis.contact?reviewElasticMat(f,byCombo,cases,
      {...g.matAnalysis,ratios:[1],faces:loadFootprints(mesh,sources)}):undefined;
    const study=plate?studySupportPlan(f,g.piles.supportPlans?.find(x=>x.id===f.id),
      byCombo,plate,g.matAnalysis,groupResult,g.piles.ground?.matFields):undefined;
    const fields=plate?comparePileFields(f,plate,g.piles.ground?.matFields):undefined;
    const layerStudy=capLayerStudy(f.spec,cases,(firstLayer,id)=>
      groupResult({...f,spec:{...f.spec,firstLayer}},id,byCombo[id]));
    if(layerStudy?.assumed)holds.push('최하단 철근 방향 미지정 · X 가정, Y 대조와 배근 상세 확인');
    if(layerStudy?.additional.length)holds.push('최하단 철근 방향 교체 시 추가 부족 · 반대 적층은 미채택');
    if(f.spec?.layerNote)holds.push('최초 입력 근거 · 적층 별도 확인 · '+f.spec.layerNote);
    const anchorage=reviewPileAnchorage(f);
    const upper=f.barBasis?.faces?.includes('top')?reviewPileAnchorage(f,{face:'top'}):undefined;
    const strips=!f.spec?reviewPileMatBars(f):undefined;
    const reduced=direct.some(d=>d.reducedL<d.q.L)?groupResult(f,'service',byCombo.service.map(a=>
      a.reducedL==null?a:{...a,N:a.N+a.reducedL-a.q.L})):undefined;
    const variants=alternateCases(f,changes.get(f.id),byCombo);
    return {id:f.id,mark:f.mark,level:f.level,kind:f.spec?'cap':'group',count,cases,status,sourceActions,direct,reduced,variants,plate,spread,fields,study,layerStudy,anchorage,upper,strips,
      holds:[...new Set([...holds,...Object.values(cases).flatMap(c=>c.holds)])],comparisons};
  });
  totals.tower=tower.reduce((s,r)=>s+r.N,0);
  totals.allFixed=totals.assigned+totals.tower+unmatched.reduce((s,r)=>s+r.N,0);
  const wanted=Object.entries(combinations.service).reduce((s,[k,v])=>s+v*mesh.ledger.total[k],0);
  if (!(Math.abs(totals.allFixed-wanted)<1e-6*Math.max(1,wanted) &&
      Math.abs(totals.reaction-totals.applied-totals.selfWeight)<1e-6*Math.max(1,totals.applied)))
    throw new Error('골조와 기초 반력 장부 불일치');
  return {rows,unmatched,tower,totals,continuity:continuityChecks(g,linked)};
}

// Alternate connected footprints are disjoint from the primary ledger.
// Assemble original simultaneous actions once, in global coordinates.
// Uniform depth is a stated *sensitivity*, never an as-built assumption.
function continuityChecks(g,linked) {
  return (g.piles.continuity||[]).map(q=>{
    const entries=q.ids.map(id=>linked.get(id));
    if (entries.some(x=>!x)||new Set(q.ids).size!==entries.length) throw new Error('합동 기초 식별자 확인 · '+q.id);
    const first=entries[0].f,level=first.level;
    const piles=entries.flatMap(({f})=>{
      if (f.level!==level) throw new Error('합동 기초 기준층 확인 · '+q.id);
      if (!f.spec) return f.piles.map(p=>({...p,from:f.id}));
      const [x,y]=centroid(f);
      return f.spec.piles.map(p=>({...p,x:x+p.x,y:y+p.y,from:f.id}));
    });
    const ids=new Set(piles.map(p=>[p.x,p.y].join('/')));
    if (ids.size!==piles.length) throw new Error('합동 기초 중복 말뚝 확인 · '+q.id);
    const holds=['단일 두께 판을 가정한 감도 비교 · 연결 단면·철근·정착 및 실제 강성 확인'];
    const row={id:q.id,level,ids:q.ids,count:piles.length,status:'NOT_CHECKED',variants:[],holds};
    if (q.hold) {holds.push('평면 중첩만 확인 · 연결 계산 제외');return row;}
    const actions=Object.fromEntries(Object.keys(entries[0].byCombo).map(k=>[k,entries.flatMap(({f,byCombo})=>
      byCombo[k].map(r=>r.uniform&&!r.region?{...r,region:f.polygon}:r))]));
    const mixed=entries.map(e=>e.f.spec??e.f);
    const unique=k=>[...new Set(mixed.map(v=>v[k]).filter(v=>v>0))];
    const uniform=k=>unique(k).length===1?unique(k)[0]:undefined;
    for (const depth of [...new Set(q.depths??unique('depth'))]) {
      const f={id:q.id,level,piles,polygon:q.polygon,depth,unitWeight:uniform('unitWeight'),fck:uniform('fck'),
        diameter:uniform('diameter'),allowCompression:uniform('allowCompression'),allowTension:0};
      const cases=Object.fromEntries(Object.entries(actions).map(([k,v])=>[k,groupResult(f,k,v)]));
      const plate=g.matAnalysis?reviewElasticMat(f,actions,cases,g.matAnalysis):null;
      const groups=q.ids.map(id=>{
        const ix=piles.flatMap((p,i)=>p.from===id?[i]:[]);
        const values=ix.map(i=>cases.service.piles[i]?.reaction).filter(Number.isFinite);
        const fine=plate?.passes?.at(-1).rows[0].combos.service.reactions;
        return {id,low:values.length?Math.min(...values):null,high:values.length?Math.max(...values):null,
          fine: fine?Math.max(...ix.map(i=>fine[i])):null};
      });
      row.variants.push({depth,status:cases.service.status,limit:f.allowCompression,
        min:cases.service.min,max:cases.service.max,weight:cases.service.selfWeight,groups,plate});
    }
    return row;
  });
}
