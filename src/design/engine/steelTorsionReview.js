import {computeSectionProperties} from '../../materials/sectionProperties.js';
import {SECTIONS} from '../../core/catalogs.js';
import {kdsSteelTorsion} from './steelTorsion.js';
import {tubeGeometry,tubeInteraction,tubeStrength} from './steelTube.js';
import {hWarping} from './steelWarping.js';
import {torsionIntervals} from './steelTorsionEnvelope.js';
import {possibleContinuation,serviceLimits} from './steelStability.js';

const stress='STEEL_TORSION_STRESS_EXCEEDED',combined='STEEL_TORSION_INTERACTION_EXCEEDED';
const geometry='STEEL_TORSION_GEOMETRY_REQUIRED',input='STEEL_TORSION_INPUT_REQUIRED';
const boundary='STEEL_TORSION_BOUNDARY_REVIEW';
const positive=n=>Number.isFinite(n)&&n>0;
const absent=(id,reason,torsion=null)=>({id,status:'NOT_CHECKED',reason,ratio:null,demand:null,capacity:null,unit:'–',torsion});
function check(id,demand,capacity,unit,reason,torsion) {
 const ratio=demand/capacity;
 if(!positive(capacity)||!Number.isFinite(ratio)||ratio<0)return absent(id,input);
 return {id,ratio,demand,capacity,unit,status:ratio>1?'NG':'OK',reason:ratio>1?reason:null,torsion};
}
function limits(c,parts) {
 const failedLimits=Object.entries(parts).filter(([,v])=>v>1).map(([reason,ratio])=>({reason,ratio}));
 return failedLimits.length?{...c,failedLimits}:c;
}

// A different torsion constant changes both the frame forces and warping
// transfer length. Permit exact parametric data or the actual table entry,
// never a silent substitution for a transformed/overridden section.
function supported(section,spec) {
 const {shape,params:p}=section;
 if(!p||shape!==spec.shape||spec.h!==(shape==='PIPE'?p.D:p.H)||spec.b!==(shape==='PIPE'?p.D:p.B)||
   spec.tw!==(shape==='H'?p.tw:p.t)||spec.tf!==(shape==='H'?p.tf:p.t))return false;
 const g=computeSectionProperties(section.shape,section.params);
 const ref=SECTIONS[section.id];
 const same=s=>s&&['A','Iy','Iz','J','Zy','Zz'].every(k=>positive(section[k])&&
  Math.abs(section[k]-s[k])<=1e-9*section[k])&&
  (section.Cw==null||positive(section.Cw)&&Math.abs(section.Cw-s.Cw)<=1e-9*section.Cw);
 return g&&['Iyz','principalAngle','shearCenterY','shearCenterZ'].every(k=>(section[k]??0)===0)&&
  (same(g)||same(ref)&&ref.shape===section.shape&&Object.keys(ref.params).every(k=>ref.params[k]===section.params[k]));
}

// Shell distortion, attachments and local stress concentrations are out
// of scope. PIPE uses exact J/r. BOX refines the median-line approximation
// for stress variation through the wall. The global J is unchanged. No
// strength-combination forces or resistance factors enter this calculation.
function tubeStress(section,spec,d) {
 const {shape,b,h,tw:tn,fabrication='unknown'}=spec;
 const pipe=shape==='PIPE',plate=fabrication==='built-up';
 const reduce=!pipe&&['unknown','erw'].includes(fabrication);
 const t=reduce ? .93*tn : tn;
 const r=plate?0:1.5*t,Ap=(h-t)*(b-t)-(4-Math.PI)*r*r;
 const perimeter=2*(b+h-2*t)-2*r*(4-Math.PI);
 if(!pipe&&Math.min(h,b)-t<2*r)return null;
 const Jstress=pipe?section.J*1e12:4*t*Ap**2/perimeter+perimeter*t**3/3;
 const Wt=pipe?2*Jstress/h:Jstress/(t+2*Ap/perimeter);
 if(![Jstress,Wt].every(positive))return null;
 const torsion={shape,b,h,method:pipe?'J/r':'SCI P385 B.4.2',nominalThickness:tn,designThickness:t,
  Jstress,...(pipe?{}:{medianRadius:r,medianArea:Ap,medianPerimeter:perimeter,WtThin:2*t*Ap}),
  fabrication,scope:fabrication==='unknown'?(pipe?'pipe-reference':'erw-assumption'):
   fabrication==='nominal'?'nominal-reference':'elastic-tube',Wt,
  tauSV:Math.abs(d.T)*1e6/Wt,tauW:0,sigmaW:0};
 const g=tubeGeometry(torsion);
 const A=Math.min(g.A,section.A*1e6),Sy=Math.min(g.y.S,section.Zy*1e9),Sz=Math.min(g.z.S,section.Zz*1e9);
 const sigmaN=Math.abs(d.N)*1000/A;
 const sigmaY=Math.abs(d.My)*1e6/Sy,sigmaZ=Math.abs(d.Mz)*1e6/Sz;
 const tauY=Math.abs(d.Vy)*(pipe?2000/A:1500/g.z.Aw),tauZ=Math.abs(d.Vz)*(pipe?2000/A:1500/g.y.Aw);
 const pair=pipe?Math.hypot:(y,z)=>y+z;
 return {...torsion,tauY,tauZ,sigmaY,sigmaZ,sigmaN,sectionBasis:g.sectionBasis,
  tauV:pair(tauY,tauZ),sigmaM:pair(sigmaY,sigmaZ)};
}

