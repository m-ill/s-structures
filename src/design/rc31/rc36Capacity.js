// Supplemental strength samples on R36, with the re-fitted D13 main
// bar centres. Never use a successful strength sample to dismiss 4.4.2.
import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {arrayMoment} from './rc35Fields.js';
import {endMoment} from './rc34EndMoment.js';
import {studyCases} from './rc35Models.js';
import {scan35} from './rc35Intervals.js';
import {strengthChecks} from './rc35Strength.js';
import {combine} from './rc35Frame.js';
import {trialSystem36,solveTrial36} from './rc36Trial.js';
import {RC36_HASH,RC36_D13_HASH} from './rc36Model.js';
import {require36 as need} from './rc36Fields.js';
import {compare36} from './rc36Position.js';

const {abs,max,hypot}=Math;
const tally=()=>({n:0,ng:0,over14:0,axial:0,recovered:0,multiple:0,highest:null});
const bucket=()=>({columns:tally(),beams:tally(),intervals:tally(),original:tally()});
function record(part,entry){
 const {ratio,met}=entry;
 need(Number.isFinite(ratio)&&ratio>=0&&typeof met==='boolean','SECTION_RATIO');
 part.n++;
 if(entry.over14)part.over14++;
 if(entry.axialOnly)part.axial++;
 if(entry.recovered)part.recovered++;
 if(entry.branches>1)part.multiple++;
 if(!met||ratio>1)part.ng++;
 if(!part.highest||ratio>part.highest.ratio)part.highest=entry;
}

function sectionPoint(evaluate,s,N,member,direct,axis,x){
 const L=member.length;
 const at=(a,one)=>arrayMoment(one?a.first:direct?a.mesh:a.amplified,x,L)+a.udl*x*(L-x)/2;
 const [y,z]=member.axes,first=at(axis==='My'?y:z,true);
 const My=at(y,false),Mz=at(z,false),second=axis==='My'?My:Mz;
 const r=evaluate(s.geometry,s.bars,s.mat,{N,My,Mz,signConvention:'solver-native'});
 const {ratio,status,equilibrium:k,rayRecovery:search}=r;
 need(['OK','NG'].includes(status),'SECTION_STATE');
 const {My:u,Mz:v}=r.sectionDemand,demand=hypot(u,v);
 const axialOnly=demand<=1e-9;
 if(!axialOnly){
  const m=k&&hypot(k.My,k.Mz);
  need(m>0&&k.My*u+k.Mz*v>0&&abs(k.N-N)<=1e-7*max(1,abs(N))&&
   abs(k.My*v-k.Mz*u)<=1e-7*m*demand&&abs(ratio-demand/m)<1e-8,'SECTION_BALANCE');
 }
 const {exceeds:over14}=endMoment(first,second,1.4);
 return {axis,x,first,second,over14,N,My,Mz,ratio,met:status==='OK',axialOnly,
  recovered:search?.initiallyBalanced===false,branches:search?.verified??(axialOnly?0:1)};
}

export function trialCapacity36(progress=()=>{}){
 const sys=trialSystem36(),{model,other,frame,sections13}=sys;
 const original=new Map(compare36().rows.map(r=>[r.combo+'|'+r.memberId,r.detail.direct.worst]));
 const check=strengthChecks(other,sections13),evaluate=createKdsSectionEvaluator();
 const summary={direct:bucket(),sway:bucket()},sections=[],originalPoints=[],issues=[];
 const conditions=studyCases(model,true);
 for(const [i,c]of conditions.entries()){
  const {analysis,transfer,members,stories}=solveTrial36(sys,c);
  const {comboId,offset}=c;
  for(const method of ['direct','sway']){
   const direct=method==='direct',actions=direct?analysis.direct:transfer,part=summary[method];
   const change=direct?new Map([...actions.end].map(([id,v])=>[id,combine(v,analysis.first.end.get(id),-1)])):transfer.change;
   const {columns,beams}=check(frame,analysis,{end:actions.end,change},stories);
   const push=(kind,row)=>{
    const entry={comboId,offset,method,...row};
    record(part[kind],entry);
    if(!entry.met||entry.ratio>1)issues.push({...entry,kind});
    return entry;
   };
   for(const b of beams){
    const {memberId,x,section,shearY,shearZ,torsion,met}=b;
    push('beams',{memberId,x,section,shearY,shearZ,torsion,met,ratio:max(section,shearY,shearZ,torsion)});
   }
   for(const col of columns){
    const {memberId,Pu,i:left,j:right,met}=col;
    push('columns',{memberId,Pu,i:left,j:right,met,ratio:max(left,right)});
   }
   for(const m of members){
    const {memberId:id,length}=m,s=sections13.get(id),v=actions.end.get(id);
    const N=id[0]==='C'?-v[0]:0;
    need(abs(N+v[0])<1e-7,'SECTION_N');
    const point=(axis,x)=>({memberId:id,...sectionPoint(evaluate,s,N,m,direct,axis,x)});
    for(const a of m.axes){
     const cuts=scan35(length,a.first,direct?a.mesh:a.amplified,a.udl);
     for(const [j,z]of cuts.zones.entries()){
      const item=point(a.axis,z.x);
      need(item.over14&&abs(item.second-z.after)<1e-8,'PEAK_LOCATION');
      sections.push(push('intervals',{...item,index:j+1,start:z.start,end:z.end}));
     }
    }
    if(i>=18)continue;
    const old=original.get(comboId+'|'+id);
    if(old)originalPoints.push(push('original',point(old.axis,old.x)));
   }
  }
  progress(i+1,100,comboId,offset);
 }
 for(const part of Object.values(summary)){
  need(part.original.n===692&&part.columns.n===1800&&part.beams.n===2100&&
   part.intervals.n===part.intervals.over14,'CAPACITY_COVERAGE');
 }
 return {schema:'rc36-strength-v1',trial:'R36',sourceHash:RC36_HASH,d13Hash:RC36_D13_HASH,
  summary,issues,sections,originalPoints,status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',
  designTransferAllowed:false,fabricationApproved:false,groundVerified:false,sourceRowsReclassified:0};
}
