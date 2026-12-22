// Raw input only. The renderer supplies label eligibility, never design forces.
const text = value => value == null ? '' : String(value);
const present = value => text(value).trim() !== '';
const lower = value => value.normalize('NFC').toLowerCase();

export function describeLoadInput(load, fullPrecision=false) {
  const target = [];
  if (present(load.node)) target.push('절점 '+load.node);
  if (present(load.member)) target.push('부재 '+load.member);
  const coord = load.coordinate ?? load.coordinateSystem ?? load.coord;
  const dir = load.direction ?? load.dir;
  const vector = Array.isArray(dir) ? '['+dir.join(', ')+']' : dir;
  const axis = present(vector) ? vector : present(load.axis) ? '축 '+load.axis : '';
  if (present(axis)) target.push([coord,axis].filter(present).join(' '));

  // Format just the visible string. Preserve units, signs and raw magnitudes.
  const numeric = (value,unit) => {
    if (!present(value) || !['number','string'].includes(typeof value) || !Number.isFinite(Number(value))) {
      return '미입력·확인 필요';
    }
    return text(fullPrecision ? value : Number(Number(value).toPrecision(8)))+' '+unit;
  };
  const value = (field,unit) => numeric(load[field],present(load.unit) ? load.unit : unit);
  const ratio = key => present(load[key]) ? text(load[key]) : '미입력';
  if (['udl-partial','trapezoid'].includes(load.type)) target.push('길이비 '+ratio('from')+'–'+ratio('to'));
  if (['point','mmoment'].includes(load.type)) target.push('길이비 '+ratio(load.type==='point'?'t':'at'));
  const details = (kind,amount) => ({kind,amount,where:target.join(' · ') || '대상 미지정'});
  switch (load.type) {
    case 'nodal': return details('절점 하중',value('P','kN'));
    case 'point': return details('부재 집중하중',value('P','kN'));
    case 'nmoment': return details('절점 모멘트',value('M','kN·m'));
    case 'mmoment': return details('부재 모멘트',value('M','kN·m'));
    case 'udl': return details('등분포하중',value('w','kN/m'));
    case 'udl-partial': return details('부분 등분포하중',value('w','kN/m'));
    case 'trapezoid': return details('사다리꼴 하중',value('w1','kN/m')+' → '+value('w2','kN/m'));
    case 'temperature': return details('온도 변화',value('dT','°C'));
    case 'tgradient':
      target.push('높이 '+numeric(load.h,'m'));
      return details('온도 구배','상부 '+value('dTtop','°C')+' · 하부 '+value('dTbot','°C'));
    case 'pressure':
    case 'shellPressure': {
      const shells = new Set([load.shell,load.panel,load.target].filter(present));
      for (const shell of shells) target.push('판·셸 '+shell);
      const keys = ['q','pressure','w'].filter(key=>load[key]!=null);
      return details('판·셸 압력',keys.map(key=>key+' '+value(key,'kN/m²')).join(' · ') || '미입력');
    }
    default: return details(text(load.type) || '종류 미지정','값 형식 확인 필요');
  }
}

function rowsFor(state) {
  const {loads,filter,showValues,arrange,labels,visibleIds,omitted} = state;
  const visible = new Set(visibleIds);
  return loads.map(load=>{
    const id = text(load.id);
    const assigned = load.case!=null && load.case!=='';
    const caseId = assigned ? text(load.case) : '미지정';
    const included = !filter || filter===(assigned?'case:'+caseId:'unassigned');
    const candidate = included && showValues && !!id && (labels.has(id) || labels.has(load.id));
    const shown = included && showValues && !!id && visible.has(id);
    const skipped = candidate && !shown && arrange && omitted>0;
    const status = !included ? (filter==='none'?'수치 숨김':'필터 밖') : !showValues ? '수치 꺼짐'
      : shown ? '화면 표시' : skipped ? '겹침 생략' : '화면 밖·수치 없음';
    const {kind,amount,where} = describeLoadInput(load);
    const raw=describeLoadInput(load,true);
    const search = lower([caseId,id,kind,load.type,where,raw.where].join(' '));
    return {id,caseId,included,skipped,status,kind,amount,where,raw,search};
  });
}

