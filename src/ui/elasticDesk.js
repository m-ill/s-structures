import { elasticMessage } from './elasticMessages.js';
import { defaultMassReference, massSourceOptions } from './analysisCaseForm.js';
import { warningText } from '../report/danb/elasticWarnings.js';
import { elasticMotion } from './elasticMotion.js';
import {installDesignLauncher} from './design/launch.js';
import { deskMarkup } from './elasticDeskView.js';
import { staticElasticReport, eigenElasticReport, dynamicElasticReport } from '../report/danb/elasticReport.js';
import { standaloneReport } from '../report/danb/reportKit.js';

const isEigen = kind => ['modal','buckling'].includes(kind);
const help = {
  EIGEN_RESULT_UNAVAILABLE:'고유치 해석 결과가 없습니다. 해당 케이스를 먼저 실행하세요.',
  EIGEN_RESULT_INVALID:'고유치 해석 결과가 올바르지 않습니다. 해석 조건을 검토하세요.',
  EIGEN_RESULT_INCOMPLETE:'모드 또는 절점별 형상에 누락이 있습니다. 다시 해석하세요.',
  EIGEN_MODEL_MISMATCH:'모드 형상과 현재 모델이 다릅니다. 현재 모델로 다시 해석하세요.',
  EIGEN_RESULT_VERSION_UNSUPPORTED:'이 기록은 모드 형상의 검증 정보가 부족합니다. 다시 해석하세요.',
  EIGEN_NOT_CONVERGED:'고유치가 수렴하지 않았습니다. 구속 조건과 선행하중을 검토하세요.',
  EIGEN_PRELOAD_UNQUALIFIED:'선행하중과 축력의 검증 기록을 확인한 뒤 다시 해석하세요.',
  NO_COMPRESSIVE_PRELOAD:'압축력 부재가 없어 이 선행하중의 좌굴계수를 구할 수 없습니다.',
  EIGEN_NORMALIZATION_INVALID:'고유벡터의 정규화 정보를 확인할 수 없습니다. 다시 해석하세요.',
  INVALID_MODE:'계산된 모드 중 하나를 선택하세요.',
  ELASTIC_REANALYSIS_REQUIRED:'저장된 결과의 검증 정보가 부족합니다. 해석을 다시 실행하세요.',
  ELASTIC_RESULT_INVALID:'해석 결과가 누락되었거나 올바르지 않습니다. 현재 모델로 다시 실행하세요.',
  MEMBER_FORCE_DATA_INVALID:'부재의 국부축 또는 단면력 기록이 올바르지 않습니다. 다시 실행하세요.',
  DYNAMIC_CASE_ARGUMENT_CONFLICT:'저장한 해석 조건과 입력 참조가 서로 다릅니다. 해석 케이스를 확인하세요.',
  DYNAMIC_CASE_REFERENCE_UNSUPPORTED:'연결된 입력을 해석할 수 없습니다. 수치와 단위를 직접 지정하세요.',
  ELASTIC_SOURCE_STALE:'입력이 바뀌었습니다. 해석 기록을 다시 읽어 주세요.',
  STALE_INPUT:'현재 모델과 계산의 입력이 다릅니다. 입력을 다시 읽어 주세요.',
  EQUILIBRIUM_NOT_VERIFIED:'평형 검산을 먼저 확인해 주세요.',
  INACTIVE_MEMBER:'이 조합에서 비활성인 부재입니다. 전체 부재에서 최종 상태를 확인하세요.',
  UNILATERAL_STATE_REQUIRED:'인장·압축 전용 부재의 최종 상태가 없습니다. 다시 해석하세요.',
  ANALYSIS_NOT_COMPLETED:'해석 실패 사유를 확인한 뒤 다시 계산해 주세요.',
  REPORT_SCOPE_TOO_LARGE:'한 계산서에 담을 수 있는 범위를 넘었습니다. AI 도구의 표별 조회를 이용하세요.',
  DYNAMIC_SPECTRUM_REQUIRED:'모델의 응답스펙트럼 조건과 가속도 값을 먼저 설정하세요.',
  DISPLACEMENT_ROWS_INVALID:'변위 행과 모델의 절점이 일치하지 않습니다. 다시 해석하세요.',
  SUPPORT_REACTION_ROWS_INVALID:'지점 반력 행과 지점 정보가 일치하지 않습니다. 다시 해석하세요.',
  DYNAMIC_MASS_SOURCE_STALE:'저장한 질량원과 현재 정의가 다릅니다. 해석 케이스에서 질량원을 다시 선택하세요.',
  DYNAMIC_MASS_SOURCE_AMBIGUOUS:'질량원 지정이 중복되었습니다. 질량원 ID와 참조를 확인하세요.',
  DYNAMIC_MASS_SOURCE_UNKNOWN:'지정한 질량원 ID를 현재 모델에서 찾지 못했습니다.',
  DYNAMIC_PRESTRESS_UNSUPPORTED:'선행 중력하중을 적용한 응답은 이 계산서에서 지원하지 않습니다. 해석 케이스 결과 창에서 확인하세요.',
  DYNAMIC_MASS_SOURCE_SELECTION_REQUIRED:'질량원을 선택해 주세요.',
  DYNAMIC_SERIES_REQUIRED:'가속도 기록 2개 이상과 양수인 시간 간격을 입력하세요.',
  DYNAMIC_HISTORY_TIME_INVALID:'첫 시각이 0초인지, 이후 두 열의 시간이 일정한 간격으로 증가하는지 확인하세요.',
  DYNAMIC_HISTORY_COLUMNS_AMBIGUOUS:'두 열을 감지했습니다. 시간과 가속도라면 입력 형식을 두 열로 지정하세요. 가속도만 있다면 한 열이나 한 줄로 입력하세요.',
  DYNAMIC_MODE_COUNT_INVALID:'요청 모드 수는 1~48 사이의 정수여야 합니다.',
  DYNAMIC_STATION_RATIO_INVALID:'부재 단면 위치는 I단 0에서 J단 1 사이입니다.',
  DYNAMIC_STEP_OUT_OF_RANGE:'시점 번호는 0부터 마지막 기록 번호까지의 정수입니다.',
  DYNAMIC_DAMPING_INVALID:'감쇠비를 백분율로 입력해 주세요.',
  ELASTIC_DYNAMIC_BUSY:'진행 중인 계산이 끝난 뒤 다시 시도해 주세요.',
  CANCELLED:'계산을 중단했습니다.',
  TASK_TIMEOUT:'계산 시간 한도를 넘었습니다. 모델의 크기와 입력 기록을 확인하세요.',
  REPORT_LAYOUT_OVERFLOW:'표 또는 제목이 용지 범위를 넘었습니다. 이름의 길이를 확인하세요.',
  REPORT_FONT_INVALID:'계산서 글꼴을 확인하지 못했습니다.',
};
const fail = (code,detail) => { throw Object.assign(new Error(code),{code,detail}); };
const binding = ({modelId,sessionId,modelInputHash})=>({modelId,sessionId,modelInputHash});
function sameModel(a,b) {
  return a?.ok && b?.ok && a.sessionId===b.sessionId && a.modelId===b.modelId && a.modelInputHash===b.modelInputHash;
}
function options(select, rows, first) {
  select.replaceChildren();
  for (const [id,name] of first ? [first,...rows] : rows) {
    const option = select.ownerDocument.createElement('option');
    option.value = id; option.textContent = name;
    select.append(option);
  }
}
function save(target, data, type, name) {
  const a = target.document.createElement('a');
  const url = target.URL.createObjectURL(new Blob([data],{type}));
  a.download = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-');
  a.href = url;
  a.click();
  target.setTimeout(()=>target.URL.revokeObjectURL(url),30000);
}
function motion(get) {
  const {dt,accelerations}=elasticMotion(get('accelerations').value,get('seriesFormat').value,get('dt').value);
  if (!get('damping').value.trim()) fail('DYNAMIC_DAMPING_INVALID');
  return { direction:get('direction').value, dt, accelerations, accelerationUnit:get('unit').value,
    integration:get('integration').value, dampingType:get('dampingType').value, dampingRatio:Number(get('damping').value)/100 };
}

