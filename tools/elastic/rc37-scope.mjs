// Fixed R35, FIT36 and J37 examples. No member is reclassified or approved.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const root=new URL('../../',import.meta.url);
const rc=name=>import(new URL('src/design/rc31/'+name+'.js',root));
const {studyCases,studyFrame,RC35_FRAMES}=await rc('rc35Models');
const {frameHash}=await rc('analysis');
const {frame35,solve35}=await rc('rc35Frame');
const {effectiveLengths,sections35}=await rc('rc35Limits');
const {transferSolver}=await rc('rc35Transfer');
const {solveTrial36}=await rc('rc36Trial');
const {fields36}=await rc('rc36Fields');
const {endMoment}=await rc('rc34EndMoment');
const {fit36,fitHash}=await import(new URL('tools/elastic/rc36-fit-model.mjs',root));
const {trial37,J37}=await rc('rc37Model');
const models=Object.freeze({R35:'2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59',
 FIT36:'e1ab2fc9b750414b8c1f8f2f1b9fb321ec1866e115b5132ff1adddae5198ccb7',
 J37:'ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69'});
const {abs,max,min,sqrt,floor}=Math,eq=assert.deepStrictEqual;
const close=(x,y,t=1e-9)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<=t,x+' vs '+y);
const solverNames=['opensees','scipy'];
const sha=t=>createHash('sha256').update(t).digest('hex');
const guard={designTransferAllowed:false,sourceRowsReclassified:0,appliedToModel:false,
 bracingAccepted:false,kAccepted:false,engineeringQualification:'NOT_ESTABLISHED'};
const T=1e-9,C=1.4,R=1-T;
const over=(p,q)=>abs(q)>C*abs(p)+T*(1+max(abs(p),abs(q)));
const methods=['direct','sway'];
const evaluate=([a,b,c],x)=>a+x*(b+x*c);
const curve=(a,b,w,L)=>[a,b-a+w*L*L/2,-w*L*L/2];
const unique=v=>[...new Set(v)].sort((a,b)=>a-b);
const interpolate=(data,x,L,w=0)=>{
 const n=data.length-1,z=x*n/L,i=max(0,min(n-1,floor(z)));
 return data[i]+(z-i)*(data[i+1]-data[i])+w*x*(L-x)/2;
};
function roots([a,b,c]){
 if(c===0)return b===0?[]:[-a/b];
 const d=b*b-4*c*a;
 if(d<0)return [];
 if(d===0)return [-b/(2*c)];
 const q=-(b+(b<0?-1:1)*sqrt(d))/2;
 return [q/c,a/q];
}

// In every cell and for either s=+1 or s=-1, intersect
//    s*(1-T)*MII - T + 1.4*MI > 0  and  s*(1-T)*MII - T - 1.4*MI > 0.
// This independent partition never divides by MI or needs roots of MI to
// obtain flags. The first-order roots are recovered separately as witnesses.
function bounds(a,b){
 assert.ok(a.length===3&&b.length===3&&[...a,...b].every(Number.isFinite));
 const cuts=[0,1];
 for(const s of [-1,1])for(const k of [-1,1]){
  const d=b.map((q,i)=>s*R*q+(k*C)*a[i]-(i===0?T:0));
  cuts.push(...roots(d).filter(x=>x>0&&x<1));
 }
 const t=unique(cuts),out=[];
 for(let i=1;i<t.length;i++){
  const lo=t[i-1],hi=t[i],x=(lo+hi)/2;
  if(over(evaluate(a,x),evaluate(b,x)))out.push([lo,hi]);
 }
 return out;
}

