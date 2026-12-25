// Gravity service audit for the immutable R35 example only.
// Run from the repository root. Values are engineering demands, not approvals.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {studyFrame,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35,motion} from '../../src/design/rc31/rc35Frame.js';
import {evaluateProvidedFooting} from '../../src/design/foundation/providedFooting.js';
import {resolveFootingLoadLedger} from '../../src/design/foundation/footingLoadLedger.js';
import {bandInputs} from '../../src/design/rc31/rc35Bands.js';
import {memberAxes} from '../../src/core/memberAxes.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {validateModel} from '../../src/core/model.js';
import {baseSection} from '../../src/design/rc31/rc34BaseStrength.js';
import {pressurePlane} from '../../src/design/rc31/rc34Pressure.js';
import {evaluateDifferentialSettlement} from '../../src/design/foundation/differentialSettlement.js';
const fields=['rx','ry','rz','rmx','rmy','rmz'],methods=['first','direct'];
const factors={'D-ONLY':{D:1},'SLS-DL':{D:1,L:1},'SLS-G':{D:1,L:1,S:1}};
const nodeIds=['N000','N001','N002','N010','N011','N012'];
const units={force:'kN',moment:'kN.m',pressure:'kPa',length:'m'};
const abs=Math.abs,hypot=Math.hypot,round=v=>{assert.ok(Number.isFinite(v));return Math.round(v*1e7)/1e7||0;};
const zero=()=>[0,0,0,0,0,0],plus=(a,b)=>a.map((x,i)=>x+b[i]);
const norm=v=>Math.max(...v.map(abs));
const near=(x,y,t=1e-8)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<t,x+' vs '+y);
function checkVector(a,b,t=1e-8){
 assert.ok(a.length===b.length);a.forEach((v,i)=>near(v,b[i],t));
}
const save=(path,obj)=>writeFileSync(path,JSON.stringify(obj)+'\n',{flag:'wx'});
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const digest=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex');
const about=({x,y,z},[a,b,c,u,v,w])=>[a,b,c,u+y*c-z*b,v+z*a-x*c,w+x*b-y*a];