export function createLoadList(target,{snapshot,setArrange}) {
  const doc = target.document;
  let dialog, sync;
  function element(tag,content,id) {
    const node = doc.createElement(tag);
    if (id) node.id=id;
    if (content!=null) node.textContent=content;
    return node;
  }
  function close() {
    const current=dialog;
    if (!current) return;
    if (current.open) current.close();
    current.remove();
    dialog=null;
    sync=null;
  }
  function open() {
    if (dialog?.open) return;
    const modal = element('dialog',null,'ssInputLoadList');
    modal.setAttribute('aria-labelledby','ssLoadListTitle');
    const header=element('div');
    header.className='ll-header';
    const title=element('h2','입력 하중 목록','ssLoadListTitle');
    const exit=element('button','닫기','ssLoadListClose');
    exit.type='button';
    exit.addEventListener('click',close);
    header.append(title,exit);
    const tools=element('div');
    tools.className='ll-tools';
    const find=element('input',null,'ssLoadListFind');
    find.type='search';
    find.placeholder='케이스, 하중 ID, 절점, 부재, 방향';
    find.setAttribute('aria-label','입력 하중 검색');
    find.autocomplete='off';
    const scope=element('select',null,'ssLoadListScope');
    scope.setAttribute('aria-label','목록 범위');
    const arrange=element('input',null,'ssLoadListArrange');
    arrange.type='checkbox';
    const label=element('label','수치 겹침 줄이기');
    label.prepend(arrange);
    tools.append(find,scope,label);
    const summary=element('div',null,'ssLoadListSummary');
    summary.setAttribute('role','status');
    const raw=element('input',null,'ssLoadListRaw');
    raw.type='checkbox';
    const precision=element('label','전체 자릿수');
    precision.prepend(raw);
    const status=element('div');
    status.className='ll-summary';
    status.append(summary,precision);
    const body=element('div',null,'ssLoadListBody');
    body.tabIndex=0;
    body.setAttribute('role','list');
    body.setAttribute('aria-label','입력 하중과 화면 표시 상태');
    modal.append(element('style',styles),header,tools,status,body);

    let rows,filterName,previous;
    function render() {
      const words=lower(find.value.trim()).split(/\s+/);
      const fragment=doc.createDocumentFragment();
      let count=0;
      for (const row of rows) {
        if (scope.value==='case' && !row.included || scope.value==='omitted' && !row.skipped) continue;
        if (!words.every(word=>row.search.includes(word))) continue;
        const line=element('div');
        line.dataset.loadId=row.id;
        line.setAttribute('role','listitem');
        const identity=element('div'), data=element('div');
        const displayed=raw.checked?row.raw:row;
        identity.append(element('strong',row.caseId+' / '+(row.id || 'ID 미지정')),element('small',displayed.where));
        data.append(element('span',row.kind),element('strong',displayed.amount));
        data.title=row.raw.amount;
        const badge=element('span',row.status);
        badge.className=row.skipped?'ll-skipped':'ll-status';
        line.append(identity,data,badge);
        fragment.append(line);
        count++;
      }
      if (!count) fragment.append(element('p',rows.length?'조건에 맞는 하중이 없습니다.':'입력 하중이 없습니다.'));
      body.replaceChildren(fragment);
      body.scrollTop=0;
      summary.textContent=count+'건 · 필터 '+filterName+' · '+(raw.checked?'입력 원값':'유효 8자리');
    }
    function refresh(state=snapshot()) {
      previous=state;
      rows=rowsFor(state);
      arrange.checked=state.arrange;
      const filter=state.filter;
      filterName=!filter?'전체':filter==='none'?'수치 숨김':filter==='unassigned'?'미지정':filter.slice(5);
      if (!state.showValues) filterName+=' (수치 꺼짐)';
      const selected=scope.value || 'all';
      const choices=[['all','전체 입력',rows.length],['case','현재 필터',rows.filter(r=>r.included).length],
        ['omitted','겹침 생략',rows.filter(r=>r.skipped).length]];
      scope.replaceChildren(...choices.map(([key,name,n])=>{
        const option=element('option',name+' ('+n+')');
        option.value=key;
        return option;
      }));
      scope.value=selected;
      render();
    }
    // A resize or a switch to a different screen can reflow the drawing
    // while this dialog remains open. Keep the search, scope and scroll.
    sync=()=>{
      const next=snapshot();
      if (previous.filter===next.filter && previous.arrange===next.arrange &&
        previous.showValues===next.showValues && previous.labels.size===next.labels.size &&
        previous.visibleIds.length===next.visibleIds.length &&
        previous.visibleIds.every((id,i)=>next.visibleIds[i]===id) &&
        [...previous.labels.keys()].every(id=>next.labels.has(id))) return;
      const scroll=body.scrollTop;
      refresh(next);
      body.scrollTop=scroll;
    };
    arrange.addEventListener('change',()=>setArrange(arrange.checked));
    raw.addEventListener('change',()=>{
      const scroll=body.scrollTop;
      render();
      body.scrollTop=scroll;
    });
    find.addEventListener('input',render);
    scope.addEventListener('change',render);
    for (const type of ['keydown','keyup','keypress','input','change','click']) {
      modal.addEventListener(type,e=>{
        e.stopPropagation();
        if (type!=='keydown'||e.isComposing) return;
        if (e.key==='Escape') { e.preventDefault(); close(); }
        else if ((e.ctrlKey||e.metaKey) && ['s','k'].includes(e.key.toLowerCase())) e.preventDefault();
        else if (e.key==='Tab' && (e.shiftKey ? e.target===exit : e.target===body)) {
          e.preventDefault();
          (e.shiftKey?body:exit).focus();
        }
      });
    }
    modal.addEventListener('close',()=>{ if (dialog===modal) close(); });
    refresh();
    dialog=modal;
    doc.body.append(modal);
    modal.showModal();
  }
  return {open,close,sync:()=>sync?.()};
}

