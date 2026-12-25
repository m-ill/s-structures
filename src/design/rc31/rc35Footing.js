// One simultaneous contact witness. The 100-combination batch and the
// dimensional sensitivity are separately reproducible, optional evidence.
import {evaluateProvidedFooting} from '../foundation/providedFooting.js';
import {resolveFootingLoadLedger} from '../foundation/footingLoadLedger.js';
import {validateModel} from '../../core/model.js';
import {pressurePlane} from './rc34Pressure.js';
import {frameHash} from './analysis.js';
import {RC35_FRAMES,require35 as need} from './rc35Models.js';

import {bandInputs,splitStudy} from './rc35Bands.js';

const configs=[
 ['source',3178,3178,585,0,0],['x3650',3650,3178,585,0,0],['x3750',3750,3178,585,0,0],
 ['nominal',3765,3175,593,0,0],['leastContact',3760,3170,588,-10,-10],
 ['shortExtension',3770,3170,598,-10,10],
 ['band',3950,3175,585,0,0],['bandContact',3945,3170,580,-10,-10],['bandExtension',3955,3170,590,-10,10],
 ['balance',3890,3170,585,0,0],['balanceContact',3885,3165,580,-10,-10],['balanceExtension',3895,3165,590,-10,10]
];
export const foundationItems=Object.freeze({
 anchorage:'철근 정착',distribution:'중앙대 분포',depth:'두께',spacing:'철근 순간격',
 'column-transfer':'기둥 전달',punching:'뚫림전단',flexure:'휨','one-way-shear':'1방향 전단',
 reinforcement:'소요 철근',overturning:'압축합력 위치'
});
const close=(x,y)=>Number.isFinite(x)&&Math.abs(x-y)<1e-7;

function scenario(model,option){
 const [name,W,L,H,x,y]=option,book=structuredClone(model);
 for(const f of book.designDetails.foundations){
  need(f.B===3.178&&f.L===3.178&&f.thickness===.585&&f.cover===.09&&f.columnEmbedmentLength===.4&&
   !f.columnOffsetX&&!f.columnOffsetY&&f.barDistribution==='uniform','FOOTING_INPUT');
  f.B=W/1000;f.L=L/1000;f.thickness=H/1000;
  if(L!==3178){
   f.columnOffsetX=x/1000;f.columnOffsetY=y/1000;
   f.barDistribution='kds-centered-band';
   f.reinforcement.topB.spacing=.1415;
   f.reinforcement.topL.spacing=.220;
   f.reinforcement.bottomL.spacing=.110;
   bandInputs(f,name.startsWith('band')?'band':name.startsWith('balance')?'balance':'nominal');
  }
 }
 if(L!==3178)need(validateModel(book).ok,'TEST_FOOTING');
 return {name,W,L,H,x,y,book};
}

export function footingWitness(model,cases){
 need(frameHash(model)===RC35_FRAMES.R35&&cases.length===100,'FOOTING_FRAME');
 const c=cases.find(x=>x.comboId==='MIN-EY-N'&&x.offset===-.05);
 const nodeId='N002',combo=model.loadCombinations.find(t=>t.id===c?.comboId);
 need(combo&&Object.keys(combo.factors).every(k=>combo.factors[k]===c.factors[k]),'FOOTING_CASE');
 const options=configs.map(option=>{
  const {name,W,L,H,x,y,book}=scenario(model,option);
  const f=book.designDetails.foundations.find(v=>v.nodeId===nodeId);
  const results={};
  for(const method of ['direct','sway']){
   const reactions=Object.fromEntries(c.support[method].map(v=>[v.nodeId,
    {rx:v.rx,ry:v.ry,rz:v.rz,rmx:v.mx,rmy:v.my,rmz:v.rzMoment}]));
   const r=reactions[nodeId];
   const ledger=resolveFootingLoadLedger(book,f,r,combo);
   const N=r.rz+2.4*9.80665*f.B*f.L*f.thickness*combo.factors.D;
   const Mx=r.rmx-f.thickness*r.ry+y*r.rz/1000,My=r.rmy+f.thickness*r.rx-x*r.rz/1000;
   const Mz=r.rmz+(x*r.ry-y*r.rx)/1000;
   need(ledger.ok&&[N,Mx,My,Mz].every((v,i)=>close(v,ledger[['totalN','totalMx','totalMy','totalMz'][i]])),
    'BEARING_LEDGER');
   const p=pressurePlane(f.B,f.L,N,Mx,My);
   const out=evaluateProvidedFooting(book,f,{combo,reactions});
   const limit=out['foundation-overturning'];
   need(close(limit.contact.qmin,p.qMinKPa)&&close(limit.contact.qmax,p.qMaxKPa)&&
    limit.reason==='COMPRESSION_RESULTANT_POSITION_ONLY; CODE_STABILITY_FACTORS_PENDING'&&
    out['foundation-ground-review'].status==='NOT_CHECKED'&&out['foundation-bearing'].status==='NOT_CHECKED',
    'BEARING_SCOPE');
   const checks=Object.keys(foundationItems).map(key=>{
    const v=out['foundation-'+key];
    need(v&&['OK','NOT_CHECKED','NG'].includes(v.status),'FOOTING_RESULT');
    return {key,ratio:Number.isFinite(v.ratio)?v.ratio:null,status:v.status,
     met:v.status==='OK'&&!v.incomplete&&!v.incompleteReasons?.length&&v.ratio>=0&&
      Number.isFinite(v.ratio)&&v.ratio<=1};
   });
   results[method]={N,Mx,My,Mz,minFull:p.trialMinKPa,maxPressure:p.qMaxKPa,partial:p.partial,
    checks,incomplete:checks.filter(q=>!q.met).length};
  }
  const split=['nominal','balance','band'].includes(name)?splitStudy(book,f):null;
  return {name,W,L,H,x,y,results,split};
 });
 need(frameHash(model)===RC35_FRAMES.R35,'SOURCE_MUTATION');
 return {comboId:c.comboId,offset:c.offset,nodeId,options,selected:false,
  groundVerified:false,designTransferAllowed:false,stabilityFactorsVerified:false};
}
