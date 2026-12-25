import {read35} from '../../design/rc31/rc35Results.js';

let running=false;
self.onmessage=async({data})=>{
 if(running)return;
 running=true;
 try{
  const {trial,depth}=read35(data);
  const send=(done,total,comboId,offset)=>self.postMessage({type:'progress',done,total,comboId,offset});
  const result=depth==='stations'?
   (await import('../../design/rc31/rc35Deep.js')).stations35(trial,send):
   (await import('../../design/rc31/rc35Review.js')).review35(trial,send);
  self.postMessage({type:'result',result});
 }catch(e){self.postMessage({type:'failure',message:e?.message??'연산 오류'});}
 finally{self.close();}
};
