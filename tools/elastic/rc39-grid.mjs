// Synthetic C39 only. Horizontal mat alternatives, in mm. No design writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {baseSection,development} from '../../src/design/rc31/rc34BaseStrength.js';
import {checkFoundation39} from './rc39-foundation-check.mjs';

const {abs,min,max,sqrt}=Math,near=(a,b)=>assert.ok(abs(a-b)<1e-7,a+' != '+b);
const old=[96,388,460.5,533,605.5],free4=[96.4,388.2,459.7,531.2,602.7];
const moved=[94,390,459.5,529,598.5],gap=80/3;
const diff=x=>x.slice(1).map((v,i)=>v-x[i]);
const signs=[-1,1];

// Locate the four adjacent pairs on each side by coordinate. Identify them
// independently by pitch and remove just one bound in each counterexample.
function proveGages(x,axes){
 const pitch=diff(x),wide=pitch.map(q=>abs(q-296)<1e-6);
 const tight=pitch.map(q=>abs(q-69.5)<1e-6),seen=new Set();
 let high=0,low=0;
 for(const face of [0,1])for(const a of axes)for(const side of signs){
  const ids=moved.map(p=>x.findIndex(v=>abs(v-a-side*p)<1e-6));
  assert.ok(ids.every(i=>i>=0)&&diff(ids).every(s=>s===side));
  for(let k=0;k<4;k++){
   const j=min(ids[k],ids[k+1]);
   const id=face*x.length+j;
   assert.ok(!seen.has(id)&&(k?tight[j]:wide[j]));seen.add(id);
   if(k)low++;else high++;
   // +/-1.5 reaches the gate, +/-5 crosses it. Reverse +/-5 to reach
   // the other endpoint. All four intervals share real bar coordinates.
   for(const d of [1.5,5,-5]){
    const lines=[x.slice(),x.slice()],y=lines[face];
    ids.forEach((i,r)=>y[i]+=side*(k?-1:1)*(r<=k?-d:d));
    const s=diff(y);
    near(s[j],k?69.5-2*d:296+2*d);
    const fail=s.flatMap((q,i)=>wide[i]?q>299?[i]:[]:tight[i]&&q<66.5?[i]:[]);
    assert.deepEqual(fail,d===5?[j]:[]);
    const other=[...s.filter((v,i)=>i!==j),...diff(lines[1-face])];
    assert.ok(min(...other)>=66.5&&max(...other)<=299);
   }
  }
 }
 assert.equal(seen.size,2*(wide.filter(Boolean).length+tight.filter(Boolean).length));
 return {upper:high,lower:low,witnesses:3*seen.size, // both faces
  minPitch:min(...pitch.map((q,i)=>tight[i]?66.5:q-10)),
  maxPitch:max(...pitch.map((q,i)=>wide[i]?299:q+10))};
}

function layer(row,width,p,e,gaged,posts){
 const {axis}=row,key=axis==='X'?'y':'x',axes=row.axes.map(v=>1000*v);
 let changes=0;
 const x=row.lines.map(v=>{
  const y=v*1000;
  for(const a of axes)for(const s of signs){
   const k=old.findIndex(q=>abs(y-a-s*q)<1e-6);
   if(k>=0){changes+=Number(old[k]!==p[k]);return a+s*p[k]}
  }
  return y;
 });
 assert.ok(min(...diff(x))>0&&x.length===row.count);
 // Sixth successor and end windows, even without the extra gages.
 const window=max(x[5]+width/2+e+10,width/2-x.at(-6)+e+10,
  ...x.slice(6).map((v,i)=>v-x[i]+2*e));
 let count=Infinity;
 for(const shift of [-10,10]){
  const lo=-width/2-shift,hi=width/2-1000-shift;
  for(const start of [lo,hi,...x.map(v=>v-e+1e-5)])if(lo<=start&&start<=hi)
   count=min(count,x.filter(v=>v>=start+e&&v<=start+1000-e).length);
 }
 assert.equal(window<=1000,count>=6);
 const clear={D25:Infinity,D29:Infinity};
 for(const post of posts)for(const b of post.bars)for(const v of x){
  const q=abs(v-post[key]-1000*b[key])-e-5-(19.1+1000*b.diameter)/2;
  clear[b.designation]=min(clear[b.designation],q);
 }
 const g=gaged?proveGages(x,axes):{minPitch:min(...diff(x))-2*e,maxPitch:max(...diff(x))+2*e};
 const As=min(x.length*286500/width,count*286.5),lowD=min(840-1000*row.top,1000*row.bottom)-13;
 const a=As*400/(.85*40*1000),strength=.85*As*400*(lowD-a/2)/1e6;
 const w=900+645+2*840;
 const n=max(...axes.map(t=>x.filter(v=>abs(v-t)<=(w+13)/2+e).length));
 const rho=n*286.5/((w-13)*(row.bottom*1000-13));
 if(gaged){
  near(As,row.As*1e6);near(lowD,row.lowD*1000);near(strength,row.strength);
  near(width/2-x.at(-1),210);near(x[0]+width/2,210);
 }
 return {axis,lines:x.length,changed:2*changes,...g,...clear,window,count,As,lowD,strength,rho};
}

