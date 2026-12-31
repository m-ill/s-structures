import {stableHash} from '../../core/stableHash.js';
import {createProductBook,extractProductModel,PRODUCT_BOOK_FORMAT} from '../indexNativePersistence.js';
import {PROJECT_VERSION,projectRequest,selectedRevision,verifyProject} from '../../design/project/workflow.js';
import {projectTrace} from '../../design/project/inspect.js';
import {modelHash,projectEngine,requireProject as ensure,checkRequest,select} from '../../design/project/contract.js';
import {DESIGN_VERSION} from '../../design/engine/input.js';

export function readProject(input){
 const data=typeof input==='string'?JSON.parse(input):input;
 const book=data?.book??data;
 const native=book?.format===PRODUCT_BOOK_FORMAT;
 if(native&&book.projectReview){
  const actual=extractProductModel(book);
  const {checksum,...p}=book.projectReview;
  ensure(stableHash(p)===checksum&&p.version===PROJECT_VERSION&&p.projectStatus==='PENDING_REVIEW'&&
   p.designTransferAllowed===false&&p.modelHash===modelHash(actual)&&p.page===book.activePageId&&
   p.inputHash===checkRequest(p.request)&&['base','trial'].includes(p.selection),'PROJECT_BOOK_CHANGED');
  return {request:p.request,replay:p,book};
 }
 const req=data?.request??data;
 if(req?.version===PROJECT_VERSION){
  checkRequest(req);
  return {request:req};
 }
 if(req?.version===DESIGN_VERSION){
  ensure(req.model,'PROJECT_FRAME_REQUIRED');
  const seedRequest=select(req,'name settings seed analysis members catalog');
  seedRequest.analysis??={};
  return {request:projectRequest(extractProductModel(req.model),{seedRequest})};
 }
 return {request:projectRequest(extractProductModel(book)),book:native?book:null};
}
export function acceptReplay(record,result){
 if(!record)return;
 const r=selectedRevision(result,record.selection);
 if(record.design)ensure(stableHash(record.design)===stableHash(r.design),'PROJECT_REPLAY_CHANGED');
 if(record.focus)projectTrace(r,record.focus);
 ensure(record.digest===result.digest&&record.inputHash===result.inputHash&&record.revision===r.id&&
  record.modelHash===r.modelHash&&record.summaryHash===stableHash(r.summary),'PROJECT_REPLAY_CHANGED');
}
// Keep the native book readable by the main modeller. Store inputs and a small
// replay receipt, never an imported status to be displayed as a fresh analysis.
export function projectBook(request,result,selection,{book,comment='',focus}={}){
 verifyProject(result,request);
 const revision=selectedRevision(result,selection),model=revision.model;
 const copyModel=structuredClone(model);
 for(const row of copyModel.analysisCases||[]){
  if(row.lastRun||!['not-run',undefined].includes(row.status)){
   row.status='stale';
   row.staleReason='프로젝트 설계에서 선택한 개정 사본';
  }
 }
 const generated=createProductBook(copyModel,{title:'프로젝트 설계 · 검토용'});
 if(book){
  const title=book.activePageId??book.pages[0]?.id;
  const source=book.pages.find(p=>p.id===title);
  ensure(source&&book.pages.filter(p=>p.id===title).length===1,'PROJECT_PAGE_REQUIRED');
  const original=extractProductModel(book);
  // Allow only the two fields explicitly controlled by the analysis picker.
  const alternate=structuredClone(original);
  if(!request.garage)for(const k of ['pDeltaMethod','includeGeometricStiffness']){
   if(Object.hasOwn(request.model.analysisSettings,k))alternate.analysisSettings[k]=request.model.analysisSettings[k];
   else delete alternate.analysisSettings[k];
  }
  const replay=book.projectReview&&readProject(book).replay;
  ensure(request.garage?replay?.request?.garage&&(replay.inputHash===result.inputHash||
   request.context?.parent===replay.revision):modelHash(alternate)===result.sourceHash||replay?.inputHash===result.inputHash,'PROJECT_BOOK_SOURCE');
  generated.version=Math.max(generated.version,book.version||1);
  generated.activePageId=title;
  const copy=structuredClone(book.pages);
  copy.find(p=>p.id===title).model=generated.pages[0].model;
  generated.pages=copy;
 }
 const parent=book?.projectReview;
 const history=[...parent?.history??[]];
 if(parent&&parent.inputHash!==result.inputHash)
  history.push(select(parent,'revision digest selection modelHash summaryHash comment'));
 const record={version:PROJECT_VERSION,page:generated.activePageId,request:structuredClone(request),
  engine:projectEngine,history,...(request.garage&&selection==='trial'?{design:revision.design}:{}),...(focus?{focus:structuredClone(focus)}:{}),
  comment:String(comment).slice(0,600),selection,revision:revision.id,summaryHash:stableHash(revision.summary),
  modelHash:revision.modelHash,digest:result.digest,inputHash:result.inputHash,
  projectStatus:'PENDING_REVIEW',designTransferAllowed:false};
 generated.projectReview={...record,checksum:stableHash(record)};
 acceptReplay(readProject(JSON.stringify(generated)).replay,result);
 return generated;
}
