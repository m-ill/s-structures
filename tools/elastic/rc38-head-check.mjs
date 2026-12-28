// Independent plate geometry only. No model mutation or anchorage credit.
import assert from 'node:assert/strict';
import {cage38,columns38,gap,levels38} from '../../src/design/rc31/rc38Paths.js';
import {contacts38} from '../../src/design/rc31/rc38Contacts.js';
import {rows,C38,dims38,db,AB,core} from './rc38-panel-cases.mjs';
const {min,max,hypot,sqrt,abs,PI}=Math,G=80/3;
const g=cage38(),cols=columns38(g),[outerBody,...independent]=g.hoops;
import {headColumn38,headShift38 as shifts,headHoop38,headSolid38 as head,headBoxGap38 as box,headGap38 as edgeTest,headProducts38 as products} from './rc38-head.mjs';
const compact=process.argv.includes('--compact-shoulder'),long=process.argv.includes('--long-shoulder');
assert(!(compact&&long));
const span=compact?76:long?80:60,edge=compact?124:142;
const outerTrial=(i,f)=>headHoop38(outerBody,i,f,span,edge);
const initial=Array(6).fill(outerBody),modified=[1,2,3].map(f=>initial.map((_,i)=>outerTrial(i,f)));
const nearPlane=(a,b,z)=>min(...[a,...independent].flatMap(p=>[b,...independent].map(t=>gap(p,t,0,z).low)));
function screen(row,arr,key){
 const {node,h,H,bars,rods}=row,heads=rods.map(v=>head(v,key));
 const result=[];
 for(const [idx,hd] of heads.entries()){
  let worst={low:Infinity},barClear=Infinity;
  for(const [k,z]of H.entries())for(const [i,p]of [arr[k],...independent].entries()){
   const m=edgeTest(hd,p,z,worst.low);
   if(m.low<worst.low)worst={...m,tier:k+1,hoop:i};
  }
  for(const b of bars)if(b.id!==hd.id)barClear=min(barClear,edgeTest(hd,b.path,0,barClear).low);
  const plateClear=min(...heads.filter((_,j)=>idx!==j).map(t=>box(hd,t)));
  result.push({id:hd.id,worst,barClear,plateClear});
 }
 return {node,result};
}
function report(arr,key){
 const cases=rows.map(v=>screen(v,arr===initial?arr:arr[v.floor-1],key));
 const all=cases.flatMap(r=>r.result);
 const good=p=>p.worst.low>=G&&p.barClear>=G&&p.plateClear>=G;
 const summary={name:key.id,edges:all.length,perimeter:all.filter(t=>!/^BX.1:/.test(t.id)).length,
  passing:all.filter(good).length,panels:cases.filter(t=>t.result.every(good)).length,
  min:min(...all.map(t=>t.worst.low)),upper:min(...all.map(t=>t.worst.high)),bar:min(...all.map(t=>t.barClear)),plate:min(...all.map(t=>t.plateClear))};
 return {summary,cases};
}

