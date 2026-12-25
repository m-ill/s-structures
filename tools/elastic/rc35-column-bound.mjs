// Run from the repository root. Supports a local copy or tools/elastic/.
// This is a conditional mechanics bound, never a section or design verdict.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const fromRoot=path=>import(pathToFileURL(resolve('src',path+'.js')).href);
const {studyFrame,RC35_FRAMES}=await fromRoot('design/rc31/rc35Models');
const {sections35}=await fromRoot('design/rc31/rc35Limits');
const {frameHash}=await fromRoot('design/rc31/analysis');
const {kdsStressBlock,kdsStrengthPhi}=await fromRoot('design/rc/kdsStrength');
const {sectionStressBlockResponse}=await fromRoot('design/rc/providedSection');
const {toRcSectionDemand}=await fromRoot('core/rcFrameConvention');
const conservative={tensionStrainFloor:.00505,momentFloor:123.44,ratioCeiling:.867};
const law={alpha:.85,beta:.8,epscu:.0033};
const material={fc:40,fy:400,Es:200000};
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b}));
const phi=e=>kdsStrengthPhi(e,400,200000);
const factor=.2865; // steel area 286.5 mm² times MPa, giving kN
const clip=s=>Math.max(-400,Math.min(400,s));
const reduce=(values)=>values.reduce((a,b)=>a+b,0);
const stress=(x,r)=>clip(660*((1-x)/r-1)); // tension positive
const first=.330,forceLimit=600,momentLimit=107;
const {abs,min,max}=Math;

function validate(s,side){
 assert.deepEqual(s.mat,material);
 assert.deepEqual(s.geometry,{B:side,H:side});
 assert.equal(s.bars.length,16);
 for(const b of s.bars){
  assert.ok([b.y,b.z].every(v=>Number.isFinite(v)&&abs(v)<side/2));
  assert.equal(b.area,.0002865);assert.equal(b.physicalArea??b.area,.0002865);
 }
}

// h=a(|ny|+|nz|), x=(ny*y+nz*z)/h. In each octant choose one set of
// bars on each of two subintervals of u=max(|ny|,|nz|)/(|ny|+|nz|).
// x(u) is affine. Outward brackets use micrometres plus 1 um each way.
// All inequalities use safe integer cross-products with denominator 6a.
function sectors(s){
 const D=6*Math.round(s.geometry.B*5e5);
 assert.equal(D/(6e6),s.geometry.B/2);
 const results=[];
 for(const axis of ['y','z'])for(const sy of [-1,1])for(const sz of [-1,1]){
  for(const interval of [[3,4],[4,6]]){
   const bars=s.bars.map((b,i)=>{
    const [Y,Z]=[sy*b.y*1e6,sz*b.z*1e6], [A,B]=axis==='y'?[Y,Z]:[Z,Y];
    const hi=interval.map(t=>t*(Math.ceil(A)+1)+(6-t)*(Math.ceil(B)+1));
    const lo=interval.map(t=>t*(Math.floor(A)-1)+(6-t)*(Math.floor(B)-1));
    return {index:i+1,hi,upper:max(...hi),lower:min(...lo)};
   });
   const front=bars.slice().sort((a,b)=>b.lower-a.lower).slice(0,3);
   const back=bars.filter(b=>1000*b.upper<=3*D).sort((a,b)=>reduce(a.hi)-reduce(b.hi)).slice(0,8);
   assert.equal(back.length,8);
   assert.ok(100*front[0].lower>=81*D&&5*front[2].lower>=2*D);
   assert.ok(100*min(...back.map(b=>b.upper))<=-81*D);
   const worst=max(...[0,1].map(k=>reduce(back.map(b=>b.hi[k]))));
   assert.ok(5*worst<=-16*D);
   results.push({front:front[0].lower/D,adjacent:front[2].lower/D,opposite:min(...back.map(b=>b.upper))/D,
    back:max(...back.map(b=>b.upper))/D,sum:worst/D});
  }
 }
 assert.equal(results.length,16);
 const extreme=(k,f)=>f(...results.map(v=>v[k]));
 return {ranges:results.length,minCorner:extreme('front',min),minSecondAndThird:extreme('adjacent',min),
  maxOpposite:extreme('opposite',max),maxRear:extreme('back',max),maxRearSum:extreme('sum',max)};
}

