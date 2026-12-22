import {createDrawingLabels} from './indexDrawingLabels.js';
import {createLoadList} from './indexLoadList.js';

// A display filter is deliberately independent of the active result combo.
// loadAtScreen also drives deletion. Every editable arrow must stay visible.
const all = '', none = 'none';
const caseKey = id => id == null || id === '' ? 'unassigned' : 'case:'+String(id);
const caseLabel = id => caseKey(id)==='unassigned' ? '미지정' : String(id);

export function inputLoadOptions(model) {
  const loads = model?.loads || [];
  const cases = new Map();
  for (const row of model?.loadCases || []) {
    const key = caseKey(row.id);
    if (!cases.has(key)) cases.set(key,{key,id:caseLabel(row.id),name:row.name || '',count:0});
  }
  for (const load of loads) {
    const key = caseKey(load.case);
    if (!cases.has(key)) cases.set(key,{key,id:caseLabel(load.case),name:'',count:0});
    cases.get(key).count++;
  }
  return [{key:all,id:'전체',count:loads.length}, ...cases.values(), {key:none,id:'값 숨김'}];
}

export function drawInputLoad(show,filter,draw,owner,args) {
  if (!filter || !show.val || filter === caseKey(args[0]?.case)) return draw.apply(owner,args);
  // The native renderer de-duplicates equal distributed loads before writing
  // a label. Skip that step as well, or an earlier case consumes this label.
  const previous = show.val;
  try {
    show.val = false;
    return draw.apply(owner,args);
  } finally { show.val = previous; }
}

