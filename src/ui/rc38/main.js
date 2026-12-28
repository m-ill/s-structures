import {read38} from '../../design/rc31/rc38Packet.js';
import {reference38} from '../../design/rc31/rc38Reference.js';
import {standaloneReport} from '../../report/danb/reportKit.js';
import {jointView,momentView,capacityView,basisView,list38,scenario,station38} from './views.js';

const get=id=>document.getElementById(id),view=get('view');
const tabs={joint:'접합부 18곳',moment:'1.4배 추적',capacity:'부재·기초',basis:'판정 근거',paper:'계산서'};
const a={node:'N200',diagram:0,focus:-1,layer:2,size:20,tolerance:0,
 method:'direct',scope:'basic',change:'any',filter:'',key:'BX11/MAX-EX-N/0',prior:false,axis:null,zone:-1,station:null};
let active='joint',worker,calculating=false,report,printing=false,busy=false;
function status(message){
 get('message').textContent=message;
 get('progress').hidden=!calculating;
 get('stop').hidden=!calculating;
 get('run').disabled=calculating||busy;
 get('run').textContent=a.rows?'강도 포함 재검산':'다시 검산';
}
function warn(e){
 const box=get('alert');
 box.textContent=e?String(e):'';box.hidden=!e;
}
function scale(){
 if(!report||get('paper').hidden)return;
 const frame=get('preview'),sheet=get('sheet'),doc=frame.contentDocument;
 const last=doc.querySelector('.page:last-child');
 if(!last)return;
 const factor=Math.min(1,sheet.clientWidth/850);
 frame.style.transform='scale('+factor+')';
 frame.style.height=Math.ceil(last.getBoundingClientRect().bottom+doc.documentElement.scrollTop+24)+'px';
 sheet.style.height=Math.ceil(frame.offsetHeight*factor)+'px';
}
async function paper(){
 if(report){scale();return;}
 if(printing)return;
 printing=true;
 try{
  const {report38}=await import('../../report/danb/rc38Report.js');
  const built=report38(),frame=get('preview');
  get('paperInfo').textContent='단비 양식과 글꼴을 불러오고 있습니다.';
  const html=await standaloneReport(built,{preview:true});
  await new Promise((resolve,reject)=>{
   frame.onload=()=>resolve();frame.onerror=()=>reject(Error('미리 보기 오류'));
   frame.srcdoc=html;
  });
  const doc=frame.contentDocument;
  await doc.fonts.ready;
  if(doc.querySelectorAll('.page').length!==built.pages.length||[...doc.fonts].some(f=>f.status==='error'))
   throw Error('계산서 글꼴 또는 쪽수 오류');
  report=built;scale();
  get('paperInfo').textContent=built.pages.length+'쪽 · 공칭 G20 · 3층 합성 예제 · 설계 보류';
  get('saveHtml').disabled=get('print').disabled=false;
 }catch(e){get('paperInfo').textContent='미리 보기 실패';warn(e.message);}
 finally{printing=false;}
}
function paint(){
 for(const t of get('tabs').children)t.setAttribute('aria-pressed',String(t.dataset.tab===active));
 get('paper').hidden=active!=='paper';view.hidden=!get('paper').hidden;
 if(active==='paper'){paper();return;}
 const f={joint:jointView,moment:momentView,capacity:capacityView,basis:basisView};
 view.innerHTML=f[active](a);
}
function openTab(id){
 if(!calculating&&a.rows)warn('');
 active=id;paint();
 if(location.hash!=='#'+id)history.replaceState(null,'','#'+id);
}
function download(name,content){
 const type=name.endsWith('csv')?'text/csv':name.endsWith('json')?'application/json':'text/html';
 const url=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'}));
 const el=document.createElement('a');
 el.href=url;el.download='S-Structures-C38-'+name;document.body.append(el);el.click();el.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
 status('저장 요청 · '+name);
}
function cancel(failure){
 worker?.terminate();worker=null;busy=calculating=false;
 a.rows=a.panels=null;
 status(failure?'재현 확인 실패 · 저장된 검산값만 표시':'계산 중단 · 저장된 검산값만 표시');
 if(failure)warn(failure);
 if(get('dialog').open)get('dialog').close();
 paint();
}
function run(full=false){
 worker?.terminate();
 warn('');a.panels=a.rows=null;
 calculating=true;
 get('progress').max=218;get('progress').value=0;
 status(full?'강도까지 다시 검산하는 중 · 수 분 걸릴 수 있습니다.':'저장 기록 표시 중 · 18곳의 배근 좌표 확인 중');
 paint();
 let current;
 try{current=worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});}
 catch(e){cancel(e.message);return;}
 current.onerror=e=>{if(current===worker)cancel(e.message||'계산 모듈을 확인해 주세요.');};
 current.onmessageerror=()=>{if(current===worker)cancel('계산 응답 오류');};
 current.onmessage=({data:r})=>{
  if(current!==worker)return;
  if(r.kind==='error'){cancel('계산 결과를 대조하지 못했습니다. '+r.reason);return;}
  if(r.kind==='progress'){
   get('progress').value=r.i;
   status((full?'강도 포함 ':'')+'재검산 중 · '+r.i+' / '+r.n+'조건');
  }
  if(r.kind==='detail'){
   a.panels=r.panels;
   if(active==='joint')paint();
   status('배치 일치 · 이전 형상과 변경 형상의 전 길이 검토 중');
  }
  if(r.kind==='scope'){
   a.rows=r.rows;calculating=false;
   if(active==='moment'||active==='joint')paint();
   status(r.full?'배치·내력·단면 66,127건 재검산 일치 · 설계 보류':'배치와 내력 재검산 일치 · 강도는 저장된 검산값');
  }
  if(r.kind==='file'){busy=false;download(r.name,r.data);}
  if(get('dialog').open&&r.kind!=='progress')options();
 };
 current.postMessage({job:full?'full':'start'});
}

