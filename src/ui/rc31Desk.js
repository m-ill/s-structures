import {standaloneReport} from '../report/danb/reportKit.js';
import {RC31_REQUEST} from '../design/rc31/workflow.js';
import {rc31Book,rc31Files} from '../design/rc31/exports.js';

function save(target,name,value){
 const blob=new Blob([value],{type:name.endsWith('html')?'text/html;charset=utf-8':name.endsWith('csv')?'text/csv;charset=utf-8':'application/json'});
 const a=target.document.createElement('a');
 a.href=target.URL.createObjectURL(blob);a.download='RC31-'+name;a.click();
 target.setTimeout(()=>target.URL.revokeObjectURL(a.href),30000);
}

export function openRc31(target){
 const doc=target.document,dialog=doc.createElement('dialog');
 dialog.setAttribute('aria-label','3층 RC 탄성설계');
 dialog.style.cssText='width:min(1180px,96vw);height:92vh;max-height:95vh;max-width:98vw;border:0;padding:0;border-radius:12px;margin:auto;background:white;color:#183149';
 const body=doc.createElement('div');body.style.height='100%';dialog.append(body);
 const root=body.attachShadow({mode:'open'});
 root.innerHTML=`<style>
  *{box-sizing:border-box} [hidden]{display:none!important}
  section{height:100%;display:grid;grid-template-rows:auto minmax(0,1fr);font:14px/1.55 system-ui,sans-serif;word-break:keep-all}
  header{display:flex;align-items:center;gap:9px;padding:12px 16px;border-bottom:1px solid #dae4eb;flex-wrap:wrap}
  header strong{font-size:16px;margin-right:auto}main{display:grid;grid-template-columns:290px minmax(0,1fr);min-height:0}
  aside{min-height:0;padding:17px;overflow:auto}button,select{font:inherit;font-weight:600;padding:8px 12px;color:#143854;background:white;border:1px solid #bad0dd;border-radius:7px;cursor:pointer}
  button:disabled{opacity:.5;cursor:default}button:hover:enabled{border-color:#216b92}button.primary{background:#114968;border-color:#114968;color:#fff}
  aside button,aside select,progress{width:100%;margin:4px 0}p{margin:9px 0 14px}small{display:block;color:#516577;line-height:1.65}
  pre{white-space:pre-wrap;word-break:break-all;font:12px/1.6 monospace}
  #status{font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere}#paper{position:relative;overflow:hidden;background:#e8eef3}
  #zones{border-block:1px solid #d9e5ed;padding:10px 0}#zones summary{font-weight:650;color:#174d69}
  #zones select{max-width:100%;font-weight:500}#zones label{font-size:13px}
  #measure{font-variant-numeric:tabular-nums;background:#f3f7fa;border-radius:7px;padding:10px;white-space:pre-line;overflow-wrap:anywhere;font-size:13px}
  #intro{height:100%;max-width:540px;padding:28px;margin:0 auto;overflow:auto;align-content:safe center}#intro h2{font-size:24px;letter-spacing:-.8px}
  #intro div{margin:14px 0;padding:15px 0;border-top:1px solid #c3d2dd}
  iframe{border:0;transform-origin:0 0}summary{cursor:pointer}details{margin:16px 0}
  @media(max-width:760px){
   main{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,45%) minmax(0,55%)}
   header{padding:9px;gap:5px}header strong{font-size:14px}
   button{font-size:12px;padding:7px}aside{font-size:13px;padding:10px 12px}aside p{margin:5px 0}
   #run:disabled{width:calc(66% - 3px)}#stop{width:calc(34% - 3px)}details{margin:6px 0}
   #intro{padding:10px 16px}#intro h2{font-size:18px;margin:0 0 10px}
   #intro div{margin:4px 0;padding:6px 0 2px}#intro p{margin:4px 0 6px}
  }
  @media(max-width:360px){header strong{flex-basis:100%}header #close{margin-left:auto}}
 </style>
 <section><header><strong>3층 RC 탄성설계</strong><button id="html" disabled>HTML 저장</button><button id="print" disabled>인쇄 · PDF</button><button id="close">닫기</button></header>
 <main><aside>
 <b>독립 검증 예제</b><p>기둥 18개 · 보 21개<br>접합부 18곳 · 독립기초 6곳</p>
 <small>현재 작업은 그대로 두고 별도 모델을 만듭니다. 토질·재료·하중은 예제의 가정값입니다.</small>
 <button id="book">초기 모델 저장</button>
 <button class="primary" id="run">설계 · 자동보완 · 재해석</button>
 <button id="stop" hidden>계산 중단</button>
 <progress id="bar" max="84" value="0" hidden></progress>
 <p id="status" role="status" aria-live="polite">준비됨</p>
 <details id="zones" hidden><summary>2차 모멘트 초과 구간</summary>
 <label>검토안<select id="phase"><option value="selected">선택안</option><option value="before">초기안</option></select></label>
 <label>초과 위치<select id="kind"><option value="all">전체 · 폭이 큰 순서</option><option value="end">물리적 단부</option><option value="root">1차 영점 포함</option><option value="other">기타 내부 구간</option></select></label>
 <label>부재<select id="member"></select></label>
 <label>조합 · 축 · 폭<select id="zone"></select></label>
 <p id="measure" role="status"></p>
 <small>시작 절점 기준 거리입니다. 영점을 포함한 구간도 NG에 포함합니다.</small>
 </details>
 <div id="files" hidden><label>근거 자료<select id="file"></select></label><button id="download">선택 자료 저장</button></div>
 <small>컴퓨터에서 직접 계산하므로 시간이 걸립니다. 창을 닫으면 실행을 중단합니다.</small>
 <details><summary>AI 작업 요청 보기</summary><pre id="request"></pre><button id="copy">요청 복사</button></details>
 </aside><div id="paper"><div id="intro" tabindex="0" role="region" aria-label="검토 절차와 제한 사항"><h2>3층 골조를 한 번에 검토합니다</h2>
 <div><b>01　하중조합별 탄성 2차 해석</b><p>강도 18개와 사용하중 3개 조합에서 변위·반력·부재력을 구합니다.</p></div>
 <div><b>02　배근과 접합부·기초 검토</b><p>강도·사용성·정착·철근 간섭과 기초의 지반 조건을 구분해 확인합니다.</p></div>
 <div><b>03　보완안 검증과 단비 계산서</b><p>보와 기초 배근, 단부 확대에 따른 기둥 단면을 조정합니다. 새 NG나 검토 누락이 생기면 초기안을 유지합니다.</p></div>
 <small>부재 확대 한계와 미확인 지반 조건은 별도 검토가 필요합니다. 설계 승인용 자료로 사용할 수 없습니다.</small>
 </div><iframe sandbox="allow-same-origin allow-modals" title="단비 3층 RC 계산서" hidden></iframe></div></main></section>`;
 const get=id=>root.getElementById(id),frame=root.querySelector('iframe');
 const status=text=>{get('status').textContent=text;};
 function showIntervals(packet){
  const choose=(id,options)=>{
   get(id).replaceChildren(...options.map(([value,label])=>new target.Option(label,value)));
   get(id).disabled=!options.length;
  };
  let items=[],list=[];
  const mm=x=>(1000*x).toFixed(4);
  function detail(){
   const z=list[Number(get('zone').value)];
   get('measure').textContent=z?[
    z.id+' · '+z.combo+' · '+z.axis+' · NG',
    mm(z.start)+' ~ '+mm(z.end)+' mm',
    '구간 폭 '+mm(z.width)+' mm',
    '1차 영점 '+(z.firstZero?mm(z.firstZeroX)+' mm':'미포함'),
    '최대 초과 위치 '+mm(z.x)+' mm',
    '1차 '+z.firstOrder.toFixed(7)+' kN·m',
    '2차 '+z.secondOrder.toFixed(7)+' kN·m',
    '초과량 '+z.maxExcess.toFixed(7)+' kN·m'
   ].join('\n'):'해당 위치의 초과 구간이 없습니다.';
  }
  function byMember(){
   list=items.filter(z=>z.id===get('member').value);
   choose('zone',list.map((z,i)=>[String(i),z.combo+' · '+z.axis+' · '+mm(z.width)+' mm']));
   detail();
  }
  function refresh(){
   const run=packet[get('phase').value==='before'?'before':packet.selected],kind=get('kind').value;
   items=run.rows.flatMap(r=>(r.moments??[]).flatMap(m=>m.diagnostic.intervals.map(z=>({
    ...z,id:r.entityId,axis:m.axis,combo:r.comboId,width:z.end-z.start
   })))).filter(z=>kind==='all'||(kind==='end'?z.physicalEnd:kind==='root'?z.firstZero:!z.physicalEnd&&!z.firstZero))
    .sort((a,b)=>b.width-a.width);
   const counts=new Map();
   for(const z of items)counts.set(z.id,(counts.get(z.id)??0)+1);
   choose('member',[...counts].map(([id,n])=>[id,id+' · '+n+'개 구간']));
   byMember();
  }
  get('phase').value='selected';get('kind').value='all';
  get('phase').onchange=get('kind').onchange=refresh;
  get('member').onchange=byMember;get('zone').onchange=detail;
  get('zones').hidden=false;refresh();
 }
 const resize=()=>{
  const {clientWidth:w,clientHeight:h}=get('paper'),scale=Math.min(1,w/836);
  if(w&&h)frame.style.cssText='width:'+Math.max(w,836)+'px;height:'+Math.floor(h/scale)+'px;transform:scale('+scale+')';
 };
 let worker,report,files=[];
 const observer=new target.ResizeObserver(resize);observer.observe(get('paper'));
 function end(){
  worker?.terminate();worker=null;get('run').disabled=false;get('stop').hidden=true;get('bar').hidden=true;
 }
 function clear(){
  report=null;files=[];get('file').replaceChildren();get('files').hidden=true;
  get('zones').hidden=true;get('zones').open=false;
  for(const id of ['phase','kind','member','zone'])get(id).onchange=null;
  frame.onload=null;frame.hidden=true;frame.removeAttribute('srcdoc');get('intro').hidden=false;
  get('html').disabled=get('print').disabled=true;
 }
 const failure=error=>{end();clear();status('검토 중단 · '+String(error?.message||error).slice(0,260));};
 get('close').onclick=()=>dialog.close();
 get('stop').onclick=()=>{end();status('계산을 중단했습니다. 진행 중인 결과는 저장되지 않았습니다.');};
 get('book').onclick=()=>{try{save(target,'before-book.json',JSON.stringify(rc31Book()));}catch(e){status(e.message);}};
 get('request').textContent=JSON.stringify(RC31_REQUEST,null,2);
 get('copy').onclick=async()=>{try{await target.navigator.clipboard.writeText(get('request').textContent);get('copy').textContent='복사 완료';}catch{get('copy').textContent='위 요청을 직접 복사하세요';}};
 get('run').onclick=()=>{
  clear();get('run').disabled=true;get('stop').hidden=get('bar').hidden=false;get('bar').value=0;
  status('초기 모델을 준비하고 있습니다.');
  try{
   worker=new target.Worker(new URL('./rc31Worker.js',import.meta.url),{type:'module'});
   const active=worker;
   worker.onerror=()=>{if(active===worker)failure('RC31_WORKER_FAILED');};
   worker.onmessage=async({data})=>{
    if(active!==worker)return;
    try{
     if(data.error)throw Error(data.error);
     if(data.progress){
      const {pass,stage,done,total,comboId}=data.progress;
      get('bar').value=(pass==='trial'?42:0)+(stage==='analysis'?0:21)+done;
      status((pass==='trial'?'보완안':'초기안')+' · '+({analysis:'2차 해석',geometry:'철근 형상 검토',checks:'상세 검토'})[stage]+' '+done+' / '+total+'\n'+(comboId||''));return;
     }
     const packet=data.packet,summary=packet[packet.selected].summary;
     const html=await standaloneReport(data.report,{preview:true});
     if(active!==worker)return;
     end();report=data.report;files=rc31Files(packet);
     ['초기 모델','선택 모델','초기 검토표 CSV','선택 검토표 CSV','지반 검토 요청','전체 검토 결과','안정성 초과 구간 CSV'].forEach((label,i)=>get('file').add(new target.Option(label,String(i))));
     showIntervals(packet);
     get('file').value='1';get('files').hidden=false;
     const st=packet[packet.selected].stability;
     status((packet.selected==='trial'?'보완안 채택':'초기안 유지')+' · NG '+summary.counts.NG+'건\n미완료 '+summary.incomplete+'건 · 설계 전달 차단\n단부 초과 '+packet.before.stability.ends.length+' → '+st.ends.length+'곳 · 영점 포함 '+st.firstZeroIntervals+'개 구간');
     frame.onload=async()=>{
      try{
       const pdf=frame.contentDocument;await pdf.fonts.ready;
       if(data.report!==report)return;
       const pages=[...pdf.querySelectorAll('.page')];
       if(pages.length!==report.pages.length||pages.some(p=>p.scrollWidth>p.clientWidth+1||p.offsetHeight>1120||
         [...p.children].some(c=>!c.classList.contains('pfoot')&&c.getBoundingClientRect().bottom>p.querySelector('.pfoot').getBoundingClientRect().top-3))||
         [...pdf.fonts].some(f=>f.status==='error'))throw Error('REPORT_LAYOUT_OVERFLOW');
       get('print').disabled=get('html').disabled=false;
      }catch(e){status('인쇄 전 용지 확인 필요 · '+e.message);}
     };
     get('intro').hidden=true;frame.hidden=false;resize();frame.srcdoc=html;
    }catch(e){failure(e);}
   };
   worker.postMessage(RC31_REQUEST);
  }catch(e){failure(e);}
 };
 get('print').onclick=()=>frame.contentWindow.print();
 get('html').onclick=async()=>{try{const current=report,text=await standaloneReport(current);if(current===report)save(target,'danb.html',text);}catch(e){status(e.message);}};
 get('download').onclick=()=>{try{const [name,make]=files[Number(get('file').value)];save(target,name,make());}catch(e){status(e.message);}};
 dialog.addEventListener('close',()=>{end();clear();observer.disconnect();dialog.remove();},{once:true});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 doc.body.append(dialog);dialog.showModal();
}
