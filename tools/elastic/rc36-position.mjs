// node tools/elastic/rc36-position.mjs --check
// --external DIR reads the independently solved CSV and eccentricity logs.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {validateModel} from '../../src/core/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {RC36_HASH,RC36_D13_HASH,trialFrame36} from '../../src/design/rc31/rc36Model.js';
import {vector36} from '../../src/design/rc31/rc36Fields.js';
import {compare36,intervals36,intersections36} from '../../src/design/rc31/rc36Position.js';
import {offset36} from '../../src/design/rc31/rc36Offset.js';
import {bind36,request36,read36,tasks36} from '../../src/design/rc31/rc36Results.js';
import {scan35} from '../../src/design/rc31/rc35Intervals.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';

const [mode,input,out]=process.argv.slice(2);
const dir=mode==='--check'?fileURLToPath(new URL('../../verification/evidence/rc36/',import.meta.url)):input;
const eq=assert.deepStrictEqual;
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=a=>sha(JSON.stringify(a.sort()));
function close(a,b,t=1e-10){
 assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t,a+' vs '+b);
}
function controls(){
 for(const step of tasks36){
  const input=request36(step);
  eq(read36(input),input);
  for(const bad of [null,{},[],{...input,accepted:true},{...input,credit:1},
   {...input,action:'issue'},{...input,R35:RC36_HASH},{...input,R36D13:RC36_HASH},
   {...input,threshold:1.5},Object.create(input)])assert.throws(()=>read36(bad));
 }
 for(const bad of [10.5,12,16,NaN,'13',false,{}])assert.throws(()=>trialFrame36(bad));
 const a=(axis,first,mesh,udl=0)=>({axis,first,mesh,udl});
 const line=(y,z)=>vector36(1,y,z,'mesh');
 const x=(p,q)=>a('My',p,q),z=(p,q,w)=>a('Mz',p,q,w);
 const zero=[0,0],Y=x(zero,zero),Z=z(zero,zero);
 eq(line(Y,Z),[]);
 eq(line(x([1,1],[1.4,1.4]),Z),[]);
 eq(line(x([1,1],[1.41,1.41]),Z),[{start:0,end:1}]);
 eq(line(x(zero,[1e-12,1e-12]),Z),[]);
 eq(line(x(zero,[1e-6,1e-6]),Z),[{start:0,end:1}]);
 const shift=x([-1,1],[-.99,1.01]);
 eq(line(shift,z([1,1],[1,1])),[]);
 eq(line(shift,Z).length,1);
 const tiny=line(x([-1,1],[-1+2e-9,1+2e-9]),Z);
 assert.ok(tiny.length===1&&tiny[0].start<.5&&tiny[0].end>.5);
 eq(line(x([-1,1],[0,2,3]),z(zero,[0,0,0])).length,1);
 eq(intersections36([{start:0,end:.5}],[{start:.5,end:1}]),[]);
 const beam=z([-.75,-.75],[-.73,-.73],8);
 const r=line(Y,beam),strong=scan35(1,beam.first,beam.mesh,8).zones;
 eq(r.length,2);
 for(const [i,v]of r.entries())for(const k of ['start','end'])close(v[k],strong[i][k]);
 for(const args of [[x([1,1],[2,2]),beam],[Y,z(zero,[1,2,3])],
  [Y,z(zero,[NaN,0])],[Y,z(zero,zero,-1)],[Z,Y]])assert.throws(()=>line(...args));
 // Independent point sampling checks both the sign and rotational invariance
 // of the analytical isolation. A missed narrow band also has a fixed test above.
 let seed=79;
 const next=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**31-1)*10;
 const mix=(p,q,t)=>p.map((u,i)=>u+(q[i]-u)*t);
 const rotate=(p,q)=>p.map((u,i)=>.6*u-.8*q[i]);
 for(let j=0;j<140;j++){
  const A=[next(),next()],B=[next(),next()],C=[next(),next()],D=[next(),next()];
  const zones=line(x(A,B),z(C,D));
  const R=line(x(rotate(A,C),rotate(B,D)),z(rotate(C,A.map(v=>-v)),rotate(D,B.map(v=>-v))));
  eq(zones.length,R.length);
  for(const [i,v]of zones.entries())for(const k of ['start','end'])close(v[k],R[i][k],1e-9);
  for(let i=0;i<121;i++){
   const t=(i+.5)/121;
   const at=(a,b)=>Math.hypot(...mix([a[0],b[0]],[a[1],b[1]],t));
   eq(endMoment(at(A,C),at(B,D),1.4).exceeds,zones.some(v=>v.start<t&&t<v.end));
  }
 }
}

