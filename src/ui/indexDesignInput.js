import { DESIGN_INPUT_UNITS, MEMBER_DESIGN_FIELDS } from '../modeling/designInputCommands.js';
import { DESIGN_BASIS_NUMERIC_FIELDS } from '../design/designBasisInput.js';
import { PRACTICAL_DESIGN_TYPES, PRACTICAL_RECORD_CHANNEL, practicalInputFields, practicalCommandFromFields, practicalCommandFromRecord } from '../modeling/practicalInputContract.js';

const labels = {
  'material-record':'재료 물성·규격 입력',
  'section-record':'단면 치수 입력',
  'splice-record':'철근 겹침이음 입력', 'design-profile-record':'프로젝트 적용 범위·하중 검토', 'reinforcement-record':'RC 실제 배근 입력', 'connection-record':'접합부 입력', 'ground-record':'지반 자료 입력', 'foundation-record':'독립기초 입력',
  'design-basis':'설계기준', 'generate-loads':'기준 하중 생성', 'node-mass':'절점 질량',
  'mass-source':'질량원', 'load-case':'하중 케이스', load:'하중', combination:'수동 조합',
  'generate-combinations':'규칙 조합 생성', 'member-assignment':'재료·단면 할당',
  'member-design':'부재 설계 속성', 'analysis-case':'해석 케이스',
};
const f=(key,label,kind='text',values)=>({key,label,kind,values});
const mode=f('mode','작업','select',['create','update']);
const optionLabels={create:'새로 만들기',update:'기존 값 수정',strength:'강도설계',allowable:'허용응력설계',service:'사용성',false:'아니요',true:'예',dead:'고정하중',live:'활하중',roofLive:'지붕 활하중',wind:'풍하중',seismic:'지진하중',snow:'적설하중',rain:'우수하중',temperature:'온도하중',other:'기타',static:'정적',modal:'모달',responseSpectrum:'응답스펙트럼',buckling:'좌굴',linearTha:'선형 시간이력',nodal:'절점력',udl:'등분포력',nmoment:'절점 모멘트',mmoment:'부재 모멘트'};
const basisLabels={floorArea:'기준 층 면적',roofArea:'지붕 면적',deadLoad:'고정하중',liveLoad:'활하중',roofLiveLoad:'지붕 활하중',windPressureX:'X 풍압',windPressureY:'Y 풍압',seismicCoefficientX:'X 지진계수',seismicCoefficientY:'Y 지진계수',seismicLiveLoadFactor:'지진 질량 활하중계수',accidentalEccentricityRatio:'우발 편심비'};
const identity=[mode,f('id','ID'),f('name','이름')];
const memberIds=f('memberIds','부재 ID (쉼표 구분)');
const caseFields={
  static:[f('comboId','조합 ID'),f('pDeltaMethod','P–Delta','select',['off','direct','legacy'])],
  modal:[f('modalModeCount','모드 수','number'),f('massSource','질량원 ID'),f('prestressed','초기응력','select',['false','true']),f('gravityCombinationId','중력 조합 ID')],
  responseSpectrum:[f('modalModeCount','모드 수','number'),f('massSource','질량원 ID'),f('method','조합법','select',['SRSS','CQC']),f('directions','방향 (x,y,z)'),f('dampingRatio','감쇠비','number'),f('scale','스펙트럼 배율 (m/s²)','number'),f('points','각 행: 주기(s), Sa(g)','rows')],
  buckling:[f('modeCount','모드 수','number'),f('maxIterations','최대 반복','number'),f('preloadCombinationId','선행 조합 ID')],
  linearTha:[f('integration','적분','select',['direct','modal']),f('modalModeCount','모드 수','number'),f('massSource','질량원 ID'),f('direction','방향','select',['x','y','z']),f('dampingRatio','감쇠비','number'),f('dt','시간 간격 (s)','number'),f('accelerations','가속도 값 (쉼표/줄 구분)','rows'),f('accelerationUnit','가속도 단위','select',['m/s2','g']),f('accelerationScale','가속도 배율','number')],
};
function fields(type,kind) {
  if(PRACTICAL_DESIGN_TYPES.includes(type))return practicalInputFields(type,kind).map(row=>{
    const values=row.kind==='boolean'?['false','true']:row.values;
    return {...row,label:`${row.label}${row.unit?` (${row.unit})`:''}`,kind:row.kind==='boolean'?'select':['bars','ids'].includes(row.kind)?'rows':row.kind,values:values&&row.required===false?['',...values.filter(value=>value!=='')]:values};
  });
  switch(type) {
    case 'design-basis': return [f('designMethod','설계법','select',['','strength','allowable']),...DESIGN_BASIS_NUMERIC_FIELDS.map(x=>f(x.id,`${basisLabels[x.id]} (${x.unit})`,'number'))];
    case 'generate-loads': return [];
    case 'node-mass': return [f('nodeIds','절점 ID (쉼표 구분)'),...['x','y','z'].map(x=>f(x,`${x} 질량 (kN·s²/m)`,'number'))];
    case 'mass-source': return [f('id','질량원 ID'),f('entries','각 행: 하중 케이스 ID, 계수','rows'),...['includeNodeMass','includeMemberMass','includeSelfWeight','activate'].map(x=>f(x,{includeNodeMass:'절점 질량 포함',includeMemberMass:'부재 질량 포함',includeSelfWeight:'자중 포함',activate:'활성 질량원으로 지정'}[x],'select',['false','true'])),f('gravity','중력 가속도 (m/s²)','number')];
    case 'load-case': return [...identity,f('loadType','하중 유형','select',['dead','live','roofLive','wind','seismic','snow','rain','temperature','other'])];
    case 'load': return [mode,f('id','하중 ID'),f('loadType','하중 유형','select',['nodal','udl','nmoment','mmoment']),f('targetId','절점 또는 부재 ID'),f('case','하중 케이스 ID'),f('dir','방향','select',['+x','-x','+y','-y','+z','-z']),f('magnitude','크기 (절점력 kN / 분포력 kN/m / 모멘트 kN·m)','number'),f('at','부재 모멘트 위치 (0~1, 해당 시)','number')];
    case 'combination': return [...identity,f('purpose','용도','select',['strength','service']),f('factors','각 행: 하중 케이스 ID, 계수','rows')];
    case 'generate-combinations': return [f('rulePackId','규칙 팩 ID'),f('method','설계법','select',['strength','allowable'])];
    case 'member-assignment': return [memberIds,f('matId','재료 ID'),f('secId','단면 ID')];
    case 'member-design': return [memberIds,...Object.entries(MEMBER_DESIGN_FIELDS).map(([key,unit])=>f(key,`${key} (${unit})`,'number'))];
    case 'analysis-case': return [...identity,f('kind','해석 종류','select',Object.keys(caseFields)),...(caseFields[kind||'static']||[])];
    default: throw new Error('지원하지 않는 입력 유형입니다.');
  }
}
const split=value=>String(value||'').split(/[,\s]+/).filter(Boolean);
const number=value=>{if(String(value??'').trim()===''||!Number.isFinite(Number(value))) throw new Error('유한한 숫자를 입력하세요.');return Number(value);};
function pairs(value) {
  const rows=String(value||'').split(/\r?\n/).filter(x=>x.trim()).map(row=>{
    const parts=row.trim().split(/[,\s]+/);if(parts.length!==2) throw new Error('각 행에 ID와 계수 두 값을 입력하세요.');return [parts[0],number(parts[1])];
  });
  if(new Set(rows.map(x=>x[0])).size!==rows.length) throw new Error('중복 행 ID입니다.');
  return rows;
}
// The form adapter only maps units and fields; all validation/mutation belongs
// to the same service used by SStructuresAgent.
export function designInputCommandFromFields(type,values) {
  if(PRACTICAL_DESIGN_TYPES.includes(type))return practicalCommandFromFields(type,values);
  const data={};
  for(const field of fields(type,values.kind)) if(values[field.key]!==undefined && String(values[field.key]).trim()!=='') {
    data[field.key]=field.kind==='number'?number(values[field.key]):String(values[field.key]).trim();
  }
  switch(type) {
    case 'design-basis': return {type,patch:data};
    case 'generate-loads': return {type};
    case 'node-mass': return {type,nodeIds:split(data.nodeIds),mass:['x','y','z'].map(x=>number(data[x])),unit:'kN.s2/m'};
    case 'mass-source': return {type,...data,entries:pairs(data.entries).map(([id,factor])=>({case:id,factor})),...Object.fromEntries(['includeNodeMass','includeMemberMass','includeSelfWeight','activate'].filter(k=>k in data).map(k=>[k,data[k]==='true']))};
    case 'load-case': return {type,...data};
    case 'load': {
      const nodal=['nodal','nmoment'].includes(data.loadType),moment=['nmoment','mmoment'].includes(data.loadType);
      if(data.at!==undefined && data.loadType!=='mmoment') throw new Error('위치는 부재 모멘트에만 적용됩니다.');
      return {type,mode:data.mode,value:{id:data.id,type:data.loadType,[nodal?'node':'member']:data.targetId,case:data.case,dir:data.dir,[moment?'M':nodal?'P':'w']:data.magnitude,unit:moment?'kN.m':nodal?'kN':'kN/m',...(data.loadType==='mmoment'?{at:data.at}:{})}};
    }
    case 'combination': return {type,...data,factors:Object.fromEntries(pairs(data.factors))};
    case 'generate-combinations': return {type,...data};
    case 'member-assignment': return {type,...data,memberIds:split(data.memberIds)};
    case 'member-design': {const {memberIds,...patch}=data;return {type,memberIds:split(memberIds),patch};}
    case 'analysis-case': {
      const {mode,id,name,kind,...settings}=data;
      if('prestressed' in settings) settings.prestressed=settings.prestressed==='true';
      if(kind==='responseSpectrum') {
        const {method,directions,dampingRatio,scale,points,...rest}=settings;
        return {type,mode,id,name,kind,settings:{...rest,spectrum:{method,directions:split(directions),dampingRatio,scale,points:pairs(points).map(([period,sa])=>({period:number(period),sa}))}}};
      }
      if(kind==='linearTha') {settings.accelerations=split(settings.accelerations).map(number);settings.timeUnit='s';}
      return {type,mode,id,name,kind,settings};
    }
  }
}