function declared(model){
 const combos=model.loadCombinations.filter(c=>c.type==='service');
 assert.deepEqual(combos.map(c=>c.id),Object.keys(factors));
 for(const c of combos){
  assert.deepEqual(c.factors,factors[c.id]);
  assert.equal(model.loadCombinations.filter(p=>p.id===c.id).length,1);
 }
 assert.deepEqual(['D','L','S'].map(id=>model.loadCases.find(c=>c.id===id)?.type),['dead','live','snow']);
 return combos;
}
function geometry(m,f){
 const bases=m.designDetails.foundations;
 assert.deepEqual(bases.map(g=>g.nodeId),nodeIds);
 assert.equal(m.nodes.filter(a=>a.support==='fixed').length,6);
 return bases.map(g=>{
  const n=f.nodes.get(g.nodeId),e=f.slots.get(g.columnMemberId);
  assert.ok(e.col&&e.m.n1===n.id&&n.z===0&&n.support==='fixed');
  const axes=memberAxes(n,f.nodes.get(e.m.n2),e.m.localAxis);
  checkVector(axes.x,[0,0,1]);checkVector(axes.y,[1,0,0]);checkVector(axes.z,[0,1,0]);
  assert.ok(g.B===3.178&&g.L===3.178&&g.thickness===.585&&g.foundationType==='isolated');
  assert.ok(g.reactionMomentReference==='column-center'&&g.reactionVerticalReference==='footing-top'
   &&g.reactionBasis==='superstructure-only'&&g.footingWeightCaseId==='D'&&!g.columnOffsetX&&!g.columnOffsetY
   &&!g.uniformOverburdenPressure&&!g.uniformBuoyancyPressure);
  near(e.properties.A,.675**2);near(e.L,axes.L);near(baseSection(m,g).density,2.4);
  return {node:n.id,member:e.m.id,halfD:e.properties.A*24*e.L/2};
 });
}
function gravity(model,f,c,a){
 const half={},secondary=zero();let resultant=zero();
 for(const l of model.loads){
  const factor=c.factors[l.case];if(!factor)continue;
  assert.equal(l.dir,'-z');let point,load;
  if(l.type==='nodal'){
   point=f.nodes.get(l.node);load=factor*l.P;
   if(point.support==='fixed'){
    assert.ok(l.case==='D'&&!Object.hasOwn(half,l.node));
    half[l.node]=load;
   }
  }else{
   assert.ok(l.type==='udl'&&!l.shape);
   const {m}=f.slots.get(l.member),s=f.nodes.get(m.n1),t=f.nodes.get(m.n2);
   assert.equal(s.z,t.z);
   load=factor*l.w*hypot(t.x-s.x,t.y-s.y);
   point={x:(s.x+t.x)/2,y:(s.y+t.y)/2,z:s.z};
  }
  assert.ok(Number.isFinite(load)&&load>0);
  resultant=plus(resultant,about(point,[0,0,-load,0,0,0]));
 }
 assert.equal(Object.keys(half).length,6);
 for(const e of f.columns){
  const P=a.direct.end.get(e.m.id)[0],i=motion(f,a.direct.u,e.m.n1),j=motion(f,a.direct.u,e.m.n2);
  secondary[3]-=P*(j[1]-i[1]);secondary[4]+=P*(j[0]-i[0]);
 }
 for(const e of f.beams)assert.ok(abs(a.direct.end.get(e.m.id)[0])<1e-8);
 return {half,resultant,secondary};
}
export function serviceReactions(model=studyFrame('R35')){
 const combos=declared(model);
 assert.equal(frameHash(model),RC35_FRAMES.R35);
 const f=frame35(model),bases=geometry(model,f);
 const cases=combos.map(combo=>{
  const a=solve35(f,{model,combo},8),loads=gravity(model,f,combo,a);
  assert.ok(a.loads.wind.length===0&&norm(a.loads.lateral)===0&&a.direct.divisions===8);
  const row={comboId:combo.id,offset:0,factors:combo.factors,first:{},direct:{},
   applied:loads.resultant,secondary:loads.secondary,residual:{},iterations:a.direct.iterations};
  for(const method of methods){
   let total=zero();
   for(const {node,member,halfD} of bases){
    near(halfD*combo.factors.D,loads.half[node],1e-10);
    const [p,x,y,t,mx,my]=a[method].end.get(member);
    const v=[x,y,p+loads.half[node],mx,my,t];
    assert.ok(v.every(Number.isFinite)&&v[2]>0);
    row[method][node]=v;
    total=plus(total,about(f.nodes.get(node),v));
   }
   const residual=plus(plus(total,loads.resultant),method==='direct'?loads.secondary:zero());
   assert.ok(norm(residual)<1e-7);
   row.residual[method]=residual;
  }
  return row;
 });
 return {trial:'R35',sourceHash:RC35_FRAMES.R35,domain:'service-gravity',units,fields,
  reference:'fixed support on frame at column center on footing top, including half D column load',
  divisions:8,bases,cases};
}

const dimensions={source:[3178,3178,585,0,0],balance:[3890,3170,585,0,0]};
for(const b of [3885,3895])for(const l of [3165,3175])for(const h of [580,590])
 for(const x of [-10,10])for(const y of [-10,10]){
  const k='c'+String(Object.keys(dimensions).length-1).padStart(2,'0');
  dimensions[k]=[b,l,h,x,y];
 }
function fixture(model,id){
 if(id==='source')return model;
 const m=structuredClone(model),[b,l,h,x,y]=dimensions[id];
 for(const g of m.designDetails.foundations){
  Object.assign(g,{B:b/1000,L:l/1000,thickness:h/1000,columnOffsetX:x/1000,columnOffsetY:y/1000,
   barDistribution:'kds-centered-band'});
  bandInputs(g,'balance');
 }
 assert.ok(validateModel(m).ok);return m;
}

