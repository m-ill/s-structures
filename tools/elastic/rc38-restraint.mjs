// C38 study only. Reuse the production frame, loads, transfer and station
// tests. Never replace a design row or revoke a warning here.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const source=name=>import(pathToFileURL(resolve('src',name+'.js')));
const rc=name=>source('design/rc31/'+name);
const {trial38,C38,dims38}=await rc('rc38Model');
const {trial37,J37}=await rc('rc37Model');
const {frameHash}=await rc('analysis');
const {studyCases}=await rc('rc35Models');
const {frame35,solve35,columnMoments,factor35,rest,matrix,vector}=await rc('rc35Frame');
const {sections35,effectiveLengths,qRoute}=await rc('rc35Limits');
const {storyResults,physicalEnds}=await rc('rc35Stories');
const {endMoment}=await rc('rc34EndMoment');
const {transferSolver,transfer35}=await rc('rc35Transfer');
const {scan35}=await rc('rc35Intervals');
const {supportChecks}=await rc('rc35Contact');
const {role37,moment37,blocked37}=await rc('rc37Scope');
const {localK12}=await source('solver/linear3dElement');
const {min,max,abs}=Math,eq=assert.deepStrictEqual;
const near=(a,b,t=1e-8)=>assert(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<t,a+' vs '+b);
const sum=(a,fn)=>a.reduce((n,r)=>n+fn(r),0);
const count=(a,fn)=>a.filter(fn).length;
const range=(a,fn)=>[min(...a.map(fn)),max(...a.map(fn))];
const flags=Object.freeze({...blocked37,bracingVerified:false,waiverApplied:false,groundVerified:false});

// Verify tributary dead load, support weight, lateral pattern and beam sizes
// without reading a saved mass report. Lengths are metres, forces kN.
function auditLoads(m,sections){
 const C=sections.get('C100').geometry.B,col=24*C*C;
 const fixed=m.nodes.filter(t=>t.support==='fixed').map(t=>t.id);
 const base=sum(m.loads.filter(r=>r.case==='D'&&fixed.includes(r.node)),r=>r.P);
 eq(fixed.length,6);near(base,6*col*3.6/2);eq(m.analysisSettings.includeSelfWeight,false);
 const floors=m.stories.map(({index:i,height,topZ:z,nodeIds})=>{
  const rows=m.loads.filter(r=>nodeIds.includes(r.node)||+r.member?.[2]===i);
  const beams=[...sections.values()].filter(r=>r.member.id[0]==='B'&&+r.member.id[2]===i);
  eq(beams.length,7);
  const [x,y]=['X','Y'].map(d=>sections.get('B'+d+i+(d==='X'?'0':'00')).geometry);
  for(const b of beams){
   eq(b.geometry,b.member.id[1]==='X'?x:y);eq(b.mat.fc,40);
  }
  const dims=[x.B,x.H,y.B,y.H].map(v=>Math.round(v*1000));
  if(C===.8)eq(dims,dims38[i-1]);
  const actual=sum(rows.filter(t=>t.case==='D'),t=>t.member?t.w*sections.get(t.member).length:t.P);
  const stem=24*(3*4.6*x.B*(x.H-.15)+4*3.4*y.B*(y.H-.15));
  const joint=6*col*((height+(i===3?0:3))/2+(i===3?.06:0));
  const D=36*(i===3?6:8)+stem+joint;
  near(actual,D);
  const resultant=key=>sum(rows.filter(t=>t.case===key),t=>t.P);
  near(resultant('EX'),resultant('EY'));
  for(const d of ['EX','EY','WX','WY'])near(resultant(d),resultant(d+'-NEG'));
  near(resultant('WX'),7.2*height);near(resultant('WY'),5*height);
  return {i,z,dims,D,stem,joint,E:resultant('EX')};
 });
 const dead=sum(floors,r=>r.D),baseShear=.15*dead,arm=sum(floors,r=>r.z*r.D);
 for(const row of floors)near(row.E,baseShear*row.D*row.z/arm);
 return {base,dead,total:dead+base,baseShear,floors};
}

