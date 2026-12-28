// C38 synthetic frame. Same load vectors, same joints and cut criteria.
// Both alternatives are counterexamples only. No design or solver approval.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const src=name=>import(pathToFileURL(resolve('src/'+name+'.js')));
const rc=name=>src('design/rc31/'+name);
const {trial38,C38}=await rc('rc38Model');
const {baseRcFrame}=await rc('profile');
const {frameScope,role37,moment37,blocked37}=await rc('rc37Scope');
const {frameHash}=await rc('analysis');
const {validateModel}=await src('core/model');
const {min,max,abs,sqrt}=Math,eq=assert.deepStrictEqual;
const flags={...blocked37,selected:false,waiverApplied:false,externalRecheck:false};
const options={
 // At each storey: columns at y=0,3.4,6.8 (both x lines), X beams in the
 // same order, Y beams in the first and second bays (both x lines). MPa.
 symmetric:[[36,40,36,30,30,30,36,36],[36,40,36,36,30,36,30,30],[30,40,30,30,40,30,36,36]],
 asymmetric:[[30,40,36,36,30,36,36,40],[30,30,40,30,30,40,30,30],[40,36,40,40,30,40,40,40]]
};
const grades=[30,36].map(fck=>baseRcFrame({fck}).materials.find(r=>r.id==='RC31-FC'+fck));
const decision='REJECTED_DIAGNOSTIC';

function example(labels){
 const model=trial38();eq(frameHash(model),C38);
 if(!labels)return model;
 const candidate=structuredClone(model);
 candidate.materials.push(...structuredClone(grades));
 for(const m of candidate.members){
  const id=m.id,column=id[0]==='C',floor=Number(id[column?1:2]);
  const j=column?+id[3]:id[1]==='X'?3+(+id[3]):6+(+id[4]);
  m.matId='RC31-FC'+labels[floor-1][j]+'@1';
 }
 for(const joint of candidate.designDetails.connections)
  joint.jointMaterialId=candidate.members.find(t=>t.id===joint.columnMemberId).matId;
 for(const field of ['nodes','loads','loadCases','loadCombinations','massSources','diaphragms','sections','analysisSettings'])
  eq(candidate[field],model[field]);
 const withoutGrade=({matId,...v})=>v;
 eq(candidate.members.map(withoutGrade),model.members.map(withoutGrade));
 eq(role37(candidate),role37(model));
 for(const field of ['reinforcement','foundations'])eq(candidate.designDetails[field],model.designDetails[field]);
 for(const mat of candidate.materials.filter(t=>t.id.startsWith('RC31-FC'))){
  eq(mat.elastic.rho,2.4);eq(mat.elastic.nu,.2);
  assert(abs(mat.elastic.G-mat.elastic.E/2.4)<1e-8);
 }
 assert(validateModel(candidate).ok);
 return candidate;
}

