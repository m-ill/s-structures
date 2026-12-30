// Closed form KDS tables, concurrent actions, independent warping shooting
// solution, section search and native model round trips. Synthetic data only.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {materialOf,sectionOf} from '../../src/core/catalogs.js';
import {runDesign,verifyDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {evaluateSteel,steelShape} from '../../src/design/engine/steel.js';
import {kdsSteelTorsion} from '../../src/design/engine/steelTorsion.js';
import {hWarping,hWarpingPeakCuts} from '../../src/design/engine/steelWarping.js';

function close(a,b,e=5e-11){
 assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=e*Math.max(1,Math.abs(b)),a+' vs '+b);
}
const check=(r,id)=>{const c=r.checks.find(c=>c.id===id);assert(c,id);return c;};
const base={shape:'BOX',b:240,h:330,t:10,fy:320,E:200000,T:35,length:4,fabrication:'saw'};
const kds=overrides=>kdsSteelTorsion({...base,...overrides});

// 48-digit decimal reference. At sqrt(E/Fy)=25 the two transition
// slenderness values are exactly 61.25 and 76.75. The upper limit is 260.
const box=[
 [330,8,253.69410244743142],[642.5,8,502.09410244743142],
 [650,9,501.90986733718024],[797.5,9,499.01831628540944],
 [830,10,479.05398591670876],[2630,10,145.01433515953574]
];
for(const [h,eq,expected] of box){
 const r=kds({h});
 assert.equal(r.status,'OK');assert.equal(r.torsion.branch,'4.4-'+eq);
 close(r.capacity,expected);close(r.ratio,35/expected);
 close(kds({b:h,h:base.b,T:-35}).ratio,r.ratio);
 close(kds({b:480,h:2*h,t:20,T:280}).ratio,r.ratio);
}
for(const [D,t,length,eq,expected] of [
 [600,3,10,'4.4-6',121.103178300435997],
 [600,3,100,'4.4-7',64.13108033679645],
 [210,8,4,'0.60Fy',88.60461463554826]
]){
 const r=kds({shape:'PIPE',b:D,h:D,t,length,fabrication:'erw'});
 assert.equal(r.status,'OK');assert.equal(r.torsion.branch,eq);
 close(r.capacity,expected);close(r.torsion.designThickness,t);
 const missing=kds({shape:'PIPE',b:D,h:D,t,length,fabrication:'unknown'});
 assert.equal(missing.status,'NOT_CHECKED');assert.equal(missing.torsion.scope,'pipe-reference');
 close(missing.capacity,expected);
}
const Tr=kds({}).capacity;
for(const [T,over,interact] of [[Tr,false,true],[-Tr*1.000001,true,true],[.2*Tr,false,false],
 [-.20000001*Tr,false,true],[0,false,false]]){
 const r=kds({T});
 assert.equal(r.status,over?'NG':'OK');
 assert.equal(r.torsion.interactionRequired,interact);
}
for(const fabrication of ['nominal','built-up','unknown']){
 const r=kds({fabrication});
 assert.equal(r.status,'NOT_CHECKED');assert.equal(r.reason,'STEEL_TORSION_FABRICATION_REQUIRED');
 close(r.torsion.nominalCapacity,Tr);
 close(r.capacity,fabrication==='unknown'?kds({fabrication:'erw'}).capacity:Tr);
}
close(kds({fabrication:'erw'}).torsion.designThickness,9.3);
assert.equal(kds({h:2630.01}).reason,'STEEL_TORSION_WALL_RANGE');
for(const invalid of [{shape:'PIPE'},{shape:'H'},{fy:0},{E:null},{t:-1},{t:130},{length:0},
 {T:NaN},{T:'0'},{fabrication:'claim'},{shape:'PIPE',b:330,fabrication:'built-up'}]){
 const r=kds(invalid);
 assert.equal(r.status,'NOT_CHECKED');assert.equal(r.ratio,null);
}