function options(){
 const options=[
  ['summary','검토 요약 JSON','고정 모델의 근거와 상태, 계산서 식별값',true],
  ['coordinates','배근 좌표 JSON','기둥·보·접합부·기초의 검토용 형상',a.panels&&!calculating],
  ['pairs','부재별 원장 CSV','변경 전후 전체 쌍과 이동·해소·신규',a.rows],
  ['zones','초과 구간 CSV','이전·변경 형상의 모든 축과 비영점',a.rows],
  ['cuts','단부·지지면 CSV','두 해석법의 전 위치와 부호 있는 값',a.rows]
 ];
 get('options').innerHTML=options.map(([id,name,info,ok])=>'<button data-file="'+id+'" '+(ok&&!busy?'':'disabled')+
  '>'+name+'<small>'+info+'</small></button>').join('');
 get('dialogHelp').textContent='CSV는 두 방법의 '+(a.scope==='basic'?'기본 18조합':'전체 100조건')+
  '을 저장합니다. 추적 화면의 검토 범위에서 바꿀 수 있습니다. 검색 필터는 적용하지 않습니다. 계산 중에는 일부 저장이 제한됩니다.';
}
function exportFile(job){
 if(get('dialog').open)get('dialog').close();
 if(job==='summary'){read38();download('summary.json',JSON.stringify(reference38));return;}
 if(calculating||!worker||busy){warn('재검산을 마친 후 저장해 주세요.');return;}
 busy=true;status('자료를 생성하고 있습니다.');
 worker.postMessage({job,basic:a.scope==='basic'});
}