// Dimensionless zero locations. A physically idle axis inside the roundoff
// band is counted separately and supplies no evidence of a sign crossing.
function roots({first:[i,j],w},length){
 const h=w*length**2/2;
 if(!h){
  if(max(abs(i),abs(j))<=1e-9)return null;
  return i*j<0?[i/(i-j)]:[];
 }
 const a=-h,b=j-i+h,d=b*b-4*a*i;
 if(d<=0)return [];
 const q=-(b+(b<0?-1:1)*sqrt(d))/2;
 return [q/a,i/q].filter(t=>t>0&&t<1).sort((x,y)=>x-y);
}
const hist=(d,k)=>d[k]=(d[k]??0)+1;
function zeroes(rows){
 const inventory={},eps=1e-9/(1-1e-9);
 const pairs=[];
 let count=0,clear=0,axes=0,maxResidual=0;
 for(const row of rows){
  const {member,fields,zones,length:L,lo,hi}=row,s=member[0]==='C'?'C':member.slice(0,2);
  const k=inventory[s]??={full:{},clear:{},inactiveAxes:0};
  const all=[],inside=[];
  for(const ax of ['My','Mz']){
   const f=fields[ax],r=roots(f,L),hits=zones.filter(z=>z.axis===ax);
   eq(r?.length??0,hits.length);
   if(!r){k.inactiveAxes++;continue;}
   if(r.length)axes++;
   for(const u of r){
    const x=u*L,t=moment37(row,ax,x);
    assert(t.exceeds&&hits.some(z=>z.start<x&&x<z.end));
    maxResidual=max(maxResidual,abs(t.one));count++;all.push(ax);
    if(lo<x&&x<hi){inside.push(ax);clear++;}
   }
   if(s==='C'||r.length!==2||r[0]*L<=lo||r[1]*L>=hi)continue;
   // Same w cancels. If both zero sections pass, interpolation bounds
   // each end increment, even with the app's absolute+relative tolerance.
   eq(ax,'Mz');eq(f.total.length,2);
   const [a,b]=r,[di,dj]=f.total.map((x,i)=>x-f.first[i]);
   const cap=eps*max(a+b,2-a-b)/(b-a),actual=max(abs(di),abs(dj));
   const residual=min(...r.map(t=>abs((1-t)*di+t*dj)));
   assert(residual>eps&&actual>cap);
   pairs.push({member,combo:row.combo,cap,actual,residual,factor:actual/cap});
  }
  hist(k.full,all.join('+')||'none');hist(k.clear,inside.join('+')||'none');
 }
 assert(maxResidual<1e-9);
 return {count,clear,axes,inventory,maxResidual,dualRoots:pairs.length,
  boundMaxKNm:max(...pairs.map(q=>q.cap)),minEndChangeKNm:min(...pairs.map(q=>q.actual)),
  minAtRootKNm:min(...pairs.map(q=>q.residual)),weakest:pairs.sort((a,b)=>a.factor-b.factor)[0]};
}

// Sufficient first-order sign test, not a lower bound on second-order NG.
// With common midpoint E, K'=K+sum(z_e K_e); |z_e| <= rho. Each K_e is PSD.
// In K-energy the perturbation norm is <=rho. Retain the first-order
// absolute sum, and bound the remaining Neumann tail. Drop the positive
// local multiplier only on columns (no fixed-end moments).
function signTest(frame,loads,roles){
 const low=grades.find(v=>v.id==='RC31-FC30').elastic.E;
 const rho=(30008-low)/(30008+low),tail=rho*rho/(1-rho);
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
 const local=(e,v)=>e.sparse.map(r=>r.reduce((a,[j,t])=>a+v[j]*t,0));
 const states=loads.map(({u,rhs,w})=>({u,w,norm:sqrt(dot(u,rhs)),
  forces:frame.elements.map(e=>e.kb.map(row=>dot(row,u)))}));
 eq(states.length,18);
 const totals={};
 for(const [index,e] of frame.elements.entries()){
  const {m:{id},L,col}=e,[i,j]=roles.find(t=>t.member===id).faces;
  const k=col?'C':id.slice(0,2),h=totals[k]??={pairs:0,through:0,clear:0};
  const a=i/L,b=1-j/L;
  const directions=(col?[4,5]:[5]).map(axis=>[0,a,(a+b)/2,b,1].map(t=>{
   // My or -Mz. Positive downward w is applied only on the beam strong axis.
   const c=e.kb[axis].map((v,k)=>(1-t)*v-t*e.kb[axis+6][k]);
   const v=frame.free(c),dual=sqrt(dot(v,c));
   return {t,c,dual,modes:frame.elements.map(member=>local(member,v))};
  }));
  for(const {u,w,norm,forces} of states){
   const signs=directions.map(plane=>plane.map(({t,c,dual,modes})=>{
    const action=dot(c,u),fixed=col?0:w.get(id)*L*L*(1/12-t*(1-t)/2);
    let linear=0,error=action;
    for(const [k,v] of modes.entries()){
     const term=dot(v,forces[k]);error-=term;
     linear+=abs(term-(!col&&k===index?action:0));
    }
    assert(abs(error)<1e-8);
    const bound=rho*linear+(col?1:2)*tail*norm*dual;
    const m=action+fixed;
    return abs(m)>bound+1e-8?Math.sign(m):0;
   }));
   const crossing=v=>v.includes(-1)&&v.includes(1);
   h.pairs++;h.through+=Number(signs.some(crossing));
   h.clear+=Number(signs.some(s=>crossing(s.slice(1,4))));
  }
 }
 return {lowMPa:low,highMPa:30008,rho,totals,secondOrderBound:false};
}

