// The request is a command, never a user Book or a set of supplied forces.
import {execute37} from '../../design/rc31/rc37Review.js';
import {reference37} from '../../design/rc31/rc37Reference.js';

self.onmessage=({data})=>{
 try{
  const result=execute37(data,reference37,progress=>self.postMessage({progress}));
  self.postMessage({result});
 }catch(e){
  self.postMessage({error:e.message||'RC37_WORKER'});
 }finally{self.close();}
};
