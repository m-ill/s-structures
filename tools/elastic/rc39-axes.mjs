// Concurrent story evidence and actual signed end moments. No member waiver.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {C39,trial39} from '../../src/design/rc39/model.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {frame35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';

const {abs,max,min}=Math;
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<1e-9);
const count=(items,test)=>items.filter(test).length;
const types=['TWO_ROUTES','DELTA_ONLY','QUIET','TINY'];
const byType=rows=>Object.fromEntries(types.map(k=>[k,count(rows,r=>r.evidence===k)]));
const tuple=r=>[r.comboId,r.offset,r.memberId].join('/');

function readStory(s,geometry){
 const ends=[];
 const {comboId,offset,story,direction,route,Q,sumPu,Vu,height,delta0}=s;
 assert.equal(s.columns.length,6);
 assert.equal(new Set(s.columns.map(x=>x.memberId)).size,6);
 if(Q!==null){
  near(Q,sumPu*delta0/(abs(Vu)*height));
  assert.ok(Q>=0&&Q<=.05&&s.edgeQ<=.05);
 }else{
  assert.ok(abs(Vu)<1e-8);
  assert.equal(s.byQ,null);
 }
 for(const col of s.columns){
  const {memberId,axis,first,direct,braced,overFive}=col;
  const g=geometry.find(x=>x.memberId===memberId&&x.direction===direction);
  assert.ok(g&&g.story===story&&axis===g.axis&&axis===(direction==='X'?'Mz':'My'));
  near(g.r,.27);
  const f=first.map(abs);
  const ratio=max(...f)>1e-9?Math.sign(first[0]*first[1])*min(...f)/max(...f):null;
  const limit=ratio===null?22:min(40,34-12*ratio);
  near(limit,braced.limit);
  assert.ok(g.bracedSlenderness<=22&&limit>=22&&braced.shortBraced);
  for(const end of [0,1]){
   const m1=first[end],m2=direct[end],a=abs(m1),b=abs(m2);
   assert.ok(Number.isFinite(m1)&&Number.isFinite(m2));
   const tiny=max(a,b)<=1e-9;
   const margin=1.05*a-b,extra=abs(m2-m1)>.05*a;
   if(tiny){
    // An observation only. Do not turn a near-zero pair into a ratio of 1.
    assert.ok(axis==='My'&&memberId.endsWith('1')&&offset===0&&max(a,b)<1e-10);
   }else{
    assert.ok(a>.014&&m1*m2>0&&margin>6e-6&&!overFive[end]);
    if(extra)assert.ok(b<a);
   }
   ends.push({memberId,axis,end,m1,m2,tiny,margin,
    change:tiny?null:abs(m2-m1)/a,ratio:tiny?null:b/a,
    deltaOnly:!tiny&&extra,bracedSlenderness:g.bracedSlenderness,
    limit,estimatedSwaySlenderness:g.slenderness});
  }
 }
 const tiny=count(ends,x=>x.tiny),deltaOnly=count(ends,x=>x.deltaOnly);
 assert.equal(tiny,s.tiny);
 assert.equal(s.overFive,0);
 assert.ok(['BOTH','ENDS','NO_EXCITATION'].includes(route));
 assert.equal(s.byEnd,route!=='NO_EXCITATION');
 assert.equal(Q!==null,route==='BOTH');
 if(tiny)assert.ok(tiny===4&&route==='NO_EXCITATION');
 return {comboId,offset,story,direction,route,Q,sumPu,Vu,height,delta0,tiny,deltaOnly,ends};
}

