// Fixed three-storey studies. Preserve both baselines, including each
// original axis and the positions that do not overlap the revised zones.
import {stableHash} from '../../core/stableHash.js';
import {studyFrame} from './rc35Models.js';
import {trial37} from './rc37Model.js';
import {blocked37,compareScope37,frameScope,runScope37} from './rc37Scope.js';
import {C38,trial38,need38 as need} from './rc38Model.js';
import {base38} from './rc38Base.js';
import {joints38} from './rc38Joints.js';
import {strength38} from './rc38Strength.js';

export const schedule38='b2236ba2448f96fcee8ad460af5aaf34c6486c883b7137aa3d7eb28f6e148aef';
export const methods38=Object.freeze(['direct','sway']);
export const pair38=r=>[r.member,r.combo,r.offset].join('/');
const both=fn=>Object.fromEntries(methods38.map(k=>[k,fn(k)]));
export function detail38(book=trial38()){
 const joints=joints38(book),base=base38(book);
 need(joints.schedule===schedule38&&joints.panels.every(t=>t.aggregate.status==='OK')&&
  !joints.topologicalCredit&&!base.groundVerified,'DETAIL');
 return {joints,base};
}
function status(a,b){
 if(a.over&&b.over)return a.zones.some(p=>b.zones.some(q=>p.axis===q.axis&&
  Math.min(p.end,q.end)>Math.max(p.start,q.start)))?'overlap':'relocated';
 return a.over?'removed':b.over?'added':'clearBoth';
}
function count(rows){
 const out={overlap:0,relocated:0,clearBoth:0,removed:0,added:0};
 for(const r of rows)out[r.change]++;
 return out;
}
const brief=study=>({source:study.source,...both(k=>({basic:study[k].basic,all:study[k].all}))});
export function scope38({book=trial38(),strength=false,progress=()=>{}}={}){
 const old=both(()=>new Map()),rows=both(()=>[]),st=strength?strength38(book):null;
 const progressAt=base=>(i,n,id)=>progress(base+i,218,id);
 const r35=runScope37(studyFrame('R35'),{extended:false,progress:progressAt(0)});
 const j37=runScope37(trial37(),{progress:progressAt(18),observe({method,rows}){
  for(const r of rows)old[method].set(pair38(r),r);
 }});
 const c38=frameScope(book,C38,{progress:progressAt(118),observe(step){
  if(st)st.observe(step);
  const {method,isBase}=step;
  for(const r of step.rows){
   const key=pair38(r),prev=old[method].get(key);
   need(prev&&prev.role===r.role&&prev.length===r.length&&prev.method===r.method,'PAIR_'+key);
   rows[method].push({...r,key,isBase,change:status(prev,r),previous:prev});
   old[method].delete(key);
  }
 }});
 const changes=both(k=>{
  const from=compareScope37(r35[k].ledger,c38[k].ledger);
  const base=compareScope37(j37[k].ledger,c38[k].ledger);
  const all=rows[k],basic=all.filter(r=>r.isBase),current=c38[k].all;
  need(!old[k].size&&all.length===3900&&basic.length===702&&current.pairs===3900&&
   current.finiteWitnesses===current.containZero&&current.containZero===current.intervals&&
   current.endOver===0&&current.faceOver===0&&current.over5===0,'TRACE_'+k);
  const byKey=new Map(base.rows.map(r=>[r.key,r.type]));
  need(basic.every(r=>byKey.get(r.key)===r.change),'BASE_KEYS');
  return {basic:count(basic),all:count(all),fromR35:Object.fromEntries(Object.entries(from).filter(([k])=>k!=='rows')),
   removed:basic.filter(r=>r.change==='removed').map(pair38),
   identity:stableHash([from.rows,all.map(r=>[r.key,r.change,r.zones.map(z=>z.axis)])])};
 });
 need(r35.direct.basic.over===692&&j37.direct.basic.over===692&&c38.direct.basic.over===690&&
  changes.direct.basic.added===0&&changes.direct.basic.removed===2&&c38.sway.basic.over===432,'HISTORY');
 return {schema:'rc38-scope-v1',prior:brief(r35),baseline:brief(j37),trial:brief(c38),changes,
  lengths:c38.lengths,foundation:c38.foundation,rows,strength:st?.finish()??null,...blocked37};
}