const sums=t=>({pairs:t.over,clear:t.clear,columns:t.columns,beams:t.beams,intervals:t.intervals,
 axes:t.overAxes,finite:t.finiteWitnesses,over5:t.over5,end14:t.endOver,face14:t.faceOver});
function collect(model,n=8,original=false){
 const hash=frameHash(model),loads=[],ledgers={direct:new Map(),sway:new Map()},peaks={direct:0,sway:0};
 const alerts={direct:[],sway:[]};
 let firstFrame;
 const result=frameScope(model,hash,{divisions:n,observe({method,rows,a,isBase,frame}){
  if(method==='direct'&&isBase&&original){
   firstFrame=frame;
   loads.push({u:a.first.u,rhs:a.loads.all,w:a.loads.udl});
  }
  for(const r of rows){
   const key=[r.combo,Math.round(r.offset*100),r.member].join('/');
   ledgers[method].set(key,{isBase,z:r.zones.map(t=>[t.axis,t.start,t.end,t.overClear])});
   if(r.member[0]!=='C')continue;
   for(const axis of ['My','Mz'])for(const x of [0,r.length]){
    const p=moment37(r,axis,x);
    const q=abs(p.two)-1.05*abs(p.one)>p.tolerance;
    if(q)alerts[method].push({key,axis,x,first:p.one,second:p.two});
    if(abs(p.one)>p.tolerance)peaks[method]=max(peaks[method],abs(p.two/p.one));
   }
  }
 }});
 const examples=result.direct.ledger.filter(t=>t.combo==='MAX-EX-P'&&['C301','C102','C201'].includes(t.member))
  .map(t=>({member:t.member,combo:t.combo,facesM:[t.lo,t.hi],firstKNm:{My:t.fields.My.first,Mz:t.fields.Mz.first},
   zonesM:t.zones.map(z=>[z.axis,z.start,z.end,z.overClear])}));
 const totals={hash,n,examples,methods:{},decision:original?'REFERENCE':decision};
 for(const method of ['direct','sway']){
  const t=result[method];
  eq(ledgers[method].size,3900);eq(alerts[method].length,t.all.over5);
  eq(t.all.faceOver,0);eq(t.all.endOver,0);
  totals.methods[method]={basic:sums(t.basic),all:sums(t.all),peak5:peaks[method],alerts:alerts[method]};
 }
 if(original){
  totals.roots=zeroes(result.direct.ledger);
  totals.firstOrder=signTest(firstFrame,loads,result.roles);
 }
 return {totals,ledgers};
}
function diff(a,b,baseOnly){
 const changes={removed:[],added:[],movedIntoJoint:[],movedIntoSpan:[],common:0,relocated:0};
 for(const [k,u] of a){
  if(baseOnly&&!u.isBase)continue;
  const v=b.get(k);eq(u.isBase,v.isBase);
  if(!u.z.length&&!v.z.length)continue;
  if(!v.z.length){changes.removed.push(k);continue;}
  if(!u.z.length){changes.added.push(k);continue;}
  const inClear=r=>r.z.some(t=>t[3]);
  if(inClear(u)&&!inClear(v))changes.movedIntoJoint.push(k);
  if(!inClear(u)&&inClear(v))changes.movedIntoSpan.push(k);
  const overlap=u.z.some(x=>v.z.some(y=>x[0]===y[0]&&max(x[1],y[1])<min(x[2],y[2])));
  if(overlap)changes.common++;else changes.relocated++;
 }
 return changes;
}
function compare(a,b){
 const changes={};
 for(const mode of ['direct','sway']){
  const rows=base=>diff(a.ledgers[mode],b.ledgers[mode],base);
  const basic=rows(true),all=rows(false);
  const count=t=>Object.fromEntries(Object.entries(t).map(([k,v])=>[k,Array.isArray(v)?v.length:v]));
  changes[mode]={basic:mode==='direct'?basic:count(basic),all:count(all)};
 }
 return changes;
}

