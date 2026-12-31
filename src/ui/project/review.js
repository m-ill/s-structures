import {garageRows} from '../../design/garage/summary.js';
import {garageOverview,garageLoads,garageEdits,garageList,garagePath,garageResults} from './garageUI.js';
import {download,printView} from '../design/print.js';
import {projectReport} from '../../report/danb/projectReport.js';
import {focusMember,focusFromRow} from '../../design/project/inspect.js';
import {selectedRevision} from '../../design/project/workflow.js';
import {projectReadout} from '../../design/project/inspect.js';
import {keyOf,requireProject as ensure} from '../../design/project/contract.js';
import {label,decisions} from '../../report/danb/projectLabels.js';
import {projectBook} from './files.js';
import {overview,loadResults,differences,journal,resultView,results,traceView} from './views.js';

export const save=(target,value,name)=>download(target,JSON.stringify(value),'application/json;charset=utf-8','S-Structures-'+name+'.json');

// The same immutable revision and path are used for inspection, preview,
// printing and the offline copy. A late frame load must never print an old run.
export function review(target,get,{fresh,status,problem}){
 const bookOf=data=>data.report??(data.report=projectReport(data.result,data));
 const printer=printView(target,get,bookOf);
 const display=get('display'),choice=get('choice');
 let entry,offset=0,page=0,notes={};
 function clear(){
  entry=null;
  notes={};
  printer.clear();
 }
 function context(){
  fresh();
  ensure(entry,'PROJECT_REVIEW_REQUIRED');
  return entry;
 }
 function choose(run,selection,book){
  const v=selectedRevision(run.result,selection);
  printer.clear();
  const saved=book?.projectReview;
  const match=saved?.digest===run.result.digest&&selection===saved.selection;
  entry={...run,selection,book,v,comment:notes[selection]??(match?saved.comment:''),
   focus:match&&saved.focus||focusMember(v,run.result.journal)};
  choice.replaceChildren();
  for(const [id,name] of [['base','원안'],['trial','변경안']]){
   const next=run.result[id];
   if(!next)continue;
   const o=target.document.createElement('option');
   o.value=id;o.textContent=name+' · NG '+next.summary.counts.NG+' · 미검토 '+next.summary.counts.NOT_CHECKED;
   choice.append(o);
  }
  choice.value=selection;
  status(label(decisions,run.result.decision)+' · '+(selection==='base'?'원안':'변경안')+
   ' 표시 중 · '+v.scope.combos+'개 조합 대조 완료 · 프로젝트 발행 보류',v.summary.counts.NG?'error':'done');
 }
 function rows(delta=0){
  const {v}=context();
  const r=(v.kind==='garage'?garageList:results)(v,get('filter').value,get('category').value,get('query').value,delta?offset+delta:0);
  offset=r.start;
  get('resultRows').innerHTML=r.html;
  display.querySelector('[data-action=prev]').disabled=!offset;
  display.querySelector('[data-action=more]').disabled=offset+40>=r.total;
 }
 function impacts(delta=0){
  const {result}=context();
  const r=differences(result,get('impact').value,delta?page+delta:0,get('step').value);
  page=r.start;
  get('differences').innerHTML=r.html;
  display.querySelector('[data-action=diffPrev]').disabled=!page;
  display.querySelector('[data-action=diffNext]').disabled=page+25>=r.total;
 }
 function memo(text){
  const current=context();
  notes[current.selection]=text;
  printer.clear();
  entry={...current,comment:text,report:null};
 }
 function show(key,index=0){
  const {request,result,selection,v,focus}=context();
  if(key==='paper')return output(key);
  if(v.kind==='garage')display.innerHTML=key==='loads'?garageLoads(request,v):key==='edits'?garageEdits(request,result,v):
   key==='results'?garageResults(result,v):key==='path'?garagePath(v,focus,request.garage,result.studies):garageOverview(request,v,index);
  else display.innerHTML=key==='loads'?loadResults(v):key==='edits'?journal(result):
   key==='results'?resultView(v):key==='path'?traceView(v,focus):overview(request,result,selection,index);
  if(key==='results')rows();
  if(key==='edits'){
   get('comment').value=entry.comment??'';
   if(get('differences'))impacts();
  }
 }
 function trace({row,go,id,value,impact}){
  const old=context(),{focus,v}=old;
  const next={...focus};
  if(v.kind==='garage'&&row!==undefined){
   const r=garageRows(v)[Number(row)];
   ensure(r,'PROJECT_CHECK_IN_REVISION');
   next.memberId=r.id;next.end='i';delete next.supportId;
  }else if(row!==undefined||impact!==undefined){
   const changed=impact!==undefined?old.result.trial.rows[Number(impact)]:null;
   const r=changed?(v===old.result.trial?changed:v.rows.find(a=>keyOf(a)===keyOf(changed))):v.rows[Number(row)];
   ensure(r,'PROJECT_CHECK_IN_REVISION');
   delete next.supportId;
   Object.assign(next,focusFromRow(v.model,r));
  }else if(go)next.comboId=go;
  else if(id==='combo')next.comboId=value;
  else if(id==='support')next.supportId=value;
  else{
   if(id==='member')next.memberId=value;
   if(id==='end')next.end=value;
   delete next.supportId;
  }
  printer.clear();
  entry={...old,focus:next,report:null};
 }
 async function output(action){
  const active=context();
  const {request,result,selection,book,v,focus,comment}=active;
  const file='project-'+selection+'-'+v.id.slice(0,10);
  const stillActive=()=>entry===active&&!get('paper').hidden;
  try{
   if(action==='copy')return save(target,projectBook(request,result,selection,{book,focus,comment}),file+'-book');
   if(action==='ledger')return save(target,{request,result,selection,focus,comment},file+'-review');
   status('도면과 검토 결과를 단비 계산서에 배치하고 있습니다.');
   const ready=await printer.open(active);
   if(!ready||!stillActive())return;
   fresh();
   status('단비 구조계산서 · '+ready.count+'쪽 · '+(selection==='base'?'원안':'변경안')+
    ' · '+focus.memberId+' / '+focus.comboId+' · 발행 보류');
   if(action==='print')ready.print();
   if(action==='html'){
    const html=await ready.asHtml();
    if(!stillActive())return;
    fresh();
    download(target,html,'text/html;charset=utf-8','S-Structures-'+file+'.html');
   }
  }catch(e){if(entry===active)problem(e);}
 }
 return {clear,choose,show,rows,impacts,memo,trace,output,annotations:()=>({focus:context().focus,comment:entry.comment}),dispose:()=>printer.dispose(),
  inspect(args){
   const {result,selection}=context();
   const info=projectReadout(result,selection,args);
   const report=bookOf(entry);
   info.report={sourceId:report.sourceId,pages:report.pages.length,index:structuredClone(report.index),
    focus:structuredClone(entry.focus),comment:entry.comment};
   return info;
  }};
}
