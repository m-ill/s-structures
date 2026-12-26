import {read36,bind36,flags36} from './rc36Results.js';
import {sweep36} from './rc36Sweep.js';
import {RC36_HASH} from './rc36Model.js';

async function stability(send){
 const [{review35},{restraint36},{trial36},{offset36}]=await Promise.all([
  import('./rc35Review.js'),import('./rc36Restraint.js'),import('./rc36Trial.js'),import('./rc36Offset.js')
 ]);
 const stage=base=>(i,n,label,offset)=>send(base+i,220,label,offset);
 const old=review35('R35',stage(0)),restraint=restraint36(old);
 const {direct,sway,sensitivity,shifted,groundVerified}=old.foundation;
 const reference={sweep:sweep36(old.cases),foundation:{direct,sway,sensitivity,shifted,groundVerified}};
 const trial=trial36(stage(100)),offset=offset36(stage(200));
 return {schema:'rc36-stability-v1',...flags36,sourceHash:RC36_HASH,restraint,reference,trial,offset};
}

export async function review36(input,progress=()=>{}){
 const {step}=read36(input);
 let r;
 if(step==='position'){
  const {compare36}=await import('./rc36Position.js');
  r=compare36((i,n,id,x,k)=>progress(i+({detail:0,R35:18,R36:36})[k],54,id,x));
 }else if(step==='stability')r=await stability(progress);
 else if(step==='alternatives')r=(await import('./rc36Alternatives.js')).alternatives36(progress);
 else if(step==='capacity')r=(await import('./rc36Capacity.js')).trialCapacity36(progress);
 else{
  const {reviewTies36,trialTies36}=await import('./rc36Ties.js');
  r=(step==='ties35'?reviewTies36:trialTies36)(progress);
 }
 return bind36(step,r);
}
