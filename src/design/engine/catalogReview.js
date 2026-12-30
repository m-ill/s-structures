// A screen using the previous forces can overlook both a lighter member
// and a heavier section needing a different cage. Check the bounded product
// of explicitly specified alternatives at their own stiffness and weight.
import {requireInput} from './input.js';
import {candidates,withLayout,sectionChanged,sameLayout} from './layout.js';
import {compareDesign} from './score.js';
import {solve} from './state.js';
import {analyzeFrame} from './frame.js';
import {neighborhood} from './neighborhood.js';

function* product(pools,k=0,items=[]) {
  if(k===pools.length){yield items.slice();return;}
  for(const item of pools[k]) {
    items[k]=item;
    yield* product(pools,k+1,items);
  }
}

// Buckets contain only layout descriptors. At most one new frame (plus
// the incumbent) needs to be retained as the next geometry is streamed.
function buckets(group,first) {
  const rows=new Map();
  for(const item of candidates(group,first)) {
    const key=first.material==='steel'?item.sectionId:item.b+'x'+item.h;
    if(!rows.has(key))rows.set(key,[]);
    rows.get(key).push(item);
  }
  return [...rows.values()];
}

const feasible=r=>!r.evaluation.failures.size&&!r.evaluation.limits.size&&
  !r.snapshot.excluded.length&&r.snapshot.rows.every(x=>x.status==='OK'&&!x.incomplete);
const reuse=(r,specs)=>specs.every((s,i)=>!sectionChanged(s,r.specs[i]))?r.frame:null;

export function scanCatalog(env,initial,pass,notify) {
  const {settings,base}=env;
  if(!env.native||settings.mode==='evaluate'||settings.deflectionLimit===null||base.excluded.length||
    !base.summary.combinations.some(c=>c.comboType==='service'))return pass;
  let groups=env.groups.filter(g=>!g.fixed);
  if(!groups.length||groups.length>16)return pass;
  const explicit=groups.every(g=>{
    const kind=g.properties.material==='steel'?'steel':g.properties.kind;
    const specified=k=>Object.hasOwn(g.locks,k)||env.catalog[kind]?.[k];
    return g.keys.every(k=>specified(k)||g.perimeter&&['top','bottom'].includes(k)&&(specified('top')||specified('bottom')));
  });
  const count=list=>list.reduce((n,g)=>n*g.count,1);
  const shapes=list=>list.reduce((n,g)=>n*(g.properties.material==='steel'?g.catalog.sectionId.length:
    g.catalog.b.length*g.catalog.h.length),1);
  const size=count(groups);
  const cap=Math.min(base.summary.method==='direct'?8:24,Math.floor(256/base.summary.combinations.length));
  const trials=Math.min(settings.maxTrials,Math.floor(2000000/base.summary.stationCount));
  if(!size||!settings.refineNearby&&(!explicit||size>settings.maxTrials))return pass;
  const nearby=settings.refineNearby&&(size>trials||shapes(groups)>cap);
  if(nearby)groups=neighborhood(groups,pass.current.specs,trials,cap);
  const total=count(groups),geometries=shapes(groups);
  const report={total,geometries,scope:nearby?'nearby':'all',
    ...(nearby?{domain:groups.map(g=>({group:g.name,catalog:g.catalog}))}:{}),groups:groups.map(g=>g.name),previousStop:pass.stop,
    checked:0,feasible:0,ng:0,unchecked:0,errors:0,solves:0,failedAnalyses:0,replaced:false,
    enumerated:false,conclusive:false};
  // A small catalog can still imply hundreds of dense or second-order
  // solutions. Preserve the iterative result, and expose this boundary.
  if(env.model.nodes.length>120||geometries>cap||total>trials)
    return {...pass,stop:'CATALOG_BUDGET',catalogReview:report};
  const pools=groups.map(g=>buckets(g,initial.specs[g.members[0]]));
  const start=env.solves;
  let best=pass.current,index=0;
  for(const layoutPools of product(pools)) {
    let frame;
    notify({phase:'recheck',iteration:pass.history.length,groups:groups.length,geometry:++index,geometries});
    const apply=layout=>{
      const specs=initial.specs.slice();
      groups.forEach((g,k)=>{
        for(const i of g.members)specs[i]=withLayout(initial.specs[i],layout[k]);
      });
      return specs;
    };
    const first=apply(layoutPools.map(pool=>pool[0]));
    // The analysis uses gross stiffness. Only reuse actions when *every*
    // geometry is identical. A failed geometry is never retried per cage.
    frame=reuse(initial,first)??reuse(pass.current,first);
    if(!frame) {
      try {
        frame=analyzeFrame(env.model,first,env.analysis);
        env.solves++;
      } catch(e) {
        if(!e.code?.startsWith('FRAME_'))throw e;
        report.failedAnalyses++;
        report.errors+=layoutPools.reduce((n,pool)=>n*pool.length,1);
        report.firstError??=e.code;
        continue;
      }
    }
    for(const layout of product(layoutPools)) {
      let r;
      try {
        // Recompute member checks including locked neighbours, project
        // constraints and every service combination for each layout.
        r=solve(env,apply(layout),frame);
      } catch(e) {
        if(e.code!=='DESIGN_QUANTITY_UNKNOWN')throw e;
        report.errors++;
        report.firstError??=e.code;
        continue;
      }
      report.checked++;
      if(!feasible(r)) {
        if(r.snapshot.summary.ng)report.ng++;else report.unchecked++;
        continue;
      }
      report.feasible++;
      if(compareDesign(best.evaluation,r.evaluation).accept)best=r;
    }
  }
  requireInput(index===geometries&&report.checked+report.errors===total,'DESIGN_CATALOG_COUNT_MISMATCH');
  report.enumerated=!report.errors;
  report.conclusive=report.enumerated&&!report.unchecked&&!groups.some(g=>g.hintsBeforeLimit);
  report.solves=env.solves-start;
  report.replaced=best.specs.some((s,i)=>!sameLayout(s,pass.current.specs[i]));
  if(report.replaced) {
    report.previousObjective=pass.current.snapshot.summary.objective;
    report.previousNg=pass.current.snapshot.summary.ng;
    report.previousUnchecked=pass.current.snapshot.summary.unchecked;
  }
  const stop=report.errors?'CATALOG_PARTIAL':nearby?'CATALOG_NEARBY':report.unchecked?'CATALOG_INCONCLUSIVE':
    report.feasible?'CATALOG_COMPLETE':'CATALOG_UNRESOLVED';
  return {...pass,current:best,stop,catalogReview:report};
}