function zones(L,axis,later){
 const n=later.length-1,dx=L/n,w=axis.udl;
 assert.ok(!w||n===1);
 const a=axis.first,at=i=>a[0]+(a[1]-a[0])*i/n,out=[];
 for(let i=0;i<n;i++){
  const p=curve(at(i),at(i+1),w,dx),q=curve(later[i],later[i+1],w,dx);
  for(const [lo,hi]of bounds(p,q)){
   const start=(lo+i)*dx,end=(hi+i)*dx;
   if(out.length&&start-out.at(-1).end<=1e-12)out.at(-1).end=end;
   else out.push({start,end});
  }
 }
 const firstRoots=roots(curve(...a,w,L)).filter(x=>x>=0&&x<=1).map(x=>x*L);
 const first=x=>interpolate(a,x,L,w),second=x=>interpolate(later,x,L,w);
 return out.map(z=>{
  const x0=firstRoots.find(x=>x>=z.start-1e-12&&x<=z.end+1e-12);
  const zero=x0!==undefined;
  const x=zero?(x0+(x0-z.start>z.end-x0?z.start:z.end))/2:(z.start+z.end)/2;
  const p=first(x),q=second(x),v=endMoment(p,q,C);
  assert.ok(x>z.start&&x<z.end&&over(p,q)&&v.exceeds);
  if(zero)close(first(x0),0);
  return {...z,zero,x0,secondAtZero:zero?second(x0):null,x,p,q,ratio:v.ratio};
 });
}

function extrema(values,L,w,lo,hi){
 const n=values.length-1,points=[lo,hi];
 if(n===1&&w){
  const x=L/2+(values[1]-values[0])/(w*L);
  if(x>lo&&x<hi)points.push(x);
 }
 for(let i=1;i<n;i++){
  const x=i*L/n;
  if(x>lo&&x<hi&&(values[i]-values[i-1])*(values[i+1]-values[i])<=0)points.push(x);
 }
 return points;
}

function system(name){
 assert.ok(Object.hasOwn(models,name));
 eq([RC35_FRAMES.R35,fitHash,J37],[models.R35,models.FIT36,models.J37]);
 const model=name==='R35'?studyFrame(name):name==='FIT36'?fit36():trial37();
 eq(frameHash(model),models[name]);
 const frame=frame35(model),sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const solver=transferSolver(frame),combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo},8).first;
 const panels=new Map(model.designDetails.connections.map(j=>[j.nodeId,j]));
 eq([frame.beams.length,frame.columns.length,panels.size],[21,18,18]);
 const ends=new Set();
 for(const e of frame.beams){
  const {id,n1,n2}=e.m;
  if(name==='J37'&&id.startsWith('BY3')){
   const section=sections.get(id);
   close(section.geometry.H,.69);
   for(const i of [8,9])close(section.bars[i].y,.1416986635944405+.009,1e-12);
  }
  eq([e.m.releases.i,e.m.releases.j],['rigid','rigid']);
  for(const node of [n1,n2]){
   const j=panels.get(node);
   assert.ok(j.memberIds.includes(id)&&j.restraint==='rigid');
   const g=geometry.find(x=>x.memberId===j.columnMemberId&&x.direction===id[1]);
   eq(frame.slots.get(g.memberId).m.n2,node);
   let EI=0;
   for(const k of j.memberIds.filter(s=>s.startsWith('B'+id[1]))){
    const t=frame.slots.get(k);
    assert.ok(t.properties.E>0&&t.properties.Iz>0&&t.L>0);
    EI+=t.properties.E*t.properties.Iz/t.L;
   }
   close(g.upper.denominator,EI,1e-7);
   ends.add(id+'|'+node);
  }
 }
 eq(ends.size,42);
 return {model,frame,geometry,solver,dead,panels};
}