export function gridAudit39(model,native){
 // Retain the full source, load, resistance, contact and verification checks.
 const base=checkFoundation39(model,native),{geometry:g}=base;
 assert.equal(base.sourceHash,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
 near(g.B,9.7);near(g.L,11.9);near(g.h,.84);near(g.bar.diameter,.0191);
 near(g.placement.group,.010);near(g.placement.column,.005);near(g.placement.depth,.013);
 near(g.placement.end,.050);near(g.endCover,.140);near(g.minCover,.080);
 const posts=model.designDetails.foundations.map(f=>{
  const n=model.nodes.find(q=>q.id===f.nodeId);
  return {x:n.x*1000-2300,y:n.y*1000-3400,bars:baseSection(model,f).bars};
 });
 for(const k of ['x','y']){
  const marks=new Set(posts.flatMap(r=>r.bars.map(b=>Math.round(abs(b[k])*10000)/10)));
  assert.deepEqual([...marks].sort((a,b)=>a-b),[0,154.5,249,326.6]);
 }
 const evaluate=(p,e,gaged=false)=>{
  const cuts=g.layers.map(r=>layer(r,1000*(r.axis==='X'?g.L:g.B),p,e,gaged,posts));
  const low=k=>min(...cuts.map(r=>r[k])),high=k=>max(...cuts.map(r=>r[k]));
  const pitch=low('minPitch'),pitchMax=high('maxPitch');
  const extension=(top,d,deep)=>{
   const ld=1000*development(g.bar,40,pitch/2000,top);
   const available=2550-10-140-50-(900+d+13)/2;
   const margin=available-840-ld,deepest=margin-(deep-d)/2;
   return {ld,available,margin,deepest,deepest25:deepest+25};
  };
  const bottom=extension(false,645,685),top=extension(true,655,725);
  const ratios={slab:pitchMax/300,mat:pitchMax/450,window:high('window')/1000,
   area:1680/low('As'),D25:gap/low('D25'),D29:28.6/low('D29'),parallel:gap/(pitch-19.1),
   bottomDeep:bottom.ld/(1551-840),topDeep:top.ld/(1531-840)};
  return {mm:[...p,720],absolute:e,gaged,cuts,pitch,pitchMax,window:high('window'),
   D25:low('D25'),D29:low('D29'),As:low('As'),bottom,top,
   over:Object.keys(ratios).filter(k=>ratios[k]>1)};
 };
 const reference=evaluate(old,3),old5=evaluate(old,5),independent4=evaluate(free4,4);
 const independent5=evaluate(moved,5),conditional5=evaluate(moved,5,true);
 for(const r of [reference,independent4,conditional5])assert.deepEqual(r.over,[]);
 assert.equal(old5.As,1432.5);near(old5.window,1003.5);
 assert.deepEqual(independent5.over,['slab','topDeep']);
 near(independent5.pitchMax,306);near(independent5.pitch,59.5);
 assert.ok(independent5.top.deepest25<0&&independent5.bottom.deepest>0);
 near(independent4.pitchMax,299.8);near(independent4.D29,28.75);
 const r=conditional5;
 near(r.window,998.5);near(r.D25,28.25);near(r.D29,29.55);near(r.As,1719);
 near(r.pitch,66.5);near(r.pitchMax,299);
 near(r.bottom.deepest,g.bottom.deepestMargin*1000);
 near(r.top.deepest,g.top.deepestMargin*1000);
 assert.deepEqual(r.cuts.map(c=>[c.axis,c.upper,c.lower,c.changed,c.witnesses]),[['X',12,36,60,144],['Y',8,24,40,96]]);
 near(max(...r.cuts.map(c=>c.rho)),g.rhoBound);
 assert.ok(g.rhoBound<.005&&g.placement.clear13<g.clearance);
 // At +/-5 each, no D19 fits between these adjacent column projections.
 const a=(19.1+25.4)/2+gap+5,b=(19.1+28.6)/2+28.6+5;
 assert.ok(249-154.5<2*(a+5)&&326.6-249<a+b+10);
 const inner5=154.5-a-5,outer5=326.6+b+5;
 const unavoidable=outer5-inner5+10,independentLimit=5-(unavoidable-300)/4;
 near(unavoidable,303.466666667);near(independentLimit,4.133333333);
 const upperMinimum=2*.9*19.1**2*400*.8*1.3/(sqrt(40)*(1531-840));
 return {source:base.sourceHash,status:'REVIEW_REQUIRED',adopted:false,appliedToModel:false,
  designTransferAllowed:false,fabricationApproved:false,groundVerified:false,sourceRowsReclassified:0,
  scope:'FIXED_FRAME_STRAIGHT_MAT_GAGES_ONLY',open:base.open,reference,old5,independent4,independent5,
  conditional5,limits:{inner5,outer5,unavoidable,independentLimit,upperMinimum},
  unchanged:{states:base.loads.states,placements:base.loads.placements,
   ratios:Object.fromEntries(['oneWay','stripShear','flexureX','flexureY','punching'].map(k=>[k,base.checks[k]]))}};
}

if(import.meta.main){
 const [dir,...rest]=process.argv.slice(2);
 assert.ok(dir&&!rest.length,'rc39-grid.mjs <C39 ledger directory>');
 const read=name=>readFileSync(join(dir,name+'.json'),'utf8');
 const result=gridAudit39(extractProductModel(read('test-book')),JSON.parse(read('native')));
 console.log(JSON.stringify(result,(_,v)=>typeof v==='number'?Math.round(v*1e9)/1e9:v,2));
}