// Independently assemble the reaction at the underside of the slab. The
// eccentric force is Rz alone; the slab self-weight acts at the slab centre.
function integrate(g,combo,r){
 const {B,L,thickness:h,columnOffsetX:x=0,columnOffsetY:y=0}=g;
 const {rx:u,ry:v,rz,rmx,rmy,rmz}=r,A=B*L,J=A*(B*B+L*L)/12;
 const W=2.4*9.80665*h*A*combo.factors.D,N=rz+W;
 const Mx=rmx-h*v+y*rz,My=rmy+h*u-x*rz,T=rmz+x*v-y*u;
 const ex=-My/N,ey=Mx/N,H=hypot(u,v),residual=T-(ex*v-ey*u);
 const affine=abs(residual)>1e-8;
 const field=(a,b)=>{
  const q=(N+12*(b*Mx/(L*L)-a*My/(B*B)))/A;
  const tx=affine?u/A-T*b/J:u*q/N;
  const ty=affine?v/A+T*a/J:v*q/N;
  return {q,tx,ty};
 };
 let qMin=Infinity,qMax=-Infinity,maxTau=0,mu=0;const back=zero();
 // Two points per axis integrate all force and first-moment terms.
 for(const a of [-B/2,B/2])for(const b of [-L/2,L/2]){
  const corner=field(a,b),tau=hypot(corner.tx,corner.ty);
  assert.ok(corner.q>0);
  qMin=Math.min(qMin,corner.q);qMax=Math.max(qMax,corner.q);
  maxTau=Math.max(maxTau,tau);mu=Math.max(mu,tau/corner.q);
  const s=a/Math.sqrt(3),t=b/Math.sqrt(3),{q,tx,ty}=field(s,t);
  [tx,ty,q,t*q,-s*q,s*ty-t*tx].forEach((p,i)=>{back[i]+=A*p/4;});
 }
 const vector=[u,v,N,Mx,My,T];
 checkVector(back,vector,1.1e-8);
 const tri=pressurePlane(B,L,N,Mx,My);
 assert.ok(!tri.partial&&mu+1e-12>=H/N);
 checkVector([qMin,qMax,1],[tri.qMinKPa,tri.qMaxKPa,tri.areaRatio]);
 return {W,N,Mx,My,T,ex,ey,qMin,qMax,H,residual,affine,muH:H/N,mu,maxTau,
  position:Math.max(2*abs(ex)/B,2*abs(ey)/L),kern:6*(abs(ex)/B+abs(ey)/L),vector,
  error:back.map((p,i)=>abs(p-vector[i]))};
}
function native(model,g,set,p){
 const combo=set.combo,r=set.reactions[g.nodeId];
 assert.ok(combo.type==='service'&&Object.hasOwn(factors,combo.id));
 assert.deepEqual(combo.factors,factors[combo.id]);
 const v=evaluateProvidedFooting(model,g,set);
 const result=k=>v['foundation-'+k];
 const over=result('overturning'),site=result('ground-review'),bearing=result('bearing');
 const sliding=result('sliding'),settlement=result('settlement'),c=over.contact;
 const l=resolveFootingLoadLedger(model,g,r,combo);
 assert.ok(l.ok&&l.components.length===1&&l.components[0].kind==='self-weight');
 for(const ledger of [l,over.loadLedger]){
  checkVector([ledger.totalN,ledger.totalMx,ledger.totalMy,ledger.totalMz],p.vector.slice(2));
  checkVector([ledger.columnN,ledger.columnMx,ledger.columnMy,ledger.columnMz],[r.rz,r.rmx,r.rmy,r.rmz]);
  near(ledger.distributedN,p.W);near(ledger.gravity,9.80665);
 }
 assert.ok(c.contact==='full'&&over.reason==='COMPRESSION_RESULTANT_POSITION_ONLY; CODE_STABILITY_FACTORS_PENDING');
 checkVector([c.qmin,c.qmax,c.ex,c.ey,over.ratio],[p.qMin,p.qMax,p.ex,p.ey,p.position]);
 assert.ok(site.status==='NOT_CHECKED'&&site.reason==='INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED'
  &&site.designTransferAllowed===false&&site.ratio===null);
 // These ratios depend on the EXAMPLE input. Do not promote them to
 // ground resistance, bearing, settlement or stability conclusions.
 const ground=model.designDetails.ground[0];
 assert.ok(ground.basisStatus==='assumed'&&ground.bearingBasis==='gross'&&!ground.reviewConclusion);
 near(bearing.demand,p.qMax);near(bearing.capacity,ground.allowableBearing);
 near(bearing.ratio,p.qMax/ground.allowableBearing);
 const bounds=sliding.baseFriction;
 assert.ok(sliding.safetyFactorVerified===false&&sliding.designTransferAllowed===false);
 checkVector([bounds.horizontal,bounds.residualTorsion,...bounds.pressureCentroid],
  [p.H,p.residual,p.ex,p.ey]);
 near(sliding.ratio,p.mu*ground.slidingSafetyFactor/ground.friction);
 if(p.affine){
  const t=sliding.traction;
  assert.ok(t.status==='CALCULATED'&&t.admissible&&!t.capacityQualified);
  checkVector([t.recovered.Hx,t.recovered.Hy,t.recovered.T],[r.rx,r.ry,p.T]);
  near(Math.max(...t.vertices.map(v=>v.demand)),p.maxTau);
 }else near(sliding.demand,p.H);
 assert.ok(settlement.status==='NOT_CHECKED'&&settlement.reason==='GEOTECHNICAL_SETTLEMENT_REVIEW_PENDING'
  &&settlement.method==='layered-constrained-modulus'&&settlement.designTransferAllowed===false);
 assert.deepEqual(ground.settlementLayers,['2:25000:1','4:45000:1']);
 near(settlement.demand,p.qMax*(2/25000+4/45000));
 assert.ok(p.kern<1&&over.contact.qmin>0);
 assert.ok(result('flexure').reason==='STRENGTH_REACTION_REQUIRED'&&
  result('punching').status==='NOT_CHECKED'&&!result('column-transfer'));
 return settlement;
}