// The smaller corner square of side 2a*beta*r0 contributes at least
// half its area at every r>=r0. Charge all 16 displaced concrete areas.
function depth(r0,adjacent){
 assert.ok(stress(.81,r0)===-400&&stress(.4,r0)<=-adjacent);
 const block=34000*2*(first*.8*r0)**2;
 return .65*(block-factor*(13*400-400-2*adjacent+16*34));
}
function lower(r0,steel,Nmax){
 assert.ok(stress(.003,r0)>=steel);
 const k=1-.8*r0,F=steel*factor;
 assert.ok(8*F-Nmax/.85>0);
 // At most eight unselected bars can each cost 132 MPa times .2*r0.
 return .85*first*((8*F-Nmax/.85)*k+3.2*F-8*factor*132*.2*r0);
}
function thresholds(){
 assert.deepEqual(kdsStressBlock(40),law);
 assert.equal(phi(.002),.65);near(phi(.004),.65+.2*2/3);assert.equal(phi(.005),.85);
 assert.equal(phi(.0051),.85);
 const signed=toRcSectionDemand({N:-33,My:4,Mz:-3,signConvention:'solver-native'});
 assert.deepEqual([signed.N,signed.My,signed.Mz],[-33,4,3]);
 const et=.0033*(1.81/.715-1),N715=depth(.715,100),N600=depth(.60,0);
 const C=lower(.715,260,0),T=lower(.60,400,forceLimit);
 assert.ok(et>.005&&phi(et)===.85&&N715>forceLimit&&N600>0);
 near(N715,616.91952192);near(N600,113.816352);
 near(C,126.269310024);near(T,123.44577696);assert.ok(min(C,T)>momentLimit);
 assert.ok(et>conservative.tensionStrainFloor&&conservative.tensionStrainFloor>.005);
 assert.ok(min(C,T)>conservative.momentFloor&&momentLimit/conservative.momentFloor<conservative.ratioCeiling);
 const tied=.8*.65*(34*(.66**2-16*.0002865)+400*16*.0002865)*1000;
 const tension=.85*16*factor*400;
 assert.ok(tied>forceLimit&&tension>forceLimit&&.1*40*.66**2*1000>forceLimit);
 // Sensitivities only. Expanding an input limit is never authorized here.
 const rayLimit=forceLimit+(T-momentLimit)/(.33*.52);
 near(lower(.6,400,rayLimit),momentLimit);assert.ok(lower(.6,400,rayLimit+1)<momentLimit);
 const r260=.997*660/(660+260),rPhi=.0033*1.81/(.0033+.005),rMin=.0033*1.81/(.0033+.004);
 near(.0033*(1.81/rMin-1),.004);assert.ok(.0033*(1.81/(rMin+1e-5)-1)<.004);
 near(stress(.003,r260),260);assert.ok(stress(.003,r260+1e-5)<260);
 near(.0033*(1.81/rPhi-1),.005);assert.ok(phi(.0033*(1.81/(rPhi+1e-5)-1))<.85);
 return {N715,N600,minEt:et,compression:C,tension:T,ratio:momentLimit/min(C,T),tied,pureTension:tension,
  formulaThresholdsOnly:{r260,rPhi,rMin,tensionAt107:rayLimit}};
}

