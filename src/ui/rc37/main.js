import {reference37} from '../../design/rc31/rc37Reference.js';
import {read37} from '../../design/rc31/rc37Packet.js';
import {esc,standaloneReport} from '../../report/danb/reportKit.js';
import {report37} from '../../report/danb/rc37Report.js';
import {home37,scope37,joint37,strength37} from './views.js';

const get=id=>document.getElementById(id),view=get('view');
const tabs={home:'검토 요약',scope:'1.4배 판정',ledger:'702쌍 추적',joints:'접합부 18곳',strength:'강도·시공성',paper:'단비 계산서'};
const taskNames={scope:'1.4배와 구간',joints:'기둥·패널 배치',full:'강도 포함 전체 검산'};
const tasks={scope:'두 골조 100조건과 분할 민감도를 다시 계산합니다.',joints:'1,010단의 좌표와 30개 경계를 확인합니다.',
 full:'1.4배 판정, 배치와 단면강도를 다시 계산합니다. 수 분이 걸릴 수 있습니다.'};
const fileNames={summary:'검토 요약 JSON',members:'부재·조합 702쌍 CSV',zones:'초과 구간 CSV · J37',faces:'지지면 4곳 전후 CSV',joints:'기둥·패널 1,010단 CSV',record:'전체 재계산 JSON'};
const data={},state={track:'proposed',method:'direct',filter:'over',member:'C100',index:0,zone:0,axis:'Mz',near:true,x:null};
let model,tab='home',node='N111',level=0,busy=null,report=null,display=null,step=0,queued=null,findMember=null;
const fail=e=>{get('alert').textContent=e?.message||e||'';get('alert').hidden=!e;};
function readyMessage(){
 const local=data.r?'강도 포함 전체 재계산 일치':data.q&&data.detail?'구간과 배치 재계산 일치':
  data.q?'구간 재계산 일치':data.detail?'배치 재계산 일치':'공개 검산 기록';
 return local+' · R35 → J37 · 외부 해석은 별도 검산 기록';
}

function status(message=''){
 get('message').textContent=message||readyMessage();
 get('stop').hidden=get('progress').hidden=!busy;
 get('run').disabled=get('exports').disabled=!!busy;
}

function dialog(mode,title,help,options){
 get('dialog').dataset.mode=mode;
 get('dialogTitle').textContent=title;
 get('dialogHelp').textContent=help;
 get('options').innerHTML=options.map(([key,name,info])=>
  `<button data-option="${key}"><strong>${name}</strong><small>${info}</small></button>`).join('');
 get('dialog').showModal();
}

function save(filename,body,type){
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([body],{type}));
 a.href=url;a.download='RC37-'+filename;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}

async function file(kind){
 if(busy){fail('현재 계산이 끝나면 자료를 저장할 수 있습니다.');return;}
 try{
  fail();
  if(kind==='summary')return save('review.json',JSON.stringify(reference37,null,2),'application/json');
  if(kind==='record'){
   if(!data.r)return start('full',kind);
   return save('calculated.json',JSON.stringify({schema:'rc37-local-v1',digest:reference37.digest,...data}),'application/json');
  }
  if(kind==='joints'?!data.detail:!data.q)return start(kind==='joints'?'joints':'scope',kind);
  const {jointCsv37,faceCsv37,memberCsv37,zoneCsv37}=await import('../../design/rc31/rc37Files.js');
  const m=state.method,fn={joints:()=>jointCsv37(data.detail),faces:()=>faceCsv37(data.q),
   members:()=>memberCsv37(data.q,m),zones:()=>zoneCsv37(data.q,m)};
  const ext=kind==='members'||kind==='zones'?'-'+m:'';
  save(kind+ext+'.csv',fn[kind](),'text/csv;charset=utf-8');
  status(fileNames[kind]+' 저장 요청 · '+(data.r?'선택 단면 검산 포함':'강도 재계산 미실행'));
 }catch(e){fail('저장 실패 · '+e.message);}
}

function stop(){
 if(!busy)return;
 busy.worker.terminate();busy=null;queued=null;findMember=null;
 status('계산 중단 · 마지막으로 검증한 기록을 유지합니다.');
 if(tab==='ledger')render();
}