function calculate(name){
 const sys=system(name),{frame,panels,geometry,model}=sys;
 const cases=studyCases(model,true),axisRows=[],intervals=[],faceEvents=[];
 let maxEdgeError=0,minColumn=Infinity,maxBeam=0;
 eq(cases.length,100);
 for(const [index,context]of cases.entries()){
  const {comboId:combo,offset}=context;
  const {analysis,transfer,members}=solveTrial36(sys,context);
  eq(analysis.direct.divisions,8);
  eq(members.length,39);
  for(const member of members){
   const {memberId:id,length:L}=member,{n1,n2}=frame.slots.get(id).m;
   const column=id[0]==='C';
   for(const run of [analysis.first,analysis.direct,transfer]){
    const action=run.end.get(id);
    if(column)minColumn=min(minColumn,action[0],-action[6]);
    else maxBeam=max(maxBeam,abs(action[0]),abs(action[6]));
   }
   const physical=node=>{
    if(frame.nodes.get(node).support==='fixed')return 0;
    const j=panels.get(node);
    return (column?j.jointPanelHeight:j.jointWidth)/2;
   };
   const lo=physical(n1),hi=L-physical(n2);
   for(const method of methods){
    const ref=fields36(member,method);
    for(const a of member.axes){
     const {axis,first,udl}=a,later=method==='direct'?a.mesh:a.amplified;
     const meta={name,index:index+1,combo,offset,id,method,axis};
     const p=x=>interpolate(first,x,L,udl),q=x=>interpolate(later,x,L,udl);
     const g=column?geometry.find(r=>r.memberId===id&&r.axis===axis):null;
     const start=column?g.lower.depth/2:lo,end=column?L-g.upper.depth/2:hi;
     if(column)close(end-start,g.lu);
     const zs=zones(L,a,later);
     const checks=points=>points.map(x=>{
      const v=endMoment(p(x),q(x),C);
      eq(v.exceeds,over(p(x),q(x)));
      return v.exceeds;
     }).filter(Boolean).length;
     eq(zs.length,ref[axis].length);
     for(const [i,z]of zs.entries()){
      maxEdgeError=max(maxEdgeError,abs(z.start-ref[axis][i].start),abs(z.end-ref[axis][i].end));
      intervals.push({...meta,ordinal:i+1,...z});
     }
     const firstCritical=extrema(first,L,udl,lo,hi),secondCritical=extrema(later,L,udl,lo,hi);
     const critical=unique(firstCritical.concat(secondCritical));
     const face=checks([lo,hi]),directional=checks([start,end]);
     if(face||directional){
      for(const [domain,list]of [['panel',[lo,hi]],['direction',[start,end]]]){
       for(const [k,x]of list.entries())if(over(p(x),q(x)))
        faceEvents.push({...meta,domain,end:'ij'[k],x,first:p(x),second:q(x),ratio:endMoment(p(x),q(x),C).ratio});
      }
     }
     axisRows.push({...meta,length:L,udl,startFace:lo,endFace:hi,luStart:start,luEnd:end,
      firstI:p(lo),secondI:q(lo),firstJ:p(hi),secondJ:q(hi),
      firstLuI:p(start),secondLuI:q(start),firstLuJ:p(end),secondLuJ:q(end),
      intervals:zs.length,zeroes:zs.filter(z=>z.zero).length,
      finite:zs.filter(z=>z.ratio!==null).length,ends:checks([0,L]),face,directional,
      firstPeak:checks(firstCritical),secondPeak:checks(secondCritical),peaks:checks(critical),
      inside:checks(critical.filter(x=>x>lo&&x<hi)),peakVsPeak:Number(a[method].peakExceeds),
      vector:Number(ref.vector.length>0),clear:Number(zs.some(z=>z.end>lo&&z.start<hi)),
      lu:Number(zs.some(z=>z.end>start&&z.start<end))});
    }
   }
  }
 }
 assert.ok(minColumn>0&&maxBeam<1e-7&&maxEdgeError<1e-9);
 eq(axisRows.length,15600);
 eq(frameHash(model),models[name]);
 return {axisRows,intervals,faceEvents,maxEdgeError,minColumn,maxBeam};
}
const sum=(v,k)=>v.reduce((t,x)=>t+x[k],0);
function summary(rows){
 const count=fn=>new Set(rows.filter(fn).map(r=>r.index+'|'+r.id)).size;
 const summary={cases:count(()=>true),members:count(r=>r.intervals),My:count(r=>r.axis==='My'&&r.intervals),
  Mz:count(r=>r.axis==='Mz'&&r.intervals),both:0,clear:count(r=>r.clear),lu:count(r=>r.lu),
  intervals:sum(rows,'intervals'),zeroes:sum(rows,'zeroes'),finite:sum(rows,'finite')};
 summary.both=summary.My+summary.Mz-summary.members;
 for(const field of ['ends','face','directional','firstPeak','secondPeak','peaks','inside','peakVsPeak','vector'])
  summary[field]=count(r=>r[field]);
 return summary;
}

