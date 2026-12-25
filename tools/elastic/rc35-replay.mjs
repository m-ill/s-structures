// Replay the production path without a browser or an installed external solver.
// Compare identities before numerical bounds. Tied maxima may occur at mirrored ends.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {review35} from '../../src/design/rc31/rc35Review.js';
import {stations35} from '../../src/design/rc31/rc35Deep.js';
import {scan35} from '../../src/design/rc31/rc35Intervals.js';
import {bind35,endEvents,packet35,csv35} from '../../src/design/rc31/rc35Results.js';
import {matches35} from '../../src/ui/rc35/overview.js';
import {report35} from '../../src/report/danb/rc35Report.js';

const hash=rows=>createHash('sha256').update(JSON.stringify(rows.sort())).digest('hex');
const simple=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v===null||typeof v!=='object'));
const dual=f=>Object.fromEntries(['direct','sway'].map(k=>[k,f(k)]));
const range=(rows,k)=>[Math.min(...rows.map(g=>g[k])),Math.max(...rows.map(g=>g[k]))];

function identities(r){
 const five=[],stations={direct:[],sway:[]},endFlags=[],storyFlags=[];
 for(const c of r.cases){
  for(const s of c.stories){
   storyFlags.push([c.comboId,c.offset,s.story,s.direction,s.route,s.qReason,s.Q!==null].join('|'));
   for(const col of s.columns)for(const i of [0,1]){
    if(col.overFive[i])five.push([c.comboId,c.offset,col.memberId,col.axis,'ij'[i]].join('|'));
   }
  }
  for(const m of c.members)for(const a of m.axes)for(const method of ['direct','sway']){
   const {zones,ends}=scan35(m.length,a.first,method==='direct'?a.mesh:a.amplified,a.udl);
   assert.deepEqual(ends,a[method].ends);
   assert.equal(zones.length,a[method].intervals);
   const tag=[c.comboId,c.offset,m.memberId,a.axis];
   for(const [i,z] of zones.entries()){
    const physical=z.start<=1e-12&&ends[0]||z.end>=m.length-1e-12&&ends[1];
    stations[method].push([...tag,i+1,z.zero,physical].join('|'));
   }
   for(const i of [0,1])if(ends[i])endFlags.push([...tag,method,'ij'[i]].join('|'));
  }
 }
 assert.equal(five.length,r.summary.five);
 for(const k of Object.keys(stations))assert.equal(stations[k].length,r.summary[k].intervals);
 return {intervalIdentitySha256:hash(stations.direct),columnFiveIdentitySha256:hash(five),
  swayIdentitySha256:hash(stations.sway),endIdentitySha256:hash(endFlags),storyIdentitySha256:hash(storyFlags)};
}

function splitEvidence(s){
 if(!s)return null;
 const layer=f=>({...simple(f),counts:f.nominal.counts,governing:f.governing});
 return {...simple(s),top:layer(s.top),bottom:layer(s.bottom)};
}
function foundation(f){
 const full={...simple(f),...dual(k=>simple(f[k]))};
 for(const k of ['sensitivity','shifted'])full[k]=f[k]?simple(f[k]):null;
 if(f.witness){
  const w=f.witness;
  full.witness={...simple(w),options:w.options.map(x=>({...simple(x),split:splitEvidence(x.split),
   ...dual(k=>({...simple(x.results[k]),ratios:x.results[k].checks.map(c=>c.ratio),
    failed:x.results[k].checks.filter(c=>!c.met).map(c=>c.key)}))}))};
 }
 return full;
}

export function snapshot(r,d=null){
 bind35(r,d);
 assert.ok(matches35(r),'intro reference');
 const {summary:s,geometry:g}=r;
 const envelope=a=>({...simple(a),maxEndRatio:a.maxEndRatio?.ratio??null,
  maxExcess:a.maxExcess?.excess??null});
 const groups=Object.fromEntries(Object.entries(r.groups).map(([group,q])=>
  [group,{cases:q.cases,five:q.five,memberCases:q.memberCases,...dual(k=>simple(q[k]))}]));
 const frame={schema:'rc35-replay-v1',...simple(r),...identities(r),groups,
  geometry:{axes:g.length,shortUnbraced:g.filter(j=>j.shortUnbraced).length,
   k:range(g,'k'),lu:range(g,'lu'),slenderness:range(g,'slenderness'),pc8:range(g,'pc8')},
  summary:{...simple(s),...dual(k=>envelope(s[k])),sensitivity:s.sensitivity,strength:s.strength},
  foundation:foundation(r.foundation)};
 const station=d?{...simple(d),geometryTrial:d.geometryTrial,summary:{
  ...dual(k=>simple(d.summary[k])),deltaS7:d.summary.deltaS7,deltaCenter:d.summary.deltaCenter}}:null;
 return {frame,station};
}

