// A compact, replayable comparison of the RC35 eight-element app solver
// and the continuous SciPy benchmark. See docs/elastic/RC35-length.md.
// node tools/elastic/rc35-length-compare.mjs book TRIAL NEW_BOOK.json
// node tools/elastic/rc35-length-compare.mjs compare TRIAL REPORT.json ZONES.csv NEW.json
// node tools/elastic/rc35-length-compare.mjs check TRIAL REPORT.json ZONES.csv EXISTING.json
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {RC35_FRAMES,studyFrame,studyCases,extraFactors} from '../../src/design/rc31/rc35Models.js';
import {frame35,columnMoments,solve35} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths,amplification} from '../../src/design/rc31/rc35Limits.js';
import {physicalEnds} from '../../src/design/rc31/rc35Stories.js';
import {scan35} from '../../src/design/rc31/rc35Intervals.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';

const read=path=>readFileSync(path,'utf8');
const save=(path,data)=>writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
const digest=labels=>createHash('sha256').update(JSON.stringify(labels.sort())).digest('hex');
const {abs,max}=Math;

// Numerical comparison tolerances for this pair of interpolations only.
// Threshold classifications and zone identities still have to match exactly.
const caps={
 Gi:1e-11,Gj:1e-11,k:1e-11,lowerM:1e-11,upperM:1e-11,luM:1e-11,rM:1e-11,klOverR:1e-10,
 pc7KN:1e-6,pc8KN:1e-6,sumPuKN:1e-6,byColumnKN:1e-6,delta7:1e-11,delta8:1e-11,
 firstEndKNm:1e-6,secondEndKNm:1e-6,peakM:1e-8,boundaryM:1e-5,firstPeakKNm:1e-6,
 secondPeakKNm:5e-4,excessKNm:5e-4
};

function exportBook(trial,path){
 const model=studyFrame(trial);
 const fixtureVersion=trial==='detail'?'rc34-kds-candidate-v1':
                      trial==='R35'?'rc35-column-study-v1':'rc34-column-study-v1';
 const book=createProductBook(model,{fixtureVersion,title:'RC35 independent study'});
 assert.equal(frameHash(extractProductModel(JSON.stringify(book))),RC35_FRAMES[trial]);
 save(path,book);
}

function intervalTable(path){
 // The benchmark uses only sealed identifiers, numbers, and True/False.
 const lines=read(path).trim().split(/\r?\n/);
 const head=lines.shift();
 assert.equal(head,'combo,offset,member,axis,index,startM,endM,peakM,firstKNm,secondKNm,excessKNm,firstZero,physicalEnd');
 const names=head.split(','), table=new Map();
 for(const line of lines){
  const cells=line.split(',');
  assert.equal(cells.length,names.length);
  assert.ok(cells.every(c=>c.trim().length>0));
  const r=Object.fromEntries(names.map((h,i)=>[h,cells[i]]));
  for(const field of ['firstZero','physicalEnd']){
   assert.ok(['True','False'].includes(r[field]));
   r[field]=(r[field]==='True');
  }
  const id=[r.combo,+r.offset,r.member,r.axis,+r.index].join('|');
  assert.ok(!table.has(id),'duplicate interval '+id);
  table.set(id,r);
 }
 return table;
}

function comparator(errors){
 return (key,a,b)=>{
  const d=abs(a-b);
  assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&d<=caps[key],key+' mismatch '+a+' '+b);
  errors[key]=max(errors[key]??0,d);
 };
}

function geometry(frame,model,data,cmp){
 const geo=effectiveLengths(frame,sections35(model));
 assert.equal(data.axes.length,36);
 const ids=new Set();
 for(const g of geo){
  const row=data.axes.find(z=>z.member===g.memberId&&z.axis===g.direction);
  assert.equal(row.localAxis,g.axis);
  assert.equal(row.story,g.story);
  assert.equal(row.over22,!g.shortUnbraced);
  const values={Gi:g.lower.G,Gj:g.upper.G,k:g.k,rM:g.r,lowerM:g.lower.depth/2,upperM:g.upper.depth/2,
    luM:g.lu,klOverR:g.slenderness,pc7KN:g.pc7,pc8KN:g.pc8};
  for(const [field,x] of Object.entries(values))cmp(field,x,row[field]);
  ids.add(row);
 }
 assert.equal(ids.size,36);
 return Array.from({length:6},(_,i)=>{
  const group=geo.filter(g=>g.story===1+Math.floor(i/2)&&g.direction==='XY'[i%2]);
  assert.equal(group.length,6);
  return group;
 });
}

