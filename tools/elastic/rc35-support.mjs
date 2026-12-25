// Six fixed bases, signed concurrent wrenches. No ground or footing approval.
// Reproduction and withheld checks: docs/elastic/RC35-support.md.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {studyCases,studyFrame,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35,motion} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transfer35,transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {baseSection} from '../../src/design/rc31/rc34BaseStrength.js';
import {pressurePlane} from '../../src/design/rc31/rc34Pressure.js';

const {abs,hypot,max,min}=Math;
const solver='OpenSees 3.8.0',methods=['first','direct','sway'];
const fields=['rx','ry','rz','rmx','rmy','rmz'];
const levels=['first','direct','increment','sway'];
const units={force:'kN',moment:'kN.m',pressure:'kPa',distance:'mm'};
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const save=(p,data)=>writeFileSync(p,JSON.stringify(data)+'\n',{flag:'wx'});
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const plus=(a,b)=>a.map((x,i)=>x+b[i]);
const diff=(a,b)=>a.map((x,i)=>x-b[i]);
const zero=()=>Array(6).fill(0);
const norm=a=>max(...a.map(abs));
const key=c=>c.comboId+'|'+c.offset;
const round=x=>Math.round(x*1e7)/1e7;
const worst=(arr,fn)=>arr.reduce((a,b)=>fn(b)>fn(a)+1e-10?b:a);
const limit=1e-7;
function checkVector(v){
 assert.ok(Array.isArray(v)&&v.length===6&&v.every(Number.isFinite),'signed support components');
}
function aboutOrigin({x,y,z},[a,b,c,u,v,w]){
 return [a,b,c,u+y*c-z*b,v+z*a-x*c,w+x*b-y*a];
}
function statics(frame,c,analysis,transfer){
 let external=zero(),second=zero(),extra=zero();
 const fixed=new Map();
 for(const p of c.model.loads){
  const factor=c.combo.factors[p.case];
  if(!factor)continue;
  const force=zero();
  let point;
  if(p.type==='nodal'){
   point=frame.nodes.get(p.node);
   const index='xyz'.indexOf(p.dir[1]);
   assert.ok(index>=0&&/^[+-][xyz]$/.test(p.dir));
   force[index]=p.P*factor*(p.dir[0]==='-'?-1:1);
   if(point.support==='fixed'){
    assert.ok(p.dir==='-z'&&p.case==='D'&&!fixed.has(p.node),'one half weight per fixed node');
    fixed.set(p.node,-force[2]);
   }
  }else{
   assert.ok(p.type==='udl'&&p.dir==='-z'&&!p.shape);
   const {m}=frame.slots.get(p.member),a=frame.nodes.get(m.n1),b=frame.nodes.get(m.n2);
   point={x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2};
   assert.equal(a.z,b.z);
   force[2]=-p.w*hypot(b.x-a.x,b.y-a.y)*factor;
  }
  external=plus(external,aboutOrigin(point,force));
 }
 // P * (local longitudinal unit vector x relative translation).
 // Beam axial forces vanish on the rigid diaphragm.
 for(const e of frame.columns){
  const P=analysis.direct.end.get(e.m.id)[0];
  const [dx,dy]=diff(motion(frame,analysis.direct.u,e.m.n2),motion(frame,analysis.direct.u,e.m.n1));
  second[3]-=P*dy;
  second[4]+=P*dx;
 }
 for(const e of frame.beams)assert.ok(abs(analysis.direct.end.get(e.m.id)[0])<1e-8);
 for(const {reference,fx,fy,rz}of transfer.extra){
  extra=plus(extra,aboutOrigin(frame.nodes.get(reference),[fx,fy,0,0,0,rz]));
 }
 assert.equal(fixed.size,6);
 return {fixed,first:external,direct:plus(external,second),sway:plus(external,extra)};
}

