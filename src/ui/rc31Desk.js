import {detailMargins,marginNotes} from '../design/rc31/detailMargins.js';
import {standaloneReport} from '../report/danb/reportKit.js';
import {detailLabels} from '../design/rc31/rc34Files.js';
import {candidatePanel,candidateStyle,showCandidate,reportChapters} from './rc34Desk.js';
import {RC34_REQUEST} from '../design/rc31/workflow.js';
import {rc31Book,rc31Files} from '../design/rc31/exports.js';
import {openItems} from '../design/rc31/openItems.js';
import {rc31CheckLabel} from '../report/danb/rc31Report.js';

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
  details.review{border-top:1px solid #d9e5ed;padding-top:10px}details.review summary{font-weight:650;color:#174d69}
  select{max-width:100%;font-weight:500}label{font-size:13px}
  details.review p{font-variant-numeric:tabular-nums;background:#f3f7fa;border-radius:7px;padding:10px;white-space:pre-line;overflow-wrap:anywhere;font-size:13px}
  #qReading{border-left:3px solid #20776e}#causeReading{border-left:3px solid #c78431}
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
  ${candidateStyle}
 </style>
 <section><header><strong>3층 RC 탄성설계</strong><button id="html" disabled>HTML 저장</button><button id="print" disabled>인쇄 · PDF</button><button id="close">닫기</button></header>
 <main><aside>
 <b>독립 검증 예제</b><p>기둥 18개 · 보 21개<br>접합부 18곳 · 독립기초 6곳</p>
 <small>현재 작업은 그대로 두고 별도 모델을 만듭니다. 토질·재료·하중은 예제의 가정값입니다.</small>
 <a id="rc39" href="${new URL('./rc39/index.html',import.meta.url).href}" target="_blank" rel="noopener noreferrer" style="display:block;color:#006d67;font-size:13px;font-weight:700;margin:8px 0">C39 · 배근 공차와 전단·기초 검토 · 단비 계산서 ↗</a>
 <a id="rc38" href="${new URL('./rc38/index.html',import.meta.url).href}" target="_blank" rel="noopener noreferrer" style="display:block;color:#006d67;font-size:13px;font-weight:700;margin:8px 0">C38 · 접합부 재배근과 1.4배 추적 · 단비 계산서 ↗</a>
 <a id="rc37" href="${new URL('./rc37/index.html',import.meta.url).href}" target="_blank" rel="noopener noreferrer" style="display:block;color:#006d67;font-size:13px;font-weight:700;margin:8px 0">1.4배 판정 · 접합부 18곳 · 단비 계산서 ↗</a>
 <button id="rc35">횡구속 · 2차 해석 비교</button>
 <button id="book">초기 모델 저장</button>
 <button class="primary" id="run">설계 · 자동보완 · 재해석</button>
 <button id="stop" hidden>계산 중단</button>
 <progress id="bar" aria-label="검토 진행률" max="329" value="0" hidden></progress>
 <p id="status" role="status" aria-live="polite">준비됨</p>
 ${candidatePanel}
 <details id="linear" class="review" hidden><summary>1차 해석 · 층별 안정지수</summary>
 <label>검토안<select id="linearPass"><option value="trial">보완안</option><option value="before">초기안</option></select></label>
 <label>층·방향<select id="floor"></select></label>
 <label>강도 조합<select id="linearCombo"></select></label>
 <p id="qReading" role="status"></p>
 <p id="detailReading"></p>
 <small>포락값은 이 예제의 횡하중 패턴에 한합니다. 횡전단이 없는 조합의 Q는 산정할 수 없습니다. 2차 해석 NG는 유지합니다.</small>
 </details>
 <details id="zones" class="review" hidden><summary>2차 모멘트 초과 구간</summary>
 <label>검토안<select id="phase"><option value="selected">선택안</option><option value="before">초기안</option></select></label>
 <label>초과 위치<select id="kind"><option value="all">전체 · 폭이 큰 순서</option><option value="end">물리적 단부</option><option value="root">1차 영점 포함</option><option value="other">기타 내부 구간</option></select></label>
 <label>부재<select id="member"></select></label>
 <label>조합 · 축 · 폭<select id="zone"></select></label>
 <p id="measure" role="status"></p>
 <small>시작 절점 기준 거리입니다. 영점을 포함한 구간도 NG에 포함합니다.</small>
 </details>
 <details id="causes" class="review" hidden><summary>종합판정 보류 원인</summary>
 <label>선택안 해석 경로<select id="path"><option value="direct">2차 해석</option><option value="linear">1차 해석</option></select></label>
 <label>검토 항목<select id="cause"></select></label>
 <label>대상별 건수<select id="entity"></select></label>
 <p id="causeReading" role="status"></p>
 <small>하나의 종합판정에 원인이 여러 개일 수 있습니다. 항목별 건수를 합산하지 마세요.</small>
 </details>
 <div id="files" hidden><label>근거 자료<select id="file"></select></label><button id="download">선택 자료 저장</button></div>
 <small>컴퓨터에서 직접 계산하므로 시간이 걸립니다. 창을 닫으면 실행을 중단합니다.</small>
 <details><summary>AI 작업 요청 보기</summary><pre id="request"></pre><button id="copy">요청 복사</button></details>
 </aside><div id="paper"><div id="intro" tabindex="0" role="region" aria-label="검토 절차와 제한 사항"><h2>3층 골조를 한 번에 검토합니다</h2>
 <div><b>01　하중조합별 탄성 2차 해석</b><p>강도 18개와 사용하중 3개 조합에서 변위·반력·부재력을 구합니다.</p></div>
 <div><b>02　배근과 접합부·기초 검토</b><p>강도·사용성·정착·철근 간섭과 기초의 지반 조건을 구분해 확인합니다.</p></div>
 <div><b>03　보완안 검증과 단비 계산서</b><p>보와 기초 배근, 단부 확대에 따른 기둥 단면을 조정합니다. 새 NG나 검토 누락이 생기면 초기안을 유지합니다.</p></div>
 <div><b>04　1차 해석 적용 조건과 비교</b><p>별도 1차 해석으로 층별 안정지수와 기둥 양축 세장비를 확인하고 두 경로의 보류 원인을 비교합니다.</p></div>
 <div><b>05　추가 상세 후보와 독립 검산</b><p>수정 후보를 재해석하고 KDS 검토와 사전 OpenSees 기록을 대조합니다. 횡보강·접합부·기초 제안은 별도 검토 대상으로 남깁니다.</p></div>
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
 function showStudy(packet,study){
  get('detailReading').textContent=marginNotes(detailMargins(packet,study)).map(([k,v])=>k+'  '+v).join('\n');
  const fill=(id,pairs)=>get(id).replaceChildren(...pairs.map(([k,v])=>new target.Option(v,k)));
  const fixed=(v,n=6)=>v==null?'산정 불가':v.toFixed(n);
  const screen=()=>study[get('linearPass').value].screen;
  const atFloor=r=>r.level+r.axis===get('floor').value;
  const readings=()=>{
   const sc=screen(),r=sc.stories.find(p=>atFloor(p)&&p.comboId===get('linearCombo').value);
   const column=sc.columns.find(c=>c.axis===r.axis&&c.memberId.startsWith('C'+r.level));
   const floor=sc.diaphragms.find(f=>f.comboId===r.comboId&&f.level===r.level);
   get('qReading').textContent=[
    'Q  '+fixed(r.q)+'  /  0.05', '별도 포락값  '+fixed(r.envelope),
    'ΣPu  '+fixed(r.sumPu,3)+' kN','층전단력  '+fixed(r.shear,3)+' kN',
    '횡력 변위  '+fixed(r.drift*1000,5)+' mm','중력 변위  '+fixed(r.gravityDrift*1000,5)+' mm',
    '층고  '+fixed(r.height,2)+' m','세장비  '+fixed(column.slenderness,3)+'  /  22',
    '최대 바닥 구속력  '+fixed(floor.maxForce,3)+' kN','막·수집재 설계 미검토',
    '장주효과 생략 조건  '+(sc.eligible?'충족 · 적용성 검토 필요':'검토 필요')
   ].join('\n');
  };
  const combos=()=>{
   const rows=screen().stories.filter(atFloor).sort((a,b)=>(b.q??-1)-(a.q??-1));
   fill('linearCombo',rows.map(r=>[r.comboId,r.comboId+' · '+fixed(r.q)]));readings();
  };
  get('linearPass').value='trial';
  fill('floor',screen().floors.map(f=>[f.level+f.axis,f.level+'층 · '+f.axis]));
  const peak=screen().stories.reduce((a,b)=>(a.q??-1)>=(b.q??-1)?a:b);
  get('floor').value=peak.level+peak.axis;
  get('linearPass').onchange=get('floor').onchange=combos;
  get('linearCombo').onchange=readings;
  combos();
  let open,rows;
  const detail=()=>{
   const items=rows.filter(c=>c.entityId===get('entity').value);
   get('causeReading').textContent=[
    '종합 보류  부재 '+open.counts.member+'건 · 기초 '+open.counts.footing+'건',
    '선택 대상  '+items.length+'건 · NG '+items.filter(c=>c.failed).length+'건',
    '방법 검토  '+items.filter(c=>c.review).length+'건',
    ...items.map(c=>c.comboId+'  '+c.status)
   ].join('\n');
  };
  const group=()=>{
   rows=open.causes.filter(c=>c.checkId===get('cause').value);
   const counts=new Map();
   for(const c of rows)counts.set(c.entityId,(counts.get(c.entityId)??0)+1);
   fill('entity',[...counts].map(([id,n])=>[id,id+' · '+n+'건']));detail();
  };
  const refresh=()=>{
   open=openItems((get('path').value==='linear'?study:packet)[packet.selected]);
   fill('cause',open.groups.map(g=>[g.checkId,rc31CheckLabel(g.checkId)+' · '+g.count+'건']));
   group();
  };
  get('path').value='direct';get('path').onchange=refresh;
  get('cause').onchange=group;get('entity').onchange=detail;
  refresh();get('linear').hidden=get('causes').hidden=false;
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
  get('candidate').hidden=true;get('chapter').disabled=true;get('chapter').replaceChildren();
  for(const id of ['zones','linear','causes','detail']){get(id).hidden=true;get(id).open=false;}
  for(const id of ['phase','kind','member','zone','linearPass','floor','linearCombo','path','cause','entity','domain','subject','scenario','chapter'])get(id).onchange=null;
  frame.onload=null;frame.hidden=true;frame.removeAttribute('srcdoc');get('intro').hidden=false;
  get('html').disabled=get('print').disabled=true;
 }
 const failure=error=>{end();clear();status('검토 중단 · '+String(error?.message||error).slice(0,260));};
 get('close').onclick=()=>dialog.close();
 get('stop').onclick=()=>{end();status('계산을 중단했습니다. 진행 중인 결과는 저장되지 않았습니다.');};
 get('rc35').onclick=async()=>{
  try{const {openRc35}=await import('./rc35/open.js');if(dialog.open)openRc35(target);}
  catch(e){status('횡구속 검토를 열 수 없습니다. '+e.message);}
 };
 get('book').onclick=()=>{try{save(target,'before-book.json',JSON.stringify(rc31Book()));}catch(e){status(e.message);}};
 get('request').textContent=JSON.stringify(RC34_REQUEST,null,2);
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
      const labels={analysis:'2차 해석',geometry:'철근 형상 검토',checks:'2차 상세 검토',linear:'1차 해석',
       'linear-geometry':'1차 형상 검토','linear-checks':'1차 상세 검토',magnification:'기둥 양축 확대와 보 검산',
       stability:'기하강성 및 횡구속 검토','column-service':'기둥 변형과 균열 검토',eccentricity:'지진 편심 검토',
       'physical-detail':'교대 횡보강 간격 검토','joint-probable':'접합부와 예상 내력 검토',redistribution:'부재력 재분배',
       cuts:'초과 위치별 동시 검산',footing:'기초 접지와 공차 검토',contact:'압축 접촉 검토',
       'base-seismic':'지진 편심 추가 재해석','base-option':'대안 기초 강도 검토','detail-finished':'단비 계산서 준비'};
      const offsets={analysis:190,geometry:211,checks:211,linear:232,'linear-geometry':264,
       'linear-checks':264,magnification:285,stability:286,'column-service':287,eccentricity:288,
       'physical-detail':300,'joint-probable':301,redistribution:302,cuts:303,footing:304,contact:305,'base-seismic':306,'base-option':323,'detail-finished':328};
      const offset=pass==='detail'?offsets[stage]:stage.startsWith('linear')?
       84+(pass==='trial'?53:0)+(stage==='linear'?0:32):(pass==='trial'?42:0)+(stage==='analysis'?0:21);
      get('bar').value=Math.max(get('bar').value,offset+done);
      const phase=pass==='detail'?'상세 후보':pass==='trial'?'보완안':'초기안';
      status(phase+' · '+labels[stage]+(total>1?' '+done+' / '+total:'')+'\n'+(comboId||''));return;
     }
     const packet=data.packet,summary=packet[packet.selected].summary;
     const html=await standaloneReport(data.report,{preview:true});
     if(active!==worker)return;
     const study=data.study,first=study[packet.selected];
     end();report=data.report;files=rc31Files(packet,study,data.detail);
     ['초기 모델','선택 모델','2차 초기 검토표 CSV','2차 선택 검토표 CSV','2차 지반 검토 요청','2차 전체 검토 결과','안정성 초과 구간 CSV',
      '1차 전체 검토 결과','1차 초기 검토표 CSV','1차 보완 검토표 CSV','층별 안정지수 CSV','1차 지반 검토 요청','종합 보류 원인 CSV',...detailLabels
     ].forEach((label,i)=>get('file').add(new target.Option(label,String(i))));
     showStudy(packet,study);
     showIntervals(packet);
     showCandidate(target,get,data.detail,rc31CheckLabel);
     get('file').value='1';get('files').hidden=false;
     const st=packet[packet.selected].stability;
     status((packet.selected==='trial'?'보완안 채택':'초기안 유지')+' · 2차 NG '+summary.counts.NG+'건\n미완료 '+summary.incomplete+'건 · 설계 전달 차단\n단부 초과 '+packet.before.stability.ends.length+' → '+st.ends.length+'곳 · 영점 포함 '+st.firstZeroIntervals+'개 구간\n1차 NG '+first.summary.counts.NG+'건 · 미완료 '+first.summary.incomplete+'건\n최대 Q '+first.screen.maxQ.toFixed(6)+' · 세장비 '+first.screen.maxSlenderness.toFixed(2));
     frame.onload=async()=>{
      try{
       const pdf=frame.contentDocument;await pdf.fonts.ready;
       if(data.report!==report)return;
       const pages=[...pdf.querySelectorAll('.page')];
       if(pages.length!==report.pages.length||pages.some(p=>p.scrollWidth>p.clientWidth+1||p.offsetHeight>1120||
         [...p.children].some(c=>!c.classList.contains('pfoot')&&c.getBoundingClientRect().bottom>p.querySelector('.pfoot').getBoundingClientRect().top-3))||
         [...pdf.fonts].some(f=>f.status==='error'))throw Error('REPORT_LAYOUT_OVERFLOW');
       reportChapters(target,get,pages);
       get('print').disabled=get('html').disabled=false;
      }catch(e){status('인쇄 전 용지 확인 필요 · '+e.message);}
     };
     get('intro').hidden=true;frame.hidden=false;resize();frame.srcdoc=html;
    }catch(e){failure(e);}
   };
   worker.postMessage(RC34_REQUEST);
  }catch(e){failure(e);}
 };
 get('print').onclick=()=>frame.contentWindow.print();
 get('html').onclick=async()=>{try{const current=report,text=await standaloneReport(current);if(current===report)save(target,'danb.html',text);}catch(e){status(e.message);}};
 get('download').onclick=()=>{try{const [name,make]=files[Number(get('file').value)];save(target,name,make());}catch(e){status(e.message);}};
 dialog.addEventListener('close',()=>{end();clear();observer.disconnect();dialog.remove();},{once:true});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 doc.body.append(dialog);dialog.showModal();
}
