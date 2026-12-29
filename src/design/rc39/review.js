import {frameScope,compareScope37,blocked37} from '../rc31/rc37Scope.js';
import {trial38,C38} from '../rc31/rc38Model.js';
import {frameHash} from '../rc31/analysis.js';
import {trial39,C39,dims39,detail39,need} from './model.js';
import {strength39} from './strength.js';
import {ledger39} from './ledger.js';
import {cageCheck39} from './cage.js';
import {foundation39,serviceFoundation39} from './foundation.js';
import {anchorAudit39} from './anchorAudit.js';
import {columnDevelopment39} from './development.js';

const methods=['direct','sway'];
const key=r=>[r.member,r.combo,r.offset].join('/');
function store(){
 const sets={direct:new Map(),sway:new Map()};
 function observe({rows,isBase,method}){
  for(const r of rows){
   const tag=key(r),record={member:r.member,combo:r.combo,offset:r.offset,base:isBase,
    zones:r.zones,clear:r.clear,over:r.over,vector:r.vector};
   need(!sets[method].has(tag),'KEY');
   sets[method].set(tag,record);
  }
 }
 return {sets,observe};
}

function compare(a,b,count){
 const types=()=>({removed:0,added:0,kept:0,clearBoth:0,overlap:0,relocated:0});
 const all=types(),basic=compareScope37(a.result.ledger,b.result.ledger);
 const rows=[];
 need(a.map.size===count&&b.map.size===count,'ALL_COUNT');
 for(const [id,y]of b.map){
  const x=a.map.get(id);
  need(x&&x.base===y.base,'BINDING');
  const type=x.over?(y.over?'kept':'removed'):y.over?'added':'clearBoth';
  all[type]++;
  const overlap=x.zones.some(z=>y.zones.some(v=>z.axis===v.axis&&Math.min(v.end,z.end)>Math.max(v.start,z.start)));
  if(type==='kept')all[overlap?'overlap':'relocated']++;
  rows.push({...y,type,overlap,before:x.zones});
 }
 need(all.kept+all.removed===a.result.all.over&&all.kept+all.added===b.result.all.over&&
  basic.kept+basic.removed===a.result.basic.over&&basic.kept+basic.added===b.result.basic.over,'BALANCE');
 const changed=rows.filter(r=>r.base&&(r.type==='added'||r.type==='removed')).map(r=>({id:key(r),type:r.type}));
 const select=({basic,all})=>({basic,all});
 const {rows:correspondence,...base}=basic;
 for(const r of rows.filter(t=>t.base)){
  const decision=r.type==='kept'?(r.overlap?'overlap':'relocated'):r.type;
  need(correspondence.some(t=>t.key===key(r)&&t.type===decision),'BASIC_MATCH');
 }
 return {summary:{before:select(a.result),after:select(b.result),change:{basic:base,all,changed}},rows};
}

export function detailAudit39(model,native){
 need(native.sourceHash===C39&&frameHash(model)===C39,'SCHEDULE_SOURCE');
 const cage=cageCheck39({hX:dims39.map(v=>v[1]),hY:dims39.map(v=>v[3])});
 const anchors=anchorAudit39(model,native,detail39),mat=foundation39(model,native);
 const columns=columnDevelopment39(model,cage,mat);
 const service=serviceFoundation39(model,mat);
 need(cage.panels.length===18&&cage.geometry.credit.perAxis===4&&
  anchors.sourceHash===C39&&anchors.counts.beamEnds===420&&mat.sourceHash===C39&&columns.count===96,'SCHEDULE');
 return {cage,anchors,columns,mat,service};
}

export function review39({progress=()=>{},full=true,divisions=8}={}){
 need(typeof full==='boolean'&&(!full||divisions===8),'REVIEW_MODE');
 const model=trial39(),previous=trial38();
 const old=store(),current=store(),ledger=ledger39(model);
 const before=frameScope(previous,C38,{divisions,observe:old.observe,progress:(i,n)=>progress('RC38',i,n)});
 const strength=full?strength39(model):null;
 const after=frameScope(model,C39,{divisions,follow:before,observe:input=>{
  current.observe(input);ledger.observe(input);strength?.observe(input);
 },progress:(i,n)=>progress('RC39',i,n)});
 const native=ledger.finish(after);
 const comparison={},rows={};
 for(const m of methods){
  const out=compare({map:old.sets[m],result:before[m]},{map:current.sets[m],result:after[m]},3900);
  comparison[m]=out.summary;rows[m]=out.rows;
 }
 progress('DETAIL',0,1);
 const result={schema:'rc39-review-v1',reference:C38,source:C39,divisions,full,comparison,
  lengths:after.lengths,priorLengths:before.lengths,dimensions:dims39,requirements:detail39,
  strength:strength?.finish()??null,detail:full?detailAudit39(model,native):null,
  status:'NG',groundVerified:false,fieldVerified:false,kdsRatioRuling:false,depthRuling:false,...blocked37};
 need(frameHash(previous)===C38&&frameHash(model)===C39,'CHANGED');
 progress('DETAIL',1,1);
 return {result,model,native,rows};
}
