// CI and local rebuild use the same checks, including independent Python
// actions and all 100 signed combinations. Never use an installed solver
// or download anything when reading an existing comparison.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {C39} from '../../src/design/rc39/model.js';
import {review39} from '../../src/design/rc39/review.js';
import {packet39,validate39,match39,archive39} from '../../src/design/rc39/packet.js';
import {mesh39} from './rc39-mesh.mjs';
import {writeNative39} from './rc39-native.mjs';

const near=(a,b,t=1e-7)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<t,a+' != '+b);
const max=(rows,f)=>Math.max(...rows.map(f));
const read=f=>readFileSync(f,'utf8').replaceAll('\r','').trim();
const src='src/design/rc39/reference.js';

export function build39(r,py,transfer,plate,mesh,rows,rigid,dense,mat,foundation){
 const archived=readFileSync('verification/evidence/rc39/solvers.json');
 assert.equal(createHash('sha256').update(archived).digest('hex'),archive39);
 const ext=JSON.parse(archived);
 for(const o of [py,transfer,mesh])assert.equal(o.source,C39);
 const a=Object.values(r.strength.routes);
 for(const [name,k] of [['columns','column'],['beams','beam']]){
  const probe=py[name];
  assert.equal(probe.count,a.reduce((s,v)=>s+v[k].ratio.count,0));
  for(const opt of ['stress','flow','pair','residual','closedOnly','spacing','threshold','shear','ratio'])
   near(probe[opt],max(a,v=>opt==='shear'?v[k+'Shear'].ratio:v[k][opt].ratio));
  near(probe.minD,Math.min(...a.map(v=>v[k].minD)));
  near(probe.Ve,max(a,v=>v[k].maxVe));
 }
 const g=r.strength.geometry.find(v=>v.column);
 near(py.columns.Pu2,g.threshold);near(py.columns.Pu10,g.free);
 near(py.columns.minPu-g.threshold,Math.min(...a.map(v=>v.column.minMargin)));
 const {counterexamples:examples,depthSensitivity:sens}=py.columns;
 assert.deepEqual(['old25','same25','shift25','free5'].map(t=>examples[t].over),[2720,0,2496,48]);
 const extra={};
 for(const method of ['direct','sway']){
  const {transfer:t}=r.strength.routes[method],v=transfer.results[method];
  const [,peak,count]=transfer.observed[method].reverse3;
  near(t.peakReverseKN,peak);assert.equal(t.reversed,count);
  assert.deepEqual(t.joint.map(b=>b.over),v.forced437.after);
  assert.deepEqual(t.allSteel.map(b=>b.over),v.forced437.counts);
  assert.deepEqual(t.reversalTrial.map(b=>b.over),[0,0,0]);
  assert.deepEqual(v.depth13.after,[0,48,0]);
  assert.deepEqual(v.jig4Depth13.after,[0,0,0]);
  assert.equal(transfer.sourceRowsReclassified,0);
  extra[method]={limits:transfer.reversal[method].reverse3[0],jig4:v.jig4Depth13.total,
   unrestrained:v.depth13.total,after:v.depth13.after,adverse:v.forced437.total};
 }
 for(const [k,x] of [['fy400','fy400'],['fy400Minus13','minus13'],['fixed437','allSteel']])
  for(let i=0;i<3;i++){
   const z=sens[k].boundVe;
   near(z.maxByFloor[i],max(a,p=>p.transfer[x][i].ratio));
   assert.equal(z.overByFloor[i],a.reduce((s,t)=>s+t.transfer[x][i].over,0));
  }
 assert.equal(dense.source,C39);
 assert.deepEqual([dense.d,dense.Vc,dense.rows,dense.designTransferAllowed],[437,0,7200,false]);
 near(dense.geometry.Av,g.Av);
 const denseTrial=dense.trials['33'];
 assert.equal(denseTrial.rods,7440);
 for(const [i,f] of denseTrial.floors.entries()){
  const values=a.map(t=>t.dense.floors[i]);
  for(const [k,x] of [['shear','ratio'],['strict','combined'],['VeKN','Ve'],['threshold','threshold'],
   ['flow','flow'],['pairOnly','outer'],['capacityKN','capacity']])near(f.peak[k],max(values,t=>t[x]));
  for(const [k,x] of [['shear','over'],['strict','combinedOver'],['pairOnly','outerOver']])
   assert.equal(f.ng[k],values.reduce((s,t)=>s+t[x],0));
  assert.equal(f.count,values.reduce((s,t)=>s+t.count,0));
  assert.equal(dense.trials['26'].floors[i].ng.shear,values.reduce((s,t)=>s+t.oldOver,0));
  for(const v of values){
   near(f.pitch,v.nominal);near(f.limit,v.s);
   assert.equal(f.intervals,v.intervals);
  }
 }
 const e=plate.rectangle;
 assert.deepEqual([...e.gross,e.reduced].map(v=>v.n),[44,52,60,60]);
 const example=rows.direct.find(t=>t.base&&t.member==='C311'&&t.combo==='MAX-EX-N');
 const zone=example.zones.find(z=>z.axis==='Mz'&&z.overClear);
 assert.ok(zone.zero&&zone.witness?.excess>0&&zone.witness.sectionStatus==='OK');
 const example39={member:example.member,combo:example.combo,zone};
 assert.equal(rigid.source,C39);assert.equal(rigid.designTransfer,false);assert.equal(rigid.conditional,true);
 const diaphragm=[0,1,2].map(i=>{
  const rows=Object.values(rigid.routes).map(v=>v[i]);
  assert.ok(rows.length===2&&rows.every(v=>v.count===1200&&!v.over&&v.overThreshold===600&&v.beamThreshold===700));
  return Object.fromEntries(['shear','twist','stress','stressXY','ratio','addLongitudinal','beamTwist','columnMoment']
   .map(k=>[k,max(rows,v=>v[k])]));
 });
 const spacing=[26,31,32,33].map(n=>{
  const {rods,addedKg,floors}=dense.trials[n],v=floors[1];
  return {n,rods,addedKg,s:v.limit,shear:v.peak.shear,flow:v.peak.flow,ng:v.ng.shear};
 });
 assert.deepEqual(spacing.map(t=>t.ng),[2400,832,0,0]);
 for(const v of [mat,foundation]){
  assert.equal(v.source,C39);assert.equal(v.status,'REVIEW_REQUIRED');
  for(const k of ['adopted','designTransferAllowed','fabricationApproved'])assert.equal(v[k],false);
  assert.equal(v.sourceRowsReclassified,0);
 }
 assert.equal(mat.loadModelUpdated,false);assert.equal(foundation.groundVerified,false);
 assert.equal(mat.crosscheck.checks,60);
 const {overBox,overNom,minPitch,minUpperPitch,all,upAll}=mat.seventy.rerun[0];
 assert.deepEqual([overBox,overNom,mat.seventy.panel,mat.seventy.pier100],[408,32,false,false]);
 near(denseTrial.floors[1].limit,mat.dense[1]);
 const material={adopted:false,overBox,overNom,minPitch,minUpperPitch,all,upAll,smax:mat.seventy.smax,
  panel:mat.seventy.panel141,shaft:mat.seventy.shaft100};
 const thick=foundation.tests.filter(t=>t.mode==='six').map(t=>{
  const b=t.rect.detail,g=v=>Math.max(...v.gross,v.reduced);
  const {above29,oldHoopGap,hoopGap,tip29,e29}=b;
  assert.deepEqual([t.plate.rectangle.states,t.plate.square.states],[200,200]);
  return {h:t.H,adopted:false,above29,oldHoopGap,hoopGap,tip29,e29,
   tail:b.unbracedTail,pitch:b.tiePitchUpper,margin50:Math.min(...b.extensions.map(x=>x.margin50)),
   rectangle:g(t.plate.rectangle),square:g(t.plate.square)};
 });
 const {fullInterval,credit95}=py.beams;
 assert.deepEqual([fullInterval.over,credit95.over],[0,4]);
 for(const s of r.detail.anchors.beam.sections)assert.deepEqual(s.inspection,r.detail.anchors.beam.sections[0].inspection);
 const proof={diaphragm,spacing,material,thick,fullInterval,credit95,example:example39,source:C39,applied:false,extra,examples,allPu:py.columns.PuAll10,
  mesh:{runs:mesh.scaled.all.runs,pairs:mesh.scaled.basic.pairs,zones:mesh.scaled.all.intervals,
   minCertifiedNM:mesh.scaled.all.minCertified*1e9},
  plate:[...e.gross,e.reduced].map(({n,factor,peak})=>({n,factor,peak}))};
 const packet=packet39(r,ext,proof);
 validate39(packet);
 return packet;
}

