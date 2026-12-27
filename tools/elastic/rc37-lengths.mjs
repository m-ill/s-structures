// Fixed R35 and J37 examples. No member is reclassified or approved.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root=new URL('../../',import.meta.url);
const rc=name=>import(new URL('src/design/rc31/'+name+'.js',root));
const {studyFrame,RC35_FRAMES}=await rc('rc35Models');
const {frameHash}=await rc('analysis');
const {frame35,solve35}=await rc('rc35Frame');
const {effectiveLengths,sections35,qRoute,amplification,bracedMoments,criticalLoad}=await rc('rc35Limits');
const {transferSolver}=await rc('rc35Transfer');
const {trial37,J37}=await rc('rc37Model');
const {endMoment}=await rc('rc34EndMoment');
const {classifyFrame36}=await import(new URL('tools/elastic/rc36-classify.mjs',root));
const {resolveMaterialRecord}=await import(new URL('src/materials/registry.js',root));
const hash={R35:'2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59',
 J37:'ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69'};
const {abs,max,min,cbrt,PI}=Math,eq=assert.deepStrictEqual;
const near=(a,b,t=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<=t,a+' vs '+b);
const tally=(rows,fn)=>rows.filter(fn).length;
const sum=(rows,fn)=>rows.reduce((n,r,i)=>n+fn(r,i),0);
const range=(rows,fn)=>[min(...rows.map(fn)),max(...rows.map(fn))];
function system(name){
 eq([RC35_FRAMES.R35,J37],[hash.R35,hash.J37]);
 const model=name==='R35'?studyFrame(name):trial37();
 eq(frameHash(model),hash[name]);
 const frame=frame35(model),sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const solver=transferSolver(frame),combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo},8).first;
 return {model,frame,sections,geometry,solver,dead};
}

