// Optional full replay against previously produced external runs.
// All raw files stay local. CI checks the published identities separately.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';

const digest=v=>createHash('sha256').update(v).digest('hex');
const near=(a,b,t=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t,a+' vs '+b);
function source(r){
 assert.equal(r.trial,'R35');
 assert.equal(r.sourceHash,RC35_FRAMES.R35);
 assert.equal(r.designTransferAllowed,false);
 return r;
}
const record=k=>source(JSON.parse(readFileSync(new URL('../../verification/evidence/rc35/'+k+'-R35.json',import.meta.url))));
const five=record('five');
const loadKey=(id,offset)=>id+'|'+offset;
const key=a=>loadKey(a.comboId,a.offset);
const column=a=>[key(a),a.memberId,a.axis].join('|');
const story=a=>[key(a),a.story,a.direction].join('|');

export function published36(r){
 const ops=record('opensees'),length=record('length');
 const ids=k=>digest(JSON.stringify(r.axes.flatMap(a=>[0,1].filter(j=>a.flags[k][j])
  .map(j=>column(a)+'|'+(j?'j':'i'))).sort()));
 assert.equal(ids('direct'),five.ids.direct);
 assert.equal(ids('continuous'),length.columnFiveIdentitySha256);
 assert.equal(ids('direct'),ops.columnFiveIdentitySha256);
 assert.equal(ids('sway'),five.ids.deltaS);
 near(r.stability.swayChart.multiplier,length.diagnostics.pc8PairedRoot,1e-11);
 near(r.summary.directGapMax,length.app8AbsoluteDifferences.secondEndKNm,1e-9);
 assert.equal(ops.coverage.storyDirections,r.summary.storyDirections);
 assert.equal(ops.coverage.columnEndPairs,r.summary.columnEnds);
 assert.equal(ops.coverage.qUnavailable,r.summary.qUnavailable);
 return {direct:ids('direct'),sway:ids('sway')};
}

export function external36(r,dir){
 function raw(sub,id){
  const bytes=readFileSync(join(dir,sub,id+'.json'));
  assert.equal(digest(bytes),five.sources[id],id+' external file changed');
  return source(JSON.parse(bytes));
 }
 const scipy=raw('length','R35-all');
 const ops=[raw('sway','R35-8'),raw('sway','R35-additional')];
 const cases=new Map(scipy.loads.map(v=>[loadKey(v.combo,v.offset),v]));
 const columns=new Map(ops.flatMap(q=>q.columns).map(v=>[column(v),v]));
 const stories=new Map(ops.flatMap(q=>q.stories).map(v=>[story(v),v]));
 assert.equal(columns.size,3600);assert.equal(stories.size,600);assert.equal(cases.size,100);
 assert.equal(scipy.axes.length,36);
 const maximum={},counts={};
 function compare(k,v,w,t=1e-9){
  near(v,w,t);
  maximum[k]=Math.max(maximum[k]??0,Math.abs(v-w));
  counts[k]=(counts[k]??0)+1;
 }
 for(const g of r.geometry){
  const q=scipy.axes.find(a=>a.member===g.memberId&&a.localAxis===g.axis);
  assert.equal(q.axis,g.direction);
  compare('k',g.k,q.k);compare('luM',g.lu,q.luM);compare('klOverR',g.slenderness,q.klOverR);
  compare('pcFrameKN',g.pcFrame,q.frameChartClearKN,1e-8);
 }
 for(const s of r.stories){
  const q=stories.get(story(s)),v=cases.get(key(s)),i=(s.story-1)*2+(s.direction==='X'?0:1);
  compare('shearKN',s.Vu,q.Vu);compare('sumPuKN',s.sumPu,q.sumPu);
  compare('totalDeltaM',s.deltaTotal,q.deltaTotal);compare('delta0M',s.delta0,q.delta0);
  if(s.Q===null)assert.equal(q.Q,null);else compare('knownQ',s.Q,q.Q);
  assert.equal(s.directFive,q.overFive);
  compare('sciPyDelta7',s.deltaS7,v.delta7[i]);compare('sciPyDelta8',s.deltaS,v.delta8[i]);
 }
 for(const a of r.axes){
  const q=columns.get(column(a)),v=cases.get(key(a)),m=v.memberEndsKNm[a.memberId];
  assert.equal(a.direction,q.direction);assert.equal(a.story,q.story);
  compare('sciPyPuKN',a.P,v.byColumn[a.memberId]);
  for(const j of [0,1]){
   const b=(a.axis==='My'?0:2)+j;
   compare('sciPyFirstKNm',a.first[j],m[b]);
   compare('sciPyContinuousKNm',a.continuous[j],m[4+b]);
   for(const k of ['first','direct','locked','sway'])compare('openSees_'+k+'KNm',a[k][j],q[k].M[j]);
   const test=(delta,action,flag,k)=>{
    const trial=q.locked.M[j]+delta*q.sway.M[j];
    compare(k+'KNm',action[j],trial);
    assert.equal(endMoment(q.first.M[j],trial,1.05).exceeds,flag[j]);
   };
   test(a.deltaS,a.amplified,a.flags.sway,'amplified');
   test(a.trialDelta,a.trial,a.flags.trial,'trial8');
   test(a.trialDelta7,a.trial7,a.flags.trial7,'trial7');
   assert.equal(q.overFive[j],a.flags.direct[j]);
   assert.equal(endMoment(m[b],m[4+b],1.05).exceeds,a.flags.continuous[j]);
  }
 }
 assert.equal(counts.knownQ,264);assert.equal(counts.sciPyContinuousKNm,7200);
 return {counts,maximum};
}
