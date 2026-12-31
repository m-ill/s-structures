import {stableHash} from '../../core/stableHash.js';
import {reviewRequest} from '../../design/engine/stored.js';
import {verifyDesign} from '../../design/engine/index.js';
import {designInput} from '../../design/engine/input.js';
import {editRule} from './rulePanel.js';
import {designExample} from './examples.js';
import {panel} from './panel.js';
import {demoRequest,importRequest} from './project.js';
import {fill,displayFields,requestFrom,setMemberRule} from './form.js';
import {metrics,memberTable,detail,audit} from './views.js';
import {download,printView} from './print.js';
import {label} from '../../report/danb/designLabels.js';

const messages={
  DESIGN_ASSUMPTIONS_CHANGED:'저장한 부재 형상과 현재 형상이 다릅니다. 순경간과 기존 배근을 다시 지정하세요.',
  DESIGN_COPY_INPUT:'검토 사본의 가정값과 원래 기록이 달라 재검토가 필요합니다.',
  FRAME_WEIGHT_CASE_MISMATCH:'자중 표시가 있는 하중과 선택한 고정하중 케이스가 다릅니다.',
  DESIGN_SEED_INVALID:'시작 배근의 호칭·수량과 재료강도를 확인하세요.',
  FRAME_COMBO_TYPE_REQUIRED:'하중조합을 강도 또는 사용으로 분류하세요.',
  FRAME_STRENGTH_REQUIRED:'RC 검토용 강도 조합이 필요합니다.',
  FRAME_DEAD_CASE_REQUIRED:'활성화된 고정하중 케이스를 확인하세요.',
  FRAME_WEIGHT_BASIS:'보의 슬래브 제외 두께와 콘크리트 단위중량을 확인하세요.',
  FRAME_MEMBERS_REQUIRED:'현재 모델에 골조 부재가 없습니다. RC 예제 또는 설계 파일을 선택하세요.',
  FRAME_COMBINATIONS_REQUIRED:'모델에서 하중조합을 먼저 정의하세요.',
  FRAME_WEIGHT_REQUIRED:'자중 처리 방법을 선택하세요.',
  FRAME_BASE_WEIGHT_INSUFFICIENT:'입력한 고정하중이 기존 부재 자중보다 작습니다. 하중과 자중 처리 방법을 확인하세요.',
  FRAME_WEIGHT_DUPLICATE_CANDIDATE:'부재 자중과 같은 등분포하중이 있습니다. 중복 여부를 확인하세요.',
  FRAME_WEIGHT_CONFLICT:'기존 자중 설정과 일치하지 않습니다.',
  FRAME_LOAD_REQUIRED:'고정·활하중 등 외력 입력이 필요합니다.',
  FRAME_MODEL_INVALID:'해석 모델의 오류를 먼저 확인하세요.',
  FRAME_METHOD_UNSUPPORTED:'1차 탄성 또는 직접 2차 해석 설정이 필요합니다.',
  FRAME_SOLVE_FAILED:'안정성, 지지 조건과 절점 연결 상태를 확인하세요.',
  DESIGN_EXISTING_DETAIL_REVIEW:'기존 복합 상세가 있습니다. 프로젝트 설계에서 기존 상세와 연결을 유지해 검토하세요.',
  DESIGN_COLUMN_TRIALS:'고정 설계력 기둥 후보 한도는 대칭 탐색에서 1~25,000개로 설정합니다.',
  DESIGN_COLUMN_POLICY:'기둥 탐색과 인장변형률 설정을 확인하세요.',
  DESIGN_COLUMN_FACE_CONFLICT:'대칭 기둥의 상하 주근 수 목록과 잠금에 공통값이 없습니다.',
  DESIGN_WARPING_MEMBER:'H형강의 뒴 조건만 입력할 수 있습니다.',
  DESIGN_FABRICATION_MEMBER:'강관 형상에 맞는 제작법을 선택하세요.',
  DESIGN_DEEP_MEMBER:'깊은 보 하중 경로는 RC 보에서만 지정할 수 있습니다.',
  DESIGN_DEEP_INVALID:'깊은 보의 방향, 하중, 지점 및 정착값을 확인하세요.',
  DESIGN_DEEP_SPAN:'지점 폭과 부재 순경간이 맞지 않습니다.',
  DESIGN_CATALOG_LIMIT:'후보 수가 많습니다. 치수 단계나 후보 규격을 줄여 주세요.',
  DESIGN_CATALOG_INVALID:'후보 목록의 단위·범위·중복과 철근 호칭을 확인하세요.',
  DESIGN_GROUP_CONFLICT:'그룹 안의 재료 또는 역할이 다릅니다.',
  DESIGN_GROUP_LOCK_CONFLICT:'그룹의 잠금값이 일치하지 않습니다.',
  DESIGN_LINKED_GROUP:'기존 상세와 연결된 부재를 별도 그룹으로 두세요.',
  DESIGN_LOCK_OUTSIDE_CATALOG:'잠긴 부재의 규격이 후보 목록 밖에 있습니다.',
  DESIGN_INPUT_CHANGED:'원본이 바뀌었습니다. 현재 모델을 다시 불러오세요.',
  DESIGN_RESULT_CHANGED:'결과가 변경되어 다시 계산해야 합니다.',
  FIXED_ACTIONS:'고정 설계력은 전체 골조를 다시 해석해야 하므로 사본을 만들 수 없습니다.',
  LINKED_DETAILS:'기존 상세와 연결되어 검토 기록만 저장할 수 있습니다.',
  UNRESOLVED_CHECKS:'불충족·미검토 또는 제외 항목이 있어 사본 저장을 보류합니다.'
};
export function designWorkspace(target) {
  const doc=target.document,dialog=doc.createElement('dialog'),host=doc.createElement('div');
  dialog.id='ssProjectDesign';
  dialog.setAttribute('aria-label','단면·배근 최적화');
  dialog.style.cssText='width:min(1330px,97vw);height:93vh;max-width:99vw;max-height:97vh;margin:auto;padding:0;border:0;border-radius:12px;background:#fff;box-shadow:0 15px 60px #15294150';
  host.style.height='100%';
  const root=host.attachShadow({mode:'open'}),get=id=>root.getElementById(id);
  root.innerHTML=panel;
  dialog.append(host);doc.body.append(dialog);
  const paper=printView(target,get);
  const model=()=>target.SStructuresEngine?.getCurrentModel?.();
  const session=()=>target.SStructuresSelection?.session?.()?.sessionId;
  let form,job,record,kind,liveSession,serial=0,imported;
  const status=(msg,type='')=>{get('status').textContent=msg;get('status').className=type;};
  function problem(e) {
    const code=e.code??e.message, detail=e.detail??e.details;
    status((messages[code]??code??'계산할 수 없습니다.')+(detail?' · '+String(typeof detail==='string'?detail:JSON.stringify(detail)).slice(0,250):''),'error');
  }
  function busy(active){
    get('run').hidden=active;
    get('stop').hidden=!active;
    get('setup').inert=get('content').inert=active;
    for(const key of ['live','demo','examples','import','request'])get(key).disabled=active;
    get('connect').disabled=active||!!form?.fixed;
  }
  function stop(){
    serial++;
    job?.terminate();
    job=null;
    busy(false);
  }
  function available(){
    const result=record?.result;
    for(const key of ['audit','report','ledger','print','html','filter'])get(key).disabled=!result;
    get('book').disabled=!record?.copy?.book;
    get('request').disabled=get('run').disabled=!form?.rows.length;
    get('app').classList.toggle('has-result',!!result);
    get('run').textContent=result?'조건 수정':'검토 실행';
    get('hint').textContent=result?(record.copy.limit?
      messages[record.copy.limit]??('사본 검증 보류 · '+record.copy.limit):'검토안 사본은 별도 파일로 저장합니다. 정착·접합부·기초와 시공용 검토는 별도입니다.'):
      '입력 JSON에 모델과 계산 조건이 포함됩니다. 파일은 이 기기에서만 처리합니다.';
  }
  function fresh(){
    if(kind==='live'&&(liveSession!==session()||stableHash(model())!==stableHash(form.source.model)))
      throw Error('DESIGN_INPUT_CHANGED');
  }
  function view(key='members',index=null){
    const r=record?.result;
    if(!form||key!=='members'&&!r)return;
    for(const tab of ['members','audit','report'])get(tab).setAttribute('aria-pressed',String(tab===key));
    get('content').hidden=key==='report';
    get('paper').hidden=key!=='report';
    get('query').hidden=get('filter').hidden=key!=='members'||index!==null;
    if(key==='report')return;
    get('content').innerHTML=key==='audit'?audit(r):index!==null?detail(r,index):
      memberTable(form,r,get('query').value,get('filter').value);
    get('content').scrollTop=0;
  }
  function reset(){
    record=null;
    paper.clear();
    available();
    get('filter').value='';
    if(form){
      get('metrics').innerHTML=metrics(form);
      view();
      status(form.fixed?'외부 설계력을 고정합니다. 입력된 위치만 비교하며 전체 모델의 재해석은 별도입니다.':
        '대상과 자중 처리 방식을 확인하세요. 단면 변경 후 전체 골조를 다시 해석합니다.');
    }
  }
  function collapseSettings(hide){
    get('app').classList.toggle('collapse-setup',hide);
    get('toggleSetup').textContent=hide?'조건 펼치기':'조건 접기';
    get('toggleSetup').setAttribute('aria-expanded',String(!hide));
  }
  get('toggleSetup').onclick=()=>collapseSettings(!get('app').classList.contains('collapse-setup'));
  function select(type,source,readError,raw){
    imported=raw;
    collapseSettings(false);
    stop();
    kind=type;liveSession=session();
    if(type!=='examples')get('examples').value='';
    form=null;
    reset();
    for(const k of ['live','demo','import'])get(k).setAttribute('aria-pressed',String(type===k));
    try{
      if(readError)throw readError;
      const request=source??(type==='demo'?demoRequest():reviewRequest(structuredClone(model())));
      designInput(request);
      form=fill(get,request);
      get('setup').inert=false;
      reset();
      get('connect').disabled=!!form.fixed;
    }catch(e){
      get('connect').disabled=type!=='live'&&!imported&&!source?.model;
      imported??=source;
      form=null;available();
      get('query').hidden=get('filter').hidden=true;
      get('content').hidden=false;
      get('metrics').replaceChildren();
      get('project').textContent='검토 대상 없음';
      get('scope').textContent='모델을 다시 선택하세요.';
      get('setup').inert=true;
      get('content').innerHTML='<article>현재 모델을 확인하거나 위에서 RC 예제 또는 파일을 선택하세요.</article>';
      problem(e);
    }
  }
  function progress(p){
    const prefix=p.path?p.path+'/'+p.paths+' · '+label(p.goal)+' · ':'';
    status(prefix+(p.phase==='path'?'같은 입력에서 탐색을 시작합니다.':p.phase==='initial'?'입력안과 하중조합을 계산하고 있습니다.':
      p.phase==='columns'?'기둥 '+p.index+' / '+p.total+' · '+p.group+(p.checked?' · 정밀 검토 '+p.checked+'개':' · 배치 검토'):
      p.phase==='group'?p.iteration+'회차 · '+p.group+' · 단면과 배근 검토 '+p.index+' / '+p.total:
      p.geometries?'지정 후보 전체 골조 대조 · 단면 조합 '+p.geometry+' / '+p.geometries:
      p.phase==='recheck'?'선정한 대안의 자중과 전체 부재를 다시 확인하고 있습니다.':'최종 배치와 기록을 다시 계산하고 있습니다.'));
  }
  function run(){
    if(record){collapseSettings(false);reset();return;}
    try{
      fresh();
      const req=requestFrom(get,form);
      designInput(req);
      job=new target.Worker(new URL('./worker.js',import.meta.url),{type:'module'});
      const stamp=++serial;
      busy(true);progress({phase:'initial'});
      job.onerror=()=>{if(stamp===serial){stop();status('계산 작업을 시작하지 못했습니다. 최신 페이지를 다시 열어 주세요.','error');}};
      job.onmessage=({data})=>{
        if(stamp!==serial||!dialog.open)return;
        if(data.progress){progress(data.progress);return;}
        stop();
        try{
          if(data.error)throw data.error;
          fresh();
          const r=verifyDesign(data.result,req);
          record={request:req,result:r,copy:data.copy};
          get('metrics').innerHTML=metrics(form,r);available();view();
          status('부재 단면 비교 '+label(r.status)+' · 프로젝트 발행 보류 · '+label(r.stop)+(r.truncated&&r.stop!=='SEARCH_LIMIT'?' · 정밀 후보 일부 검토':'')+
            (r.catalogReview?' · '+r.catalogReview.checked+'개 계산, '+r.catalogReview.feasible+'개 충족':r.settings.refineNearby?' · 주변 비교 미적용':'')+
            (r.comparison?' · '+r.comparison.trials.length+'개 목표 교차검토':'')+
            (r.after.summary.lateralReview?' · 횡지지 확인 '+r.after.summary.lateralReview+'개':'')+
            (r.after.summary.conditionalColumns?' · 저압축 조건부 '+r.after.summary.conditionalColumns+'개':'')+
            (r.mode==='fixed'?' · 전체 모델 재해석 필요':' · 최종 배치 재계산 일치')+' · 부재명을 눌러 상세 확인',r.status==='OK'?'ok':'wait');
        }catch(e){problem(e);}
      };
      job.postMessage(req);
    }catch(e){stop();collapseSettings(false);problem(e);}
  }
  const saveJson=(data,name)=>download(target,JSON.stringify(data,null,2),'application/json;charset=utf-8','S-Structures-'+name+'.json');
  async function output(action) {
    const entry=record;
    try{
      fresh();
      if(action==='request'){
        const input=entry?.request??requestFrom(get,form);
        designInput(input);
        return saveJson(input,'design-input');
      }
      if(!entry)return;
      const {request,result,copy}=entry;
      verifyDesign(result,request);
      if(action==='ledger')return saveJson({request,result},'design-review');
      if(action==='book'&&copy.book)return saveJson(copy.book,'design-book');
      view('report');
      const ready=await paper.open(result);
      if(!ready||entry!==record)return;
      fresh();
      status('단비 계산서 · '+ready.count+'쪽 · 예비 검토용');
      if(action==='print')ready.print();
      if(action==='html'){
        const html=await ready.asHtml();
        if(entry!==record)return;
        fresh();
        download(target,html,'text/html;charset=utf-8','S-Structures-design.html');
      }
    }catch(e){problem(e);}
  }
  get('run').onclick=run;
  get('stop').onclick=()=>{stop();status('계산을 중단했습니다. 입력을 보존했습니다.');};
  get('close').onclick=()=>dialog.close();
  for(const k of ['live','demo'])get(k).onclick=()=>select(k);
  get('examples').onchange=()=>{
    const type=get('examples').value;
    if(!type)return;
    try{select('examples',designExample(type));}catch(error){select('examples',null,error);}
  };
  get('connect').onclick=()=>{
    try{
      if(kind==='live'&&form)fresh();
      if(kind==='live'&&(!form||target.SStructuresNativePersistence?.projectSource?.()?.projectReview)){
        target.SStructuresProjectDesign?.open();
        return;
      }
      if(kind==='live'){
        target.SStructuresProjectDesign?.openCurrent(requestFrom(get,form));
        return;
      }
      if(form?.fixed)throw Error('FIXED_ACTIONS');
      const native=imported?.pages?imported:imported?.book;
      const input=native||!form?imported:requestFrom(get,form);
      if(!input)throw Error('FIXED_ACTIONS');
      // Keep every drawing page while carrying current load and member
      // assumptions. A saved project receipt must first replay unchanged.
      const seed=native&&!native.projectReview&&form?requestFrom(get,form):undefined;
      target.SStructuresProjectDesign?.open(input,seed);
    }catch(e){problem(e);}
  };
  get('import').onclick=()=>get('file').click();
  get('file').onchange=async()=>{
    const file=get('file').files[0],stamp=++serial;
    get('file').value='';
    if(!file)return;
    try{
      if(file.size>32*1024**2)throw Error('32 MiB 이하의 설계 입력 JSON을 선택하세요.');
      const data=JSON.parse(await file.text());
      if(stamp!==serial||!dialog.open)return;
      try{select('import',importRequest(data),null,data);}
      catch(e){select('import',null,e,data);}
    }catch(e){
      if(stamp!==serial||!dialog.open)return;
      select('import',null,e);
    }
  };
  get('setup').oninput=()=>{if(record)reset();displayFields(get);};
  get('content').onchange=e=>{
    const d=e.target.dataset;
    if(d.lock!==undefined)setMemberRule(form,+d.lock,'locked',e.target.checked);
    if(d.group!==undefined)setMemberRule(form,+d.group,'group',e.target.value.trim());
  };
  get('content').onclick=e=>{
    if(e.target.dataset.row!==undefined)view('members',+e.target.dataset.row);
    if(!record&&e.target.dataset.rule!==undefined){
      const i=+e.target.dataset.rule;
      editRule(get('rulePanel'),form,i,()=>{
        view();
        const button=get('content').querySelector('[data-rule="'+i+'"]');
        if(button)button.focus();
      });
    }
    if(e.target.hasAttribute('data-back'))view();
  };
  for(const k of ['members','audit'])get(k).onclick=()=>view(k);
  get('query').oninput=get('filter').onchange=()=>view();
  for(const k of ['request','ledger','book','report','html','print'])get(k).onclick=()=>output(k);
  function release(){get('rulePanel').close();stop();paper.clear();imported=form=record=null;}
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('close',release);
  return {open(){if(!dialog.open){dialog.showModal();select('live');}},
    dispose(){release();paper.dispose();dialog.remove();}};
}
