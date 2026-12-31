import {garageExample} from '../../design/garage/example.js';
import {requireProject as ensure} from '../../design/project/contract.js';
import {nextSeedRequest} from '../../design/project/legacyWeight.js';
import {projectRequest,sameLoadBasis} from '../../design/project/workflow.js';
import {createRc31Model} from '../../design/rc31/model.js';
import {projectBay} from '../../examples/projectBay.js';
import {rc31LoadBasis} from '../../examples/projectThree.js';
import {loadDraft,editState} from './inputs.js';
import {extractProductModel} from '../indexNativePersistence.js';
import {projectBook} from './files.js';

export function example(kind){
 if(kind==='garage')return garageExample();
 if(kind==='three')return projectRequest(createRc31Model(),{analysis:'kds',strategy:'repair',basis:rc31LoadBasis(),
  context:{scope:'3층 합성 골조의 시험 하중과 상세. 지반 자료와 부지별 기준 확정 전.',system:'RC 골조 · 시험용'}});
 const {model,basis}=projectBay();
 return projectRequest(model,{strategy:'repair',basis,context:{system:'철근콘크리트 골조',
  scope:'단층 연습용 골조입니다. 치수·재료와 하중계수는 예시이며 현장 조건은 별도 확인합니다.'}});
}
export function createDraft(get,{request,replay,book}){
 const req=structuredClone(request),m=req.model;
 const parking=!!req.garage;
 get('parking').hidden=!parking;
 get('standardSettings').hidden=parking;
 for(const opt of get('strategy').options)opt.disabled=opt.hidden=parking&&!['review','repair'].includes(opt.value);
 if(parking){
  get('name').value=req.context?.name??'주차장 검토';
  get('revision').value=req.context?.revision??'R01';
  get('garageSource').value=req.context?.reference??'';
  get('garageScope').value=req.context?.scope??'';
  get('strategy').value=req.strategy;
  get('erection').value=req.garage.sequence??'combined';
  get('erection').disabled=!!req.garage.continuous;
  return {req,book,replay};
 }
 ensure(m?.members?.length,'PROJECT_FRAME_REQUIRED');
 const edits=editState(m,req.changes??[]);
 const derive=req.basis?.mode==='derive',original=derive?structuredClone(req.sourceBasis??req.basis):null;
 const set=(id,v)=>{get(id).value=v??'';};
 set('name',req.context?.name??m.projectName);
 set('revision',req.context?.revision??'R01');
 for(const key of ['use','standard','drawing'])set(key,req.context?.[key]);
 set('retry',String(req.options?.maxRechecks??1));
 set('scope',req.context?.scope);set('system',req.context?.system);
 set('reference',req.basis?.reference);set('external',req.basis?.externalReference);
 set('max',req.options?.maxChanges??64);
 set('targets',req.options?.memberIds?.join('\n'));set('reason','');
 set('strategy',req.strategy);set('method',req.analysis==='kds'?'kds':m.analysisSettings.pDeltaMethod??(m.analysisSettings.includeGeometricStiffness?'direct':'off'));
 set('loadMode',derive?'derive':'external');
 const noDetail=!['reinforcement','splices','connections','foundations'].some(k=>m.designDetails?.[k]?.length);
 for(const option of get('strategy').options)option.disabled=option.value==='seed'?!noDetail:
  ['manual','repair','economy'].includes(option.value)&&!edits.targets.some(t=>t.eligible);
 get('loadMode').querySelector('option[value="derive"]').disabled=(!!m.analysisSettings.includeSelfWeight||['native','add'].includes(req.seedRequest?.analysis?.selfWeight))&&!derive;
 return {req,replay,book,original,edits,derived:derive?req.basis:loadDraft(m)};
}
export function help(get){
 const mode=get('strategy').value;
 if(!get('parking').hidden){
  get('help').textContent=mode==='repair'?'기존 형상을 유지해 보·판 배근을 제안하고 재해석합니다. 제작 단면·현장 미확인 상세는 잠급니다.':'골조와 제작 상세, 하중 경로 및 원계산서와의 차이를 검토합니다.';
  return;
 }
 get('help').textContent=({review:'원안을 해석합니다. 하중을 바꾸면 전후 결과를 함께 검토합니다.',
  manual:'단면·배근 탭에서 직접 값을 수정하세요. 기초 하부근 간격도 지정할 수 있습니다.',
  repair:'현재 상세를 기준으로 불충족 부재의 보완안을 찾고 전체 골조를 다시 계산합니다.',
  economy:'콘크리트와 직선 주근의 상대 물량으로 후보를 비교하고 연결 상세까지 다시 평가합니다.',
  seed:'기존 배근이 없는 골조에 한해 부재 설계로 초기 배근을 선정합니다. 정착·접합부 등 누락은 표시합니다.'})[mode];
 get('methodNote').textContent=get('method').value==='kds'?
  '상세가 있는 등단면 RC 골조용입니다. 다층·다조합의 정밀 해석은 수십 분이 걸릴 수 있습니다.':
  '각 조합을 개별로 풉니다. 강성·2차 효과의 적용 근거가 부족하면 미검토로 남습니다.';
}
export function compile(get,draft){
 if(draft.req.garage){
  const request=structuredClone(draft.req);
  if(!draft.replay){
   request.strategy=get('strategy').value;
   // Display defaults must not change the source hash when an imported
   // request is run without editing. Preserve an absent optional field.
   const order=get('erection').value;
   if(order!==(request.garage.sequence??'combined'))request.garage.sequence=order;
   for(const [key,field,fallback] of [['name','name','주차장 검토'],['revision','revision','R01'],
    ['reference','garageSource',''],['scope','garageScope','']]){
     const value=get(field).value;
     if(value!==(request.context?.[key]??fallback))(request.context??={})[key]=value.trim();
   }
  }
  return request;
 }
 if(draft.replay)return structuredClone(draft.req);
 const text=id=>get(id).value.trim(),request=structuredClone(draft.req);
 const basis=text('loadMode')==='derive'?structuredClone(draft.derived):{mode:'external'};
 basis.reference=text('reference');
 if(text('external'))basis.externalReference=text('external');else delete basis.externalReference;
 request.basis=basis;
 delete request.sourceBasis;
 if(basis.mode==='derive'&&draft.original&&!sameLoadBasis(basis,draft.original))request.sourceBasis=draft.original;
 request.context={...request.context,name:text('name'),scope:text('scope'),system:text('system'),revision:text('revision')};
 for(const key of ['use','standard','drawing'])if(text(key)||key in request.context)request.context[key]=text(key);
 request.strategy=text('strategy');
 ensure(text('method'),'PROJECT_ANALYSIS_METHOD');
 request.analysis=text('method')==='kds'?'kds':'model';
 const method=text('method')==='kds'?'direct':text('method');
 if(request.model.analysisSettings.pDeltaMethod!==method||
   !!request.model.analysisSettings.includeGeometricStiffness!==(method==='direct')){
  const names={direct:'직접 2차',off:'1차 탄성',legacy:'구형 2차'};
  const old=request.model.analysisSettings.pDeltaMethod??(request.model.analysisSettings.includeGeometricStiffness?'direct':'off');
  if(old!==method)request.context.methodChange=(names[old]||old)+' → '+names[method];
  request.model.analysisSettings.pDeltaMethod=method;
  request.model.analysisSettings.includeGeometricStiffness=method==='direct';
 }
 ensure(request.strategy==='manual'||!draft.edits.edited.some(Boolean),'PROJECT_PENDING_EDITS');
 delete request.changes;
 if(request.strategy==='manual'){
  request.changes=draft.edits.edited.filter(Boolean).map(c=>({...c,...text('reason')?{reason:text('reason')}:{}}));
  ensure(request.changes.length,'PROJECT_CHANGE_INPUT');
 }
 if(['repair','economy'].includes(request.strategy)){
  const memberIds=text('targets').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  request.options={...request.options,maxChanges:get('max').valueAsNumber,maxRechecks:Number(text('retry'))};
  ensure(Number.isInteger(request.options.maxChanges)&&request.options.maxChanges>0&&request.options.maxChanges<=1000,'PROJECT_CHANGE_LIMIT');
  delete request.options.memberIds;
  if(memberIds.length)request.options.memberIds=memberIds;
 }
 return request;
}
function nextContext(input){
 const context={...input},revision=context.revision||'R01';
 delete context.methodChange;
 const match=revision.match(/\d+$/);
 const next=match?revision.slice(0,-match[0].length)+String(BigInt(match[0])+1n).padStart(match[0].length,'0'):revision+'-2';
 context.revision=next.length<=32?next:'R01';
 return context;
}
// If calculation rules change, keep the selected input page and drawings,
// discard prior decisions and require an independent run in the new engine.
function newGarage(book,record){
 const request=structuredClone(record.request);
 if(record.selection==='trial'){
  ensure(record.design?.beams,'PROJECT_REPLAY_CHANGED');
  request.garage.rc.beams=structuredClone(record.design.beams);
  if(record.design.panelDesign)request.garage.panelDesign=structuredClone(record.design.panelDesign);
 }
 request.context={...nextContext(request.context),parent:record.revision};
 return {book,request};
}
export function newReview({book,replay}){
 if(replay.request.garage)return newGarage(book,replay);
 const {request,selection}=replay;
 const basis=selection==='base'?request.sourceBasis??request.basis:request.basis;
 const model=extractProductModel(book);
 return {book,request:projectRequest(model,{basis,analysis:request.analysis,
  context:{...nextContext(request.context),parent:replay.revision},
  ...(request.options?{options:request.options}:{}),...(request.seedRequest?{seedRequest:nextSeedRequest(request,model)}:{})})};
}
export function nextDraft(draft,run,selection,annotations={}){
 const book=projectBook(run.request,run.result,selection,{book:draft.book,...annotations});
 if(run.request.garage)return newGarage(book,book.projectReview);
 const v=run.result[selection],basis=v.ledger.basis??(selection==='base'?run.result.sourceBasis:null)??run.request.basis;
 const context=nextContext(run.request.context);
 return {book,request:projectRequest(v.model,{analysis:run.request.analysis,basis,context:{...context,parent:v.id},
  ...(run.request.options?{options:run.request.options}:{}),...(run.request.seedRequest?{seedRequest:nextSeedRequest(run.request,v.model)}:{})})};
}
