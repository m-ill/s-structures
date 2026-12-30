import {runDesign} from '../../design/engine/index.js';
import {alternativeBook} from './project.js';

self.onmessage=({data:request})=>{
  try{
    const onProgress=p=>self.postMessage({progress:p});
    const result=runDesign(request,{onProgress});
    let copy;
    try{copy=alternativeBook(request,result);}
    catch(e){copy={limit:e.code??'DESIGN_COPY_INVALID'};}
    self.postMessage({result,copy});
  }catch(e){
    self.postMessage({error:{code:e.code||e.message||'DESIGN_RUN_FAILED',detail:e.detail??e.details}});
  }
};