function checkLoads(stories,first,row,cmp){
 assert.equal(Object.keys(row.byColumn).length,18);
 assert.equal(row.sumPuKN.length,3);
 assert.equal(row.delta7.length,6);
 assert.equal(row.delta8.length,6);
 for(const [j,story] of stories.entries()){
  const sum=fn=>story.reduce((a,g)=>a+fn(g),0);
  const p=sum(g=>first.end.get(g.memberId)[0]);
  cmp('sumPuKN',p,row.sumPuKN[Math.floor(j/2)]);
  cmp('delta7',amplification(p,sum(g=>g.pc7)).delta,row.delta7[j]);
  cmp('delta8',amplification(p,sum(g=>g.pc8)).delta,row.delta8[j]);
  for(const g of story)cmp('byColumnKN',first.end.get(g.memberId)[0],row.byColumn[g.memberId]);
 }
}

function trace(frame,analysis,row,table,labels,warnings,cmp){
 const {first,direct,loads}=analysis;
 const counts={zones:0,axes:0,columnCases:0,beamCases:0,firstZero:0,columnEndOverFive:0,endOverLimit:0};
 assert.equal(Object.keys(row.memberEndsKNm).length,39);
 for(const e of frame.elements){
  const id=e.m.id,expected=row.memberEndsKNm[id];
  assert.equal(expected.length,8);
  const second=e.col?columnMoments(e,direct):null;
  let hit=false;
  for(const [j,axis] of ['My','Mz'].entries()){
   const w=!e.col&&axis==='Mz'?loads.udl.get(id):0;
   const one=physicalEnds(first.end.get(id),axis),two=physicalEnds(direct.end.get(id),axis);
   const scan=scan35(e.L,one,second?.[axis]??two,w);
   for(let i=0;i<2;i++){
    cmp('firstEndKNm',one[i],expected[2*j+i]);
    cmp('secondEndKNm',two[i],expected[4+2*j+i]);
    if(scan.ends[i])counts.endOverLimit++;
    if(e.col&&endMoment(one[i],two[i],1.05).exceeds){
     counts.columnEndOverFive++;
     const tag=[row.combo,row.offset,id,axis,'ij'[i]].join('|');
     const item=warnings.get(tag);
     assert.ok(item,tag);
     cmp('firstEndKNm',one[i],item.firstKNm);
     cmp('secondEndKNm',two[i],item.secondKNm);
     warnings.delete(tag);
    }
   }
   if(scan.zones.length){
    hit=true;
    counts.axes++;
   }
   for(const [n,z] of scan.zones.entries()){
    const tag=[row.combo,row.offset,id,axis,n+1].join('|');
    const item=table.get(tag);
    assert.ok(item,tag);
    assert.equal(item.firstZero,z.zero,tag);
    const end=scan.ends[0]&&z.start===0||scan.ends[1]&&abs(z.end-e.L)<1e-12;
    assert.equal(item.physicalEnd,end,tag);
    cmp('peakM',z.x,+item.peakM);
    cmp('boundaryM',z.start,+item.startM);
    cmp('boundaryM',z.end,+item.endM);
    cmp('firstPeakKNm',z.before,+item.firstKNm);
    cmp('secondPeakKNm',z.after,+item.secondKNm);
    cmp('excessKNm',z.amount,+item.excessKNm);
    labels.push([tag,z.zero,end].join('|'));
    counts.zones++;
    if(z.zero)counts.firstZero++;
    table.delete(tag);
   }
  }
  if(hit)counts[e.col?'columnCases':'beamCases']++;
 }
 for(const [name,n] of Object.entries(counts))assert.equal(row.directCounts[name],n,name);
 return counts;
}