// Numerical cross-check under the fixture's assumed, non-site-specific layers.
// Both directions of every distinct pair use the same combination and method.
function checkPairs(block){
 const keys=new Set();
 for(const current of block.values()){
  const d=evaluateDifferentialSettlement({current,peers:block});
  assert.ok(d.status==='NOT_CHECKED'&&d.reason==='DIFFERENTIAL_METHOD_REVIEW_PENDING'&&
   d.designTransferAllowed===false&&d.pairs.length===5);
  for(const p of d.pairs){
   const peer=block.get(p.peerId);assert.ok(peer&&peer!==current);
   const a=current.node,b=peer.node;
   const ds=abs(current.q-peer.q)*(2/25000+4/45000),distance=hypot(a.x-b.x,a.y-b.y);
   checkVector([p.distance,p.difference,p.rotation],[distance,ds,ds/distance]);
   keys.add([a.id,b.id].sort().join('|'));
  }
 }
 assert.equal(keys.size,15);
 return keys.size;
}

function serviceRows(model,raw){
 const rows=[],proof=zero(),combos=declared(model);let pairs=0;
 for(const id of Object.keys(dimensions)){
  const m=fixture(model,id),nodes=new Map(m.nodes.map(n=>[n.id,n]));
  for(const method of methods)for(const [j,combo] of combos.entries()){
   const c=raw.cases[j];
   assert.ok(combo.id===c.comboId&&c.offset===0);assert.deepEqual(combo.factors,c.factors);
   const reactions=Object.fromEntries(nodeIds.map(node=>[node,
    Object.fromEntries(fields.map((k,i)=>[k,c[method][node][i]]))]));
   const block=new Map();let base=zero(),weights=zero();
   for(const g of m.designDetails.foundations){
    const node=nodes.get(g.nodeId),r=reactions[node.id],p=integrate(g,combo,r);
    const settlement=native(m,g,{combo,reactions},p);
    const point={x:node.x-(g.columnOffsetX??0),y:node.y-(g.columnOffsetY??0),z:node.z-g.thickness};
    base=plus(base,about(point,p.vector));weights=plus(weights,about(point,[0,0,p.W,0,0,0]));
    block.set(g.id,{node,footing:g,settlement,q:p.qMax});
    p.error.forEach((x,k)=>{proof[k]=Math.max(proof[k],x);});
    rows.push({id,method,combo:combo.id,node:node.id,raw:c[method][node.id],...p});
   }
   const applied=plus(c.applied,method==='direct'?c.secondary:zero());
   checkVector(plus(base,applied),weights,1e-7);
   pairs+=checkPairs(block);
  }
 }
 assert.equal(rows.length,1224);assert.equal(pairs,3060);
 assert.equal(frameHash(model),RC35_FRAMES.R35);
 return {rows,pairs,proof};
}