function start(task,after=null){
 if(busy){fail('진행 중인 계산을 완료하거나 중단한 뒤 다시 선택하세요.');return;}
 let worker;
 fail();
 try{worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});}
 catch(e){fail('계산 실행 실패 · '+e.message);return;}
 busy={task,worker};queued=after;
 const progress=get('progress');
 progress.removeAttribute('value');
 status(taskNames[task]+' 계산 준비 중');
 if(tab==='ledger'&&!data.q)render();
 const reject=e=>{
  if(busy?.worker!==worker)return;
  stop();fail('재계산 결과를 채택할 수 없습니다. '+e);
 };
 worker.onerror=e=>reject(e.message||'실행 환경을 확인해 주세요.');
 worker.onmessageerror=()=>reject('계산 메시지 오류');
 worker.onmessage=({data:reply})=>{
  if(busy?.worker!==worker)return;
  if(reply.error)return reject(reply.error);
  if(reply.progress){
   const {stage,i,n,combo}=reply.progress;
   if(stage==='scope'){
    progress.max=n;progress.value=i;
    status((i>100?'J37':'R35')+' · '+combo+' · '+i+' / '+n);
   }else {
    progress.removeAttribute('value');
    status(stage==='mesh'?'4·8·16분할 결과 대조 중':'후프·연결철근과 접합부 경계 검산 중');
   }
   return;
  }
  const result=reply.result;
  if(!result||task!=='scope'&&!result.detail||task!=='joints'&&!result.q||task==='full'&&!result.r)return reject('불완전한 결과');
  // Keep a completed section run until it is replaced by another full
  // run. The quick solve deliberately omits the section samples.
  if(task!=='scope'||!data.r)Object.assign(data,result);
  const pending=queued;
  queued=null;busy=null;worker.terminate();status();
  if(tab==='ledger'){
   render();
   if(!data.q&&!pending)start('scope');
  }
  if(pending)file(pending);
 };
 worker.postMessage(task);
}

function scaleReport(){
 const frame=get('preview'),sheet=get('sheet');
 if(!report||sheet.clientWidth===0)return;
 const page=frame.contentDocument?.querySelector('.page:last-child');
 if(!page)return;
 const scale=Math.min(1,sheet.clientWidth/850);
 frame.style.transform='scale('+scale+')';
 frame.style.height=Math.ceil(page.getBoundingClientRect().bottom+frame.contentDocument.documentElement.scrollTop+24)+'px';
 sheet.style.height=Math.ceil(frame.offsetHeight*scale)+'px';
}

async function paper(){
 if(report){scaleReport();return;}
 get('paperInfo').textContent='인쇄용 화면 준비 중';
 try{
  const built=report37(),html=await standaloneReport(built,{preview:true});
  const frame=get('preview');
  frame.onload=async()=>{
   try{
    const d=frame.contentDocument;
    await d.fonts.ready;
    if(d.querySelectorAll('.page').length!==built.pages.length||[...d.fonts].some(f=>f.status==='error'))throw Error('배치 또는 글꼴');
    report=built;scaleReport();
    get('saveHtml').disabled=get('print').disabled=false;
    get('paperInfo').textContent=built.pages.length+'쪽 · 검증한 고정 예제 · 설계 보류';
   }catch(e){get('paperInfo').textContent='미리 보기를 불러오지 못했습니다.';fail(e);}
  };
  frame.srcdoc=html;
 }catch(e){fail(e);}
}