const evidence=name=>readFileSync(new URL('verification/evidence/'+name,root),'utf8').replaceAll('\r\n','\n');
const csvHash={
 R35:['e1ad5edb0945ef1e97962875fc573300adf290a6dde8ef85763ec26950c40e82',
  '3873635a8e65c59b5b011e8439aa7df722e2c18c5400f235b29f65ea6a20de65'],
 FIT36:['7721de0772cd24ea4a6f290537da7b3b0d9a0fed48ca8f666ef35a9125bd00a1',
  '67431b92433ae4250a085e766587da798151da2d8e22fbc276a67aecd3b90f65']
};
const caseKey=r=>r.combo+'|'+(100*r.offset);
const rowKey=r=>[r.method,caseKey(r),r.id,r.axis].join('|');
const intervalKey=r=>rowKey(r)+'|'+r.ordinal;
function certifiedFiles(name){
 if(name==='R35'){
  const text=evidence('rc35/opensees-R35.json');
  eq(sha(text),'2f68f8585913cacf6a20e9f5306be5a977c713091821f126cffd91a65c708526');
  const d=JSON.parse(text);
  eq([d.sourceHash,d.mesh,d.coverage.intervals,d.groups.strength.intervals],[models.R35,8,6574,1184]);
  return name;
 }
 // FIT36 has its own Book. Its published replay separately establishes
 // identical numerical output to ALT3 on both solvers. Check the link.
 const log=evidence('rc36/fit-external.json'),ref=evidence('rc36/ALT3-summary.json');
 eq(sha(log),'7f1c947319bad2597752bc14557d5d67b93c552f099aef398f59fa4904615c8c');
 eq(sha(ref),'23d4762667231b8bd9e6c0198a67a7cfc27b485ac9077a7a8ac3a5b401e0d682');
 const t=JSON.parse(log),r=JSON.parse(ref);
 eq([t.trial,t.sourceHash,t.reference,t.referenceSourceHash,t.referenceRawSHA256],
  [name,models.FIT36,'ALT3',r.sourceHash,r.rawSHA256]);
 return 'ALT3';
}
function checkIntervals(rows,solver,db,areas=null){
 let maxError=0;
 eq(db.size,rows.length);
 for(const r of rows){
  const id=intervalKey(r),item=db.get(id);
  assert.ok(item,id);db.delete(id);
  const [a,b,group]=item;
  assert.ok(max(r.start,a)<min(r.end,b),id);
  if(areas){
   const {startFace:x,endFace:y}=areas.get(rowKey(r));
   const area=r.end<=x?'i':r.start>=y?'j':r.start>=x&&r.end<=y?'span':'cross';
   eq(area,group);
  }
  maxError=max(maxError,abs(a-r.start),abs(b-r.end));
 }
 eq(db.size,0);assert.ok(maxError<=(solver==='opensees'?1e-7:6e-6));
 return {intervals:rows.length,maxErrorMM:maxError*1000};
}
function archived(name,result,solver){
 const tag=certifiedFiles(name);
 const csv=evidence('rc36/'+(tag==='ALT3'?'ALT3-':'')+solver+'.csv');
 eq(sha(csv),csvHash[name][solverNames.indexOf(solver)]);
 const db=new Map(),[header,...lines]=csv.trim().split('\n');
 eq(header,'trial,combo,member,kind,index,startM,endM,area');
 for(const line of lines){
  const [trial,combo,id,axis,ordinal,start,end,area]=line.split(',');
  if(trial!==tag||axis==='vector')continue;
  const key=intervalKey({method:'direct',combo,offset:0,id,axis,ordinal});
  assert.ok(!db.has(key));db.set(key,[Number(start),Number(end),area]);
 }
 const rows=result.intervals.filter(r=>r.index<=18&&r.method==='direct');
 const areas=new Map(result.axisRows.map(r=>[rowKey(r),r]));
 return {reference:tag,...checkIntervals(rows,solver,db,areas)};
}

