// Independent, zero-download cross-check of two archived solver exports.
// Intersections compare the SAME local axis at the SAME i-end distance.
// Positive length only. Neither vector intervals nor rounding affect counts.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
const eq=assert.deepStrictEqual;
const read=file=>readFileSync(new URL('../../verification/evidence/rc36/'+file,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');
const pins={
 'ALT4-opensees.csv':'58960930ad52609abfb2a5c48c224662db3e8c0813d1e5249e871824b604ac71',
 'ALT4-scipy.csv':'e3b18704ea6fb6be1befd77c5a358522fe31aa5e1afad752a09f259b641ad0c8',
 'opensees.csv':'e1ad5edb0945ef1e97962875fc573300adf290a6dde8ef85763ec26950c40e82',
 'scipy.csv':'3873635a8e65c59b5b011e8439aa7df722e2c18c5400f235b29f65ea6a20de65',
 'ALT3-opensees.csv':'7721de0772cd24ea4a6f290537da7b3b0d9a0fed48ca8f666ef35a9125bd00a1',
 'ALT3-scipy.csv':'67431b92433ae4250a085e766587da798151da2d8e22fbc276a67aecd3b90f65'
};
const models=['detail','R35','ALT3','ALT4'];
function load(solver){
 const out=new Map();
 for(const prefix of ['','ALT3-','ALT4-']){
  const file=prefix+solver+'.csv',bytes=read(file);
  eq(hash(bytes),pins[file],file);
  const [head,...lines]=bytes.toString('utf8').trimEnd().split(/\r?\n/);
  eq(head,'trial,combo,member,kind,index,startM,endM,area');
  eq(lines.length,prefix==='ALT4-'?1828:prefix?1840:3728);
  for(const line of lines){
   const cols=line.split(',');
   eq(cols.length,8);
   const [model,combo,member,axis,n,start,end,area]=cols;
   assert.ok(prefix?model+'-'===prefix:['R35','detail'].includes(model));
   assert.match(combo,/^((MIN|MAX)-[EW][XY]-[NP]|ULS-G[12])$/);
   assert.match(member,/^(C[1-3][01][012]|BX[1-3][012]|BY[1-3][01][01])$/);
   assert.ok(['My','Mz','vector'].includes(axis)&&['i','span','j'].includes(area));
   const a=Number(start),b=Number(end);
   assert.ok(start&&end&&Number.isFinite(a)&&Number.isFinite(b)&&0<=a&&a<b);
   if(axis==='vector')continue;
   const key=member+'|'+combo;
   if(!out.has(key))out.set(key,{member,combo,detail:[],R35:[],ALT3:[],ALT4:[]});
   const list=out.get(key)[model],siblings=list.filter(x=>x.axis===axis);
   eq(n,String(1+siblings.length));
   assert.ok(!siblings.length||a>=siblings.at(-1).b);
   list.push({axis,n,area,a,b});
  }
 }
 return out;
}
function overlap(left,right){
 const segments=[];
 for(const x of left)for(const y of right){
  if(x.axis!==y.axis)continue;
  const l=Math.max(x.a,y.a),r=Math.min(x.b,y.b);
  if(l<r)segments.push(x.axis+'-'+x.n+'-'+y.n);
 }
 return segments.sort();
}
function compare(left,right){
 eq(left.length,right.length);
 let error=0;
 for(let i=0;i<left.length;i++){
  const x=left[i],y=right[i];
  eq([x.axis,x.n,x.area],[y.axis,y.n,y.area]);
  assert.ok(overlap([x],[y]).length===1,'disjoint solver intervals');
  error=Math.max(error,Math.abs(x.a-y.a),Math.abs(x.b-y.b));
 }
 return error*1000;
}
function controls(){
 const a={axis:'My',n:'1',a:1,b:2,area:'span'},z={...a,a:2,b:3};
 eq(overlap([a],[z]),[]);
 eq(overlap([a],[{...a,axis:'Mz'}]),[]);
 eq(overlap([a],[{...z,a:2-Number.EPSILON}]),['My-1-1']);
 assert.throws(()=>compare([a],[z]));
 assert.throws(()=>compare([a],[{...a,area:'j'}]));
 assert.throws(()=>compare([a],[{...a,axis:'Mz'}]));
 assert.throws(()=>compare([a],[]));
}
// A diagnostic for undersampling. Use the frozen centreline spans, not
// clear spans. Only a sample strictly inside an open interval can count.
function distribution(table,tag){
 const b={one:0,two:0},c={My:0,Mz:0,both:0,single:0},hits=new Set(),spans=new Set();
 const byId=new Map();
 for(const [id,row] of table){
  const list=row[tag];if(!list.length)continue;
  const col=row.member[0]==='C';
  const length=col?(row.member[1]==='1'?3.6:3):row.member[1]==='X'?4.6:3.4;
  const axes=new Set(list.map(q=>q.axis));
  if(col){
   eq(list.length,axes.size);
   for(const k of axes)c[k]++;
   c[axes.size===2?'both':'single']++;
  }else{
   eq([...axes],['Mz']);
   assert.ok([1,2].includes(list.length));
   b[list.length===1?'one':'two']++;
  }
  for(const {a,b,area} of list){
   assert.ok(a>=0&&b<=length+1e-10);
   if(area==='span')spans.add(id);
   for(let i=0;i<=8;i++)if(a<i*length/8&&i*length/8<b)hits.add(id);
  }
  byId.set(id,[...axes].sort().join(','));
 }
 return {b,c,byId,hits:[...hits].sort(),span:spans.size};
}
function census(table){
 const a=distribution(table,'R35'),b=distribution(table,'ALT3');
 let changed=0;
 for(const [id,v]of b.byId){
  const original=a.byId.get(id);
  assert.ok(original&&v.split(',').every(axis=>original.split(',').includes(axis)));
  if(original!==v)changed++;
 }
 const skim=r=>({beams:r.b,columns:r.c,span:r.span,sampled:r.hits});
 return {R35:skim(a),ALT3:skim(b),ALT4:skim(distribution(table,'ALT4')),changed};
}
function trace(){
 controls();
 const ops=load('opensees'),sci=load('scipy');
 const keys=[...ops.keys()].sort();
 eq(keys,[...sci.keys()].sort());
 eq(keys.length,692);
 const partitions=census(ops);eq(partitions,census(sci));
 const {R35:r,ALT3:t,changed}=partitions;
 eq([r.beams,t.beams],[{one:122,two:256},{one:120,two:258}]);
 eq([r.columns,t.columns],[{My:252,Mz:298,both:236,single:78},{My:240,Mz:284,both:214,single:96}]);
 eq([r.span,t.span,r.sampled.length,t.sampled.length,changed],[690,688,6,2,22]);
 const records=[],changes=[],counts=models.map(()=>0),errors=models.map(()=>0);
 eq(partitions.ALT4.beams,{one:122,two:256});
 eq(partitions.ALT4.columns,{My:240,Mz:280,both:212,single:96});
 eq([partitions.ALT4.span,partitions.ALT4.sampled.length],[686,4]);
 const alt4={same:0,moved:0,changes:[],overlapWithAlt3:0};
 const caption=(length,overlap)=>length?(overlap?'동일축 겹침':'위치·축 변동'):'대안 한정 해소';
 let same=0,prior=0;
 for(const id of keys){
  const x=ops.get(id),y=sci.get(id);
  assert.ok(x.detail.length&&x.R35.length,'unmatched original '+id);
  const gaps=models.map((k,i)=>{
   counts[i]+=x[k].length;
   const v=compare(x[k],y[k]);
   errors[i]=Math.max(errors[i],v);
   return v;
  });
  const signatures=z=>[overlap(z.detail,z.R35),overlap(z.R35,z.ALT3),overlap(z.R35,z.ALT4),overlap(z.ALT3,z.ALT4)];
  const [orig,alt,altFour,shared]=signatures(x);
  eq(signatures(y),[orig,alt,altFour,shared],id);
  if(!x.ALT4.length)alt4.changes.push(id);
  else if(altFour.length)alt4.same++;else alt4.moved++;
  if(shared.length)alt4.overlapWithAlt3++;
  if(orig.length)prior++;
  if(alt.length)same++;
  if(!x.ALT3.length)changes.push(id);
  const status=x.ALT3.length?(x.ALT4.length?(alt.length?2:3):1):0;
  const widths=list=>list.map(v=>v.axis+' '+v.area+' '+((v.b-v.a)*1000).toPrecision(9)).join(' / ');
  records.push({id,status,line:[x.member,x.combo,caption(x.ALT3.length,alt.length),caption(x.ALT4.length,altFour.length),
   +!!orig.length,+!!alt.length,+!!altFour.length,
   widths(x.R35),widths(y.R35),widths(x.ALT3),widths(y.ALT3),widths(x.ALT4),widths(y.ALT4),
   ...gaps.map((v,i)=>x[models[i]].length?v.toPrecision(7):''),'원안 NG 유지','미채택'].join(',')});
 }
 eq(counts,[1186,1184,1160,1154]);
 eq([alt4.same,alt4.moved,alt4.overlapWithAlt3],[84,602,88]);
 eq(alt4.changes,[...changes,'C301|MAX-EX-P','C311|MAX-EX-N']);
 eq(changes,['C101|MIN-EX-P','C111|MIN-EX-N','C201|MIN-EX-P','C211|MIN-EX-N']);
 eq([prior,same],[72,78]);
 records.sort((a,b)=>a.status-b.status||(a.id<b.id?-1:a.id>b.id?1:0));
 const head='부재,기본조합,ALT3 또는 FIT36 직접해,ALT4 직접해,기준상세와 R35 겹침,R35와 ALT3 겹침,R35와 ALT4 겹침,R35 OpenSees 폭_mm,R35 SciPy 폭_mm,ALT3 OpenSees 폭_mm,ALT3 SciPy 폭_mm,ALT4 OpenSees 폭_mm,ALT4 SciPy 폭_mm,기준상세 경계차_mm,R35 경계차_mm,ALT3 경계차_mm,ALT4 경계차_mm,원안,대안';
 const lines=[head,...records.map(r=>r.line)];
 for(const line of lines){
  eq(line.split(',').length,19);
  assert.doesNotMatch(line,/(^|,)[=+\-@]|NaN|undefined|Infinity/);
 }
 const csv='\ufeff'+lines.join('\n')+'\n';
 return {csv,summary:{schema:'rc36-independent-trace-v1',memberCases:keys.length,
  models,intervals:counts,partitions,alt4,prior,same,moved:keys.length-same-changes.length,changes,maxBoundaryDifferenceMm:errors,
  sourceRowsReclassified:0,designTransferAllowed:false,sha256:hash(csv)}};
}
const [mode,file,...extra]=process.argv.slice(2);
assert.ok(!extra.length&&(mode==='--check'&&!file||mode==='--export'&&file),'--check | --export NEW_CSV');
const {csv,summary}=trace();
if(mode==='--check')eq(read('trace-692.csv').toString('utf8'),csv);
else writeFileSync(file,csv,{flag:'wx'});
console.log(JSON.stringify(summary));