function hStress(section,spec,d,w) {
 const {b,h,tw,tf}=spec,Iz=section.Iz*1e12;
 const q=b*tf*(h-tf)/2+tw*(h-2*tf)**2/8;
 const chiY=Math.max(q/tw,b*(h-tf)/4)/Iz;
 const chiZ=1.5/(2*tf*b);
 const sigmaY=Math.abs(d.My)/section.Zy/1000,sigmaZ=Math.abs(d.Mz)/section.Zz/1000;
 const tauY=Math.abs(d.Vy)*chiY*1000,tauZ=Math.abs(d.Vz)*chiZ*1000;
 return {...w,sigmaN:Math.abs(d.N)/(1000*section.A),tauY,tauZ,sigmaY,sigmaZ,
  sigmaM:sigmaY+sigmaZ,tauV:tauY+tauZ};
}

function service(t,allow,put,continues) {
 const {sigmaN,sigmaM,sigmaW,tauSV,tauW,tauV}=t;
 if(!allow)return put(absent('steel-torsion',input));
 const {Fa,Fb,Fv,amplified,stabilityReview}=allow;
 const normalRatio=sigmaN/Fa+(sigmaM+sigmaW)/Fb*(amplified??1),shearRatio=(tauSV+tauW+tauV)/Fv;
 const detail={...t,...allow,normalRatio,shearRatio,criterion:'elastic-section-screen'};
 if(stabilityReview.length)put(absent('steel-torsion-stability','STEEL_TORSION_STABILITY_REVIEW',detail));
 if(t.fabrication==='unknown'||t.fabrication==='nominal')
  put(absent('steel-torsion-fabrication','STEEL_TORSION_FABRICATION_REQUIRED',detail));
 put(check('steel-torsion',tauSV+tauW,Fv,'MPa',stress,detail));
 const c=check('steel-torsion-combined',Math.hypot(normalRatio,shearRatio),1,'–',combined,detail);
 if(continues&&allow.compression&&c.status==='OK'){
  c.status='NOT_CHECKED';c.reason=boundary;
 }
 put(limits(c,{normal:normalRatio,shear:shearRatio}));
 return {detail,method:'service',ratio:c.ratio};
}

function openStrength(t,material,put) {
 const {sigmaN,sigmaM,sigmaW,tauSV,tauW,tauV}=t;
 const fy=material.Fy/1000,phi=.9;
 const detail={...t,method:'KDS 14 31 10:2024 4.4.3.3',phi,fy};
 const n=check('steel-torsion-yield',sigmaN+sigmaM+sigmaW,phi*fy,'MPa',stress,{...detail,branch:'4.4-12'});
 const v=check('steel-torsion-shear',tauSV+tauW+tauV,phi*.6*fy,'MPa',stress,{...detail,branch:'4.4-13'});
 put(n);put(v);
 // 4.4-14 requires a separately analysed buckling stress. A lateral-
 // torsional buckling moment or column Euler stress is not that input.
 put(absent('steel-torsion-buckling','STEEL_TORSION_BUCKLING_REQUIRED',{...detail,branch:'4.4-14'}));
 return {detail,method:'open',ratio:Math.max(n.ratio,v.ratio)};
}

