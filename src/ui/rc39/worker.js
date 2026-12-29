import {review39} from '../../design/rc39/review.js';
import {match39,validate39} from '../../design/rc39/packet.js';
import {reference39} from '../../design/rc39/reference.js';
self.onmessage=({data})=>{
 try{
  const known=validate39(reference39);
  const {result,rows}=review39({full:data.full,progress:(step,i,n)=>{
   if(i===1||i%2===0||i===n)self.postMessage({step,i,n});
  }});
  if(data.full)match39(result,known);
  for(const k of ['direct','sway'])for(const zone of ['basic','all']){
   const a=result.comparison[k].after[zone],b=known.comparison[k].after[zone];
   for(const field of Object.keys(b))if(typeof b[field]==='number'&&a[field]!==b[field])
    throw Error('C39 '+k+' '+zone+' '+field);
  }
  self.postMessage({rows,full:data.full,source:result.source});
 }catch(err){self.postMessage({error:String(err?.message??err)});}
};
