// Recompute the original 18 combinations. Member IDs alone cannot identify
// the critical section after changing dimensions and recomputing self-weight.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transfer35,transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {scan35,trace35} from '../../src/design/rc31/rc35Intervals.js';

const [mode,file]=process.argv.slice(2);
assert.ok((mode==='--check'&&process.argv.length===3)||
 (mode==='--csv'&&process.argv.length===4&&/\.csv$/i.test(file))||
 (mode==='--external'&&process.argv.length===5),'use --check, --csv NEW.csv or --external STATIONS_DIR CONTINUUM_DIR');
const methods=['direct','sway'];
const {min,max,abs}=Math;
const eq=(a,b)=>assert.deepStrictEqual(a,b);

function compare(left,right){
 // The intervals are open. Contact at a single boundary has no positive width.
 for(const list of [left,right]){
  assert.ok(list.length>0);
  for(const [i,{start,end}]of list.entries()){
   assert.ok(Number.isFinite(start)&&Number.isFinite(end)&&start<end);
   if(i)assert.ok(list[i-1].end<=start);
  }
 }
 const common=[];
 let gap=Infinity;
 for(const [i,a]of left.entries())for(const [j,b]of right.entries()){
  const start=max(a.start,b.start),end=min(a.end,b.end);
  if(end>start)common.push({i:i+1,j:j+1,start,end});
  gap=min(gap,max(0,start-end));
 }
 return {common,gap};
}

function test(){
 const one=(start,end)=>({start,end});
 const a=[one(1,2),one(3,4)];
 eq(region(one(1,2),one(1,2)),'순경간');
 assert.throws(()=>region(one(1,2),one(1.5,3)),/crosses/);
 eq(compare(a,[one(2,3)]),{common:[],gap:0});
 eq(compare(a,[one(2.25,2.75)]),{common:[],gap:.25});
 eq(compare(a,[one(1.5,4.5)]),{common:[
  {i:1,j:1,start:1.5,end:2},{i:2,j:1,start:3,end:4}],gap:0});
 eq(compare([one(3,4)],a).common,[{i:1,j:2,start:3,end:4}]);
 for(const bad of [[],[one(0,0)],[one(0,Infinity)],[one(NaN,3)],[one(0,2),one(1,3)]])
  assert.throws(()=>compare(a,bad));
}

// Detailing faces, not the axis-specific effective length used for buckling.
// An interval straddling a face would need splitting. Do not label it by
// its peak alone, or silently discard the part inside a panel.
function region(z,span){
 if(z.end<=span.start)return '시작 접합부';
 if(z.start>=span.end)return '끝 접합부';
 if(z.start>=span.start&&z.end<=span.end)return '순경간';
 throw Error('Interval crosses a detailing face');
}

function compute(trial){
 const model=studyFrame(trial),frame=frame35(model),solver=transferSolver(frame);
 const geometry=effectiveLengths(frame,sections35(model));
 const detail=seismicMembers(model);
 const panels=new Map(model.designDetails.connections.map(j=>[j.nodeId,j]));
 const combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo}).first;
 const cases=studyCases(model).filter(c=>c.offset===0);
 eq(new Set(cases.map(c=>c.comboId)).size,18);
 const rows=new Map();
 for(const c of cases){
  const analysis=solve35(frame,c);
  const stories=storyResults(frame,c,geometry,analysis,dead);
  const transfer=transfer35(frame,solver,analysis,stories);
  for(const member of trace35(frame,analysis,transfer)){
   const {memberId:id,length}=member;
   const {m,rt}=frame.slots.get(id);
   const reference={length,i:frame.nodes.get(m.n1),j:frame.nodes.get(m.n2),rotation:rt};
   const section=detail.get(id);
   const face=node=>{
    if(node.support==='fixed')return 0;
    const j=panels.get(node.id);
    return (section.column?j.jointPanelHeight:j.jointWidth)/2;
   };
   const span={start:face(reference.i),end:length-face(reference.j)};
   assert.ok(abs(span.end-span.start-section.clear)<1e-10);
   for(const axis of member.axes){
    const key=[c.comboId,id,axis.axis].join('|');
    assert.ok(!rows.has(key));
    const zones={};
    for(const method of methods){
     const field=method==='direct'?axis.mesh:axis.amplified;
     const r=scan35(length,axis.first,field,axis.udl);
     eq(r.zones.length,axis[method].intervals);
     eq(r.ends,[false,false]);
     assert.ok(r.zones.every(z=>z.zero&&z.start>=0&&z.end<=length&&z.x>=z.start&&z.x<=z.end&&z.amount>0));
     zones[method]=r.zones;
    }
    rows.set(key,{reference,span,zones,factors:c.combo.factors});
   }
  }
 }
 eq(rows.size,18*39*2);
 eq(frameHash(model),RC35_FRAMES[trial]);
 return rows;
}