function reset(){
 Object.assign(a,{zone:-1,axis:null,prior:false,station:null});
}
function toggle(id){
 if(id==='reset'){a.size=20;a.tolerance=0;}
 else if(id==='resetFilter'){a.filter='';a.change='any';reset();}
 else if(id==='next'||id==='back'){
  const list=list38(a),i=list.findIndex(r=>r.key===a.key);
  if(list.length)a.key=list[(i+list.length+(id==='next'?1:-1))%list.length].key;
  reset();
 }else if(id==='witness')a.station=null;
 else return;
 paint();get(id)?.focus({preventScroll:true});
}
function clickView(e){
 const b=e.target.closest('button');
 if(!b||b.disabled)return;
 const d=b.dataset;
 if(d.file){exportFile(d.file);return;}
 if(b.id){toggle(b.id);return;}
 for(const k of Object.keys(d)){
  if(k==='floor')a.node='N'+d.floor+a.node.slice(2);
  else if(k==='node')a.node=d.node;
  else if(k==='axis'||k==='prior'){
   a[k]=k==='axis'?d[k]:d[k]==='1';a.zone=-1;a.station=null;
   if(k==='prior')a.axis=null;
  }else if(['diagram','layer','focus'].includes(k))a[k]=Number(d[k]);
 }
 paint();
 const [key,val]=Object.entries(d)[0]??[];
 if(key)view.querySelector('[data-'+key+'="'+val+'"]')?.focus({preventScroll:true});
}
function search(value){
 const q=value.trim().toUpperCase(),mark=q.match(/N\d{3}\b/);
 if(mark&&read38().geometry.cases.some(p=>p.id===mark[0])){a.node=mark[0];openTab('joint');}
 else if(/계산서|보고서|PDF/.test(q))openTab('paper');
 else if(/근거|해석서|기준|KDS|가정|영점|장주/.test(q))openTab('basis');
 else if(/기초|강도|정착|전단|비틀림/.test(q))openTab('capacity');
 else if(!q||/골재|후프|배근|접합부|간격/.test(q))openTab('joint');
 else{
  const term=q.replace(/해소|신규|1\.4배?|초과|추적|변경|확대|직접|전부|전체|100조건/g,' ').trim();
  reset();
  a.change=q.includes('해소')?'removed':q.includes('신규')?'added':'any';
  a.scope=/전체|100조건|신규|K\d_|%/.test(q)?'all':'basic';
  a.method=q.includes('확대')?'sway':'direct';
  a.filter=term;openTab('moment');
 }
}
function bind(){
 get('tabs').innerHTML=Object.entries(tabs).map(([id,v])=>'<button data-tab="'+id+'">'+v+'</button>').join('');
 get('tabs').onclick=e=>{if(e.target.dataset.tab)openTab(e.target.dataset.tab);};
 get('report').onclick=()=>openTab('paper');
 get('run').onclick=()=>run(!!a.rows);
 get('stop').onclick=()=>cancel();
 get('find').onsubmit=e=>{e.preventDefault();search(get('query').value);};
 get('exports').onclick=()=>{options();get('dialog').showModal();};
 get('options').onclick=e=>{const b=e.target.closest('button');if(b&&!b.disabled)exportFile(b.dataset.file);};
 get('print').onclick=()=>{if(report)get('preview').contentWindow.print();};
 get('saveHtml').onclick=async()=>{
  try{if(report)download('danb.html',await standaloneReport(report));}catch(e){warn(e.message);}
 };
 view.onclick=clickView;
 view.oninput=e=>{
  const {id,value}=e.target;
  if(id==='size'||id==='tolerance'){
   a[id]=Number(value);
   get('tolText').textContent=a.tolerance.toFixed(2)+' mm';
   get('outcome').innerHTML=scenario(a);
  }
  if(id==='at'){
   a.station=Number(value)/10000;
   const graph=station38(a);
   get('plot').innerHTML=graph.chart;get('reading').innerHTML=graph.value;
   view.querySelector('.station').firstChild.textContent=graph.label;
  }
 };
 view.onchange=e=>{
  const {id,value}=e.target;
  if(id==='zone'){a.zone=Number(value);a.station=null;}
  else if(id==='pair'){a.key=list38(a)[Number(value)].key;reset();}
  else if(['scope','method','change'].includes(id)){a[id]=value;reset();}
  else return;
  paint();get(id)?.focus({preventScroll:true});
 };
 view.onsubmit=e=>{
  e.preventDefault();
  if(e.target.id==='filter'){a.filter=get('terms').value;reset();paint();get('terms').focus({preventScroll:true});}
 };
 window.addEventListener('resize',scale);
}
try{
 read38();bind();
 if(Object.hasOwn(tabs,location.hash.slice(1)))active=location.hash.slice(1);
 run();
}catch(e){warn('검토 기록을 불러오지 못했습니다. '+e.message);}
