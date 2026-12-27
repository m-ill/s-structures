// Real fixed examples only. CSV export never reads a user Book.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {scopePair37} from '../../src/design/rc31/rc37Scope.js';
import {jointDetails37} from '../../src/design/rc31/rc37Joints.js';
import {strengthChecks37} from '../../src/design/rc31/rc37Strength.js';
import {faceCsv37,jointCsv37,memberCsv37,zoneCsv37} from '../../src/design/rc31/rc37Files.js';

const sha=v=>createHash('sha256').update(v).digest('hex');
const tally=(rows,key,value='TRUE')=>rows.filter(row=>row[key]===value).length;
const near=(a,b)=>assert.ok(Number.isFinite(+a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8);
function parse(args){
 const cap=args.at(-1)==='--with-strength';
 const [mode,dir,...other]=cap?args.slice(0,-1):args;
 assert.ok(!other.length&&(mode==='--check'&&dir===undefined||
  mode==='--export'&&dir&&!dir.startsWith('-')&&!existsSync(dir)),
  'rc37-files.mjs (--check | --export NEW_DIRECTORY) [--with-strength]');
 return {dir,cap};
}

function readTable(csv,n){
 const b=Buffer.from(csv,'utf8');
 assert.equal(b.subarray(0,3).toString('hex'),'efbbbf');
 assert.ok(csv.endsWith('\r\n')&&!/[\r\n]/.test(csv.replaceAll('\r\n','')));
 const lines=csv.slice(1,-2).split('\r\n'),head=lines.shift().split(',');
 assert.equal(new Set(head).size,head.length);
 assert.ok(head.every(k=>/^[a-z][a-z0-9_]*$/.test(k)));
 assert.equal(lines.length,n);
 return lines.map(line=>{
  const values=line.split(',');
  assert.equal(values.length,head.length);
  for(const v of values){
   assert.ok(!/^[\s=+@]/u.test(v)&&(!v.startsWith('-')||Number.isFinite(Number(v))));
  }
  const row=Object.fromEntries(head.map((k,i)=>[k,values[i]]));
  assert.deepEqual([row.review,row.design_transfer_allowed,row.fabrication_approved,
   row.source_rows_reclassified,row.engineering_qualification],
   ['설계·시공 미승인','FALSE','FALSE','0','NOT_ESTABLISHED']);
  return row;
 });
}
function build(q,d,full){
 const files=new Map();
 function add(name,content,n){
  const rows=readTable(content,n);
  for(const row of rows){
   assert.equal(row.j37_sha256,d.source);
   if(row.schedule_sha256)assert.equal(row.schedule_sha256,d.schedule);
   else assert.deepEqual([row.r35_sha256,row.pair_id],[q.original.source,q.identity]);
  }
  files.set('rc37-'+name+'.csv',{content,rows:n});
  return rows;
 }
 for(const [method,over,intervals]of [['direct',692,1184],['sway',474,620]]){
  const a=add('members-'+method,memberCsv37(q,method),702);
  const b=add('zones-'+method,zoneCsv37(q,method),intervals);
  assert.equal(new Set(a.map(r=>r.combo+'/'+r.member)).size,702);
  assert.equal(tally(a,'r35_over_14'),over);
  assert.equal(tally(a,'j37_over_14'),over);
  assert.equal(tally(a,'change','overlap'),q.change[method].overlap);
  assert.equal(tally(a,'change','relocated'),q.change[method].relocated);
  const byKey=new Map(q.proposed[method].ledger.map(r=>[r.combo+'/'+r.member,r]));
  for(const x of b){
   const v=byKey.get(x.combo+'/'+x.member).zones[x.zone-1];
   assert.equal(x.axis,v.axis);
   near(x.start_m,v.start);near(x.end_m,v.end);near(x.max_excess_m,v.x);
   assert.ok(+x.witness_m>v.start&&+x.witness_m<v.end&&+x.witness_ratio>1.4&&
    +x.witness_m1_knm!==0&&+x.witness_excess_knm>0);
   near(x.witness_ratio,Math.abs(v.witness.second/v.witness.first));
   for(const [t,stem]of [[v,''],[v.witness,'witness_']]){
    assert.equal(x[stem+'pm_status'],full?t.sectionStatus:'강도 미실행');
    assert.equal(x[stem+'pm_ratio'],full?String(t.capacityRatio):'');
   }
  }
 }
 const f=add('faces',faceCsv37(q),8);
 assert.equal(tally(f,'method','direct'),4);
 assert.equal(tally(f,'r35_over_14'),8);assert.equal(tally(f,'j37_over_14'),0);
 for(const x of f){
  near(x.r35_ratio,Math.abs(x.r35_m2_knm/x.r35_m1_knm));
  near(x.j37_ratio,Math.abs(x.j37_m2_knm/x.j37_m1_knm));
  assert.ok(+x.r35_ratio>1.4&&+x.j37_ratio<1.4);
 }
 const j=add('joints',jointCsv37(d),1010);
 assert.equal(tally(j,'individual_ct_screen','NG'),1010);
 assert.equal(tally(j,'compaction_waiver','FALSE'),1010);
 assert.equal(j.filter(v=>v.orthogonal_below_mm&&+v.orthogonal_below_mm<+v.individual_bar_limit_mm).length,944);
 assert.equal(tally(j,'interface_below'),30);
 assert.equal(tally(j,'alternate_below'),1004);
 assert.equal(tally(j,'kind','접합부'),216);
 assert.equal(new Set(j.map(t=>t.zone+'/'+t.level)).size,1010);
 const index=new Map([...d.columns,...d.panels].map(g=>[g.id,g]));
 for(const t of j){
  const g=index.get(t.zone),p=g.locations[t.level-1];
  near(t.z_mm,g.baseMm+p.zMm);near(t.governing_mm,p.governingMm);
  near(t.x_ct_z_mm,+t.z_mm+15.6);near(t.y_ct_z_mm,+t.z_mm-15.6);
  assert.equal(t.ct_shear_credit_kn,'0');
  for(const k of ['x','y']){
   near(t[k+'_provided_mm2'],633.5);
   near(t[k+'_required_mm2'],p.requiredMm2);
   near(t[k+'_ratio'],p.requiredMm2/633.5);
  }
 }
 return files;
}

function negatives(q,detail){
 let n=0;
 function reject(fn){assert.throws(fn);n++;}
 reject(()=>parse(['--export','.']));
 reject(()=>parse(['--check','extra']));
 reject(()=>memberCsv37(q,'both'));
 reject(()=>zoneCsv37({...q,designTransferAllowed:true}));
 reject(()=>faceCsv37({...q,identity:'expired'}));
 reject(()=>jointCsv37({...detail,creditedShearLegs:1}));
 const tampered=structuredClone(detail);
 tampered.summary.crossings.screen.compactionWaiver=true;
 reject(()=>jointCsv37(tampered));
 reject(()=>jointCsv37({...detail,originalFrame:true}));
 const tryRow=(fn,mutate)=>{
  const copy=structuredClone(q);mutate(copy);reject(()=>fn(copy));
 };
 tryRow(memberCsv37,v=>v.proposed.direct.ledger.pop());
 tryRow(memberCsv37,v=>v.proposed.direct.ledger[0].vector=!v.proposed.direct.ledger[0].vector);
 tryRow(zoneCsv37,v=>v.proposed.direct.ledger[0].zones[0].witness.second=NaN);
 tryRow(faceCsv37,v=>v.proposed.sway.rechecked.pop());
 tryRow(memberCsv37,v=>v.proposed.direct.ledger[0].combo='=1+1');
 const tryJoint=mutate=>{
  const copy=structuredClone(detail);mutate(copy);reject(()=>jointCsv37(copy));
 };
 tryJoint(v=>v.panels[0].locations[0].governingMm-=1);
 tryJoint(v=>v.proof.phases[0].paths[0].hookAtFirst=90);
 tryJoint(v=>v.joins[0].pitchMm+=1);
 tryJoint(v=>v.declaration.layout[0][2][0]++);
 // Synthetic test copies never enter the exported files. A ductility NG can
 // occur below unit demand/capacity. A legacy ratio cannot imply a pass.
 const test=structuredClone(q),z=test.proposed.direct.ledger[0].zones[0];
 const read=()=>readTable(zoneCsv37(test),1184)[0];
 Object.assign(z,{capacityRatio:.8,sectionStatus:'NG',sectionReason:'MINIMUM_TENSION_STRAIN_NOT_SATISFIED'});
 const r=read();
 assert.deepEqual([r.pm_status,r.pm_ratio,r.pm_reason],['NG','0.8',z.sectionReason]);
 for(const text of ['=1+1','+1','-1','@SUM(A1)','\t=1','\r\nfake','"quoted"','a,b','\uFEFF=1']){
  z.sectionReason=text;
  reject(()=>zoneCsv37(test));
 }
 delete z.sectionReason;delete z.sectionStatus;
 const old=read();assert.equal(old.pm_status,'판정 미기록');assert.equal(old.pm_ratio,'');
 return n;
}
function main(){
 const {dir,cap}=parse(process.argv.slice(2));
 const detail=jointDetails37(),check=cap?strengthChecks37(detail):null;
 const q=scopePair37(undefined,check?.observe),r=check?.finish();
 const original=sha(JSON.stringify([q,detail]));
 const files=build(q,detail,cap),rejected=negatives(q,detail);
 assert.equal(sha(JSON.stringify([q,detail])),original);
 const manifest={schema:'rc37-csv-v1',status:'REVIEW_REQUIRED',source:detail.source,
  reference:q.original.source,schedule:detail.schedule,pair:q.identity,
  designTransferAllowed:false,fabricationApproved:false,engineeringQualification:'NOT_ESTABLISHED',
  sourceRowsReclassified:0,ctShearKN:0,encoding:'UTF-8 BOM',lineBreak:'CRLF',negativeTests:rejected,
  sectionAnalysis:cap?'SAMPLED':'NOT_RUN',sectionFailures:cap?
   {direct:r.routes.direct.sections.failures,sway:r.routes.sway.sections.failures}:null,
  files:[...files].map(([file,{content,rows}])=>({file,rows,bytes:Buffer.byteLength(content),sha256:sha(content)}))};
 if(dir){
  mkdirSync(dir);
  for(const {file,sha256}of manifest.files){
   const path=join(dir,file);
   writeFileSync(path,files.get(file).content,{flag:'wx'});
   assert.equal(sha(readFileSync(path)),sha256);
  }
  writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 }
 console.log(JSON.stringify(manifest,null,2));
}
if(import.meta.main)main();
