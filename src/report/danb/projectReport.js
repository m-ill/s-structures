import {garageBook} from './garageBook.js';
import {DANB_TEMPLATE,framePages} from './reportKit.js';
import {projectPlanPages} from './projectPlans.js';
import {verifyProject,selectedRevision,defaultSelection} from '../../design/project/workflow.js';
import {esc,stats,bookCss,header,alertLine,note,table,grids,rule,short} from './projectLayout.js';
import {loadPages,analysisPages,sectionPages} from './projectBasis.js';
import {changePages,recordPages} from './projectCompare.js';
import {changedMarks} from '../../design/project/inspect.js';
import {conditions} from './projectConditions.js';
import {stabilityPages} from './projectStability.js';
import {pathPages} from './projectPath.js';
import {label,decisions,methods,strategies,groups,explain,terms} from './projectLabels.js';

function overview(ctx){
 const {result:r,current:v}=ctx,{counts,entities,pending,aggregates,review}=v.summary;
 const m=v.model,types=[...new Set(entities.map(e=>e.category))],scope=v.coverage.projectProfile;
 const entries=types.map(k=>{
  const xs=entities.filter(e=>e.category===k);
  return [label(groups,k),xs.length,xs.reduce((a,x)=>a+x.total,0),xs.filter(x=>x.ng).length,
   xs.filter(x=>x.incomplete).length,xs.filter(x=>x.review).length];
 });
 const contents='<div class="pj-toc">'+ctx.index.map(([title,n])=>'<a href="#pj-page-'+n+'"><span>'+esc(title)+
  '</span><b>'+String(n).padStart(2,'0')+'</b></a>').join('')+'</div>';
 const sub=r.sectionComparison;
 return '<div class="pj-kicker">DANB　/　구조계산서　·　'+esc(ctx.edition)+'</div><div class="pj-name">'+esc(short(ctx.name,80))+'</div>'+
  alertLine('프로젝트 발행 보류　·　'+(r.trial?'대안 비교 결과　':'')+label(decisions,r.decision)+'　·　개별 검토 결과를 승인 또는 시공 근거로 사용할 수 없습니다.')+
  stats([['조합별 검토',v.summary.total+'행',entities.length+'개 대상 · '+v.scope.combos+'개 조합'],
   ['불충족',counts.NG+'행','대상 '+entities.filter(e=>e.ng).length+'개',counts.NG],
   ['미검토',counts.NOT_CHECKED+'행','방법 확인 '+review+'행',pending]])+
  header(1,'설계 개요와 적용 범위','개정 '+v.id.slice(0,12))+
  table(['절점','골조','등록 상세¹','해석법','검토 방식'],[[m.nodes.length,m.members.length,
   ['reinforcement','connections','foundations','splices'].reduce((a,k)=>a+(m.designDetails?.[k]?.length||0),0),
   methods[v.method],r.sourceBasis&&r.strategy==='review'?'하중 수정':label(strategies,r.strategy)]],true,[13,13,15,33,26])+
  note('¹ 배근·접합부·기초·이음의 이력 포함. 판정에는 최신 연결 상세를 사용합니다. 구조방식　'+short(r.context?.system||scope.structuralSystem||'미입력',75))+
  note(short(r.context?.scope||scope.decisionReference||'현장별 하중과 구조시스템, 적용 기준의 확정이 필요합니다.',180),true)+
  header(null,'대상별 확인 현황','행 수와 대상 수 구분')+
  table(['분류','대상','검토 행','NG 대상','미완료 대상','방법 확인 대상'],entries,true,[18,13,14,16,19,20])+
  note('미완료 '+pending+'행에는 종합 판정 '+aggregates+'행이 포함됩니다. 동일 대상에 여러 조합·항목이 있으며 유형별 대상 수는 서로 겹칠 수 있습니다.')+
  (sub?rule('부재 단면 비교',sub.status+' · '+sub.solves+'회 계산 · 프로젝트 발행 보류'):'')+
  header(null,'계산서 찾아보기','쪽 번호')+contents+
  note('도면의 부재·접합부·지점 기호를 누르면 해당 대상의 지배 검토표로 이동합니다.');
}
function closeReview(ctx){
 const {result:r,current:v}=ctx;
 ctx.start('남은 확인과 개정 기록');
 const issues=[...r.issues,...v.issues];
 const reasons=new Map();
 for(const row of v.rows){
  if(!(row.incomplete||row.methodReviewRequired||row.status==='NG'))continue;
  if(row.checkId.endsWith('code-compliance'))continue;
  const reason=row.reason??(row.methodReviewRequired?'검토법 확인':'근거 확인');
  const id=JSON.stringify([row.category,row.checkId,reason]);
  if(!reasons.has(id))reasons.set(id,{check:row.checkId,reason,count:0,ids:new Set(),first:row});
  const bucket=reasons.get(id);
  bucket.count++;bucket.ids.add(row.entityId);
 }
 const action=[...reasons.values()].map(x=>[label(terms,x.check),x.ids.size,x.count,
  x.first.entityId+' · '+x.first.comboId,explain(x)]);
 if(action.length)grids(ctx,9,'확인이 필요한 검토','종합 판정 제외',['항목','대상','행','첫 대상과 조합','검토 사유'],action,
  [19,8,7,25,41],'불충족, 미완료 또는 별도 검토법 확인이 필요한 항목입니다. 개별 검토가 미완료이면 상위 판정도 보류합니다.');
 const issueRows=issues.map(i=>[i.memberId??i.caseId??i.comboId??i.id??'공통',i.code,explain(i)]);
 const small=issueRows.length<5&&issueRows.every(row=>row.every(v=>String(v).length<68));
 if(!small)grids(ctx,9,'입력과 적용 범위 확인','검토 사항',['대상','항목','확인 사항'],issueRows,[20,33,47]);
 const summary=v.summary;
 const receipt=[['원본 모델',r.sourceHash],['계산 요청',r.inputHash],['선택 모델',v.modelHash],['분석·검토 개정',v.id],
  ['검토 기록',r.digest],['검토 규칙',r.engine.rules]];
 ctx.add(header(9,'프로젝트 발행 조건','검토용 개정')+
  alertLine('발행 보류　·　설계자 검토와 독립적인 현장 근거 확인이 필요합니다. 자동 발행과 설계 전송은 허용되지 않습니다.')+
  table(['충족','NG','미검토','비해당','주의','실패'],[['OK','NG','NOT_CHECKED','N_A','WARN','FAILED'].map(k=>summary.counts[k])],true,[16,16,18,18,16,16])+
  (small&&issueRows.length?table(['대상','코드','확인 사항'],issueRows,true,[17,35,48]):'')+
  note('단면과 배근의 검토비, 적용 조합의 적정성, 구조시스템과 상세가 모두 확인되어야 합니다. 입력된 기준 판본의 현장 적용 및 규정 해석을 별도로 검토하세요.',true)+
  note('도면은 입력 모델에서 작성한 검토용 구조도입니다. 지반 조사·시공 상세·안전 확인을 대신하지 않습니다. 최종 적용 전에 기초별 치수와 반력에 맞는 외부 확인 자료를 대조하세요.')+
  (v.method!=='off'?note('2차 모멘트의 동일 위치 비교 결과와 변곡점 부근의 적용 판단을 분리합니다. 적용 범위가 확정되지 않은 초과를 임의로 제외하지 않았습니다.'):'')+
  header(null,'재현 정보','SHA-256')+table(['기록','식별값'],receipt,true,[21,79])+
  note('이 식별값은 같은 입력과 결과의 재현 여부를 대조하기 위한 값입니다. 작성자 전자서명이나 승인 기록이 아닙니다.')+
  note('새 개정을 비교하려면 프로젝트 설계에서 검토 사본을 열고 저장값과 재실행 결과를 대조하세요. '+r.version));
}