// Existing independent OpenSees and SciPy raw runs are optional. Match
// all component intervals and both faces. A column's direct mesh field
// cannot be recovered from its two end moments alone.
function raw(name,result,solver,dir){
 const bytes=readFileSync(join(dir,solver+'.json'));
 const d=JSON.parse(bytes),schema=name==='R35'?'rc36-alternative-v1':'rc36-standalone-fit-tracking-v1';
 eq([d.trial,d.sourceHash,d.schema,d.solver],[name,models[name],schema,solver==='opensees'?'3.8.0':'1.17.0']);
 const cases=Object.keys(d.cases);
 eq(cases.length,100);
 eq(cases.sort(),[...new Set(result.axisRows.map(caseKey))].sort());
 const out={rawSHA256:sha(bytes)};
 for(const method of methods){
  const fields=new Map(),db=new Map();
  for(const line of d[method]){
   eq(line.length,8);
   const [trial,combo,id,axis,ordinal,a,b]=line;
   eq(trial,name);
   if(axis==='vector')continue;
   const key=[method,combo,id,axis].join('|'),unique=key+'|'+ordinal;
   assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&a<b&&!db.has(unique));
   db.set(unique,[a,b]);
   if(!fields.has(key))fields.set(key,[]);
   fields.get(key).push([a,b]);
  }
  const compare=checkIntervals(result.intervals.filter(r=>r.method===method),solver,db);
  let checked=0,exceeds=0,linearOrUdl=0,maxMomentError=0,unknown=0;
  for(const r of result.axisRows.filter(v=>v.method===method)){
   const z=fields.get(rowKey(r))??[],c=d.cases[caseKey(r)];
   for(const end of ['I','J']){
    const x=end==='I'?r.startFace:r.endFace;
    const inside=z.some(([a,b])=>x>a&&x<b);
    const first=r['first'+end],second=r['second'+end];
    eq(inside,over(first,second));
    checked++;exceeds+=Number(inside);
    const panel=r.id.startsWith('B');
    if(!panel&&method==='direct'){unknown++;continue}
    const k=r.axis==='My'?0:2;
    const get=path=>interpolate(c[path].ends[r.id].slice(k,k+2),x,r.length,r.udl);
    const a=get('first'),b=get(method);
    eq(over(a,b),inside);
    maxMomentError=max(maxMomentError,abs(a-first),abs(b-second));
    linearOrUdl++;
   }
  }
  eq([checked,linearOrUdl+unknown],[15600,15600]);
  assert.ok(maxMomentError<1e-7);
  out[method]={...compare,checked,exceeds,linearOrUdl,directColumnFacesByIntervalOnly:unknown,maxMomentError};
 }
 return out;
}

