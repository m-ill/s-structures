// Additional, deliberately independent checks of the component-flagged
// intervals. A maximum of the bending moment magnitude is not a maximum
// section ratio and is not an alternative acceptance criterion.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35,columnMoments} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults,physicalEnds} from '../../src/design/rc31/rc35Stories.js';
import {transfer35,transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {arrayMoment} from '../../src/design/rc31/rc35Fields.js';
import {segment,scan35} from '../../src/design/rc31/rc35Intervals.js';
import {normalizedQuadraticRoots} from '../../src/core/normalizedQuadraticRoots.js';
import {checkConcurrentSections} from './rc34-concurrent.mjs';
const {abs,hypot,max,min}=Math;
const near=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&abs(a-b)<=tol*(1+abs(b)),a+' vs '+b);
const close=x=>Number(x.toFixed(10));
const props=['section','shearY','shearZ','torsion'];
const axes=['My','Mz'];
const peak=(rows,get)=>rows.reduce((a,b)=>get(a)>=get(b)?a:b);
const inner=u=>u>0&&u<1;

// A cubic is monotone between its own stationary points. Include the
// stationary points themselves to cover a tangency without a sign change.
function candidates(a,b,c,d) {
 assert.ok([a,b,c,d].every(Number.isFinite));
 const f=x=>a+x*(b+x*(c+x*d));
 const points=[0,...normalizedQuadraticRoots(3*d,2*c,b).filter(inner),1].sort((x,y)=>x-y);
 const out=[...points];
 for(let i=1;i<points.length;i++){
  let lo=points[i-1],hi=points[i],v=f(lo);
  if(!(v*f(hi)<0))continue;
  for(let j=0;j<60;j++){
   const u=(lo+hi)/2,z=f(u);
   if(z===0){lo=hi=u;break;}
   if(v*z<0)hi=u;
   else {lo=u;v=z;}
  }
  out.push((lo+hi)/2);
 }
 return out;
}
function vectorPeak(left,right,w,length){
 // d(||M||²/2)/dt, on local t in [0,1]. UDL acts only on Mz.
 const d=[0,0,0,0];
 const coeff=axes.map((axis,i)=>{
  const [p,q,r]=segment(left[axis],right[axis],length,i?w:0);
  d[0]+=p*q;d[1]+=q*q+2*p*r;d[2]+=3*q*r;d[3]+=2*r*r;
  return [p,q,r];
 });
 const at=t=>hypot(...coeff.map(([p,q,r])=>p+t*(q+t*r)));
 const t=peak(candidates(...d),at);
 return {t,value:at(t)};
}
function stations(z,L,y,m,w){
 const n=y.length-1,{start,end,x}=z;
 assert.ok(start>=0&&start<end&&end<=L+1e-12&&x>=start-1e-12&&x<=end+1e-12);
 assert.ok(n>0&&m.length===n+1&&(n===1||!w));
 const a=[];const knots=[start];
 const at=t=>({My:arrayMoment(y,t,L),Mz:arrayMoment(m,t,L)+w*t*(L-t)/2});
 const add=(label,u)=>{
  if(!a.some(p=>p.x===u))a.push({x:u,label,...at(u)});
 };
 add('component',x);
 add('start',start);add('end',end);
 for(let i=1;i<n;i++){
  const u=L*i/n;
  if(u>start&&u<end){knots.push(u);add('knot',u);}
 }
 knots.push(end);
 for(let i=1;i<8;i++)add('eighth',start+(end-start)*i/8);
 let best=null;
 for(let j=1;j<knots.length;j++){
  const left=knots[j-1],right=knots[j];
  const v=vectorPeak(at(left),at(right),w,right-left);
  if(best===null||best.value<v.value)best={value:v.value,x:v.t===1?right:left+v.t*(right-left)};
 }
 add('resultant',best.x);
 const norm=p=>hypot(p.My,p.Mz);
 near(norm(peak(a,norm)),best.value,1e-10);
 return {a,best,knots:knots.length-2};
}
function mathTest(){
 const c=candidates(-.08,.66,-1.5,1);
 for(const x of [.2,.5,.8])assert.ok(c.some(t=>abs(x-t)<1e-13));
 near(vectorPeak({My:3,Mz:0},{My:3,Mz:0},8,2).value,5);
 const cross=stations({start:0,end:2,x:.25},2,[0,5,0],[0,0,0],0);
 assert.equal(cross.knots,1);near(cross.best.x,1);near(cross.best.value,5);
 const double=candidates(-.125,.75,-1.5,1);
 assert.ok(double.some(t=>abs(.5-t)<1e-9));
 assert.throws(()=>stations({start:.5,end:.3,x:.4},1,[0,1],[0,0],0));
 for(let i=0;i<120;i++){
  const L=.1+i/21,w=1+i%7,y=[Math.sin(1+i),Math.cos(23*i)],z=[Math.cos(i)*7,Math.sin(i)*3];
  const x=stations({start:.03*L,end:.98*L,x:.17*L},L,y,z,w);
  for(let j=0;j<=1024;j++){
   const t=.03+.95*j/1024;
   assert.ok(hypot((1-t)*y[0]+t*y[1],(1-t)*z[0]+t*z[1]+w*L*L*t*(1-t)/2)<=x.best.value+1e-9);
  }
 }
}
// Optional small row-level export. Each maximum column names its own
// station. Only the action vector at the P-M-M control is simultaneous.
const rowNames=['trial','sourceHash','method','comboId','offset','memberId','axis','interval',
 'start_m','end_m','firstZero','physicalEndExceeds','peakExcess_m','first_kNm','comparison_kNm',
 'excess_kNm','tests','resultantAt_m','resultant_kNm','peakExcessSectionRatio','location',
 'sectionAt_m','sectionRatio','N_kN','My_kNm','Mz_kNm','Vy_kN','Vz_kN','T_kNm',
 'VyAt_m','VyRatio','VzAt_m','VzRatio','torsionAt_m','torsionRatio','allSampledMet','status'];
