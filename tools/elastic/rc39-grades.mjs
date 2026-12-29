// Explicitly independent C39 sensitivity. The reference model, all source
// dispositions and the restraints at the six supports remain unchanged.
import assert from 'node:assert/strict';
import {trial39,C39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {matVec} from '../../src/solver/linear3dElement.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {stagePracticalDesignInput as stage} from '../../src/modeling/practicalDesignInputs.js';
import {validateModel} from '../../src/core/model.js';
import {cageCheck39,columns39,cageStations39} from '../../src/design/rc39/cage.js';
import {inv,profile,credit,S,p,Av,phi,fy} from './rc39-vt.mjs';
import {sectionStressBlockResponse} from '../../src/design/rc/providedSection.js';
import {kdsStressBlock} from '../../src/design/rc/kdsStrength.js';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

import {writeNative39} from './rc39-native.mjs';
import {ledger39} from '../../src/design/rc39/ledger.js';

const {abs,min,max,PI,sqrt}=Math;
const panelGrade=49.5,tol=[5,2.5,5],d=437;
function frame(replay,{raised,grade}){
 const m=trial39();
 assert.equal(frameHash(m),C39);
 const tag=fc=>'RC39-FC'+String(fc).replace('.','p');
 for(const fck of new Set([...grade,panelGrade])){
  const E=Math.round(8500*Math.cbrt(fck+min(6,max(4,fck*.1))));
  stage(m,{type:'material-record',id:tag(fck),name:'가정 '+String(fck).replace('.','p'),
   version:1,kind:'concrete',fck,E,nu:.2,density:2.4,basisStatus:'assumed',product:'concrete',grade:String(fck),
   sourceReference:'RC39-MIX',edition:'pilot-1',sourceNote:'별도 검산. 설계 전송 금지.'},[]);
 }
 for(const r of m.members)r.matId=tag(r.id[0]==='C'?grade[Number(r.id[1])-1]:grade[0])+'@1';
 // Scalar details describe the closed outer pair. Additional links and
 // their conditional projections are checked separately in the schedule.
 const joints=m.designDetails.connections;
 const columns=m.designDetails.reinforcement.filter(r=>r.memberId.startsWith('C'));
 assert.deepEqual([joints.length,columns.length],[18,18]);
 for(const a of joints){
  a.jointMaterialId=tag(panelGrade)+'@1';
  a.sourceNote='별도 강도 비교. 49.5 MPa 패널. 외곽 폐합 2지만 표기. 추가 연결철근은 별도 좌표 검토. 전송 금지.';
  assert.equal(a.reinforcement.legs,2);
 }
 for(const a of columns){
  const index=Number(a.memberId[1])-1;
  a.stirrups.spacing=[.09,2311.5/33000,.07][index];
  a.sourceNote='강도 비교용 순기둥 공칭 상한. 외곽 2지만 표기. 추가 연결철근과 실측 조건 별도. 전송 금지.';
  assert.equal(a.stirrups.legs,2);
 }
 assert(m.designDetails.foundations.every(r=>r.materialId==='RC31-FC40@1'));
 const valid=validateModel(m);
 assert(valid.ok,JSON.stringify(valid).slice(0,500));
 const source=frameHash(m),states=[];
 assert.equal(source,raised?'82ad787cd3ea616123220d05ab76cba6bd5c219616340e367e9705b336e2e881':'4447a41f6b62a9f90b87cbba937a635a95d546c5faaa1c0389817af1416d3fcc');
 const ledger=replay?ledger39(m):null;
 const res=frameScope(m,source,{observe:args=>{
  ledger?.observe(args);
  const {c,method,state,a,frame}=args;
  for(const [id,v] of state.end){
   if(!id.startsWith('C'))continue;
   assert(v[0]>0&&v.every(Number.isFinite));
   for(let i=0;i<4;i++)assert(abs(v[i]+v[i+6])<1e-6);
   const index=Number(id[1])-1;
   const u=method==='direct'?matVec(frame.columns.find(e=>e.m.id===id).B,a.direct.u):null;
   const drift=u?[u[7]-u[1],u[8]-u[2]]:[0,0];
   const H=index===0?3.6:3;
   assert(abs(v[11]+v[5]+v[0]*drift[0]-H*v[1])<1e-6);
   assert(abs(-v[10]-v[4]+v[0]*drift[1]-H*v[2])<1e-6);
   states.push({id,drift,index,combo:c.comboId,e:c.offset,method,P:v[0],T:abs(v[3]),V:[abs(v[1]),abs(v[2])],
    L:[3.2525,2.28,2.25][index]});
  }
 }});
 const keys=states.map(t=>[t.id,t.combo,t.e,t.method].join('/'));
 assert.equal(states.length,3600);
 assert.equal(new Set(keys).size,3600);
 const compact=m=>['basic','all'].map(k=>{
  const {over,intervals,endOver,faceOver,peakOver,over5}=res[m][k];
  return {over,intervals,endOver,faceOver,peakOver,over5};
 });
 const direct=compact('direct'),sway=compact('sway');
 assert.deepEqual([...direct,...sway].map(r=>Object.values(r)),raised?[
  [686,1140,0,0,0,0],[3796,6302,0,0,0,0],[432,580,0,0,0,0],[2636,3770,0,0,0,0]]:[
  [686,1136,0,0,0,0],[3784,6234,0,0,0,16],[428,576,0,0,0,0],[2624,3730,4,0,0,8]]);
 if(replay)writeNative39(replay,m,ledger.finish(res));
 return {states,source,direct,sway};
}
function confinement({grade,pitch,raised}){
 const gauge=cageCheck39({dense:true}),a=gauge.confinement,available=a.projectedMinimum;
 // Do not infer the width from absolute cover alone. The two straight
 // tangents on either side must also meet the measured width cap.
 const width=795.6;
 const coeff=max(.09,.3*(900**2/a.adverseCore-1))*width/fy;
 const ratio=(fc,s)=>s*fc*coeff/available;
 const panels=ratio(panelGrade,139);
 const stations=cageStations39(true);
 const upper=[1,2,3].map(f=>stations.filter(r=>r.floor===f&&r.zone==='panel').map(r=>r.z));
 const intervals=[[],[],[]];
 for(const [i,r] of stations.entries()){
  if(!i||r.zone==='embed')continue;
  const prev=stations[i-1],s=r.z-prev.z;
  if(r.zone==='panel'&&prev.zone==='panel'){
   assert(s<=138+1e-8); // measured 139 is a separate requirement
  }else if(prev.zone!=='embed'){
   intervals[r.floor-1].push(s);
   assert(s<=pitch[r.floor-1]+1e-8);
  }
 }
 assert.deepEqual(upper.map(a=>a.length),[6,6,6]);
 const unrestrained=max(...intervals[1])+10;
 assert(abs(unrestrained-(2311.5/33+10))<1e-8&&unrestrained>pitch[1]);
 const first=max(...intervals[0]),firstE=raised?4:5;
 assert(first+2*firstE<=pitch[0]&&max(...intervals[2])+10<=pitch[2]+1e-8);
 if(raised)assert(first+10>pitch[0]&&ratio(grade[0],first+10)>1&&ratio(grade[0],100)>1);
 const minPanel=grade[1]/1.4,maxPanel=panelGrade/panels;
 assert(minPanel<=panelGrade&&maxPanel>=panelGrade&&minPanel>49&&maxPanel<50);
 const shafts=grade.map((fc,i)=>ratio(fc,pitch[i]));
 const base=ratio(40,141);
 assert(max(...shafts,panels,base)<1&&available>986&&Av>794&&credit.centerExcluded);
 assert(ratio(grade[1],139)>1&&ratio(panelGrade,140)>1);
 assert(a.pitchLimit>=141);
 return {width,available,panels,shafts,base,unrestrained,minPanel,maxPanel,
  ...(raised?{firstE,firstAt4:first+8,firstAt5:first+10,firstRatio5:ratio(grade[0],first+10),
   firstAt100:ratio(grade[0],100)}:{}),higherGradePanel:ratio(grade[1],139),
  widerPanelPitch:ratio(panelGrade,140),upperRatio:grade[1]/panelGrade};
}
function spot(law,r,fc,shift){
 // Compare analytical integration against the independent numerical
 // section routine. No reduction of demand based on the joint capacity.
 const {c,M}=law.equilibrium(r.P,500,shift);
 const bars=columns39().map(b=>({area:b.area/1e6,y:(b.y+shift)/1000,z:b.z/1000}));
 const response=sectionStressBlockResponse({B:.9,H:.9},bars,{fc,fy:500,Es:200000},kdsStressBlock(fc),PI,c/1000);
 return [abs(response.N+r.P),abs(abs(response.Mz)-M)];
}

export function grades39(file,replay,raised=false){
 assert.equal(typeof raised,'boolean');
 const grade=[raised?69.2:panelGrade,69.2,69.2],pitch=[raised?98:100,78.5,80];
 const setup={raised,grade,pitch};
 const {states,source,direct,sway}=frame(replay,setup);
 const cage=confinement(setup),test=[],detail=[];
 const stories=grade.map((fc,i)=>{
  const limit=tol[i],law=profile(fc,false,limit),free=profile(fc),ss=pitch[i];
  const panelLaw=profile(panelGrade,false,limit),panelLoose=profile(panelGrade),mat=profile(40);
  const side={edgeOver:0,edgePeak:0,depthOver:0,shortOver:0,threeOver:0,minReserve:Infinity,driftUpper:0,axial:0,lowOver:0,lowPeak:0};
  const matches=states.filter(t=>t.index===i);
  let over=0,baseOver=0,freeOver=0,pitchOver=0,peak=0,maxBefore=0,stress=0,steel=0,force=0,threshold=0,measured=0;
  for(const stage of [matches.reduce((a,b)=>a.P>b.P?a:b),matches.reduce((a,b)=>a.P<b.P?a:b)]){
   for(const dx of [-limit,0,limit])test.push(spot(law,stage,fc,dx));
  }
  for(const r of matches){
   const g=law.envelope(r.P),loose=i===1?free.envelope(r.P):g;
   // The two adjacent materials enter the demand bound separately.
   // Keep the shaft grade for shear resistance only where it is present.
   const edge=i===0?mat.envelope(r.P):panelLaw.envelope(r.P);
   const panel=panelLoose.envelope(r.P);
   const governing=max(g.best,edge.best,panel.best);
   const relaxed=max(loose.best,edge.best,panel.best);
   assert(governing===g.best&&relaxed===loose.best);
   side.axial=max(side.axial,r.P/(81*fc));
   const T=r.T*1e6,u={tau:T*p/(1.7*S*S),q:T/(phi*fy*.85*S)};
   assert(g.plain.d>449.999&&g.nom.d>449.999);
   if(i>0)assert(g.hi.c<118.4);
   const torsion=T/(phi*sqrt(fc)/12*(900**3/4)*sqrt(1+3*r.P*1000/(900*900*sqrt(fc))));
   threshold=max(threshold,torsion);
   for(const [axis,V] of r.V.entries()){
    const v=max(V,2*governing/r.L),vf=max(V,2*relaxed/r.L),prior=i===1?cage.unrestrained:ss;
    const t=inv(u,v,ss,d,fc),b=inv(u,vf,prior,d,fc),w=inv(u,vf,ss,d,fc),h=inv(u,v,prior,d,fc);
    assert([t,b,w,h].every(k=>Number.isFinite(k.vTotal)));
    over+=+(t.vTotal>1);baseOver+=+(b.vTotal>1);freeOver+=+(w.vTotal>1);pitchOver+=+(h.vTotal>1);
    peak=max(peak,t.vTotal);maxBefore=max(maxBefore,b.vTotal);force=max(force,v);stress=max(stress,t.vS);
    steel=max(steel,t.vF,t.vR);measured=max(measured,t.dAll);
    const lowerFc=i===0?40:panelGrade;
    const low=inv(u,v,ss,d,lowerFc),both=inv(u,max(V,2*edge.best/r.L),ss,d,lowerFc);
    const three=ss*(v*1000/(phi*fy*d)+u.q)/(3*198.6);
    const cap=min(900*d*sqrt((phi*2*sqrt(fc)/3)**2-u.tau**2),phi*fy*d*(Av/ss-u.q),phi*.2*(1-fc/250)*fc*900*d)/1000;
    side.driftUpper=max(side.driftUpper,inv(u,v+abs(r.P*r.drift[axis])/r.L,ss,d,fc).vTotal);
    side.minReserve=min(side.minReserve,cap-v);
    side.edgeOver+=+(low.vTotal>1);
    side.edgePeak=max(side.edgePeak,low.vTotal);
    side.lowOver+=+(both.vTotal>1);
    side.lowPeak=max(side.lowPeak,both.vTotal);
    side.depthOver+=+(inv(u,v,ss,d-1,fc).vTotal>1);
    side.shortOver+=+(inv(u,max(V,2*governing/(r.L-.006)),ss,d,fc).vTotal>1);
    side.threeOver+=+(three>1);
    if(file)detail.push({id:r.id,combo:r.combo,e:r.e,method:r.method,axis:'XY'[axis],P:r.P,T:r.T,V,L:r.L,
     fc,s:ss,delta:limit,d,upperM:governing,neighborM:edge.best,panelAt5:panel.best,Ve:v,stress:t.vS,steel:max(t.vF,t.vR),ratio:t.vTotal,
     fullTolerance:b.vTotal,withPitchLimit:w.vTotal,withPositionLimit:h.vTotal,
     lowerResistance:low.vTotal,lowerBoth:both.vTotal,reserve:cap-v,deltaM:r.drift[axis]});
   }
  }
  assert.equal(2*matches.length,2400);
  assert(peak<=1&&over===0&&threshold<1);
  assert(side.minReserve>0&&side.axial<1&&side.threeOver===2400);
  if(i>=1)assert(side.edgeOver===2400&&side.lowOver===2400);
  if(i===1)assert.deepEqual([baseOver,freeOver,pitchOver,side.depthOver,side.shortOver],[264,56,96,16,40]);
  return {story:i+1,fc,s:ss,delta:limit,d,rows:2400,over,peak,stress,steel,force,threshold,measured,
   baseOver,freeOver,pitchOver,maxBefore,side};
 });
 assert(test.length===18&&test.every(r=>r.every(v=>v<.01)));
 const summary={schema:raised?'C39-raised-strength-1':'C39-zoned-strength-1',basis:C39,source,direct,sway,cage,stories,
  integration:{count:test.length,axial:max(...test.map(v=>v[0])),moment:max(...test.map(v=>v[1]))},
  designTransferAllowed:false,fabricationApproved:false,engineeringQualification:'NOT_ESTABLISHED',
  adopted:false,sourceRowsReclassified:0};
 if(file){
  assert.equal(detail.length,7200);
  writeFileSync(file,JSON.stringify({summary,detail})+'\n',{flag:'wx'});
 }
 return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),raised=args[0]==='--raised';
 if(raised)args.shift();
 const [flag,out,...more]=args;
 assert(!more.length&&(flag===undefined||['--replay','--output'].includes(flag)&&out));
 console.log(JSON.stringify(flag==='--replay'?grades39(null,out,raised):grades39(out,null,raised)));
}
