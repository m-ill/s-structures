import {reference39} from '../../design/rc39/reference.js';
import {validate39} from '../../design/rc39/packet.js';
import {coordinates39,csv39} from '../../design/rc39/export.js';
import {standaloneReport} from '../../report/danb/reportKit.js';
import {report39} from '../../report/danb/rc39Report.js';
import {metrics,joint,beam,shear,mat,moment,ledgerView,visibleRows,tipValue} from './views.js';

const $=id=>document.getElementById(id),state={node:'N100',floor:1,axis:'X',trial:'joint',method:'direct',
 scope:'basic',change:'any',page:0,index:0,search:''};
const views={joint,beam,shear,mat,moment},view=$('view'),frame=$('preview');
let active='joint',worker,loading=false,report,d;
function alertUser(text=''){
 $('error').textContent=text;$('error').hidden=!text;
}
function save(name,text,type='application/json'){
 const url=URL.createObjectURL(new Blob([text],{type:type+';charset=utf-8'}));
 const a=document.createElement('a');
 a.href=url;a.download='C39-'+name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function resize(){
 if(!report||$('paper').hidden)return;
 const doc=frame.contentDocument,last=doc.querySelector('.page:last-child');
 if(!last)return;
 const scale=Math.min(1,$('paperBox').clientWidth/850);
 frame.style.transform='scale('+scale+')';
 frame.style.height=Math.ceil(last.getBoundingClientRect().bottom+doc.documentElement.scrollTop+28)+'px';
 $('paperBox').style.height=Math.ceil(scale*frame.offsetHeight)+'px';
}
async function paper(){
 if(report)return resize();
 if(loading)return;
 loading=true;
 try{
  const built=report39(),html=await standaloneReport(built,{preview:true});
  await new Promise((resolve,reject)=>{
   frame.onload=resolve;frame.onerror=reject;frame.srcdoc=html;
  });
  await frame.contentDocument.fonts.ready;
  if(frame.contentDocument.querySelectorAll('.page').length!==built.pages.length)throw Error('PAGE_COUNT');
  report=built;resize();$('print').disabled=false;$('html').disabled=false;
  $('paperText').textContent=built.pages.length+'쪽 · 단비 구조계산서 · A4 세로 · 검토용';
 }catch(e){$('paperText').textContent='계산서를 불러오지 못했습니다.';alertUser(e.message);}
 finally{loading=false;}
}
function sheet(){
 if($('sheet'))$('sheet').innerHTML=ledgerView(state);
}
function depth(){
 if($('embed'))$('embed').innerHTML=tipValue(d,$('tip').valueAsNumber);
}
function show(tab,focus){
 active=tab;
 for(const b of $('tabs').children)b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
 $('paper').hidden=tab!=='paper';view.hidden=!$('paper').hidden;
 if(tab==='paper')return paper();
 view.innerHTML=views[active](d,state);
 depth();sheet();
 if(focus)$(focus)?.focus({preventScroll:true});
}
function work(v,text){
 for(const k of ['quick','run'])$(k).disabled=v;
 $('stop').hidden=!v;$('progress').hidden=!v;
 if($('load'))$('load').disabled=v;
 $('message').textContent=text;
}
function stop(message){
 if(worker)worker.terminate();
 worker=null;work(false,message);
}
function start(full){
 if(worker)return;
 alertUser();$('progress').value=0;
 work(true,full?'단면 강도 검토를 포함하면 수 분이 걸립니다.':'두 골조의 부재·조합 이력을 대조 중입니다.');
 try{
  const task=worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
  task.onerror=e=>{stop('재검산 중단');alertUser(e.message||'재검산 오류');};
  task.onmessage=({data:m})=>{
   if(task!==worker)return;
   if(m.error){stop('공개 기록과 일치하는 결과를 확인하지 못했습니다.');alertUser(m.error);return;}
   if(m.rows){
    if(m.source!==d.source){stop('입력 식별값 불일치');return;}
    if(!state.full||m.full){state.rows=m.rows;state.full=m.full;}
    stop(m.full?'두 해석법의 변경 원장·강도·상세가 공개 기록과 일치합니다.':'두 해석법의 초과 건수를 확인했습니다. 1.4배 추적에서 원장을 볼 수 있습니다.');
    sheet();return;
   }
   const a=full?3:47;
   $('progress').value=m.step==='RC38'?a*m.i/m.n:m.step==='RC39'?a+(98-a)*m.i/m.n:99;
   $('message').textContent=m.step==='DETAIL'?'접합부와 기초를 확인하고 있습니다.':
    m.step+'  '+m.i+' / '+m.n+'조건 · '+(full?'강도 포함 재검산':'변경 원장 계산');
  };
  task.postMessage({full});
 }catch(e){stop('작업을 시작하지 못했습니다.');alertUser(e.message);}
}

function bind(){
 d=validate39(reference39);
 if(/^#N[123][01][012]$/.test(location.hash))state.node=location.hash.slice(1);
 $('metrics').innerHTML=metrics(d);
 $('tabs').addEventListener('click',({target})=>{if(target.dataset.tab)show(target.dataset.tab);});
 $('report').onclick=()=>{show('paper');$('tabs').scrollIntoView({block:'start'});};
 $('print').onclick=()=>frame.contentWindow.print();
 $('html').onclick=async()=>{
  try{save('단비-계산서.html',await standaloneReport(report),'text/html');}
  catch(e){alertUser(e.message);}
 };
 $('pdf').hidden=location.hostname!=='m-ill.github.io';
 $('fieldPdf').hidden=$('pdf').hidden;
 $('packet').onclick=()=>save('검토기록.json',JSON.stringify(reference39,null,2));
 $('quick').onclick=()=>{show('moment');start(false);};
 $('run').onclick=()=>start(true);
 $('stop').onclick=()=>stop('재검산을 중지했습니다. 이전에 확인한 결과를 유지합니다.');
 view.addEventListener('click',({target:t})=>{
  try{
   if(t.dataset.node){state.node=t.dataset.node;show('joint');view.scrollIntoView();return;}
   if(t.id==='layout'){save('좌표-검토용.json',JSON.stringify(coordinates39(d)));return;}
   if(t.id==='load'){start(false);$('replay').scrollIntoView({block:'nearest'});return;}
   if(t.id==='pairs'||t.id==='zones'){
    const rows=visibleRows(state);
    if(t.id==='zones'&&!rows.some(u=>u.zones.length+u.before.length)){alertUser('선택 범위의 초과 구간이 없습니다.');return;}
    alertUser();save(t.id+'.csv',csv39(rows,state.method,t.id==='zones'),'text/csv');return;
   }
   if(t.id==='next'||t.id==='prev'){state.page+=t.id==='next'?1:-1;state.index=0;sheet();return;}
   if(t.dataset.id!=null){state.index=Number(t.dataset.id);sheet();}
  }catch(e){alertUser(e.message);}
 });
 view.addEventListener('input',({target:t})=>{
  if(t.id==='tip')depth();
  if(t.id==='search'){state.search=t.value;state.page=state.index=0;sheet();}
 });
 view.addEventListener('change',({target:t})=>{
  if(t.tagName!=='SELECT')return;
  state[t.id]=t.id==='floor'?Number(t.value):t.value;
  state.page=state.index=0;show(active,t.id);
 });
 window.addEventListener('resize',resize);
 show(location.hash==='#paper'?'paper':'joint');
}
try{bind();}catch(e){alertUser('검토 기록을 확인할 수 없습니다. '+e.message);}