// Perturb one group of section inertias only. No new supports or loads.
// Keep shear deformation consistent with the changed EI; no shear is a
// diagnostic limit, not a change to the reference Timoshenko frame.
function diagnostic(f,{bc=1,cc=1,shear=1}={}){
 const K=matrix(63);
 for(const e of f.elements){
  const z=e.col?cc:bc,a=e.properties;
  e.properties={...a,Iy:a.Iy*z,Iz:a.Iz*z};
  e.shear={...e.shear,phiY:e.shear.phiY*z*shear,phiZ:e.shear.phiZ*z*shear};
  const k=localK12(a.E,a.G,a.A,a.Iy*z,a.Iz*z,a.J,e.L,e.shear.phiY,e.shear.phiZ);
  e.kb=Array.from({length:12},()=>vector(63));
  for(let i=0;i<12;i++)for(let j=0;j<12;j++)if(k[i][j])
   for(const [u,t]of e.sparse[j])e.kb[i][u]+=t*k[i][j];
  for(let i=0;i<12;i++)for(const [u,t]of e.sparse[i])for(let j=0;j<63;j++)K[u][j]+=t*e.kb[i][j];
 }
 return {...f,K,free:factor35(K),locked:factor35(K,rest)};
}

function scaleFrame(f,alpha){
 // Hypothetical common scaling. Rebuild the reduced factorizations as well
 // as the recovery matrices. Keep the actual loads and axial forces.
 for(const e of f.elements){
  e.properties.E*=alpha;e.properties.G*=alpha;
  for(const row of e.kb)for(let j=0;j<row.length;j++)row[j]*=alpha;
 }
 for(const row of f.K)for(let j=0;j<row.length;j++)row[j]*=alpha;
 return {...f,free:factor35(f.K),locked:factor35(f.K,rest)};
}

const symmetric=c=>!c.offset&&!c.combo.factors.L&&!Object.keys(c.combo.factors).some(k=>/^[WE]Y/.test(k));
const totals=()=>({pairs:0,beams:0,columns:0,axes:0,intervals:0,containZero:0,finite:0,width:0,
 clear:0,peak:0,at:null,endOver:0,faceOver:0,columnEnds:0,over5:0,face5:0,critical:null,
 max5:0,reversal:0,signReversedRows:[],changeOver5:0,largestChange:null,tiny:0,maxTiny:0,finiteOverWithoutTolerance:0,over5Rows:[],maxP:0,maxColumnV:0,maxBeamV:0});
