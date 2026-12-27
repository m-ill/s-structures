// J37 8-division direct result only. Reconcile the 1.4 member/axis inventory
// with story-direction Q and column-end 5% evidence. No waiver or approval.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const source=name=>import(pathToFileURL(resolve('src',name+'.js')));
const rc=name=>source('design/rc31/'+name);
const {trial37,J37}=await rc('rc37Model');
const {frameHash}=await rc('analysis');
const {stableHash}=await source('core/stableHash');
const {runScope37,moment37}=await rc('rc37Scope');
const {effectiveLengths,qRoute}=await rc('rc35Limits');
const {motion}=await rc('rc35Frame');
const {endMoment}=await rc('rc34EndMoment');
const args=process.argv.slice(2);
assert(args.length&&args.every(t=>['--check','--json'].includes(t))&&new Set(args).size===args.length,
 'Run at repository root with --check [--json].');
const {abs,max,min}=Math,eq=assert.deepStrictEqual;
const near=(a,b,e=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<=e,a+' vs '+b);
const sum=(a,f)=>a.reduce((n,v)=>n+f(v),0);
const count=(a,f)=>a.filter(f).length;
const model=trial37(),node=new Map(model.nodes.map(n=>[n.id,n])),members=new Map(model.members.map(m=>[m.id,m]));
eq(J37,'ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69');
eq(frameHash(model),J37);
const signature='a7347861abfcbb846914f02de5ba4d88bb18598aec7b1f5e5971327300138a43';
const cases=[],stories=[],pairs=[],events=[],faceProbes=[];
const groups=['Q','QUIET','OVER5','WITHIN5'];
const token=(...p)=>p.join('|');
const keys=new Set(),geometry=new Map();
const basic=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
// Check the actual eccentric force resultant in every affected floor,
// not just the offset attached to a matching combination label.
function verifyCase(c,isBase){
 const {comboId,offset,combo:{id,factors}}=c,k=token(comboId,offset);
 eq(id,comboId);eq(isBase,offset===0&&basic.has(id));
 assert(!keys.has(k)&&[-.05,0,.05].includes(offset));
 keys.add(k);cases.push([id,offset,factors]);
 const seismic=Object.keys(factors).filter(x=>/^E[XY](-NEG)?$/.test(x));
 if(!offset)assert(c.model===model);
 if(!seismic.length){eq(offset,0);return;}
 eq(seismic.length,1);
 const pattern=seismic[0],isX=pattern[1]==='X',arm=isX?'y':'x',centre=isX?3.4:2.3,span=isX?7.2:5;
 for(const s of model.stories){
  const loads=c.model.loads.filter(l=>l.case===pattern&&node.get(l.node).z===s.topZ);
  eq(loads.length,6);assert(loads.every(l=>l.P>0));
  near(sum(loads,l=>l.P*(node.get(l.node)[arm]-centre))/sum(loads,l=>l.P),span*offset);
 }
}
function storyClass(s,frame,a){
 const {story,direction,Q,Vu,delta0,deltaTotal,deltaGravity,sumPu,height,unexcited,byQ,byEnd,route,overFive,tiny,columns}=s;
 const j=direction==='X'?0:1;
 eq(columns.length,6);
 for(const q of columns)eq(q.axis,j?'My':'Mz');
 near(sumPu,sum(columns,q=>q.P),1e-7);
 near(Vu,-sum(columns,q=>a.first.end.get(q.memberId)[j+1]),1e-7);
 const drifts=columns.map(q=>{
  const m=members.get(q.memberId),ux=n=>motion(frame,a.horizontal.u,n)[j];
  return abs(ux(m.n2)-ux(m.n1));
 });
 near(delta0,max(...drifts),1e-12);
 if(Vu===0)eq([Q,byQ,s.qReason],[null,null,'ZERO_SHEAR']);
 else{near(Q,sumPu*delta0/(abs(Vu)*height),1e-12);assert(byQ&&Q<=.05);}
 const swayMax=max(...columns.flatMap(q=>q.sway.map(abs)));
 eq(unexcited,Q===null&&swayMax<=1e-9);
 eq(overFive,sum(columns,q=>q.overFive.filter(Boolean).length));
 eq(byEnd,!unexcited&&overFive===0&&tiny<12);
 const group=Q!==null?'Q':unexcited?'QUIET':overFive?'OVER5':'WITHIN5';
 eq(route,{Q:'BOTH',QUIET:'NO_EXCITATION',OVER5:'SWAY',WITHIN5:'ENDS'}[group]);
 return {story,direction,group,Q,Vu,delta0,deltaTotal,deltaGravity,sumPu,height,byQ,byEnd,route,overFive,tiny,swayMax};
}
function observe({source,divisions,extended,c,method,rows,stories:local,isBase,frame,sections,a}){
 if(method!=='direct')return;
 eq([source,divisions,extended,rows.length,local.length],[J37,8,true,39,6]);
 verifyCase(c,isBase);
 const ctx={combo:c.comboId,offset:c.offset,base:isBase},lookup=new Map();
 if(!geometry.size)for(const g of effectiveLengths(frame,sections)){
  const {memberId:id,axis,story,direction,lu,k,r,slenderness,bracedSlenderness}=g;
  near(k*lu/r,slenderness);near(lu/r,bracedSlenderness);
  assert(slenderness>22&&bracedSlenderness<22);
  geometry.set(id+axis,{id,axis,story,direction,lu,k,r,slenderness,bracedSlenderness});
 }
 for(const s of local){
  eq([s.comboId,s.offset],[ctx.combo,ctx.offset]);
  const st={...ctx,...storyClass(s,frame,a)};
  stories.push(st);
  for(const col of s.columns){
   const k=col.memberId+col.axis,g=geometry.get(k);
   eq([g.story,g.direction],[st.story,st.direction]);
   assert(col.braced.shortBraced&&col.braced.limit>=22&&col.P>0&&col.Pdirect>0);
   assert(!lookup.has(k));lookup.set(k,{st,col});
  }
 }
 eq(lookup.size,36);eq(new Set(rows.map(t=>t.member)).size,39);
 for(const row of rows){
  const {member,role,over,clear,length,lo,hi}=row,m=members.get(member),column=role==='COMPRESSION';
  eq([row.combo,row.offset,row.method],[ctx.combo,ctx.offset,'direct']);
  eq(column,member.startsWith('C'));
  const axes=['My','Mz'].map(axis=>{
   const zs=row.zones.filter(z=>z.axis===axis),hit=zs.length>0;
   assert(zs.every(z=>z.zero&&z.witness&&z.end>z.start&&abs(z.witness.first)>0));
   const item={axis,hit,clear:zs.some(z=>z.overClear),intervals:zs.map(z=>[z.start,z.end])};
   const entry=lookup.get(member+axis);
   eq(Boolean(entry),column);
   if(!column){if(hit)eq(axis,'Mz');return item;}
   const {st,col}=entry;
   Object.assign(item,{group:st.group,direction:st.direction,story:st.story,own5:col.overFive.some(Boolean),ends:[]});
   for(let i=0;i<2;i++){
    const end=i?'j':'i',x=i?length:0,at=moment37(row,axis,x),test=endMoment(at.one,at.two,1.05);
    near(at.one,col.first[i]);near(at.two,col.direct[i]);
    eq(test.exceeds,col.overFive[i]);eq(at.exceeds,false);
    // End coordinates are joint centres. Keep panel-face probes separate.
    const cut=moment37(row,axis,i?hi:lo),ft=endMoment(cut.one,cut.two,1.05);
    const face={x:cut.x,first:cut.one,second:cut.two,ratio:ft.ratio,over5:ft.exceeds};
    assert(!cut.exceeds);
    if(face.over5)faceProbes.push({...ctx,member,axis,end,...face});
    item.ends.push({end,x,first:at.one,second:at.two,ratio:test.ratio,over5:test.exceeds,face});
    if(!test.exceeds)continue;
    const joint=m[i?'n2':'n1'];
    events.push({...st,member,axis,end,x,node:joint,elevation:node.get(joint).z,
     first:at.one,second:at.two,ratio:test.ratio,face,hit,pair:over});
   }
   return item;
  });
  eq(over,axes.some(x=>x.hit));eq(clear,axes.some(x=>x.clear));
  const incidence=axes.filter(x=>x.hit).map(x=>x.group??'BEAM').sort().join('+');
  pairs.push({...ctx,member,role,over,clear,incidence,lo,hi,axes});
 }
}
const result=runScope37(model,{divisions:8,extended:true,observe});
eq([result.source,frameHash(model),stableHash(cases),geometry.size,keys.size],[J37,J37,signature,36,100]);
eq([result.sourceRowsReclassified,result.designTransferAllowed,result.appliedToModel,result.fabricationApproved,
 result.lengths.bracingVerified,result.lengths.waiverApplied],[0,false,false,false,false,false]);
