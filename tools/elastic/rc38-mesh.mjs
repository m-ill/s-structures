// C38 direct elastic mesh study. No reinterpretation or deletion of
// RC35/RC37 warnings. Run from the repository root.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const rc=name=>import(pathToFileURL(resolve('src/design/rc31/'+name+'.js')));
const {trial38,C38}=await rc('rc38Model');
const {trial37,J37}=await rc('rc37Model');
const {frameHash}=await rc('analysis');
const {studyFrame,studyCases,RC35_FRAMES}=await rc('rc35Models');
const {frame35,solve35,columnMoments,factor35,rest}=await rc('rc35Frame');
const {physicalEnds}=await rc('rc35Stories');
const {scan35}=await rc('rc35Intervals');
const {role37,moment37,blocked37}=await rc('rc37Scope');

const {min,max,abs}=Math,eq=assert.deepStrictEqual;
const near=(a,b,t=1e-8)=>assert(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<t,a+' vs '+b);
const sum=(a,f)=>a.reduce((s,v)=>s+f(v),0);
const tests=[['MIN-EX-N','C111'],['MIN-EX-P','C101']];
const tag=(c,id)=>[c.comboId,c.offset,id].join('|');
const flags={...blocked37,waiverApplied:false,bracingVerified:false,groundVerified:false};

function scaledFrame(model,alpha){
 const f=frame35(model);
 if(alpha===1)return f;
 assert(Number.isFinite(alpha)&&alpha>0);
 for(const e of f.elements){
  e.properties.E*=alpha;e.properties.G*=alpha;
  for(const row of e.kb)for(let j=0;j<row.length;j++)row[j]*=alpha;
 }
 for(const row of f.K)for(let j=0;j<row.length;j++)row[j]*=alpha;
 return {...f,free:factor35(f.K),locked:factor35(f.K,rest)};
}

// Locate first-order zeroes independently of the scanner. Split the
// quadratic at its stationary point and bisect on each monotone piece.
function roots(L,p,w){
 const [a,b]=p;
 if(!w&&max(abs(a),abs(b))<=1e-9)return [];
 const at=x=>a+(b-a)*x/L+w*x*(L-x)/2;
 const turn=w?L/2+(b-a)/(w*L):-1,parts=turn>0&&turn<L?[0,turn,L]:[0,L];
 const out=[];
 for(let i=1;i<parts.length;i++){
  let lo=parts[i-1],hi=parts[i];
  if(at(lo)*at(hi)>=0)continue;
  const rising=at(hi)>at(lo);
  for(let j=0;j<65;j++){
   const x=(lo+hi)/2;
   if((at(x)>0)===rising)hi=x;else lo=x;
  }
  const x=(lo+hi)/2;
  near(at(x),0);
  out.push({x,branch:rising?'up':'down'});
 }
 return out;
}
const slope=(v,L,w)=>max(...v.slice(1).map((b,j)=>abs(b-v[j])))*(v.length-1)/L+w*L/2;
function location(e,a){
 const id=e.m.id,axis='Mz',ends=r=>physicalEnds(r.end.get(id),axis);
 const first=ends(a.first),second=ends(a.direct),lateral=ends(a.horizontal),gravity=first.map((x,i)=>x-lateral[i]);
 const mesh=columnMoments(e,a.direct)[axis],zones=scan35(e.L,first,mesh).zones;
 const root=e.L*first[0]/(first[0]-first[1]);
 const maxAtNodes=max(...mesh.map((v,i)=>abs(v/(first[0]+(first[1]-first[0])*i/(mesh.length-1)))));
 return {id,first,second,lateral,gravity,root,zones,
  noInternalZero:root<0||root>e.L,nodeBound:zones.length?null:maxAtNodes};
}