function tally(t,tag,column,key,row,forces){
 let hit=false,clear=false;
 const shear=max(abs(forces[1]),abs(forces[2]),abs(forces[7]),abs(forces[8]));
 if(column){t.maxP=max(t.maxP,forces[0]);t.maxColumnV=max(t.maxColumnV,shear);}
 else t.maxBeamV=max(t.maxBeamV,shear);
 for(const axis of ['My','Mz']){
  const {first,total,w}=row.fields[axis],zones=scan35(row.length,first,total,w).zones;
  const at=x=>moment37(row,axis,x);
  if(zones.length){hit=true;t.axes++;}
  for(const z of zones){
   t.intervals++;t.width+=z.end-z.start;
   clear||=min(z.end,row.hi)>max(z.start,row.lo);
   if(z.zero)t.containZero++;
   const witness=[(z.start+z.x)/2,(z.x+z.end)/2,(z.start+z.end)/2].map(at)
    .find(v=>v.exceeds&&abs(v.one)>v.tolerance);
   if(witness)t.finite++;
   if(z.amount>t.peak){
    t.peak=z.amount;
    t.at={key,axis,x:z.x,first:z.before,second:z.after,
     witness:witness&&[witness.x,witness.one,witness.two]};
   }
  }
  for(const j of [0,1]){
   const end=at(j?row.length:0),face=at(j?row.hi:row.lo);
   if(end.exceeds)t.endOver++;
   if(face.exceeds)t.faceOver++;
   if(!column)continue;
   t.columnEnds++;
   if(endMoment(face.one,face.two,1.05).exceeds)t.face5++;
   const v=endMoment(end.one,end.two,1.05);
   // Reflection about Y = 3.4. Verify every near-zero observation using
   // member, axis, load symmetry and both end actions, not a denominator floor.
   eq(v.ratio===null,tag&&axis==='My');
   if(v.ratio===null){
    t.tiny++;t.maxTiny=max(t.maxTiny,abs(end.one),abs(end.two));
    assert(abs(end.two)<=1e-9&&!v.exceeds);continue;
   }
   const detail=()=>({key,axis,end:j?'j':'i',first:end.one,second:end.two,ratio:v.ratio});
   if(v.signReversed){t.reversal++;t.signReversedRows.push(detail());}
   // Absolute change is a diagnostic for unloading/reversal, not the
   // project's magnitude-increase test. Never discard a sign reversal.
   const change=abs(end.two-end.one)/abs(end.one);
   if(change>.05)t.changeOver5++;
   if(!t.largestChange||change>t.largestChange.change)t.largestChange={...detail(),change};
   if(v.extra>0)t.finiteOverWithoutTolerance++;
   if(v.exceeds){t.over5++;t.over5Rows.push(detail());}
   if(v.ratio>t.max5){t.max5=v.ratio;t.critical=detail();}
  }
 }
 if(hit){t.pairs++;t[column?'columns':'beams']++;if(clear)t.clear++;}
 return hit;
}