eq([cases.filter(v=>v[1]===0).length,cases.filter(v=>v[1]===-.05).length],[60,20]);
const forKey=(r,e)=>r.combo===e.combo&&r.offset===e.offset;
const col=r=>r.role==='COMPRESSION';
const fiveIds=[
 ['MAX-EX-N','C111','C301'],['MAX-EX-P','C101','C311'],
 ['K5_D1.2_EX_L_S0.2','C101','C311'],['K5_D1.2_EX-NEG_L_S0.2','C111','C301']
];
eq(events.map(e=>token(e.combo,e.offset,e.member,e.axis,e.end)).sort(),
 fiveIds.flatMap(([id,a,b])=>[a,b].map(v=>token(id,0,v,'My','i'))).sort());
for(const e of events){
 const sameStory=r=>r.story===e.story&&r.direction===e.direction&&r.combo===e.combo;
 eq([e.Q,e.Vu,e.group,e.direction,e.hit,e.pair,e.x],[null,0,'OVER5','Y',false,e.story===3,0]);
 assert(e.delta0<1e-12&&e.deltaTotal>1e-10&&e.ratio>1.05&&e.ratio<1.4);
 const roof=e.story===3;
 eq(e.node,'N'+(roof?2:0)+e.member.slice(2));
 near(e.elevation,roof?6.6:0);near(e.height,roof?3:3.6);
 near(e.sumPu,(roof?513.4228416:2131.577424)+(e.base?0:7.2),1e-6);
 near(e.first,roof?-.005032479493:-.053953049512,1e-8);
 near(e.second,roof?(e.base?-.005608449175:-.005610357190):
  (e.base?-.057488993503:-.057490465627),1e-8);
 assert(e.delta0<3e-15);
 near(e.deltaTotal,e.deltaGravity,1e-12);
 near(e.face.x,e.story===3 ? .4175 : 0);assert(e.face.over5);
 const peers=pairs.filter(r=>forKey(r,e)&&col(r)&&r.axes.some(a=>a.story===e.story&&a.axis===e.axis&&a.hit));
 e.peerHits=peers.map(p=>p.member).sort();
 eq(e.peerHits,['00','02','10','12'].map(g=>'C'+e.story+g));
 const own=pairs.find(r=>forKey(r,e)&&r.member===e.member);
 eq(own.axes.filter(v=>v.hit).map(v=>v.axis),e.story===3?['Mz']:[]);
 // A different offset cannot suppress an event in the original case.
 e.offsetControls=[-.05,.05].map(offset=>{
  const q=stories.find(s=>sameStory(s)&&s.offset===offset);
  const p=pairs.find(r=>r.combo===e.combo&&r.offset===offset&&r.member===e.member);
  const end=p.axes.find(a=>a.axis===e.axis).ends.find(b=>b.end===e.end);
  eq([q.Vu,q.Q,q.group,q.overFive,end.over5],[0,null,'WITHIN5',0,false]);
  near(q.delta0,roof ? .000041676199 : .000060703528,1e-10);
  return {offset,Vu:q.Vu,Q:q.Q,delta0:q.delta0,...end};
 });
}
function summarize(base){
 const keep=p=>!base||p.base,S=stories.filter(keep),P=pairs.filter(keep),E=events.filter(keep);
 const C=P.filter(col),B=P.filter(p=>!col(p)),A=C.flatMap(p=>p.axes),H=A.filter(a=>a.hit);
 const hits=C.filter(c=>c.over),beams=B.filter(b=>b.over);
 const t=base?result.direct.basic:result.direct.all,n=base?18:100;
 eq([S.length,P.length,C.length,B.length,A.length],[6*n,39*n,18*n,21*n,36*n]);
 const faceProbeCount=faceProbes.filter(keep).length;
 eq(faceProbeCount,base?8:20);
 eq([t.pairs,t.over,t.columns,t.beams,t.overAxes,t.intervals,t.over5,t.endOver,t.faceOver,t.clear],
  base?[702,692,314,378,928,1184,4,0,0,690]:[3900,3868,1768,2100,5176,6574,8,0,0,3846]);
 eq([hits.length,beams.length,hits.length+beams.length,E.length],[t.columns,t.beams,t.over,t.over5]);
 const total=rows=>sum(rows,p=>sum(p.axes,a=>a.intervals.length));
 eq([total(C),total(B),total(P)],[H.length,base?634:3498,t.intervals]);
 eq([t.finiteWitnesses,t.containZero,t.overAxes],[t.intervals,t.intervals,H.length+B.length]);
 assert(beams.every(p=>p.incidence==='BEAM'&&p.clear));
 const strata=groups.map(group=>{
  const s=S.filter(r=>r.group===group),a=A.filter(x=>x.group===group),h=a.filter(x=>x.hit);
  return {group,stories:s.length,axes:a.length,hitAxes:h.length,My:count(h,v=>v.axis==='My'),
   Mz:count(h,v=>v.axis==='Mz'),clear:count(h,v=>v.clear),tiny:sum(s,v=>v.tiny)};
 });
 eq(strata.map(v=>[v.stories,v.axes,v.hitAxes,v.My,v.Mz,v.clear,v.tiny]),base?
  [[48,288,250,132,118,228,0],[45,270,240,60,180,240,60],[4,24,16,16,0,16,0],[11,66,44,44,0,44,0]]:
  [[264,1584,1356,720,636,1210,0],[174,1044,912,264,648,912,264],[8,48,32,32,0,32,0],[154,924,776,424,352,768,0]]);
 eq([count(H,a=>a.axis==='My'),count(H,a=>a.axis==='Mz')],base?[252,298]:[1440,1636]);
 eq([count(hits,p=>p.axes.every(a=>a.hit)),count(hits,p=>!p.axes.every(a=>a.hit))],base?[236,78]:[1308,460]);
 near(max(...S.map(r=>r.Q??-Infinity)),.003732853967,1e-10);
 const incidence={};
 for(const p of hits)incidence[p.incidence]=(incidence[p.incidence]??0)+1;
 eq(incidence,base?{
  Q:38,QUIET:32,OVER5:4,WITHIN5:4,'OVER5+Q':12,'Q+WITHIN5':28,'Q+QUIET':172,
  'QUIET+QUIET':12,'QUIET+WITHIN5':12}:{
  Q:192,QUIET:136,OVER5:8,WITHIN5:124,'OVER5+Q':24,'Q+WITHIN5':580,'Q+QUIET':560,
  'QUIET+QUIET':72,'QUIET+WITHIN5':72});
 const overlap={
  ownAxis:count(H,a=>a.own5),ownPair:count(hits,r=>r.axes.some(x=>x.own5)),
  sameStoryDirection:count(H,a=>a.group==='OVER5'),
  sameStoryPair:count(hits,r=>E.some(e=>forKey(r,e)&&r.axes[0].story===e.story)),
  sameCasePair:count(hits,r=>E.some(e=>forKey(r,e)))};
 eq([overlap.ownAxis,overlap.ownPair,overlap.sameStoryDirection,overlap.sameStoryPair,overlap.sameCasePair],
  base?[0,2,16,22,32]:[0,4,32,44,64]);
 return {cases:n,pairs:P.length,over:t.over,columnPairs:t.columns,beamPairs:t.beams,
  columnHitAxes:H.length,beamHitAxes:beams.length,beamIntervals:total(B),columnIntervals:total(C),
  columnEnds:t.columnEnds,overFive:E.length,faceProbeCount,maxQ:max(...S.map(r=>r.Q??-Infinity)),strata,incidence,overlap};
}
eq(qRoute(1000,0,3,0).Q,null);eq(qRoute(1000,0,3,.001).Q,null);
eq([qRoute(1,1,1,.05).byQ,qRoute(1,1,1,.05+1e-12).byQ],[true,false]);
for(const limit of [1.05,1.4])
 eq([endMoment(1,-limit,limit).exceeds,endMoment(1,-limit-1e-6,limit).exceeds],[false,true]);
eq([endMoment(0,0,1.4).ratio,endMoment(0,1e-5,1.4).exceeds],[null,true]);
const summary={schema:'rc37-q-map-v1',status:'REVIEW_REQUIRED',source:J37,signature,
 method:'direct',divisions:8,bracingVerified:false,waiverApplied:false,shortColumnExemptionApplied:false,kAccepted:false,
 sourceRowsReclassified:0,designTransferAllowed:false,appliedToModel:false,fabricationApproved:false,
 engineeringQualification:'NOT_ESTABLISHED',basic:summarize(true),all:summarize(false)};
if(args.includes('--json'))Object.assign(summary,{
 units:{length:'m',drift:'m',force:'kN',moment:'kN m',offset:'fraction'},
 events,faceProbes,geometry:[...geometry.values()],cases,stories,pairs
});
console.log(JSON.stringify(summary));
