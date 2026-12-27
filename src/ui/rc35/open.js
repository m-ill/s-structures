import {esc,standaloneReport} from '../../report/danb/reportKit.js';
import {bind35,request35,packet35,endEvents,groups35,label35,names35,csv35} from '../../design/rc31/rc35Results.js';
import {intro35,matches35} from './overview.js';
import {summary35,member35,bases35,strength35,events35} from './views.js';

const entries=Object.entries;
const tabs={summary:'층별 판정',member:'부재와 단부',strength:'강도와 배근',bases:'기초',paper:'단비 계산서'};
const option=(value,text)=>'<option value="'+esc(value)+'">'+esc(text)+'</option>';

export function openRc35(target){
 const doc=target.document,dlg=doc.createElement('dialog'),host=doc.createElement('div');
 dlg.setAttribute('aria-label','3층 RC 횡구속 검토');
 dlg.style.cssText='padding:0;border:none;border-radius:12px;margin:auto;width:min(1330px,97vw);height:94dvh;max-width:98vw;max-height:98dvh;overflow:hidden';
 host.style.height='100%';dlg.append(host);
 const dispose=mount35(target,host,()=>dlg.close());
 dlg.addEventListener('close',()=>{dispose();dlg.remove();},{once:true});
 dlg.addEventListener('keydown',e=>e.stopPropagation());
 doc.body.append(dlg);dlg.showModal();
 return dlg;
}