// Independently integrate the exact static Timoshenko fields. Three Gauss
// points integrate through degree four, including the displacement slope
// products in P*Kg. Rotations and transverse slopes are not interchanged.
const zeros=n=>Array.from({length:n},()=>Array(n).fill(0));
const dot=(a,b)=>sum(a,(x,i)=>x*b[i]);
const multiply=(A,x)=>A.map(r=>dot(r,x));
const planes=[{d:[1,5,7,11],sign:1,axis:'Z'},{d:[2,4,8,10],sign:-1,axis:'Y'}];
function integrate(L,EI,GA,sign){
 const phi=12*EI/(GA*L*L),K=zeros(4),Kg=zeros(4);
 const c=[-1/L,-sign/2,1/L,-sign/2],r=Math.sqrt(.6)/2;
 for(const [t,w]of [[.5-r,5/18],[.5,4/9],[.5+r,5/18]]){
  const theta=[0,(1-t)*sign,0,t*sign],dtheta=[0,-sign/L,0,sign/L];
  const curvature=c.map((s,j)=>dtheta[j]+6*(1-2*t)*s/(L*(1+phi)));
  const strain=c.map(s=>phi*s/(1+phi));
  const slope=c.map((s,j)=>theta[j]+6*t*(1-t)*s/(1+phi)+strain[j]);
  for(let i=0;i<4;i++)for(let j=0;j<4;j++){
   K[i][j]+=w*L*(EI*curvature[i]*curvature[j]+GA*strain[i]*strain[j]);
   Kg[i][j]+=w*L*slope[i]*slope[j];
  }
 }
 return {K,Kg,phi};
}
function member(e,s){
 const {L,properties:p}=e,{B,H}=s.geometry;
 const E=30008e3,G=E/2.4,A=B*H,f=e.col ? .70:.35;
 const Iy=f*H*B**3/12,Iz=f*B*H**3/12;
 near(p.E,E);near(p.G,G);near(p.A,A);near(p.Iy,Iy);near(p.Iz,Iz);
 const area=5*A/6;
 near(e.shear.shearAreaY,area);near(e.shear.shearAreaZ,area);
 let series=0;
 for(let j=2001;j>0;j-=2)series+=Math.tanh(PI*j*H/(2*B))/j**5;
 const J=H*B**3/3-64*B**4*series/PI**5;
 near(J,p.J,1e-13);
 const K=zeros(12),cells=[];
 for(const [i,k]of [[0,E*A/L],[3,G*J/L]]){
  K[i][i]=K[i+6][i+6]=k;K[i][i+6]=K[i+6][i]=-k;
 }
 for(const {d,sign,axis}of planes){
  const EI=E*(axis==='Y'?Iy:Iz);
  const full=integrate(L,EI,G*area,sign);
  near(full.phi,e.shear['phi'+axis],1e-12);
  d.forEach((u,i)=>d.forEach((v,j)=>K[u][v]=full.K[i][j]));
  if(e.col)cells.push({...integrate(L/8,EI,G*area,sign),d});
 }
 return {K,cells};
}
function stiffness(sys,name){
 const {model,frame,sections}=sys,members=new Map(),global=zeros(63);
 eq([model.analysisSettings.shearDeformation,model.analysisSettings.elasticGeometricStiffness],
    [true,'timoshenko-consistent-v1']);
 eq(Math.round(8500*cbrt(44)),30008);
 const spec=name==='J37'?['SD400S','SD500S']:['SD400','SD500'];
 let localError=0,globalError=0;
 for(const e of frame.elements){
  const id=e.m.id,s=sections.get(id),d=s.details[0];
  eq([s.Ec,s.mat.fc,s.mat.fy,s.mat.Es],[30008,40,400,200000]);
  eq([d.barProductGrade,d.stirrupProductGrade],spec);
  const tie=resolveMaterialRecord(model,d.stirrupMaterialId);
  eq([tie.strength.steel.Fy,tie.elastic.E],[500,200000]);
  eq([d.serviceSustainedComboId,d.lateralSustainedRatio],['D-ONLY',0]);
  near(d.stirrups.diameter,name==='J37'&&e.col ? .0127:.00953);
  if(e.col)assert.ok(!model.loads.some(l=>l.member===id));
  const item=member(e,s);members.set(id,item);
  for(let i=0;i<12;i++)for(let j=0;j<63;j++){
   const kb=sum(item.K[i],(v,p)=>v*e.B[p][j]);
   localError=max(localError,abs(kb-e.kb[i][j]));
   if(kb!==0)for(let k=0;k<63;k++)global[k][j]+=e.B[i][k]*kb;
  }
 }
 for(let i=0;i<63;i++)for(let j=0;j<63;j++)globalError=max(globalError,abs(global[i][j]-frame.K[i][j]));
 eq([members.size,frame.columns.length,frame.beams.length],[39,18,21]);
 assert.ok(localError<1e-6&&globalError<1e-6);
 const scale=max(...global.flat().map(abs));
 return {members,proof:{spec,firstGlobalRelative:globalError/scale,EcMPa:30008,fcMPa:40,EsMPa:200000,mainFyMPa:400,tieFyMPa:500,
  firstLocalMax:localError,firstGlobalMax:globalError}};
}