// Retain the original case keys even where a face has stopped exceeding.
// A change in one threshold location does not clear the member or interval.
function compare37(data){
 const groups={};
 for(const name of Object.keys(data)){
  const d=data[name],map=new Map(d.axisRows.map(r=>[rowKey(r),r])),zones=new Map();
  for(const z of d.intervals){
   const k=rowKey(z);
   if(!zones.has(k))zones.set(k,[]);
   zones.get(k).push(z);
  }
  const evaluateFace=(r,side)=>{
   const isI=side==='i',x=isI?r.startFace:r.endFace;
   const p=isI?r.firstI:r.firstJ,q=isI?r.secondI:r.secondJ,v=endMoment(p,q,C);
   const cuts=zones.get(rowKey(r))??[];
   const closest=cuts.map(({start,end})=>({start,end,gap:max(start-x,x-end)}))
    .sort((a,b)=>a.gap-b.gap)[0];
   if(closest)eq(closest.gap<0,v.exceeds);
   return {combo:r.combo,offset:r.offset,id:r.id,axis:r.axis,end:side,x,first:p,second:q,
    ratio:v.ratio,exceeds:v.exceeds,clearanceMM:closest?1000*closest.gap:null};
  };
  const group={};
  for(const method of methods){
   const list=d.axisRows.filter(r=>r.method===method);
   const faces=list.flatMap(r=>['i','j'].map(side=>evaluateFace(r,side)));
   const highest=faces.reduce((a,b)=>(b.ratio??0)>(a.ratio??0)?b:a);
   const eligible=faces.filter(r=>r.clearanceMM!==null);
   const minimum=eligible.reduce((a,b)=>a.clearanceMM<=b.clearanceMM?a:b);
   const byRole=role=>faces.filter(f=>f.id.startsWith(role)&&f.exceeds).length;
   const old=data.R35.faceEvents.filter(e=>e.domain==='panel'&&e.method===method);
   const previous=old.map(r=>evaluateFace(map.get(rowKey(r)),r.end));
   const keys=(rows,field,n)=>new Set(rows.filter(r=>r.method===method&&r.index<=n&&r[field])
    .map(r=>[r.combo,r.offset,r.id].join('|')));
   const changes=(field,n)=>{
    const before=keys(data.R35.axisRows,field,n),after=keys(list,field,n);
    return {removed:[...before].filter(k=>!after.has(k)).length,added:[...after].filter(k=>!before.has(k)).length};
   };
   const compare=n=>({component:changes('intervals',n),vector:changes('vector',n),clear:changes('clear',n)});
   group[method]={highest,minimum,previous,columns:byRole('C'),beams:byRole('B'),
    undefinedRatio:faces.filter(r=>r.ratio===null).length,basis:compare(18),all:compare(100)};
  }
  groups[name]=group;
 }
 return groups;
}