export function compare(a,b,path='replay'){
 if(typeof b==='number'){
  assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=1e-9+1e-8*Math.abs(b),path+' '+a+' vs '+b);
 }else if(b&&typeof b==='object'){
  assert.equal(Array.isArray(a),Array.isArray(b),path);
  assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);
  for(const k of Object.keys(b))compare(a[k],b[k],path+'.'+k);
 }else assert.equal(a,b,path);
}

export function checkFive(r,stat){
 const ref=JSON.parse(readFileSync(new URL('../../verification/evidence/rc35/five-'+r.trial+'.json',import.meta.url)));
 const {ends:e,drifts:{zero:z}}=ref;
 assert.equal(ref.sourceHash,r.sourceHash);
 assert.equal(stat.pairs,e.tested);
 assert.equal(stat.restraintBasis,'direct');
 assert.equal(stat.uniquePrimary,e.either);
 assert.equal(stat.events.length,e.anyFour);
 const fields={direct:'direct',sway:'deltaS',ei7:'deltaS7',center:'deltaCenter'};
 for(const [key,target]of Object.entries(fields)){
  const hits=stat.events.filter(v=>v[key]);
  const expected=e.over[target];
  assert.equal(hits.length,expected);
  assert.equal(hash(hits.map(v=>[v.comboId,v.offset,v.memberId,v.axis,v.end].join('|'))),ref.ids[target]);
  assert.deepEqual(stat.totals[key],{over:expected,alsoDirect:e.intersections.direct[target],zeroShear:e.atVuZero[target]});
  for(const [other,name]of Object.entries(fields)){
   assert.equal(hits.filter(v=>v[other]).length,e.intersections[target][name]);
  }
  for(const field of ['over','alsoDirect','zeroShear']){
   assert.equal(stat.byStory.reduce((a,v)=>a+v.totals[key][field],0),stat.totals[key][field]);
  }
 }
 assert.deepEqual(stat.drift,{thresholdM:1e-10,zeroShear:z.tested,horizontalOnly:z.delta0,
  gravityOnly:z.gravity,combined:z.total,combinedOnly:z.onlyAfterGravity});
}

