import {example36} from './example.js';
import {home,stability,ties,strength,alternatives,escape36 as esc} from './views.js';
import {explorer36} from './explorer.js';

const get=id=>document.getElementById(id);
const tabs={home:'판정 요약',stability:'횡구속·장주',ties:'연결철근',position:'692건 추적',alternatives:'보 단면 대안',strength:'단면·기초',paper:'단비 계산서'};
const phases={position:'기본 18조합 · 세 모델',stability:'횡구속·장주 및 편심',ties35:'R35 연결철근과 전단',ties36:'R36 연결철근과 전단',capacity:'R36 단면강도 전수',alternatives:'보 단면 변경과 재해석'};
const formats={alternatives:['alternatives','대안별 100조건 대조'],alternativeZones:['alternatives','대안별 18조합 구간'],
 positions:['position','모델 간 위치 대조'],intervals:['position','축별·합성 구간'],
 stories:['stability','R35 층·방향'],axes:['stability','R35 기둥축'],ends:['stability','두 모델 단부 초과'],
 offset:['stability','중간 편심 표적'],ties35:['ties35','R35 가닥 수와 전단'],ties36:['ties36','R36 D13 전단'],
 original:['capacity','기준 692점 강도 대조'],sections:['capacity','R36 내부 최대점 강도']};
const intro={alternatives:'보 단면을 바꾼 세 안과 R35를 각각 100개 하중 조건으로 다시 풉니다.',
 position:'18조합 × 39부재의 초과 구간과 겹침을 다시 계산합니다.',
 stability:'두 시험안 100개 조건과 중간 편심 400개 표적을 검사합니다.',
 ties35:'연결철근 가정과 후프 배치에 따른 16개 조건을 계산합니다.',
 ties36:'D13 기본 배치의 공칭 간격과 +2, +5 mm 민감도를 계산합니다.',
 capacity:'내부 11,580개 위치와 기존 692개 좌표를 R36 단면에 대입합니다.'};