// The compact expected values fix the interpretation of each denominator.
// "both" is the intersection of axes for one member and load case.
const expected={
 J37:[
  [314,378,252,676,236,690,690,1184,424,0],
  [246,228,168,346,40,456,456,620,260,0],
  [1768,2100,1440,3736,1308,3846,3846,6574,2294,0],
  [1372,1452,936,2320,432,2742,2742,4006,1572,0]
 ],
 R35:[
  [314,378,252,676,236,690,690,1184,422,0],
  [246,228,168,346,40,456,456,620,260,0],
  [1768,2100,1440,3736,1308,3846,3846,6574,2290,4],
  [1372,1452,936,2320,432,2742,2742,4006,1576,4]
 ],
 FIT36:[
  [310,378,240,662,214,688,688,1160,422,0],
  [226,228,156,332,34,418,426,596,260,0],
  [1744,2100,1364,3664,1184,3828,3828,6444,2270,6],
  [1292,1452,860,2248,364,2636,2656,3876,1562,8]
 ]
};
function faceCheck(name,events){
 const panel=events.filter(r=>r.domain==='panel'),direction=events.filter(r=>r.domain==='direction');
 const key=r=>[r.combo,r.offset,r.id,r.axis,r.end,r.x,r.first,r.second,r.ratio];
 eq(panel.map(key),direction.map(key));
 if(name==='J37'){eq(panel.length,0);return panel}
 const check=(type,ids,combo,offset,end,x,first,second)=>{
  assert.ok(ids.length>0);
  for(const id of ids){
   const row=panel.find(r=>r.id===id&&r.method===type&&r.combo===combo&&r.offset===offset);
   assert.ok(row);
   eq([row.axis,row.end],['Mz',end]);
   close(row.x,x);close(row.first,first,2e-9);close(row.second,second,2e-9);
   close(row.ratio,abs(row.second/row.first));
  }
 };
 for(const method of methods){
  const direct=method==='direct';
  if(name==='R35'){
   const after=direct ? .014157679741:.023510194972;
   check(method,['BY200','BY210'],'K3_D1.2_WY0.5',0,'i',.3375,.004660895853,after);
   check(method,['BY201','BY211'],'K3_D1.2_WY-NEG0.5',0,'j',3.0625,.004660895853,after);
  }else{
   for(const sign of [-1,1]){
    const positive=sign>0,tag=positive?'':'-NEG',a=positive?'C20':'C21';
    check(method,[a+'0',a+'2'],'K4_D1.2_WX'+tag+'_S0.5',0,'j',2.595,
     -sign*.104709324817,-sign*(direct ? .159222420413:.197985936063));
    check(method,[a+'2'],'K5_D1.2_EX'+tag+'_L_S0.2',.05,'i',.325,
     -sign*.011833294125,sign*(direct ? .053244769670:.157203235865));
    if(!direct)check(method,[a+'2'],'MAX-EX-'+(positive?'P':'N'),.05,'i',.325,
     -sign*.02782459115,sign*.140274799534);
   }
  }
 }
 eq(panel.length,name==='R35'?8:14);
 return panel;
}
function verify(name,data,rawDir){
 const {axisRows,intervals,minColumn,maxBeam,maxEdgeError}=data;
 const scopes=[];
 eq(new Set(axisRows.map(rowKey)).size,15600);
 for(const n of [18,100])for(const method of methods){
  const rows=axisRows.filter(r=>r.index<=n&&r.method===method);
  const column=summary(rows.filter(v=>v.id[0]==='C')),beam=summary(rows.filter(v=>v.id[0]==='B'));
  const all=summary(rows),s=all;
  eq([column.cases,beam.cases,all.cases,rows.length],[18*n,21*n,39*n,78*n]);
  eq([column.members,beam.members,s.My,s.Mz,s.both,s.clear,s.lu,s.intervals,s.vector,s.face],
   expected[name][scopes.length]);
  eq([s.zeroes,s.finite,s.ends,s.directional,s.firstPeak,s.secondPeak,s.peaks,s.inside,s.peakVsPeak],
   [s.intervals,s.intervals,0,s.face,s.face,s.face,s.face,0,0]);
  scopes.push({n,method,column,beam,all});
 }
 const panelFaces=faceCheck(name,data.faceEvents);
 const proof=intervals.filter(z=>z.index<=18&&z.method==='direct');
 const maxAtZero=proof.reduce((a,b)=>abs(a.secondAtZero)>abs(b.secondAtZero)?a:b);
 const minOffZero=proof.reduce((a,b)=>abs(a.p)<abs(b.p)?a:b);
 const archived18={},external100={};
 if(name!=='J37')for(const solver of solverNames){
  archived18[solver]=archived(name,data,solver);
  if(rawDir)external100[solver]=raw(name,data,solver,rawDir);
 }
 return {sourceHash:models[name],minColumnCompressionKN:minColumn,maxBeamAxialKN:maxBeam,
  restraintContributions:42,maxEdgeErrorM:maxEdgeError,scopes,panelFaces,maxAtZero,minOffZero,
  archived18:name==='J37'?null:archived18,external100:rawDir&&name!=='J37'?external100:null};
}

