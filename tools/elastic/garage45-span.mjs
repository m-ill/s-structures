// Synthetic simply supported beam. Runs standalone without a model file.
import assert from 'node:assert/strict';
import {beamSpanStudy,checkPinnedSpan} from '../../src/design/garage/beamSpanStudy.js';

const spec={
  id:'axis-test',detail:'sample',material:'PC',level:'deck',page:4,schedulePage:3,planPage:1,
  loadPage:2,zone:'test',widthMm:400,depthMm:500,spanM:6,tributaryM:4,deadKPa:6.25,liveKPa:2.5,
  unitWeight:25,digits:[1,0,0,0],basis:'합성 예제의 축간 거리·전체 면적·외곽 단면'
};
const refs=[
  {name:'Both End',reference:{positiveKNm:175.5,shearKN:156,negativeKNm:0}},
  {name:'Middle',reference:{positiveKNm:234,shearKN:78,negativeKNm:0}}
];
const detail={kind:'beam',method:'ordinary',id:'sample',widthMm:400,depthMm:500,
  unitWeight:26,page:4,schedulePage:3,stations:refs};
const stations=(end,mid)=>[
  {name:'Both End',positiveKNm:end,shearKN:122,negativeKNm:23,pos:{combo:'dead',t:.22},shear:{combo:'strength',t:.04}},
  {name:'Middle',positiveKNm:mid,shearKN:65,negativeKNm:0,pos:{combo:'strength',t:.5},shear:{combo:'dead',t:.3}}
];
const members=['A','B'].map((id,i)=>({
  id,kind:'beam',level:'deck',material:'PC',detail:'sample',width:400,depth:500,length:6,
  actions:{spanM:6,clearM:5.52,tributaryM:4,deadKNm:29,liveKNm:10,stations:i?stations(99,221):stations(144,190)}
}));
const beams=members.map(({id},i)=>({id,calc:'sample',material:'PC',width:400,depth:500,
  a:[0,i*4000],b:[6000,i*4000],schedule:3,calcPage:4}));
const g={beamSpanStudies:[spec],zones:[{id:'test',page:2,wet:4,soil:1,finish:1.25,live:2.5,designLive:7}],
  precast:{beams:[detail]},layout:{levels:[{id:'deck',page:1,beams}]}};
const panel=(id,area)=>({id,level:'deck',load:{zone:'test'},paths:members.map(m=>({id:m.id,area}))});
const v={members,panels:[panel('left',12),panel('right',12)]};
function run(change=()=>{}) {
  const [model,result]=structuredClone([g,v]);
  change(model,result,model.beamSpanStudies[0],model.precast.beams[0]);
  const before=structuredClone([model,result]);
  const rows=beamSpanStudy(model,result);
  assert.deepEqual([model,result],before);
  assert.ok(rows.every(x=>!x.adopted&&!x.designTransferAllowed&&x.status!=='OK'&&x.holds.length>0));
  return rows[0];
}
const values=r=>r.fields.map(f=>f.computed);
const base=run();
assert.equal(base.status,'REVIEW');
assert.equal(base.count,2);
assert.equal(base.matched,4);
assert.deepEqual(base.memberIds,['A','B']);
assert.deepEqual(base.frameScope[0].panelIds,['left','right']);
// D = (4+1+1.25)*4 + .4*.5*25 = 30. L = 2.5*4 = 10.
// w = 52, each reaction 156. M(x) = x(156 - 26x), V(x) = 156 - 52x.
assert.deepEqual(base.loads,{deadKPa:6.25,liveKPa:2.5,unitWeight:25,bodyKNm:5,deadKNm:30,liveKNm:10,ultimateKNm:52});
assert.deepEqual(values(base),[175.5,234,156,78]);
assert.deepEqual(base.fields.map(x=>x.frame),[144,221,122,65]);
assert.deepEqual(base.fields.map(x=>x.member),['A','B','A','A']);
assert.equal(base.fields[0].combo,'dead');
assert.equal(base.fields[0].t,.22);
assert.equal(base.frameNegativeKNm,23);
assert.equal(base.negativeKNm,0);
assert.equal(base.projectLoads.unitWeight,26);
assert.ok(Math.abs(base.fields[1].project-235.08)<1e-10);
assert.equal(base.fields[1].frameDelta,-13);