function intervalTable(trial,rows,path){
 const counts=['direct','sway'].map(m=>rows.filter(r=>r[2]===m).length);
 assert.deepEqual(counts,trial==='detail'?[1186,622]:[6574,4006]);
 const line=r=>{
  assert.equal(r.length,rowNames.length);
  for(const v of r)assert.ok(typeof v==='number'?Number.isFinite(v):
    typeof v==='boolean'||(typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(v)));
  return r.join(',');
 };
 writeFileSync(path,'\ufeff'+[rowNames,...rows].map(line).join('\r\n')+'\r\n',{flag:'wx'});
}
// Keep the load vector in section coordinates. A small angle residual
// alone does not exclude a lower equilibrium at a steel displacement step.
function rayCounters(){
 return {checked:0,columns:0,beams:0,axialOnly:0,balanced:0,recovered:0,multiple:0,
  verifiedCandidates:0,alignedLower:0,maxDelta:0,maxAxialError:0,maxDirectionError:0,
  maxColumnAxialKN:0,maxColumnResultantKNm:0,minColumnStrain:null};
}
function rayCheck(info,r,trial,method,ref,p,rows,trace){
 const {N,My,Mz}=r.sectionDemand,m=hypot(My,Mz),column=ref.memberId.startsWith('C');
 info.checked++;
 info[column?'columns':'beams']++;
 if(column)info.maxColumnAxialKN=max(abs(N),info.maxColumnAxialKN);
 if(m<=1e-9){info.axialOnly++;return;}
 const a=r.equilibrium,u=hypot(a.My,a.Mz);
 const axial=abs(a.N-N)/max(1,abs(N)),sine=abs(a.My*Mz-a.Mz*My)/(u*m);
 assert.ok(u>0&&a.My*My+a.Mz*Mz>0&&axial<=1e-7&&sine<=1e-7);
 near(u,r.capacity,1e-12);near(m/u,r.ratio,1e-12);
 info.balanced++;
 info.maxAxialError=max(info.maxAxialError,axial);
 info.maxDirectionError=max(info.maxDirectionError,sine);
 if(column){
  const et=r.rayRecovery?.minTensionStrain??r.tensionStrain;
  assert.ok(et>.00505);
  info.minColumnStrain=min(info.minColumnStrain??Infinity,et);
 }
 const b=r.rayRecovery;
 if(trace)trace[column?'columns':'beams'].push([trial,method,ref.comboId,ref.offset,ref.memberId,ref.axis,ref.index,p.x,p.label,
  N,My,Mz,b?.initiallyBalanced??true,b?.verified??1,b?.initialCapacity??u,u,b?.capacityMax??u,r.ratio,axial,sine]);
 if(!b)return;
 assert.ok(Number.isInteger(b.verified)&&b.verified>0&&b.capacityMin===u&&b.capacityMax>=u);
 const delta=b.initialCapacity-u;
 info.recovered+=Number(!b.initiallyBalanced);
 info.multiple+=Number(b.verified>1);
 info.verifiedCandidates+=b.verified;
 info.alignedLower+=Number(b.initiallyBalanced&&delta>1e-5);
 info.maxDelta=max(info.maxDelta,abs(delta));
 if(rows)rows.push([trial,method,ref.comboId,ref.offset,ref.memberId,ref.axis,ref.index,p.x,p.label,
  N,My,Mz,b.initiallyBalanced,b.verified,b.initialCapacity,u,b.capacityMax,r.ratio,axial,sine]);
}
function writeRays(path,rows){
 const head='trial,method,comboId,offset,memberId,axis,interval,x_m,station,N_kN,My_section_kNm,Mz_section_kNm,initiallyBalanced,verified,initial_kNm,selected_kNm,largest_kNm,ratio,normalizedAxialError,absoluteSine';
 const lines=rows.map(a=>{
  assert.ok(a.length===20&&a.every(v=>typeof v==='boolean'||Number.isFinite(v)||
   typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(v)));
  return a.join(',');
 });
 writeFileSync(path,'\ufeff'+[head,...lines].join('\r\n')+'\r\n',{flag:'wx'});
}