function member(secId,rows,rule={},callback,custom){
 const m=createModel();
 m.members=[{id:'B',n1:'a',n2:'c',type:'frame',matId:'steel',secId}];
 if(custom)m.sections=[custom];
 const shape=sectionOf(m,secId).shape;
 const s={id:'B',kind:'beam',material:'steel',length:4,density:7.85,shape,materialId:'steel',...rule};
 Object.assign(s,steelShape(m,s,secId));
 return evaluateSteel(m,s,rows,callback);
}
const cut=fields=>({comboId:'S',comboType:'service',x:1,side:'point',T:0,N:0,My:0,Mz:0,Vy:0,Vz:0,...fields});
const u=fields=>cut({comboId:'U',comboType:'strength',...fields});
const pipe=rows=>member('pipe165',rows,{fabrication:'erw'});
const D=165.2,t=5,di=D-2*t,I=Math.PI*(D**4-di**4)/64,A=Math.PI*(D*D-di*di)/4;
const Sv=90.4,Ta=4*I/D*Sv/1e6,Ma=2*I/D*156.7/1e6,Va=A/2*Sv/1000;
const combo='steel-torsion-combined',strength='steel-torsion-strength',interaction=strength+'-combined';
{
 const c=cut({T:-.8*Ta,My:.42*Ma,Mz:-.56*Ma});
 const r=pipe([c]),q=check(r,combo);
 close(check(r,'steel-torsion').demand,.8*Sv);
 close(q.ratio,Math.sqrt(.8**2+.7**2));assert.equal(q.status,'NG');
 assert.equal(q.at,c);assert.equal(q.at.T,c.T);
 // Distinct combinations may never be enveloped together.
 const separate=pipe([cut({T:.8*Ta}),cut({comboId:'S2',T:.01*Ta,My:c.My,Mz:c.Mz})]);
 close(check(separate,combo).ratio,.8);
 assert.equal(check(separate,combo).status,'OK');
 const failures=[];
 member('pipe165',[cut({T:.8*Ta,Vz:.3*Va,My:1.1*Ma})],{fabrication:'erw'},(v,d,id,list)=>{
  if(id===combo)failures.push(...list);
 });
 assert.deepEqual(failures.map(r=>r.reason),['normal','shear']);
 failures.forEach(f=>close(f.ratio,1.1));
 const left=cut({T:.4*Ta,My:.9*Ma}),right=cut({x:2,T:.4*Ta,Vy:.4*Va});
 const unproved=pipe([left,right]);
 const gap=check(unproved,'steel-torsion-interval');
 assert.equal(gap.status,'NOT_CHECKED');assert.equal(gap.ratio,null);
 assert.equal(gap.at.My,left.My);assert.equal(gap.at.Vy,0);
 close(gap.torsion.upperBound,Math.hypot(.9,.8));
 assert.equal(check(unproved,combo).status,'OK');
 // There is no interval between two jump sides at the same position.
 assert.ok(!pipe([{...left,side:'left'},{...right,x:1,side:'right'}]).checks.some(c=>c.id.endsWith('-interval')));
}
{
 const f=235,Pt=.90*f*A/1000,Mr=.90*f*(D**3-di**3)/6e6,Vr=.27*f*A/1000;
 const tr=pipe([u({T:1})]).checks.find(c=>c.id===strength).capacity;
 close(tr,.54*f*Math.PI*(D-t)**2*t/2e6);
 const act={My:.09*Mr,Mz:-.12*Mr,Vy:-.06*Vr,Vz:.08*Vr};
 for(const [torque,n,expected,branch] of [[.3,.15,.46,'4.4-11'],[.2,.15,.285,'4.4-2'],
  [.18,.21,.21+8*.21/9,'4.4-1']]){
  const r=pipe([u({...act,N:n*Pt,T:-torque*tr})]);
  const c=check(r,interaction);
  assert.equal(c.torsion.branch,branch);close(c.ratio,expected);
  assert.equal(check(r,'steel-service').status,'NOT_CHECKED');
  assert.ok(!r.checks.find(c=>c.id==='steel-axial'));
 }
 const Fe=Math.PI**2*205000*I/(4000**2*A);
 const Pc=.90*f*.658**(f/Fe)*A/1000;
 const pressure=pipe([cut({T:.1}),u({...act,N:-.3*Pc,T:.6*tr})]);
 const pc=check(pressure,interaction);
 close(pc.torsion.Pc,Pc);close(pc.ratio,.30+.15+.70**2);
 assert.equal(check(pressure,'steel-axial').demand,0);
 assert.equal(check(pressure,'steel-torsion').at.comboId,'S');
 assert.equal(pc.at.comboId,'U');
 const bad=pipe([u({...act,T:.9*tr})]);
 assert.equal(check(bad,strength).status,'OK');
 assert.equal(check(bad,interaction).status,'NG');
 // An active combination can have its largest moment at zero torque.
 for(const Tzero of [0,1e-10]){
  const peak=pipe([u({x:1,T:.05*tr,My:.995*Mr}),u({x:2,T:Tzero,My:1.005*Mr}),
   u({x:3,T:-.05*tr,My:.995*Mr})]);
  const c=check(peak,interaction);
  assert.equal(c.status,'NG');close(c.at.x,2);close(c.ratio,1.005);
 }
 const reverse=pipe([u({x:1,T:.3*tr,My:.52*Mr,Mz:.52*Mr}),u({x:2,T:-.3*tr,My:.52*Mr,Mz:.52*Mr})]);
 assert.equal(check(reverse,interaction).status,'OK');
 close(check(reverse,'steel-torsion-interval').torsion.upperBound,1.04);
 // A reversal across an actual discontinuity has no low-torque interval.
 const step=pipe([u({x:1,side:'right',T:-.3*tr,My:.52*Mr,Mz:.52*Mr}),
  u({x:1,side:'left',T:.3*tr,My:.52*Mr,Mz:.52*Mr})]);
 assert.ok(!step.checks.some(c=>c.id.endsWith('-interval')));
 const unknown=member('pipe165',[cut({T:.01*Ta}),u({T:.02*tr})]);
 assert.equal(unknown.status,'NOT_CHECKED');
 assert.equal(check(unknown,strength).status,'NOT_CHECKED');
 assert.equal(check(unknown,'steel-torsion-fabrication').reason,'STEEL_TORSION_FABRICATION_REQUIRED');
}
{
 // Axial stability and bending magnification, independently in m and kN.
 const klr=4/Math.sqrt(I/A/1e6),Cc=Math.PI*Math.sqrt(2*205000/235),s=klr/Cc;
 const Fc=235*(1-s*s/2)/(5/3+3*s/8-s**3/8),Fe=12*Math.PI**2*205000/(23*klr**2);
 const act=cut({N:-.6*Fc*A/1000,My:.45*Ma,T:.01*Ta});
 const c=check(pipe([act]),combo);
 close(c.torsion.klr,klr);close(c.torsion.Fc,Fc);close(c.torsion.FePrime,Fe);
 close(c.torsion.normalRatio,.60+.45/(1-.6*Fc/Fe));assert.equal(c.status,'NG');
 const outside=pipe([{...act,N:-1.01*Fe*A/1000}]);
 assert.equal(outside.status,'NG');assert(outside.incomplete);
 assert.equal(check(outside,'steel-torsion-stability').reason,'STEEL_TORSION_STABILITY_REVIEW');
 const reverse=pipe([{...act,N:-act.N}]);
 assert.equal(check(reverse,combo).status,'OK');
 const slender=member('pipe165',[cut({N:-10,T:.01*Ta})],{length:10,fabrication:'erw'});
 const long=check(slender,combo).torsion;
 assert(long.klr>Cc);close(long.Fc,long.FePrime);close(long.Fc,Fe*.16);
}
{
 const custom={id:'tube',name:'rect',shape:'BOX',params:{B:180,H:300,t:10}};
 const s=member('tube',[cut({T:1})],{fabrication:'saw'},null,custom);
 const torsion=check(s,'steel-torsion').torsion;
 const Ap=170*290-(4-Math.PI)*225,perimeter=2*(170+290)-30*(4-Math.PI);
 close(torsion.WtThin,20*Ap);
 close(torsion.Wt,(40*Ap**2+perimeter**2*1000/3)/(10*perimeter+2*Ap));
 assert.ok(torsion.Wt<torsion.WtThin);
 const unequal={...custom,params:{...custom.params,tw:5}};
 assert.equal(check(member('tube',[cut({T:1})],{fabrication:'saw'},null,unequal),'steel-torsion').status,'NOT_CHECKED');
 const rt=member('tube',[u({T:1,My:4,Mz:3,Vy:2,Vz:1})],{fabrication:'saw'},null,custom);
 const c=check(rt,interaction),p=c.torsion;
 // Four flat strips, excluding the returns. y is the depth direction.
 close(p.Vry,.54*235*(2*10*270)/1000);close(p.Vrz,.54*235*(2*10*150)/1000);
 close(p.Mry,.9*235*(270*10*170+150*10*75)/1e6);
 close(p.Mrz,.9*235*(150*10*290+270*10*135)/1e6);
 close(p.bendingRatio,4/p.Mry+3/p.Mrz);close(p.shearRatio,2/p.Vry+1/p.Vrz);
 const huge={...custom,params:{B:1800,H:1900,t:10}};
 const unresolved=member('tube',[u({T:1,Mz:2})],{fabrication:'saw'},null,huge);
 assert.equal(check(unresolved,interaction).reason,'STEEL_TORSION_STRENGTH_REVIEW');
 const altered=structuredClone(sectionOf(createModel(),'pipe165'));
 altered.properties.J*=2;altered.id='changed';altered.source={scope:'project'};
 const no=member('changed',[cut({T:1})],{},null,altered);
 assert.equal(check(no,'steel-torsion').reason,'STEEL_TORSION_GEOMETRY_REQUIRED');
 const unknown=member('box100',[u({T:1000})]);
 assert.equal(unknown.status,'NG');assert(unknown.incomplete);
 assert.equal(check(unknown,'steel-torsion-fabrication').status,'NOT_CHECKED');
}

