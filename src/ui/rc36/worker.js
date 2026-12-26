import {review36} from '../../design/rc31/rc36Review.js';

let started=false;
self.onmessage=async({data})=>{
 if(started)return;
 started=true;
 try{
  const result=await review36(data,(done,total,label,offset)=>
   self.postMessage({type:'progress',done,total,label,offset}));
  self.postMessage({type:'result',result});
 }catch(error){
  self.postMessage({type:'failure',message:error?.message||'계산 중 오류'});
 }finally{self.close();}
};