// A different printed value changes only the comparison. Never infer
// loads from a reaction or add a negative peak to a positive one.
const bad=run((g,v,q,d)=>{d.stations[0].reference.shearKN=240;});
assert.equal(bad.status,'NOT_CHECKED');
assert.equal(bad.matched,3);
assert.deepEqual(values(bad),values(base));
assert.deepEqual(bad.loads,base.loads);
const conflicting=run((g,v,q,d)=>{d.spanM=5;d.stations[1].reference.negativeKNm=34;});
assert.equal(conflicting.negativeKNm,34);
assert.equal(conflicting.worksheetSpanM,5);
assert.equal(conflicting.holds.length,3);
assert.deepEqual(values(conflicting),values(base));
const changed=run((g,v,q,d)=>{d.unitWeight=27;});
assert.notEqual(changed.fields[1].project,base.fields[1].project);
assert.deepEqual(values(changed),values(base));

for(const change of [
  (g,v,q)=>{q.widthMm=500;},(g,v,q)=>{q.depthMm=0;},(g,v,q)=>{q.planPage=3;},
  (g,v,q)=>{q.loadPage=7;},(g,v,q)=>{q.liveKPa=7;},(g,v,q)=>{q.deadKPa=6;},
  (g,v,q)=>{q.unitWeight=-1;},(g,v,q)=>{delete q.basis;},(g,v,q)=>{q.spanM=Infinity;},
  (g,v,q)=>{q.digits[0]=0;},(g,v,q)=>{delete q.digits[2];},(g,v,q)=>{q.digits[1]=-.1;},
  (g,v,q,d)=>{d.stations.pop();},(g,v,q,d)=>{d.stations[0].reference.shearKN=null;},
  (g,v,q,d)=>{d.scheduleWidthMm=480;},(g,v,q,d)=>{d.method='staged';},
  (g,v,q,d)=>{g.precast.beams.push(d);},(g,v,q)=>{g.beamSpanStudies.push(q);},
  (g,v)=>{v.members.push(v.members[0]);}
]){
  const r=run(change);
  assert.equal(r.status,'NOT_CHECKED');
  assert.deepEqual(r.fields,[]);
}
for(const change of [
  (g,v)=>{v.members=[];},(g,v)=>{v.panels=[];},
  (g,v)=>{v.panels[0].load.zone='wrong';},(g,v)=>{v.panels.pop();},
  (g,v,q)=>{q.spanM=7;},(g,v,q)=>{q.tributaryM=5;}
]){
  const r=run(change);
  assert.equal(r.status,'NOT_CHECKED');
  assert.equal(r.count,0);
  assert.ok(r.fields.every(c=>c.frame===null&&c.member===null));
}
for(const [reason,change] of [
  ['span',(g,v)=>{v.members[0].length=7;}],
  ['span',g=>{g.layout.levels[0].beams[0].endOffset=200;}],
  ['section',(g,v)=>{v.members[0].width=401;}],
  ['section',g=>{g.layout.levels[0].beams[0].depth=520;}],
  ['load',g=>{g.layout.levels[0].beams[0].line={D:1};}],
  ['action',(g,v)=>{v.members[0].actions.stations[0].pos=null;}]
]){
  const r=run(change);
  assert.equal(r.excluded[reason],1);
  assert.deepEqual(r.memberIds,['B']);
  assert.equal(r.fields[0].frame,99);
}
// The equivalent RC input uses the independent worksheet rows.
const rc=run((g,v,q,d)=>{
  q.material='RC';
  for(const x of [...g.layout.levels[0].beams,...v.members])x.material='RC';
  g.material={weight:26};
  g.rc={beams:[{...d,page:3,stations:d.stations.map(({name})=>({name}))}],
    beamCases:d.stations.map(({name,reference})=>({widthMm:400,depthMm:500,mark:d.id,page:4,position:name,...reference}))};
});
assert.equal(rc.count,2);
assert.deepEqual(rc.fields,base.fields);
assert.deepEqual(beamSpanStudy({},{}),[]);
assert.equal(beamSpanStudy({beamSpanStudies:{}},v)[0].status,'NOT_CHECKED');
assert.equal(beamSpanStudy({beamSpanStudies:[null]},v)[0].status,'NOT_CHECKED');

