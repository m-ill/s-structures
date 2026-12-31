// Local entry point. No server, remote service or design transfer.
import {readFileSync,statSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {defaultSelection,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {focusMember,projectReadout} from '../../src/design/project/inspect.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {standaloneReport} from '../../src/report/danb/reportKit.js';
import {garageExample} from '../../src/design/garage/example.js';
import {example} from '../../src/ui/project/form.js';
import {acceptReplay,projectBook,readProject} from '../../src/ui/project/files.js';

export async function writeProject(input,folder,{selection,records=false,progress}={}){
 const {request,book,replay}=readProject(input);
 const dir=resolve(folder);
 const files=['project-input.json','project-book.json','project-summary.json','DANB.html'];
 if(records)files.push('project-review.json');
 for(const name of files)if(existsSync(join(dir,name)))throw Error('Output already exists: '+name);
 const result=await runProject(request,{onProgress:progress});
 verifyProject(result,request);
 acceptReplay(replay,result);
 selection??=replay?.selection??defaultSelection(result);
 const view=projectReadout(result,selection);
 const use=replay?.selection===selection;
 const comment=use?replay.comment:'';
 const focus=use&&replay.focus||focusMember(result[selection],result.journal);
 const copy=projectBook(request,result,selection,{book,focus,comment});
 const report=projectReport(result,{selection,focus,comment});
 view.report={sourceId:report.sourceId,pages:report.pages.length,index:report.index,focus,comment};
 const html=await standaloneReport(report);
 const save=(name,data)=>writeFileSync(join(dir,name),data,{flag:'wx'});
 mkdirSync(dir,{recursive:true});
 save(files[0],JSON.stringify(request));
 save(files[1],JSON.stringify(copy));
 save(files[2],JSON.stringify(view,null,2));
 save(files[3],html);
 if(records)save(files[4],JSON.stringify({request,result,selection,focus,comment}));
 return view;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,folder,...options]=process.argv.slice(2);
 if(!file||!folder||options.some(k=>!['base','trial','--records'].includes(k))||
   options.filter(v=>v!=='--records').length>1)
  throw Error('node tools/elastic/project44-cli.mjs <input.json|--example|--three|--garage> <new-output-directory> [base|trial] [--records]');
 const sample=['--example','--three','--garage'].includes(file);
 if(!sample&&statSync(file).size>32*1024**2)throw Error('Project input exceeds 32 MiB');
 const input=file==='--garage'?garageExample():sample?example(file==='--three'?'three':'bay'):readFileSync(file,'utf8');
 const info=await writeProject(input,folder,{selection:options.find(v=>v!=='--records'),records:options.includes('--records'),
  progress:p=>{if(['loads','planning','analysis','bind'].includes(p.stage))
   console.error([p.pass,p.stage,p.item].filter(Boolean).join(' · '));}});
 console.log(JSON.stringify({revision:info.revision,selection:info.selection,decision:info.decision,
  projectStatus:info.projectStatus,counts:info.counts,pages:info.report.pages,designTransferAllowed:false}));
}