export function checkExports(r,d){
 const s=r.summary,packet=packet35(r,d);
 assert.equal(packet.designTransferAllowed,false);
 assert.deepEqual(packet.ends,endEvents(r));
 checkFive(r,packet.fivePercent);
 assert.equal(packet.stations!==null,!!d);
 assert.equal(packet.groundVerified,false);
 const b=JSON.stringify(packet);
 assert.ok(!b.includes('NaN')&&!b.includes('Infinity')&&b.length<150000);
 const rows={columns:7200,ends:15600,bases:1200};
 if(d)rows.cuts=s.direct.intervals+s.sway.intervals;
 else assert.throws(()=>csv35(r,null,'cuts'),/CSV_SELECTION/);
 for(const [kind,n]of Object.entries(rows)){
  const csv=csv35(r,d,kind);
  assert.ok(csv.startsWith('\ufeff')&&!/NaN|Infinity|undefined/.test(csv),kind);
  const data=csv.split('\r\n');
  assert.equal(data.length,n+2,kind);
  if(kind==='cuts'){
   const head=data[0].replace(/^\ufeff/,'').split(',').map(t=>t.slice(1,-1));
   const ix=key=>{const i=head.indexOf(key);assert.ok(i>=0,key);return i;};
   const method=ix('해석'),cap=ix('휨내력_kNm'),count=ix('국부평형해수'),fix=ix('초기평형오차보정'),
    weaker=ix('초기평형해보다낮은내력'),ratio=ix('단면비'),my=ix('My_kNm'),mz=ix('Mz_kNm');
   const values=data.slice(1,-1).map(line=>line.split(','));
   for(const k of ['direct','sway']){
    const cuts=values.filter(a=>a[method]==='"'+k+'"'),s=packet.stations.summary[k];
    assert.equal(cuts.length,s.intervals);
    assert.equal(cuts.filter(a=>Number(a[count])>1).length,s.multipleCuts);
    assert.equal(cuts.filter(a=>a[fix]==='"true"').length,s.recoveredCuts);
    assert.equal(cuts.filter(a=>a[weaker]==='"true"').length,s.lowerCuts);
    assert.equal(cuts.filter(a=>a[cap]==='').length,s.axialCuts);
    assert.ok(cuts.every(a=>a.length===head.length&&
     (Number(a[count])>0?Math.abs(Number(a[ratio])-Math.hypot(+a[my],+a[mz])/Number(a[cap]))<1e-10:
     a[cap]===''&&Math.hypot(+a[my],+a[mz])<=1e-9)));
   }
   const bad=structuredClone(d),cut=bad.cases[0].direct.rows.flatMap(m=>m.cuts).find(z=>z.momentCapacity>0);
   assert.ok(cut);
   cut.momentCapacity=0;
   assert.throws(()=>bind35(r,bad),/SECTION_EQUILIBRIUM/);
   assert.throws(()=>bind35(r,{...d,summary:{...d.summary,sway:{...d.summary.sway,
    lowerCuts:d.summary.sway.lowerCuts+1}}}),/SECTION_EQUILIBRIUM/);
  }
  if(kind==='columns'){
   const titles=data.shift().replace(/^\ufeff/,'').split(',').map(x=>x.slice(1,-1));
   const columns=data.filter(Boolean).map(row=>row.split(','));
   for(const [name,k]of [['직접5%초과','direct'],['주확대5%초과','sway'],['EI7_5%초과','ei7'],['중심선_5%초과','center']]){
    const index=titles.indexOf(name);
    assert.ok(index>=0&&columns.every(row=>row.length===titles.length&&['"true"','"false"'].includes(row[index])),name);
    assert.equal(columns.filter(row=>row[index]==='"true"').length,packet.fivePercent.totals[k].over);
   }
  }
 }
 const report=report35(r,d);
 assert.ok(report.ok&&!report.designTransferAllowed&&!report.fabricationApproved);
 const html=report.pages.join('');
 assert.equal(report.pages.length,({detail:9,S40:8,C675:7,R35:9})[r.trial]+(d?2:0));
 assert.ok(html.includes(r.sourceHash)&&!/(NaN|undefined|Infinity)/.test(html));
}

if(import.meta.main){
 const args=process.argv.slice(2);
 assert.ok(['--frame','--full'].includes(args[0])&&args.length<=2,'--frame|--full [detail|S40|C675|R35]');
 if(!args[1]){
  // Keep four long-running analyses separate, including their solver heaps.
  // A failed child always fails the command. There is no automatic retry.
  for(const trial of Object.keys(RC35_FRAMES)){
   const child=spawnSync(process.execPath,[...process.execArgv,process.argv[1],args[0],trial],{stdio:'inherit',windowsHide:true});
   if(child.error)throw child.error;
   assert.equal(child.status,0,'RC35 '+trial+' stopped ('+(child.signal??child.status)+')');
  }
 }else{
  const trial=args[1];
  assert.ok(Object.hasOwn(RC35_FRAMES,trial));
  const ref=JSON.parse(readFileSync(new URL('../../verification/evidence/rc35/review-'+trial+'.json',import.meta.url)));
  const r=review35(trial);
  compare(snapshot(r).frame,ref.frame,trial);
  checkExports(r,null);
  console.log('RC35',trial,'100 combinations, 15600 ends, 1200 supports, DANB export');
  if(args[0]==='--full'){
   const d=stations35(trial);
   compare(snapshot(r,d).station,ref.station,trial);
   checkExports(r,d);
   console.log('RC35',trial,'station, transverse steel, joint and P-M-M replay');
  }
 }
}
