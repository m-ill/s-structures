// Numerical diagnosis only. Do not change actions, thresholds, or study models.
// node --no-maglev tools/elastic/rc35-restraint.mjs [--show | --raw tmp/rc35]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {RC35_FRAMES,studyCases,studyFrame} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';

const {abs,max,min}=Math;
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const evidence=k=>read(new URL('../../verification/evidence/rc35/'+k+'-R35.json',import.meta.url));
const near=(a,b,t=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<=t,a+' vs '+b);
const one=rows=>{assert.equal(rows.length,1);return rows[0];};
const identity=r=>{
 assert.equal(r.trial,'R35');assert.equal(r.sourceHash,RC35_FRAMES.R35);
 assert.equal(r.designTransferAllowed,false);return r;
};
const tag=({comboId,offset,memberId,axis,end})=>[comboId,offset,memberId,axis,end].join('|');
const impulse=(snow,live,ex,offset)=>[snow,live,ex,offset].join('|');

function checkLiveLoads(model,frame){
 const loads=model.loads.filter(r=>r.case==='L');
 assert.equal(loads.length,6);
 for(const story of [1,2]){
  const forces=[0,1,2].map(j=>{
   const id='BX'+story+j,load=one(loads.filter(r=>r.member===id));
   assert.equal(load.type,'udl');assert.equal(load.dir,'-z');
   const e=frame.slots.get(id),p=load.w*e.L;
   near(p,[36,36,18][j]);
   return {p,y:frame.nodes.get(e.m.n1).y};
  });
  near(forces.reduce((t,r)=>t+r.p*r.y,0)/90,2.72);
 }
}

function select(){
 const model=studyFrame('R35'),frame=frame35(model),lengths=effectiveLengths(frame,sections35(model));
 checkLiveLoads(model,frame);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(r=>r.id==='D-ONLY')}).first;
 const all=studyCases(model,true),index=new Map(),hits=[];
 assert.equal(all.length,100);
 for(const c of all){
  const {D,L=0,S=0,EX=0,'EX-NEG':negative=0,...others}=c.combo.factors;
  const ex=EX-negative;
  if(Object.keys(others).length||D!==1.2||![0,1].includes(L)||![0,.2].includes(S)||c.offset&&!L)continue;
  assert.ok([0,1].includes(EX)&&[0,1].includes(negative)&&EX+negative<=1);
  const key=impulse(S,L,ex,c.offset);
  assert.ok(!index.has(key));
  const a=solve35(frame,c,8),stories=storyResults(frame,c,lengths,a,dead);
  const row={comboId:c.comboId,offset:c.offset,stories,factors:c.combo.factors};
  index.set(key,row);
  for(const s of stories)for(const col of s.columns)for(const [i,over]of col.overFive.entries()){
   if(!over)continue;
   const {memberId,axis}=col;
   assert.ok(i===0&&axis==='My'&&s.direction==='Y'&&s.Vu===0&&s.Q===null&&s.route==='SWAY');
   assert.ok(ex&&L&&!c.offset);
   hits.push({...row,memberId,axis,end:'i',ex,S,col,s});
  }
 }
 assert.equal(index.size,20);
 assert.equal(hits.length,8);
 const digest=createHash('sha256').update(JSON.stringify(hits.map(tag).sort())).digest('hex');
 const length=identity(evidence('length')),ops=identity(evidence('opensees')),review=identity(evidence('review').frame);
 for(const v of [ops,length,review])assert.equal(digest,v.columnFiveIdentitySha256,'5% end identities');
 assert.equal(ops.coverage.five,8);assert.equal(review.summary.fiveZeroShear,8);
 assert.equal(review.summary.five,8);assert.equal(review.summary.neither,8);
 assert.equal(length.coverage.cases,100);
 const mesh=new Map();
 for(const c of all.filter(c=>!c.offset&&hits.some(h=>h.comboId===c.comboId))){
  mesh.set(c.comboId,[4,16].map(n=>solve35(frame,c,n).direct.end));
 }
 assert.equal(mesh.size,4);
 return {hits,index,mesh};
}