// These checks tie the inequalities to the implemented sign, strain, area
// deduction and jump. Sampling is not the proof over all angles or depths.
function mechanics(s){
 const a=s.geometry.B/2;
 const response=(theta,c)=>sectionStressBlockResponse(s.geometry,s.bars,s.mat,law,theta,c);
 let tested=0;
 for(const sy of [-1,1])for(const sz of [-1,1])for(const j of [0,2,3,4,6]){
  const angle=Math.atan2(sz*(6-j),sy*j),y=Math.cos(angle),z=Math.sin(angle),h=a*(abs(y)+abs(z));
  for(const r of [.001,.30,.60,.715]){
   const c=h*r,K=1-.8*r,v=response(angle,c),cut=h-.8*c;
   let fs=0,ms=0;
   s.bars.forEach((b,i)=>{
    const q=y*b.y+z*b.z,x=q/h;
    near(v.steel[i].strain,.0033*((1-x)/r-1));
    near(v.steel[i].stress,stress(x,r));
    const F=factor*(stress(x,r)+(q>=cut?34:0));
    fs+=F;ms+=F*(K-x);
   });
   near(v.N,fs-34000*v.compressionArea,1e-6);
   assert.ok(v.compressionArea>=2*(a*.8*r)**2-1e-12);
   assert.ok(z*v.My-y*v.Mz>=h*(ms-K*v.N)-1e-7);
   const et=max(...v.steel.map(b=>b.strain));
   assert.ok(et>=.0033*(1.81/r-1)&&phi(et)===.85);
   if(r===.715)assert.ok(-phi(et)*v.N>forceLimit);
   if(r===.60)assert.ok(-phi(et)*v.N>0);
   if(r===.001)assert.ok(phi(et)*v.N>forceLimit);
   tested++;
  }
 }
 const q=max(...s.bars.map(b=>b.y)),at=(a-q)/.8;
 const n=s.bars.filter(b=>b.y===q).length;
 const jump=response(0,at+1e-12).N-response(0,at-1e-12).N;
 assert.equal(n,3);assert.ok(at/a<.715);near(jump,n*34*factor,1e-5);
 return {tested,barBoundaryDepth:at,simultaneousBars:n,nominalJump:n*34*factor,designJump:.85*n*34*factor};
}

function report(){
 const result={schema:'rc35-column-bound-v1',status:'NOT_CHECKED',scope:'Conditional on a nonzero bending capacity response at the given axial force',
  designTransferAllowed:false,sourceRowsReclassified:0,engineeringQualification:'NOT_ESTABLISHED',beamCoverage:false,
  directionalEquilibriumEstablished:false,pmmMaximumEstablished:false,actionCoverageEstablished:false,
  units:{length:'m',force:'kN',moment:'kN.m',stress:'MPa'},forceLimit,momentLimit,conservative,thresholds:thresholds(),trials:{}};
 for(const trial of ['detail','S40','C675','R35']){
  const side=['detail','S40'].includes(trial) ? .66 : .675;
  const m=studyFrame(trial),sourceHash=frameHash(m);assert.equal(sourceHash,RC35_FRAMES[trial]);
  const columns=[...sections35(m).values()].filter(s=>s.member.id.startsWith('C'));
  assert.equal(columns.length,18);
  const s=columns[0];
  for(const item of columns){
   validate(item,side);assert.deepEqual(item.bars,s.bars);
  }
  const geometry=sectors(s),mechanicalSpotChecks=mechanics(s);
  assert.throws(()=>validate({...s,bars:s.bars.slice(1)},side));
  assert.throws(()=>validate({...s,mat:{...s.mat,fy:500}},side));
  const changed=structuredClone(s.bars);
  changed[0].physicalArea=changed[0].area*1.01;
  assert.throws(()=>validate({...s,bars:changed},side));
  assert.throws(()=>sectors({...s,bars:s.bars.map(b=>({...b,y:b.y/2,z:b.z/2}))}));
  assert.equal(frameHash(m),sourceHash);
  result.trials[trial]={sourceHash,side,columns:columns.length,geometry,mechanicalSpotChecks};
 }
 return JSON.parse(JSON.stringify(result,(k,v)=>typeof v==='number'?+v.toFixed(12):v));
}
const [mode,path,...rest]=process.argv.slice(2);
assert.ok(!mode||(['--report','--check'].includes(mode)&&path&&!rest.length));
const result=report();
if(mode==='--report')writeFileSync(path,JSON.stringify(result,null,1)+'\n',{flag:'wx'});
if(mode==='--check')assert.deepEqual(result,JSON.parse(readFileSync(path,'utf8')));
console.log('RC35 column bounds reproduced. Directional equilibrium and design approval remain open.',result.thresholds);