// Optional first-order finite grid. No second-order reduction follows
// from a count of zero crossings alone. Each resized beam keeps its exact
// stem area below the 150 mm slab. The existing reinforcement is not rated.
async function grid(){
 const {studyOptions,studyCases}=await rc('rc35Models');
 const {RC31_PRELIMINARY}=await rc('model');
 const {dims38}=await rc('rc38Model');
 const {frame35,solve35,factor35,matrix}=await rc('rc35Frame');
 const weights=[...grades.map(t=>t.elastic.E/30008),1];
 const columns=weights.flatMap(a=>weights.flatMap(b=>weights.filter(c=>a>=b&&b>=c).map(c=>[a,b,c])));
 eq(columns.length,10);
 const records=[];
 // Bits 0..2 change the three X3 beams, bit 3 all Y3 beams, bits
 // 4..6 the three X1 beams. Mirrored exterior beams always match.
 for(const mask of [0,2,5,7,8,10,13,15,80,32,112]){
  const original=example(),opts={...RC31_PRELIMINARY,...studyOptions('R35'),columnWidth:.8};
  for(const [id,beam] of Object.entries(opts.beamDimensions)){
   const row=dims38[id[2]-1],k=id[1]==='X'?0:2;
   let [B,H]=row.slice(k,k+2);
   const stem=B*(H-150);
   if(id.startsWith('BX3')&&mask&(1<<id[3]))[B,H]=[276,835];
   if(id.startsWith('BY3')&&mask&8)[B,H]=[273,694];
   if(id.startsWith('BX1')&&mask&(16<<id[3]))[B,H]=[330,716];
   eq(B*(H-150),stem);Object.assign(beam,{B,H});
  }
  const test=baseRcFrame(opts);
  eq(test.loads,original.loads);eq(test.nodes,original.nodes);
  for(const s of test.sections)if(!original.sections.some(t=>t.id===s.id))original.sections.push(s);
  for(const m of original.members)m.secId=test.members.find(t=>t.id===m.id).secId;
  const f=frame35(original);
  const rhs=studyCases(original,true).slice(0,18).map(c=>solve35(f,c,1).loads.all);
  const groups=Array.from({length:9},()=>matrix(63));
  const ends=[];
  for(const e of f.elements){
   const {id}=e.m,key=e.col?(+id[1]-1):3+2*(id[2]-1)+Number(id[1]==='X'&&id[3]==='1');
   const K=groups[key];
   for(let i=0;i<12;i++)for(const [a,t] of e.sparse[i])
    for(let j=0;j<63;j++)K[a][j]+=t*e.kb[i][j];
   if(e.col)ends.push({key,rows:[4,10,5,11].map(i=>e.kb[i].flatMap((v,j)=>v?[[j,v]]:[]))});
  }
  const sparse=groups.map(K=>K.flatMap((row,i)=>Array.from(row).flatMap((v,j)=>v?[[i,j,v]]:[])));
  const dist={};
  for(let code=0;code<729;code++)for(const c of columns){
   const ratio=[...c,...Array.from({length:6},(_,i)=>weights[Math.floor(code/3**i)%3])];
   const K=matrix(63);
   for(const [g,terms] of sparse.entries())for(const [i,j,v]of terms)K[i][j]+=ratio[g]*v;
   const solve=factor35(K);
   let count=0;
   for(const load of rhs){
    const u=solve(load);
    for(const {key,rows}of ends){
     const at=k=>ratio[key]*rows[k].reduce((s,[j,v])=>s+v*u[j],0);
     // Physical end cuts have opposite i/j sign conventions.
     const crosses=(a,b)=>a*b>0&&min(abs(a),abs(b))>1e-9;
     if(crosses(at(0),at(1))||crosses(at(2),at(3)))count++;
    }
   }
   hist(dist,count);
  }
  eq(Object.values(dist).reduce((a,b)=>a+b),7290);
  eq(min(...Object.keys(dist).map(Number)),312);
  records.push({mask,dist});
 }
 return {method:'FIRST_ORDER_COLUMNS_ONLY',combinations:18,candidates:records.length*7290,records};
}