export function projectReport(result,{selection=defaultSelection(result),focus,comment=''}={}){
 verifyProject(result);
 const v=selectedRevision(result,selection),input=result.context||{};
 if(v.kind==='garage')return garageBook(result,v,selection,focus,comment);
 const name=input.name||v.model.projectName||'구조설계 검토';
 const edition=(input.revision||'R01')+' · '+(selection==='trial'?'변경안':'원안');
 const changedIds=selection==='trial'?changedMarks(result.journal):[];
 const planRevision=short(input.revision||'R01',5)+'/'+(selection==='trial'?'변경':'원안');
 const targets=new Map(v.summary.entities.map(({entityId},i)=>[entityId,i+1]));
 const pages=projectPlanPages(v.model,{project:name,revision:planRevision,sourceId:v.id,changedIds,targets});
 const cover=pages.length;
 const index=[['구조도',1],['설계 개요',cover+1]];
 const ctx={result,current:v,focus,comment,edition,name,index,targets,basis:selection==='base'&&result.sourceBasis||result.basis,
  start:title=>index.push([title,pages.length+1]),add:body=>pages.push(body)};
 pages.push('');
 conditions(ctx);
 loadPages(ctx);
 analysisPages(ctx);
 stabilityPages(ctx);
 sectionPages(ctx);
 changePages(ctx);
 pathPages(ctx);
 recordPages(ctx);
 closeReview(ctx);
 pages[cover]=overview(ctx);
 const strip='<div class="pj-strip"><a href="#pj-page-'+(cover+1)+'">단비 구조계산서　/　목차</a><span>'+
  esc(short(edition,32))+'　·　발행 보류</span></div>';
 const body=pages.map((p,i)=>i<cover?p:'<div class="pj-body">'+strip+p+'</div>');
 body[0]+='<style>'+bookCss+'</style>';
 const framed=framePages(body,v.id).map((p,i)=>p.replace('<div class="page','<div id="pj-page-'+(i+1)+'" class="page'));
 return {ok:true,template:DANB_TEMPLATE,sourceId:v.id,digest:result.digest,selection,
  title:name+' · 단비 구조계산서 · '+edition+' · 발행 보류',pages:framed,index,designTransferAllowed:false};
}