let results={},tab='home',queue=[],busy=null,token=0,report=null,viewData=example36;
const list=Object.keys(phases),iframe=get('preview');
const view=get('view');
function error(v=''){
 get('error').hidden=!v;
 get('error').textContent=v;
}
function status(v){
 get('status').textContent=v;
 get('progress').hidden=!busy;get('cancel').hidden=!busy;
 get('run').disabled=!!busy;get('save').disabled=!!busy;
 get('source').textContent=(viewData===example36?'공개 검산 기록':'전체 재계산 결과')+' · 로컬 계산 '+Object.keys(results).length+' / '+list.length;
}
function save(name,bytes,type){
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([bytes],{type}));
 a.download='RC36-'+name;a.href=url;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function download(kind){
 try{
  if(kind==='summary')return save('summary.json',JSON.stringify(viewData,null,2),'application/json');
  if(kind==='packet'){
   const {packet36}=await import('../../design/rc31/rc36Results.js');
   return save('results.json',JSON.stringify(packet36(results)),'application/json');
  }
  const {csv36}=await import('../../design/rc31/rc36Csv.js');
  save(kind+'.csv',csv36(results,kind),'text/csv;charset=utf-8');
 }catch(e){error('내보내기 실패 · '+e.message);}
}
function resize(){
 if(!report||get('paper').hidden)return;
 const wrap=get('paperWrap'),body=iframe.contentDocument;
 const scale=Math.min(1,wrap.clientWidth/850);
 iframe.style.transform='scale('+scale+')';
 const pages=body.querySelectorAll('.page');
 const last=pages[pages.length-1];
 if(!last)return;
 iframe.style.height=Math.ceil(last.getBoundingClientRect().bottom+body.documentElement.scrollTop+20)+'px';
 wrap.style.height=Math.ceil(iframe.offsetHeight*scale)+'px';
}
async function paper(){
 if(report){resize();return;}
 get('printStatus').textContent='페이지와 한글 글꼴을 확인하고 있습니다.';
 try{
  const [{report36},{standaloneReport}]=await Promise.all([import('../../report/danb/rc36Report.js'),import('../../report/danb/reportKit.js')]);
  const result=report36();
  const html=await standaloneReport(result,{preview:true});
  iframe.onload=async()=>{
   try{
    const body=iframe.contentDocument;
    await body.fonts.ready;
    const pages=[...body.querySelectorAll('.page')];
    if(pages.length!==8||[...body.fonts].some(f=>f.status==='error')||
     pages.some(p=>p.scrollWidth>p.clientWidth+2||p.scrollHeight>p.clientHeight+2))
     throw Error('쪽 크기 또는 글꼴을 확인해 주세요.');
    report=result;
    resize();
    get('html').disabled=get('print').disabled=false;
    get('printStatus').textContent='공개 검산 기록 · 8쪽 · 검토 전용';
   }catch(e){get('printStatus').textContent=e.message;}
  };
  iframe.srcdoc=html;
 }catch(e){get('printStatus').textContent=e.message;}
}
function select(k,reveal=false){
 if(!Object.hasOwn(tabs,k))return;
 tab=k;
 for(const b of get('nav').children){
  if(b.dataset.go===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
 get('paper').hidden=k!=='paper';view.hidden=k==='paper';
 if(k==='paper')paper();
 else if(k==='position')explorer36(view,viewData,results.position);
 else view.innerHTML=({home,stability,ties,strength,alternatives})[k](viewData);
 if(reveal){
  get('nav').querySelector('[aria-current]').scrollIntoView({block:'nearest',inline:'nearest'});
  if(get('nav').getBoundingClientRect().top<0)get('nav').scrollIntoView({block:'start'});
 }
}
function end(v){
 token++;busy?.terminate?.();busy=null;queue=[];
 status(v);
}
function fail(e){
 end('계산 중단 · 완료된 결과는 유지');
 error('검산에 실패했습니다. '+(e.message||'계산 모듈을 불러오지 못했습니다.'));
}
function start(k){
 if(busy)return;
 if(k!=='all'&&!Object.hasOwn(phases,k))return;
 error();queue=k==='all'?list.slice():[k];next(++token);
}
async function next(id){
 const step=queue.shift(),label=phases[step];
 busy={};get('progress').removeAttribute('value');status(label+' · 준비 중');
 try{
  const {request36,bind36}=await import('../../design/rc31/rc36Results.js');
  if(id!==token)return;
  const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
  busy=worker;
  worker.onerror=e=>{if(token===id)fail(e);};
  worker.onmessageerror=()=>{if(token===id)fail(Error('검산 결과를 읽지 못했습니다.'));};
  worker.onmessage=async({data})=>{
   if(token!==id||busy!==worker)return;
   try{
    if(data.type==='progress'){
     get('progress').max=data.total;get('progress').value=data.done;
     status(label+' · '+data.done+' / '+data.total);
     return;
    }
    if(data.type!=='result')throw Error(data.message||'결과 없음');
    const updates={...results,[step]:bind36(step,data.result)};
    const {compareStep36}=await import('./check.js');
    if(token!==id)return;
    compareStep36(step,data.result);
    let current=example36;
    if(list.every(k=>updates[k])){
     const {summary36}=await import('../../design/rc31/rc36Summary.js');
     if(token!==id)return;
     current=summary36(updates);
    }
    results=updates;viewData=current;
    worker.terminate();
    if(step==='position'&&tab==='position'||current!==example36&&tab!=='paper')select(tab);
    if(queue.length)return next(id);
    end(label+' · 검산 기록과 일치');
   }catch(e){fail(e);}
  };
  worker.postMessage(request36(step));
 }catch(e){if(id===token)fail(e);}
}

function menu(kind){
 const run=kind==='run';
 get('menuTitle').textContent=run?'다시 계산':'파일 저장';
 get('menuInfo').textContent=run?
  '이 기기에서 공개 예제만 계산합니다. 전체 검산에는 수 분이 걸립니다. 계산 중에도 다른 표를 볼 수 있습니다.':
  '상세 CSV는 해당 항목을 다시 계산하면 저장할 수 있습니다. 모든 파일은 검토 전용입니다.';
 const button=(k,label,info,disabled=false)=>`<button type="button" data-${run?'run':'save'}="${k}" ${disabled?'disabled':''}>
  <span>${esc(label)}</span><small>${esc(info)}</small></button>`;
 get('options').innerHTML=run?button('all','전체 검산','여섯 단계를 순서대로 다시 계산하고 대조합니다.')+
  list.map(k=>button(k,phases[k]+(results[k]?' · 완료':''),intro[k])).join(''):
  button('summary','요약 JSON',viewData===example36?'공개 검산 기록':'전체 재계산 결과')+
  button('packet','상세 JSON','로컬 계산 결과 '+Object.keys(results).length+'개',!Object.keys(results).length)+
  Object.entries(formats).map(([k,[step,title]])=>button(k,title+' CSV',results[step]?'저장 가능':phases[step]+' 계산 필요',!results[step])).join('');
 get('menu').showModal();
}
get('nav').innerHTML=Object.entries(tabs).map(([k,title])=>`<button data-go="${k}">${title}</button>`).join('');
get('run').onclick=()=>menu('run');
get('cancel').onclick=()=>end('중단했습니다. 완료된 계산은 유지됩니다.');
get('save').onclick=()=>menu('save');
get('html').onclick=async()=>{
 if(!report)return;
 try{
  const {standaloneReport}=await import('../../report/danb/reportKit.js');
  save('danb.html',await standaloneReport(report),'text/html;charset=utf-8');
 }catch(e){error(e.message);}
};
get('print').onclick=()=>{if(report)iframe.contentWindow.print();};
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b||b.disabled)return;
 const {go,run,save}=b.dataset;
 if(go)return select(go,true);
 if(run||save){
  if(get('menu').open)get('menu').close();
  if(save)return download(save);
  if(!busy)start(run);
  else status('진행 중인 계산을 마치거나 중단한 뒤 다시 실행해 주세요.');
 }
});
window.addEventListener('resize',resize);
window.addEventListener('pagehide',e=>{if(!e.persisted)end('종료');});
select('home');
status('기존 692건 유지');