// Independent transfer-matrix oracle in kN, m: shoot the missing initial
// value to satisfy the opposite boundary. Production uses a tridiagonal
// system, with mm, N, and exponentially scaled interior reconstruction.
const m=createModel(),sec=sectionOf(m,'h300'),mat=materialOf(m,'steel');
const stem={shape:'H',b:150,h:300,tw:6.5,tf:9,length:4};
const Cw=.009*.15**3/12*(.3-.009)**2/2;
const a=Math.sqrt(205e6*Cw/(79e6*9e-8));
const boundaries=['free','restrained','fixed-free','free-fixed'];
const cuts=[cut({x:0,T:.8}),cut({x:.8,side:'left',T:.8}),cut({x:.8,side:'right',T:-.3}),
 cut({x:2.1,T:-.3}),cut({x:2.3,T:-.3,side:'left'}),cut({x:2.3,T:.5,side:'right'}),cut({x:4,T:.5})];
function shooting(ends){
 const fixedA=['restrained','fixed-free'].includes(ends),fixedB=['restrained','free-fixed'].includes(ends);
 const run=q=>{
  let u=fixedA?0:q,w=fixedA?q:0;
  const out=[{u,w}];
  for(let i=1;i<cuts.length;i++){
   const {x,T}=cuts[i-1],s=(cuts[i].x-x)/a,ch=Math.cosh(s),sh=Math.sinh(s);
   [u,w]=[T+ch*(u-T)+sh*w,sh*(u-T)+ch*w];
   out.push({u,w});
  }
  return {out,residual:fixedB?u:w};
 };
 const zero=run(0).residual,one=run(1).residual;
 return run(zero/(zero-one)).out;
}
for(const warping of boundaries){
 const exact=shooting(warping),field=hWarping(sec,mat,{...stem,warping},cuts);
 for(const [i,d] of cuts.entries()){
  const r=field.at(d),{u,w}=exact[i];
  close(r.Cw/1e18,Cw,1e-15);close(r.a/1000,a);
  close(r.torqueSV,u);close(r.torqueSV+r.torqueW,d.T);close(r.bimoment,-a*w);
  close(r.tauSV,100*Math.abs(u));
  close(r.tauW,1.5*Math.abs(d.T-u)*1e6/(150*9*291));
  close(r.sigmaW,6*Math.abs(a*w)*1e9/(150**2*9*291));
 }
 for(const [left,right] of [[1,2],[4,5]]){
  const x=field.at(cuts[left]),y=field.at(cuts[right]);
  close(x.bimoment,y.bimoment);close(x.torqueSV,y.torqueSV);
 }
}
{
 const d=cut({T:.1}),free=member('h300',[d,u({T:2})],{warping:'free'});
 close(check(free,'steel-torsion').demand,10);
 close(check(free,'steel-torsion-shear').demand,200);
 close(check(free,'steel-torsion-shear').capacity,126.9);
 assert.equal(free.status,'NG');assert(free.incomplete);
 assert.equal(check(free,'steel-torsion-buckling').reason,'STEEL_TORSION_BUCKLING_REQUIRED');
 const unknown=check(member('h300',[d]),'steel-torsion');
 assert.equal(unknown.status,'NOT_CHECKED');assert.equal(unknown.ratio,null);
 assert.equal(unknown.torsion.scope,'free-reference');close(unknown.torsion.tauSV,10);
 const invalid=member('h300',[d,cut({T:-.1,x:2})],{warping:'free'});
 assert.equal(check(invalid,'steel-torsion').reason,'STEEL_TORSION_DIAGRAM_REQUIRED');
 const rounded=member('h300',[cut({T:10}),cut({T:10.000000000000002,x:2})],{warping:'free'});
 assert.equal(check(rounded,'steel-torsion').status,'NG');
 const longH=member('h300',[d],{warping:'restrained',length:12});
 const stable=check(longH,combo).torsion,Af=150*9,w=6.5*(300-18)/6;
 const rT2=(Af*150**2+w*6.5**2)/(12*(Af+w));
 const f9=1170000*rT2/(12000**2),f10=83000*Af/(12000*300);
 close(stable.FbLTB,Math.max(f9,f10));
 assert.equal(check(longH,'steel-torsion-stability').status,'NOT_CHECKED');
 const long=hWarping(sec,mat,{...stem,length:1e5,warping:'restrained'},[d]);
 assert(Number.isFinite(long.at(d).sigmaW));
 const peak=hWarpingPeakCuts(stem,sec,mat,[d]);
 assert.deepEqual(peak,[2]);
 const steel=member('h300',[cut({My:1})]);
 assert.ok(!steel.checks.some(c=>c.id.startsWith('steel-torsion')));
}