// Solve the 14 interior DOFs in the full eight-cell plane with prescribed
// physical end displacements. The main solver instead condenses subcells.
function recoverPlane(cell,P,u){
 const {K,Kg,d}=cell,A=zeros(18);
 for(let i=0;i<8;i++)for(let j=0;j<4;j++)for(let k=0;k<4;k++)
  A[2*i+j][2*i+k]+=K[j][k]-P*Kg[j][k];
 const ends=[0,1,16,17],end=d.map(i=>u[i]);
 const M=A.slice(2,16).map(row=>[...row.slice(2,16),-sum(ends,(k,i)=>row[k]*end[i])]);
 for(let i=0;i<14;i++){
  const pivot=M[i][i];assert.ok(pivot>0);
  for(let j=i+1;j<14;j++){
   const factor=M[j][i]/pivot;
   for(let k=i;k<=14;k++)M[j][k]-=factor*M[i][k];
  }
 }
 const q=Array(18).fill(0);ends.forEach((k,i)=>q[k]=end[i]);
 for(let i=13;i>=0;i--){
  let rhs=M[i][14];
  for(let j=i+1;j<14;j++)rhs-=M[i][j]*q[j+2];
  q[i+2]=rhs/M[i][i];
 }
 const f=multiply(A,q);
 assert.ok(max(...f.slice(2,16).map(abs))<1e-7);
 return ends.map(k=>f[k]);
}
function directCheck(sys,locals,all){
 const {frame}=sys;
 let moment=0,shear=0,beamForce=0,beamMoment=0,beamAxial=0,columns=0,beams=0;
 for(const c of all.cases){
  const a=solve35(frame,c,8);
  for(const e of frame.elements){
   const {K,cells}=locals.get(e.m.id),v=a.direct.end.get(e.m.id),u=multiply(e.B,a.direct.u);
   if(e.col){
    columns++;
    assert.ok(v[0]>0);
    for(const cell of cells){
     const expected=recoverPlane(cell,v[0],u);
     for(const k of [0,2]){
      shear=max(shear,abs(expected[k]-v[cell.d[k]]));
      moment=max(moment,abs(expected[k+1]-v[cell.d[k+1]]));
     }
    }
   }else{
    beams++;
    const w=a.loads.udl.get(e.m.id),L=e.L;
    const f=multiply(K,u);f[1]+=w*L/2;f[7]+=w*L/2;f[5]+=w*L**2/12;f[11]-=w*L**2/12;
    for(const k of [0,1,2,6,7,8])beamForce=max(beamForce,abs(f[k]-v[k]));
    for(const k of [3,4,5,9,10,11])beamMoment=max(beamMoment,abs(f[k]-v[k]));
    for(const state of [a.first,a.direct])beamAxial=max(beamAxial,abs(state.end.get(e.m.id)[0]));
   }
  }
 }
 eq([columns,beams],[1800,2100]);assert.ok(max(moment,shear,beamForce,beamMoment,beamAxial)<1e-7);
 return {columns,beams,maxColumnMomentKNm:moment,maxColumnShearKN:shear,maxBeamMomentKNm:beamMoment,
  maxBeamForceKN:beamForce,maxBeamAbsoluteAxialKN:beamAxial};
}

function magnification(sys,analysis){
 const {axes,stories,cases}=analysis,{geometry,sections,dead}=sys;
 const EI=30008e3*.675**4/12;
 const props=new Map(),caseBy=new Map(cases.map(c=>[c.comboId+'|'+c.offset,c]));
 const loadChecks=[];
 for(const g of geometry){
  const {memberId:id,axis,k,lu}=g,s=sections.get(id);
  const key=axis==='Mz'?'y':'z';
  // Report Eq. (4.4-7) separately. Unlike the adopted Eq. (4.4-8) it
  // depends on longitudinal steel area and the actual bar centres.
  const Ise=sum(s.bars,b=>b.area*b[key]**2+b.area**2/(4*PI));
  const ei7=.2*EI+200000e3*Ise,ei8=.4*EI;
  eq(g.betaDs,0);
  near(Ise,g.Ise);near(g.EI7,ei7);near(g.EI8,ei8);
  const pc7=PI**2*ei7/(k*lu)**2,pc8=PI**2*ei8/(k*lu)**2;
  near(pc7,g.pc7,1e-6);near(pc8,g.pc8,1e-6);
  props.set(id+axis,{ei7,ei8,pc7,pc8});
 }
 const magnify=(n,p,c=1)=>{assert.ok(n>0&&n<.75*p);return max(1,c/(1-n/(.75*p)))};
 for(const a of axes){
  const c=caseBy.get(a.comboId+'|'+a.offset),factor=c.combo.factors.D;
  const sustained=dead.end.get(a.id)[0]*factor,betaRaw=sustained/a.Pu;
  const {ei7,ei8}=props.get(a.id+a.axis);
  const beta=min(1,betaRaw),delta=(ei,b)=>magnify(a.Pu,PI**2*ei/(1+b)/a.lu**2,a.Cm);
  near(beta,a.beta);near(a.deltaNs,delta(ei8,beta));
  const above=delta(ei8,1);
  assert.ok(above>=a.deltaNs-1e-12);
  const d7=delta(ei7,beta);
  loadChecks.push({sustained,betaRaw,beta,above,d7});
 }
 const totals=stories.map(s=>{
  const entries=geometry.filter(g=>g.story===s.story&&g.direction===s.direction);
  eq(entries.length,6);
  const pc=field=>sum(entries,g=>props.get(g.memberId+g.axis)[field]);
  near(magnify(s.sumPu,pc('pc8')),s.deltaS);
  const p7=magnify(s.sumPu,pc('pc7'));
  return {p7,p8:s.deltaS};
 });
 const values=[...props.values()];
 return {betaDs:0,betaDns:range(loadChecks,e=>e.beta),uncapped:range(loadChecks,e=>e.betaRaw),
  capped:tally(loadChecks,e=>e.betaRaw>1+1e-12),maxDeltaNsAtOne:max(...loadChecks.map(e=>e.above)),
  maximumDeltaNs7:max(...loadChecks.map(e=>e.d7)),maximumDeltaS7:max(...totals.map(e=>e.p7)),
  EI7:range(values,e=>e.ei7),EI8:values[0].ei8,Pc7:range(values,e=>e.pc7),Pc8:range(values,e=>e.pc8)};
}

