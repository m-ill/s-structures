import {studyFrame} from './rc35Models.js';
import {trial37,require37 as need} from './rc37Model.js';
import {runScope37} from './rc37Scope.js';

// Intersect two *different* models only after proving their individual
// records converge. Keep small changes of sign as boundary-sensitive.
const {abs,max,min}=Math;
function sameKey(a,b){
 return a.combo===b.combo&&a.member===b.member&&a.offset===b.offset&&a.method===b.method;
}
function closeness(a,b){
 need(sameKey(a,b),'PAIR_MISMATCH');
 const overlap=[];
 for(const v of a.zones)for(const t of b.zones){
  if(v.axis!==t.axis)continue;
  overlap.push({axis:t.axis,mm:1000*(min(t.end,v.end)-max(t.start,v.start))});
 }
 return overlap.sort((x,y)=>y.mm-x.mm)[0]??null;
}
function difference(a,b){
 let edgeMm=0,excessKNm=0;
 for(const [i,r] of a.entries()){
  const t=b[i];
  need(sameKey(r,t)&&r.zones.length===t.zones.length,'MESH_SCOPE');
  for(const [k,y] of r.zones.entries()){
   const z=t.zones[k];
   need(z.axis===y.axis&&z.zero===y.zero&&min(z.end,y.end)>max(z.start,y.start),'MESH_INTERVAL');
   edgeMm=max(edgeMm,abs(z.start-y.start)*1000,abs(z.end-y.end)*1000);
   excessKNm=max(excessKNm,abs(z.amount-y.amount));
  }
 }
 return {edgeMm,excessKNm};
}
export function mesh37(pair){
 const tests=[4,8,16].map(n=>{
  const records=n===8?[pair.original,pair.proposed]:
   [studyFrame('R35'),trial37()].map(m=>runScope37(m,{divisions:n,extended:false}));
  need(records.every((r,i)=>r.divisions===n&&r.source===[pair.original,pair.proposed][i].source),'DIVISIONS');
  const [a,b]=records.map(r=>r.direct.ledger);
  return {n,a,b,groups:records.map(r=>{
   const v=r.direct.basic;
   return {pairs:v.over,intervals:v.intervals,containZero:v.containZero,finiteWitnesses:v.finiteWitnesses};
  }),signed:a.map((t,i)=>closeness(t,b[i]))};
 });
 const sensitive=[];
 let common=0,disjoint=0;
 for(const [i,row] of tests[1].a.entries()){
  if(!row.over)continue;
  const signed=tests.map(t=>t.signed[i]);
  if(signed.every(v=>v&&v.mm>0))common++;
  else if(signed.every(v=>!v||v.mm<=0))disjoint++;
  else sensitive.push({combo:row.combo,member:row.member,signed});
 }
 const steps=tests.map(({n,groups,signed},i)=>({
  n,groups,overlapping:signed.filter(t=>t&&t.mm>0).length,
  change:i===0?null:['a','b'].map(k=>difference(tests[i-1][k],tests[i][k]))}));
 return {steps,common,disjoint,sensitive,models:['R35','J37'],method:'direct',loadCombinations:18};
}