export function installInputLoadDisplay(target = globalThis) {
  const doc = target.document, native = target.SStructuresNativeRuntime;
  const state = target === globalThis && typeof ST !== 'undefined' ? ST : null;
  const bar = doc?.getElementById?.('subbar'), panel = doc?.getElementById?.('propPanel');
  if (!bar || !state?.show || !native?.model || !target.drawLoad3D || !target.drawModel3D
    || doc.getElementById('ssLoadDisplay')) return;
  const element = (name,id,text) => {
    const node = doc.createElement(name);
    if (id) node.id=id;
    if (text) node.textContent=text;
    return node;
  };
  const group = element('div','ssLoadDisplay');
  const label = element('button','ssOpenInputLoadList','하중값 목록');
  label.type='button';
  label.setAttribute('aria-haspopup','dialog');
  label.setAttribute('aria-label','입력 하중 목록 열기');
  const detail = element('small','ssLoadDisplayDetail');
  const select = element('select','ssInputLoadCase');
  const compact = doc.querySelector('#ssModelOnlyBar output');
  const reset = element('button','ssResetInputLoadCase','×');
  label.title='입력 하중 전체와 겹쳐서 생략된 값을 확인합니다. 화살표는 모두 표시합니다.';
  label.append(detail);
  select.setAttribute('aria-label','입력 하중값 표시 케이스');
  label.setAttribute('aria-describedby',detail.id);
  select.setAttribute('aria-describedby',detail.id);
  reset.type='button';
  reset.title='입력 하중값 전체로 돌아가기';
  reset.setAttribute('aria-label',reset.title);
  group.append(label,select,reset);
  // At tablet widths the view buttons occupy a separate row. Use its free
  // space instead of making the analysis ribbon wrap above a short canvas.
  const views = doc.querySelector('#topbar > .ss-topbar-common');
  const tablet = target.matchMedia('(min-width:741px) and (max-width:1140px), (min-width:520px) and (max-width:740px) and (min-height:531px)');
  function place() {
    if (views && tablet.matches) views.before(group);
    else bar.insertBefore(group,bar.querySelector(':scope > .ss-canvas-actions'));
  }
  place();
  tablet.addEventListener('change',place);
  doc.head.append(element('style','ssLoadDisplayStyle',styles));

  let filter=all, printing=false, capturing=false, bookCapture=false;
  let lastModel, project, sessionId, modelId, loads, count, cases, caseCount, revision;
  const drawing=createDrawingLabels(target);
  let arrange=true, lastValues;
  const list=createLoadList(target,{
    snapshot:()=>({
      loads:native.model()?.loads || [],filter,showValues:!!state.show.val,arrange,
      ...(drawing?.state() || {labels:new Map(),visibleIds:[],omitted:0}),
    }),
    setArrange(value) { arrange=value; target.draw(); },
  });
  label.addEventListener('click',event=>{event.stopPropagation();list.open();});
  function updateDetail() {
    const skipped=drawing?.state().omitted || 0;
    const text=!state.show.val ? '수치 꺼짐' : skipped ? '겹침 '+skipped+'건' : '화살표 전체';
    if (detail.textContent!==text) {
      detail.textContent=text;
      group.classList.toggle('has-skipped',!!skipped && state.show.val);
    }
  }
  function updateSelection() {
    select.value=filter;
    group.classList.toggle('filtered',!!filter);
    reset.hidden=!filter;
    lastValues=state.show.val;
    updateDetail();
    if (compact) {
      if (filter) compact.dataset.ssInputValues = (state.show.val ? '하중값 '+select.selectedOptions[0].textContent : '수치 꺼짐')+' · ';
      else delete compact.dataset.ssInputValues;
    }
    select.title=(select.selectedOptions[0]?.title || '') + (state.show.val
      ? ' · 하중값만 구분합니다. 화살표와 편집 대상은 전체 하중입니다.'
      : ' · 일반구조설계에서 수치를 켜면 하중값이 표시됩니다.');
  }
  function editorLabel() {
    if (!panel) return;
    const existing=doc.getElementById('ssLoadEditCase');
    const load = state.sel?.kind==='load' && native.model()?.loads?.find(l=>l.id===state.sel.id);
    const heading = load && panel.querySelector('h3');
    if (!heading) { existing?.remove(); return; }
    const note = existing || element('div','ssLoadEditCase');
    if (!existing) note.setAttribute('role','status');
    const other = !!filter && filter!==caseKey(load.case);
    const view=drawing?.state(), id=String(load.id);
    const skipped=view?.omitted && view.labels.has(id) && !view.visibleIds.includes(id);
    const text = '편집 대상 · '+caseLabel(load.case)+' / '+load.id +
      (other?' · 수치 표시 대상 밖':skipped?' · 도면 겹침 생략':'');
    if (note.textContent!==text) note.textContent=text;
    note.classList.toggle('other',!!(other || skipped));
    if (!existing) heading.after(note);
  }
  function refresh(force=false) {
    const model = native.model();
    const id = model?.meta?.projectId;
    const session = target.SStructuresSelection?.session?.();
    const changed = model!==lastModel || id!==project || session?.sessionId!==sessionId || session?.modelId!==modelId;
    if (changed && !(bookCapture && model===lastModel && id===project)) filter=all;
    if (force || changed || loads!==model?.loads || count!==model?.loads?.length
      || cases!==model?.loadCases || caseCount!==model?.loadCases?.length || revision!==target.__SStructuresResultRevision) {
      if (!force) list.close();
      lastModel=model; project=id;
      sessionId=session?.sessionId; modelId=session?.modelId;
      loads=model?.loads; count=loads?.length;
      cases=model?.loadCases; caseCount=cases?.length;
      revision=target.__SStructuresResultRevision;
      const choices = inputLoadOptions(model);
      if (!count || !choices.some(row=>row.key===filter)) filter=all;
      select.replaceChildren(...choices.map(({key,id,name,count})=>{
        const text = id + (count==null?'':' ('+count+')');
        const option=element('option',null,text);
        option.value=key;
        option.title=name && name!==id ? id+' · '+name+' ('+count+')' : text;
        return option;
      }));
      select.disabled=!count;
      updateSelection();
    } else if (lastValues!==state.show.val) updateSelection();
  }
  function choose(value) {
    filter=value;
    updateSelection();
    target.draw();
  }
  select.addEventListener('change',event=>{ event.stopPropagation(); choose(select.value); });
  group.addEventListener('keydown',event=>{
    if (['Delete','Backspace','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) event.stopPropagation();
  });
  reset.addEventListener('click',()=>{ choose(all); select.focus({preventScroll:true}); });
  if (panel && target.MutationObserver) new target.MutationObserver(editorLabel).observe(panel,{childList:true});

  const modelDraw=target.drawModel3D, loadDraw=target.drawLoad3D;
  target.drawModel3D=function() {
    if (capturing || printing) return modelDraw.apply(this,arguments);
    refresh();
    const viewport=native.getViewport?.();
    const result=drawing && viewport ? drawing.draw(viewport,arrange,modelDraw,this,arguments) :
      modelDraw.apply(this,arguments);
    updateDetail();
    list.sync();
    if (state.sel?.kind==='load') editorLabel();
    return result;
  };
  function recordLoad(load) {
    return drawing.load(load?.id,loadDraw,this,arguments);
  }
  target.drawLoad3D=function() {
    if (printing || capturing) return loadDraw.apply(this,arguments);
    return drawInputLoad(state.show,filter,drawing?recordLoad:loadDraw,this,arguments);
  };
  // Printed drawings do not include the screen selector. Keep their original
  // input labels and restore the user's view after each synchronous capture.
  const capture=target.captureJpeg;
  if (typeof capture==='function') target.captureJpeg=function() {
    if (!filter && !arrange) return capture.apply(this,arguments);
    // Exporting the whole book visits the other pages synchronously and
    // creates a fresh selection session when it returns to this same object.
    if (native.model()!==lastModel && !bookCapture) {
      bookCapture=true;
      queueMicrotask(()=>{ bookCapture=false; });
    }
    capturing=true;
    try { return capture.apply(this,arguments); }
    finally {
      capturing=false;
      if (native.model()===lastModel) target.draw();
    }
  };
  target.addEventListener('beforeprint',()=>{ printing=true; if(filter || arrange) target.draw(); });
  target.addEventListener('afterprint',()=>{ printing=false; if(filter || arrange) target.draw(); });
  refresh(true);
}

const styles = `
#ssLoadDisplay {display:flex;align-items:center;gap:5px;flex:0 0 194px;min-width:0;color:#183957;white-space:nowrap}
#ssLoadDisplay #ssOpenInputLoadList {font:650 12px/15px system-ui,sans-serif;width:62px;height:32px;
  background:#f6faff;color:#064f83;padding:0;border:1px solid #c5d9eb;cursor:pointer}
#ssLoadDisplay #ssOpenInputLoadList:hover {background:#e4f2ff;border-color:#528fb7}
#ssLoadDisplay.has-skipped #ssOpenInputLoadList {background:#fff7df;border-color:#dfbe75}
#ssLoadDisplay.has-skipped small {color:#87480b}
#ssLoadDisplay small {display:block;font:11px/14px system-ui,sans-serif;color:#476379}
#topbar #ssLoadDisplay {order:2;width:194px;margin-left:auto;color:white}
#topbar #ssLoadDisplay #ssOpenInputLoadList {height:30px}
#topbar #ssLoadDisplay :is(select,button) {height:30px}
#ssLoadDisplay :is(select,button) {height:32px;min-width:0;border:1px solid #b7cde0;border-radius:6px;font:12px system-ui;
  background:white;color:#163c5d;padding:0 5px}
#ssLoadDisplay select {flex:1;width:0;text-overflow:ellipsis}
#ssLoadDisplay.filtered select {border-color:#2378af;background:#e7f3ff;color:#044674;font-weight:650}
#ssLoadDisplay button {flex:none;width:30px;padding:0;font-size:18px}
#ssLoadDisplay button:hover {background:#e7f3ff}
#ssModelOnlyBar output[data-ss-input-values]::before {content:attr(data-ss-input-values);color:#ffe094;font-weight:650}
#ssLoadEditCase {margin:4px 0 8px;padding:6px 8px;border-radius:5px;background:#e8f3ff;color:#073d65;
  font:600 12px/1.45 system-ui;overflow-wrap:anywhere}
#ssLoadEditCase.other {background:#fff0cc;color:#7a3b00}
@media screen and (max-width:810px) {
 #ssLoadDisplay {flex-basis:clamp(145px,calc(100vw - 176px),194px)}
}
@media screen and (max-width:354px) {
 #ssLoadDisplay {gap:3px}
 #ssLoadDisplay #ssOpenInputLoadList {font-size:11px;width:56px}
 #ssLoadDisplay.has-skipped small {font-size:10px}
 #ssLoadDisplay #ssResetInputLoadCase {display:none}
 #ssLoadDisplay select {font-size:11px;padding:0 1px}
}
@media print {#ssLoadDisplay,#ssLoadEditCase {display:none!important}}
`;