function groups({axes,stories}){
 return [1,2,3].flatMap(story=>['X','Y'].map(direction=>{
  const match=a=>a.story===story&&a.direction===direction;
  const g=axes.filter(match),s=stories.filter(match);
  const known=s.filter(r=>r.Q!==null),missing=s.filter(r=>r.Q===null);
  eq([g.length,s.length,known.length,missing.length],[600,100,44,56]);
  assert.ok(known.every(r=>r.Q<=.05&&r.byQ));
  assert.ok(missing.every(r=>r.Vu===0&&r.qReason==='ZERO_SHEAR'&&r.byQ===null));
  const over5=sum(s,r=>r.directFive),alt5=sum(s,r=>r.swayFive);
  return {story,direction,maxQ:max(...known.map(r=>r.Q)),Qmissing:missing.length,
   unexcited:tally(missing,r=>r.unexcited),neither:tally(missing,r=>!r.byEnd&&!r.unexcited),
   maxVu:max(...known.map(r=>abs(r.Vu))),directFive:over5,swayFive:alt5,
   lc:g[0].lc,lu:range(g,r=>r.lu),panelLu:range(g,r=>r.panelLu),k:range(g,r=>r.k),
   braced:range(g,r=>r.braced),sway:range(g,r=>r.sway),
   long:tally(g,r=>r.longSway),falseShort:tally(g,r=>r.falseShort)};
 }));
}
const physical=(rows,name)=>rows.flatMap(r=>r.ends.map((e,i)=>({
 key:[r.comboId,r.offset,r.id,r.axis,'ij'[i]].join('|'),
 direct:e.dFive,sway:e.sFive,first:e.first,second:e.direct,amplified:e.amplified,
 Vu:r.Vu,comboId:r.comboId,offset:r.offset,id:r.id,axis:r.axis,end:'ij'[i],name
})));
// The three body bends and the shifted pair of bars break My/Mz symmetry.
// Verify every column from the assembled J37 detail. Keep R35 untouched.
function checkCentres37(sys){
 const expected={Mz:150529.10194405,My:150530.93561037};
 const byAxis={};
 for(const axis of ['Mz','My']){
  const rows=sys.geometry.filter(g=>g.axis===axis);
  eq(rows.length,18);
  for(const g of rows){
   const bars=sys.sections.get(g.memberId).bars;
   eq(bars.length,16);
   for(const i of [2,7])near(bars[i].z,-.004,1e-12);
   near(g.EI7,expected[axis],1e-5);
  }
  byAxis[axis]={columns:rows.length,IseM4:rows[0].Ise,EI7KNm2:rows[0].EI7};
 }
 return byAxis;
}
function inspect(name){
 const sys=system(name),{members,proof}=stiffness(sys,name);
 const state=classifyFrame36(sys);
 const stiffnessChecks={...proof,...directCheck(sys,members,state)};
 if(name==='J37')stiffnessChecks.longitudinal=checkCentres37(sys);
 const limits=magnification(sys,state),byStory=groups(state),s=state.summary;
 const events=physical(state.axes,name).filter(v=>v.direct||v.sway);
 assert.ok(events.every(v=>v.Vu===0));
 eq(frameHash(sys.model),hash[name]);
 const falseIds=[...new Set(state.axes.filter(a=>a.falseShort).map(a=>a.id+a.axis))].sort();
 return {state,packet:{sourceHash:hash[name],summary:s,stiffness:stiffnessChecks,limits,byStory,falseIds,events}};
}

