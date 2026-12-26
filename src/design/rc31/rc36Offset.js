// Search for end-moment cancellation *between* prescribed eccentricities.
// These targeted counterexamples are not additional KDS load combinations.
import {trialFrame36,RC36_HASH} from './rc36Model.js';
import {studyCases} from './rc35Models.js';
import {frame35,solve35} from './rc35Frame.js';
import {physicalEnds} from './rc35Stories.js';
import {endMoment} from './rc34EndMoment.js';
import {require36 as need} from './rc36Fields.js';

const {abs,min,max}=Math;
function mix(neg,pos,t,pattern){
 const Q=pos.model.loads;
 need(t>=0&&t<=1&&Q.length===neg.model.loads.length,'ECCENTRICITY');
 const loads=neg.model.loads.map((p,i)=>{
  const b=Q[i];
  need(p.id===b.id&&p.case===b.case,'LOAD_ID');
  if(p.case!==pattern)return p;
  need(p.type==='nodal'&&p.node===b.node&&p.dir===b.dir&&min(p.P,b.P)>0,'ECCENTRIC_LOAD');
  return {...p,P:p.P*(1-t)+t*b.P};
 });
 return {...neg,model:{...neg.model,loads},offset:(t-.5)*.1};
}

function item(e,memberId,axis,i){
 return physicalEnds(e.end.get(memberId),axis)[i];
}

export function offset36(progress=()=>{}){
 const model=trialFrame36(),frame=frame35(model),cases=studyCases(model,true);
 const selected=cases.filter(c=>c.offset===-.05),probes=[];
 need(selected.length===20,'SEISMIC_COUNT');
 let reruns=0;
 for(const [index,lo]of selected.entries()){
  const combo=lo.comboId,find=x=>cases.find(r=>r.comboId===combo&&r.offset===x);
  const mid=find(0),hi=find(.05),cache=new Map();
  const keys=Object.keys(lo.combo.factors).filter(k=>/^E[XY](-NEG)?$/.test(k));
  need(mid&&hi&&keys.length===1&&lo.combo.factors[keys[0]]===1,'SEISMIC_LOAD');
  const width=keys[0][1]==='X'?7200:5000;
  const [l,c,h]=[lo,mid,hi].map(r=>solve35(frame,r).first);
  for(const {m:{id:member}}of frame.columns)for(const axis of ['My','Mz'])for(const i of [0,1]){
   const get=r=>item(r,member,axis,i);
   const a=get(l),b=get(h);
   need(abs(get(c)-(a+b)/2)<1e-8,'LINEAR_SUPERPOSITION');
   if(a*b>=0||min(abs(a),abs(b))<=1e-9)continue;
   const root=.1*(a/(a-b)-.5);
   const exactMM=root*width;
   need(abs(abs(exactMM%1)-.5)>1e-7,'ROUNDING_TIE');
   for(const kind of ['zero','rounded']){
    const offsetMM=kind==='zero'?exactMM:Math.round(exactMM);
    const fraction=offsetMM/width,t=(fraction+.05)/.1;
    // Interpolate loads only. A new geometric stiffness solve is required
    // even though the first-order moment can be interpolated exactly.
    if(!cache.has(fraction)){
     cache.set(fraction,solve35(frame,mix(lo,hi,t,keys[0])));
     reruns++;
    }
    const analysis=cache.get(fraction),firstKNm=get(analysis.first),secondKNm=get(analysis.direct);
    need(abs(firstKNm-(a+(b-a)*t))<1e-8&&(kind!=='zero'||abs(firstKNm)<1e-9),'ZERO_MOMENT');
    const {exceeds:five,ratio}=endMoment(firstKNm,secondKNm,1.05);
    const over14=endMoment(firstKNm,secondKNm,1.4).exceeds;
    probes.push({combo,member,axis,end:'ij'[i],kind,fraction,offsetMM,firstKNm,secondKNm,five,over14,ratio});
   }
  }
  progress(index+1,selected.length,combo,0);
 }
 const summarize=kind=>{
  const v=probes.filter(p=>p.kind===kind);
  need(v.length>0,'EMPTY_PROBE');
  return {targets:v.length,combinations:new Set(v.map(p=>p.combo)).size,
   five:v.filter(p=>p.five).length,over14:v.filter(p=>p.over14).length,
   maxAbs:max(...v.map(p=>abs(p.secondKNm)))};
 };
 return {schema:'rc36-offset-v1',sourceHash:RC36_HASH,probes,reruns,
  summary:{seismic:selected.length,zero:summarize('zero'),rounded:summarize('rounded')},
  includedInDesignCases:false,designTransferAllowed:false,sourceRowsReclassified:0};
}