export function mount35(target,host,close){
 const root=host.attachShadow({mode:'open'}),get=id=>root.getElementById(id);
 const doc=target.document;
 const buttons=(items,key)=>entries(items).map(([k,t])=>`<button data-${key}="${k}">${esc(t)}</button>`).join('');
 root.innerHTML=`<link rel="stylesheet" href="${new URL('./screen.css',import.meta.url).href}">
 <div class="shell">
 <header><div class="wordmark"><span class="logo" aria-hidden="true">S</span>S-Structures</div>
  <span class="crumb">탄성설계 <span>/</span> 3층 RC</span><span class="role">검토 전용</span>
  ${close?'<button id="close">닫기</button>':'<a href="../../../index.html">모델러 열기 ↗</a>'}
 </header>
 <div class="stage"><aside class="rail">
 <h1>횡구속 검토</h1>
 <a href="${new URL('../rc37/index.html',import.meta.url).href}" target="_blank" rel="noopener noreferrer" style="font-size:13px;color:#07675d;font-weight:700">J37 접합부 18곳 · 단비 계산서 ↗</a>
 <a href="${new URL('../rc36/index.html',import.meta.url).href}" target="_blank" rel="noopener noreferrer" style="font-size:13px;color:#07675d;font-weight:700">R36 연결철근과 692건 검산 ↗</a>
 <p>기둥 유효길이와 확대모멘트를 비교하고 접합부와 기초의 전달력을 추적합니다.</p>
 <fieldset id="trials"><legend>비교 모델</legend>${buttons(names35,'trial')}</fieldset>
 <button id="run" class="primary">100개 조합 계산</button>
 <button id="deep" hidden>단면·접합부 정밀 계산</button>
 <button id="cancel" hidden>계산 중단</button>
 <progress id="bar" hidden aria-label="계산 진행률"></progress>
 <div id="status" aria-live="polite" role="status"></div>
 <div id="out" hidden><h3>근거 내보내기</h3>
 <select id="export" aria-label="저장할 파일">
 <option value="packet">AI 검토 요약 · JSON</option><option value="columns">기둥 축별 결과 · CSV</option>
 <option value="ends">보·기둥 양단 · CSV</option><option value="bases">기초 반력과 접촉 · CSV</option>
 <option id="cuts" value="cuts" disabled>초과 위치 단면력 · CSV</option></select>
 <button id="save">파일 저장</button></div>
 <details><summary>AI 요청 형식</summary><p>선택한 예제만 읽습니다. 외부 전송이나 설계 반영은 하지 않습니다.</p>
 <pre id="request"></pre><button id="copy">요청 복사</button></details>
 <div class="basis">KDS 14 20 20 §4.4<br>KDS 41 12 00 §1.7.1</div>
 </aside>
 <div id="page">
 <nav id="nav" aria-label="결과 보기" hidden>${buttons(tabs,'tab')}</nav>
 <div id="controls" hidden>
 <label>조합군<select id="group"></select></label><label class="flex">하중조합과 편심<select id="case"></select></label>
 <label id="memLabel">부재<select id="mem"></select></label><label id="axisLabel">축<select id="axis"><option>Mz</option><option>My</option></select></label>
 </div><div id="view"></div>
 <section id="paper" hidden><div class="toolbar"><b id="paperStatus"></b><button id="html" disabled>HTML 저장</button>
 <button id="print" disabled>인쇄 · PDF</button></div>
 <div id="wrap"><iframe title="단비 구조계산서 미리보기" sandbox="allow-same-origin allow-modals"></iframe></div></section>
 </div></div></div>`;
 let trial='R35',tab='summary',busy=null,disposed=false,renderKey=0,report=null;
 const cache=new Map(),paper=root.querySelector('iframe');
 const state=()=>cache.get(trial)??{};
 const status=(v,bad=false)=>{get('status').textContent=v;get('status').classList.toggle('error',bad);};
 const mark=(k,value)=>root.querySelectorAll('[data-'+k+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[k]===value)));
 const resize=()=>{
  if(get('paper').hidden||!paper.contentDocument?.body)return;
  const scale=Math.min(1,get('wrap').clientWidth/816);
  paper.style.transform='scale('+scale+')';
  const tall=paper.contentDocument.documentElement.scrollHeight;
  if(tall>0){paper.style.height=tall+'px';get('wrap').style.height=Math.ceil(tall*scale)+'px';}
 };
 const observer=new target.ResizeObserver(resize);observer.observe(get('wrap'));
 function clearPaper(){
  renderKey++;report=null;paper.onload=null;get('print').disabled=get('html').disabled=true;
  get('paper').hidden=true;paper.removeAttribute('srcdoc');
 }
 function save(name,content,type){
  const a=doc.createElement('a'),url=target.URL.createObjectURL(new target.Blob([content],{type}));
  a.download='RC35-'+trial+'-'+name;a.href=url;a.click();target.setTimeout(()=>target.URL.revokeObjectURL(url),20000);
 }
 async function preview(r,d){
  const token=++renderKey;
  get('paper').hidden=false;get('paperStatus').textContent='계산서 준비 중';
  try{
   const {report35}=await import('../../report/danb/rc35Report.js');
   const data=report35(r,d),html=await standaloneReport(data,{preview:true});
   if(token!==renderKey||disposed)return;
   paper.onload=async()=>{
    if(token!==renderKey||disposed)return;
    try{
     const body=paper.contentDocument;
     await body.fonts.ready;
     if(token!==renderKey||disposed||body!==paper.contentDocument)return;
     const pages=Array.from(body.querySelectorAll('.page'));
     if(pages.length!==data.pages.length||pages.some(p=>p.scrollWidth>p.clientWidth+1||p.scrollHeight>p.clientHeight+1||p.offsetHeight>1121||
      [...p.children].some(x=>!x.classList.contains('pfoot')&&x.getBoundingClientRect().bottom>
       p.querySelector('.pfoot').getBoundingClientRect().top-3))||
      [...body.fonts].some(f=>f.status==='error'))throw Error('계산서 쪽 크기와 글꼴을 확인하세요.');
     report=data;resize();get('print').disabled=get('html').disabled=false;
     get('paperStatus').textContent=pages.length+'쪽 · '+(d?'정밀 검토 포함':'골조 검토');
    }catch(e){get('paperStatus').textContent=e.message;}
   };
   paper.style.height='100px';paper.srcdoc=html;
  }catch(e){get('paperStatus').textContent=e.message;}
 }
 function caseList(index){
  const {r}=state(),group=get('group').value;
  get('case').innerHTML=r.cases.map((c,i)=>c.group===group?option(i,label35(c)):'').join('');
  if(index!=null)get('case').value=String(index);
 }
 function focusCase(i){
  const c=state().r.cases[i];get('group').value=c.group;caseList(i);
 }
 function draw(reset=false){
  clearPaper();
  const {r,d}=state();
  get('view').hidden=!!r&&tab==='paper';
  get('controls').hidden=!r||!['member','bases'].includes(tab);
  get('axisLabel').hidden=get('memLabel').hidden=tab!=='member';
  mark('tab',tab);
  if(!r)get('view').innerHTML=intro35(trial);
  else if(tab==='paper')preview(r,d);
  else{
   const i=Number(get('case').value);
   const text=tab==='member'?member35(r,d,i,get('mem').value,get('axis').value)+events35(r):
    tab==='bases'?bases35(r,i):tab==='strength'?strength35(r,d):summary35(r);
   get('view').innerHTML=text;
  }
  if(reset)get('page').scrollTop=0;
 }
 function update(){
  const {r,d}=state();
  get('run').hidden=!!busy;get('run').textContent=r?'골조 다시 계산':'100개 조합 계산';
  get('out').hidden=get('nav').hidden=!r;
  get('deep').hidden=!r||!!busy||!!d;
  get('cuts').disabled=!d;
  if(!d&&get('export').value==='cuts')get('export').value='packet';
  get('cancel').hidden=get('bar').hidden=!busy;
  get('trials').disabled=!!busy;
  get('copy').textContent='요청 복사';
  get('request').textContent=JSON.stringify(request35(trial,busy?.depth??'frame'),null,2);
  mark('trial',trial);
 }
 function select(name){
  if(busy)return;
  trial=name;tab='summary';get('export').value='packet';
  const {r,d}=state();
  if(r){
   get('group').innerHTML=entries(groups35).map(([k,v])=>option(k,v)).join('');
   get('mem').innerHTML=r.dimensions.map(m=>option(m.memberId,m.memberId)).join('');
   const issue=endEvents(r)[0];focusCase(issue?.index??0);
   get('mem').value=issue?.memberId??'C100';get('axis').value=issue?.axis??'Mz';
   if(!matches35(r))status('저장된 검증값과 다릅니다. 원본과 계산 버전을 확인하세요.',true);
   else status(d?'정밀 계산 완료 · 검토 필요':'100개 조합 계산 완료 · 검토 필요');
  }else status('브라우저에서 계산합니다. 현재 편집 중인 모델은 유지됩니다.');
  update();draw(true);
 }

 function finish(){
  busy?.worker.terminate();busy=null;
  if(!disposed)update();
 }
 function start(depth){
  if(busy||disposed)return;
  const request=request35(trial,depth);
  const fail=e=>{finish();status('검토 중단 · '+(e?.message||'계산기를 시작하지 못했습니다.'),true);};
  try{
   const worker=new target.Worker(new URL('./worker.js',import.meta.url),{type:'module'});
   busy={worker,depth};update();get('bar').removeAttribute('value');
   status(depth==='stations'?'배근과 접합부 형상을 확인 중입니다. 수 분이 걸릴 수 있습니다.':'골조 강성을 조립하고 있습니다.');
   worker.onerror=e=>{if(busy?.worker===worker){e.preventDefault();fail(e);}};
   worker.onmessageerror=()=>{if(busy?.worker===worker)fail(Error('결과 전송 오류'));};
   worker.onmessage=({data})=>{
    if(disposed||busy?.worker!==worker)return;
    try{
     if(data.type==='progress'){
      const extra=depth==='stations'?1:0;
      get('bar').max=data.total;get('bar').value=data.done;
      status((extra?'정밀 검토 ':'골조 검토 ')+(data.done-extra)+' / 100 · '+(data.comboId==='GEOMETRY'?'배근 형상 확인':label35(data)));
      return;
     }
     if(data.type!=='result')throw Error(data.message);
     const q=data.result,r=depth==='frame'?q:state().r,d=depth==='stations'?q:null;
     if(q.sourceHash!==request.sourceHash||q.trial!==trial)throw Error('입력 모델 불일치');
     bind35(r,d);
     const prior=state();cache.set(trial,{r,d});
     try{finish();select(trial);if(d){tab='strength';draw(true);}}
     catch(e){cache.set(trial,prior);throw e;}
    }catch(e){fail(e);}
   };
   worker.postMessage(request);
  }catch(e){fail(e);}
 }
 get('group').onchange=()=>{caseList();draw();};
 for(const id of ['mem','axis','case'])get(id).onchange=()=>draw();
 get('run').onclick=()=>start('frame');get('deep').onclick=()=>start('stations');
 get('cancel').onclick=()=>{finish();status('계산을 중단했습니다. 완료된 결과만 보관합니다.');};
 if(close)get('close').onclick=close;
 get('copy').onclick=async()=>{
  try{await target.navigator.clipboard.writeText(get('request').textContent);get('copy').textContent='복사 완료';}
  catch{get('copy').textContent='위 요청을 직접 복사하세요';}
 };
 get('save').onclick=()=>{
  try{
   const {r,d}=state(),kind=get('export').value;
   if(kind==='packet')save('review.json',JSON.stringify(packet35(r,d),null,2),'application/json');
   else save(kind+'.csv',csv35(r,d,kind),'text/csv;charset=utf-8');
  }catch(e){status(e.message,true);}
 };
 get('print').onclick=()=>{if(report)paper.contentWindow.print();};
 get('html').onclick=async()=>{
  try{const current=report,html=await standaloneReport(current);if(current===report&&!disposed)save('danb.html',html,'text/html;charset=utf-8');}
  catch(e){status(e.message,true);}
 };
 root.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||b.disabled)return;
  const d=b.dataset;
  if(d.trial)select(d.trial);
  if(d.tab){tab=d.tab;draw(true);}
  if(d.case!=null){
   focusCase(Number(d.case));
   if(d.member){get('mem').value=d.member;get('axis').value=d.axis;}
   draw(true);get('case').focus({preventScroll:true});
  }
 });
 select(trial);
 return ()=>{disposed=true;finish();clearPaper();observer.disconnect();cache.clear();};
}