export function createDesignInputController(bridge) {
  return {
    preview(commands,requestId) { return bridge.previewDesignInputChanges({requestId,units:{...DESIGN_INPUT_UNITS},commands}); },
    apply(preview) { return bridge.applyDesignInputChanges(preview); },
    undo() { return bridge.undoDesignInputChanges(); },
    redo() { return bridge.redoDesignInputChanges(); },
  };
}

export function installIndexDesignInput(target,bridge) {
  const doc=target.document;
  const host=doc?.querySelector?.('[data-ss-ribbon-panel="elastic"]');
  if(!host || !doc.body) return null;
  const controller=createDesignInputController(bridge);
  const clear=node=>{for(const child of Array.from(node.children)) node.removeChild(child);node.textContent='';};
  const el=(tag,text)=>{const node=doc.createElement(tag);if(text) node.textContent=text;return node;};
  const button=(text,action)=>{const node=el('button',text);node.type='button';node.addEventListener('click',action);return node;};
  const panel=el('section');panel.id='ssDesignInputs';panel.hidden=true;
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label','탄성설계 입력 변경');
  panel.style.cssText='position:fixed;inset:8% 8%;z-index:19000;background:#fff;color:#172338;border:1px solid #b6c3d6;border-radius:10px;padding:20px;overflow:auto;box-shadow:0 12px 50px #0005;font:14px system-ui';
  const style=el('style');style.textContent='#ssDesignInputs button{padding:8px 12px;margin:4px 6px 4px 0;border:1px solid #b6c3d6;border-radius:6px;background:#eef3fa;color:#183d68;cursor:pointer}#ssDesignInputs button:disabled{opacity:.45;cursor:default}#ssDesignInputs input,#ssDesignInputs select,#ssDesignInputs textarea{padding:8px;border:1px solid #b6c3d6;border-radius:5px;font:inherit;min-width:0}#ssDesignInputs h2{margin:0 0 10px}#ssDesignInputs p{margin:10px 0}';panel.appendChild(style);
  panel.appendChild(el('h2','탄성설계 입력 변경'));
  panel.appendChild(el('p','입력을 변경안에 추가한 뒤 미리보기를 확인하고 적용하세요. 적용 후 해석을 다시 실행해야 합니다.'));
  const type=el('select');type.setAttribute('aria-label','입력 유형');
  for(const [value,label] of Object.entries(labels)) {const option=el('option',label);option.value=value;type.appendChild(option);}
  type.value='design-basis';
  const typeLabel=el('label','입력 유형');
  typeLabel.className='ss-design-type';
  typeLabel.appendChild(type);
  panel.appendChild(typeLabel);
  const form=el('div');form.className='ss-design-form';panel.appendChild(form);
  style.textContent+=`
    #ssDesignInputs .ss-design-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr));gap:12px;margin:14px 0}
    #ssDesignInputs .ss-design-type{display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;font-weight:600}
    #ssDesignInputs .ss-design-form label{min-width:0;overflow-wrap:anywhere;font-size:13px}
    #ssDesignInputs .ss-design-form :is(input,select,textarea){width:100%;max-width:100%;box-sizing:border-box}
    #ssDesignInputs .ss-design-form textarea{min-height:84px;resize:vertical}
    #ssDesignInputs .ss-ux-fieldset{min-width:0;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))}
    #ssDesignInputs :is(pre,ol,p){overflow-wrap:anywhere}
    #ssDesignInputs :is(pre,p,ol):empty,#ssDesignInputs button[hidden]{display:none}
    #ssDesignInputs ol{padding-left:26px;margin:6px 0}
    #ssDesignInputs ol button{min-height:30px;padding:3px 8px;margin:2px 0 2px 12px}
    #ssDesignInputs [role=status]{background:#eef5fb;border-left:3px solid #1380b5;padding:8px 12px;margin:8px 0;line-height:1.5}
    #ssDesignInputs [role=status].is-error{background:#fff3eb;border-color:#ad4b10;color:#8e3d0d}
    #ssDesignInputs button.ss-primary:not(:disabled){background:#08669f;color:#fff;border-color:#08669f}
  `;
  const queue=el('ol'),status=el('p'),review=el('pre');status.setAttribute('role','status');review.style.cssText='white-space:pre-wrap;max-height:30vh;overflow:auto;background:#f3f6fa;padding:12px';
  queue.setAttribute('aria-label','대기 중인 변경안');
  let commands=[],preview=null,inputs={},appliedCases=[];
  const goReview=button('설계 검토로 이동',()=>{
    panel.hidden=true;
    bridge.designReviewPanel.open({caseIds:appliedCases});
  });
  goReview.hidden=true;
  const apply=button('변경안 적용',()=>{
    if(!preview?.ok)return;
    const result=controller.apply(preview);
    show(result);
    if(result.ok){
      appliedCases=commands.filter(c=>c.type==='analysis-case'&&c.kind==='static'&&c.settings.comboId).map(c=>c.id);
      commands=[];renderQueue();
      goReview.hidden=!appliedCases.length||!bridge.designReviewPanel?.open;
      status.textContent=goReview.hidden?'변경안을 적용했습니다. 해석을 다시 실행하세요.':`정적 케이스 ${appliedCases.join(', ')} 적용 완료. 설계 검토에서 케이스를 실행하세요.`;
      goReview.scrollIntoView?.({block:'nearest'});
    }
    preview=null;apply.disabled=true;
  });
  apply.disabled=true;apply.className='ss-primary';
  const previewButton=button('변경안 미리보기',()=>{
    if(!commands.length)return;
    preview=controller.preview(commands,`ui-${target.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`}`);
    show(preview);
    apply.disabled=!preview.ok;
  });
  function renderQueue(){
    clear(queue);
    commands.forEach((command,index)=>{
      const key=command.id||command.value?.id||command.memberIds?.join(', ')||command.nodeIds?.join(', ');
      const item=el('li',[labels[command.type],key,command.settings?.comboId].filter(Boolean).join(' · '));
      const remove=button('제거',()=>{
        commands.splice(index,1);invalidate();renderQueue();
        status.textContent=commands.length?`${commands.length}개 변경 대기 중`:'대기 중인 변경안이 없습니다.';
      });
      remove.setAttribute('aria-label',`${index+1}번 변경안 제거`);
      item.appendChild(remove);queue.appendChild(item);
    });
    previewButton.disabled=!commands.length;
    clearButton.disabled=!commands.length;
    continueCase.hidden=!commands.some(c=>c.type==='combination'&&c.id);
  }
  function show(result) {
    status.classList?.toggle('is-error',!result.ok);
    status.textContent=result.ok?(result.undoneRequestId?'설계 입력을 실행취소했습니다. 해석을 다시 실행하세요.':result.changed?'변경 내용을 확인했습니다.':'변경 사항이 없습니다.'):`차단: ${result.code||result.message}`;
    review.textContent=result.ok ? `${result.sourceIdentity?`원본: ${result.sourceIdentity.inputHash}\n`:''}영향 부재: ${(result.affectedMemberIds||[]).join(', ')}\n${(result.changes||[]).map(x=>`${x.path}: ${JSON.stringify(x.before)} → ${JSON.stringify(x.after)}`).join('\n')}\n${(result.warnings||[]).map(x=>x.message||x.code||String(x)).join('\n')}` : JSON.stringify(result.details||result.message||'',null,2);
    status.scrollIntoView?.({block:'nearest'});
  }
  function invalidate() {
    preview=null;apply.disabled=true;goReview.hidden=true;
    review.textContent='';status.textContent='';status.classList?.remove('is-error');
  }
  function draftChanged(){
    if(!preview&&!review.textContent&&goReview.hidden)return;
    invalidate();
    if(commands.length)status.textContent='새 입력은 대기 중인 변경안에 포함되지 않습니다. 변경안에 추가한 뒤 다시 미리 보세요.';
  }
  function combinedRows(){
    const saved=bridge.getCurrentModel?.()?.loadCombinations||[];
    return [...new Map([...saved,...commands.filter(c=>c.type==='combination'&&c.id)].map(row=>[row.id,row])).values()];
  }
  function render(kind='static',preserved={}) {
    if(type.value==='material-record'&&!['steel','concrete','timber','masonry'].includes(kind))kind='steel';
    if(type.value==='section-record'&&!['RECT','SQUARE','H','BOX','PIPE','CIRC'].includes(kind))kind='RECT';
    clear(form);inputs={};
    loadButton.hidden=!PRACTICAL_RECORD_CHANNEL[type.value];
    const groups=new Map();
    const hostFor=field=>{
      if(type.value!=='material-record'||kind!=='concrete')return form;
      const title=/Attachment|attachment/.test(field.key)?'부착 시점':/creep|shrinkage/.test(field.key)?'재하·최종 시점':'기본 물성·강도';
      if(!groups.has(title)){const group=el('fieldset');group.className='ss-ux-fieldset';group.appendChild(el('legend',title));form.appendChild(group);groups.set(title,group);}
      return groups.get(title);
    };
    for(const field of fields(type.value,kind)) {
      const wrap=el('label',field.label);wrap.style.cssText='display:flex;flex-direction:column;gap:4px';
      const input=el(field.kind==='select'?'select':field.kind==='rows'?'textarea':'input');
      input.setAttribute('aria-label',field.label);input.dataset.field=field.key;
      if(field.kind==='select') for(const value of field.values) {const option=el('option',value?(({steel:'강재',concrete:'콘크리트',timber:'목재',masonry:'조적',assumed:'가정값',specified:'지정값',verified:'확인값',off:'사용 안 함',legacy:'기존 방식',direct:'직접 해석'}[value]||optionLabels[value]||value)):(field.required===false?'미지정':'변경 안 함'));option.value=value;input.appendChild(option);}
      if(['comboId','gravityCombinationId','preloadCombinationId'].includes(field.key)){
        const list=el('datalist');list.id='ss-design-'+field.key;
        for(const combo of combinedRows()){const option=el('option',combo.name||combo.id);option.value=combo.id;list.appendChild(option);}
        input.setAttribute('list',list.id);wrap.appendChild(list);
      }
      input.addEventListener('input',draftChanged);
      input.addEventListener('change',draftChanged);
      if(field.kind==='select') input.value=field.values[0];
      if(field.kind==='number') {input.type='number';input.step='any';}
      if(field.key in preserved) input.value=preserved[field.key];
      if(field.key==='kind'||field.key==='shape') {input.value=kind;input.addEventListener('change',()=>render(input.value,Object.fromEntries(Object.entries(inputs).map(([key,node])=>[key,node.value]))));}
      inputs[field.key]=input;wrap.appendChild(input);hostFor(field).appendChild(wrap);
    }
    for(const title of ['기본 물성·강도','재하·최종 시점','부착 시점'])if(groups.has(title))form.appendChild(groups.get(title));
  }
  type.addEventListener('change',()=>{draftChanged();render();});
  const loadButton=button('등록값 불러오기',()=>{
    const channel=PRACTICAL_RECORD_CHANNEL[type.value];
    if(!channel){status.textContent='재료·단면·배근·접합·지반·기초 입력 유형을 선택하세요.';return;}
    const id=inputs.id?.value.trim();
    if(!id){status.textContent='불러올 ID를 입력하세요.';return;}
    try {
      const raw=inputs.version?.value.trim();
      const found=bridge.getDesignRecords({channel,id,...(raw?{version:number(raw)}:{})});
      if(!found.rows.length){status.textContent='등록된 입력이 없습니다.';return;}
      const command=practicalCommandFromRecord(type.value,found.rows[0]);
      const values=Object.fromEntries(Object.entries(command).map(([key,value])=>[key,key==='bars'?value.map(bar=>`${bar.y}, ${bar.z}, ${bar.diameter}${bar.nominalAreaMm2!==undefined?`, ${bar.nominalAreaMm2}, ${bar.designation}`:''}`).join('\n'):Array.isArray(value)?value.join(', '):String(value)]));
      render(command.kind??command.shape??'static',values);invalidate();
      status.textContent=`${id}@${command.version}을 불러왔습니다. 수정 사항은 새 버전 번호로 적용하세요.`;
    } catch(e){status.textContent=`입력을 불러오지 못했습니다: ${e.code||e.message}`;}
  });
  panel.appendChild(loadButton);
  const addButton=button('변경안에 추가',()=>{
    invalidate();
    try {
      const values=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value]));
      commands.push(designInputCommandFromFields(type.value,values));
      renderQueue();
      status.textContent=`${commands.length}개 변경 대기 중. 미리보기에서 적용할 내용을 확인하세요.`;
    } catch(e) {status.classList?.add('is-error');status.textContent=e.message;}
    status.scrollIntoView?.({block:'nearest'});
  });
  addButton.className='ss-primary';
  panel.appendChild(addButton);
  const clearButton=button('비우기',()=>{commands=[];invalidate();renderQueue();status.textContent='대기 중이던 변경안을 비웠습니다.';});
  clearButton.title='대기 중인 변경안 모두 비우기';
  panel.appendChild(clearButton);
  const continueCase=button('조합으로 정적 케이스 준비',()=>openStaticCase({comboId:commands.findLast(c=>c.type==='combination')?.id}));
  panel.appendChild(continueCase);
  panel.appendChild(queue);
  panel.appendChild(previewButton);
  panel.appendChild(apply);
  panel.appendChild(button('설계 입력 실행취소',()=>{invalidate();show(controller.undo());}));
  panel.appendChild(button('설계 입력 다시실행',()=>{
    invalidate();
    const result=controller.redo();show(result);
    if(result.ok&&result.changed)status.textContent='설계 입력을 다시 적용했습니다. 해석을 다시 실행하세요.';
  }));
  panel.appendChild(button('닫기',()=>{panel.hidden=true;}));panel.appendChild(status);panel.appendChild(goReview);panel.appendChild(review);
  doc.body.appendChild(panel);
  const notice=el('span','설계 입력 변경 · 이전 결과는 무효입니다. 해석을 다시 실행하세요.');
  notice.id='ssDesignInputStale';notice.hidden=true;notice.setAttribute('role','status');notice.style.cssText='color:#8a3600;white-space:normal;max-width:260px';host.appendChild(notice);
  function prepareWindow(){
    if(doc.getElementById?.('ssPhase13Workspace')?.hidden===false)target.SStructuresPhase13Workspace?.close?.();
    bridge.elasticSetupWorkflow?.close?.();bridge.designReviewPanel?.close?.();
  }
  function open(){
    prepareWindow();
    const hash=preview?.sourceIdentity?.inputHash;
    if(hash&&bridge.getWorkflowInputIdentity&&hash!==bridge.getWorkflowInputIdentity().inputHash){
      invalidate();
      status.textContent='모델이 변경되었습니다. 대기 중인 변경안을 다시 미리 보세요.';
    }
    panel.hidden=false;
  }
  host.appendChild(button('설계 입력 변경',()=>bridge.designInputPanel?.open?bridge.designInputPanel.open():open()));
  function openStaticCase({comboId}={}){
    prepareWindow();
    invalidate();
    const combos=combinedRows();
    const combo=combos.find(row=>row.id===comboId)||combos[0];
    if(combo){
      const existing=[...(bridge.getCurrentModel?.()?.analysisCases||[]),...commands.filter(c=>c.type==='analysis-case')];
      const ids=new Set(existing.map(row=>row.id));
      let index=1;
      while(ids.has('STATIC-'+index))index++;
      type.value='analysis-case';
      render('static',{mode:'create',id:'STATIC-'+index,name:`정적 해석 ${index}`,comboId:combo.id,pDeltaMethod:'off'});
      status.textContent='하중 조합과 해석 방식을 확인하고 변경안에 추가하세요.';
    }else{
      type.value='combination';render();
      status.textContent='먼저 하중 조합을 변경안에 추가하세요. 이어서 이 조합으로 정적 케이스를 만들 수 있습니다.';
    }
    panel.hidden=false;
    if(panel.__uxShell?.body)panel.__uxShell.body.scrollTop=0;
  }
  render();renderQueue();
  return {...controller,openStaticCase,open,close(){panel.hidden=true;},openRecord({type:recordType,id,seed={}}){
    const channel=PRACTICAL_RECORD_CHANNEL[recordType];
    if(!channel)throw Error('INPUT_RECORD_TYPE_REQUIRED');
    let command;
    if(id){
      const found=bridge.getDesignRecords({channel,id,limit:1});
      if(!found.rows?.length)throw Error('INPUT_RECORD_NOT_FOUND');
      command=practicalCommandFromRecord(recordType,found.rows[0]);
    }else command=Object.fromEntries(Object.entries(seed).filter(([key,value])=>['memberId','nodeId'].includes(key)&&typeof value==='string'));
    const values=Object.fromEntries(Object.entries(command).map(([key,value])=>[key,key==='bars'?value.map(bar=>`${bar.y}, ${bar.z}, ${bar.diameter}${bar.nominalAreaMm2!==undefined?`, ${bar.nominalAreaMm2}, ${bar.designation}`:''}`).join('\n'):Array.isArray(value)?value.join(', '):String(value)]));
    type.value=recordType;render(command.kind??command.shape??'static',values);invalidate();
    prepareWindow();panel.hidden=false;
    if(panel.__uxShell?.body)panel.__uxShell.body.scrollTop=0;
    status.textContent=id?`${id}@${command.version} 등록값입니다. 수정 후 새 버전 번호로 변경안을 확인하세요.`:'검사에서 요구한 입력 유형과 대상을 열었습니다. 필요한 자료를 입력하고 변경안을 확인하세요.';
  }};
}