const styles=`
#ssInputLoadList {box-sizing:border-box;width:min(850px,calc(100vw - 20px));height:min(720px,calc(100dvh - 20px));
  max-width:none;max-height:none;margin:auto;padding:0;border:none;border-radius:12px;overflow:hidden;
  background:#fff;color:#183957;font:14px/1.4 system-ui,'Malgun Gothic',sans-serif;
  box-shadow:0 15px 60px #0825404a;color-scheme:light;word-break:keep-all;overflow-wrap:anywhere}
#ssInputLoadList[open] {display:flex;flex-direction:column}
#ssInputLoadList::backdrop {background:#102d4c66}
#ssInputLoadList * {box-sizing:border-box}
#ssInputLoadList .ll-header {display:flex;flex:none;align-items:center;justify-content:space-between;
  padding:10px 16px;background:#103c66;color:white}
#ssLoadListTitle {margin:0;color:white;font:700 17px/1.3 system-ui}
#ssInputLoadList :is(input,select,button) {min-width:0;height:36px;padding:0 9px;border:1px solid #b3cadd;
  border-radius:6px;color:#123b5e;background:white;font:inherit;margin:0}
#ssInputLoadList button {cursor:pointer;padding:0 14px;font-weight:650}
#ssInputLoadList :is(input,select,button,#ssLoadListBody):focus-visible {outline:2px solid #2486d3;outline-offset:-2px}
#ssInputLoadList .ll-tools {flex:none;display:grid;grid-template-columns:1fr auto auto;align-items:center;
  padding:12px 16px 4px;gap:10px;background:#f1f7fc}
#ssLoadListFind {width:100%}
#ssInputLoadList label {display:flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap;font:inherit}
#ssInputLoadList input[type=checkbox] {width:17px;height:17px;padding:0;accent-color:#1267ae}
#ssInputLoadList .ll-summary {display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;font-size:13px;color:#345977;background:#f1f7fc;padding:5px 16px 10px;
  border-bottom:1px solid #cedfea;max-height:16%;overflow:auto}
#ssLoadListBody {flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;font-variant-numeric:tabular-nums}
#ssLoadListBody [data-load-id] {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr) 110px;
  gap:12px;align-items:center;padding:10px 16px;border-bottom:1px solid #dae6f0}
#ssLoadListBody [data-load-id]:nth-child(even) {background:#f8fbff}
#ssLoadListBody strong,#ssLoadListBody small {display:block}
#ssLoadListBody small {font-size:13px;color:#405f79}
#ssLoadListBody div>strong {font-weight:650}
#ssLoadListBody [data-load-id]>span {justify-self:end;padding:3px 7px;border-radius:5px;font-size:12px}
#ssLoadListBody .ll-skipped {background:#fff0ce;color:#824100}
#ssLoadListBody .ll-status {background:#e7f2fc;color:#174f79}
#ssLoadListBody p {text-align:center;padding:12px}
@media(max-width:600px){
 #ssInputLoadList {font-size:13px}
 #ssInputLoadList .ll-tools {grid-template-columns:minmax(0,1fr) auto;gap:6px;padding:8px 10px 3px}
 #ssLoadListFind {grid-column:1/-1}
 #ssInputLoadList .ll-header {padding:6px 10px}
 #ssInputLoadList .ll-summary {font-size:12px;padding:4px 10px 7px}
 #ssLoadListBody [data-load-id] {grid-template-columns:minmax(0,1fr) auto;gap:4px 6px;padding:9px 10px}
 #ssLoadListBody [data-load-id]>div:nth-child(2) {grid-area:2/1/3/3;display:flex;flex-wrap:wrap;gap:2px 8px}
}
@media(max-height:400px){
 #ssInputLoadList {height:calc(100dvh - 8px)}
 #ssInputLoadList .ll-header {padding:4px 10px}
 #ssInputLoadList .ll-tools {padding:5px 10px 2px;gap:4px}
 #ssInputLoadList :is(input[type=search],select,button) {height:32px}
 #ssInputLoadList .ll-summary {padding:3px 10px 5px}
}
@media print {#ssInputLoadList[open] {display:none}}
`;
