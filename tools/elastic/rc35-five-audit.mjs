// Compare all signed column-end pairs with the independent OpenSees solves and
// continuum solution. Read existing local solver files. Never start an external
// solver or fetch data. See docs/elastic/RC35-two-methods.md.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {review35} from '../../src/design/rc31/rc35Review.js';
import {join} from 'node:path';
const [mode,model,root,out,...more]=process.argv.slice(2);
assert.ok(['detail','S40','C675','R35'].includes(model)&&root&&!more.length&&
 ((mode==='check'&&!out)||(mode==='compare'&&out)),'compare TRIAL FOLDER NEW_FILE | check TRIAL FOLDER');
const sha=b=>createHash('sha256').update(b).digest('hex');
const names=['direct','deltaS','deltaS7','deltaCenter'];
const flags={designTransferAllowed:false,sourceRowsReclassified:0,engineeringQualification:'NOT_ESTABLISHED'};
const map=fn=>Object.fromEntries(names.map(k=>[k,fn(k)]));
const key=(r,...labels)=>[r.comboId,r.offset,...labels.map(k=>r[k])].join('|');
const dig=xs=>sha(JSON.stringify(xs.sort()));
const sum=(a,f)=>a.reduce((t,r)=>t+f(r),0),count=(a,f)=>a.filter(f).length;
const classify=(a,b)=>Math.abs(b)-1.05*Math.abs(a)>1e-9*(1+Math.max(Math.abs(a),Math.abs(b)));
const drift=1e-10;
function db(rows,expected,k){
 const m=new Map(rows.map(r=>[k(r),r]));
 assert.equal(rows.length,expected);assert.equal(m.size,expected);
 return index=>{const x=m.get(index);assert.ok(x,'missing '+index);return x;};
}
function endStats(rows){
 const tested=rows.length;
 const hits=map(k=>rows.filter(r=>r.flags[k]));
 const intersections=map(k=>map(j=>count(hits[k],r=>r.flags[j])));
 return {tested,over:map(k=>hits[k].length),atVuZero:map(k=>count(hits[k],r=>r.Vu===0)),
  intersections,allFour:count(rows,r=>names.every(k=>r.flags[k])),
  anyFour:count(rows,r=>names.some(k=>r.flags[k])),
  directOnly:count(hits.direct,r=>!r.flags.deltaS),mainOnly:count(hits.deltaS,r=>!r.flags.direct),
  either:count(rows,r=>r.flags.direct||r.flags.deltaS),
  byCondition:map(k=>new Set(hits[k].map(r=>key(r))).size),
  byStoryDirectionCondition:map(k=>new Set(hits[k].map(r=>key(r,'story','direction'))).size),
  byPhysicalEndAxis:map(k=>new Set(hits[k].map(r=>[r.memberId,r.axis,r.end].join('|'))).size),
  offsetEndCount:map(k=>count(hits[k],r=>!!r.offset))};
}
function storyStats(sets){
 function sub(rows){
  return {tested:rows.length,delta0:count(rows,r=>r.delta0>drift),gravity:count(rows,r=>r.deltaGravity>drift),
   bothDrivers:count(rows,r=>r.delta0>drift&&r.deltaGravity>drift),
   total:count(rows,r=>r.deltaTotal>drift),onlyAfterGravity:count(rows,r=>r.deltaTotal>drift&&r.delta0<=drift),
   onlyBeforeGravity:count(rows,r=>r.deltaTotal<=drift&&r.delta0>drift),
   failed:map(k=>count(rows,r=>r.flags[k])),
   intersection:count(rows,r=>r.flags.direct&&r.flags.deltaS),either:count(rows,r=>r.flags.direct||r.flags.deltaS)};
 }
 return {all:sub(sets),zero:sub(sets.filter(s=>s.Vu===0))};
}
function audit(trial){
 const sources={},errors={},checked={};
 function read(file){
  const bytes=fs.readFileSync(join(root,file+'.json'));sources[file]=sha(bytes);return JSON.parse(bytes);
 }
 function cmp(k,x,y,limit=1e-7){
  const err=Math.abs(x-y);
  assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&err<=limit,k+' mismatch '+x+' '+y);
  errors[k]=Math.max(errors[k]??0,err);checked[k]=(checked[k]??0)+1;
 }
 const frame=review35(trial),a=read(trial+'-8'),b=read(trial+'-additional');
 const length=read(trial+'-all'),opTransfer=read(trial+'-full-transfer'),transfer=read(trial+'-app');
 for(const z of [frame,a,b,length,opTransfer,transfer]){
  assert.equal(z.trial,trial);assert.equal(z.sourceHash,frame.sourceHash);assert.equal(z.designTransferAllowed,false);
 }
 assert.equal(frame.divisions,8);assert.equal(frame.cases.length,100);
 assert.equal(a.route,'uniform8');assert.equal(b.route,'additional');
 assert.equal(opTransfer.sha256.length,sources[trial+'-all']);
 assert.equal(opTransfer.sha256.input,sources[trial+'-app']);
 assert.equal(opTransfer.dofs,54);assert.equal(opTransfer.counts.deltaS,600);
 const condition=db([...a.combinations,...b.combinations],100,z=>key(z));
 const story=db([...a.stories,...b.stories],600,z=>key(z,'story','direction'));
 const column=db([...a.columns,...b.columns],3600,z=>key(z,'story','direction','memberId','axis'));
 const applied=db(transfer.rows,100,z=>key(z));
 const loads=db(length.loads,100,z=>[z.combo,z.offset].join('|'));
 const axis=db(length.axes,36,z=>z.member+'|'+z.axis);
 const seen=new Set(),floorSet=new Set(),endSet=new Set(),rows=[],stories=[];
 for(const c of frame.cases){
  const id=key(c),op=condition(id),l=loads(id),t=applied(id);
  assert.ok(!seen.has(id));seen.add(id);
  assert.deepEqual(c.factors,op.factors);
  const member=db(c.members,39,z=>z.memberId);
  for(const s of c.stories){
   const label=key(s,'story','direction'),ref=story(label),j=2*(s.story-1)+Number(s.direction==='Y');
   assert.equal(key(s),id);assert.ok(!floorSet.has(label));floorSet.add(label);
   assert.equal(s.columns.length,6);assert.equal(ref.linearMesh,8);assert.equal(ref.directMesh,8);
   cmp('storySumKN',s.sumPu,ref.sumPu);cmp('shearKN',s.Vu,ref.Vu);
   assert.equal(s.Vu===0,s.Q===null);assert.equal(s.Vu===0,ref.zeroShear);
   for(const k of ['delta0','deltaGravity','deltaTotal']){
    cmp(k+'M',s[k],ref[k],1e-10);assert.equal(s[k]>drift,ref[k]>drift);
   }
   const geom=s.columns.map(v=>axis(v.memberId+'|'+s.direction));
   const scale=get=>1/(1-ref.sumPu/(.75*sum(geom,get)));
   const multipliers={deltaS:scale(v=>v.pc8KN),deltaS7:scale(v=>v.pc7KN),
     deltaCenter:scale(v=>v.pc8KN*(v.luM/v.centerM)**2)};
   for(const [k,v]of Object.entries(multipliers))cmp(k,v,s[k],1e-11);
   cmp('SciPyDelta8',multipliers.deltaS,l.delta8[j],1e-11);
   cmp('SciPyDelta7',multipliers.deltaS7,l.delta7[j],1e-11);
   cmp('appliedDelta',multipliers.deltaS,t.stories.find(z=>z.story===s.story&&z.direction===s.direction).deltaS,1e-11);
   const start=rows.length;
   for(const v of s.columns){
    const {memberId,axis:local}=v;
    assert.equal(local,s.direction==='Y'?'My':'Mz');
    const col=column(label+'|'+memberId+'|'+local),m=member(memberId).axes.find(x=>x.axis===local);
    for(const [i,end]of ['i','j'].entries()){
     const tag=[id,memberId,local,end].join('|');assert.ok(!endSet.has(tag));endSet.add(tag);
     const first=m.first[i],signed={direct:m.second[i],deltaS:m.amplified[i],
      deltaS7:v.locked[i]+s.deltaS7*v.sway[i],deltaCenter:v.locked[i]+s.deltaCenter*v.sway[i]};
     cmp('firstKNm',first,col.first.M[i]);cmp('lockedKNm',v.locked[i],col.locked.M[i]);
     cmp('releasedKNm',v.sway[i],col.sway.M[i]);
     const raw=t.end[memberId];
     cmp('appliedKNm',signed.deltaS,local==='My'?(i?-raw[10]:raw[4]):(i?raw[11]:-raw[5]));
     const expected=map(k=>k==='direct'?col.direct.M[i]:col.locked.M[i]+multipliers[k]*col.sway.M[i]);
     const flags=map(k=>classify(first,signed[k]));
     for(const k of names){
      cmp(k+'KNm',signed[k],expected[k]);
      assert.equal(flags[k],classify(col.first.M[i],expected[k]),k+' '+tag);
     }
     assert.equal(v.overFive[i],flags.direct);assert.equal(col.overFive[i],flags.direct);
     const z=l.memberEndsKNm[memberId],idx=(local==='My'?0:2)+i;
     cmp('continuousFirstKNm',first,z[idx],1e-8);
     cmp('continuousDirectKNm',signed.direct,z[idx+4],1e-6);
     assert.equal(flags.direct,classify(z[idx],z[idx+4]));
     rows.push({comboId:c.comboId,offset:c.offset,group:c.group,story:s.story,direction:s.direction,
      memberId,axis:local,end,tag,Vu:s.Vu,Q:s.Q,route:s.route,first,locked:v.locked[i],sway:v.sway[i],
      signed,flags,multipliers,delta0:s.delta0,deltaGravity:s.deltaGravity,deltaTotal:s.deltaTotal});
    }
   }
   const twelve=rows.slice(start);
   assert.equal(twelve.length,12);assert.equal(count(twelve,r=>r.flags.direct),s.overFive);
   stories.push({comboId:c.comboId,offset:c.offset,story:s.story,direction:s.direction,
    Vu:s.Vu,delta0:s.delta0,deltaGravity:s.deltaGravity,deltaTotal:s.deltaTotal,
    flags:map(k=>twelve.some(r=>r.flags[k]))});
  }
 }
 assert.equal(rows.length,7200);assert.equal(stories.length,600);
 const events=rows.filter(r=>names.some(k=>r.flags[k]));
 const ids=map(k=>dig(events.filter(r=>r.flags[k]).map(r=>r.tag)));
 const canonical=readFile('review').frame;
 assert.equal(canonical.sourceHash,frame.sourceHash);
 for(const ref of [canonical,readFile('length'),readFile('opensees')])assert.equal(ids.direct,ref.columnFiveIdentitySha256);
 function readFile(k){return JSON.parse(fs.readFileSync(new URL('../../verification/evidence/rc35/'+k+'-'+trial+'.json',import.meta.url)));}
 return {schema:'rc35-column-five-v1',trial,sourceHash:frame.sourceHash,...flags,ends:endStats(rows),
  drifts:storyStats(stories),ids,checks:{checked,errors},sources};
}

const checked=audit(model);
if(mode==='compare')fs.writeFileSync(out,JSON.stringify(checked)+'\n',{flag:'wx'});
else{
 const ref=JSON.parse(fs.readFileSync(new URL('../../verification/evidence/rc35/five-'+model+'.json',import.meta.url)));
 // Independent solver platforms can differ in last-bit round-off. The
 // physical locations, verdicts, coverage, drift counts and units must agree.
 for(const k of ['schema','trial','sourceHash','designTransferAllowed','engineeringQualification',
  'sourceRowsReclassified','ends','drifts','ids'])assert.deepEqual(checked[k],ref[k],k);
 assert.deepEqual(checked.checks.checked,ref.checks.checked);
}
console.log(model,checked.ends.tested,'column end pairs. Direct, sway, EI7, center:',checked.ends.over);