function run(model,n,alpha=1){
 const f=scaledFrame(model,alpha),cases=studyCases(model,true);
 const roles=new Map(role37(model).map(r=>[r.member,r.faces]));
 eq(cases.length,100);
 const names=new Set(),pairs=new Set(),axes=new Set(),zones=new Map(),clear=new Set(),resolved=[];
 let endOver=0,faceOver=0,maxResidual=0;
 const base=new Set(model.loadCombinations.filter(t=>t.type==='strength').map(t=>t.id));
 for(const [i,c]of cases.entries()){
  const a=solve35(f,c,n);
  maxResidual=max(maxResidual,a.direct.axialResidual);
  eq(i<18,!c.offset&&base.has(c.comboId));
  for(const e of f.elements){
   const id=e.m.id,L=e.L,key=tag(c,id),[lo,upper]=roles.get(id),hi=L-upper;
   assert(!names.has(key));names.add(key);
   const path=e.col?columnMoments(e,a.direct):null;
   for(const axis of ['My','Mz']){
    const first=physicalEnds(a.first.end.get(id),axis);
    const total=path?.[axis]??physicalEnds(a.direct.end.get(id),axis);
    const w=!e.col&&axis==='Mz'?a.loads.udl.get(id):0;
    const row={length:L,fields:{[axis]:{first,total,w}}};
    const hit=scan35(L,first,total,w);
    endOver+=hit.ends.filter(Boolean).length;
    faceOver+=Number(moment37(row,axis,lo).exceeds)+Number(moment37(row,axis,hi).exceeds);
    if(!hit.zones.length)continue;
    const field=key+'|'+axis,roots1=roots(L,first,w);
    pairs.add(key);axes.add(field);
    for(const z of hit.zones){
     const matches=roots1.filter(t=>t.x>z.start&&t.x<z.end);
     // This identity is specific to the fixed direct examples and mesh
     // variants. An unknown non-root exceedance would fail this regression.
     eq(matches.length,1,field+' must have exactly one interior zero in each interval');
     const [{x:root,branch}]=matches,name=field+'|'+branch;
     assert(z.zero&&!zones.has(name));
     const inClear=min(z.end,hi)>max(z.start,lo);
     if(inClear)clear.add(key);
     const t=moment37(row,axis,root);
     assert(t.exceeds);near(t.one,0);
     zones.set(name,{name,key,field,axis,root,branch,row,lo,hi,inClear,
      a:slope(first,L,w),b:slope(total,L,w),atRoot:t.two,...z});
    }
   }
   if(!c.offset&&tests.some(([combo,m])=>combo===c.comboId&&m===id))
    resolved.push({combo:c.comboId,lo,hi,...location(e,a)});
  }
 }
 eq(resolved.length,2);eq(names.size,39*cases.length);
 assert(maxResidual<1e-8);
 return {n,alpha,names,pairs,axes,zones,clear,endOver,faceOver,resolved,maxResidual};
}

