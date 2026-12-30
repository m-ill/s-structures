import {layoutLimits} from './sectionDetail.js';
import {dimensions} from './sectionLayout.js';
import {kdsCompressionReinforcement} from '../rc/kdsDetailing.js';
import {candidates,withLayout} from './layout.js';
import {compareCost,quantities,total} from './score.js';

// Only necessary predicates shared with detailRows may exclude a cage here.
// Never infer P-M capacity or strain compliance from area, cost or aspect ratio.
export function columnDetailFailure(s,g) {
  if(g.reason)return null;
  const a=layoutLimits(s,g,true);
  if(a.minGap>a.gap||a.minTieGap>a.tieGap||s.aggregate>a.formLimit)return 'clearance';
  if(g.dt<a.minTie||s.spacing+2*s.tolerance>a.maxSpacing)return 'ties';
  if(a.bendSpan>Math.min(s.b,s.h)||g.requiredInset>g.inset)return 'bend';
  const p=kdsCompressionReinforcement({grossArea:s.b*s.h/1e6,steelArea:g.area/1e6,
    barCount:g.count,lapRequired:s.lapRequired!==false});
  return p.status==='NG'?'reinforcement':null;
}

export function columnPool(env,initial,group,stats) {
  const pool=[],seeds=group.members.map(i=>initial.specs[i]);
  for(const change of candidates(group,seeds[0])) {
    const order=++stats.total;
    let invalid=false,reject;
    const parts=[];
    for(const seed of seeds) {
      const candidate=withLayout(seed,change),geometry=dimensions(candidate);
      reject=columnDetailFailure(candidate,geometry);
      if(reject)break;
      const q=geometry.quantity;
      if(!(q?.steelKg>0&&q.concreteM3>0)){invalid=true;break;}
      parts.push(quantities(candidate,q));
    }
    if(reject){stats.rejected++;stats.details[reject]++;continue;}
    if(invalid){stats.unavailable++;continue;}
    pool.push({change,order,cost:env.price(total(parts))});
  }
  return pool.sort((a,b)=>compareCost(a.cost,b.cost)||a.order-b.order);
}
