import {DANB_TEMPLATE,esc,framePages} from './reportKit.js';
import {garageCss} from './garageLayout.js';
import {garageSectionPages} from './garageSections.js';
import {garageSheets,planBook} from './garageSheets.js';
import {basisPages,coverPage,garageAnalysis} from './garageBasis.js';
import {catalogPages,panelPages,memberPages,jointPages,castPages} from './garageMembers.js';
import {foundationPages,matPages,foundationDetails} from './garagePiles.js';
import {diagnosticPages} from './garageStudies.js';
import {comparisonPages,revisions,issues,routeAndRecord} from './garageCompare.js';
import {garageFocus} from '../../design/garage/trace.js';

export function garageBook(result,v,selection,focus,comment) {
  const {garage:g,context={}}=result, sheets=garageSheets(g),cuts=garageSectionPages(g,v),cover=sheets.length+cuts.length;
  const name=context.name||'주차장 구조설계',edition=(context.revision??'R01')+' · '+(selection==='trial'?'변경안':'원안');
  const pages=Array(cover+1).fill(''),index=[['구조 평면도',1],['계산서 개요',cover+1]],targets=new Map();
  if (cuts.length)index.splice(1,0,['PC·중공판과 기초 상세도',sheets.length+1]);
  pages.splice(sheets.length,cuts.length,...cuts);
  if (sheets.length>g.layout.levels.length)index.splice(1,0,['구역별 확대',g.layout.levels.length+1]);
  const ctx={g,v,result,name,edition,comment,selection,pages,index,targets,focus:focus??garageFocus(v),
    start:t=>index.push([t,pages.length+1]),add:p=>pages.push(p)};
  for (const write of [basisPages,garageAnalysis,catalogPages,panelPages,memberPages,jointPages,castPages,
    foundationPages,matPages,foundationDetails,comparisonPages,diagnosticPages,revisions,issues,routeAndRecord])write(ctx);
  pages[cover]=coverPage(ctx);
  const strip='<div class="pj-strip"><a href="#pj-page-'+(cover+1)+'">단비 구조계산서　/　목차</a><span>'+
    esc(edition.slice(0,37))+'　·　발행 보류</span></div>';
  const drawings=planBook(sheets,targets,name,edition,cover+1);
  const content=pages.map((p,i)=>i<sheets.length?drawings[i]:'<div class="pj-body pg">'+strip+p+'</div>');
  content[0]+='<style>'+garageCss+'</style>';
  const framed=framePages(content,v.id).map((p,i)=>p.replace('<div class="page','<div id="pj-page-'+(i+1)+'" class="page'));
  return {ok:true,template:DANB_TEMPLATE,sourceId:v.id,digest:result.digest,selection,
    title:name+' · 단비 구조계산서 · '+edition+' · 발행 보류',pages:framed,index,designTransferAllowed:false};
}