function column(row,id){
 const s=one(row.stories.filter(q=>q.direction==='Y'&&q.story===Number(id[1])));
 const col=one(s.columns.filter(v=>v.memberId===id&&v.axis==='My'));
 return {s,col};
}
function diagnose(h,index,mesh){
 const {memberId:id,col,s,S,ex,comboId}=h;
 const first=col.first[0],second=col.direct[0],locked=col.locked[0],sway=col.sway[0];
 const gravity=col.gravity[0],lateral=col.lateral[0],diff=second-first;
 const check=endMoment(first,second,1.05);
 near(locked+sway,first);near(gravity+lateral,first);near(lateral,0);
 assert.ok(check.exceeds&&check.ratio!==null&&check.extra>3e5*check.tolerance);
 assert.ok(!endMoment(first,second,1.4).exceeds&&locked*sway<0&&sway*first>0);
 const at=(live,sign,offset=0)=>column(index.get(impulse(S,live,sign,offset)),id).col;
 // Four existing solutions, evaluated independently. This finite difference
 // retains the interaction that superposing second-order results would lose.
 const delta=q=>q.direct[0]-q.first[0];
 const base=at(0,0),withL=at(1,0),withE=at(0,ex),reverse=at(1,-ex);
 const mix=diff-delta(withE)-delta(withL)+delta(base);
 for(const v of [base,withE]){near(v.first[0],0);near(v.direct[0],0);}
 near(withL.first[0],first);near(reverse.first[0],first);
 near(reverse.P+col.P,2*withL.P);
 near(mix+delta(withL),diff);
 assert.ok(abs(mix/diff)>.80&&abs(mix/diff)<.92);
 assert.ok(!reverse.overFive[0]&&!withL.overFive[0]);
 const offsets=[-.05,.05].map(o=>{
  const item=index.get(impulse(S,1,ex,o)),{s:story,col:q}=column(item,id);
  assert.ok(story.Q===null&&story.Vu===0&&story.delta0>1e-10);
  const Fx=u=>one(u.stories.filter(v=>v.story===s.story&&v.direction==='X')).Vu;
  near(Fx(item),Fx(h));
  near(q.locked[0],locked);near(q.gravity[0],gravity);
  near(q.first[0]-first,q.lateral[0]-lateral);
  assert.ok(!q.overFive[0]&&abs(q.direct[0])>abs(second));
  return {first:q.first[0],second:q.direct[0],induced:q.first[0]-first};
 });
 near(offsets[0].induced,-offsets[1].induced);
 near(s.delta0,0);
 assert.ok(s.deltaGravity>1e-10);
 const factors=[s.deltaS,s.deltaS7,s.deltaCenter];
 const threshold=1+.05*abs(first/sway);
 const magnified=factors.map(d=>locked+d*sway);
 near(magnified[0],col.amplified[0]);
 const flags=magnified.map(y=>endMoment(first,y,1.05).exceeds);
 assert.deepEqual(flags,factors.map(d=>d>threshold));
 assert.deepEqual(flags,[false,s.story===3,s.story===3]);
 const [four,sixteen]=mesh.get(comboId).map(v=>v.get(id)[4]);
 for(const v of [four,sixteen])assert.ok(endMoment(first,v,1.05).exceeds&&!endMoment(first,v,1.4).exceeds);
 const errors=[abs(four-second),abs(sixteen-second)];
 assert.ok(errors[1]<errors[0]&&max(...errors)<check.extra/100);
 return {comboId,id,first,second,locked,sway,gravity,lateral,diff,check,mix,reverse:reverse.direct[0],
  offsets,magnified,threshold,deltaL:delta(withL),dP:col.P-withL.P,errors};
}

// Optional large intermediate files remain local. CI uses only the small
// published identity digests and recomputes all numbers shown in the tables.
function audit(dir,index,hits){
 const get=name=>identity(read(join(dir,name+'.json')));
 const frame=get('frame-R35'),length=get('length/R35-all');
 const a=get('sway/R35-8'),b=get('sway/R35-additional');
 assert.equal(frame.schema,'rc35-review-v1');assert.equal(frame.status,'REVIEW_REQUIRED');
 assert.equal(frame.divisions,8);assert.equal(frame.cases.length,100);
 assert.equal(length.version,'rc35-length-100-v1');assert.equal(length.status,'NOT_CHECKED');
 assert.equal(length.loads.length,100);assert.equal(length.continuous.endFive.length,8);
 assert.equal(a.route,'uniform8');assert.equal(b.route,'additional');
 const ops=[...a.columns,...b.columns];
 assert.equal(ops.length,3600);
 assert.deepEqual(length.continuous.endFive.map(tag).sort(),hits.map(tag).sort());
 const maximum={frameKNm:0,openSeesKNm:0,scipyKNm:0};
 function compare(k,x,y,limit){
  near(x,y,limit);maximum[k]=max(maximum[k],abs(x-y));
 }
 const ids=new Set(hits.map(h=>h.memberId));
 assert.equal(ids.size,4);
 for(const row of index.values()){
  const same=v=>v.comboId===row.comboId&&v.offset===row.offset;
  const saved=one(frame.cases.filter(same));
  const scipy=one(length.loads.filter(v=>v.combo===row.comboId&&v.offset===row.offset));
  assert.deepEqual(saved.factors,row.factors);
  for(const id of ids){
   const {col,s}=column(row,id),prior=column(saved,id);
   const op=one(ops.filter(v=>same(v)&&v.memberId===id&&v.axis==='My'));
   assert.equal(op.linearMesh,8);assert.equal(op.directMesh,8);
   for(const q of [op,prior.col])assert.deepEqual(col.overFive,q.overFive);
   for(const k of ['deltaS','deltaS7','deltaCenter'])near(s[k],prior.s[k],1e-11);
   for(const field of ['first','direct','locked','sway','gravity','lateral']){
    compare('frameKNm',col[field][0],prior.col[field][0],1e-9);
    compare('openSeesKNm',col[field][0],op[field].M[0],1e-7);
   }
   const vector=scipy.memberEndsKNm[id];
   compare('scipyKNm',col.first[0],vector[0],1e-8);
   compare('scipyKNm',col.direct[0],vector[4],1e-6);
   near(s.deltaS,scipy.delta8[2*s.story-1],1e-11);
   near(s.deltaS7,scipy.delta7[2*s.story-1],1e-11);
   for(const [which,axis]of [['first','P'],['direct','Pdirect']])near(col[axis],op[which].P[0],1e-7);
   assert.equal(col.overFive[0],endMoment(vector[0],vector[4],1.05).exceeds);
  }
 }
 console.log('Checked',index.size*ids.size,'local My lower ends',maximum);
}