function diff(left,right){
 const {packet:a,state:p}=left,{packet:b,state:q}=right;
 const keys=(z,field)=>new Set(z.events.filter(e=>e[field]).map(e=>e.key));
 const events=field=>{
  const x=keys(a,field),y=keys(b,field);
  const removed=[...x].filter(k=>!y.has(k)).sort(),added=[...y].filter(k=>!x.has(k)).sort();
  return {removed,added};
 };
 const movement=field=>tally(p.axes,(r,i)=>{
  const w=q.axes[i];
  eq([r.comboId,r.offset,r.id,r.axis],[w.comboId,w.offset,w.id,w.axis]);
  return typeof r[field]==='number'?abs(r[field]-w[field])>1e-9:r[field]!==w[field];
 });
 let deltaQ=0,classificationChanges=0;
 p.stories.forEach((r,i)=>{
  const w=q.stories[i];
  eq([r.comboId,r.offset,r.story,r.direction,r.Q===null],[w.comboId,w.offset,w.story,w.direction,w.Q===null]);
  if(r.Q!==null)deltaQ=max(deltaQ,abs(r.Q-w.Q));
  if(r.byQ!==w.byQ||r.byEnd!==w.byEnd||r.unexcited!==w.unexcited)classificationChanges++;
 });
 return {direct:events('direct'),sway:events('sway'),classificationChanges,maxAbsDeltaQ:deltaQ,
  luChanges:movement('lu'),kChanges:movement('k'),shortChanges:movement('shortBraced'),
  longChanges:movement('longSway'),minimumChanges:movement('minimumControls'),
  rawChanges:movement('rawExceeds')};
}