function geometry(model,frame){
 const {foundations:all,ground}=model.designDetails;
 assert.ok(all.length===6&&new Set(all.map(f=>f.nodeId)).size===6&&ground.length===1&&
  ground[0].basisStatus==='assumed'&&model.nodes.filter(n=>n.support==='fixed').length===6);
 const [one]=all,db=baseSection(model,one),B=1000*one.B,L=1000*one.L;
 const rows=all.map(f=>{
  const e=frame.slots.get(f.columnMemberId),n=frame.nodes.get(f.nodeId);
  assert.ok(f.foundationType==='isolated'&&f.reactionMomentReference==='column-center'&&
   f.reactionVerticalReference==='footing-top'&&f.reactionBasis==='superstructure-only'&&
   !f.columnOffsetX&&!f.columnOffsetY&&!f.uniformOverburdenPressure&&!f.uniformBuoyancyPressure&&
   f.B===one.B&&f.L===one.L&&f.thickness===one.thickness&&f.footprintClearance===one.footprintClearance&&
   f.footingWeightCaseId==='D'&&f.materialId===one.materialId&&e.col&&e.m.n1===n.id&&
   n.support==='fixed'&&n.z===0&&e.L>0&&abs(e.properties.A-f.columnWidth*f.columnDepth)<1e-12,
   'centred footing scope');
  return {node:n.id,memberId:e.m.id,point:n,W:e.properties.A*24*e.L/2};
 });
 const pairs=rows.flatMap(({point:a},i)=>rows.slice(i+1).map(({point:b})=>({
  x:Math.round(abs(b.x-a.x)*1000),y:Math.round(abs(b.y-a.y)*1000)
 })));
 const x=min(...pairs.filter(p=>!p.y).map(p=>p.x));
 const y=min(...pairs.filter(p=>!p.x).map(p=>p.y));
 const required=1000*one.footprintClearance;
 const gap=min(...pairs.map(p=>hypot(max(p.x-B,0),max(p.y-L,0))));
 assert.deepEqual([pairs.length,x,y,B,L,required,gap],[15,4600,3400,3178,3178,200,222]);
 assert.equal(db.density,2.4);
 return {rows,h:one.thickness,rho:db.density,
  plan:{pairs:pairs.length,x,y,B,L,thickness:1000*one.thickness,required,gap}};
}

