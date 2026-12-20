import {retainedBytes} from '../core/resourceBudget.js';
import {normalizeIndexResult} from './indexResultCompatibility.js';
import {selectStaticResult,resultCanDisplay} from './resultSelectionProjection.js';

// Own a single isolated legacy drawing projection. Never solve or mutate a record.
export function createNativeCanvasResult({runtime,budget}){
 const owner=budget.nextOwner('native-canvas-result');let source=null,selectedId=null;
 function clear(){source=null;selectedId=null;runtime?.clearAnalysisView?.();budget.release(owner);}
 return {clear,dispose:clear,sync(record,comboId,current){
  if(!runtime?.publishAnalysisView)return;
  if(!current||!resultCanDisplay(record)||record.kind!=='static'){clear();return;}
  const selected=selectStaticResult(record.payload,comboId||record.settings?.comboId);
  if(!selected.available){clear();return;}
  if(source===record&&selectedId===selected.comboId)return;
  clear();
  try{
   // Reserve clone and compatibility aliases before allocating the projection.
   budget.reserve(owner,retainedBytes(selected.result)*3+16384);
   const result=structuredClone(selected.result),id=selected.comboId==='ENVELOPE'?'ENV':selected.comboId;
   // Keep all available choices, but only copy the selected result for drawing.
   const family=record.payload.pDelta?.enabled ? record.payload.pDelta : record.payload;
   const names=new Map((record.payload.combos || []).map(combo=>[combo.id,combo.name]));
   const combos=Object.entries(family.byCombo || {}).filter(([,entry])=>{
     const row=family===record.payload ? entry : entry?.result;
     return row && row.ok!==false;
   }).map(([key])=>({id:key,name:names.get(key)||key}));
   const analysis=normalizeIndexResult({ok:true,combos,byCombo:id==='ENV'?{}:{[id]:result},
     envelope:id==='ENV'?result:null});
   analysis.hasEnvelope=!!family.envelope && family.envelope.ok!==false;
   budget.reserve(owner,retainedBytes(analysis));
   runtime.publishAnalysisView(analysis,result,id);
   source=record;selectedId=selected.comboId;
  }catch(error){clear();throw error;}
 }};
}