function audit(trial,limit,rows,rays,trace) {
 const model=studyFrame(trial),frame=frame35(model),solver=transferSolver(frame);
 const sec=sections35(model),geometry=effectiveLengths(frame,sec);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')}).first;
 const all=studyCases(model,true).slice(0,limit),evaluate=checkConcurrentSections(model);
 const methods=['direct','sway'],idx=()=>Object.fromEntries(methods.map(type=>[type,[]]));
 const labels=idx(),members=idx();
 const init=()=>({rays:rayCounters(),zones:0,firstZero:0,touchingEnd:0,knots:0,tests:0,issues:0,memberCases:0,
   higher:{},component:{},sampled:{},maxChange:{},resultant:null,intervalIdentitySha256:null});
 const detail={direct:init(),sway:init()};
 for(const [ci,c]of all.entries()){
  const a=solve35(frame,c),s=storyResults(frame,c,geometry,a,dead);
  const t=transfer35(frame,solver,a,s);
  assert.equal(a.direct.divisions,8);
  for(const e of frame.elements){
   const member=e.m.id,first=a.first.end.get(member),L=e.L,zs=sec.get(member);
   const w=e.col?0:a.loads.udl.get(member);
   for(const method of methods){
    const out=detail[method],direct=method==='direct',v=(direct?a.direct:t).end.get(member);
    const N=e.col?-v[0]:0,Tq=-v[3];
    near(N,-v[0]);near(-v[1]+w*L,v[7]);near(-v[2],v[8]);near(Tq,v[9]);
    const mesh=e.col&&direct?columnMoments(e,a.direct):{My:physicalEnds(v,'My'),Mz:physicalEnds(v,'Mz')};
    const mark=(p,z,ref,key,table)=>{
     if(table[key]&&p[key]<=table[key].value)return;
     table[key]={...ref,x:close(p.x),location:p.label,value:close(p[key]),start:close(z.start),end:close(z.end)};
    };
    for(const axis of axes){
     const scan=scan35(L,physicalEnds(first,axis),mesh[axis],axis==='My'?0:w);
     for(const [i,z]of scan.zones.entries()){
      const ref={comboId:c.comboId,offset:c.offset,memberId:member,axis,index:i+1};
      const physical=z.start<=1e-12&&scan.ends[0]||z.end>=L-1e-12&&scan.ends[1];
      out.zones++;out.firstZero+=Number(z.zero);out.touchingEnd+=Number(physical);
      labels[method].push([...Object.values(ref),z.zero,physical].join('|'));
      members[method].push([ci,member].join('|'));
      const {a:points,best,knots}=stations(z,L,mesh.My,mesh.Mz,w);
      near(points[0][axis],z.after);
      if(e.col)out.rays.maxColumnResultantKNm=max(out.rays.maxColumnResultantKNm,best.value);
      out.knots+=knots;
      if(!out.resultant||best.value>out.resultant.value)
       out.resultant={...ref,x:close(best.x),value:close(best.value)};
      for(const p of points){
       const {x,My,Mz}=p;
       const r=evaluate(c.model,member,c.combo,zs,x,x<L?'right':'left',{N,Vy:-v[1]+w*x,Vz:-v[2],Tq,My,Mz},
        row=>rayCheck(out.rays,row,trial,method,ref,p,rays,trace));
       out.tests++;if(!r.met)out.issues++;
       Object.assign(p,r);
      }
      if(rows){
       const [p,y,b,t]=props.map(key=>peak(points,q=>q[key]));
       rows.push([trial,RC35_FRAMES[trial],method,c.comboId,c.offset,member,axis,i+1,
        z.start,z.end,z.zero,physical,z.x,z.before,z.after,z.amount,points.length,best.x,best.value,
        points[0].section,p.label,p.x,p.section,N,p.My,p.Mz,-v[1]+w*p.x,-v[2],Tq,y.x,y.shearY,
        b.x,b.shearZ,t.x,t.torsion,points.every(q=>q.met),'REVIEW_REQUIRED']);
      }
      for(const key of props){
       const base=points[0],high=peak(points,p=>p[key]),gain=high[key]-base[key];
       mark(base,z,ref,key,out.component);
       mark(high,z,ref,key,out.sampled);
       out.higher[key]=(out.higher[key]??0)+Number(gain>1e-9);
       if(!out.maxChange[key]||out.maxChange[key].gain<gain)
        out.maxChange[key]={...ref,x:close(high.x),location:high.label,base:close(base[key]),value:close(high[key]),gain:close(gain)};
      }
     }
    }
   }
  }
  if(!ci||(ci+1)%5===0||ci+1===all.length)console.error(trial,ci+1,detail.direct.tests,detail.sway.tests);
 }
 for(const method of methods){
  const out=detail[method];
  out.memberCases=new Set(members[method]).size;
  out.intervalIdentitySha256=createHash('sha256').update(JSON.stringify(labels[method].sort())).digest('hex');
  assert.ok(out.tests>=9*out.zones&&labels[method].length===out.zones);
  assert.equal(new Set(labels[method]).size,out.zones);
  const q=out.rays;
  assert.equal(q.checked,out.tests);assert.equal(q.checked,q.beams+q.columns);
  assert.equal(q.balanced+q.axialOnly,q.checked);
  assert.ok(q.maxColumnAxialKN<=600&&q.maxColumnResultantKNm<=107);
 }
 return {schema:'rc35-interval-section-v1',trial,sourceHash:RC35_FRAMES[trial],combinations:all.length,
  mesh:8,units:{x:'m',resultant:'kN.m',ratio:'dimensionless'},
  scope:'Component interval closures, eighths, maximum excess, mesh knots and segment-wise resultant magnitude peak',
  designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED',pmmMaximumEstablished:false,
  sourceRowsReclassified:0,methodReviewRequired:true,...detail};
}