const header=['해석','조합','부재','축','시작절점','끝절점','부재길이_m','기준구간수','R35구간수',
 ...['기준1','기준2','R35_1','R35_2'].flatMap(n=>[n+'_시작_m',n+'_끝_m',n+'_최대초과점_m',n+'_초과량_kNm']),
 '기준겹침순번','R35겹침순번','겹침시작_m','겹침끝_m','겹침폭_mm','가장가까운간격_mm','위치대조',
 '기준_순경간시작_m','기준_순경간끝_m','R35_순경간시작_m','R35_순경간끝_m',
 '기준1_범위','기준2_범위','R35_1_범위','R35_2_범위','겹침범위','판정'];
const fields=z=>z?[z.start,z.end,z.x,z.amount]:['','','',''];
const width=rows=>rows.reduce((s,z)=>s+(z.end-z.start)*1000,0);

function report(before,after,method,table){
 const ids=[],inventory=[],cases=new Set(),overlapCases=new Set();
 const clearBefore=new Set(),clearAfter=new Set(),lost=[];
 let oldCount=0,newCount=0,axes=0,columns=0,oldMm=0,newMm=0,commonMm=0;
 let oldClear=0,newClear=0,clearOverlap=0,clearColumns=0,minOverlap=Infinity,minGap=Infinity;
 for(const key of [...before.keys()].sort()){
  const a=before.get(key),b=after.get(key);
  eq(a.reference,b.reference);
  eq(a.factors,b.factors);
  const left=a.zones[method],right=b.zones[method];
  if(!left.length&&!right.length)continue;
  // This fixture has the same flagged axes before and after. Fail on changes.
  assert.ok(left.length&&right.length&&max(left.length,right.length)<=2);
  const [combo,member,axis]=key.split('|'),pair=combo+'|'+member;
  const {common,gap}=compare(left,right);
  // Labels and coordinates for ALL intervals, including the non-overlapping
  // ones. Only the regression signature is rounded, to one micrometre.
  const stamp=list=>[list.length,...list.flatMap(z=>[z.start,z.end,z.x].map(x=>Math.round(x*1e6)))];
  inventory.push([key,...stamp(left),...stamp(right)].join('|'));
  // This layout has at most one intersection per axis. Never truncate an extra one.
  assert.ok(common.length<=1);
  const [z]=common;
  const first=left.map(v=>region(v,a.span)),second=right.map(v=>region(v,b.span));
  const n1=first.filter(t=>t==='순경간').length,n2=second.filter(t=>t==='순경간').length;
  if(n1)clearBefore.add(pair);
  if(n2)clearAfter.add(pair);
  oldClear+=n1;newClear+=n2;
  if(left.length!==right.length)lost.push([key,...first,...second]);
  if(!z)minGap=min(minGap,gap*1000);
  if(z){
   minOverlap=min(minOverlap,width(common));
   eq(first[z.i-1],second[z.j-1]);
   assert.ok(abs(left[z.i-1].x-right[z.j-1].x)>1e-9);
   if(first[z.i-1]==='순경간'){
    clearOverlap++;
    if(member.startsWith('C'))clearColumns++;
   }
   ids.push([key,z.i,z.j].join('|'));
   overlapCases.add(pair);
   if(member.startsWith('C'))columns++;
  }
  cases.add(pair);
  axes++;oldCount+=left.length;newCount+=right.length;
  oldMm+=width(left);newMm+=width(right);commonMm+=width(common);
  const {i,j,length}=a.reference;
  table.push([method,combo,member,axis,i.id,j.id,length,left.length,right.length,
   ...fields(left[0]),...fields(left[1]),...fields(right[0]),...fields(right[1]),
   z?.i??'',z?.j??'',z?.start??'',z?.end??'',width(common),gap*1000,
   z?'겹침 있음':'겹침 없음',a.span.start,a.span.end,b.span.start,b.span.end,
   first[0],first[1]??'',second[0],second[1]??'',z?first[z.i-1]:'','검토 필요']);
 }
 const direct=method==='direct';
 eq([cases.size,axes,oldCount,newCount,ids.length,overlapCases.size,columns],
    direct?[692,928,1186,1184,72,72,22]:[474,514,622,620,48,48,0]);
 eq([oldClear,newClear,clearBefore.size,clearAfter.size,clearOverlap,clearColumns],
    direct?[1152,1152,690,690,64,18]:[588,588,456,456,44,0]);
 eq(clearBefore,clearAfter);
 eq(lost,[['MIN-EX-N|BX31|Mz','순경간','끝 접합부','순경간'],
          ['MIN-EX-P|BX31|Mz','시작 접합부','순경간','순경간']]);
 assert.ok(minOverlap>(direct ? .039 : .119)&&minGap>(direct ? .035 : .009));
 const mm=[oldMm,newMm,commonMm];
 const expected=direct?[1421.331088,1457.927073,89.982551]:[1418.198058,1499.420177,76.310924];
 assert.ok(mm.every((x,i)=>abs(x-expected[i])<.0001));
 // Sorted combination, member, axis, before and after interval numbers.
 // Check identities as well as totals. Indices are NOT used for pairing.
 const hash=values=>createHash('sha256').update(values.sort().join('\n')+'\n').digest('hex');
 eq(hash(inventory),direct?'a56598eed198e7955713936d1177beafc574346b5e1b919530d758683db9d86c':
                           '5457e4f52912a9c2a38c4990e211fd6c72cc91b17066f1f7997ed1c6743ba697');
 eq(hash(ids),direct?'9dffd88e5c7af60e87c2080211dedbd3e103cf7302d39f086f71f667a0a6e870':
                  'daa3ed7cd870550ecd09c65e3d30018400b61e790239a72ecb91a6a4024c8a16');
 console.log('RC35 interval overlap',method,JSON.stringify({memberCases:cases.size,axes,oldCount,newCount,
  positiveOverlap:overlapCases.size,columns,beams:ids.length-columns,oldMm,newMm,commonMm,
  clear:{oldClear,newClear,memberCases:clearBefore.size,clearOverlap,clearColumns},
  minOverlapMm:minOverlap,minGapMm:minGap,
  designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED'}));
}

// Optional local replay using the exact OpenSees and SciPy records whose
// digests are in the published continuum checks. No external data for sway.
function external(trial,rows){
 const reference=JSON.parse(readFileSync('verification/evidence/rc35/continuum-'+trial+'.json','utf8'));
 eq([reference.trial,reference.sourceHash],[trial,RC35_FRAMES[trial]]);
 function load(path,kind){
  const bytes=readFileSync(path);
  eq(createHash('sha256').update(bytes).digest('hex'),reference.sha256[kind]);
  return bytes.toString('utf8');
 }
 const stations=JSON.parse(load(join(file,trial+'-stations.json'),'stations'));
 eq([stations.trial,stations.mesh,stations.sourceHash],[trial,8,RC35_FRAMES[trial]]);
 const [header,...lines]=load(join(process.argv[4],trial+'-all.csv'),'intervals').trim().split(/\r?\n/);
 eq(header,'combo,offset,member,axis,index,startM,endM,peakM,firstKNm,secondKNm,excessKNm,firstZero,physicalEnd');
 const open=new Map(),continuum=new Map();
 for(const row of stations.rows){
  if(row.group!=='strength'||row.offset!==0)continue;
  const key=[row.comboId,row.memberId,row.axis].join('|');
  assert.ok(rows.has(key)&&!open.has(key));
  open.set(key,row.intervals);
  continuum.set(key,[]);
 }
 eq(open.size,rows.size);
 for(const line of lines){
  const [combo,offset,id,axis,index,start,end]=line.split(',');
  const key=[combo,id,axis].join('|');
  if(Number(offset)!==0||!continuum.has(key))continue;
  const list=continuum.get(key);
  eq(list.length+1,Number(index));
  list.push({start:Number(start),end:Number(end)});
 }
 for(const [source,map,limit]of [['OpenSees',open,1e-7],['SciPy',continuum,5e-6]]){
  let maxError=0,count=0;
  for(const [key,zones]of map){
   const original=rows.get(key).zones.direct;
   eq(original.length,zones.length);
   count+=zones.length;
   for(const [i,z]of zones.entries()){
    const {span}=rows.get(key);
    eq(region(z,span),region(original[i],span));
    for(const p of ['start','end'])maxError=max(maxError,abs(z[p]-original[i][p]));
   }
  }
  assert.ok(maxError<=limit);
  console.log(trial,source,count,'direct intervals, max boundary difference (mm)',maxError*1000);
 }
 return {open,continuum};
}

function checkExternal(before,after){
 const a=external('detail',before),b=external('R35',after);
 for(const src of ['open','continuum']){
  let checked=0,overlaps=0;
  for(const [key,left]of a[src]){
   if(!left.length)continue;
   const ids=(l,r)=>compare(l,r).common.map(z=>[z.i,z.j]);
   const pairs=ids(left,b[src].get(key));
   eq(pairs,ids(before.get(key).zones.direct,after.get(key).zones.direct));
   checked++;overlaps+=pairs.length;
  }
  eq([checked,overlaps],[928,72]);
 }
 console.log('OpenSees and SciPy: identical 72 direct overlap pairs, 928 affected axes checked.');
}

test();
const before=compute('detail'),after=compute('R35'),table=[header];
eq(new Set(before.keys()),new Set(after.keys()));
for(const method of methods)report(before,after,method,table);
eq(table.length,1443);
for(const row of table){
 eq(row.length,header.length);
 assert.ok(row.every(v=>typeof v==='number'?Number.isFinite(v):typeof v==='string'&&!/^[=+@-]|[\r\n\t,"]/.test(v)));
}
if(mode==='--external')checkExternal(before,after);
if(mode==='--csv')writeFileSync(file,'\ufeff'+table.map(r=>r.join(',')+'\r\n').join(''),{flag:'wx'});
