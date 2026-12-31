import {buildGrid} from './grid.js';
import {loadGrid,verifyLoads} from './loads.js';
import {solveAssembly} from './sequence.js';
import {beamActions} from './actions.js';
import {foundationResults} from './foundations.js';

const terms=['negativeKNm','positiveKNm','shearKN'];
const pick=r=>Object.fromEntries(terms.map(k=>[k,r[k]]));
const envelope=(rows,side)=>Object.fromEntries(terms.map(k=>[k,
  rows.reduce((a,b)=>a[side][k]>=b[side][k]?a:b).id]));
const difference=(id,from,to)=>Number.isFinite(from)&&Number.isFinite(to)?{id,from,to,delta:to-from}:null;
const extremes=a=>a.filter(x=>x&&Math.abs(x.delta)>1e-6)
  .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,5);
const fail=msg=>{throw Error(msg);};

// All selected spans are released in one separate load history. Only the
// local strong-axis bending restraint of the completed member is changed.
// Neither a printed load nor a measured displacement enters this model.
export function pinnedStudy(g,v,spans){
  const config=g.pinnedStudy;
  if(!config)return;
  const info={adopted:false,designTransferAllowed:false,status:'NOT_CHECKED',rows:[],groups:[],holds:[],
    source:config.source,revision:v.id};
  const list=spans.filter(s=>config.studies.includes(s.id));
  try {
    if(!list.length||list.length!==config.studies.length||list.some(s=>
      !s.memberIds?.length||s.excluded?.action||s.excluded?.section||s.material!=='PC'))fail('경간·하중구역별 적용 부재 확인');
    const members=list.flatMap(r=>r.memberIds);
    const set=new Set(members);
    if(set.size!==members.length)fail('동일 보 중복 지정');
    const model=structuredClone(g);
    let changed=0;
    for(const l of model.layout.levels) for(const b of l.beams){
      if(!set.has(b.id))continue;
      const s=list.find(x=>x.memberIds.includes(b.id));
      if(b.pinned||b.material!=='PC'||b.calc!==s.detail||l.id!==s.level||
        g.precast.beams.find(r=>r.id===s.detail)?.simple)fail('완성 단계 강접 보의 형식·경계 확인 · '+b.id);
      b.pinned=true;
      changed++;
    }
    if(changed!==set.size)fail('대상 보 위치 확인');
    const m=buildGrid(model);
    loadGrid(model,m);
    for(const [key,q] of Object.entries(v.ledger.total)) {
      if(!Number.isFinite(m.ledger.total[key])||Math.abs(m.ledger.total[key]-q)>1e-7)fail('대안 가력 범위 변경');
    }
    const F=solveAssembly(model,m);
    verifyLoads(m,F);
    const original=new Map(v.members.map(r=>[r.id,r]));
    const rows=[],adjacent={positiveKNm:[],negativeKNm:[],shearKN:[]};
    for(const [id,item] of m.items)if(item.kind==='beam'){
      const a=original.get(id),b=beamActions(m,item,F,item.ref);
      if(!a?.actions)fail('원안 보 누락 · '+id);
      if(!set.has(id)){
        for(const k of terms)adjacent[k].push(difference(id,a.actions[k],b[k]));
        continue;
      }
      const pins=item.edges.filter(e=>!e.rigid).flatMap(e=>e.section.release??[]);
      if(pins.length!==2||!pins.includes(5)||!pins.includes(11))fail('양단 해제 위치 확인 · '+id);
      if(!terms.every(k=>[b[k],a.actions[k]].every(Number.isFinite)))fail('부재력 확인 · '+id);
      rows.push({id,detail:a.detail,spanM:b.spanM,clearM:b.clearM,before:pick(a.actions),after:pick(b),
        stations:b.stations.map(s=>({name:s.name,...pick(s),pos:s.pos,shear:s.shear})),
        reactions:b.reactions.map(r=>r.strength),totals:b.totals,patches:item.edges.length===1?item.edges[0].patches:undefined});
    }
    if(rows.length!==changed)fail('모델 보 수량 확인');
    // Use the rigid-body, concurrent service reactions only. There is no
    // re-design, elastic mat alternative or re-ranking of candidates here.
    const f=foundationResults({...model,matAnalysis:undefined},m,F);
    const ref=new Map(v.foundations.rows.map(r=>[r.id,r.cases.service]));
    const piles=[],missing=[];
    for(const r of f.rows){
      const before=ref.get(r.id)?.max,after=r.cases.service.max;
      const result=difference(r.id,before,after);
      if(result)piles.push(result);else missing.push(r.id);
    }
    const groups=list.map(s=>{
      const current=rows.filter(r=>s.memberIds.includes(r.id));
      return {id:s.id,detail:s.detail,count:current.length,before:envelope(current,'before'),after:envelope(current,'after')};
    });
    for(const key of terms)adjacent[key]=extremes(adjacent[key]);
    const residual=Math.max(...F.diagnostics.flatMap(d=>d.cases.map(z=>z.rel)));
    if(!Number.isFinite(residual))fail('대안 해석 잔차 확인');
    Object.assign(info,{rows,groups,adjacent,piles:extremes(piles),compared:piles.length,missing,
      residual,status:'REVIEW'});
    info.holds.push('강축 단부 회전 자유 가정 · 동바리·후타설·단부 정착 및 이음 확인 전. 설계 판정과 보완안에 미반영');
  } catch(e){
    info.holds.push(String(e.message).slice(0,180));
  }
  return info;
}