const f=(x,n=6)=>abs(x)<.5*10**-n?(0).toFixed(n):x.toFixed(n);
const growth=(x,y)=>f(100*(abs(y/x)-1),4);
function tables(rows){
 const content=[];
 const table=(heading,headers,fields)=>{
  content.push('### '+heading,'','| '+headers.join(' | ')+' |',
   '| '+headers.map((_,i)=>i?'---:':'---').join(' | ')+' |');
  for(const [i,r]of rows.entries())content.push('| '+[i+1,...fields(r)].join(' | ')+' |');
  content.push('');
 };
 table('하단 My의 두 가지 1차 분해와 직접 2차해',
  ['행','조합','기둥','구속','횡이동','중력','횡력','1차','2차','증가율 %'],
  r=>[r.comboId,r.id,f(r.locked),f(r.sway),f(r.gravity),f(r.lateral),f(r.first),f(r.second),growth(r.first,r.second)]);
 table('중심재하에서 하중을 바꿨을 때의 차이',
  ['행','기둥','ΔP₁ kN','ΔM','ΔM(G+L)','상호작용','반대 EX의 2차','5% 초과량'],
  r=>[r.id,f(r.dP,3),f(r.diff,8),f(r.deltaL,8),f(r.mix,8),f(r.reverse,8),f(r.check.extra,8)]);
 table('같은 기둥 하단에서 지진 작용점 이동',
  ['행','기둥','−5%의 1차 차이','−5%의 2차','증가율 %','+5%의 1차 차이','+5%의 2차','증가율 %'],
  r=>[r.id,...r.offsets.flatMap(v=>[f(v.induced),f(v.second),growth(v.first,v.second)])]);
 table('층 확대계수 가정과 분할 수 민감도',
  ['행','기둥','δ 경계','EI₈ %','EI₇ %','중심선 %','직접 %','4 대 8','16 대 8'],
  r=>[r.id,f(r.threshold,7),...r.magnified.map(v=>growth(r.first,v)),growth(r.first,r.second),
   ...r.errors.map(v=>v.toExponential(1))]);
 return ['<!-- rc35-restraint:start -->','',...content,'<!-- rc35-restraint:end -->'].join('\n');
}

const [mode,dir,...rest]=process.argv.slice(2);
assert.ok(!rest.length&&(mode==='--raw'?dir:!dir&&(!mode||mode==='--show')),'expected [--show | --raw FOLDER]');
const {hits,index,mesh}=select();
const rows=hits.map(v=>diagnose(v,index,mesh)),report=tables(rows);
if(mode==='--show')console.log(report);
else{
 const doc=readFileSync(new URL('../../docs/elastic/RC35-restraint.md',import.meta.url),'utf8').replaceAll('\r','');
 assert.equal(doc.match(/<!-- rc35-restraint:start -->/g)?.length,1);
 assert.ok(doc.includes(report),'R35 table differs from the current recomputation');
 if(mode==='--raw')audit(dir,index,hits);
 console.log('R35',index.size,'conditions,',rows.length,'5% exceedances, smallest margin',
  min(...rows.map(r=>r.check.extra)),'kN.m, no change to any verdict');
}