function frame(secId,rule,T,{at=1,strength=true,mode='section',stations=22}={}){
 const model=createModel();
 Object.assign(model.analysisSettings,{includeSelfWeight:false,shearDeformation:false,memberStations:stations});
 model.nodes=[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'C',x:2,y:0,z:0}];
 model.members=[{id:'B',n1:'A',n2:'C',matId:'steel',secId,type:'frame'}];
 model.loads=[{id:'M',type:'mmoment',member:'B',axis:'x',M:T,at,case:'L'}];
 model.loadCombinations=[{id:'S',name:'service',type:'service',factors:{D:1,L:1}}];
 if(strength)model.loadCombinations.push({id:'U',name:'strength',type:'strength',factors:{D:1.2,L:1.5}});
 return {version:DESIGN_VERSION,model,analysis:{selfWeight:'add'},members:[{id:'B',...rule}],settings:{mode,deflectionLimit:100}};
}
for(const sign of [-1,1]){
 const request=frame('pipe165',{fabrication:'erw'},.1,{mode:'evaluate'});
 request.model.loads.push({type:'nodal',node:'C',case:'L',dir:sign===1?'+x':'-x',P:100,id:'N'});
 const r=runDesign(request).after.rows[0],s=check(r,combo),f=check(r,interaction);
 close(s.at.N,100*sign);close(f.at.N,150*sign);
 assert.equal(s.torsion.compression,sign<0);
 close(f.torsion.axialRatio,150/(sign<0?f.torsion.Pc:f.torsion.Pt));
}
for(const [section,rule] of [['pipe165',{fabrication:'erw'}],['box150',{fabrication:'saw'}],['h300',{warping:'free'}]]){
 const request=frame(section,rule,.1,{mode:'evaluate'}),m=request.model;
 m.nodes.push({id:'H',x:1,y:0,z:0});
 m.members[0].n2='H';
 m.members.push({...m.members[0],id:'B2',n1:'H',n2:'C'});
 request.members.push({id:'B2',...rule});
 m.loads[0].member='B2';
 for(const row of runDesign(request).after.rows){
  assert.equal(row.status,'NOT_CHECKED');
  const c=check(row,'steel-torsion-boundary');
  assert.equal(c.reason,'STEEL_TORSION_BOUNDARY_REVIEW');
  assert.equal(c.torsion.adjacent[0].node,'H');
  if(section!=='h300'){
   assert.equal(check(row,'steel-torsion').status,'OK');
   assert.equal(check(row,strength).status,'OK');
  }
 }
 if(section==='box150'){
  m.loads[0].M=1000;
  for(const row of runDesign(request).after.rows){
   assert.equal(row.status,'NG');assert(row.incomplete);
   assert.equal(check(row,strength).status,'NG');
  }
 }
 if(section==='pipe165'){
  m.sections=[{id:'tube',version:1,shape:'PIPE',name:'tube',params:{D:600,t:3}}];
  for(const item of m.members)item.secId='tube';
  for(const row of runDesign(request).after.rows){
   const c=check(row,strength);
   assert.equal(c.status,'NOT_CHECKED');assert.equal(c.torsion.lengthBasis,'segment-reference');
   assert.equal(c.reason,'STEEL_TORSION_BOUNDARY_REVIEW');
   assert(c.torsion.Fcr>c.torsion.Fcr7);
  }
 }
}
const selected=[];
for(const [from,to,rule,T,strength] of [['pipe101','pipe139',{fabrication:'erw'},-10,true],
 ['box100','box150',{fabrication:'saw'},12,true],['h100','h250',{warping:'free'},.75,false]]){
 const request=frame(from,rule,T,{strength}),before=structuredClone(request);
 const r=runDesign(request);
 assert.deepEqual(request,before);assert(r.replayed);assert.equal(r.designTransferAllowed,false);
 assert.equal(r.before.rows[0].status,'NG');assert.equal(r.status,'OK');
 assert.equal(r.after.rows[0].spec.sectionId,to);selected.push(to);
 const c=check(r.after.rows[0],'steel-torsion');
 close(c.at.T,T);assert.equal(c.at.comboId,'S');
 if(strength)close(check(r.after.rows[0],'steel-torsion-strength').at.T,T*1.5);
 verifyDesign(JSON.parse(JSON.stringify(r)),request);
 const reopened=importRequest(JSON.parse(JSON.stringify(alternativeBook(request,r).book)));
 const again=runDesign(reopened);
 assert.equal(again.status,'OK');
 close(check(again.after.rows[0],'steel-torsion').ratio,c.ratio);
 assert.equal(again.after.rows[0].actionHash,r.after.rows[0].actionHash);
}

