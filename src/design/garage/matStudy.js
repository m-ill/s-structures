import {reviewElasticMat} from './elasticMat.js';
import {comparePileFields} from './pileGround.js';

const sum=(items,fn)=>items.reduce((a,q,i)=>a+fn(q,i),0);

// Isolate the effect of a support layout. Retain the original frame loads,
// pile spring scale, element formulation and reference design. A boundary
// reaction in a plot is never counted as a physical pile. No printed force
// is imposed on the elastic model.
export function studySupportPlan(f,model,actions,basePlate,options,makeCase,sources) {
  if (!model) return;
  const refs=sources?.find(r=>r.id===f.id&&r.servicePage===model.servicePage);
  const out={servicePage:model.servicePage,date:model.date,angle:model.recoveryAngle??0,
    count:model.piles.length,markers:model.markers??model.piles.length,current:f.piles.length,
    boundary:model.boundary?.length??0,originalOutline:!!model.polygon,rows:[],holds:[...model.issues??[]],
    status:'NOT_CHECKED',designTransferAllowed:false};
  const k=f.axialStiffnessKNm??basePlate?.k0;
  if (!(k>0)) {out.holds.push('공통 지점 강성 기준 누락');return out;}
  out.k=k;
  const active={service:actions.service,strength:actions.strength};
  const passes=[['markers',model.piles]];
  if(out.boundary) passes.push(['edge',[...model.piles,...model.boundary]]);
  for(const [key,piles] of passes){
    const plan={...f,piles,axialStiffnessKNm:k,polygon:model.polygon??f.polygon};
    // The boundary is a set of elastic points, not an extra group of
    // cylindrical piles. Get only the external resultant and self weight
    // from the marker group, for both boundary conditions.
    const forceBasis={...plan,piles:model.piles};
    const cases=Object.fromEntries(Object.entries(active).map(([id,a])=>[id,makeCase(forceBasis,id,a)]));
    const row={key,count:piles.length};
    out.rows.push(row);
    if (!Object.values(cases).every(x=>Number.isFinite(x.N)&&Number.isFinite(x.factoredWeight)&&x.input)) {
      row.error='지점 배치와 힘의 평형 확인';continue;
    }
    const plate=reviewElasticMat(plan,active,cases,{...options,h:model.mesh?.h??options.h,fine:model.mesh?.fine??options.fine,
      recoveryAngle:out.angle,faces:undefined,ratios:[1]});
    const fine=plate.passes?.at(-1)?.rows[0];
    if(!fine){row.error=plate.holds.at(-1);continue;}
    const R=fine.combos.service.reactions;
    const observed=piles.flatMap((p,i)=>{
      const r=p.reference;
      if (r?.page!==out.servicePage||r.combination!=='D+L'||!Number.isFinite(r.printed))return [];
      return [{i,x:p.x,y:p.y,boundary:i>=out.count,printed:r.printed,computed:R[i],delta:R[i]-r.printed}];
    });
    const strengths=refs?comparePileFields(plan,plate,[{...refs,parallel:true}]):null;
    Object.assign(row,{actions:observed,fields:strengths?.rows??[],errorRatio:fine.error,
      total:sum(R,x=>x),reference:observed.length===piles.length?sum(observed,x=>x.printed):null,
      max:fine.max,min:fine.min,movement:plate.change,spacing:plate.passes.map(p=>p.h),area:plate.area,cells:plate.passes[1].cells,
      boundaryReaction:sum(R,(x,i)=>i>=out.count?x:0),
      meanAbs:observed.length?sum(observed,x=>Math.abs(x.delta))/observed.length:null});
  }
  if (out.rows.every(r=>!r.error))out.status='REVIEW';
  return out;
}
