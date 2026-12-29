// Fresh 40 MPa analysis. Keep both member axes, both end signs and both
// frame solutions. Compare against the independent Python ledger by key.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {C39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {frame40} from './rc40-frame.mjs';
import {sectionMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {rc34JointBounds} from '../../src/design/rc31/rc34SeismicJoint.js';
import {recordRatio,sectionTotals,sectionsAt} from '../../src/design/rc31/rc37Strength.js';
import {createKdsSectionEvaluator} from '../../src/design/rc/kdsStrength.js';
import {kdsFlexuralMinimum} from '../../src/design/rc/kdsDetailing.js';
import {reserve39,resistance39} from '../../src/design/rc39/bounds.js';
import {beamBounds} from './rc39-relocated.mjs';
import {trial40,C40,limits,nominal,shifts} from './rc40-model.mjs';
const {abs,max,min,sqrt}=Math;
const close=(a,b)=>assert(abs(a-b)<1e-7, [a,b].join(' vs '));
const sum=(v,f)=>v.reduce((s,b)=>s+f(b),0);

// Same sign convention as sectionProbe. Do not use the old four-bar
// extreme layer. Each orthogonal projection has three extreme bars.
function columnBounds(m,axis){
 const B=m.B*1000,i=Number(m.id[1])-1,s=limits[i];
 assert(m.B===.9&&m.H===.9&&m.fc===40&&m.fy===400&&m.Es===200000&&m.fyt===500);
 close(m.tie.spacing*1000,nominal[i]);close(m.tie.area*1e6,198.6);
 const faces=[-1,1].map(sign=>{
  const bars=m.bars.map(b=>({x:450+sign*1000*(axis==='Y'?-b.z:b.y),A:b.area*1e6})).sort((a,b)=>a.x-b.x);
  const near=bars.slice(0,3),rest=bars.slice(3),x0=bars[0].x;
  assert(bars.length===16&&near.every(b=>b.x===100)&&rest.every(b=>660*((b.x-5)/105-1)>500));
  close(sum(near,b=>b.A),1791.5);close(sum(rest,b=>b.A),6380.1);
  // Conditional on a maximum relative error of 2 mm. If the deepest
  // outer bar were tensile its own compression would be zero. At
  // c<=105, Pmax(c) increases (see derivative), even at fy=400.
  const adjacent=sum(near,b=>b.A)-min(...near.map(b=>b.A));
  assert(27.2*B-660*2*adjacent/95**2>0);
  const threshold=(27.2*B*105+660*2*adjacent/105-400*sum(rest,b=>b.A))/1000;
  // For c>=192 even taking the full remaining group at 500 MPa
  // cannot balance the actual compression. Therefore ALL 13 bars
  // are tensile and the opposite (4d) depth bound also applies.
  const upperThreshold=(27.2*B*(rest[0].x-5)-500*sum(rest,b=>b.A))/1000;
  const d=sum(rest,b=>b.A*b.x)/sum(rest,b=>b.A)-13,z=x0+5/9;
  const intercept=17*B*z*z+sum(bars,b=>b.A*max(400*(z-b.x+5),500*(b.x+5-z)));
  return {sign,x0,threshold,upperThreshold,d,intercept,lever:450-z};
 });
 const d=min(...faces.map(f=>f.d)),threshold=max(...faces.map(f=>f.threshold));
 assert(m.clear*1000>=4*(d+26));
 return {faces,threshold,upperThreshold:min(...faces.map(v=>v.upperThreshold)),d,B,s,st:s,Av:590,S:590000,p:3200,one:198.6,fyt:500,
  minAv:max(.35,sqrt(40)/16)*B*s/500};
}
const key=r=>[r.id,r.method,r.combo,r.offset,r.axis].join('/');
export function strength40(reference,detail){
 const model=trial40(),source=frameHash(model);
 assert.equal(source,C40);
 const raw=new Map(reference.rows.map(r=>[key({...r,offset:r.e,method:r.route}),r]));
 const cross=new Map(detail.rows.map(r=>[key(r),r]));
 assert.equal(reference.source,C39);
 for(const m of [raw,cross])assert.equal(m.size,7200);
 const members=sectionMembers(model,'D16'),probe=sectionProbe(),check=createKdsSectionEvaluator();
 const geometry=new Map(),groups=[];
 for(const m of members.values()){
  if(m.column){
   for(const axis of m.axes)geometry.set(m.id+'|'+axis,columnBounds(m,axis));
  }else{
   const g=beamBounds(m),cap=probe(m,0)[m.axis];
   geometry.set(m.id,g);
   const minimum=kdsFlexuralMinimum({B:m.B,H:m.H,fck:m.fc,lambda:1,designMomentCapacity:cap.minDesign});
   assert.equal(minimum.status,'OK');
   if(!groups.some(r=>r.id.slice(0,3)===m.id.slice(0,3))){
    groups.push({id:m.id,threshold:g.threshold,at1:g.counterexample,at5:g.unrestricted,
     d:g.d,S:g.S,p:g.p,minimum:minimum.ratio,phiMn:cap.minDesign});
   }
  }
 }
 const routes={direct:sectionTotals(),sway:sectionTotals()},seen=new Set();
 const frame=frame40(model,source,{observe:({method,c,state,rows,sections,a,isBase})=>{
  const totals=routes[method],lookup=new Map(),key=method+'/'+c.comboId+'/'+c.offset;
  assert(!seen.has(key));seen.add(key);
  for(const r of rows){
   const id=r.member,m=members.get(id),v=state.end.get(id);
   const f={N:-v[0],Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:-v[3]};
   const where={id,method,combo:c.comboId,e:c.offset};
   close((m.column?0:a.loads.udl.get(id))*r.length-v[1],v[7]);close(-v[3],v[9]);
   const sec=probe(m,m.column?f.N:0);
   for(const axis of m.axes){
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],null);
    const g=geometry.get(m.column?id+'|'+axis:id);
    const b=reserve39(g,{...t,clear:m.clear},m.column?-f.N:0,f.Tq);
    lookup.set(id+'|'+axis,{cases:[{...t,Ve:b.Ve}]});
    if(m.column){
     const k=[id,method,c.comboId,c.offset,axis].join('/'),u=raw.get(k),w=cross.get(k);
     assert(u&&w,k);
     assert(-f.N<g.upperThreshold);
     close(w.P,-f.N);close(w.T,abs(f.Tq));close(w.Vu,t.analysis);close(w.L,m.clear);
     close(u.Pu,-f.N);close(u.T,abs(f.Tq));close(u.Vu,t.analysis);close(u.L,m.clear);
     close(u.signedV,axis==='Y'?v[2]:v[1]);close(u.endMom[0],axis==='Y'?v[4]:-v[5]);close(u.endMom[1],axis==='Y'?-v[10]:v[11]);
     for(const field of ['ratio','Ve','d','stress','flow','residual'])close(b[field],w[field]);
     close(b.upper,2*w.Mpr);close(g.s,w.s);close(b.pair,w.outerPair);close(b.spacing,w.spacing);
     close(g.minAv/g.Av,w.minimum);
     raw.delete(k);cross.delete(k);
     recordRatio(totals.columnShear,b.ratio,{...where,axis});
     recordRatio(totals.torsion,t.torsion.ratio,where);
     continue;
    }
    const full=resistance39({...g,s:g.st},b.Ve,f.Tq,g.d);
    recordRatio(totals.beamShear,b.ratio,where);
    recordRatio(totals.torsion,t.torsion.ratio,where);
    recordRatio(totals.sensitivity,full.ratio,where);
   }
   sectionsAt(r,sections.get(id),check,totals,where,isBase);
  }
  const panels=rc34JointBounds(model,members,lookup);
  assert.equal(panels.length,36);
  for(const {node,axis,panel,relation}of panels){
   const at={node,axis,method,combo:c.comboId,e:c.offset};
   recordRatio(totals.panel,panel.ratio,at);
   recordRatio(totals.hierarchy,relation.ratio,at);
  }
 }});
 assert.equal(seen.size,200);
 const counts=[frame.direct,frame.sway].map(v=>[v.basic.over,v.all.over,v.all.intervals,v.all.endOver,v.all.faceOver,v.all.over5]);
 assert.deepEqual(counts,[[686,3796,6302,0,0,0],[432,2636,3770,0,0,0]]);
 const peak=k=>max(...Object.values(routes).map(v=>v[k].ratio));
 const total=(k,name='count')=>Object.values(routes).reduce((n,v)=>n+v[k][name],0);
 const keys=['sections','columns','beams','atFaces','critical','nonzero','beamShear','columnShear',
  'sensitivity','torsion','panel','hierarchy'];
 const checks=Object.fromEntries(keys.map(k=>[k,{rows:total(k),ratio:peak(k),over:total(k,'over')}]));
 assert.deepEqual([total('sections'),total('beamShear'),total('columnShear'),total('panel')],
  [66224,4200,7200,7200]);
 assert.equal(total('sections','failures'),0);
 assert(keys.every(k=>total(k,'over')===0));
 assert(!raw.size&&!cross.size);
 return {basis:C39,source,shifts,groups,matched:frame.checked,recalculatedEI:frame.changedEI,counts,checks,adopted:false,fabricationApproved:false,
  sourceRowsReclassified:0,designTransferAllowed:false,status:'REVIEW_REQUIRED',
  groundVerified:false,engineeringQualification:'NOT_ESTABLISHED'};
}
if(import.meta.main){
 const [raw,proof,...args]=process.argv.slice(2);
 assert(raw&&proof&&!args.length);
 const json=p=>JSON.parse(readFileSync(p,'utf8'));
 console.log(JSON.stringify(strength40(json(raw),json(proof))));
}