export function writeRef39(p){
 const fields=Object.entries(p.data).map(([k,v])=>' '+JSON.stringify(k)+':'+JSON.stringify(v));
 const result='// Generated by tools/elastic/rc39-reference.mjs --generate\n'+
  'export const reference39={digest:"'+p.digest+'",data:{\n'+fields.join(',\n')+'\n}};\n';
 writeFileSync(src,result,'utf8');
}

if(import.meta.main){
 const [mode,path,...rest]=process.argv.slice(2);
 assert.ok(['--check','--generate'].includes(mode)&&path&&!rest.length,
  'provide --check or --generate and a scratch directory containing independent runs');
 const file=k=>JSON.parse(read(join(path,k+'.json')));
 const out=review39({progress:(k,i)=>{if(i%25===0)console.log(k,i);}});
 writeNative39(join(path,'replay'),out.model,out.native);
 const r=out.result;
 const packet=build39(r,file('robust'),file('transfer'),JSON.parse(read(join(path,'plate.log')).split('\n').at(-1)),mesh39(),out.rows,file('diaphragm'),file('dense'),file('material'),file('thick'));
 if(mode==='--generate')writeRef39(packet);
 const {reference39}=await import('../../src/design/rc39/reference.js');
 match39(r,validate39(reference39));
 assert.deepEqual(packet,reference39);
 const {verifyReview39}=await import('./rc39-tests.mjs');
 verifyReview39(out);
 console.log('RC39 reconstruction',packet.digest,'direct + sway',r.strength.routes.direct.sections.count+r.strength.routes.sway.sections.count);
}
