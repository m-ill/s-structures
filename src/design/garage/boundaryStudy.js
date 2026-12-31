import {reviewElasticMat} from './elasticMat.js';
import {matMesh} from './matMesh.js';
import {checkPileMat} from './pile.js';
import {areaProps,project} from './strips.js';

const sum=(a,fn)=>a.reduce((s,x)=>s+fn(x),0);
const need=(ok,message)=>{if(!ok)throw new Error(message);};
const text=x=>typeof x==='string'&&x.trim().length>0;
const pair=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<1e7);
const close=(x,y)=>Math.abs(x-y)<1e-7*Math.max(1,Math.abs(y));
const named=(list,limit)=>Array.isArray(list)&&list.length<=limit&&list.every(q=>text(q?.id))&&
  new Set(list.map(q=>q.id)).size===list.length;
function one(list,id){
  const hits=Array.isArray(list)?list.filter(v=>v?.id===id):null;
  need(text(id)&&hits?.length===1,'자료 식별자·중복 확인');
  return hits[0];
}

// Inspect the actual subdivision before allocating matrices or factoring.
// A short return in an otherwise large outline can force tiny elements.
function preflight(g,polygon,checked){
  if(checked.has(polygon))return;
  const {h=.92,fine=.56}=g.matAnalysis??{};
  need(Number.isFinite(h)&&Number.isFinite(fine)&&fine>=.1&&fine<h&&h<=10,'비교 매트 격자 간격 확인');
  const span=[0,1].map(i=>{
    const a=polygon.map(p=>p[i]);
    return (Math.max(...a)-Math.min(...a))/1000;
  });
  need(span.every(x=>x>0&&x/fine<=300)&&span[0]*span[1]/fine**2<=6000,'비교 매트 격자 범위 초과');
  for(const size of [h,fine]){
    const mesh=matMesh({polygon},size);
    need(mesh.cells.length<=3000&&mesh.nodes.length<=3500,'비교 매트 요소·절점 수 초과');
  }
  checked.add(polygon);
}

function pressure(g,key){
  const z=one(g.zones,key);
  need(z.depth===0&&z.wet===0&&[z.finish,z.soil,z.live].every(n=>Number.isFinite(n)&&n>=0),
    '기초 상면 D+L 조건 및 판 자중 중복 확인');
  return z.finish+z.soil+z.live;
}

// Direct loads are copied from the solved foundation, never from the plot.
// A whole-surface scenario replaces ALL patches. A local scenario replaces
// one named patch on its unchanged footprint. Neither updates the ledger.
function surfaces(g,row,option,shape){
  const original=row.direct;
  need(Array.isArray(original)&&original.every(a=>a.uniform&&a.area>0&&
    Number.isFinite(a.q?.D)&&Number.isFinite(a.q.L)),'직접 면하중 및 자중 구분 확인');
  need(!(option.zone&&option.replace),'전면·부분 면하중 중복 금지');
  const {area,X,Y}=shape;
  if(option.zone)return [{uniform:true,area,zone:option.zone,x:1000*X/area,y:1000*Y/area,
    N:area*pressure(g,option.zone),Mx:0,My:0}];
  const replacement=option.replace&&one(original,option.replace.id);
  return original.map(a=>{
    need(a.region||close(a.area,area)&&close(a.x,1000*X/area)&&close(a.y,1000*Y/area),
      '원래 면하중 외곽 미확인');
    const change=a===replacement;
    const zone=change?option.replace.zone:a.zone;
    const N=change?a.area*pressure(g,zone):a.q.D+a.q.L;
    return {...a,zone,N,Mx:0,My:0};
  });
}