function summarise(stories,pairs,base){
 const ss=stories.filter(x=>!base||x.base),pp=pairs.filter(x=>!base||x.base);
 const ends=ss.flatMap(x=>x.ends),small=ends.filter(x=>x.tiny),regular=ends.filter(x=>!x.tiny);
 const affected=pp.filter(x=>x.over);
 const collated=byType(affected);
 assert.deepEqual(Object.values(collated),base?[64,0,162,82]:[736,48,540,372]);
 const routes=['BOTH','ENDS','NO_EXCITATION'].map(k=>count(ss,r=>r.route===k));
 assert.deepEqual(routes,base?[48,15,45]:[264,162,174]);
 const change=count(regular,t=>t.deltaOnly);
 const zeroQ=ss.filter(s=>s.Q===null).reduce((n,s)=>n+s.deltaOnly,0);
 assert.deepEqual([pp.length,ends.length,small.length,change,zeroQ],base?[324,1296,60,10,0]:[1800,7200,264,56,8]);
 const peak=regular.reduce((a,b)=>a.ratio>b.ratio?a:b);
 const largest=max(...regular.map(z=>z.ratio));
 assert.ok(largest>1.0494&&largest<1.0496);
 assert.equal(peak.end,0);
 assert.ok(['C301','C311'].includes(peak.memberId));
 return {base,columns:pp.length,tracked:affected.length,collated,
  storyDirections:ss.length,both:routes[0],endsOnly:routes[1],unexcited:routes[2],
  ends:ends.length,nearZero:small.length,maxNearZero:max(...small.flatMap(t=>[abs(t.m1),abs(t.m2)])),
  minFirst:min(...regular.map(t=>abs(t.m1))),maxRatio:largest,
  leastMargin:min(...regular.map(t=>t.margin)),increasesOver5:count(regular,t=>t.margin<0),
  absoluteChangesOver5:change,absoluteChangesOver5WithoutQ:zeroQ,
  maxAbsoluteChange:max(...regular.map(t=>t.change)),maxBracedSlenderness:max(...regular.map(t=>t.bracedSlenderness))};
}

function measure(divisions){
 const model=trial39(),geometry=effectiveLengths(frame35(model),sections35(model));
 const stories=[],pairs=[];
 const {lengths}=frameScope(model,C39,{divisions,extended:true,observe:({method,isBase,stories:group,rows})=>{
  if(method!=='direct')return;
  const details=group.map(s=>({...readStory(s,geometry),base:isBase}));
  stories.push(...details);
  for(const r of rows.filter(x=>x.member.startsWith('C'))){
   const match=details.filter(x=>x.story===Number(r.member[1]));
   assert.equal(match.length,2);
   assert.ok(match.every(x=>x.comboId===r.combo&&x.offset===r.offset));
   const [x,y]=['X','Y'].map(dir=>match.find(r=>r.direction===dir));
   // Prioritize weak information. Preserve the evidence by direction.
   const evidence=match.some(t=>t.tiny)?'TINY':
    match.some(t=>t.route==='NO_EXCITATION')?'QUIET':
    match.some(t=>t.deltaOnly&&t.Q===null)?'DELTA_ONLY':'TWO_ROUTES';
   pairs.push({memberId:r.member,comboId:r.combo,offset:r.offset,base:isBase,over:r.over,
    zones:r.zones.length,X:x.route,Y:y.route,evidence});
  }
 }});
 assert.equal(new Set(pairs.map(tuple)).size,1800);
 assert.equal(lengths.bracedAssumptionShort,3600);
 assert.equal(lengths.swayEstimateLong,3400);
 assert.ok(lengths.bracingVerified===false&&lengths.waiverApplied===false);
 const summary={divisions,basic:summarise(stories,pairs,true),all:summarise(stories,pairs,false)};
 return {summary,stories,pairs};
}

export function axes39({rows=false}={}){
 const runs=[4,8,16].map(measure),reference=runs[1];
 const flags=s=>s.map(t=>[t.comboId,t.offset,t.direction,t.story,t.route,
  ...t.ends.map(e=>[e.memberId,e.axis,e.end,e.tiny,e.deltaOnly])]);
 for(const test of [runs[0],runs[2]]){
  assert.deepEqual(test.pairs,reference.pairs);
  assert.deepEqual(flags(test.stories),flags(reference.stories));
 }
 return {schema:'rc39-ends-v1',source:C39,status:'REVIEW_REQUIRED',
  sourceRowsReclassified:0,adopted:false,fabricationApproved:false,designTransferAllowed:false,bracingVerified:false,waiverApplied:false,
  summary:runs.map(r=>r.summary),...(rows?{divisions:8,stories:reference.stories,pairs:reference.pairs}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 assert.ok(!args.length||(args.length===1&&args[0]==='--rows'));
 console.log(JSON.stringify(axes39({rows:!!args.length})));
}