const hc=697.8,fy=400,fck=40,term=.22*db*fy/sqrt(fck),ktr=1.2*db;
const hx=hypot(hc/2-cols[4].z,hc/2-cols[4].y);
const sLimit=min(800/4,6*25.4,max(100,min(150,100+(350-hx)/3)));
const projection=(s,a,b)=>s+max(0,b[0]-a[0],b[1]-a[1]);
const inspect=[];
for(const t of new Set(modified.flat())){
 const support=contacts38(t,cols);
 assert.deepEqual(support.ids,[1,2,3,4]);
 assert(max(...t.bounds.max.slice(1),...t.bounds.min.slice(1).map(abs))+t.diameter/2<=360+1e-6);
 const same=min(...independent.map(p=>gap(t,p).low));
 assert(same>G);
 inspect.push({same,vertical:support.minOther,closure:support.closure,maxSinglePath:support.maxSupported});
}
const nextReport=[],couplings=[],bodyLimits=[];
for(const r of rows){
 const outer=modified[r.floor-1];
 let minBeam=Infinity,pairs=0;
 for(const [k,x]of r.H.entries())for(const t of [outer[k],...independent])for(const bar of r.bars.filter(v=>v.id.startsWith('B'))){
  minBeam=min(minBeam,gap(t,bar.path,x,0).low);pairs++;
 }
 assert(minBeam>=G);
 nextReport.push({node:r.node,minBeam,pairs});
}
let z0=0,last=null;
for(const r of rows.filter(v=>v.node.endsWith('00')).sort((a,b)=>a.floor-b.floor)){
 const {floor,h,origin}=r;
 const c=headColumn38(floor,origin-z0),outer=modified[floor-1];
 const {moveX,moveY}=shifts(floor),zero=[0,0],k=nearPlane(outerBody,outerBody,c.s);
 assert(k>=G&&c.s<=104);
 if(last){
  const s=c.start+last.h/12;
  const lower=nearPlane(last.outer[5],outerBody,s),pitch=projection(s,last.end,zero);
  assert(pitch<=104+1e-9&&lower>=G);
  couplings.push({floor,label:'below',s,pitch,lower});
 }
 const s=c.end+h/12,lower=nearPlane(outerBody,outer[0],s),pitch=projection(s,zero,[moveX[0],moveY[0]]);
 assert(pitch<=104+1e-9&&lower>G);
 couplings.push({floor,label:'above',s,pitch,lower});
 const between=[];
 for(let i=1;i<6;i++){
  const base=h/6,minGap=nearPlane(outer[i-1],outer[i],base);
  const limit=projection(base,[moveX[i-1],moveY[i-1]],[moveX[i],moveY[i]]);
  assert(limit<=sLimit+1e-6&&minGap>=G);
  between.push({base,minGap,limit});
 }
 // Distances to non-neighbour levels use their full physical spans.
 const nonAdjacent=2*min(c.s,s)-2*(max(...outer.map(p=>p.bounds.max[0]))+11.1);
 assert(nonAdjacent>G);
 const {X,Y}=levels38(h),margin=min(X[0],Y[0],h-X[4],h-Y[4])+29.25-67.05-18.05;
 assert(margin>=G);
 bodyLimits.push({floor,h,pitchColumn:c.s,columnEdge:[c.start,c.end],columnGap:k,
  minBeamAtColumnEdge:margin,nonAdjacent,between});
 last={h,outer,end:[moveX[5],moveY[5]]};
 z0=origin+h;
}
assert(couplings.length===5&&bodyLimits.length===3);
const widest=max(...bodyLimits.flatMap(t=>t.between.map(v=>v.limit)));
const required=max(.3*((800/720)**2-1),.09)*widest*hc*40/500;
assert(required<774.2);
const geometry={minOuterInner:min(...inspect.map(t=>t.same)),minNonSupport:min(...inspect.map(t=>t.vertical)),
 sameBarClosure:min(...inspect.map(t=>t.closure)),longestIndividualHoop:max(...inspect.map(t=>t.maxSinglePath)),
 pitchCap:sLimit,widest,requiredAshGeometric:required,interfaceCount:6*couplings.length,
 interfaceMin:min(...couplings.map(t=>t.lower)),interfaceMaxPitch:max(...couplings.map(t=>t.pitch)),
 columnMin:min(...bodyLimits.map(t=>t.columnGap)),pairs:nextReport.reduce((s,t)=>s+t.pairs,0),beamMin:min(...nextReport.map(t=>t.minBeam))};