const group=id=>id==='source'||id==='balance'?id:'corners';
const at=r=>[r.id,r.method,r.combo,r.node];
const select=(a,key)=>a.reduce((s,r)=>
 (key==='qMin'?-1:1)*(abs(r[key])-abs(s[key]))>1e-10?r:s);
const keys=['qMin','qMax','N','H','T','residual','muH','mu','maxTau','kern','position'];
const peak=r=>keys.map(k=>round(k==='T'||k==='residual'?abs(select(r,k)[k]):select(r,k)[k]));
function example(r){
 return {at:at(r),reaction:r.raw.map(round),slabWeight:round(r.W),base:r.vector.map(round),
  pressure:[r.qMin,r.qMax].map(round),centroidMm:[r.ex,r.ey].map(v=>round(1000*v)),
  horizontal:round(r.H),residualTorque:round(r.residual),affine:r.affine,
  friction:[r.muH,r.mu].map(round),maxTraction:round(r.maxTau)};
}
function envelope(rows){
 const cases=[];
 for(const method of methods)for(const id of Object.keys(factors)){
  const set=rows.filter(r=>r.method===method&&r.combo===id);
  assert.equal(set.length,rows.length/6);
  cases.push({method,combo:id,values:peak(set)});
 }
 const governing={};
 for(const k of keys)governing[k]=at(select(rows,k));
 const controls=['qMin','qMax','mu'].map(k=>example(select(rows,k)));
 return {count:rows.length,affine:rows.filter(r=>r.affine).length,cases,
  values:peak(rows),governing,controls};
}
function summary(model,raw){
 const {rows,pairs,proof}=serviceRows(model,raw);
 const support=raw.cases.map(c=>{
  const difference=nodeIds.map(node=>c.direct[node].map((v,i)=>abs(v-c.first[node][i])));
  return {id:c.comboId,type:'service',factors:c.factors,totalGravity:round(-c.applied[2]),
   iterations:c.iterations,secondaryMoment:c.secondary.slice(3).map(round),
   maxAbsChange:fields.map((_,k)=>round(Math.max(...difference.map(d=>d[k]))))};
 });
 const results={};
 for(const id of ['source','balance','corners']){
  const part=rows.filter(r=>group(r.id)===id);
  assert.equal(part.length,id==='corners'?1152:36);
  results[id]=envelope(part);
 }
 const cornerRows=Object.keys(dimensions).filter(id=>id.startsWith('c')).map(id=>{
  const set=rows.filter(r=>r.id===id);assert.equal(set.length,36);
  return [id,...dimensions[id],...peak(set)];
 });
 assert.equal(cornerRows.length,32);
 const sourceHash=RC35_FRAMES.R35;
 const proofRows=rows.map(r=>[...at(r),r.affine,...r.raw.map(round),...r.vector.map(round),...keys.map(k=>round(r[k]))]);
 const rawBalance=raw.cases.flatMap(c=>methods.flatMap(m=>c.residual[m]));
 assert.ok(norm(rawBalance)<1e-7&&norm(proof)<1.1e-8);
 return {version:'rc35-service-v1',trial:'R35',sourceHash,units,fields,methods,
  serviceDomain:'declared D,L,S gravity combinations only',strengthIncluded:false,
  frameBase:'fixed',reactionReference:'column centre at footing top, force on superstructure',
  footingWeightDensityTm3:2.4,gravity:9.80665,columnUnitWeightKNm3:24,halfEachKN:round(raw.bases[0].halfD),
  support,nodes:nodeIds,divisions:raw.divisions,componentCount:216,rows:rows.length,full:rows.length,
  dimensionsMm:{source:dimensions.source,balance:dimensions.balance},
  servicePairsUnderExampleLayers:pairs,status:'NOT_CHECKED',groundVerified:false,
  bearingVerified:false,settlementVerified:false,slidingVerified:false,stabilityFactorsVerified:false,
  selected:false,methodReviewRequired:true,designTransferAllowed:false,sourceRowsReclassified:0,
  notes:['gross pressure demand only','friction demand uses no assumed soil resistance',
   'H/N translation bound; chosen stress field gives a sufficient effective coefficient, not ultimate capacity',
   'assumed site values are used only for internal replay checks; no site acceptance',
   'the six footings share each dimension/offset scenario, not independent corner selections'],
  atFields:['geometry','method','combo','node'],valuesFields:keys,
  controlOrder:['qMin','qMax','mu'],cornerFields:['id','Bmm','Lmm','hmm','xmm','ymm',...keys],
  results,cornerRows,limits:{frame:1e-7,integrated:1.1e-8,torsionBranch:1e-8},
  digest:digest(proofRows)};
}

