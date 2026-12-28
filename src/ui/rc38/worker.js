import {detail38,scope38} from '../../design/rc31/rc38Review.js';
import {geometry38,trace38,capacities38} from '../../design/rc31/rc38Summary.js';
import {coordinates38,ledger38,match38} from '../../design/rc31/rc38Exports.js';

let detail,scope;
onmessage=({data:{job,basic}})=>{
 try{
  if(job==='start'||job==='full'){
   const progress=(i,n)=>{if(i%4===0||i===n)postMessage({kind:'progress',i,n});};
   detail=detail38();
   match38('geometry',geometry38(detail));
   postMessage({kind:'detail',panels:detail.joints.panels});
   scope=scope38({strength:job==='full',progress});
   match38('scope',trace38(scope));
   if(scope.strength)match38('strength',capacities38(scope.strength));
   postMessage({kind:'scope',rows:scope.rows,full:!!scope.strength});
  }else if(job==='coordinates'){
   postMessage({kind:'file',name:'coordinates.json',data:JSON.stringify(coordinates38(detail))});
  }else{
   postMessage({kind:'file',name:job+(basic?'-18':'-100')+'.csv',data:ledger38(scope,job,basic)});
  }
 }catch(e){postMessage({kind:'error',reason:String(e.message).slice(0,160)});}
};