const baseline=products.map(k=>report(initial,k)),trial=products.map(k=>report(modified,k));
assert(baseline[0].summary.passing===0&&baseline[2].summary.passing===0);
assert(trial[0].summary.panels===18&&trial[0].summary.passing===120&&trial[0].summary.perimeter===96);
assert(trial[1].summary.min<G);
const operating=products.map(t=>{
 const area=(t.cyl?PI*t.height**2/4:t.width*t.height)-AB;
 return {name:t.id,netNominal:area,netMinimum:4*AB,netOK:area>=4*AB,
  netLossAllowance:area-4*AB,coverAtEnd:400-(core+(t.back?0:t.length)),bearingReach:core-(t.back?t.length:0)};
});
const psi=min(1.375,.6+.3*(400-55-db/2)/db);
const ld=max(150,8*db,term/psi),ldTop=max(150,8*db,.24*db*fy/sqrt(fck));
const developments=bodyLimits.map(b=>{
 const {X,Y}=levels38(b.h),H=dims38[b.floor-1][3];
 const d=[b.h-X[0],H/2+b.h/2-Y[0]];
 return {floor:b.floor,depths:d,ldConditional:b.floor<3?ld:ldTop,
  depthOverRequired:b.floor<3?d.map(t=>t/ld):null,depthOverAvailable:d.map(t=>t/(400+core))};
});
assert.equal(baseline[1].summary.passing,0);
assert.equal(trial[1].summary.passing,48);
assert.equal(geometry.pairs,7560);
assert.equal(geometry.interfaceCount,30);
assert(geometry.interfaceMin>27.24&&geometry.interfaceMaxPitch<=104);
assert(geometry.beamMin>=26.809&&geometry.longestIndividualHoop>150);
const minHead=trial[0].summary.min;
assert(compact?minHead>26.86&&minHead<26.87:minHead>27.28&&minHead<27.29);
assert(operating[0].netLossAllowance<31&&operating[1].coverAtEnd<40);
assert.throws(()=>headHoop38(outerBody,6,1),/GEOMETRY/);
assert.throws(()=>shifts(4),/GEOMETRY/);
assert.throws(()=>head(rows[0].rods[0],{width:36.1,length:0,height:36.1}),/GEOMETRY/);
// Sensitivity to replacing the nominal area by the projection of each
// inclined bar. Not a KDS area definition. Match the true axial pitch
// and bar slopes at the same shoulder coordinate, not mismatched maxima.
const projectionStudy=(span)=>{
 const height=(x,d)=>{
  if(!d)return 0;
  const r=(span**2+d**2)/(4*abs(d)),t=min(x,span-x);
  const one=r-sqrt(r*r-t*t);
  return Math.sign(d)*(x<=span/2?one:abs(d)-one);
 };
 const cos=(x,d)=>sqrt(1-(min(x,span-x)*4*d/(span**2+d**2))**2);
 const result=[{margin:Infinity},{margin:Infinity}];
 for(const {floor,h}of bodyLimits){
  const shiftsHere=shifts(floor);
  for(const [axis,d]of Object.entries(shiftsHere))for(let i=1;i<6;i++){
   const a=d[i-1],b=d[i],pitch=x=>h/6+height(x,b)-height(x,a);
   for(let j=0;j<120;j++){
    const x=span*j/120,y=span*(j+1)/120;
    // On either side of the midpoint, pitch changes monotonically.
    // Include the maximum pitch and the minimum cosine in the interval.
    const s=max(pitch(x),pitch(y)),c=min(cos(x,a),cos(x,b),cos(y,a),cos(y,b));
    const demand=.09*s*hc*40/500;
    for(let power=1;power<=2;power++){
     const available=774.2*c**power,margin=available-demand;
     if(margin<result[power-1].margin)result[power-1]={power,margin,available,demand,floor,axis,pair:[i,i+1],s,c,from:x,to:y};
    }
   }
  }
 }
 return result;
};
const study=projectionStudy(span);
const midpoint=774.2*((span**2-10.25**2)/(span**2+10.25**2))**2-.09*142.75*hc*40/500;
assert(study[0].margin>0&&study[1].margin<midpoint);
assert(span===60?midpoint<0:study[1].margin>0);
const remainingTangent=min(...[4,6,8,10].flatMap(i=>[outerBody.primitives[i].start,outerBody.primitives[i].end].map(p=>min(abs(p[1]),abs(p[2])))))-edge;
assert(compact?remainingTangent>=22.2:remainingTangent<5);
const shoulder={span,halfFlat:edge-span,remainingTangent,minimumRadius:(span**2+10.25**2)/(4*10.25),
 nonCodeSensitivity:study,cos2AtThirdYMidpoint:midpoint};
const status={C38,dims38,shoulder,scope:'INDEPENDENT_TRIAL_ONLY',adopted:false,qualified:false,
 excluded:['DOMESTIC_PRODUCT_CERTIFICATE','OUTER_PLATE_CONTAINMENT','KDS_142054_4_3_2','JOINT_SHEAR',
 'ROOF_KTR','FABRICATION','SUPPORT_HX','SAME_HOOP_ROUTE_150','FIELD_TOLERANCE','INTEGRITY_AREA_DEMAND'],
 baseline:baseline.map(v=>v.summary),trial:trial.map(v=>v.summary),geometry,operating,
 detail:{minimumBarCover:400-core-db/2,parallelBarClear:110-db,ktRequired:ktr,areaPerSpacingPerBar:ktr/40,
  psiWithKtrZero:psi,ld,ldTop,developments,forcePerBar:fy*AB/1000,
  headBackFromHoop:360-core-products[0].length,pairArea:2*AB,maxNegativeDemand:12*AB,maxPositiveDemand:8*AB,
  maxEquivalentStem:sqrt(products[0].width**2-16*AB/PI),productAttachment:'OUTSIDE_CORE_BEARING_AT_CORE'}};
console.log(JSON.stringify(process.argv.includes('--details')?{status,bodyLimits,couplings,cases:trial[0].cases,
  surfaces:modified.map(a=>a.map(t=>t.primitives))}:status,null,2));
