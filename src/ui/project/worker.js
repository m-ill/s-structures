import {runProject,verifyProject} from '../../design/project/workflow.js';

self.onmessage=async({data:request})=>{
 try{
  const result=await runProject(request,{onProgress:progress=>self.postMessage({progress})});
  verifyProject(result,request);
  self.postMessage({result});
 }catch(e){
  self.postMessage({error:{code:e.code||e.message||'PROJECT_ERROR',detail:e.detail??e.details}});
 }
};