function nearJ37(d,direct){
 close(d.highest.ratio,direct?1.080212162:1.127826824,1e-7);
 close(d.minimum.clearanceMM,direct?1.377013736:1.176980082,1e-6);
 eq(d.previous.length,4);
 for(const r of d.previous){
  eq(r.exceeds,false);close(r.first,-.01851335231);
  close(r.second,direct?-.00909629116:.00040075297);
  close(r.clearanceMM,direct?3.420400236:2.492917830,1e-6);
 }
 for(const block of [d.basis,d.all]){
  eq(block.component,{removed:0,added:0});eq(block.clear,{removed:0,added:0});
 }
 eq(d.all.vector,direct?{removed:6,added:10}:{removed:8,added:4});
}
function controls(){
 eq(bounds([1,0,0],[1.4,0,0]),[]);
 eq(bounds([-1,0,0],[1.4,0,0]),[]);
 eq(bounds([0,0,0],[0,0,0]),[]);
 eq(bounds([0,0,0],[1e-6,0,0]),[[0,1]]);
 eq(bounds([1,0,0],[-1.4000001,0,0]),[[0,1]]);
 eq(endMoment(0,0,C).ratio,null);
 assert.throws(()=>bounds([NaN,0,0],[1,0,0]));
 assert.throws(()=>system('other'));
 const z=zones(2,{first:[-1,1],udl:0},[-.9,1.1]);
 eq(z.length,1);assert.ok(z[0].zero&&z[0].ratio>1.4);
 close(z[0].x0,1);
}
function csv(rows,template=rows[0]){
 const keys=Object.keys(template);
 const encode=r=>keys.map(k=>{
  const t=String(r[k]??'');
  assert.ok(!/[,"\r\n]/.test(t));
  return t;
 }).join(',');
 return [keys.join(','),...rows.map(encode)].join('\n')+'\n';
}
export function scope37(rawDirs=null){
 if(rawDirs)assert.ok(rawDirs.length===2&&rawDirs.every(d=>typeof d==='string'&&d));
 controls();
 const report={schema:'rc37-scope-v1',...guard,units:{x:'m',moments:'kN m',offset:'fraction'},
  methods,assumptions:{columnMesh:8,comparison:'matched axis, section, combination and offset',
   panelFace:'physical joint boundary, independent of directional support length',
   signedClearance:'mm from a face to the nearest boundary of an over-limit interval on its axis; negative inside',
   scope:'component comparisons; alternative metrics do not waive flags; J37 numerical replay here is JS only'}};
 const data={};
 for(const [i,name]of Object.keys(models).entries()){
  data[name]=calculate(name);
  report[name]=verify(name,data[name],rawDirs?.[i]);
 }
 const changes=compare37(data);
 for(const [name,item]of Object.entries(changes)){
  for(const method of methods){
   const d=item[method],direct=method==='direct';
   eq(d.undefinedRatio,4464);
   if(name==='J37'){
    eq([d.columns,d.beams],[0,0]);
    nearJ37(d, direct);
   }
  }
  report[name].comparison=item;
 }
 return {report,data};
}
if(import.meta.main){
 const args=process.argv.slice(2),mode=args.shift(),dir=mode==='--export'?args.shift():null;
 assert.ok((mode==='--export'&&dir&&!dir.startsWith('--')||mode==='--check')&&
  (!args.length||args.length===3&&args[0]==='--raw'),
  'rc37-scope.mjs (--check | --export NEW_DIRECTORY) [--raw R35_DIR FIT36_DIR]');
 const {report,data}=scope37(args.length?args.slice(1):null);
 if(dir){
  mkdirSync(dir);
  const save=(name,value)=>writeFileSync(join(dir,name),value,{flag:'wx'});
  save('summary.json',JSON.stringify(report,null,2)+'\n');
  for(const name of Object.keys(models)){
   const item=data[name];
   save(name+'-axes.csv',csv(item.axisRows));
   save(name+'-intervals.csv',csv(item.intervals));
   save(name+'-faces.csv',csv(report[name].panelFaces,report.R35.panelFaces[0]));
  }
 }
 for(const name of Object.keys(models)){
  const out=report[name];
  console.log(JSON.stringify({name,sourceHash:out.sourceHash,scopes:out.scopes.map(({n,method,all})=>
   [n,method,all.members,all.intervals,all.finite,all.ends,all.face]),maxEdgeErrorM:out.maxEdgeErrorM,
   maximumFaceRatio:methods.map(k=>out.comparison[k].highest.ratio),
   archived18:out.archived18,external100:out.external100}));
 }
}