async function render(){
 const revision=++step;
 get('paper').hidden=tab!=='paper';view.hidden=tab==='paper';
 for(const b of get('tabs').children)b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
 if(tab==='paper'){await paper();return;}
 if(tab==='ledger'){
  if(!data.q){
   view.innerHTML=`<article class="panel empty"><h2>부재와 조합 702쌍 추적</h2>
    <p>기본 18조합의 전 길이를 검사합니다. 결과와 하중 자료는 이 기기에서 처리합니다.</p>
    ${busy?'<p>검산을 진행하고 있습니다.</p>':'<button class="primary" data-task="scope">구간 계산</button>'}</article>`;
   return;
  }
  try{
   display??=(await import('./explorer.js')).ledger37;
   if(step!==revision)return;
   if(findMember){
    const {member,combo}=findMember,rows=data.q[state.track][state.method].ledger.filter(t=>t.member===member);
    const idx=combo?rows.findIndex(r=>r.combo.toUpperCase()===combo):0;
    if(idx===-1)fail('기본 18조합에서 해당 조합을 찾지 못했습니다. '+member+'의 첫 조합을 표시합니다.');
    Object.assign(state,{filter:'all',member,index:Math.max(0,idx),zone:0,near:true,x:null});
    findMember=null;
   }
   display(view,data.q,data.mesh,state,render);
  }catch(e){fail(e);}
  return;
 }
 view.innerHTML=({home:home37,scope:scope37,joints:joint37,strength:strength37})[tab](model,node,level);
}
function go(key,updateHistory=true){
 if(!Object.hasOwn(tabs,key))return;
 fail();tab=key;
 if(tab!=='ledger')findMember=null;
 if(updateHistory&&location.hash!=='#'+key)history.pushState(null,'','#'+key);
 render();
 if(tab==='ledger'&&!busy&&!data.q)start('scope');
 const item=get('tabs').querySelector('[data-tab="'+key+'"]');
 get('tabs').scrollLeft=Math.max(0,item.offsetLeft-get('tabs').offsetLeft-18);
 if(get('tabs').getBoundingClientRect().top<0)get('tabs').scrollIntoView({block:'start'});
}
function locate(input){
 const text=input.trim().toUpperCase(),panel=text.match(/N\d{3}/)?.[0];
 const member=text.match(/C\d{3}|BX\d{2}|BY\d{3}/)?.[0];
 if(panel){
  if(!model.joints.panels.some(t=>t.id===panel))return fail('찾을 수 없는 접합부입니다. 예시 N111');
  const n=Number(text.replace(panel,'').match(/(\d{1,2})\s*단/)?.[1]??1);
  if(!(n>=1&&n<=12))return fail('접합부는 1단부터 12단까지 조회할 수 있습니다.');
  node=panel;level=n-1;go('joints');return;
 }
 if(member){
  if(![...model.joints.columns,...model.strength.beams].some(t=>(t.id||t.member)===member))
   return fail('부재 번호를 확인해 주세요. 예시 C301, BX11, BY300');
  if(/^C/.test(member)&&/상세|배근|후프|철근/.test(text))return locate('N'+member.slice(1));
  const combo=text.replace(member,'').match(/(?:ULS|MAX|MIN)-[A-Z0-9_-]+|K\d_[A-Z0-9_.-]+/)?.[0];
  findMember={member,combo};
  state.method=/확대|SWAY/.test(text)?'sway':'direct';
  state.track=/R35|원안/.test(text)?'original':'proposed';
  go('ledger');return;
 }
 const route=[[/계산서|보고서|PDF|단비/,'paper'],[/기초|지반|시공|강도|전단|타설/,'strength'],
  [/배근|접합|후프|철근|갈고리/,'joints'],[/1\.4|KDS|횡구속|장주|적용|근거|지지면|외부/,'scope'],
  [/702|692|NG|초과|구간/,'ledger'],[/전체|요약|처음/,'home']].find(([re])=>re.test(text));
 if(route)return go(route[1]);
 fail('접합부 또는 부재 번호와 검토 항목을 입력하세요. 예시 N111 3단, C301 ULS-G2, 기초');
}
function init(){
 try{model=read37();}
 catch(e){get('run').disabled=get('exports').disabled=get('report').disabled=true;status('기록 검증 실패');fail(e);return;}
 get('tabs').innerHTML=Object.entries(tabs).map(([k,t])=>`<button data-tab="${k}">${esc(t)}</button>`).join('');
 get('find').onsubmit=e=>{e.preventDefault();locate(get('query').value);};
 get('run').onclick=()=>dialog('run','다시 계산','이 브라우저에서 고정 예제를 실행합니다. 원안과 외부 검산 기록은 유지합니다.',
  Object.entries(tasks).map(([k,v])=>[k,taskNames[k],v]));
 get('stop').onclick=stop;
 get('exports').onclick=()=>dialog('save','검토 자료 저장','CSV는 UTF-8 형식입니다. 기록이 없는 경우 해당 검사를 먼저 실행합니다.',
  Object.entries(fileNames).map(([k,v])=>[k,v,k==='record'?'단면강도까지 다시 계산합니다.':k==='summary'?'고정 예제와 외부 검산 수치':
   k==='joints'?'기둥과 패널의 위치, 간격, 위상':k==='faces'?'직접·확대 4곳씩 총 8행':
   (state.method==='sway'?'횡변위 확대':'직접 2차')+(data.r?' · 단면강도 포함':' · 강도는 전체 재계산 후 포함')]));
 get('dialog').onclick=e=>{
  const key=e.target.closest('[data-option]')?.dataset.option;
  if(key){get('dialog').close();get('dialog').dataset.mode==='run'?start(key):file(key);}
 };
 document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||b.disabled)return;
  const a=b.dataset;
  if(a.tab)return go(a.tab);
  if(a.file)return file(a.file);
  if(a.task)return start(a.task);
  if(a.node){
   node=a.node;level=0;
   if(tab==='joints'){render();view.querySelector('[data-node="'+node+'"]').focus({preventScroll:true});}
   else go('joints');
  }
  if(a.level!==undefined){
   level=Number(a.level);render();
   view.querySelector('[data-level="'+level+'"]').focus({preventScroll:true});
  }
 });
 get('report').onclick=()=>go('paper');
 get('print').onclick=()=>{if(report)get('preview').contentWindow.print();};
 get('saveHtml').onclick=async()=>{
  try{if(report)save('danb.html',await standaloneReport(report),'text/html;charset=utf-8');}
  catch(e){fail(e);}
 };
 window.addEventListener('resize',scaleReport);
 const route=()=>go(Object.hasOwn(tabs,location.hash.slice(1))?location.hash.slice(1):'home',false);
 window.addEventListener('popstate',route);
 status();route();
}
init();