// Fast CI path: reconstruct each governing member and location with fresh
// frame actions. Recheck section, shear, torsion and the magnitude maximum.
// The complete, slower scan remains available with the check command.
function controls(trial,data){
 assert.equal(data.trial,trial);
 assert.equal(data.combinations,trial==='R35'?100:18);
 assert.equal(data.sourceHash,RC35_FRAMES[trial]);
 assert.equal(data.designTransferAllowed,false);
 assert.equal(data.pmmMaximumEstablished,false);
 const model=studyFrame(trial),frame=frame35(model),solver=transferSolver(frame);
 const sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')}).first;
 const loadCases=studyCases(model,true).slice(0,data.combinations),solve=new Map();
 const evaluate=checkConcurrentSections(model);
 let total=0;
 for(const method of ['direct','sway']){
  const records=data[method],direct=method==='direct';
  function at(z) {
   const c=loadCases.find(c=>c.comboId===z.comboId&&c.offset===z.offset);
   const e=frame.elements.find(e=>e.m.id===z.memberId);
   assert.ok(c&&e&&axes.includes(z.axis)&&Number.isInteger(z.index)&&z.index>0);
   if(!solve.has(c)){
    const a=solve35(frame,c);
    const t=transfer35(frame,solver,a,storyResults(frame,c,geometry,a,dead));
    solve.set(c,{a,t});
   }
   const {a,t}=solve.get(c),id=e.m.id,L=e.L,w=e.col?0:a.loads.udl.get(id);
   const first=a.first.end.get(id),v=(direct?a.direct:t).end.get(id);
   const mesh=direct&&e.col?columnMoments(e,a.direct):{My:physicalEnds(v,'My'),Mz:physicalEnds(v,'Mz')};
   const zone=scan35(L,physicalEnds(first,z.axis),mesh[z.axis],z.axis==='My'?0:w).zones[z.index-1];
   assert.ok(zone);
   const {a:points,best}=stations(zone,L,mesh.My,mesh.Mz,w);
   const calc=({x,My,Mz})=>{
    const r=evaluate(c.model,id,c.combo,sections.get(id),x,x<L?'right':'left',
     {N:e.col?-v[0]:0,Vy:-v[1]+w*x,Vz:-v[2],Tq:-v[3],My,Mz});
    assert.ok(r.met);
    return r;
   };
   total++;
   if(!z.location){near(z.value,best.value);near(z.x,best.x);return {};}
   const p=peak(points,q=>-abs(z.x-q.x));
   near(p.x,z.x);
   if(z.start!=null){near(z.start,zone.start);near(z.end,zone.end);}
   return {p:calc(p),base:calc(points[0])};
  }
  for(const key of props){
   for(const k of ['component','sampled','maxChange']){
    const z=records[k][key];
    const {p,base}=at(z);
    near(p[key],z.value,1e-7);
    if(k==='component')near(p[key],base[key],1e-7);
    if(k==='maxChange'){
     near(base[key],z.base,1e-7);
     near(p[key]-base[key],z.gain,1e-7);
    }
   }
  }
  at(records.resultant);
 }
 assert.equal(total,26);
 console.log(trial,total,'recorded controls re-evaluated');
}