function closedStrength(spec,d,material,keys,put) {
 const torque=kdsSteelTorsion({...spec,t:spec.tw,T:d.T,E:material.E/1000,fy:material.Fy/1000});
 // For a possible split pipe, a longer physical member lowers Fcr6 only.
 // A capacity already governed by the length-independent bound is valid.
 const p=torque.torsion;
 const lengthDependent=keys.continues&&spec.shape==='PIPE'&&p?.Fcr>p?.Fcr7;
 if(lengthDependent){
  p.lengthBasis='segment-reference';
  if(torque.status==='OK'){torque.status='NOT_CHECKED';torque.reason=boundary;}
 }
 put(torque);
 if(torque.ratio===null)return;
 if(torque.status==='NG'&&torque.torsion.scope!=='tube')
  put(absent('steel-torsion-fabrication','STEEL_TORSION_FABRICATION_REQUIRED',torque.torsion));
 if(lengthDependent||keys.continues&&d.N<0)return;
 const id='steel-torsion-strength-combined';
 const item=tubeInteraction(d,torque,tubeStrength(torque.torsion,material,keys));
 if(item.reason)return put(absent(id,item.reason,torque.torsion));
 const c=check(id,item.ratio,1,'–',combined,item.torsion);
 if(c.status==='OK'&&torque.torsion.scope!=='tube'){
  c.status='NOT_CHECKED';c.reason='STEEL_TORSION_FABRICATION_REQUIRED';
 }
 const t=item.torsion;
 if([d.N,d.My,d.Mz,d.Vy,d.Vz].some(x=>x!==0))
  put(limits(c,{axial:t.axialRatio,moment:t.bendingRatio,shear:t.shearRatio,interaction:t.interaction}));
 if(c.status!=='NOT_CHECKED')return {detail:t,method:'tube',ratio:c.ratio};
}

const active=d=>!Number.isFinite(d.T)||Math.abs(d.T)>1e-8;
const order={left:-1,point:0,right:1};
export function reviewSteelTorsion(spec,section,material,model,rows,emit) {
 if(!rows.some(active))return;
 const byCombo=new Map(),isH=spec.shape==='H';
 for(const d of rows){
  if(d.x===0&&d.side==='left'||d.x===spec.length&&d.side==='right')continue;
  const key=JSON.stringify([d.comboType,d.comboId]);
  if(!byCombo.has(key))byCombo.set(key,[]);
  byCombo.get(key).push(d);
 }
 const local=model.designParams?.members?.[spec.id],global=model.designParams?.global;
 const keys={ky:local?.Ky??global?.defaultKy,kz:local?.Kz??global?.defaultKz,
  Lb:local?.Lb??local?.LbZ??local?.unbracedLength??global?.defaultLbZ??global?.defaultLbY??spec.length};
 const adjacent=possibleContinuation(model,spec.id);
 keys.continues=adjacent.length>0;
 for(const cuts of byCombo.values()){
  cuts.sort((a,b)=>a.x-b.x||order[a.side]-order[b.side]);
  const first=cuts.find(active);
  if(!first)continue;
  const factored=first.comboType==='strength';
  const id=factored?'steel-torsion-strength':'steel-torsion';
  if(!supported(section,spec)){emit(absent(id,geometry),first);continue;}
  if(adjacent.length){
   emit(absent('steel-torsion-boundary',boundary,
    {shape:spec.shape,scope:'physical-member',length:spec.length,adjacent}),first);
   if(isH)continue;
  }
  const field=isH?hWarping(section,material,spec,cuts):null;
  if(field?.reason){emit(absent(id,field.reason),first);continue;}
  const intervals=torsionIntervals(emit);
  for(const d of cuts){
   const put=c=>{emit(c,d);};
   if(![d.T,d.N,d.My,d.Mz,d.Vy,d.Vz].every(Number.isFinite)){put(absent(id,input));intervals.gap();continue;}
   if(!isH&&factored){
    const result=closedStrength(spec,d,material,keys,put);
    if(result)intervals.point(d,result.detail,result.method,result.ratio);
    else intervals.gap();
    continue;
   }
   const t=isH?hStress(section,spec,d,field.at(d)):tubeStress(section,spec,d);
   if(!t||![t.sigmaN,t.sigmaM,t.sigmaW,t.tauSV,t.tauW,t.tauV].every(n=>Number.isFinite(n)&&n>=0)){
    put(absent(id,geometry));intervals.gap();continue;
   }
   if(t.scope==='free-reference'){
    put({...absent(id,'STEEL_TORSION_WARPING_REQUIRED',t),demand:Math.abs(d.T),unit:'kN·m'});
   }else{
    const result=factored?openStrength(t,material,put):
     service(t,serviceLimits(spec,section,material,keys,t,d.N),put,keys.continues);
    if(result)intervals.point(d,result.detail,result.method,result.ratio);
    else intervals.gap();
   }
  }
  intervals.finish();
 }
}