function trial(g,row,mat,plan,study,option,checked){
  const {sourceActions:frame,cases}=row;
  need(text(option.source)&&text(option.label)&&text(option.id),'비교 가정 및 출처 확인');
  const outline=option.outline&&one(study.outlines,option.outline);
  const boundary=option.boundary&&one(study.boundaries,option.boundary);
  const polygon=outline?outline.polygon:mat.polygon;
  need(!mat.holes?.length&&(!outline||text(outline.source))&&Array.isArray(polygon)&&
    polygon.length>=3&&polygon.length<300&&polygon.every(pair),
    '비교 외곽과 출처 확인');
  preflight(g,polygon,checked);
  const shape=areaProps({polygon}),direct=surfaces(g,row,option,shape);
  need(frame?.length&&new Set(frame.map(a=>a.id)).size===frame.length,'골조 전달력 누락·중복 확인');
  const frameN=sum(frame,a=>a.N),originalDirect=sum(row.direct,a=>a.q.D+a.q.L);
  need(close(frameN+originalDirect,cases.service.input?.N)&&
    close(frameN+originalDirect+cases.service.selfWeight,cases.service.N),'기준 사용하중 장부 확인');
  const kBase=mat.axialStiffnessKNm??row.plate?.k0,ratio=option.ratio??1;
  need(Number.isFinite(kBase)&&kBase>0&&Number.isFinite(ratio)&&ratio>0,'기준 지점강성 및 비교 배율 확인');
  const k=kBase*ratio;
  const markers=plan.piles.map(({x,y})=>({x,y})),edge=[];
  if(boundary){
    need(text(boundary.source)&&Array.isArray(boundary.points)&&boundary.points.length>0&&
      boundary.points.length<=128&&boundary.points.length+markers.length<=256,'경계점 수 및 출처 확인');
    for(const p of boundary.points){
      need(pair(p)&&polygon.some((a,i)=>project(a,polygon[(i+1)%polygon.length],p).d<1e-4),
        '외곽선 밖의 추가 경계점');
      need([...markers,...edge].every(q=>Math.hypot(q.x-p[0],q.y-p[1])>1e-4),'중복 경계점');
      edge.push({x:p[0],y:p[1]});
    }
  }
  const basis={...mat,polygon,piles:markers,axialStiffnessKNm:k},actions=[...frame,...direct];
  const service=checkPileMat(basis,{purpose:'service',selfWeightFactor:1,actions});
  need(service.piles.length===markers.length&&service.plan&&close(service.plan.area/1e6,shape.area),
    '비교 지점·면적·입력 평형 확인');
  const {x,y}=service.plan;
  service.input={Mx:sum(actions,a=>a.Mx-a.N*(a.y-y)/1000),My:sum(actions,a=>a.My+a.N*(a.x-x)/1000)};
  // Edge points supply hypothetical reactions only. Do not give them PHC
  // bearing checks or add their reactions to the physical support totals.
  const plate=reviewElasticMat({...basis,piles:markers.concat(edge)},{service:actions},{service},
    {...g.matAnalysis,faces:undefined,ratios:[1]});
  const fine=plate.passes?.at(-1)?.rows[0];
  need(fine,plate.holds.at(-1));
  const reactions=fine.combos.service.reactions;
  const positions=markers.map(({x,y},i)=>{
    const printed=plan.piles[i].reference?.printed,computed=reactions[i];
    const ref=plan.piles[i].reference;
    need(ref?.page===study.page&&ref.combination==='D+L'&&Number.isFinite(printed),'비교 위치·조합 확인');
    return {x,y,printed,computed,delta:computed-printed};
  });
  const relative=positions.filter(p=>p.printed!==0).map(p=>Math.abs(p.delta/p.printed)).sort((a,b)=>a-b);
  const n=relative.length;
  const edgeReactions=edge.map((p,i)=>({...p,computed:reactions[markers.length+i]}));
  const edgeN=sum(edgeReactions,p=>p.computed),pileN=sum(positions,p=>p.computed);
  need(close(pileN+edgeN,service.N),'비교 지점 수직력 평형 확인');
  const holds=['미채택 D+L 감도 · 실제 설계와 하중 합산 제외'];
  if (edge.length) holds.push('추가 탄성 경계점 · 실제 말뚝 수량 및 지지력 제외');
  if (outline) holds.push('외곽 변경 · 인접 구조 중첩 및 실제 경계 별도 확인');
  if (fine.unseated) holds.push('음의 반력 · 접촉 이탈 검토 필요');
  return {points:markers.length,edgePoints:edge.length,area:shape.area,originalArea:areaProps(mat).area,
    k,kBase,ratio,frameN,weight:service.selfWeight,originalDirect,directN:sum(direct,a=>a.N),
    total:service.N,edgeN,pileN,observedN:sum(positions,p=>p.printed),
    meanAbs:sum(positions,p=>Math.abs(p.delta))/markers.length,relativeCount:n,
    medianRelative:n?(relative[(n-1)>>1]+relative[n>>1])/2:null,
    positions,edgeReactions,equilibrium:fine.error,meshChange:plate.change,
    boundarySource:boundary?.source,outlineSource:outline?.source,holds};
}

// Observation-only replay of service forces at the registered support
// coordinates. A scenario cannot provide frame loads or replace a design.
export function boundaryStudy(g,v){
  const studies=g?.boundaryStudies??[],flags={status:'NOT_CHECKED',designTransferAllowed:false};
  if(!named(studies,8)||sum(studies,s=>Array.isArray(s.variants)?s.variants.length:0)>48)
    return [{...flags,variants:[],holds:['경계 대조 목록·전체 시나리오 수·중복 식별자 확인']}];
  return studies.map(s=>{
    const {id,page,source}=s,checked=new Set();
    if(!named(s.variants,24)||!s.variants.length||!named(s.boundaries??[],24)||!named(s.outlines??[],24))
      return {id,page,source,...flags,variants:[],holds:['경계 대조 시나리오·외곽·경계 목록 및 중복 식별자 확인']};
    const variants=s.variants.map(o=>{
      const result={id:o.id,label:o.label,source:o.source,...flags};
      try{
        need(text(source)&&Number.isInteger(page),'원표의 쪽 및 출처 확인');
        const row=one(v.foundations.rows,id),mat=one(g.piles.mats,id),plan=one(g.piles.supportPlans,id);
        need(plan.servicePage===page&&Array.isArray(plan.piles)&&plan.piles.length>0&&plan.piles.length<=256&&
          plan.piles.every(p=>pair([p?.x,p?.y])),'대조용 지점 수 및 배치 확인');
        Object.assign(result,trial(g,row,mat,plan,s,o,checked));
      }catch(e){result.holds=[e.message];}
      return result;
    });
    return {id,page,source,...flags,variants};
  });
}
