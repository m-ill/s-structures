import {compareDesign,total} from './score.js';
import {changedSpecs,planKey} from './search.js';

// A smaller frame may carry less dead load. Local strength on the previous
// forces can reject it even though the resized, redistributed frame passes.
// Keep the costly fallback bounded across the whole frame, not per member.
export function weightTrials(env,prior,candidates,seen,events,tryBatch) {
  if(!env.native||!candidates.length||prior.evaluation.failures.size||
    prior.snapshot.excluded.length||env.settings.deflectionLimit===null)return null;
  // All objectives use common, additive project weights for each layout.
  const byGain=o=>env.price(total(o.group.members.map(i=>prior.snapshot.rows[i].quantities)))[0]-
    o.evaluation.cost[0];
  const trials=candidates.map(opt=>({opt,gain:byGain(opt)})).sort((a,b)=>b.gain-a.gain);
  let best=null,record=null,n=0;
  for(const {opt} of trials) {
    if(n===2)break;
    if(seen.has(planKey(changedSpecs(prior.specs,[opt]))))continue;
    n++;
    const next=tryBatch(env,prior,[opt],seen,events);
    const row=events.at(-1);
    Object.assign(row,{phase:'weight',change:opt.change,
      localPeak:Math.max(...[...opt.evaluation.failures.values()].map(p=>p.ratio))});
    if(!next)continue;
    if(!(row.deltaKN<0)) {
      row.accept=false;row.reason='WEIGHT_NOT_REDUCED';continue;
    }
    // Both trials start from the same prior layout, including every locked
    // neighbour. Never carry a rejected candidate into the second trial.
    if(!best||compareDesign(best.evaluation,next.evaluation).accept) {
      if(record){record.accept=false;record.reason='BETTER_ALTERNATIVE';}
      best=next;record=row;
    }else{row.accept=false;row.reason='BETTER_ALTERNATIVE';}
  }
  return best;
}