function book(){
 const m=trialFrame36(),check=validateModel(m);
 assert.ok(check.ok,JSON.stringify(check.errors));
 const b=createProductBook(m,{fixtureVersion:'rc34-column-study-v1',title:'3층 RC R36 시험안 · 미채택'});
 eq(frameHash(extractProductModel(JSON.stringify(b))),RC36_HASH);
 eq(frameHash(trialFrame36(13)),RC36_D13_HASH);
 mkdirSync(dir);
 writeFileSync(join(dir,'test-book.json'),JSON.stringify(b),{flag:'wx'});
 console.log('R36 reference exported',RC36_HASH);
}

const axisKey=x=>[x.trial,x.combo,x.member,x.kind,x.index,x.area].join('|');
const probeKey=x=>[x.combo,x.member,x.axis,x.end,x.kind].join('|');
function rowsCheck(p){
 const s=p.summary;
 for(const [k,e]of Object.entries({
  detail:[692,928,1186,422,680,690],R35:[692,928,1184,422,678,690],R36:[700,966,1222,408,664,698]})){
  const q=k==='R36'?s.trial.direct.R36:s.direct[k];
  eq([q.cases,q.axes,q.intervals,q.vectorCases,q.vectorIntervals,q.spanCases],e);
  eq(q.firstZero,q.intervals);
 }
 const sc=v=>[v.shared,v.bothClear,v.fromDetail,v.fromTrial,v.both,v.missed];
 eq(sc(s.direct),[72,64,30,26,6,22]);
 eq(sc(s.sway),[48,44,18,26,8,12]);
 eq(sc(s.trial.direct),[54,52,40,20,10,4]);
 eq([s.trial.direct.newlyFlagged,s.trial.direct.cleared],[8,0]);
 const rr=[...intervals36(p)];
 const ids=rr.map(v=>v.method+'|'+axisKey(v));
 eq(ids.length,new Set(ids).size);
 for(const row of p.rows){
  for(const trial of ['detail','R35','R36'])for(const k of ['direct','sway']){
   const q=row[trial][k];
   for(const a of [...q.My,...q.Mz]){
    assert.ok(a.zero&&a.amount>0&&a.start<=a.x&&a.x<=a.end);
    close(a.amount,Math.abs(a.after)-1.4*Math.abs(a.before));
   }
  }
 }
 return {intervals:ids.length,identity:digest(ids)};
}
function readIntervals(path){
 const bytes=readFileSync(path),[header,...lines]=bytes.toString('utf8').trim().split(/\r?\n/);
 eq(header,'trial,combo,member,kind,index,startM,endM,area');
 const items=new Map();
 for(const l of lines){
  const r=l.split(',');eq(r.length,8);
  const [trial,combo,member,kind,index,a,b,area]=r;
  const key=axisKey({trial,combo,member,kind,index,area});
  assert.ok(!items.has(key)&&a.trim()&&b.trim()&&Number(a)<Number(b));
  items.set(key,[Number(a),Number(b)]);
 }
 return {items,sha256:sha(bytes)};
}
function compareIntervals(position,src,prefix){
 const {items,sha256}=readIntervals(join(dir,prefix+src+'.csv'));
 const trials=prefix?['R36']:['detail','R35'],keys=[];
 let maxM=0;
 for(const x of intervals36(position,trials)){
  if(x.method!=='direct')continue;
  const id=axisKey(x),v=items.get(id);
  assert.ok(v,id);
  items.delete(id);keys.push(id);
  const tol=src==='opensees'?1e-7:6e-6;
  close(v[0],x.startM,tol);close(v[1],x.endM,tol);
  // Even a sub-micrometre interval must overlap its independent counterpart.
  assert.ok(Math.max(x.startM,v[0])<Math.min(x.endM,v[1]),id);
  maxM=Math.max(maxM,Math.abs(x.startM-v[0]),Math.abs(x.endM-v[1]));
 }
 eq(items.size,0);
 return {trials,sha256,identity:digest(keys),intervals:keys.length,maxBoundaryMm:maxM*1000};
}
function compareOffset(o,short){
 const bytes=readFileSync(join(dir,'offset-'+short+'.json'));
 const src=JSON.parse(bytes);
 eq(src.trialSHA256,RC36_HASH);
 eq(src.solver,short==='ops'?'opensees':'scipy');
 const index=new Map(src.probes.map(w=>[probeKey(w),w]));
 eq(index.size,400);eq(src.probes.length,index.size);
 const errors={offsetMM:0,firstKNm:0,secondKNm:0};
 for(const r of o.probes){
  const id=probeKey(r),s=index.get(id);assert.ok(s,id);index.delete(id);
  for(const k of Object.keys(errors)){
   close(r[k],s[k],k==='secondKNm'?1e-6:1e-7);
   errors[k]=Math.max(errors[k],Math.abs(r[k]-s[k]));
  }
  for(const [k,value]of [['five',1.05],['over14',1.4]])
   eq(r[k],endMoment(s.firstKNm,s.secondKNm,value).exceeds);
 }
 eq(index.size,0);
 return {sha256:sha(bytes),errors,count:400};
}
function main(){
 controls();
 const p=bind36('position',compare36()),o=offset36();
 const ids=rowsCheck(p),s=o.summary;
 eq([s.seismic,s.zero.targets,s.zero.combinations,s.zero.five,s.zero.over14,
  s.rounded.targets,s.rounded.five,s.rounded.over14],[20,200,12,200,200,200,104,52]);
 const packet={schema:'rc36-position-check-v1',trial:RC36_HASH,designTransferAllowed:false,
  sourceRowsReclassified:0,...ids,offsetKeys:digest(o.probes.map(x=>probeKey(x)+'|'+x.five+'|'+x.over14))};
 // CI replays every coordinate and probe from the stored independent
 // solver output. The identity digest alone cannot detect a moving root.
 for(const [source,short]of [['opensees','ops'],['scipy','sci']]){
  packet[source]={reference:compareIntervals(p,source,''),trial:compareIntervals(p,source,'trial-'),
   perturbation:compareOffset(o,short)};
 }
 if(mode==='--external'){
  if(out)writeFileSync(out,JSON.stringify(packet,null,2)+'\n',{flag:'wx'});
 }else{
  const record=JSON.parse(readFileSync(new URL('../../verification/evidence/rc36/external.json',import.meta.url)));
  eq(Object.keys(packet).sort(),Object.keys(record).sort());
  for(const [k,v]of Object.entries(packet))if(!['opensees','scipy'].includes(k))eq(v,record[k]);
  for(const s of ['opensees','scipy']){
   const {reference:r,trial:t,perturbation:d}=record[s];
   eq([r.intervals,t.intervals,d.count],[3728,1886,400]);
   for(const name of ['reference','trial']){
    const {maxBoundaryMm:a,...fresh}=packet[s][name],{maxBoundaryMm:b,...archived}=record[s][name];
    eq(fresh,archived);close(a,b,1e-6);
   }
   const {errors,...offset}=packet[s].perturbation;
   eq(offset,{sha256:d.sha256,count:400});
   eq(Object.keys(errors).sort(),Object.keys(d.errors).sort());
   for(const k of Object.keys(errors)){
    close(errors[k],d.errors[k],1e-8);
    assert.ok(d.errors[k]>=0&&d.errors[k]<=(k==='secondKNm'?1e-6:1e-7));
   }
   for(const [j,keys]of [[r,['detail','R35']],[t,['R36']]]){
    eq(j.identity,digest([...intervals36(p,keys)].filter(x=>x.method==='direct').map(axisKey)));
    assert.ok(j.maxBoundaryMm>=0&&j.maxBoundaryMm<=(s==='opensees'?.0001:.006));
   }
   assert.ok(d.errors.secondKNm>=0&&d.errors.secondKNm<=1e-6);
  }
 }
 console.log(JSON.stringify(packet));
}
assert.ok(mode==='--check'&&process.argv.length===3||mode==='--book'&&process.argv.length===4||
 mode==='--external'&&[4,5].includes(process.argv.length),'--check | --book NEW_DIRECTORY | --external DIR [NEW.json]');
if(mode==='--book')book();else main();
