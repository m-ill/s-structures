import {stableHash} from '../../core/stableHash.js';
import {requireInput} from './input.js';
import {compareDesign,objective} from './score.js';
import {solve} from './state.js';
import {scanCatalog} from './catalogReview.js';
import {sweepColumns} from './columnSweep.js';

export const limited=(history,review,columns)=>review?review.scope==='nearby'||!review.enumerated:
  !!columns?.partial||columns?.previousStop==='ITERATION_LIMIT'||history.some(h=>h.search.some(x=>(!x.complete&&x.reason!=='LOCKED')||x.weightEligible>x.weightTried));

// Only the order/price of the search changes. Keep member grouping, baseline
// weights, input actions, service limits, locks and catalogs identical. Do not
// splice a row from one solution into another redistributed structure.
export function goalPaths(env,initial,iterate,notify) {
  const {settings}=env;
  const search=(path,start,progress)=>{
    const pass=iterate(path,start,progress);
    return scanCatalog(path,start,sweepColumns(path,start,pass,progress),progress);
  };
  if(!settings.compareGoals)return search(env,initial,notify);
  const objectives=new Set([settings.goal,'balanced','concrete','steel']);
  const trials=[];
  let winner=null,selected=null;
  for(const goal of objectives) {
    const options={...settings,goal};
    const path={...env,settings:options,price:objective(options,env.basis),solves:0,context:{}};
    const progress=p=>notify({...p,goal,path:trials.length+1,paths:objectives.size});
    progress({phase:'path'});
    const start=solve(path,initial.specs,env.base);
    const attempt=search(path,start,progress);
    // Rebuild from the untouched model, with the requested objective. The
    // search score is the only output that may differ under repricing.
    env.solves+=path.solves;
    env.context={};
    const fresh=solve(env,attempt.current.specs);
    const a=attempt.current.snapshot, b=fresh.snapshot;
    const copy={...a,summary:{...a.summary,objective:b.summary.objective}};
    requireInput(stableHash(copy)===stableHash(b),'DESIGN_REPLAY_MISMATCH');
    const eligible=env.native&&!fresh.evaluation.failures.size&&!b.excluded.length&&settings.deflectionLimit!==null;
    const better=!winner||eligible&&compareDesign(winner.current.evaluation,fresh.evaluation).accept;
    const item={goal,eligible,selected:false,summary:b.summary,stop:attempt.stop,
      truncated:limited(attempt.history,attempt.catalogReview,attempt.columnReview),solves:path.solves+1,
      ...(attempt.catalogReview?{catalogReview:attempt.catalogReview}:{}),searchScore:a.summary.objective,
      layoutHash:stableHash(fresh.specs),problems:b.problems.slice(0,8),problemCount:b.problems.length};
    trials.push(item);
    if(better) {
      winner={...attempt,current:fresh};
      selected=item;
    }
  }
  // With no complete alternative, retain the requested search including
  // its unresolved issues. Approval and copy checks remain separate.
  selected.selected=true;
  return {...winner,comparison:{requested:settings.goal,chosen:selected.goal,trials}};
}
