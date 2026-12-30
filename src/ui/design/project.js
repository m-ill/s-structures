import {createIndexStartupSampleModel} from '../../examples/indexStartupSample.js';
import {createProductBook,extractProductModel} from '../indexNativePersistence.js';
import {DESIGN_VERSION,verifyDesign} from '../../design/engine/index.js';
import {reviewRequest} from '../../design/engine/stored.js';
import {proposalLimit,proposedModel,verifyProposal} from '../../design/engine/proposedModel.js';

export function demoRequest(){
  const model=createIndexStartupSampleModel();
  model.projectName='RC 단층 골조 · 설계 연습';
  model.analysisSettings.includeSelfWeight=true;
  for(const m of model.members){
    m.matId='concrete';m.secId=m.design.role==='column'?'rcsq400':'rc3050';
  }
  return {version:DESIGN_VERSION,model,name:model.projectName,analysis:{selfWeight:'native'},
    settings:{maxTrials:6,maxIterations:2,beamEndSpacing:true}};
}

export function importRequest(input){
  // Never trust a previous report or rehydrate a saved result as an approval.
  if(input?.version===DESIGN_VERSION)return input;
  if(input?.request?.version===DESIGN_VERSION)return input.request;
  return reviewRequest(extractProductModel(input));
}

export function alternativeBook(request,result){
  verifyDesign(result,request);
  const limit=proposalLimit(result);
  if(limit)return {limit};
  const model=proposedModel(request,result);
  const book=createProductBook(model,{title:'단면·배근 검토안'});
  const reopened=extractProductModel(JSON.stringify(book));
  verifyProposal(reopened,request,result);
  return {book};
}