const [mode,trial,path,...extra]=process.argv.slice(2);
mathTest();
if(mode==='test'){
 assert.ok(!trial&&!path);console.log('RC35 station search checks passed');
}else if(mode==='verify'){
 assert.ok(['R35','detail'].includes(trial)&&path&&!extra.length);
 controls(trial,JSON.parse(readFileSync(path,'utf8')));
}else{
 const trace=mode==='trace'?{columns:[],beams:[]}:null,capture=mode==='capture'||trace!==null;
 const rows=mode==='rows'||capture?[]:null,rays=capture?[]:null;
 assert.ok(['R35','detail'].includes(trial)&&path&&['run','check','rows','capture','trace'].includes(mode)&&!extra.length);
 if(rows&&!capture)assert.ok(path.endsWith('.csv'));
 const r=audit(trial,trial==='R35'?100:18,rows,rays,trace);
 if(capture){
  writeFileSync(path+'.json',JSON.stringify(r)+'\n',{flag:'wx'});
  intervalTable(trial,rows,path+'-interval.csv');
  writeRays(path+'-rays.csv',rays);
  if(trace)for(const kind of ['columns','beams']){
   assert.equal(trace[kind].length,r.direct.rays[kind]+r.sway.rays[kind]);
   writeRays(path+'-'+kind+'.csv',trace[kind]);
  }
 }else if(rows){
  const file=new URL('../../verification/evidence/rc35/sample-'+trial+'.json',import.meta.url);
  assert.deepEqual(r,JSON.parse(readFileSync(file,'utf8')));
  intervalTable(trial,rows,path);
 }
 else if(mode==='check')assert.deepEqual(r,JSON.parse(readFileSync(path,'utf8')));
 else writeFileSync(path,JSON.stringify(r)+'\n',{flag:'wx'});
 console.log(r.trial,r.direct.tests,r.sway.tests,'checks. Issues',r.direct.issues,r.sway.issues);
}