for(const stations of [21,22,83]){
 const request=frame('h300',{warping:'restrained'},.1,{at:.32,mode:'evaluate',strength:false,stations});
 const rows=analyzeFrame(request.model,[],request.analysis).steelMembers[0].demands;
 const edge=.64;
 const jumps=rows.filter(d=>d.x===edge);
 assert.deepEqual(jumps.map(r=>r.side),['left','right']);
 close(jumps[0].T-jumps[1].T,.1);
 // In the loaded interval a*u'=0 at a unique interior point. At x=0
 // and x=L the known condition is u=0. Match w continuously at the jump.
 const z=edge/a,rest=(2-edge)/a;
 const w0=(Math.cosh(2/a)-Math.cosh(rest))/Math.sinh(2/a);
 const x=a*Math.atanh(w0);
 assert.ok(x>0&&x<edge&&z>0);
 const target=rows.find(d=>Math.abs(d.x-x)<1e-10);
 assert.ok(target,'interior warping extremum');close(target.T,.1);
 const q=.004678*7.85*9.80665;
 close(Math.abs(target.Mz),q*(2-x)**2/2);
 const c=check(runDesign(request).after.rows[0],'steel-torsion');
 close(c.at.x,x);close(c.torsion.bimoment,0);
}
for(const [sec,rule,code] of [
 ['h300',{warping:'fixed'},'DESIGN_WARPING_MEMBER'],
 ['box100',{warping:'free'},'DESIGN_WARPING_MEMBER'],
 ['pipe139',{fabrication:'built-up'},'DESIGN_FABRICATION_MEMBER'],
 ['h300',{fabrication:'saw'},'DESIGN_FABRICATION_MEMBER']
])assert.throws(()=>runDesign(frame(sec,rule,1)),{code});
console.log(JSON.stringify({suite:'steel-torsion-42',ok:true,boxBranches:3,pipeBranches:3,
 warping:boundaries.length,stations:[21,22,83],selected}));