// Lipschitz bounds hold on the entire member, including mesh joints. At x,
// g=|M2|-1.4|M1|-tol and h=|M1|-tol must both stay positive. The
// returned radius is strictly inside the intersection and away from M1=0.
function proof(rows){
 const lo=max(...rows.map(r=>r.start)),hi=min(...rows.map(r=>r.end));
 if(!(lo<hi))return null;
 const cuts=[lo,...rows.map(r=>r.root).filter(x=>x>lo&&x<hi),hi].sort((x,y)=>x-y);
 let best=null;
 for(let i=1;i<cuts.length;i++){
  if(cuts[i]===cuts[i-1])continue;
  const x=(cuts[i]+cuts[i-1])/2;
  let d=min(x-lo,hi-x),gMin=Infinity,hMin=Infinity;
  for(const r of rows){
   const q=moment37(r.row,r.axis,x),tolSlope=1e-9*max(r.a,r.b);
   const g=q.extra-q.tolerance,h=abs(q.one)-q.tolerance;
   if(!(g>0&&h>0)){d=0;break;}
   d=min(d,g/(r.b+1.4*r.a+tolSlope),h/(r.a+tolSlope));
   gMin=min(gMin,g);hMin=min(hMin,h);
  }
  const radius=d/2;
  if(radius>0&&x-radius<x&&x+radius>x&&(!best||radius>best.radius))
   best={name:rows[0].name,lo,hi,x,radius,gMin,hMin};
 }
 if(!best)return {lo,hi,radius:0};
 for(const r of rows)for(const x of [best.x-best.radius,best.x,best.x+best.radius]){
  const q=moment37(r.row,r.axis,x);
  assert(x>lo&&x<hi&&q.exceeds&&abs(q.one)>q.tolerance);
 }
 return best;
}
const difference=(a,b)=>[...a.keys()].filter(k=>!b.has(k));
function movement(a,b,list=false){
 const removed=difference(a,b),added=difference(b,a);
 const result={from:a.size,to:b.size,retained:a.size-removed.length,removed:removed.length,added:added.length};
 if(list)Object.assign(result,{removedKeys:removed,addedKeys:added});
 return result;
}
function subset(v,accept){
 const zones=new Map([...v.zones].filter(([,r])=>accept(r.key)));
 const set=kind=>new Set([...v[kind]].filter(accept));
 return {zones,pairs:set('pairs'),clear:set('clear'),names:set('names'),
  axes:new Set([...zones.values()].map(z=>z.field))};
}
function stats(v){
 const rows=[...v.zones.values()];
 return {pairs:v.pairs.size,axes:v.axes.size,zones:rows.length,clear:v.clear.size,
  width:sum(rows,t=>t.end-t.start),peak:max(...rows.map(t=>t.amount))};
}
function strip(z){
 return {name:z.name,start:z.start,end:z.end,root:z.root,atRoot:z.atRoot,inClear:z.inClear};
}
function contrast(a,b,same=false){
 eq(a.names,b.names);
 const retained=[...a.zones.keys()].filter(k=>b.zones.has(k));
 const common=new Set(),rootShift=[],boundShift=[],peakShift=[];
 const byField=new Map();
 for(const y of b.zones.values()){
  if(!byField.has(y.field))byField.set(y.field,[]);
  byField.get(y.field).push(y);
 }
 let overlapping=0,finite=0,oldRootStillOver=0,newRootPreviouslyOver=0,sharedWidth=0,deltaAtRoot=0,example=null,crossBranch=0;
 for(const x of a.zones.values())for(const y of byField.get(x.field)??[]){
  if(max(x.start,y.start)>=min(x.end,y.end))continue;
  if(x.branch!==y.branch)crossBranch++;
  if(x.root>y.start&&x.root<y.end&&moment37(y.row,y.axis,x.root).exceeds)oldRootStillOver++;
  if(y.root>x.start&&y.root<x.end&&moment37(x.row,x.axis,y.root).exceeds)newRootPreviouslyOver++;
  const p=proof([x,y]);
  overlapping++;sharedWidth+=p.hi-p.lo;
  if(p.radius>0){finite++;common.add(x.key);}
 }
 for(const id of retained){
  const x=a.zones.get(id),y=b.zones.get(id);
  rootShift.push(abs(x.root-y.root));
  boundShift.push(max(abs(x.start-y.start),abs(x.end-y.end)));
  peakShift.push(abs(x.amount-y.amount));
  deltaAtRoot=max(deltaAtRoot,abs(x.atRoot-y.atRoot));
  if((x.end<=y.start||y.end<=x.start)&&(!example||abs(x.root-y.root)>example.shift))
   example={shift:abs(x.root-y.root),before:strip(x),after:strip(y)};
 }
 const pairs=movement(a.pairs,b.pairs,true),intervals=movement(a.zones,b.zones);
 eq(intervals.retained,retained.length);
 if(same){
  eq(a.pairs,b.pairs);eq(a.axes,b.axes);eq(a.clear,b.clear);
  eq(new Set(a.zones.keys()),new Set(b.zones.keys()));
  eq(finite,a.zones.size);eq(common.size,a.pairs.size);eq(crossBranch,0);
 }
 return {pairs,axes:movement(a.axes,b.axes),clear:movement(a.clear,b.clear),
  intervals,oldRootStillOver,newRootPreviouslyOver,overlapping,finite,crossBranch,sharedWidth,
  disjointBranches:retained.length-overlapping+crossBranch,
  finitePairs:common.size,retainedWithoutSharedStation:pairs.retained-common.size,
  maxRootShift:max(...rootShift),maxBoundaryShift:max(...boundShift),maxPeakShift:max(...peakShift),
  deltaAtRoot,disjointExample:example};
}
// Also used by RC39 on a separately authenticated Book.
export {run as directStudy,commonProof,stats as meshStats,subset as meshSubset};
function commonProof(runs,ledger){
 const base=runs[0],keys=new Set(),clear=new Set();
 let sumShared=0,sumWidth=0,smallest=null,minShared=Infinity,smallestAmount=Infinity;
 const table=[];
 for(const [id,r]of base.zones){
  const zs=runs.map(v=>v.zones.get(id));
  assert(zs.every(z=>z&&z.key===r.key&&z.field===r.field));
  const v=proof(zs);
  assert(v&&v.radius>0,id);
  const commonLo=max(v.lo,r.lo),commonHi=min(v.hi,r.hi);
  if(commonLo<commonHi){
   const interior=proof(zs.map(z=>({...z,start:commonLo,end:commonHi})));
   if(interior?.radius>0)clear.add(r.key);
  }
  keys.add(r.key);sumShared+=v.hi-v.lo;sumWidth+=2*v.radius;
  minShared=min(minShared,v.hi-v.lo);smallestAmount=min(smallestAmount,v.gMin);
  if(!smallest||v.radius<smallest.radius)smallest=v;
  if(ledger){
   const q=moment37(r.row,r.axis,v.x);
   table.push({...v,first:q.one,second:q.two,referenceColumnDivisions:runs[0].n});
  }
 }
 eq(keys,base.pairs);
 return {runs:runs.length,pairs:keys.size,clear:clear.size,intervals:base.zones.size,sumShared,minShared,
  sumCertified:sumWidth,minCertified:2*smallest.radius,smallestAmount,smallest,...(ledger?{table}:{})};
}

