import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {runDesign,verifyDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {proposedModel,verifyProposal} from '../../src/design/engine/proposedModel.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';

const ids=['A','B','C'],spans=[3,8,2];
const properties={ // A, density, strong-axis EI in m², t/m³ and kN·m²
 h400:[.008412,7.85,205e6*.000237],h300:[.004678,7.85,205e6*.0000721],
 rc3050:[.15,2.4,22.7e6*.003125]
};
const gravity=id=>properties[id][0]*properties[id][1]*9.80665;
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+' vs '+b);

function request({inverse=false,mixed=false,mode='native',direct=false}={}){
 const model=createModel();
 Object.assign(model.analysisSettings,{includeSelfWeight:mode==='native',shearDeformation:false,
  pDeltaMethod:direct?'direct':'off'});
 model.loadCases=[{id:'D',name:'D',type:'dead'}];
 model.loadCombinations=[{id:'S',name:'S',type:'service',factors:{D:1}}];
 if(mixed)model.loadCombinations.unshift({id:'U',name:'U',type:'strength',factors:{D:1.4}});
 model.nodes=[0,3,11,13].map((x,i)=>({id:'n'+i,x,y:0,z:0,
  support:'custom',fix:[i===0,true,true,i===0,false,false]}));
 const sections=[inverse?'h300':'h400',mixed?'rc3050':'h400','h400'];
 for(const [i,id] of ids.entries()){
  const secId=sections[i],matId=secId==='rc3050'?'concrete':'steel';
  model.members.push({id,n1:'n'+i,n2:'n'+(i+1),type:'frame',matId,secId});
  const w=[2,mixed?13.2:10,1][i]+(mode==='delta'?gravity(secId):0);
  model.loads.push({id:'w'+i,member:id,type:'udl',case:'D',dir:'-z',w});
 }
 if(direct)model.loads.push({id:'axial',type:'nodal',node:'n3',case:'D',dir:'-x',P:mixed?8:130});
 return {version:DESIGN_VERSION,model,analysis:{selfWeight:mode},
  members:ids.map(id=>({id,group:id,locked:id==='B'||inverse&&id==='C'})),
  catalog:{steel:{sectionId:['h300','h400']}},
  // Deliberately tight test limits to cross a review boundary.
  settings:{mode:'section',grouping:'member',maxIterations:1,deflectionLimit:mixed?250:inverse?1875:1500}};
}

// Independent four-rotation slope-deflection system on vertical supports.
// The constant axial load adds the signed slope block of geometric stiffness.
// No section lookup or frame solver from the app enters this calculation.
function reference(req,sections,axialFactor=1){
 const steel=sections[1]==='h400';
 const P=axialFactor*(req.model.loads.find(l=>l.id==='axial')?.P??0);
 const EI=sections.map(k=>properties[k][2]),w=sections.map((k,i)=>[2,steel?10:13.2,1][i]+gravity(k));
 const diag=[0,0,0,0],f=[0,0,0,0],off=[],k=[];
 for(let i=0;i<3;i++){
  const L=spans[i],fixed=w[i]*L**2/12;
  k[i]=4*EI[i]/L-4*P*L/30;
  off[i]=2*EI[i]/L+P*L/30;
  diag[i]+=k[i];diag[i+1]+=k[i];
  f[i]-=fixed;f[i+1]+=fixed;
 }
 for(let i=1;i<4;i++){
  const factor=off[i-1]/diag[i-1];
  diag[i]-=factor*off[i-1];f[i]-=factor*f[i-1];
 }
 const r=[0,0,0,f[3]/diag[3]];
 for(let i=2;i>=0;i--)r[i]=(f[i]-off[i]*r[i+1])/diag[i];
 const L=spans[1],q=w[1],fixed=q*L**2/12;
 const left=-(k[1]*r[1]+off[1]*r[2]+fixed),right=off[1]*r[1]+k[1]*r[2]-fixed;
 const x=Math.max(0,Math.min(L,L/2+(right-left)/(q*L)));
 const peak=Math.max(Math.abs(left),Math.abs(right),left+(right-left)*x/L+q*x*(L-x)/2);
 let mm=0;
 for(let j=0;j<=20;j++){
  const t=j/20;
  const v=L*(t*(1-t)**2*r[1]+t*t*(t-1)*r[2])-q*L**4*t*t*(1-t)**2/(24*EI[1]);
  mm=Math.max(mm,1000*Math.abs(v));
 }
 return {mm,peak,weight:w.reduce((s,v,i)=>s+v*spans[i],0)};
}