// Second model. The entire clear length carries net beam self-weight,
// while only the floor load reaches the two support centrelines.
function pinRun(change=()=>{}) {
  const [model,v0]=structuredClone([g,v]);
  model.pinnedStudy={studies:[spec.id]};
  const b=model.layout.levels[0].beams[0];
  Object.assign(b,{faces:[[300,0],[5700,0]],supportA:'left',supportB:'right'});
  v0.id='original';
  v0.members.length=1;
  for(const p of v0.panels)p.load.values={E:4,D:2.25,L:2.5,W:2};
  const m=v0.members[0],before={positiveKNm:190,negativeKNm:23,shearKN:122};
  const totals={E:120.3,D:54,L:60,W:48};
  Object.assign(m.actions,before,{totals,clearM:5.4,deadKNm:29.05});
  m.mass={body:24,cast:4,deduction:3.7};
  const [s]=beamSpanStudy(model,v0);
  const panelLoad={E:48,D:27,L:30,W:24};
  const station=(name,Mz,Vy,x,y)=>({name,positiveKNm:Mz,shearKN:Math.abs(Vy),negativeKNm:0,
    pos:{combo:'strength',t:x,Mz},shear:{combo:'strength',t:y,Vy}});
  const pin={id:'A',detail:spec.detail,spanM:6,clearM:5.4,before:{...before},
    after:{positiveKNm:231.057,negativeKNm:0,shearKN:138.78},reactions:[152.58,152.58],
    stations:[station('Both End',184.21875,-138.78,.275,.95),station('Middle',231.057,69.39,.5,.275)],
    totals:{...totals},patches:[{a:0,b:.5,q:{...panelLoad}},{a:.5,b:1,q:{...panelLoad}},
      {a:.05,b:.95,q:{E:24.3}}]};
  const p={status:'REVIEW',revision:v0.id,adopted:false,designTransferAllowed:false,
    groups:[{id:s.id,detail:s.detail,count:1}],rows:[pin]};
  change(model,v0,s,p,pin);
  const args=[model,v0,s,p],snapshot=structuredClone(args);
  const out=checkPinnedSpan(...args);
  assert.deepEqual(args,snapshot);
  assert.ok(!out.adopted&&!out.designTransferAllowed&&out.holds.length);
  return out;
}
const checked=pinRun(),row=checked.rows[0];
assert.equal(checked.status,'REVIEW');
assert.equal(checked.count,1);
assert.ok(checked.maxError<1e-10);
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-10,x+' vs '+y);
// R = (46*6 + 5.4*5.4)/2. Each face is 0.3 m from a support.
// M(x) = 152.58x - 23x² - 2.7(x-.3)² between the two faces.
close(row.faceM,.3);
close(row.panelKNm,46);
close(row.bodyKNm,5.4);
close(row.reactionKN,152.58);
const axis=[173.232,231.057,152.58,77.1],face=[184.21875,231.057,138.78,69.39];
for(const [i,f] of row.fields.entries()) {
  close(f.axis,axis[i]);
  close(f.face,face[i]);
  close(f.gross,base.fields[i].computed);
  close(f.weightDelta,axis[i]-f.gross);
  close(f.locationDelta,face[i]-axis[i]);
  close(f.grossDelta+f.weightDelta+f.locationDelta+f.frameDelta,f.delta);
  close(f.frameDelta,0);
}
for(const change of [
  g=>{g.layout.levels[0].beams[0].faces=[[400,0],[5800,0]];},
  g=>{g.layout.levels[0].beams[0].faces=[[300,25],[5700,25]];},
  g=>{delete g.layout.levels[0].beams[0].supportB;},
  (g,v)=>{v.members[0].mass.deduction=100;},(g,v)=>{delete v.panels[0].load.values;},
  (g,v,s)=>{s.adopted=true;},(g,v,s)=>{s.memberIds.push('bad');},
  (g,v,s)=>{s.fields[0].printed++;},(g,v,s)=>{s.spanM++;},
  (g,v,s,p)=>{p.revision='different';},(g,v,s,p)=>{p.rows.push(p.rows[0]);},
  (g,v,s,p)=>{p.status='NOT_CHECKED';},(g,v,s,p)=>{p.adopted=true;},
  (g,v,s,p,r)=>{r.reactions=[];},(g,v,s,p,r)=>{delete r.patches;},
  (g,v,s,p,r)=>{r.patches[0].skew=.4;},(g,v,s,p,r)=>{r.patches[1].b=.5;},
  // Same total E, shifted between half-spans.
  (g,v,s,p,r)=>{r.patches[0].q.E++;r.patches[1].q.E--;},
  (g,v,s,p,r)=>{r.stations[0].pos.combo='dead';},
  (g,v,s,p,r)=>{r.stations[0].shear.t=.8;},
  (g,v,s,p,r)=>{r.stations[1].pos.Mz++;},
  (g,v,s,p,r)=>{r.totals.E++;},(g,v,s,p,r)=>{r.after.negativeKNm=10;}
]){
  const held=pinRun(change);
  assert.equal(held.status,'NOT_CHECKED');
  assert.equal(held.count,0);
}
const drift=pinRun((g,v,s,p,r)=>{r.reactions[0]+=5;});
assert.equal(drift.status,'NOT_CHECKED');
close(drift.maxError,5);
console.log('PASS standalone uniform-load and pin comparisons');