// Keep the actual runs untouched. These two load swaps are diagnostics
// for the change in sign, never design cases or replacements for either book.
function crossed(frameModel,actionModel){
 const f=frame35(frameModel),cases=studyCases(actionModel,true);
 return tests.map(([combo,id])=>{
  const c=cases.find(t=>t.comboId===combo&&!t.offset);
  return {combo,...location(f.slots.get(id),solve35(f,c,8))};
 });
}

export function inspectMesh38(model=trial38(),{allScales=false,ledger=false}={}){
 const source=frameHash(model),original=studyFrame('R35'),previous=trial37();
 eq(source,C38,'C38 model required');eq(frameHash(original),RC35_FRAMES.R35);eq(frameHash(previous),J37);
 const signature=m=>({
  nodes:m.nodes.map(t=>[t.id,t.x,t.y,t.z,t.support]),
  members:m.members.map(t=>[t.id,t.n1,t.n2,t.localAxis,t.releases]),
  actions:m.loadCombinations.map(t=>[t.id,t.type,t.factors])
 });
 eq(signature(model),signature(previous));eq(signature(model),signature(original));
 const basis=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 const isBasic=key=>{const [id,offset]=key.split('|');return offset==='0'&&basis.has(id);};
 const basic=v=>subset(v,isBasic);
 const r=run(original,8),j=run(previous,8),a=run(model,4),b=run(model,8),d=run(model,16);
 const list=[['R35',r],['J37',j],['C38',a],['C38',b],['C38',d]];
 const summary=list.map(([name,t])=>({name,n:t.n,basic:stats(basic(t)),all:stats(t),
  endOver:t.endOver,faceOver:t.faceOver,maxResidual:t.maxResidual}));
 const compare=(x,y,same=false)=>({basic:contrast(basic(x),basic(y),same),all:contrast(x,y,same)});
 const delta={r35:compare(r,b),j37:compare(j,b),n4to8:compare(a,b,true),n8to16:compare(b,d,true)};
 const cases={r35:r.resolved,j37:j.resolved,c38:b.resolved,
  priorFrameNewLoads:crossed(previous,model),newFramePriorLoads:crossed(model,previous)};
 const runs=[a,b,d],scales=[];
 for(const alpha of [2,4,8,16,32])for(const n of allScales?[4,8,16]:[8]){
  const t=run(model,n,alpha);
  const g=contrast(b,t,true);
  runs.push(t);scales.push({alpha,n,...stats(t),maxRootShift:g.maxRootShift});
 }
 const meshCommon={basic:commonProof(runs.slice(0,3).map(basic),false),
  all:commonProof(runs.slice(0,3),false)};
 const scaledCommon={basic:commonProof(runs.map(basic),false),all:commonProof(runs,ledger)};
 eq(frameHash(model),source);eq(frameHash(previous),J37);eq(frameHash(original),RC35_FRAMES.R35);
 return {source,reference:J37,original:RC35_FRAMES.R35,...flags,summary,delta,cases,
  scales,meshCommon,scaledCommon};
}