// Check equality and the two sides of each threshold. These are algebraic
// controls only, separate from the frozen 100 conditions of either model.
function controls(){
 const q=x=>qRoute(1,1,1,x);
 eq([q(.05).byQ,q(.05+1e-12).byQ],[true,false]);
 near(q(1/3).qFactor,1.5);eq(q(1/3+1e-12).qFactor,null);
 eq(q(1).qReason,'Q_DENOMINATOR');
 for(const drift of [0,.005]){
  const v=qRoute(1,0,3,drift,5);
  eq([v.Q,v.byQ,v.qFactor,v.qReason],[null,null,null,'ZERO_SHEAR']);
 }
 for(const t of [1.05,1.4]){
  eq([endMoment(1,-t,t).exceeds,endMoment(1,-t-1e-6,t).exceeds],[false,true]);
  eq([endMoment(0,0,t).ratio,endMoment(0,1e-6,t).exceeds],[null,true]);
 }
 eq(amplification(75,100).delta,null);eq(amplification(76,100).delta,null);
 assert.ok(amplification(74.99,100).delta>1);
 assert.throws(()=>criticalLoad(1,.99,3));assert.throws(()=>criticalLoad(1,1,0));
 const section={EI8:200000,h:.675,lu:2.3};
 for(const [ends,limit]of [[[1,1],22],[[1,2],28],[[0,2],34],[[1,-2],40],[[0,0],22]]){
  const call=r=>bracedMoments({...section,bracedSlenderness:r},100,ends,120);
  const v=call(limit);
  eq([v.limit,v.shortBraced,call(limit+1e-10).shortBraced,v.betaDns],[limit,true,false,1]);
  near(v.minimum,3.525);
  if(ends[0]===0&&ends[1]===0)eq(v.ratio,null);
 }
}
function verify(name,r){
 const s=r.summary,changed=name==='J37';
 eq([s.stories,s.axes,s.ends,s.knownQ,s.aboveQ,s.unknownQ,s.zeroWithDrift,s.zeroWithTotal],
    [600,3600,7200,264,0,336,120,162]);
 eq([s.unexcited,s.byEnd,s.undefinedRatio,s.directFive,s.swayFive,s.swayFiveZeroShear],
    [174,418,264,8,changed?48:50,changed?48:50]);
 eq([s.assumedShort,s.longSway,s.falseShort,s.bothTiny,s.minimumControls,s.mcOverRaw],
    [3600,3600,200,132,808,732]);
 eq(r.falseIds,['C301My','C311My']);eq(r.limits.capped,1224);
 near(s.maxQ,changed ? .003732853967:.003740747663,1e-10);
 near(s.sway[0],changed?23.041245152:23.283631533,1e-7);
 near(s.maxDeltaS,changed?1.007123699:1.007119869,1e-8);
 near(s.maxDeltaNs,changed?1.006751158:1.006747955,1e-8);
 near(r.limits.EI8,207649.4990625,1e-5);
 near(r.limits.EI7[0],changed?150529.10194:152262.90244,1e-4);
 near(r.limits.EI7[1],changed?150530.93561:152262.90244,1e-4);
 near(r.limits.maximumDeltaNs7,changed?1.009336786:1.009225211,1e-8);
 near(r.limits.maximumDeltaS7,changed?1.009853402:1.009734979,1e-8);
 eq([s.braced[1]<22,s.sway[0]>22],[true,true]);
 const lens=[3.195,3.27,2.1775,2.33,2.1625,changed?2.315:2.320];
 for(const [i,g]of r.byStory.entries()){
  for(const v of g.lu)near(v,lens[i]);
  eq([g.long,g.directFive,g.swayFive,g.unexcited,g.neither],
   [600,[0,4,0,0,0,4][i],[8,8,0,32,0,changed?0:2][i],i%2?22:36,[0,4,0,0,0,4][i]]);
 }
}
export function lengths37(){
 controls();
 const r=inspect('R35'),j=inspect('J37');
 verify('R35',r.packet);verify('J37',j.packet);
 const changes=diff(r,j);
 eq(changes.direct,{removed:[],added:[]});
 eq(changes.sway,{removed:['K3_D1.2_S1.6_L|0|C301|My|i','K3_D1.2_S1.6_L|0|C311|My|i'],added:[]});
 eq([changes.classificationChanges,changes.luChanges,changes.kChanges,changes.shortChanges,
  changes.longChanges,changes.minimumChanges,changes.rawChanges],[0,600,600,0,0,0,0]);
 near(changes.maxAbsDeltaQ,.0000238954804,1e-10);
 return {schema:'rc37-lengths-v1',R35:r.packet,J37:j.packet,changes,
  status:'REVIEW_REQUIRED',bracingAccepted:false,kAccepted:false,shortColumnExemptionApplied:false,
  sourceRowsReclassified:0,designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED'};
}
if(import.meta.main){
 const [mode,dir,...extra]=process.argv.slice(2);
 assert.ok(!extra.length&&(mode==='--check'&&dir===undefined||mode==='--export'&&dir),
  'rc37-lengths.mjs --check | --export NEW_DIRECTORY');
 const out=lengths37();
 if(dir){
  mkdirSync(dir);
  writeFileSync(join(dir,'lengths.json'),JSON.stringify(out,null,2)+'\n',{flag:'wx'});
 }
 for(const name of ['R35','J37'])console.log(JSON.stringify({name,summary:out[name].summary,
  stiffness:out[name].stiffness,limits:out[name].limits}));
 console.log(JSON.stringify(out.changes));
}