function checks(q){
 const r=q.reference,{symmetric:a,asymmetric:b}=q.examples;
 eq(r.hash,C38);
 eq(a.hash,'7fba3d1d12b40dc099afb8a48d860cff0b31c8e0f77dace5180d65a56125a42e');
 eq(b.hash,'c568236f4493e8558c2952eff5323e6128cffaa2ee2f6c2928e1f52d485ab709');
 const z=r.roots;
 eq([z.count,z.clear,z.axes,z.dualRoots],[1134,1096,882,246]);
 eq(z.inventory.C.clear,{'My+Mz':160,My:24,Mz:128,none:12});
 eq(z.inventory.BX.clear,{'Mz+Mz':126,Mz:36});
 eq(z.inventory.BY.clear,{'Mz+Mz':120,Mz:96});
 assert(z.weakest.factor>1600&&z.minAtRootKNm>5e-7);
 const h=r.firstOrder.totals;
 eq([h.C.through,h.C.clear,h.BX.clear,h.BY.clear],[292,278,162,216]);
 const expected=[
  [[690,690,1134,0,3842,3838,6296,0],[432,408,570,0,2694,2622,3728,0]],
  [[690,688,1134,0,3842,3828,6300,0],[484,450,698,0,2898,2796,4244,0]],
  [[688,688,1152,2,3834,3832,6336,4],[538,498,792,0,3310,3188,5040,4]]
 ];
 for(const [i,row] of [r,a,b].entries()){
  for(const study of [row,...(row.otherDivisions??[])]){
   for(const [j,m]of ['direct','sway'].entries()){
    const {basic,all}=study.methods[m];
    eq([basic,all].flatMap(t=>[t.pairs,t.clear,t.intervals,t.over5]),expected[i][j]);
    eq(all.finite,all.intervals);
   }
  }
 }
 const x=a.change.direct.basic,y=b.change.direct.basic;
 eq([x.added,x.removed,x.movedIntoJoint],[[],[],['MAX-EX-N/0/C311','MAX-EX-P/0/C301']]);
 eq(y.removed,['MAX-EX-N/0/C112','MAX-EX-P/0/C102','MIN-EX-N/0/C112','MIN-EX-P/0/C102']);
 eq(y.added,['MAX-EX-N/0/C211','MAX-EX-P/0/C201']);
 eq([b.change.direct.all.removed,b.change.direct.all.added],[12,4]);
 eq([a.change.sway.basic.added,b.change.sway.basic.added],[52,108]);
 for(const [model,values]of [[r,[[.69938,-1.71260],[-.03797,-.04940]]],[b,[[-.24982,-1.82910],[-.54828,.49192]]]]){
  for(const [i,id]of ['C102','C201'].entries()){
   const t=model.examples.find(v=>v.member===id);
   eq(t.combo,'MAX-EX-P');
   for(const [j,n]of t.firstKNm.My.entries())assert(abs(n-values[i][j])<.000005);
  }
 }
 eq([q.designTransferAllowed,q.selected,q.waiverApplied],[false,false,false]);
}

export function studyLimits({mesh=false}={}){
 const baseline=collect(example(),8,true);
 const report={source:C38,...flags,reference:baseline.totals,examples:{}};
 for(const [name,labels]of Object.entries(options)){
  const m=example(labels),test=collect(m);
  const entry={labels,...test.totals,change:compare(baseline,test)};
  if(mesh)entry.otherDivisions=[4,16].map(n=>collect(m,n).totals);
  report.examples[name]=entry;
 }
 checks(report);
 return report;
}

if(import.meta.main){
 const args=process.argv.slice(2);
 assert(args.includes('--check')&&args.every(k=>['--check','--mesh','--grid','--json'].includes(k)));
 const q=studyLimits({mesh:args.includes('--mesh')});
 if(args.includes('--grid'))q.grid=await grid();
 if(args.includes('--json'))console.log(JSON.stringify(q));
 else{
  console.log('C38 | active first-order crossings',JSON.stringify(q.reference.roots));
  console.log('sufficient first-order signs',JSON.stringify(q.reference.firstOrder));
  for(const t of [q.reference,...Object.values(q.examples)]){
   console.log(t.hash,t.decision);
   for(const [k,v]of Object.entries(t.methods))console.log(k,...[v.basic,v.all].map(u=>
    [u.pairs,u.clear,u.intervals,u.over5,u.end14,u.face14].join('/')));
   if(t.change)console.log('direct',JSON.stringify(t.change.direct));
  }
  if(q.grid)console.log('first-order grid',JSON.stringify(q.grid));
  console.log('NOT_ESTABLISHED | no warning removed from the reference');
 }
}