export function supportActions(trial){
 const model=studyFrame(trial),f=frame35(model),solver=transferSolver(f);
 const lengths=effectiveLengths(f,sections35(model));
 const dead=solve35(f,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')}).first;
 const {rows,h,rho,plan}=geometry(model,f),cases=studyCases(model,true);
 const values=[],balance={},peakExtra={force:0,moment:0};
 assert.ok(cases.length===100&&new Set(cases.map(key)).size===100);
 for(const c of cases){
  const a=solve35(f,c),stories=storyResults(f,c,lengths,a,dead);
  const t=transfer35(f,solver,a,stories);
  const loads=statics(f,c,a,t),total={first:zero(),direct:zero(),sway:zero()};
  let change=zero();
  const supports=[];
  for(const {node,memberId,point,W}of rows){
   const half=loads.fixed.get(node);
   assert.ok(abs(half-W*c.combo.factors.D)<1e-10,'fixed node half weight');
   // Columns: local x,y,z align with global Z,X,Y. Reactions act on
   // the superstructure. The top force acting on a footing is opposite.
   const global=([p,x,y,t,mx,my])=>[x,y,p,mx,my,t];
   const r={node,memberId,half,increment:global(t.change.get(memberId))};
   for(const [name,run]of Object.entries({first:a.first,direct:a.direct,sway:t})){
    const v=global(run.end.get(memberId));
    v[2]+=half;
    checkVector(v);
    assert.ok(v[2]>0);
    r[name]=v;
    total[name]=plus(total[name],aboutOrigin(point,v));
   }
   assert.ok(norm(diff(plus(r.first,r.increment),r.sway))<limit);
   change=plus(change,r.increment);
   supports.push(r);
  }
  assert.ok(norm(diff(change,t.base))<limit);
  for(const name of methods){
   const residual=plus(total[name],loads[name]),d=balance[name]??={force:0,moment:0};
   d.force=max(d.force,norm(residual.slice(0,3)));d.moment=max(d.moment,norm(residual.slice(3)));
   assert.ok(norm(residual)<limit,name+' equilibrium');
  }
  const extra=diff(loads.sway,loads.first);
  peakExtra.force=max(peakExtra.force,norm(extra.slice(0,3)));
  peakExtra.moment=max(peakExtra.moment,norm(extra.slice(3)));
  values.push({comboId:c.comboId,offset:c.offset,factors:c.combo.factors,supports});
 }
 return {plan,h,rho,balance,peakExtra,values};
}

// Re-use only the original centred bottom dimensions. Strength load pressure
// estimates must not be tested against an assumed service bearing allowance.
function mechanics(q,method){
 const B=q.plan.B/1000,L=q.plan.L/1000,h=q.h;
 return q.values.flatMap(c=>c.supports.map(s=>{
  const [rx,ry,rz,rmx,rmy,rmz]=s[method];
  const weight=q.rho*9.80665*h*c.factors.D;
  const N=rz+weight*B*L,Mx=rmx-h*ry,My=rmy+h*rx;
  const check=pressurePlane(B,L,N,Mx,My);
  const {partial,trialMinKPa,qMaxKPa,qMinKPa,areaRatio}=check;
  const trial=(N-6*(abs(My)/B+abs(Mx)/L))/(B*L);
  assert.ok(abs(trial-trialMinKPa)<1e-9&&abs(trial)>1e-8&&partial===(trial<0));
  assert.ok(qMinKPa>=0&&qMaxKPa>0&&areaRatio>0&&(partial?areaRatio<1:qMinKPa>0));
  return {key:key(c)+'|'+s.node,half:s.half,wrench:s[method],rz,N,Mx,My,rmz,weight,
   shear:hypot(rx,ry),moment:hypot(rmx,rmy),partial,trial,qMaxKPa,qMinKPa,areaRatio,
   forceResidualKN:check.forceResidualKN,momentResidualKNm:check.momentResidualKNm};
 }));
}

// Examine the mathematical full-contact boundary only. A shifted column
// changes the moment arm of its axial force, not the footing's own weight.
// There is no resizing of the input or transfer of a previous reinforcement.
function span(rows,plan,offset){
 const {x,y,required,L}=plan,limitX=x-required-2*offset,limitY=y-required-2*offset;
 const pressure=(row,width,length)=>{
  const B=width/1000,H=length/1000,A=B*H,d=offset*row.rz/1000;
  return (row.rz+row.weight*A-6*((abs(row.My)+d)/B+(abs(row.Mx)+d)/H))/A;
 };
 const minQ=(b,l)=>min(...rows.map(r=>pressure(r,b,l)));
 const square=min(limitX,limitY),qSquare=minQ(square,square);
 assert.ok(L<=limitY&&plan.B<=limitX);
 // For fixed L, N-6*(|My|/B+|Mx|/L) increases with B. Use integer mm.
 let lo=plan.B-1,hi=limitX+1;
 while(hi-lo>1){
  const mid=Math.floor((lo+hi)/2);
  if(minQ(mid,L)>0)hi=mid;else lo=mid;
 }
 const feasible=hi<=limitX;
 const previous=hi>plan.B?minQ(hi-1,L):null;
 const at=feasible?minQ(hi,L):null;
 assert.ok((previous===null||previous<=0)&&(at===null||at>0));
 return {offset,limitX,limitY,square,squareWorstKPa:round(qSquare),length:L,
  firstWidthMm:feasible?hi:null,previousWorstKPa:previous===null?null:round(previous),
  firstWorstKPa:at===null?null:round(at),selected:false};
}

const summaryCase=r=>({at:r.key,support:r.wrench.map(round),half:round(r.half),
 soil:[r.N,r.Mx,r.My,r.rmz].map(round),trialKPa:round(r.trial),
 qMaxKPa:round(r.qMaxKPa),areaRatio:round(r.areaRatio)});
function summarize(rows,plan){
 assert.equal(rows.length,600);
 const minQ=worst(rows,r=>-r.trial),maxQ=worst(rows,r=>r.qMaxKPa);
 const small=worst(rows,r=>r.shear),large=worst(rows,r=>r.moment);
 const lost=rows.filter(r=>r.partial);
 return {supports:600,full:600-lost.length,partial:lost.length,
  partialKeys:lost.map(r=>r.key).sort(),minAreaRatio:round(min(...rows.map(r=>r.areaRatio))),
  minRz:round(min(...rows.map(r=>r.rz))),maxRz:round(max(...rows.map(r=>r.rz))),
  maxShear:round(small.shear),maxBending:round(large.moment),
  maxTorsion:round(max(...rows.map(r=>abs(r.rmz)))),
  maxShearAt:small.key,maxBendingAt:large.key,minPressure:summaryCase(minQ),maxPressure:summaryCase(maxQ),
  widthSensitivity:[0,10].map(o=>span(rows,plan,o))};
}
function shifts(values,from,to){
 const rows=values.flatMap(c=>c.supports.map(r=>({at:key(c)+'|'+r.node,
  delta:diff(r[to],r[from])})));
 return fields.map((field,j)=>{
  const r=worst(rows,x=>abs(x.delta[j]));
  return {field,at:r.at,signed:round(r.delta[j])};
 });
}
function fingerprint(values){
 // The independent check uses the unrounded values. This hash is for an
 // offline replay without the optional external Python runtime.
 return hash(values.flatMap(c=>c.supports.map(r=>[key(c),r.node,r.memberId,
  ...levels.flatMap(m=>r[m].map(x=>Math.round(x*10000)))])));
}
function core(trial,q){
 const out={version:'rc35-support-v1',trial,sourceHash:RC35_FRAMES[trial],units,fields,plan:q.plan,
  cases:q.values.length,supports:6,mesh:8,status:'NOT_CHECKED',methodReviewRequired:true,
  groundVerified:false,designTransferAllowed:false,sourceRowsReclassified:0,
  signedDigest:fingerprint(q.values),
  extraResultants:{force:round(q.peakExtra.force),moment:round(q.peakExtra.moment)},
  changes:{directMinusFirst:shifts(q.values,'first','direct'),
   swayMinusFirst:shifts(q.values,'first','sway'),swayMinusDirect:shifts(q.values,'direct','sway')}};
 const residual={equilibrium:q.balance,pressure:{}};
 for(const m of methods){
  const r=mechanics(q,m);
  out[m]=summarize(r,q.plan);
  residual.pressure[m]={force:max(...r.map(x=>x.forceResidualKN)),moment:max(...r.map(x=>x.momentResidualKNm))};
 }
 return {out,residual};
}
function compare(trial,q,ref){
 const {cases,sourceHash}=ref;
 assert.ok(ref.trial===trial&&ref.solver===solver&&ref.designTransferAllowed===false&&
  sourceHash===RC35_FRAMES[trial]&&cases.length===100,'external model');
 const index=new Map(cases.map(c=>[key(c),c]));
 assert.equal(index.size,100,'duplicate combination');
 const maxima=Object.fromEntries(levels.map(k=>[k,{force:0,moment:0}]));
 let count=0;
 for(const c of q.values){
  const b=index.get(key(c));
  assert.ok(index.delete(key(c))&&b.offset===c.offset,'missing combination');
  assert.deepEqual(b.factors,c.factors,'force factors');
  for(const label of ['first','direct','increment'])assert.equal(Object.keys(b[label]).length,6);
  for(const r of c.supports){
   const ref={first:b.first[r.node],direct:b.direct[r.node],increment:b.increment[r.node]};
   for(const v of Object.values(ref))checkVector(v);
   ref.sway=plus(ref.first,ref.increment);
   for(const label of levels){
    const d=diff(ref[label],r[label]),z=maxima[label];
    z.force=max(z.force,norm(d.slice(0,3)));z.moment=max(z.moment,norm(d.slice(3)));
    assert.ok(norm(d)<limit,'reaction mismatch '+key(c)+' '+r.node+' '+label);
    count+=d.length;
   }
  }
 }
 assert.ok(index.size===0&&count===14400);
 return {solver,components:count,perRoute:count/levels.length,tolerance:limit,maxima};
}

// Python receives only the frozen Book, independent k and load records.
// collect runs from the repository root. It is not required for offline CI.
const python=String.raw`# Keep Python in this command so the same replay tool produces and tests
# the six support vectors. No JavaScript results are sent to OpenSees.
import json, sys, runpy, math
from pathlib import Path
trial, folder, length = sys.argv[1:]
r=runpy.run_path('tools/elastic/rc35-sway-transfer.py')
app, core, op, ops, need = (r[k] for k in ('APP','CORE','OP','ops','need'))
need(ops.version()=='3.8.0','OpenSees version')
model,native=app['read_model'](Path(folder),trial)
source=r['SHIFT']['digest'](native)
cases=app['uniform_cases'](trial,model,native)
cases.extend(app['additional_cases'](r['read'](Path('verification/evidence/rc35/additional.json')),trial,model,native))
data=r['read'](Path(length))
need(data['version']=='rc35-length-100-v1' and data['trial']==trial and
     data['sourceHash']==source and data['designTransferAllowed'] is False and
     data['kAccepted'] is data['bracingAccepted'] is False and
     data['methodReviewRequired'] is True and data['status']=='NOT_CHECKED','unbound length input')
loads=r['indexed'](data['loads'],lambda q:(q['combo'],q['offset']))
cmp=core['Comparison']()
pc=r['critical_loads'](model,data,cmp)
rows=[]
for c,offset,m,n,d,_,_ in cases:
    need(n==d==8,'mesh')
    def solve(frame,case,second=False):
        return op['solve'](frame,case,8,second,mixed_beams=trial!='detail')
    direct=solve(m,c,True)
    first=solve(m,c)
    for second,answer in [(False,first),(True,direct)]:
        for field,value in r['SHIFT']['equilibrium'](m,c,answer,second).items():
            cmp.near(field,value,0.,1e-7)
    locked,fix=core['lock_floors'](m,first,8,cmp)
    released,unit,_=core['release_loads'](m,fix,cmp)
    sway=solve(released,unit)
    cmp.add('releaseRecovery',first,locked,sway)
    ref=loads.pop((c['id'],offset))
    delta={k:ref['delta8'][2*(k[0]-1)+int(k[1]=='Y')] for k in pc}
    story={'stories':[dict(story=j,direction=a,deltaS=v) for (j,a),v in delta.items()]}
    factor=r['magnifiers'](first,pc,story,ref,cmp)
    _,base,_,_=r['compatibility'](m,sway,factor,cmp)
    # compatibility() leaves its 54-DOF system active. Read node reactions
    # directly, before the next call to solve() wipes the OpenSees domain.
    ops.reactions()
    inc={q['id']:ops.nodeReaction(i) for i,q in enumerate(m['nodes'],1) if q.get('support')=='fixed'}
    cmp.vector('sumBase',base,[math.fsum(q) for q in zip(*inc.values())])
    rows.append(dict(comboId=c['id'],offset=offset,factors=c['factors'],first=first['supports'],
                     direct=direct['supports'],increment=inc))
need(not loads and len(rows)==100,'case coverage')
print(json.dumps(dict(trial=trial,sourceHash=source,solver='OpenSees '+ops.version(),cases=rows,
                      designTransferAllowed=False),allow_nan=False,separators=(',',':')))`;
function collect(trial,folder,length,file){
 assert.ok(!existsSync(file),'refuse to overwrite OpenSees data');
 const child=spawnSync(process.env.RC35_PYTHON||'python',
  ['-B','-X','utf8','-c',python,trial,folder,length],{encoding:'utf8',maxBuffer:4*1024*1024});
 if(child.error)throw child.error;
 assert.equal(child.status,0,child.stderr);
 const ref=JSON.parse(child.stdout);
 compare(trial,supportActions(trial),ref);
 save(file,ref);
}
function validate(summary,out){
 const {external,residual,...saved}=summary;
 assert.deepEqual(saved,out,'calculated support evidence');
 assert.ok(external.solver===solver&&external.components===14400&&external.perRoute===3600&&
  external.tolerance===limit,'external support scope');
 for(const [x,names]of [[residual.equilibrium,methods],[residual.pressure,methods],[external.maxima,levels]]){
  assert.deepEqual(Object.keys(x).sort(),[...names].sort());
  for(const r of Object.values(x)){
   assert.ok([r.force,r.moment].every(v=>Number.isFinite(v)&&v>=0&&v<limit),'support error bound');
  }
 }
}

function negativeTests(trial,q,current){
 const make=data=>({solver,trial,sourceHash:RC35_FRAMES[trial],designTransferAllowed:false,
  cases:data.values.map(c=>({comboId:c.comboId,offset:c.offset,factors:c.factors,
   ...Object.fromEntries(['first','direct','increment'].map(m=>
    [m,Object.fromEntries(c.supports.map(s=>[s.node,[...s[m]]]))]))}))});
 compare(trial,q,make(q));
 const node=q.values[0].supports[0].node;
 for(const mutate of [
  r=>{r.designTransferAllowed=true;},
  r=>{r.sourceHash='0'.repeat(64);},
  r=>{r.trial='other';},
  r=>{r.cases.pop();},
  r=>{r.cases[1]=r.cases[0];},
  r=>{r.cases[0].offset=.012;},
  r=>{r.cases[0].factors={D:1};},
  r=>{delete r.cases[0].direct[node];},
  r=>{r.cases[0].first[node][2]-=q.values[0].supports[0].half;},
  r=>{r.cases[0].direct[node][4]*=-1;},
  r=>{r.cases[0].increment[node][1]+=.001;},
  r=>{r.cases[0].first[node][5]=NaN;}
 ]){
  const r=make(q);
  mutate(r);assert.throws(()=>compare(trial,q,r));
 }
 const summary={...current.out,residual:current.residual,external:compare(trial,q,make(q))};
 validate(summary,current.out);
 for(const mutate of [
  r=>{r.groundVerified=true;},
  r=>{r.sway.partial=0;},
  r=>{r.external.components--;},
  r=>{r.external.maxima.direct.force=1;},
  r=>{r.direct.widthSensitivity[0].selected=true;}
 ]){
  const x=structuredClone(summary);
  mutate(x);assert.throws(()=>validate(x,current.out));
 }
}

if(import.meta.main){
const [mode,trial,...args]=process.argv.slice(2);
const arity={collect:3,compare:2,check:2,verify:1,test:0};
assert.ok(Object.hasOwn(RC35_FRAMES,trial)&&Object.hasOwn(arity,mode)&&args.length===arity[mode],
 'mode TRIAL args (docs/elastic/RC35-support.md)');
if(mode==='collect')collect(trial,...args);
else{
 const q=supportActions(trial),current=core(trial,q),{out,residual}=current;
 if(mode==='test')negativeTests(trial,q,current);
 else if(mode==='verify')validate(read(args[0]),out);
 else{
  const external=compare(trial,q,read(args[0]));
  if(mode==='check')validate(read(args[1]),out);
  else{
   const summary={...out,residual,external};
   validate(summary,out);save(args[1],summary);
  }
 }
}
console.log('RC35 six-support comparison',mode,trial,'OK');
}