function verify(r){
 eq(r.source,C38);eq(r.reference,J37);eq(r.original,RC35_FRAMES.R35);
 for(const [k,v]of Object.entries(flags))eq(r[k],v);
 for(const [i,s]of r.summary.entries()){
  const row=v=>[v.pairs,v.axes,v.zones,v.clear];
  eq(row(s.basic),i<2?[692,928,1184,690]:[690,882,1134,690]);
  eq(row(s.all),i<2?[3868,5176,6574,3846]:[3842,4898,6296,3838]);
  eq([s.n,s.endOver,s.faceOver],[[8,0,4],[8,0,0],[4,0,0],[8,0,0],[16,0,0]][i]);
 }
 const join=x=>[x.retained,x.removed,x.added];
 for(const k of ['r35','j37']){
  const {basic:v,all:w}=r.delta[k];
  eq(join(v.pairs),[690,2,0]);eq(join(v.axes),[882,46,0]);eq(join(v.intervals),[1134,50,0]);
  eq(v.pairs.removedKeys,['MIN-EX-N|0|C111','MIN-EX-P|0|C101']);
  eq(join(v.clear),[690,0,0]);
  eq([v.overlapping,v.finite,v.crossBranch,v.disjointBranches,v.finitePairs],[16,16,0,1118,16]);
  eq([v.oldRootStillOver,v.newRootPreviouslyOver],[k==='r35'?8:12,8]);
  eq(join(w.pairs),[3838,30,4]);eq(join(w.axes),[4878,298,20]);eq(join(w.intervals),[6260,314,36]);
  eq(w.finitePairs,k==='r35'?64:52);eq(w.crossBranch,0);
 }
 for(const [scope,nPairs,nZones]of [['basic',690,1134],['all',3842,6296]]){
  const a=r.delta.n4to8[scope],b=r.delta.n8to16[scope];
  for(const v of [a,b]){
   eq(join(v.pairs),[nPairs,0,0]);eq(join(v.intervals),[nZones,0,0]);
   eq([v.disjointBranches,v.finitePairs],[0,nPairs]);
  }
  assert(b.maxBoundaryShift<a.maxBoundaryShift&&b.maxPeakShift<a.maxPeakShift);
  assert(b.maxBoundaryShift<3e-6&&b.maxPeakShift<5.2e-5);
  for(const bundle of [r.meshCommon,r.scaledCommon]){
   const v=bundle[scope];
   eq([v.pairs,v.intervals,v.clear],[nPairs,nZones,scope==='basic'?690:3838]);
   assert(v.minCertified>0&&v.sumShared>v.sumCertified&&v.smallestAmount>0);
  }
 }
 assert(r.scales.every(s=>s.maxRootShift<1e-9));
 eq(r.scaledCommon.basic.runs,r.scales.length+3);
 eq(r.meshCommon.basic.runs,3);
 for(const key of ['r35','j37','priorFrameNewLoads','newFramePriorLoads','c38']){
  const [a,b]=r.cases[key];
  eq([a.combo,a.id,b.combo,b.id],['MIN-EX-N','C111','MIN-EX-P','C101']);
  for(const axis of ['first','second','gravity','lateral'])for(const i of [0,1])near(a[axis][i],-b[axis][i]);
  for(const item of [a,b]){
   const outside=key==='c38'||key==='newFramePriorLoads';
   eq(item.noInternalZero,outside);eq(item.zones.length,outside?0:1);
   if(outside)assert(item.nodeBound<1.01&&item.root>3.6);
   else if(key==='j37'||key==='r35')assert(item.zones[0].start>item.hi);
  }
 }
 // A first-order zero is neither sufficient for an exceedance nor a
 // license to ignore a neighbourhood of it. Check both possibilities.
 eq(scan35(1,[-1,1],[-1.2,1.2]).zones.length,0);
 const shifted=scan35(1,[-1,1],[-.99,1.01]);
 eq(shifted.zones.length,1);eq(shifted.ends,[false,false]);
 eq(roots(1,[-.25,-.25],4).map(p=>p.branch),['up','down']);
 eq(movement(new Map([['A',1],['B',2]]),new Map([['B',3],['C',4]])),
  {from:2,to:2,retained:1,removed:1,added:1});
 eq(proof([{start:0,end:.5},{start:.5,end:1}]),null);
}

if(import.meta.main){
 const args=process.argv.slice(2),has=k=>args.includes(k);
 assert(has('--check')&&new Set(args).size===args.length&&(!has('--ledger')||has('--json'))&&
  args.every(k=>['--check','--json','--all-scales','--ledger'].includes(k)),
  'usage: node tools/elastic/rc38-mesh.mjs --check [--all-scales] [--json [--ledger]]');
 const model=trial38(),bad=structuredClone(model);
 bad.loads[0].P+=.001;
 assert.throws(()=>inspectMesh38(bad),/C38 model required/);
 const r=inspectMesh38(model,{allScales:has('--all-scales'),ledger:has('--ledger')});
 verify(r);
 if(has('--json'))console.log(JSON.stringify(r));
 else{
  console.log('C38',r.source,'NOT_APPROVED');
  for(const s of r.summary)console.log(s.name,s.n,'basic pairs/zones',s.basic.pairs,s.basic.zones,
   'all pairs/zones',s.all.pairs,s.all.zones);
  const v=r.delta.j37.basic;
  console.log('J37 -> C38 dropped',v.pairs.removedKeys.join(', '),'shared stations',v.finitePairs,
   'moved pairs',v.retainedWithoutSharedStation);
  for(const [k,q]of Object.entries(r.scaledCommon))
   console.log(k,'runs',q.runs,'persistent pairs',q.pairs,'finite intervals',q.intervals,
    'min certified width (m)',q.minCertified);
 }
}
