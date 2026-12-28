// Detail sensitivity only. Use C38 elastic frame actions (unchanged Ig modifiers,
// exact same gravity, masses, combinations and support conditions). No
// change to the original Book, 1.4 test, anchorage or ground qualification.
import assert from 'node:assert/strict';
import {frameScope,moment37} from '../../src/design/rc31/rc37Scope.js';
import {C38,trial38} from '../../src/design/rc31/rc38Model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {segment,peakValues} from '../../src/design/rc31/rc35Intervals.js';
import {createKdsSectionEvaluator,kdsStressBlock} from '../../src/design/rc/kdsStrength.js';
import {createAxialCapacityCurve} from '../../src/design/rc/providedSection.js';
import {sectionMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {rc34JointBounds} from '../../src/design/rc31/rc34SeismicJoint.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {recordRatio,sectionSample37} from '../../src/design/rc31/rc37Strength.js';
import {rebarCatalogProduct} from '../../src/materials/rebarProductCatalog.js';
import {kdsFlexuralMinimum} from '../../src/design/rc/kdsDetailing.js';
import {layoutTolerance38} from './rc38-tolerance.mjs';
const {min,max,abs,sqrt,hypot}=Math;
const close=(a,b,tol=1e-8)=>assert(abs(a-b)<=tol,a+' != '+b);
const model=trial38();
function instrument(variant){
 const detail=layoutTolerance38(variant);
 assert(!detail.approved&&detail.opts.d===2.2&&detail.opts.x===80.8&&detail.opts.adjust&&detail.metrics.shaftMax<=104);
 const members=sectionMembers(model,'D22'),probe=sectionProbe(),check=createKdsSectionEvaluator();
 const stats=()=>({count:0,over:0,ratio:0,at:null,failures:0});
 const group=()=>Object.fromEntries(['sections','face','knees','omit','bends','panel','hierarchy','shear','vuTu','veTu','flow','torsion'].map(k=>[k,stats()]));
 const totals={direct:group(),sway:group()},minimum=stats(),onlyTwo=stats();
 const weakBar=i=>i>=4&&i<=7,offsetBar=i=>i<6?-1:1;
 const envelope=new Map();
 const revised=new Map(),limits=stats(),shifted=stats(),area=detail.cols.reduce((s,b)=>s+b.area,0);
 assert(area>=6400&&area<=38400);
 assert(detail.all.Y3.bars[0].y===-255.5);
 for(const [id,m]of members){
  const layout=m.column?null:detail.all[id.slice(1,3)],station=layout?.stations[id];
  const order=[0,1,8,9,2,3,4,5,6,7],positions=m.column?detail.cols:order.map(k=>layout.bars[k]);
  assert.equal(positions.length,m.bars.length);
  const bars=m.bars.map((b,i)=>{
   const pos=positions[i];
   if(!m.column){close(pos.diameter,b.diameter*1000);close(pos.area,b.area*1e6)}
   const designation=m.column?pos.designation:b.designation;
   const product=rebarCatalogProduct({designation,diameter:Number(designation.slice(1))});
   close(pos.diameter,product.diameterMm);close(pos.area,product.areaMm2);
   const diameter=pos.diameter/1e3,area=pos.area/1e6;
   return {...b,designation,diameter,area,nominalArea:area,geometricArea:Math.PI*diameter**2/4,
    unitMassKgPerM:product.unitMassKgPerM,y:pos.y/1000,z:pos.z/1000};
  });
  const spacing=m.column ? .104 : (station[1].outer-station[0].outer)/1000;
  if(!m.column){
   for(let j=1;j<station.length;j++)for(const key of ['outer','ties']){
    close((station[j][key]-station[j-1][key])/1000,spacing,1e-11);
   }
   for(const key of ['outer','ties']){
    assert(station[0][key]>0&&station[0][key]<=50);
    const last=m.clear*1000-station.at(-1)[key];
    assert(last>0&&last<=50);
   }
   if(m.axis==='X')for(let k=4;k<8;k++){
    assert(bars[k].designation==='D13');close(bars[k].diameter,.0127);
   }
  }
  const u={...m,bars,cover:m.column?detail.metrics.coverCol/1000:m.cover,tie:{...m.tie,spacing}};
  revised.set(id,u);
  if(m.column)continue;
  assert.equal(station.length,m.axis==='X'?51:35);
  assert(station[0].ties<50&&station[0].outer<50&&spacing<=.075);
  const law=kdsStressBlock(m.fc);
  const p=probe(u,0)[m.axis],depth=m.H/2+max(...bars.map(b=>abs(b.y)));
  const lim=kdsFlexuralMinimum({B:m.B,H:m.H,fck:m.fc,lambda:1,designMomentCapacity:p.minDesign});
  assert(lim.status==='OK'&&p.minDesign>=.5*p.maxDesign);
  recordRatio(limits,max(lim.ratio,.25/m.B,.3*m.H/m.B,4*depth/m.clear,station[0].ties/50,
   spacing/min(p.d/4,8*min(...bars.map(t=>t.diameter)),24*m.tie.diameter,.30)),{id});
  const curve=createAxialCapacityCurve({B:m.B,H:m.H},bars,{fc:m.fc,fy:m.fy,Es:m.Es},law,0,k=>k);
  for(const sign of [-1,1]){
   const state=curve({My:0,Mz:sign});
   const sorted=bars.map((b,i)=>({b,i})).sort((a,b)=>sign*(b.b.y-a.b.y));
   assert(state.ok&&sorted.slice(0,4).every(({i})=>state.steel[i].strain>0));
   for(const n of [2,4]){
    const list=sorted.slice(0,n),area=list.reduce((s,{b})=>s+b.area,0);
    const d=list.reduce((s,{b})=>s+b.area*(m.H/2+sign*b.y),0)/area;
    if(n===4)recordRatio(shifted,1.4*m.B*(d+.0005)/(m.fy*area),{id,sign,n,d,area});
    recordRatio(n===2?onlyTwo:minimum,1.4*m.B*d/(m.fy*area),{id,sign,n,d,area});
   }
  }
 }
 const closeToBend=x=>x>=.34-1e-9&&x<=.396+1e-9;
 const snapshots=new Map();
 function slice(m,x){
  if(m.column||m.axis==='Y')return m.bars;
  const d=detail.opts.d,r=(56**2+d*d)/(4*d),a=1000*x;
  const u=min(28,max(0,min(a-340,396-a))),dy=r-sqrt(r*r-u*u);
  const dz=(a<=368?d-dy:dy)/1000;
  const key=m.id+'/'+dz;
  if(!snapshots.has(key))snapshots.set(key,m.bars.map((b,i)=>weakBar(i)?{...b,y:b.y+offsetBar(i)*dz}:b));
  return snapshots.get(key);
 }
 function inspect(row,m,s,out,where){
  const N=-row.P,T=row.T,L=row.length,xBeam=m.axis==='X'&&!m.column;
  const places=new Set();
  if(m.column){
   const n=row.fields.My.total.length-1;assert.equal(n,row.method==='direct'?8:1);
   for(let i=0;i<=n;i++)places.add(L*i/n);
  }else{
   const {total,w}=row.fields.Mz;
   for(const {t}of peakValues(segment(total[0],total[1],L,w)))places.add(t*L);
  }
  places.add(row.lo);places.add(row.hi);
  for(const z of row.zones){places.add(z.x);if(z.witness)places.add(z.witness.x)}
  const cut=(x,...groups)=>{
   const My=moment37(row,'My',x).two,Mz=moment37(row,'Mz',x).two;
   const dist=min(x,L-x),bars=slice(m,dist);
   const assess=b=>sectionSample37(check(s.geometry,b,s.mat,{N,T,My,Mz,signConvention:'solver-native'}));
   const add=(g,v)=>{recordRatio(g,v.ratio,{...where,x,status:v.status});if(v.status==='NG')g.failures++};
   const value=assess(bars);
   for(const g of groups)add(g,value);
   if(xBeam&&closeToBend(dist)){
    // Section projection and omission of all four sloping bars are two
    // diagnostics only. Neither checks anchorage or the local radial force.
    add(out.bends,value);add(out.omit,assess(bars.filter((_,i)=>!weakBar(i))));
   }
  };
  for(const x of places)cut(x,out.sections,...(x===row.lo||x===row.hi?[out.face]:[]));
  if(xBeam)for(const dist of [.34,.368,.396])for(const x of [dist,L-dist])cut(x,out.knees);
 }
 function observe({source,c,method,rows,a,state,sections}){
  assert.equal(source,C38);
  const out=totals[method],lookup=new Map();
  for(const row of rows){
   const id=row.member,m=revised.get(id),v=state.end.get(id),mark={id,combo:c.comboId,offset:c.offset};
   const f={N:-v[0],Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:-v[3]};
   close(row.P,v[0]);close(row.T,-v[3]);close((m.column?0:a.loads.udl.get(id))*row.length-v[1],v[7]);
   const sec=probe(m,m.column?f.N:0);
   for(const axis of m.axes){
    const at={...mark,axis},d=sec[axis].d,spacing=m.tie.spacing;
    if(m.column){
     const key=id+axis,r=envelope.get(key)??{id,axis,Pmin:Infinity,Pmax:-Infinity,Tmax:0,Vu:0,Ve:0,d:Infinity};
     r.Pmin=min(r.Pmin,-f.N);r.Pmax=max(r.Pmax,-f.N);r.Tmax=max(r.Tmax,abs(f.Tq));
     r.Vu=max(r.Vu,abs(axis==='X'?f.Vy:f.Vz));
     r.Ve=max(r.Ve,sec[axis].sumMpr/m.clear);
     r.d=min(r.d,d);
     envelope.set(key,r);
    }
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing});
    const {B,H,cover,fc,fyt,tie}=m,x=B-2*cover-tie.diameter,y=H-2*cover-tie.diameter;
    const tau=abs(row.T)*2*(x+y)/(1.7*(x*y)**2),stress=V=>hypot(V/(B*d),tau)/(.75*2*sqrt(fc)/3*1000);
    close(t.torsion.combined,stress(t.Ve));
    recordRatio(out.vuTu,stress(t.analysis),at);
    recordRatio(out.veTu,t.torsion.combined,at);
    recordRatio(out.flow,t.torsion.transverse,at);
    const As=2*tie.area;
    const required=max(sqrt(fc)/16,.35)*B*spacing/fyt;
    recordRatio(out.shear,max(t.proposed.ratio,required/As),at);
    recordRatio(out.torsion,t.torsion.ratio,at);
    lookup.set(id+'|'+axis,{cases:[t]});
   }
   inspect(row,m,sections.get(id),out,mark);
  }
  for(const r of rc34JointBounds(model,revised,lookup)){
   const at={node:r.node,axis:r.axis,combo:c.comboId,offset:c.offset};
   recordRatio(out.panel,r.panel.ratio,at);recordRatio(out.hierarchy,r.relation.ratio,at);
  }
 }

 const output={source:C38,variant,area,totals,minimum,shifted,limits,onlyTwo,designTransferAllowed:false,fabricationApproved:false,appliedToModel:false,engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0};
 return {observe,output,envelope};
}
const args=process.argv.slice(2);
assert(args.includes('--check')&&args.every(s=>['--check','--details'].includes(s)));
const names=['robust103','mixed8','mixed12'];
function verify(reports,bounds){
 assert.deepEqual(reports.map(q=>q.variant),names);
 for(const [i,r]of reports.entries()){
  assert(r.source===C38&&!r.appliedToModel&&!r.designTransferAllowed&&!r.fabricationApproved);
  assert(r.sourceRowsReclassified===0&&r.engineeringQualification==='NOT_ESTABLISHED');
  const {totals,minimum,shifted,limits,onlyTwo}=r;
  close(r.area,[8107.2,7150.4,6672][i]);
  for(const t of [minimum,shifted,onlyTwo])assert.equal(t.count,42);
  assert.deepEqual([minimum.over,shifted.over,limits.count,limits.over,onlyTwo.over],[0,0,21,0,42]);
  close(minimum.ratio,.9981699344648847);close(shifted.ratio,.9990516445378664);
  close(onlyTwo.ratio,1.7627152568);
  close(minimum.at.d,.56604203867669);close(minimum.at.area,.00053986);
  // Keep the two earlier Y3 lower-bar positions as negative controls.
  for(const [height,nominal,adverse]of [[163,1.000116079,1.000997789],[163.25,.999791722,1.000673432]]){
   const {area,d}=minimum.at,original=d+(164.5-height)*.001*397.2/(area*1e6);
   close(1.4*.272*original/(400*area),nominal);
   close(1.4*.272*(original+.0005)/(400*area),adverse);
   assert(adverse>1);
  }
  for(const method of ['direct','sway']){
   const target={sections:method==='direct'?41931:24196,face:7800,knees:5400,bends:5400,omit:5400,
    panel:3600,hierarchy:3600,shear:5700,vuTu:5700,veTu:5700,flow:5700,torsion:5700};
   for(const [k,n]of Object.entries(target)){
    const g=totals[method][k];
    assert.equal(g.count,n);assert(Number.isFinite(g.ratio)&&g.ratio>0);
    assert.equal(g.over,k==='veTu'&&!i?1920:0);
    assert.equal(g.failures,0);
   }
  }
  const high=k=>max(totals.direct[k].ratio,totals.sway[k].ratio);
  for(const [k,v]of Object.entries({sections:.747859,face:.478183,knees:.516010,omit:.679824,vuTu:.398020,
    veTu:[1.049048,.983510,.966074][i]}))close(high(k),v,5.01e-7);
  const rows=bounds[i];
  assert.equal(new Set(rows.map(b=>b.id+b.axis)).size,36);
  close(min(...rows.map(b=>b.Pmin)),37.099189,1e-5);
  close(max(...rows.map(b=>b.Pmax)),566.658919,1e-5);
  for(const b of rows)assert(b.Ve>b.Vu&&b.Pmax>b.Pmin&&b.Tmax>=0&&b.d>0);
 }
}
const instruments=names.map(instrument);
frameScope(model,C38,{observe:args=>{for(const p of instruments)p.observe(args)}});
assert.equal(frameHash(model),C38);
const reports=instruments.map(t=>t.output),bounds=instruments.map(v=>[...v.envelope.values()]);
verify(reports,bounds);
if(args.includes('--details'))console.log(JSON.stringify({reports,bounds}));
else for(const t of reports)console.log(t.variant,'REVIEW_REQUIRED',JSON.stringify({
 bars:t.area,minSteel:t.minimum.ratio,adverse:t.shifted.ratio,
 samples:Object.values(t.totals).map(v=>[v.sections.count,v.knees.count,v.veTu.over,v.veTu.ratio])
}));