function compare(trial,path,zones){
 const model=studyFrame(trial),frame=frame35(model),data=JSON.parse(read(path));
 assert.equal(data.version,'rc35-length-100-v1');
 assert.equal(data.trial,trial);
 assert.equal(data.sourceHash,frameHash(model));
 assert.equal(data.designTransferAllowed,false);
 assert.equal(data.sourceRowsReclassified,0);
 assert.equal(data.kAccepted,false);
 assert.equal(data.bracingAccepted,false);
 assert.equal(data.methodReviewRequired,true);
 assert.equal(data.status,'NOT_CHECKED');
 assert.deepEqual(data.additional,extraFactors(model));
 const errors={},cmp=comparator(errors);
 const table=intervalTable(zones),labels=[];
 const initial=data.continuous.endFive;
 const warnings=new Map(initial.map(r=>[[r.comboId,r.offset,r.memberId,r.axis,r.end].join('|'),r]));
 assert.equal(warnings.size,initial.length);
 const warningHash=digest(Array.from(warnings.keys()));
 const stories=geometry(frame,model,data,cmp),all=studyCases(model,true);
 assert.equal(all.length,100);
 assert.equal(data.loads.length,100);
 const groups={};
 let overLimit=0;
 for(const [i,input] of all.entries()){
  const row=data.loads[i];
  assert.equal(row.combo,input.comboId);
  assert.equal(row.offset,input.offset);
  const analysis=solve35(frame,input,8);
  checkLoads(stories,analysis.first,row,cmp);
  const counts=trace(frame,analysis,row,table,labels,warnings,cmp);
  const group=row.combo.startsWith('K')?(row.offset?'addedEccentric':'added'):(row.offset?'eccentric':'nominal');
  const result=groups[group]??={cases:0,overLimit:0};
  result.cases++;
  result.overLimit+=counts.columnCases+counts.beamCases;
  overLimit+=counts.columnCases+counts.beamCases;
  for(const [key,value] of Object.entries(counts))result[key]=(result[key]??0)+value;
 }
 assert.equal(warnings.size,0);
 assert.equal(table.size,0);
 assert.deepEqual(Object.keys(errors).sort(),Object.keys(caps).sort());
 assert.deepEqual(data.coverage,{cases:100,memberCases:3900,zones:labels.length,overLimit,
  originalCases:34,additionalCases:66});
 for(const [name,{cases,overLimit,...counts}] of Object.entries(groups)){
  const expected=data.continuous.groups[name];
  assert.equal(cases,expected.cases);
  assert.equal(overLimit,expected.memberCases);
  for(const [key,value] of Object.entries(counts))assert.equal(expected.counts[key],value,key);
 }
 const {patterns,point75Envelope}=data.virtualLoads;
 const [mesh4,mesh8]=data.convergence;
 assert.equal(mesh4.divisions,4);
 assert.equal(mesh8.divisions,8);
 assert.ok(mesh8.relativeError[1]<mesh4.relativeError[1]&&mesh8.relativeError[1]<1e-3);
 assert.ok(data.summary.firstRoot>0&&data.summary.firstRoot<=mesh8.minimumFactor);
 assert.ok(data.continuous.axialResidualKN<1e-9&&data.continuous.jointResidual<1e-7);
 const diagnostics={...data.summary,
  pc8PairedRoot:patterns.pc8KN.memberMax,point75PairedRoot:point75Envelope.firstRoot,
  mesh8MinimumRoot:mesh8.minimumFactor,mesh8RelativeError:mesh8.relativeError,
  mesh8ColumnEndErrors:data.continuous.columnEndMeshMaxError['8'],
  rc34ExceptionsChecked:data.references.checkedExceptions};
 return {
  version:'rc35-length-comparison-v1',trial,sourceHash:data.sourceHash,
  status:'NOT_CHECKED',methodReviewRequired:true,bracingAccepted:false,kAccepted:false,
  designTransferAllowed:false,sourceRowsReclassified:0,
  coverage:{...data.coverage,columnAxes:36,storyRows:600,endPairs:100*39*2*2},
  groups,intervalIdentitySha256:digest(labels),columnFiveIdentitySha256:warningHash,
  diagnostics,app8AbsoluteDifferences:errors
 };
}

function checkSnapshot(expected,actual){
 if(typeof expected==='number'){
  assert.ok(Number.isFinite(actual));
  // Machine-zero residuals can differ across BLAS and V8 builds.
  if(Number.isInteger(expected)&&Number.isInteger(actual))assert.equal(actual,expected);
  else assert.ok(abs(expected-actual)<=1e-9+1e-8*abs(expected),'snapshot '+expected+' '+actual);
 }else if(expected&&typeof expected==='object'){
  assert.equal(Array.isArray(expected),Array.isArray(actual));
  assert.deepEqual(Object.keys(expected).sort(),Object.keys(actual).sort());
  for(const [key,value] of Object.entries(expected))checkSnapshot(value,actual[key]);
 }else assert.equal(expected,actual);
}

const [mode,trial,...paths]=process.argv.slice(2);
assert.ok(Object.hasOwn(RC35_FRAMES,trial),'expected an RC35 trial');
if(mode==='book'){
 assert.equal(paths.length,1);
 exportBook(trial,paths[0]);
}else{
 assert.ok(['compare','check'].includes(mode)&&paths.length===3,'expected report, intervals and summary paths');
 const result=compare(trial,paths[0],paths[1]);
 if(mode==='compare')save(paths[2],result);
 else checkSnapshot(JSON.parse(read(paths[2])),result);
 console.log(trial,mode,result.coverage.endPairs,'physical end pairs,',result.coverage.zones,'zones');
}
