// Keep concurrent signed values. C1 reactions include the fraction of
// dead load applied directly to each fixed node, exactly once.
import {frameHash} from '../rc31/analysis.js';
import {studyCases} from '../rc31/rc35Models.js';
import {need} from './model.js';

export function ledger39(model){
 const sourceHash=frameHash(model);
 const remaining=new Set(studyCases(model,true).flatMap(c=>
  ['direct','sway'].map(k=>k+'|'+c.comboId+'|'+Math.round(c.offset*100))));
 need(remaining.size===200,'STATES');
 const cases={},intervals={direct:[],sway:[]};
 const weights=new Map(model.loads.filter(l=>l.case==='D'&&l.node?.startsWith('N0')).map(l=>[l.node,l.P]));
 need(weights.size===6,'WEIGHTS');
 function actions(forces,dead){
  const ends={},supports={};
  for(const [id,v]of forces){
   ends[id]=[v[4],-v[10],-v[5],v[11]];
   if(id.startsWith('C1')){
    const node=model.members.find(t=>t.id===id).n1;
    supports[node]=[v[1],v[2],v[0]+dead*weights.get(node),v[4],v[5],v[3]];
   }
  }
  need(Object.keys(ends).length===39,'ENDS');
  need(Object.keys(supports).length===6,'SUPPORTS');
  return {ends,supports};
 }
 function observe({source,c,method,rows,state,a}){
  const id=c.comboId+'|'+Math.round(c.offset*100),D=c.combo.factors.D;
  const item=cases[id]??={first:actions(a.first.end,D)};
  need(source===sourceHash&&remaining.delete(method+'|'+id)&&!item[method],'CASE');
  item[method]=actions(state.end,D);
  for(const r of rows){
   const ord={My:0,Mz:0};
   for(const t of r.zones){
    const region=t.end<=r.lo?'i':t.start>=r.hi?'j':
     (t.start<r.lo?'i+':'')+'span'+(t.end>r.hi?'+j':'');
    intervals[method].push(['C39',id,r.member,t.axis,++ord[t.axis],t.start,t.end,region]);
   }
  }
 }
 function finish(result){
  need(!remaining.size&&Object.keys(cases).length===100&&sourceHash===frameHash(model),'COVERAGE');
  for(const k of Object.keys(intervals))need(intervals[k].length===result[k].all.intervals,'INTERVALS');
  return {sourceHash,cases,...intervals};
 }
 return {observe,finish};
}