function run(model,{cc=1,bc=1,shear=1,n=8,alpha=1,reference,alternates=false,compare=false}={}){
 const raw=frame35(model),sections=sections35(model);
 const f=alpha!==1?scaleFrame(raw,alpha):cc!==1||bc!==1||shear!==1?diagnostic(raw,{cc,bc,shear}):raw;
 const roles=new Map(role37(model).map(r=>[r.member,r]));
 const cases=studyCases(model,true),geometry=effectiveLengths(f,sections);
 const transfer=transferSolver(f),support=compare?supportChecks(model):null,contacts=[];
 const dead=solve35(f,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')},n).first;
 const stories=[],fields=alpha!==1?['direct']:alternates?['direct','deltaS','deltaS7','deltaCenter']:['direct','deltaS'];
 const counts=Object.fromEntries(fields.map(k=>[k,{all:totals(),basic:totals(),hits:new Set()}]));
 let equilibrium=0,axialResidual=0,firstError=0;
 eq(cases.length,100);eq(count(cases,symmetric),22);
 for(const [i,c]of cases.entries()){
  const a=solve35(f,c,n),st=storyResults(f,c,geometry,a,dead);
  stories.push(...st);
  eq(!c.offset&&model.loadCombinations.some(r=>r.type==='strength'&&r.id===c.comboId),i<18);
  const end={direct:a.direct};
  axialResidual=max(axialResidual,a.direct.axialResidual);
  for(const route of fields.slice(1)){
   const t=transfer35(f,transfer,a,st,route);
   for(const s of st)for(const r of s.columns){
    const v=physicalEnds(t.end.get(r.memberId),r.axis);
    v.forEach((m,j)=>near(m,r.locked[j]+s[route]*r.sway[j]));
   }
   equilibrium=max(equilibrium,t.globalError,t.jointError,t.elementError,t.axialError);
   end[route]=t;
  }
  if(support)contacts.push({comboId:c.comboId,offset:c.offset,support:{
   direct:support.check(c,a.direct),sway:support.check(c,end.deltaS)}});
  for(const e of f.elements){
   const id=e.m.id,key=[c.comboId,c.offset,id].join('|'),r=roles.get(id);
   const tag=symmetric(c)&&/^C[123][01]1$/.test(id);
   const path=e.col?columnMoments(e,a.direct):null;
   const first=a.first.end.get(id);
   if(reference){
    if(alpha===1)reference.set(key,first);
    else for(const j of [4,5,10,11])firstError=max(firstError,abs(first[j]-reference.get(key)[j]));
   }
   for(const route of fields){
    const t=counts[route],force=end[route].end.get(id);
    const row={length:e.L,lo:r.faces[0],hi:e.L-r.faces[1],fields:{}};
    for(const axis of ['My','Mz']){
     const total=path&&route==='direct'?path[axis]:physicalEnds(force,axis);
     row.fields[axis]={first:physicalEnds(first,axis),total,
      w:!e.col&&axis==='Mz'?a.loads.udl.get(id):0};
    }
    if(tally(t.all,tag,e.col,key,row,force))t.hits.add(key);
    if(i<18)tally(t.basic,tag,e.col,key,row,force);
   }
  }
 }
 for(const t of Object.values(counts)){
  eq(t.hits.size,t.all.pairs);eq(t.all.columnEnds,7200);eq(t.basic.columnEnds,1296);
  eq(t.all.tiny,264);eq(t.basic.tiny,60);
 }
 const axes=stories.flatMap(s=>s.columns),known=stories.filter(s=>s.Q!==null);
 const lengths={k:range(geometry,g=>g.k),lu:range(geometry,g=>g.lu),
  braced:range(geometry,g=>g.bracedSlenderness),sway:range(geometry,g=>g.slenderness),
  k1Short:count(axes,r=>r.braced.shortBraced),swayShort:100*count(geometry,g=>g.shortUnbraced),
  ratioUndefined:count(axes,r=>r.braced.ratio===null),
  k1MinimumLimit:min(...axes.map(r=>r.braced.limit)),
  Ise:range(geometry,g=>g.Ise),EI7:range(geometry,g=>g.EI7),EI8:range(geometry,g=>g.EI8),
  maxDeltaS:max(...stories.map(s=>s.deltaS)),maxDeltaS7:max(...stories.map(s=>s.deltaS7)),
  maxDeltaCenter:max(...stories.map(s=>s.deltaCenter)),maxDeltaNS:max(...axes.map(r=>r.braced.delta)),
  ...flags};
 const q={rows:stories.length,known:known.length,byQ:count(stories,s=>s.byQ===true),
  max:max(...known.map(s=>s.Q)),maxEdge:max(...known.map(s=>s.edgeQ)),
  undefined:count(stories,s=>s.Q===null),unexcited:count(stories,s=>s.unexcited),
  zeroWithDrift:count(stories,s=>s.Q===null&&s.delta0>1e-10),
  zeroWithTotal:count(stories,s=>s.Q===null&&s.deltaTotal>1e-10),
  byEnd:count(stories,s=>s.byEnd),neither:count(stories,s=>s.route==='SWAY')};
 return {n,cc,bc,shear,alpha,counts,q,lengths,equilibrium,axialResidual,firstError,
  loads:compare?auditLoads(model,sections):null,contact:support?.summarize(contacts)};
}
function overlap(before,after){
 const dropped=[...before].filter(k=>!after.has(k)),added=[...after].filter(k=>!before.has(k));
 return {retained:after.size-added.length,dropped:dropped.length,added:added.length,addedKeys:added,droppedKeys:dropped};
}
function compact(r){
 const pick=({all:t,basic:b})=>({basic:b.pairs,all:t.pairs,intervals:t.intervals,
  finite:t.finite,width:t.width,peak:t.peak,max5:t.max5,over5:t.over5,
  endOver:t.endOver,faceOver:t.faceOver,critical:t.critical});
 return {n:r.n,cc:r.cc,bc:r.bc,shear:r.shear,alpha:r.alpha,firstError:r.firstError,
  direct:pick(r.counts.direct),sway:r.counts.deltaS&&pick(r.counts.deltaS)};
}

export function inspect38(model=trial38(),{sensitivity=false}={}){
 const source=frameHash(model);
 eq(source,C38,'C38 model identity required');
 const j=trial37();eq(frameHash(j),J37);
 const original=run(j,{compare:true}),reference=new Map();
 const main=run(model,{reference,alternates:true,compare:true});
 eq(reference.size,3900);
 const basics=new Set(model.loadCombinations.filter(t=>t.type==='strength').map(t=>t.id));
 const basicHits=hits=>new Set([...hits].filter(k=>{
  const [id,offset]=k.split('|');return offset==='0'&&basics.has(id);
 }));
 const changes={};
 for(const route of ['direct','deltaS']){
  const a=original.counts[route],b=main.counts[route],d=overlap(a.hits,b.hits);
  changes[route]={...d,basicChange:overlap(basicHits(a.hits),basicHits(b.hits)),basic:[a.basic.pairs,b.basic.pairs],all:[a.all.pairs,b.all.pairs],
   maxColumnV:[a.all.maxColumnV,b.all.maxColumnV],maxBeamV:[a.all.maxBeamV,b.all.maxBeamV],
   maxP:[a.all.maxP,b.all.maxP]};
 }
 const scales=[compact(main)];
 for(const alpha of sensitivity?[2,4,8,16,32]:[32]){
  const r=run(model,{alpha,reference});
  assert(r.firstError<1e-8);
  eq(r.counts.direct.hits,main.counts.direct.hits);
  scales.push(compact(r));
 }
 for(const group of Object.values(main.counts))delete group.hits;
 const tests=sensitivity?[{cc:.95},{cc:.99},{cc:1.01},{cc:1.05},{bc:.95},{bc:1.05},{shear:0},{n:16}]:[];
 const variants=tests.map(options=>compact(run(model,options)));
 eq(frameHash(model),source);eq(frameHash(j),J37);
 return {source,baseline:J37,...flags,changes,baselineLoads:original.loads,main,scales,variants};
}

function verify(r){
 const {changes:d,main:m,scales}=r,{q,lengths:g,counts:t}=m;
 eq(r.source,C38);eq(r.baseline,J37);
 for(const [k,v]of Object.entries(flags))eq(r[k],v);
 eq([d.direct.basic,d.direct.all,d.deltaS.basic,d.deltaS.all],
  [[692,690],[3868,3842],[474,432],[2824,2694]]);
 eq([d.direct.dropped,d.direct.added,d.deltaS.dropped,d.deltaS.added],[30,4,150,20]);
 eq([q.rows,q.known,q.byQ,q.undefined,q.unexcited,q.zeroWithDrift,q.zeroWithTotal,q.byEnd,q.neither],
  [600,264,264,336,174,120,162,426,0]);
 near(q.max,.00346275129646);
 eq([g.k1Short,g.swayShort,g.ratioUndefined,g.k1MinimumLimit],[3600,0,132,22]);
 assert(g.braced[1]<22&&g.sway[0]>22);
 near(g.Ise[0],.000444892027482,1e-12);
 near(g.EI7[0],293833.01883,1e-4);near(g.EI8[1],409709.22667,1e-4);
 near(m.loads.dead,1831.1266128);near(m.loads.baseShear,274.66899192);
 assert(m.equilibrium<1e-7&&m.axialResidual<1e-8);
 eq([m.contact.direct.partial,m.contact.sway.partial],[16,16]);
 eq(d.direct.basicChange.droppedKeys,['MIN-EX-N|0|C111','MIN-EX-P|0|C101']);
 eq([d.direct.basicChange.added,d.deltaS.basicChange.added],[0,0]);
 const table=[
  [t.direct,690,3842,6296,6296,0,0,0,0,12,1.04988927457],
  [t.deltaS,432,2694,3728,3728,0,8,0,12,28,1.03950164529],
  [t.deltaS7,432,2694,3728,3728,8,20,0,12,36,1.05525694237],
  [t.deltaCenter,432,2696,3734,3728,26,20,6,12,48,1.68408598567]
 ];
 for(const [{all:a,basic:b},basic,pairs,z,zero,over,face,end,reversed,changes,ratio]of table){
  eq([b.pairs,a.pairs,a.intervals,a.containZero,a.finite],[basic,pairs,z,zero,z]);
  eq([a.endOver,a.faceOver,a.over5,a.face5,a.finiteOverWithoutTolerance],[end,0,over,face,over]);
  eq([a.reversal,a.changeOver5],[reversed,changes]);
  near(a.max5,ratio,1e-7);
 }
 if(r.variants.length){
  eq(r.variants.map(({direct:a,sway:b})=>[a.over5,b.over5,a.endOver,b.endOver,a.faceOver,b.faceOver]),
   [[8,4,4,4,0,0],[4,0,0,0,0,0],[6,12,6,6,4,8],[12,12,0,16,0,0],
    [16,12,0,16,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]);
  const fine=r.variants.at(-1);
  eq([fine.n,fine.direct.all,fine.sway.all],[16,3842,2694]);
  near(fine.direct.max5,t.direct.all.max5,1e-7);
 }
 for(const s of scales){
  eq([s.direct.basic,s.direct.all,s.direct.intervals,s.direct.finite],[690,3842,6296,6296]);
  assert(s.firstError<1e-8&&s.direct.peak>0);
 }
 assert(scales.at(-1).direct.width<scales[0].direct.width/30);
 eq(scales.at(-1).alpha,32);
 // Boundary examples. Neither a tiny moment nor zero shear creates a pass.
 eq(qRoute(400,0,3,0).Q,null);eq(qRoute(400,0,3,.002).byQ,null);
 eq(endMoment(0,0,1.05).ratio,null);eq(endMoment(0,.00001,1.05).exceeds,true);
 eq(endMoment(-10,-10.5,1.05).exceeds,false);eq(endMoment(-10,10.5001,1.05).exceeds,true);
 eq(endMoment(10,14,1.4).exceeds,false);eq(endMoment(10,14.001,1.4).exceeds,true);
 // Both physical ends pass. The two internal zeroes do not coincide.
 const interior=scan35(1,[-1,1],[-.99,1.01]);
 eq(interior.ends,[false,false]);eq(interior.zones.length,1);eq(interior.zones[0].zero,true);
}

if(import.meta.main){
 const args=process.argv.slice(2);
 assert(args.includes('--check')&&new Set(args).size===args.length&&
  args.every(k=>['--check','--json','--sensitivity'].includes(k)),
  'usage: node tools/elastic/rc38-restraint.mjs --check [--sensitivity] [--json]');
 const model=trial38(),bad=structuredClone(model);
 bad.loads[0].P+=.001;
 assert.throws(()=>inspect38(bad),/C38 model identity/);
 const r=inspect38(model,{sensitivity:args.includes('--sensitivity')});
 verify(r);
 if(args.includes('--json'))console.log(JSON.stringify(r));
 else{
  console.log('C38',r.source,'NOT_APPROVED');
  for(const [k,{all:a,basic:b}]of Object.entries(r.main.counts))
   console.log(k,'basic/all',b.pairs,a.pairs,'column-end 5%',a.over5,'end/face 1.4',a.endOver,a.faceOver);
  const {q,lengths:g}=r.main;
  console.log('Q known/unknown',q.known,q.undefined,'short k=1/sway',g.k1Short,g.swayShort);
  console.log('Common E,G scaling',r.scales.map(s=>s.alpha).join(','),'variants',r.variants.length,
   'waiverApplied',r.waiverApplied);
 }
}