const middle=s=>s.rows.find(r=>r.id==='B');
const check=(s,id)=>middle(s).checks.find(c=>c.id===id);
const sectionIds=s=>ids.map(id=>s.rows.find(r=>r.id===id).spec.sectionId??'rc3050');
function verifyState(req,s){
 const ref=reference(req,sectionIds(s));
 close(check(s,'service-chord').demand,ref.mm);
 for(const c of s.analysis.combinations){
  close(c.reaction[2],ref.weight*(c.comboId==='U'?1.4:1));
  close(c.load[2],-c.reaction[2]);
  // Rebuild geometric stiffness for factored axial load before scaling UDLs.
  if(c.comboId==='U')close(check(s,'rc-section-strength').demand,1.4*reference(req,sectionIds(s),1.4).peak);
 }
 return ref;
}

function exercise(args){
 const req=request(args);
 // Product-book migration fills missing design settings. Compare effective
 // inputs so a defaulted copy is accepted and changed restraints are rejected.
 if(args.mode==='add')delete req.model.designParams;
 if(args.direct&&!args.inverse)req.model.designParams={members:{B:{Ky:1}}};
 const saved=structuredClone(req);
 const result=runDesign(req);
 verifyDesign(result,req);
 assert.deepEqual(req,saved);
 const {before,after}=result;
 assert.deepEqual(middle(before).spec,middle(after).spec);
 const start=verifyState(req,before),end=verifyState(req,after);
 close(after.analysis.selfWeight.deltaKN,end.weight-start.weight);
 assert.equal(after.analysis.method,args.direct?'direct':'linear');
 assert.equal(result.replayed,true);
 const events=result.history.flatMap(h=>h.attempts);
 if(args.inverse){
  // Only the healthy side span is editable. It must be allowed to gain
  // weight if that is the sole way to fix the locked middle span.
  assert.equal(before.summary.ng,1);
  assert.deepEqual(result.changed,['A']);
  assert.ok(end.weight>start.weight);
 }else{
  assert.equal(before.summary.ng,0);
  const rejected=events.filter(e=>!e.accept&&e.reason==='NEW_PROBLEM');
  assert.ok(rejected.some(e=>e.groups.length===2));
  if(args.mixed)assert.ok(rejected.some(e=>e.groups.length===1&&e.groups[0]==='A'));
  for(const {groups,problem:p} of rejected){
   const sec=sectionIds(before);
   for(const id of groups)sec[ids.indexOf(id)]='h300';
   const bad=reference(req,sec,args.mixed?1.4:1);
   assert.equal(p.memberId,'B');
   assert.equal(p.id,args.mixed?'rc-section-strength':'service-chord');
   assert.equal(p.comboId,args.mixed?'U':'S');
   // Reuse the unchanged section resistance solely as a denominator.
   const ratio=args.mixed?1.4*bad.peak/check(before,p.id).capacity:bad.mm*req.settings.deflectionLimit/8000;
   assert.ok(ratio>1);close(p.ratio,ratio);
  }
  assert.deepEqual(result.changed,args.mixed?['C']:['A']);
  assert.ok(end.weight<start.weight);
 }
 assert.ok(events.some(e=>e.accept));
 assert.equal(result.status,'OK');
 assert.equal(after.summary.ng+after.summary.unchecked,0);
 const model=extractProductModel(JSON.stringify(createProductBook(proposedModel(req,result))));
 verifyProposal(model,req,result);
 assert.equal(model.loads.length,req.model.loads.length+after.analysis.selfWeight.addedLoads);
 const analysis={selfWeight:args.mode==='delta'?'delta':'native'};
 const replay={...req,model,analysis,members:[],settings:{...req.settings,mode:'evaluate'}};
 const again=runDesign(replay);
 assert.equal(again.status,'OK');
 assert.equal(again.after.analysis.selfWeight.addedLoads,0);
 assert.deepEqual(sectionIds(again.after),sectionIds(after));
 verifyState(replay,again.after);
 if(args.direct&&!args.inverse){
  // A changed buckling restraint leaves equilibrium and actions identical.
  model.designParams.members.B={Ky:1.75};
  const stale=runDesign(replay);
  assert.equal(middle(stale.after).actionHash,middle(after).actionHash);
  assert.equal(check(stale.after,'steel-slenderness').status,'NG');
  assert.throws(()=>verifyProposal(model,req,result),{code:'DESIGN_COPY_INPUT'});
 }
 return after;
}