export function installElasticDesk(target, access) {
  const doc = target.document, trigger = doc?.getElementById?.('mElasticReport');
  if (!trigger?.addEventListener) return null;
  let dialog, state;
  const design=installDesignLauncher(target);
  function open(options={}) {
    if (!dialog) {
      dialog = doc.createElement('dialog');
      dialog.id = 'ssElasticDesk';
      dialog.setAttribute('aria-label','탄성해석 계산서');
      dialog.style.cssText = 'padding:0;border:0;border-radius:12px;width:min(1210px,96vw);height:92vh;max-height:96vh;max-width:98vw;background:#fff;box-shadow:0 14px 70px #09223d55;margin:auto';
      const host = doc.createElement('div');
      host.style.height = '100%';
      const root = host.attachShadow({mode:'open'});
      root.innerHTML = deskMarkup;
      dialog.append(host); doc.body.append(dialog);
      state = controls(target,access,dialog,root);
    }
    if (!dialog.open) dialog.showModal();
    state.load(options.kind,options.caseId,options.mode);
  }
  trigger.addEventListener('click',open);
  return {open,design,dispose(){design.dispose();trigger.removeEventListener?.('click',open);state?.dispose();dialog?.remove();}};
}

function controls(target,access,dialog,root) {
  const get = id=>root.getElementById(id);
  const frame = root.querySelector('iframe');
  let ctx, current, request, controller, token = 0, dynamicCases = [], eigenSources = [], spectrum = null;
  const resize = () => {
    const {clientWidth:w,clientHeight:h} = get('paper');
    if (!w || !h) return;
    const scale = Math.min(1,w/830);
    frame.style.cssText = 'width:'+Math.floor(w/scale)+'px;height:'+Math.floor(h/scale)+'px;transform:scale('+scale+')';
  };
  const observer = new target.ResizeObserver(resize);
  observer.observe(get('paper'));
  function status(text,kind='') {
    get('status').textContent = text; get('status').className = kind; get('hint').textContent = text;
  }
  function syncMemberFilter() {
    const noMembers = get('mode').value!=='static' && ['nodes','supports','links'].includes(get('entities').value);
    get('member').disabled=get('station').disabled=noMembers;
    if (get('member').options[0] && get('mode').value!=='static') {
      get('member').options[0].textContent = get('linkOption').hidden?'전체 부재':'전체 부재와 링크';
    }
  }
  function reset() {
    token++;
    controller?.abort(); controller = null;
    frame.onload = null; frame.removeAttribute('srcdoc'); frame.hidden = true;
    get('empty').hidden = false; get('count').textContent = '';
    current = null; request = null;
    get('request').value = ''; get('api').hidden = true;
    get('save').disabled = get('print').disabled = get('json').disabled = true;
    get('compute').hidden = false; get('stop').hidden = true; get('paging').hidden = true;
    get('dynamic').disabled = false; syncMemberFilter();
  }
  function problem(e) {
    reset();
    const code = e?.code || e?.message || 'REPORT_FAILED';
    status((elasticMessage(code,e?.detail) || (Object.hasOwn(help,code) && help[code]) || '입력 조건 및 지원 범위를 확인해 주세요.')+'\n'+code,'error');
  }
  function fresh() {
    if (!sameModel(ctx,access.context({limit:1}))) fail('STALE_INPUT');
    const kind = get('mode').value;
    if (kind==='static' || isEigen(kind)) {
      const sourceId = get(isEigen(kind)?'eigenSource':'source').value;
      const check = access.read({sourceId,channel:'summary'});
      if (!check.ok) fail(check.code);
    }
  }
  function apiRequest(name,args) {
    request = {name,arguments:args};
    get('request').value = JSON.stringify(request,null,2);
    get('api').hidden = false;
  }
  async function show(packet, report, stamp) {
    const html = await standaloneReport(report,{preview:true});
    if (stamp !== token) return;
    fresh();
    frame.onload = async () => {
      try {
        if (stamp !== token || !frame.contentDocument?.getElementById('report')) return;
        const preview = frame.contentDocument;
        await preview.fonts.ready;
        if (stamp !== token) return;
        const pages = [...preview.querySelectorAll('.page')];
        if (pages.length !== report.pages.length || pages.some(p=>{
          const end = p.querySelector('.pfoot').getBoundingClientRect().top;
          return p.scrollWidth > p.clientWidth+1 || p.offsetHeight > 1120 ||
            [...p.children].some(e=>!e.classList.contains('pfoot') && e.getBoundingClientRect().bottom>end-3);
        })) fail('REPORT_LAYOUT_OVERFLOW');
        fresh();
        if ([...preview.fonts].some(face=>face.status==='error')) fail('REPORT_FONT_INVALID');
        current = {packet,report,name:report.title};
        get('count').textContent = pages.length+'쪽 · A4';
        get('save').disabled = get('print').disabled = get('json').disabled = false;
        const range = packet.page;
        if (range) {
          get('paging').hidden = !range.offset && range.nextOffset == null;
          get('prev').disabled = !range.offset;
          get('next').disabled = range.nextOffset == null;
        }
        const warnings = [...(packet.summary?.limitationCodes || packet.summary?.warnings || packet.warnings || []),...(packet.modelWarnings || [])];
        const eigenStatus = isEigen(packet.kind) ? packet.source.caseId+' · 제'+packet.mode+'모드 / '+packet.summary.modeCount+'개'+
          (packet.summary.comparisonOnly?'\n비교용 선행 축력':'\n정규화된 상대 형상') : '';
        status((eigenStatus || (range ? '동적 응답 '+(range.offset+1)+'–'+(range.offset+packet.rows.length)+' / '+range.total+'행'
          : '평형 검산 통과 · '+packet.source.comboId+'\n최대 절점 이동 '+Number((packet.summary.maximum.magnitude*1000).toPrecision(6))+' mm')) +
          (warnings.length ? '\n추가 검토 '+warnings.length+'건 · '+warningText(warnings[0]) : ''), warnings.length?'warning':'');
      } catch (err) { if (stamp === token) problem(err); }
    };
    frame.srcdoc = html; frame.hidden = false; get('empty').hidden = true; resize();
  }
  async function displayStatic() {
    reset();
    const stamp = token;
    try {
      const sourceId = get('source').value, memberId = get('member').value;
      if (!sourceId) return status('단일 하중조합을 선택하세요. 해석 기록이 없으면 해석 설정에서 먼저 실행하세요.','working');
      const query = {sourceId,...(memberId?{memberId}:{})};
      const packet = access.document(query);
      if (!packet.ok) fail(packet.code);
      apiRequest('read_elastic_result',{...query,channel:memberId?'stations':'summary'});
      status('계산서를 준비하고 있습니다.','working');
      await show(packet,staticElasticReport(packet),stamp);
    } catch(e) { if (stamp===token) problem(e); }
  }
  function eigenModes(preferred=1) {
    const source=eigenSources.find(s=>s.sourceId===get('eigenSource').value);
    const count=source?.available ? source.modeCount : 0;
    options(get('eigenMode'),Array.from({length:count},(_,i)=>[String(i+1),'제'+(i+1)+'모드']));
    get('eigenMode').disabled=!count;
    if (preferred>=1 && preferred<=count) get('eigenMode').value=String(preferred);
  }
  async function displayEigen() {
    reset();
    const stamp=token;
    try {
      const sourceId=get('eigenSource').value;
      if (!sourceId) return status('해석 기록을 선택하세요. 기록이 없으면 해석 설정에서 해당 케이스를 실행하세요.','working');
      fresh();
      const query={sourceId,mode:Number(get('eigenMode').value)};
      const packet=access.document(query);
      if (!packet.ok) fail(packet.code);
      apiRequest('read_elastic_result',{...query,channel:'shapes'});
      status('모드별 계산서를 준비하고 있습니다.','working');
      await show(packet,eigenElasticReport(packet),stamp);
    } catch(e) { if (stamp===token) problem(e); }
  }
  async function compute(offset=0) {
    reset();
    const stamp=token;
    try {
      fresh();
      const kind=get('mode').value, memberId=get('member').value, caseId=get('case').value;
      const input={offset,limit:120,...(memberId?{memberIds:[memberId]}:{})};
      const view=get('entities').value;
      if (view==='all' || view==='nodes') input.nodeIds=target.SStructuresEngine.getCurrentModel().nodes.map(n=>n.id);
      if (view==='nodes' || view==='links') input.supportIds=[];
      if (view==='links') {
        input.memberIds=[];
        input.linkIds=(target.SStructuresEngine.getCurrentModel().links||[]).map(link=>link.id);
      } else if (view==='nodes' || view==='supports') {
        input.memberIds=[]; input.linkIds=[];
      } else if (get('station').value!=='') input.stationRatio=Number(get('station').value);
      if (kind==='linearTha' && get('step').value!=='') input.step=Number(get('step').value);
      if (!caseId) {
        input.modalModeCount=Number(get('modes').value);
        input.kind=kind;
        if (get('mass').value) input.massSourceId=get('mass').value;
        if (kind==='responseSpectrum') {
          if (!spectrum?.points?.length || spectrum.enabled===false) fail('DYNAMIC_SPECTRUM_REQUIRED');
          input.spectrum={directions:['x','y'],dampingRatio:0.05,scale:9.80665,...spectrum,method:get('method').value};
          delete input.spectrum.enabled;
        } else Object.assign(input,motion(get));
      }
      const query={...binding(ctx),...(caseId?{caseId}:{}),input};
      controller=new AbortController();
      get('compute').hidden = true; get('stop').hidden = false;
      get('dynamic').disabled = true; get('member').disabled = true;
      status('별도 작업에서 동적 응답을 계산하고 있습니다.','working');
      const result = await access.dynamicDocument(query,controller.signal);
      if (stamp!==token) return;
      if (!result.ok) fail(result.reason || result.code,result.detail);
      apiRequest('compute_elastic_response',{...query,input:{...input,limit:12}});
      await show(result,dynamicElasticReport(result,ctx.project),stamp);
    } catch(e) { if (stamp===token) problem(e); }
    finally {
      if (stamp===token) {
        controller=null; get('compute').hidden = false; get('stop').hidden = true;
        get('dynamic').disabled = false;
        syncMemberFilter();
      }
    }
  }

  function changed() {
    if (get('mode').value==='static') return displayStatic();
    if (isEigen(get('mode').value)) return displayEigen();
    reset();
    get('settings').hidden=!!get('case').value;
    const pairs=get('seriesFormat').value==='pairs';
    get('dt').disabled=pairs;
    get('motionHint').textContent=pairs?'0초부터 한 줄에 시각과 가속도를 입력하세요. 시간 간격은 자동으로 구합니다.':
      '선택한 단위로 같은 시간 간격의 가속도를 한 줄 또는 한 열에 입력하세요.';
    status('해석 조건을 검토한 후 동적 응답 계산을 누르세요.','working');
  }
  function mode(requestedCase=null,requestedMode=null) {
    const kind=get('mode').value, stat=kind==='static', eigen=isEigen(kind);
    get('dynamic').hidden=get('actions').hidden=stat || eigen;
    get('static').hidden=!stat;
    get('eigen').hidden=!eigen;
    get('memberField').hidden=eigen;
    if (eigen) {
      const previousId=get('eigenSource').value;
      const previousMode=Number(get('eigenMode').value);
      const matches=eigenSources.filter(s=>s.method===kind);
      options(get('eigenSource'),matches.map((s,i)=>[s.sourceId,(s.available?'':'확인 필요 · ')+s.caseId+
        (s.comboId?' · '+s.comboId:'')+' #'+(i+1)]),['','해석 기록 선택']);
      const preferred=requestedCase ? matches.filter(s=>s.caseId===requestedCase) : matches;
      const target=preferred.find(s=>s.sourceId===previousId) || (preferred.length===1 && preferred[0]);
      if (target) get('eigenSource').value=target.sourceId;
      eigenModes(requestedMode ?? (previousId===get('eigenSource').value ? previousMode : 1));
    }
    get('rsa').hidden=kind!=='responseSpectrum'; get('history').hidden=kind!=='linearTha';
    get('stepLabel').hidden=kind!=='linearTha';
    get('memberLabel').textContent=stat?'상세 부재':'검토 부재';
    get('member').options[0].textContent=stat?'전체 부재 · 단부 및 최대값':'전체 부재와 지점';
    options(get('case'),dynamicCases.filter(c=>c.kind===kind).map(c=>[c.id,c.name||c.id]),['','현재 모델 · 직접 지정']);
    changed();
  }
  function load(requestedKind,requestedCase,requestedMode) {
    reset();
    try {
      const previous=ctx;
      ctx=access.context({limit:25});
      if (!ctx.ok) fail(ctx.code);
      const records = ctx.sources.slice(), masses = ctx.massSources.slice();
      dynamicCases = ctx.dynamicCases.slice();
      const total = Math.max(ctx.page.total,ctx.dynamicCaseCount,ctx.massSourceCount);
      for (let offset=25; offset<total; offset+=25) {
        const more=access.context({offset,limit:25});
        if (!sameModel(ctx,more)) fail('STALE_INPUT');
        records.push(...more.sources); masses.push(...more.massSources); dynamicCases.push(...more.dynamicCases);
      }
      const sources=records.filter(s=>!isEigen(s.method));
      eigenSources=records.filter(s=>isEigen(s.method));
      const model=target.SStructuresEngine.getCurrentModel();
      get('linkOption').hidden=!model.links?.length;
      if (!sameModel(ctx,previous)) {
        get('accelerations').value = get('dt').value = get('step').value = get('station').value = '';
        get('entities').value='standard'; get('seriesFormat').value='values';
        get('mode').value = 'static';
      }
      get('modes').value=String(model.analysisSettings?.modalModeCount ?? 6);
      spectrum=model.analysisSettings?.responseSpectrum;
      get('spectrum').textContent = spectrum?.points?.length && spectrum.enabled!==false
        ? '모델 스펙트럼 '+spectrum.points.length+'점 · '+(spectrum.directions || ['x','y']).join(' / ').toUpperCase()+
          ' · 감쇠비 '+Number(((spectrum.dampingRatio??0.05)*100).toPrecision(5))+'% · 배율 '+(spectrum.scale??9.80665)
        : '모델 스펙트럼을 설정하거나 해석 케이스를 선택하세요.';
      get('method').value=spectrum?.method==='SRSS'?'SRSS':'CQC';
      const selectedMass=defaultMassReference(model);
      options(get('mass'),masses.map(c=>[c.id,c.name||c.id]),['',massSourceOptions(model)[0].label]);
      if (selectedMass && masses.some(c=>c.id===selectedMass.id)) get('mass').value=selectedMass.id;
      options(get('member'),model.members.map(m=>[m.id,m.id+' · '+m.n1+' → '+m.n2]),['','전체 부재']);
      const selection=target.SStructuresAgent?.getSelection?.()?.items || [];
      const selected=selection.filter(v=>v.type==='member');
      if (selected.length===1 && model.members.some(m=>m.id===selected[0].id)) get('member').value=selected[0].id;
      options(get('source'),sources.map((s,i)=>[s.sourceId,(s.available?'':'확인 필요 · ')+s.comboId+' · '+
        (s.method==='direct'?'2차':'1차')+' · '+(s.caseId || '일반')+(s.caseId?' #'+(i+1):'')]),['','하중조합 선택']);
      let shown;
      try { shown=target.SStructuresAgent.getDisplayedResult(); } catch { /* No visible result. */ }
      const active=sources.find(s=>s.available && s.comboId===shown?.comboId && s.resultId===shown?.resultId &&
        (s.analysisRunId??null)===(shown?.analysisRunId??null));
      if (active) get('source').value=active.sourceId;
      else if (sources.length===1 && sources[0].available && !shown?.comboId) get('source').value=sources[0].sourceId;
      if (['static','modal','buckling','linearTha','responseSpectrum'].includes(requestedKind)) get('mode').value=requestedKind;
      if (requestedCase && requestedKind==='static') {
        const item=model.analysisCases?.find(row=>row.id===requestedCase);
        const settings={...item?.settings,...item?.input};
        const method=settings.pDeltaMethod || (settings.pDelta?'legacy':'off');
        const matches=sources.filter(s=>s.available && s.caseId===requestedCase && s.method===method
          && (!settings.comboId || settings.comboId===s.comboId));
        const matching=matches.find(s=>s.sourceId===active?.sourceId) || (matches.length===1 && matches[0]);
        get('source').value=matching?.sourceId || '';
      }
      mode(isEigen(requestedKind)?requestedCase:null,requestedMode);
      if (requestedCase && ['responseSpectrum','linearTha'].includes(requestedKind)) {
        if (!dynamicCases.some(c=>c.kind===requestedKind && c.id===requestedCase)) fail('DYNAMIC_CASE_UNAVAILABLE');
        get('case').value=requestedCase;
        changed();
      }
    } catch(e) {problem(e);}
  }
  get('mode').onchange=()=>mode();
  get('eigenSource').onchange=()=>{eigenModes();changed();};
  get('eigenMode').onchange=changed;
  get('case').onchange=changed;
  get('member').onchange=changed;
  get('source').onchange=changed;
  get('settings').oninput=changed;
  get('filters').oninput=changed;
  get('integration').onchange=()=>{get('dampingType').value=get('integration').value==='direct'?'rayleigh':'modal';changed();};
  get('rc31').onclick=async()=>{
    try{
      const {openRc31}=await import('./rc31Desk.js');
      if(dialog.open)openRc31(target);
    }catch(e){status('3층 RC 설계 도구를 열 수 없습니다. '+e.message,'error');}
  };
  get('reload').onclick=()=>load();
  get('compute').onclick=()=>compute();
  get('stop').onclick=()=>controller?.abort();
  get('prev').onclick=()=>compute(Math.max(0,current.packet.page.offset-current.packet.page.limit));
  get('next').onclick=()=>compute(current.packet.page.nextOffset);
  get('close').onclick=()=>dialog.close();
  get('setup').onclick=()=>{dialog.close();target.SStructuresElasticAnalysisRibbon?.openCenter?.();};
  function output(fn) {
    try { fresh(); if (current) fn(current); } catch(e) {problem(e);}
  }
  get('print').onclick=()=>output(()=>frame.contentWindow.print());
  get('save').onclick=async()=>{
    const record=current, stamp=token;
    if (!record) return;
    try {
      fresh();
      const html=await standaloneReport(record.report);
      if (stamp===token) output(r=>save(target,html,'text/html;charset=utf-8',r.name+'.html'));
    } catch(e) { if (stamp===token) problem(e); }
  };
  get('json').onclick=()=>output(r=>save(target,JSON.stringify(r.packet,null,2),'application/json',r.name+'.json'));
  get('copy').onclick=async()=>{
    try {
      fresh();
      if (request) await target.navigator.clipboard.writeText(JSON.stringify(request,null,2));
      get('copy').textContent='복사 완료';
      target.setTimeout(()=>{get('copy').textContent='요청 복사';},1500);
    } catch(e) {
      if (e.code==='STALE_INPUT' || e.code==='ELASTIC_SOURCE_STALE') return problem(e);
      get('request').focus(); get('request').select();
    }
  };
  dialog.addEventListener('close',reset);
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  return { load, dispose(){ observer.disconnect(); reset(); } };
}