// Signed raw values are local replay artefacts. Portable evidence stores
// rounded results. No tolerance applies to case identity or load factors.
function checkRaw(actual,other){
 const {cases:a,...left}=actual,{cases:b,...right}=other;
 assert.deepEqual(left,right);assert.equal(a.length,b.length);
 for(const [i,v] of a.entries()){
  const w=b[i];
  assert.deepEqual(Object.keys(w).sort(),Object.keys(v).sort());
  for(const k of ['comboId','offset','factors','iterations'])assert.deepEqual(v[k],w[k]);
  for(const k of ['applied','secondary'])checkVector(v[k],w[k]);
  for(const m of methods){
   assert.deepEqual(Object.keys(w[m]),nodeIds);
   checkVector(v.residual[m],w.residual[m]);assert.ok(norm(w.residual[m])<1e-7);
   for(const n of nodeIds)checkVector(v[m][n],w[m][n]);
  }
 }
}
function negativeTests(model,raw,out){
 for(const change of [
  c=>{c[0].type='strength';},c=>{c[1].factors.WX=1;},
  c=>{c[2].factors.S=0;},c=>{c.push({...c[0]});},c=>{c.pop();}
 ]){
  const m=structuredClone(model),cases=declared(m);change(cases);
  if(cases.length!==3)m.loadCombinations=cases;
  assert.throws(()=>declared(m));
 }
 for(const change of [
  r=>{r.cases[0].direct.N000[2]-=r.bases[0].halfD;},
  r=>{r.cases[1].first.N001[4]*=-1;},r=>{r.cases[2].direct=r.cases[2].first;},
  r=>{r.cases[1].offset=.05;},r=>{delete r.cases[0].direct.N011;},
  r=>{r.cases[2].residual.direct[5]=.01;},r=>{r.cases.pop();}
 ]){
  const r=structuredClone(raw);change(r);assert.throws(()=>checkRaw(raw,r));
 }
 const m=fixture(model,'c01'),g=m.designDetails.foundations[0],combo=declared(m)[2];
 const reactions=Object.fromEntries(nodeIds.map(n=>[n,
  Object.fromEntries(fields.map((k,i)=>[k,raw.cases[2].direct[n][i]]))]));
 const set={combo,reactions},r=reactions[g.nodeId],p=integrate(g,combo,r);
 native(m,g,set,p);
 for(const change of [
  a=>{a.vector[2]+=a.W;},a=>{a.vector[3]+=g.columnOffsetY*a.W;},
  a=>{a.vector[4]-=2*g.thickness*r.rx;},a=>{a.vector[5]=r.rmz;},
  a=>{a.mu=a.muH;},a=>{a.qMin=a.qMax;}
 ]){
  const a=structuredClone(p);change(a);assert.throws(()=>native(m,g,set,a));
 }
 for(const change of [
  s=>{s.status='OK';},s=>{s.groundVerified=true;},s=>{s.sourceRowsReclassified=6;},
  s=>{s.cornerRows.pop();},s=>{s.results.balance.values[1]+=.1;}
 ]){
  const s=structuredClone(out);change(s);assert.throws(()=>assert.deepEqual(out,s));
 }
}

if(import.meta.main){
 const [mode,...paths]=process.argv.slice(2);
 const modes={reactions:1,compare:1,check:2,verify:1,test:1};
 assert.ok(Object.hasOwn(modes,mode)&&paths.length===modes[mode],'see docs/elastic/RC35-service.md');
 const model=studyFrame('R35'),raw=serviceReactions(model);
 if(mode==='reactions')save(paths[0],raw);
 else{
  if(mode==='check')checkRaw(raw,read(paths[0]));
  const result=summary(model,raw);
  assert.ok(Buffer.byteLength(JSON.stringify(result))+1<25000);
  if(mode==='compare')save(paths[0],result);
  else assert.deepEqual(result,read(paths.at(-1)));
  if(mode==='test')negativeTests(model,raw,result);
 }
 console.log('R35 service gravity',mode,'OK');
}