// Use otherwise valid proposals with identical frame actions. A matching
// set of bar coordinates alone cannot establish the calculation inputs.
function proposal(seed,clearLength=7.6){
 const req=request({mixed:true});
 req.settings.mode='evaluate';
 req.seed=seed;
 req.members[1].clearLength=clearLength;
 const result=runDesign(req);
 verifyDesign(JSON.parse(JSON.stringify(result)),JSON.parse(JSON.stringify(req)));
 assert.equal(result.status,'OK');
 const book=createProductBook(proposedModel(req,result));
 assert.equal(book.version,2);
 const model=extractProductModel(JSON.stringify(book));
 verifyProposal(model,req,result);
 return {model,req,result};
}

function reopen({model,req,result},seed={},clearLength){
 const members=clearLength===undefined?[]:[{id:'B',clearLength}];
 const replay=runDesign({...req,model,members,seed});
 const before=middle(result.after),after=middle(replay.after);
 assert.equal(after.spec.basis,'provided');
 assert.equal(after.actionHash,before.actionHash);
 for(const key of ['top','bottom','side','diameter','fy','fyt','tie','spacing','aggregate','cover','tolerance'])
  close(after.spec[key],before.spec[key]);
 close(after.spec.clearLength,clearLength??before.spec.clearLength);
 assert.equal(replay.status,result.status);
 close(check(replay.after,'rc-section-strength').ratio,check(result.after,'rc-section-strength').ratio);
}

function details(){
 reopen(proposal({cover:40,tolerance:0}));
 const seed={cover:49.35,tolerance:8.75,spacing:80.1,fy:500,fyt:500};
 const p=proposal(seed);
 reopen(p,{fy:300,tolerance:11});
 reopen(p,{},7.25);
 for(const change of [{fy:400},{fyt:400},{aggregate:25},{tie:13},{tolerance:7},{clearLength:7.25}]){
  const {clearLength,...patch}=change;
  const other=proposal({...seed,...patch},clearLength);
  assert.equal(middle(p.result.after).actionHash,middle(other.result.after).actionHash);
  assert.throws(()=>verifyProposal(other.model,p.req,p.result),
   error=>['DESIGN_COPY_BARS','DESIGN_COPY_INPUT'].includes(error.code),JSON.stringify(change));
 }
}

// On a statically determinate simple span, halving E and G doubles the
// elastic displacement without changing any action in the force ledger.
function elasticChange(){
 const req=request({mixed:true}),m=req.model;
 req.settings.mode='evaluate';req.settings.deflectionLimit=3000;
 m.members=[m.members[1]];req.members=[];
 m.loads=[{...m.loads[1],w:8}];
 m.nodes=m.nodes.slice(1,3);m.nodes[0].fix=[true,true,true,true,false,false];m.nodes[1].x=8;
 const result=runDesign(req);
 const model=extractProductModel(JSON.stringify(createProductBook(proposedModel(req,result))));
 verifyProposal(model,req,result);
 const rc=model.materials.find(r=>r.id==='concrete');
 rc.E/=2;rc.G/=2;
 const stale=runDesign({...req,model});
 assert.equal(middle(stale.after).actionHash,middle(result.after).actionHash);
 assert.equal(check(stale.after,'service-chord').status,'NG');
 close(check(stale.after,'service-chord').demand,2*check(result.after,'service-chord').demand);
 assert.throws(()=>verifyProposal(model,req,result),error=>/^DESIGN_COPY_/.test(error.code));
}

const native=exercise({}),added=exercise({mode:'add'}),manual=exercise({mode:'delta'});
for(const s of [added,manual])close(check(s,'service-chord').demand,check(native,'service-chord').demand);
assert.equal(manual.analysis.selfWeight.addedLoads,1);
const direct=exercise({direct:true});
assert.ok(check(direct,'service-chord').demand>check(native,'service-chord').demand);
exercise({mixed:true});
exercise({inverse:true});
exercise({inverse:true,mixed:true});
exercise({inverse:true,mode:'delta',direct:true});
exercise({inverse:true,mode:'delta',mixed:true});
exercise({inverse:true,mode:'delta',mixed:true,direct:true});
details();
elasticChange();
console.log('Design redistribution, rollback and proposal round trips passed');
