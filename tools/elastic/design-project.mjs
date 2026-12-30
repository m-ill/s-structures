// Node-only adapter. It never contacts an external model or alters an input book.
import {statSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runDesign,verifyDesign} from '../../src/design/engine/index.js';
import {alternativeBook,demoRequest,importRequest} from '../../src/ui/design/project.js';
import {designReport} from '../../src/report/danb/designReport.js';
import {standaloneReport} from '../../src/report/danb/reportKit.js';

export function scheduleCsv(result) {
  const columns=['id','group','stage','kind','material','lengthM','Bmm','Hmm','sectionId','fckMPa','fyMPa','fytMPa',
    'coverMm','aggregateMm','toleranceMm','D','top','bottom','sidePerFace','legs','tieD','spacingMm',
    'concreteM3','rebarKg','steelKg','strengthRatio','status','incomplete'];
  const csv=v=>{
    const literal=String(v??'');
    const value=typeof v==='string'&&/^\s*[=+@-]/.test(literal)?"'"+literal:literal;
    return '"'+value.replaceAll('"','""')+'"';
  };
  const rows=[columns];
  for(const stage of ['before','after'])for(const r of result[stage].rows) {
    const {spec:s,quantities:q}=r;
    rows.push([s.id,r.group,stage,s.kind,s.material,s.length,s.b,s.h,s.sectionId,s.fc,s.fy,s.fyt,s.cover,s.aggregate,
      s.tolerance,s.diameter,s.top,s.bottom,s.side,s.material==='rc'?(s.legs??2):null,s.tie,s.spacing,
      q.concreteM3,q.rebarKg,q.steelKg,r.forceRatio,r.status,r.incomplete]);
  }
  return '\uFEFF'+rows.map(r=>r.map(csv).join(',')).join('\r\n')+'\r\n';
}

export async function writeReview(request,folder) {
  const result=runDesign(request);
  const report=designReport(result);
  const html=await standaloneReport(report);
  let copy;
  try{copy=alternativeBook(request,result);}
  catch(e){copy={limit:e.code??'DESIGN_COPY_INVALID'};}
  const payload=JSON.stringify({request,result});
  verifyDesign(JSON.parse(payload).result,request);
  const summary={version:result.version,sourceHash:result.sourceHash,proof:result.proof,
    scope:result.scope,status:result.status,designTransferAllowed:false,changed:result.changed,
    solves:result.solves,before:result.before.summary,after:result.after.summary,
    missing:result.missing,truncated:result.truncated,stop:result.stop,
    ...(result.columnReview?{columnReview:result.columnReview}:{}),
    ...(result.catalogReview?{catalogReview:result.catalogReview}:{}),
    ...(result.comparison?{comparison:result.comparison}:{}),
    reportPages:report.pages.length,book:copy.book?'review.book.json':null,copyLimit:copy.limit??null};
  mkdirSync(folder,{recursive:false});
  const put=(name,text)=>writeFileSync(join(folder,name),text,{flag:'wx'});
  put('input.json',JSON.stringify(request,null,2)+'\n');
  put('review.json',payload+'\n');
  put('members.csv',scheduleCsv(result));
  put('danb.html',html);
  if(copy.book)put(summary.book,JSON.stringify(copy.book,null,2)+'\n');
  put('summary.json',JSON.stringify(summary,null,2)+'\n');
  return summary;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [name,out,...extra]=process.argv.slice(2);
    if(!out||!name||extra.length)throw Error('Usage: node tools/elastic/design-project.mjs <input.json|--example> <new-output-directory>');
    if(name!=='--example'&&statSync(name).size>32*1024**2)throw Error('DESIGN_INPUT_SIZE_LIMIT');
    const request=name==='--example'?demoRequest():importRequest(JSON.parse(readFileSync(name,'utf8').replace(/^\uFEFF/,'')));
    console.log(JSON.stringify(await writeReview(request,out)));
  }catch(error){
    console.error(JSON.stringify({error:error.code??error.message,detail:error.detail??null}));
    process.exitCode=1;
  }
}
