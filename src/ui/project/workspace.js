import {renderDetails,saveDetail,saveGarage} from './garageDetails.js';
import {garageOverview,garageEdits,garageLoads,updateZone} from './garageUI.js';
import {stableHash} from '../../core/stableHash.js';
import {checkRequest,modelHash,requireProject as ensure} from '../../design/project/contract.js';
import {defaultSelection} from '../../design/project/workflow.js';
import {projectPanel} from './panel.js';
import {readProject,acceptReplay} from './files.js';
import {createDraft,compile,example,help,nextDraft,newReview} from './form.js';
import {loadEditor,changeEditor,editTarget,updateBasis} from './inputs.js';
import {overview} from './views.js';
import {review,save} from './review.js';
import {problem as describe,progressText} from './messages.js';

export function projectWorkspace(target){
 const doc=target.document,dialog=doc.createElement('dialog'),host=doc.createElement('div');
 dialog.id='ssProjectWorkflow';
 dialog.setAttribute('aria-label','프로젝트 설계');
 dialog.style.cssText='width:min(1440px,97vw);height:94vh;max-width:99vw;max-height:98vh;margin:auto;padding:0;border:0;border-radius:12px;background:white;box-shadow:0 15px 60px #15294150';
 host.style.height='100%';
 const root=host.attachShadow({mode:'open'}),get=id=>root.getElementById(id);
 root.innerHTML=projectPanel;
 dialog.append(host);doc.body.append(dialog);
 const display=get('display'),tabs=[...root.querySelectorAll('[data-view]')];
 const status=(msg,tone='')=>{get('status').textContent=msg;get('status').dataset.tone=tone;};
 const model=()=>target.SStructuresEngine?.getCurrentModel?.();
 const session=()=>target.SStructuresSelection?.session?.()?.sessionId;
 let draft,run,live,job,serial=0,drawing=0,active,rawPending=false,reading=false;
 const result=review(target,get,{fresh,status,problem});
 function fresh(){
  ensure(dialog.open&&draft,'PROJECT_REVIEW_REQUIRED');
  ensure(!live||live.session===session()&&live.hash===stableHash(model()),'PROJECT_SOURCE_CHANGED');
 }
 function problem(e){
  if((e.code||e.message)==='PROJECT_SOURCE_CHANGED')reset();
  status(describe(e),'error');
 }
 function handle(fn){
  return event=>{try{fn(event);}catch(e){problem(e);}};
 }
 function compact(hide){
  get('shell').classList.toggle('compact',hide);
  get('toggle').textContent=hide?'설정 펼치기':'설정 접기';
  get('toggle').setAttribute('aria-expanded',String(!hide));
 }
 function available(){
  const busy=!!job||reading,replay=!!draft?.replay;
  get('shell').classList.toggle('ready',!!run);
  for(const key of ['live','bay','three','garage','load'])get(key).disabled=busy;
  for(const key of ['copy','ledger','html','print'])get(key).disabled=!run||busy;
  get('settings').inert=!!run||replay||busy||!draft;
  get('settings').setAttribute('aria-disabled',String(get('settings').inert));
  get('work').inert=busy;
  get('stop').hidden=!busy;
  get('progress').hidden=!busy;
  get('run').hidden=busy;
  get('run').disabled=!draft;
  get('run').textContent=run?(replay?'선택 개정에서 계속':'원래 조건 수정'):replay?'저장 결과 재현':'설계 검토 실행';
  get('request').disabled=!draft||busy;
  get('rebase').hidden=!replay||!!run||busy;
  get('choice').hidden=get('next').hidden=!run;
  for(const tab of tabs)tab.disabled=!draft||!run&&(replay?tab.dataset.view!=='overview':
   !['overview','loads','edits'].includes(tab.dataset.view));
  get('foot').textContent=run?'저장·출력은 위에서 선택한 개정을 따릅니다.':'입력은 이 기기에서만 처리합니다.';
 }
 function checkApplied(){ensure(!rawPending,'PROJECT_BASIS_PENDING');}
 function paint(key='overview',paperAction='paper'){
  checkApplied();
  if(!draft)return;
  if(run)fresh();
  active=key;
  for(const tab of tabs)tab.setAttribute('aria-pressed',String(key===tab.dataset.view));
  display.hidden=key==='paper';
  get('paper').hidden=key!=='paper';
  display.scrollTop=0;
  if(run){
   if(key==='paper')result.output(paperAction);
   else result.show(key,drawing);
  }else if(draft.req.garage){
   display.innerHTML=key==='loads'?garageLoads(draft.req):key==='edits'?garageEdits(draft.req):
    garageOverview({...draft.req,context:{name:get('name').value}},null,drawing);
  }else if(key==='overview'){
   display.innerHTML=overview({...draft.req,basis:{mode:get('loadMode').value},context:{name:get('name').value}},null,null,drawing);
   if(draft.replay)display.querySelector('.inline')?.remove();
  }else if(key==='loads'){
   display.innerHTML=loadEditor(draft.req.model,get('loadMode').value==='derive'?draft.derived:{mode:'external'},draft.req.seedRequest);
  }else if(key==='edits')display.innerHTML=changeEditor(draft.edits);
 }
 function reset(){
  run=null;
  result.clear();
  rawPending=false;
  available();
  display.replaceChildren();
  if(draft)paint();
 }
 function stop(){
  serial++;
  job?.terminate();
  job=null;
  reading=false;
  available();
 }
 function select(kind,source,seed){
  stop();
  live=draft=null;
  drawing=0;
  reset();
  compact(false);
  get('settings').scrollTop=0;
  for(const k of ['live','bay','three','garage','load'])get(k).setAttribute('aria-pressed',String(kind===k));
  try{
   let input;
   if(kind==='live'){
    const raw=model();
    live={session:session(),hash:stableHash(raw)};
    input=readProject(target.SStructuresNativePersistence?.projectSource?.()??raw);
   }else if(kind==='load')input=readProject(source);
   else if(kind==='draft')input=source;
   else input={request:example(kind)};
   if(seed&&!input.replay&&!input.request.garage){
    const legacy=readProject(seed).request;
    ensure(modelHash(legacy.model)===modelHash(input.request.model),'PROJECT_SOURCE_CHANGED');
    input.request.seedRequest=legacy.seedRequest;
   }
   draft=createDraft(get,input);
   help(get);
   available();paint();
   status(draft.replay?'저장된 실행의 최초 입력입니다. 원안과 변경안을 다시 계산하고 기록과 대조한 뒤 출력할 수 있습니다.':
    '구조도와 하중 산정 조건을 확인한 뒤 설계 검토를 실행하세요. 원본은 변경되지 않습니다.');
  }catch(e){
   draft=null;available();
   display.hidden=false;
   display.textContent='골조가 있는 현재 모델이나 파일을 선택하세요. 단층 예제로 전 과정을 연습할 수 있습니다.';
   problem(e);
  }
 }
 function progress(p){
  const bar=get('progress');
  if(p.total)bar.value=Math.min(100,(p.index+1)/p.total*100);
  else bar.removeAttribute('value');
  status(progressText(p));
 }
 function start(){
  fresh();checkApplied();
  if(run){
   if(draft.replay){
    next();
   }else{
    reset();compact(false);
    status('원래 입력에서 조건을 다시 지정하세요. 실행하면 전체 조합을 다시 계산합니다.');
   }
   return;
  }
  const request=compile(get,draft);
  checkRequest(request);
  job=new target.Worker(new URL('./worker.js',import.meta.url),{type:'module'});
  const stamp=++serial;
  available();
  progress({stage:'loads',pass:'base'});
  job.onerror=job.onmessageerror=()=>{
   if(stamp!==serial)return;
   stop();status('계산 모듈이 중단되었습니다. 연결과 메모리 사용량을 확인하세요.','error');
  };
  job.onmessage=({data})=>{
   if(stamp!==serial||!dialog.open)return;
   if(data.progress)return progress(data.progress);
   stop();
   try{
    if(data.error)throw data.error;
    fresh();
    // The worker verified the full immutable record before posting it.
    ensure(data.result.inputHash===stableHash(request),'PROJECT_SOURCE_CHANGED');
    acceptReplay(draft.replay,data.result);
    run={request,result:data.result};
    result.choose(run,draft.replay?.selection??defaultSelection(run.result),draft.book);
    available();paint();compact(true);
   }catch(e){problem(e);}
  };
  try{job.postMessage(request);}catch(e){stop();throw e;}
 }
 function next(){
  fresh();
  select('draft',nextDraft(draft,run,get('choice').value,result.annotations()));
 }
 function output(key){
  fresh();checkApplied();
  if(key==='request'){
   const req=run?.request??compile(get,draft);
   checkRequest(req);
   return save(target,req,'project-input');
  }
  if(key==='html'||key==='print')paint('paper',key);
  else result.output(key);
 }
 get('toggle').onclick=()=>compact(!get('shell').classList.contains('compact'));
 get('close').onclick=()=>dialog.close();
 get('stop').onclick=()=>{stop();status('실행을 중단했습니다. 입력은 그대로 남아 있습니다.');};
 get('run').onclick=handle(start);
 get('next').onclick=handle(next);
 get('rebase').onclick=handle(()=>{
  const source=newReview(draft);
  select('draft',source);
  status('사본에서 선택했던 모델을 새 원안으로 불러왔습니다. 이전 판정은 사용하지 않습니다.');
 });
 for(const k of ['live','bay','three','garage'])get(k).onclick=()=>select(k);
 get('load').onclick=()=>get('file').click();
 get('file').onchange=async()=>{
  const file=get('file').files[0];
  get('file').value='';
  if(!file)return;
  const stamp=++serial;
  reading=true;available();
  try{
   ensure(file.size<=32*1024**2,'32 MiB 이하의 설계 입력 JSON을 선택하세요.');
   const json=await file.text();
   if(stamp===serial&&dialog.open)select('load',json);
  }catch(e){
   if(stamp===serial){stop();problem(e);}
  }
 };
 for(const key of ['request','ledger','copy','html','print'])get(key).onclick=handle(()=>output(key));
 for(const tab of tabs)tab.onclick=handle(()=>paint(tab.dataset.view));
 get('choice').onchange=handle(()=>{
  fresh();
  result.choose(run,get('choice').value,draft.book);
  paint(active);
 });
 get('settings').oninput=handle(({target:t})=>{
  help(get);
  if(get('status').dataset.tone==='error')status('조건을 수정했습니다. 검토를 다시 실행하세요.');
  if(t.id==='loadMode'){
   if(rawPending){t.value='derive';checkApplied();}
   paint('loads');
  }else if(t.id==='strategy'&&t.value==='manual')paint('edits');
  if(['reference','external'].includes(t.id)){
   const key=t.id==='reference'?'reference':'externalReference';
   draft.derived[key]=t.value;
   if(get('json')&&!rawPending)get('json').value=JSON.stringify(draft.derived,null,2);
  }
  if(t.id==='name'&&active==='overview')paint();
 });
 display.oninput=handle(({target:t})=>{
  if(t.id==='drawingSheet'){
   drawing=Number(t.value);paint('overview');get('drawingSheet')?.focus({preventScroll:true});return;
  }
  if(run){
   if(['query','filter','category'].includes(t.id))return result.rows();
   if(['impact','step'].includes(t.id))return result.impacts();
   if(t.id==='comment')return result.memo(t.value);
   if(t.id==='member'&&run.request.garage&&!Array.from(t.list.options).some(o=>o.value===t.value))return;
   if(['member','end','combo','support'].includes(t.id)){
    result.trace({id:t.id,value:t.value});
    paint('path');
    get(t.id)?.focus({preventScroll:true});
   }
  }else if(t.id==='pgSpec'){
   checkApplied();
   get('pgEdit').innerHTML=renderDetails(draft.req.garage,Number(t.value));
   get('pgSpec').focus({preventScroll:true});return;
  }else if(t.dataset.parameter){
   rawPending=true;
   get('pgSpec').disabled=true;
   get('garageRaw').disabled=true;
   status('변경 중인 상세를 반영하거나 편집 취소를 선택하세요.');
  }else if(t.id==='garageRaw'){
   rawPending=true;
   get('pgEdit').inert=true;
   status('입력 적용 시 상세 이력은 자동으로 유지됩니다. 원표 교체는 파일 열기를 이용하세요.');
  }else if(t.dataset.zone!==undefined)updateZone(draft,t);
  else if(t.dataset.lock){
   (draft.req.garage.design??={})[t.dataset.lock]=t.checked;
  }else if(t.id==='json'){
   rawPending=true;
   status('상세 입력을 적용해야 다른 단계로 이동할 수 있습니다.');
  }else if(t.dataset.field){
   checkApplied();
   if(updateBasis(draft.derived,t))paint('loads');
   else if(get('json'))get('json').value=JSON.stringify(draft.derived,null,2);
  }else if(t.dataset.item!==undefined){
   editTarget(draft.edits,t);get('strategy').value='manual';help(get);
  }
 });
 function traceDrawing(t){
  const zone=t.closest('[data-tile]')?.dataset.tile;
  if(zone!==undefined){drawing=Number(zone);paint('overview');return true;}
  const row=t.closest('[data-trace-row]')?.dataset.traceRow;
  if(!run||row===undefined)return false;
  result.trace({row});paint('path');get('member')?.focus({preventScroll:true});return true;
 }
 display.onkeydown=handle(e=>{
  if((e.key==='Enter'||e.key===' ')&&traceDrawing(e.target))e.preventDefault();
 });
 display.onclick=handle(({target:t})=>{
  if(traceDrawing(t))return;
  const {row,go,impact,action}=t.dataset;
  if(run&&(row!==undefined||go!==undefined||impact!==undefined)){
   result.trace({row,go,impact});paint('path');return;
  }
  if(['loads','edits','path','results','paper'].includes(action))return paint(action);
  if(action==='diffNext'||action==='diffPrev')return result.impacts(action==='diffNext'?25:-25);
  if(action==='more'||action==='prev')return result.rows(action==='more'?40:-40);
  if(action==='next')return next();
  if(['setSpec','resetSpec','originalSpec'].includes(action)){
   const index=Number(get('pgSpec').value);
   if(action!=='resetSpec')saveDetail(draft,display,action==='originalSpec');
   get('pgEdit').innerHTML=renderDetails(draft.req.garage,index);
   rawPending=false;
   get('garageRaw').hidden=true;get('garageRaw').disabled=false;get('garageRaw').value='';
   status(action==='resetSpec'?'편집을 취소했습니다.':'입력을 반영했습니다. 설계 검토를 실행하면 하중과 구조 응답을 다시 계산합니다.');
   return;
  }
  if(action==='expandModel'){
   checkApplied();
   const box=get('garageRaw');
   box.value=JSON.stringify(draft.req.garage,null,2);
   box.hidden=false;box.focus();return;
  }
  if(action==='applyGarage'||action==='undoGarage'){
   if(action==='applyGarage'){
    if(get('garageRaw').hidden||get('garageRaw').disabled)throw Error('전체 입력을 먼저 불러오세요.');
    const garage=saveGarage(draft,get('garageRaw').value);
    get('erection').value=garage.sequence??'combined';
    get('erection').disabled=!!garage.continuous;
    drawing=0;
   }
   rawPending=false;paint('edits');status(action==='applyGarage'?'상세 입력을 적용했습니다.':'입력 편집을 취소했습니다.');return;
  }
  if(action==='resetEdits'){
   draft.edits.edited.fill(null);
   if(get('strategy').value==='manual'){get('strategy').value='review';help(get);}
   paint('edits');
  }
  if(action==='basis'||action==='undoBasis'){
   if(action==='basis'){
    const input=JSON.parse(get('json').value);
    input.reference=get('reference').value;
    input.externalReference=get('external').value;
    ensure(input?.mode==='derive'&&Array.isArray(input.floors),'PROJECT_LOAD_INPUT');
    loadEditor(draft.req.model,input);
    draft.derived=input;
    get('reference').value=input.reference??'';
    get('external').value=input.externalReference??'';
   }
   rawPending=false;
   paint('loads');
   status(action==='basis'?'세부 산정 조건을 반영했습니다.':'세부 입력 변경을 취소했습니다.');
  }
 });
 function release(){
  if(dialog.open)return;
  stop();
  draft=live=null;
  reset();
 }
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 dialog.addEventListener('close',release);
 return {
  open(input,seed){
   if(dialog.open)return;
   dialog.showModal();
   select(input==null?'live':'load',input,seed);
  },
  inspect(args){
   try{
    ensure(dialog.open&&run&&!reading,'PROJECT_REVIEW_REQUIRED');
    return result.inspect(args);
   }catch(e){return {ok:false,code:e.code||e.message};}
  },
  dispose(){
   dialog.close();
   release();
   result.dispose();
   dialog.remove();
  }
 };
}
