// Supplemental D29 embedment and reinforcement sensitivity. Read C39 at fixed supports. No model changes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {foundation39,serviceFoundation39} from '../../src/design/rc39/foundation.js';
import {plate39,soil39} from '../../src/design/rc39/foundationField.js';
import {comparePlate39} from './rc39-foundation-ritz.mjs';
import {cage39,cageStations39} from '../../src/design/rc39/cage.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {baseSection,development} from '../../src/design/rc31/rc34BaseStrength.js';
const {abs,min,max,sqrt,ceil}=Math;
const [dir,flag,...extra]=process.argv.slice(2);
assert.ok(dir&&!extra.length&&(!flag||flag==='--plate'),'rc39-thick.mjs <book-dir> [--plate]');
const read=x=>readFileSync(join(dir,x+'.json'),'utf8');
const model=extractProductModel(read('test-book')),native=JSON.parse(read('native'));
const base=foundation39(model,native);
assert.equal(base.sourceHash,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
const near=(a,b)=>assert.ok(abs(a-b)<1e-6,[a,b].join(' != '));
// Compare against verified base ties, not the first elevated beam panel.
const cage=cage39(),embed=cageStations39().filter(p=>p.zone==='embed').map(p=>-p.z).reverse();
assert.deepEqual(embed,[45,185,325,430,535]);
assert.deepEqual(cage.embed,embed);
assert.equal(cage.embedDepth,705);
const piers=model.designDetails.foundations.map(f=>{
 near(f.columnDevelopmentAbove,.75);near(f.columnEmbedmentLength,.705);
 const n=model.nodes.find(n=>n.id===f.nodeId);
 return {id:n.id,x:n.x-2.3,y:n.y-3.4,bars:baseSection(model,f).bars};
});
const rows=studyCases(model,true).flatMap(({comboId,combo,offset})=>['direct','sway'].map(method=>{
 const key=comboId+'|'+Math.round(offset*100);
 const {supports}=native.cases[key][method];
 return {key,method,D:combo.factors.D,posts:piers.map(p=>({...p,F:supports[p.id]}))};
}));
assert.equal(rows.length,200);
const bar=(x,k,second=false)=>({x,k,d:[12.7,15.9,19.1][k],area:[126.7,198.6,286.5][k],second});
const columnLd=d=>.9*500*d/2.5/sqrt(40);
const lowerBound={ld29:columnLd(28.6),ld25:columnLd(25.4),
 minDepth:columnLd(28.6)+25,minHeight:columnLd(28.6)+50+75};
near(lowerBound.ld29,1250*base.geometry.columnLd);
const shifts=[[0,0],[1,1],[1,-1],[-1,1],[-1,-1]];
function mixed(axes,W){
 const p=[98.25,...Array.from({length:11},(_,i)=>388+69.5*i)];
 const a=axes.flatMap(x=>p.flatMap((w,i)=>[bar(x+w,i===0?0:1,i<5),bar(x-w,i===0?0:1,i<5)]));
 function fill(x,y){
  const n=ceil((y-x)/85);
  for(let i=1;i<n;i++)a.push(bar(x+i*(y-x)/n,1));
 }
 const end=W/2-210;
 a.push(bar(-end,1),bar(end,1));
 fill(-end,axes[0]-p.at(-1));fill(axes.at(-1)+p.at(-1),end);
 for(let k=1;k<axes.length;k++)fill(axes[k-1]+p.at(-1),axes[k]-p.at(-1));
 return a.sort((u,v)=>u.x-v.x);
}
const sum=(a,f)=>a.reduce((s,b)=>s+f(b),0);
const area=a=>sum(a,b=>b.area*(1+Number(b.second)));
function strip(lines,W){
 // Every 1m window under independent horizontal errors +/-5 and shift +/-10.
 // Count only bars guaranteed inside the window.
 let low=Infinity,high=0;
 for(const off of [-10,10]){
  const left=-W/2+off,right=W/2-1000+off;
  const events=[left,right,...lines.flatMap(({x})=>[x-5+1e-5,x+5-1000-1e-5,x+5-1e-5,x-5-1000+1e-5])];
  for(const s of events)if(s>=left&&s<=right){
   low=min(low,area(lines.filter(b=>b.x>=s+5&&b.x<=s+995)));
   high=max(high,area(lines.filter(b=>b.x>=s-5&&b.x<=s+1005)));
  }
 }
 return {low,high};
}
function config(g,H,mode){
 const mix=mode!=='same',six=mode==='six',h=H/1000;
 const enh=H===960;
 const levels=six?[45,169,293,417,541,665]:mix?[45,175,305,435,545]:embed;
 assert.equal(g.levels.length,embed.length);
 g.levels.forEach((v,i)=>near(1000*v,embed[i]));
 const tie=1000*g.tieDepth;
 near(tie,2*cage.diameter);
 const z=six?[[231,355,603,781],[107,479,727,835]]:mix?(enh?[[240,370,695,803],[110,610,749,857]]:[[240,370,675,783],[110,610,729,837]]):
 [[255,null,null,H-235],[115,null,null,H-155]];
 const e29=enh?850:840,e25=enh?760:750;
 const detail={H,mode,levels,z,e29,e25,
  tip29:e29-25-columnLd(28.6),tip25:e25-25-columnLd(25.4),cover29:H-e29-25,
  above29:750-columnLd(28.6),above25:750-columnLd(25.4),
  unbracedTail:e29+25-(levels.at(-1)-5),bottomCover:Infinity,hoopGap:Infinity,layerGap:Infinity,
  gap29:Infinity,gap25:Infinity,maxPitch:0,parallel:Infinity,
  minRequired:min(1800,2*H),unlimited:2*H,AsMin:Infinity,ld:[0,0],layers:[]};
 const diam=mix?15.9:19.1;
 detail.tieDifferences=levels.map((level,i)=>i<embed.length?level-embed[i]:null);
 detail.tiePitchUpper=max(...levels.slice(1).map((v,i)=>v-levels[i]+10));
 const zs=z.flat().filter(Boolean).sort((a,b)=>a-b);
 detail.bottomCover=min(H-zs.at(-1)-diam/2-13,detail.cover29,140-25-10);
 detail.layerGap=min(...zs.slice(1).map((x,i)=>x-zs[i]-diam-10));
 detail.hoopGap=min(...zs.flatMap(x=>levels.map(y=>abs(x-y)-(diam+tie)/2-10)));
 detail.hoop13=detail.hoopGap-8;
 detail.layer13=detail.layerGap-16;
 detail.oldHoopGap=min(...zs.flatMap(x=>embed.map(y=>abs(x-y)-(diam+tie)/2-10)));
 const layers=g.layers.map((G,i)=>{
  const W=(i?g.B:g.L)*1000;
  const axes=G.axes.map(x=>1000*x);
  const lines=mix?mixed(axes,W):G.lines.map(x=>bar(1000*x,2));
  const [top,s1,s2,bot]=z[i];
  const {low,high}=strip(lines,W);
  const extra=mix?low/2:0;
  const primary=low-extra;
  const lowTop=H-top-13-(s1-top)*extra/low;
  const lowBot=bot-13-(bot-s2)*extra/low;
  const lowD=min(lowTop,lowBot)/1000;
  const As=low*1e-6;
  const strength=.85*As*400000*(lowD-As*400/(2*.85*40));
  const pitch=lines.slice(1).map((b,n)=>b.x-lines[n].x);
  detail.maxPitch=max(detail.maxPitch,...pitch.map(v=>v+10));
  detail.AsMin=min(detail.AsMin,low);
  for(const [j,b]of lines.entries()){
   const c=min(pitch[j]??Infinity,pitch[j-1]??Infinity)-10;
   const meta={diameter:[.0127,.0159,.0191][b.k],area:b.area*1e-6,designation:['D13','D16','D19'][b.k]};
   for(const top of [0,1])detail.ld[top]=max(detail.ld[top],1000*development(meta,40,c/2000,!!top));
   if(j)detail.parallel=min(detail.parallel,pitch[j-1]-10-(b.d+lines[j-1].d)/2);
   for(const p of piers)for(const r of p.bars){
    const key=r.diameter>.027?'gap29':'gap25';
    const delta=abs(b.x-1000*(i?p.x+r.x:p.y+r.y))-10-(b.d+1000*r.diameter)/2;
    detail[key]=min(delta,detail[key]);
   }
  }
  const count=lines.length+lines.filter(b=>b.second).length;
  const cast=H-(mix?s2:bot)+13;
  assert.ok(H-(mix?s1:top)-13>300);
  if(cast>300){assert.ok(cast-26>300);detail.ld[0]=detail.ld[1]}
  const worstA=area(lines);
  const steelT=2*((i?g.L:g.B)-.28)*worstA*.00000785;
  // Bound counts on the largest strip, denominator on the smallest.
  const maxD=max(...z.map(v=>v[3]))+13;
  const minD=min(...z.map(v=>mix?(v[2]+v[3])/2:v[3]))-13;
  const width=900+maxD+2*H;
  const stripRho=max(...axes.map(x=>area(lines.filter(b=>abs(x-b.x)<=width/2+5))))/((900+minD+2*H)*lowBot);
  detail.layers.push({axis:G.axis,count,low,high,primary,lowTop,lowBot,cut:lowD,strength,cast,steelT,stripRho});
  return {As,lowD,strength};
 });
 const boundBot=(detail.layers[0].lowBot+detail.layers[1].lowBot)/2;
 const maxBot=(z[0][3]+z[1][3])/2+13;
 detail.punchD=[boundBot,maxBot];
 detail.overlap=900+maxBot+2*H-3400;
 detail.criticalClearance=3400-900-maxBot;
 detail.steelT=sum(detail.layers,a=>a.steelT);
 detail.concrete=g.B*g.L*h;
 const over=min(g.B*500-2300,g.L*500-3400)-10;
 detail.extensions=[max(z[0][3],z[1][3]),H-min(z[0][0],z[1][0])].map((d,i)=>{
  const required=H+detail.ld[i],available=over-140-25-(900+d+13)/2;
  return {required,available,margin:available-required,margin50:available-25-required};
 });
 const cutDepth=min(...layers.map(p=>p.lowD));
 return {geometry:{...g,h,layers,cutDepth,grossMcr:.63*sqrt(40)*h*h*1000/6},detail};
}
function run(alternative){
 const {geometry:g,detail:t}=alternative;
 const [lo,hi]=t.punchD.map(v=>v/1000),b=.9+lo,big=.9+hi;
 const ks=max(.75,min(1.1,(.3/hi)**.25)),kb=min(1.25,2*sqrt(lo/b)),ft=.2*sqrt(40),r=.005/40,cu=25*sqrt(r)-300*r;
 const limit=750*min(ks*kb*sqrt(ft*(ft+2*40/3))*cu,.58*40*cu,.63*sqrt(40),.25*40);
 const shear=750*sqrt(40)/6*g.cutDepth;
 const tally={min:Infinity,max:-Infinity,partial:0,friction:0,overturn:0,flexure:0,oneWay:0,strip:0,punching:0,
              punchDirect:0,forceResidual:0,freeResidual:0,states:0,checkedPiers:0,concreteBearing:0};
 for(const {posts,D} of rows)for(const [a,c]of shifts){
  const z=soil39(g,posts.map(p=>({...p,x:p.x+a/100,y:p.y+c/100})),D);
  const f=plate39(g,z);
  tally.states++;
  if(z.low<=0)tally.partial++;
  tally.min=min(tally.min,z.low);tally.max=max(tally.max,z.high);
  tally.friction=max(tally.friction,z.friction??Infinity);
  tally.overturn=max(tally.overturn,z.overturn);
  tally.forceResidual=max(tally.forceResidual,z.balance);
  tally.freeResidual=max(tally.freeResidual,f.closure);
  tally.flexure=max(tally.flexure,f.mx/g.layers[0].strength,f.my/g.layers[1].strength);
  tally.oneWay=max(tally.oneWay,f.one/shear);tally.strip=max(tally.strip,f.strip/shear);
  for(const {m,n,w} of z.patches){
   const V=w+z.netAbs*big*big,M=abs(m)+abs(n)+z.netAbs*big**3/2;
   tally.punchDirect=max(tally.punchDirect,V/(4*b*lo*limit));
   tally.punching=max(tally.punching,(V+3*M/b)/(4*b*lo*limit));
   tally.concreteBearing=max(tally.concreteBearing,w/(.65*.85*40000*.9**2));
   tally.checkedPiers++;
  }
 }
 assert.equal(tally.states,1000);assert.equal(tally.checkedPiers,6000);
 assert.ok(tally.forceResidual<1e-7&&tally.freeResidual<1e-7);
 alternative.demand=tally;
}
function small(alt){
 return {detail:alt.detail,demand:alt.demand};
}
const reference=[base,base.square].map(item=>{
 const g=item.geometry,t={geometry:g,detail:{punchD:[1000*g.lower-13,1000*g.lower+13]}};
 run(t);
 for(const [k,v]of Object.entries({max:item.loads.maxGrossKPa,min:item.loads.minGrossKPa,oneWay:item.checks.oneWay,
  strip:item.checks.stripShear,punching:item.checks.punching,flexure:max(item.checks.flexureX,item.checks.flexureY)}))near(t.demand[k],v);
 return {B:g.B,L:g.L,h:g.h,concrete:g.concreteM3,steelT:g.matLength*.0002865*7.85,demand:t.demand,
  ldLower:g.bottom.required*1000,ldUpper:g.top.required*1000,postBearing:item.checks.postBearing,postSteel:item.checks.postSteel};
});
const output={reference,source:base.sourceHash,lowerBound,status:'REVIEW_REQUIRED',adopted:false,groundVerified:false,designTransferAllowed:false,fabricationApproved:false,sourceRowsReclassified:0,tests:[]};
for(const [H,mode] of [[940,'same'],[940,'mixed'],[960,'mixed'],[940,'six'],[960,'six']]){
 const rect=config(base.geometry,H,mode),square=config(base.square.geometry,H,mode);
 run(rect);run(square);
 const trial={sourceHash:base.sourceHash,...rect,square};
 const service=serviceFoundation39(model,trial);
 for(const [a,key] of [[rect,'rectangle'],[square,'square']]){
  a.demand.maxServiceKPa=max(...service[key].map(p=>p.maxGrossKPa));
  a.demand.maxServiceSteel=max(...service[key].map(p=>p.steelMPa));
  a.demand.maxServiceMcr=max(...service[key].map(p=>p.grossRatio));
 }
 const result={H,mode,rect:small(rect),square:small(square)};
 if(flag==='--plate'&&mode==='six'){
  const compare=comparePlate39(model,native,trial);
  for(const v of Object.values(compare)){
   assert.deepEqual(v.gross.map(t=>t.n),[44,52,60]);
   for(const t of [...v.gross,v.reduced])
    assert.ok(t.states===200&&t.peak>0&&t.peak<1&&t.work<1e-6&&t.residual<1e-8);
  }
  result.plate=Object.fromEntries(Object.entries(compare).map(([k,v])=>[k,{gross:v.gross.map(a=>a.peak),
    reduced:v.reduced.peak,lastChange:v.lastChange,states:v.reduced.states,work:v.reduced.work}]));
 }
 for(const {detail:t,demand:d}of [rect,square]){
  t.status='UNVERIFIED_NO_TRANSFER';
  t.closureIssues=['upper column continuity','unbraced end and tie fastening','splitting strip overlap','measured gaps','soil data','compatibility','effective width'];
  assert.ok(t.above29<0&&t.overlap>0&&t.criticalClearance>0);
  if(mode==='same'){
   assert.ok(t.gap25<80/3&&t.gap29<28.6&&t.maxPitch>300&&t.extensions[1].margin<0&&t.AsMin<t.minRequired);
   near(t.AsMin,1432.5);near(t.extensions[1].margin,-125.070822631);
  }
  if(mode==='six'){
   assert.ok(t.gap25>=80/3&&t.gap29>=28.6&&t.AsMin>=t.unlimited&&t.maxPitch<=300);
   assert.ok(t.bottomCover>=75&&t.tip29>=0&&t.tip25>=0&&t.extensions.every(e=>e.margin>=0));
   assert.deepEqual(t.tieDifferences,[0,-16,-32,-13,6,null]);
   near(t.oldHoopGap,-3.85);near(t.hoopGap,28.15);near(t.tiePitchUpper,134);
   near(t.AsMin,1986);near(t.extensions[0].required,H+503.052281472);
   near(t.extensions[1].margin50,H===940?33.947718528:3.947718528);
   assert.ok(t.unbracedTail>t.tiePitchUpper&&t.layer13<80/3&&t.hoop13<80/3);
   assert.ok(t.hoopGap>=80/3&&t.layerGap>=80/3&&d.partial===0&&d.min>0);
   assert.ok(t.layers.every(a=>a.stripRho<.005));
   assert.ok(max(d.oneWay,d.strip,d.flexure,d.punching)<1);
  }
 }
 output.tests.push(result);
}
console.log(JSON.stringify(output,null,2));
