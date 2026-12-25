// R35 only. Re-evaluate the original square and three unadopted
// widths from this trial's own concurrent signed support reactions.
// See docs/elastic/RC35-support.md. No updates to the source Book.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {supportActions} from './rc35-support.mjs';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {validateModel} from '../../src/core/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {pressurePlane} from '../../src/design/rc31/rc34Pressure.js';
import {footingBarLayout,footingDistribution} from'../../src/design/foundation/footingBarLayout.js';
import {evaluateFootingSpacing}from'../../src/design/foundation/footingSpacing.js';
import {evaluateFootingBarAnchorage}from'../../src/design/foundation/footingAnchorage.js';
import {evaluateProvidedFooting}from'../../src/design/foundation/providedFooting.js';
import {minimumFlexuralBarClearSpacing}from'../../src/design/rc/kdsSpacing.js';
import {resolveFootingLoadLedger}from'../../src/design/foundation/footingLoadLedger.js';
const configs={
 source:[3178,0,0],x3650:[3650,0,0],x3750:[3750,0,0],
 centred:[3775,0,0],nn:[3775,-10,-10],np:[3775,-10,10],pn:[3775,10,-10],pp:[3775,10,10]
};
const defaultTrials={
 nominal:[3765,3175,593,0,0],leastContact:[3760,3170,588,-10,-10],shortExtension:[3770,3170,598,-10,10]
};
const methods=['first','direct','sway'],fields=['rx','ry','rz','rmx','rmy','rmz'];
const items=['anchorage','distribution','depth','spacing','column-transfer','punching',
 'flexure','one-way-shear','reinforcement','overturning'];
const sourceHash=RC35_FRAMES.R35;
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8,'ledger mismatch');
const round=x=>Math.round(x*1e7)/1e7;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const save=(p,data)=>writeFileSync(p,JSON.stringify(data)+'\n',{flag:'wx'});
const read=p=>JSON.parse(readFileSync(p,'utf8'));

// The original options, tolerance study and separate minimum-band trial share
// the same reaction replay, native checks and rejection tests. The optional
// variant is confined to this invocation and applies only to a cloned Book.
export function runFootingStudy(argv,variant=null){
const extended=variant!==null||argv[0]==='--tolerance';
const envelopeTrials=variant?.plans??defaultTrials;
function design(model,name){
 const further=Object.hasOwn(envelopeTrials,name);
 assert.ok((further||Object.hasOwn(configs,name))&&frameHash(model)===sourceHash);
 const [width,length,height,x,y]=further?envelopeTrials[name]:[configs[name][0],3178,585,...configs[name].slice(1)];
 const trial=structuredClone(model);
 const fixtures=trial.designDetails.foundations;
 assert.ok(fixtures.length===6&&new Set(fixtures.map(b=>b.nodeId)).size===6);
 for(const g of fixtures){
  assert.ok(g.B===3.178&&g.L===3.178&&g.thickness===.585&&g.cover===.09&&
   g.columnWidth===.675&&g.columnDepth===.675&&g.columnEmbedmentLength===.4&&
   !g.columnOffsetX&&!g.columnOffsetY&&g.barDistribution==='uniform');
  if(name==='source')continue;
  g.B=width/1000;
  if(width===3775||further){
   if(further){
    g.L=length/1000;g.thickness=height/1000;
    g.reinforcement.topB.spacing=.1415;
   }
   g.columnOffsetX=x/1000;g.columnOffsetY=y/1000;
   g.barDistribution='kds-centered-band';
   g.reinforcement.bottomL.spacing=.110;
   g.reinforcement.topL.spacing=.220;
   if(variant)variant.prepare(g);
  }
 }
 if(further)assert.ok(validateModel(trial).ok,'candidate data');
 const combos=studyCases(model,true);
 trial.loadCombinations.push(...combos.slice(34,76).map(r=>r.combo));
 // Eccentricity changes the applied lateral forces. The support vectors
 // already carry that effect. The footing ledger only needs the factors.
 const ids=new Map(trial.loadCombinations.map(c=>[c.id,c]));
 assert.ok(ids.size===63&&combos.length===100);
 for(const c of combos)assert.deepEqual(ids.get(c.comboId),c.combo);
 return trial;
}
function pressure(f,c,r){
 const {rx,ry,rz,rmx,rmy,rmz}=r,h=f.thickness,dx=f.columnOffsetX??0,dy=f.columnOffsetY??0;
 const N=rz+2.4*9.80665*h*f.B*f.L*c.factors.D;
 const Mx=rmx-h*ry+dy*rz,My=rmy+h*rx-dx*rz,Mz=rmz+dx*ry-dy*rx;
 return {N,Mx,My,Mz,...pressurePlane(f.B,f.L,N,Mx,My)};
}
function check(model,f,set){
 const r=set.reactions[f.nodeId];
 const p=pressure(f,set.combo,r);
 const ledger=resolveFootingLoadLedger(model,f,r,set.combo);
 assert.ok(ledger.ok);
 for(const k of ['N','Mx','My','Mz'])near(p[k],ledger['total'+k]);
 for(const k of ['Mx','My','Mz'])near(r['r'+k.toLowerCase()],ledger['column'+k]);
 const output=evaluateProvidedFooting(model,f,set);
 const over=output['foundation-overturning'],ground=output['foundation-ground-review'];
 near(over.contact.qmin,p.qMinKPa);near(over.contact.qmax,p.qMaxKPa);
 assert.ok(ground.status==='NOT_CHECKED'&&output['foundation-bearing'].status==='NOT_CHECKED'&&
  over.reason==='COMPRESSION_RESULTANT_POSITION_ONLY; CODE_STABILITY_FACTORS_PENDING','scope');
 const result=items.map(item=>{
  const v=output['foundation-'+item];
  assert.ok(['OK','NG','NOT_CHECKED'].includes(v?.status),'missing '+item);
  const ratio=Number.isFinite(v.ratio)?v.ratio:null;
  const complete=v.status==='OK'&&!v.incomplete&&!v.incompleteReasons?.length&&
   ratio!==null&&ratio>=0&&ratio<=1+1e-10;
  return {status:v.status,ratio,complete};
 });
 return {pressure:[p.trialMinKPa,p.qMaxKPa,p.areaRatio],result};
}
function run(name,out){
 assert.ok(!existsSync(out),'refuse to overwrite');
 const model=studyFrame('R35'),m=design(model,name),q=supportActions('R35'),cases=[];
 for(const method of methods)for(const c of q.values){
  const combo=m.loadCombinations.find(t=>t.id===c.comboId);
  assert.deepEqual(combo.factors,c.factors);
  const reactions=Object.fromEntries(c.supports.map(r=>[r.node,Object.fromEntries(fields.map((k,i)=>[k,r[method][i]]))]));
  const set={combo,reactions};
  for(const g of m.designDetails.foundations){
   const result=check(m,g,set);
   cases.push({method,comboId:c.comboId,offset:c.offset,node:g.nodeId,reaction:reactions[g.nodeId],...result});
  }
  if(cases.length%300===0)console.log(name,cases.length);
 }
 assert.ok(cases.length===1800&&frameHash(model)===sourceHash);
 save(out,{trial:'R35',sourceHash,name,dimensions:configs[name]??envelopeTrials[name],items,designTransferAllowed:false,cases});
}

// Compare generated bars, and separately a fixed grid drawn at the centre.
// For a shifted column the distribution band moves with the column.
// Lower bars are below the straight column terminations in this example.
function bars(model,f,fixed=f){
 const d=model.designDetails.reinforcement.find(a=>a.memberId===f.columnMemberId&&a.start===0);
 assert.ok(d?.bars.length===16&&d.bars.every(b=>b.diameter>0));
 let minGap=Infinity,topId=null,margin=Infinity,fraction=0,spacing=Infinity;
 const counts=[],centre=[],pitch=[];
 for(const face of ['top','bottom'])for(const axis of ['B','L']){
  const l=footingBarLayout(fixed,face,axis),b=fixed.reinforcement[face+axis];
  const alongB=axis==='B',width=alongB?f.L:f.B,span=f[axis];
  const off=(alongB?f.columnOffsetY:f.columnOffsetX)??0;
  const r=b.diameter/2,clear=minimumFlexuralBarClearSpacing(b.diameter,f.aggregateMaxSize);
  const depth=f.cover+r+(alongB?0:fixed.reinforcement[face+'B'].diameter);
  const dz=face==='top'?0:f.thickness-depth-f.columnEmbedmentLength;
  assert.ok(l.status==='OK'&&l.count>1&&l.positions.length===l.count&&dz>=0);
  counts.push(l.count);
  pitch.push([l.minimumSpacing,l.maximumSpacing].map(v=>round(v*1000)));
  spacing=Math.min(spacing,l.minimumSpacing-b.diameter-clear);
  assert.ok(l.positions[0]-r>=f.cover-1e-10&&
   width-l.positions.at(-1)-r>=f.cover-1e-10);
  for(const pos of l.positions)for(const [i,p] of d.bars.entries()){
   const u=Math.abs(pos-width/2-(alongB?p.z:p.y)-off);
   const gap=face==='top'?u-p.diameter/2-r:Math.hypot(Math.max(0,u-p.diameter/2),dz)-r;
   if(gap<minGap){minGap=gap;topId=[face+axis,i+1];}
   margin=Math.min(margin,gap-clear);
  }
  if(width>span){
   const inBand=l.positions.filter(p=>Math.abs(p-width/2-off)<=span/2+1e-10).length;
   fraction=Math.max(fraction,2*span/(span+width)*l.count/inBand);
   centre.push(inBand);
  }
 }
 return {counts,centre,pitch,minGapMm:round(1000*minGap),critical:topId,
  marginMm:round(1000*margin),spacingMarginMm:round(1000*spacing),fraction:round(fraction),
  positionOK:margin>=0&&spacing>=0&&fraction<=1+1e-10};
}
function geometry(model,name){
 const m=design(model,name),f=m.designDetails.foundations[0],r=f.reinforcement;
 const further=Object.hasOwn(envelopeTrials,name),p=further?envelopeTrials[name]:configs[name];
 const centred=design(model,further?'nominal':'centred').designDetails.foundations;
 const arrangement=bars(model,f),fixed=!further&&f.B!==3.775?null:bars(model,f,centred[0]);
 for(const [i,g] of m.designDetails.foundations.entries()){
  assert.deepEqual(bars(model,g),arrangement);
  if(fixed)assert.deepEqual(bars(model,g,centred[i]),fixed);
 }
 const dist=footingDistribution(f);
 near(round(Math.max(...dist.checks.map(t=>t.ratio))),arrangement.fraction);
 assert.equal(evaluateFootingSpacing(f).status,'OK');
 assert.equal(evaluateFootingBarAnchorage(m,f).status,'OK');
 const maxShift=2*Math.max(Math.abs(p.at(-2)),Math.abs(p.at(-1)));
 const minimumGap=Math.round(Math.min(4600-1000*f.B-maxShift,3400-1000*f.L-maxShift));
 assert.ok(minimumGap>=f.footprintClearance*1000);
 return {trial:name,dimensions:p,length:Math.round(f.L*1000),thickness:Math.round(f.thickness*1000),minimumGap,
  spacing:[r.topB,r.topL,r.bottomB,r.bottomL].map(b=>b.spacing*1000),
  distribution:dist.status,arrangement,fixed};
}
function traceRow(src,c,m,g,name){
 const r=c.supports.find(q=>q.node===g.nodeId);
 assert.ok(src.method===m&&src.comboId===c.comboId&&src.offset===c.offset&&src.node===r.node);
 for(const [i,k]of fields.entries())near(src.reaction[k],r[m][i]);
 const p=pressure(g,c,src.reaction);
 assert.equal(src.pressure.length,3);
 for(const [i,v]of [p.trialMinKPa,p.qMaxKPa,p.areaRatio].entries())near(src.pressure[i],v);
 assert.equal(src.result.length,items.length);
 for(const [i,v]of src.result.entries()){
  assert.ok(Number.isFinite(v.ratio)&&v.ratio>=0);
  if(items[i]==='distribution'&&['x3650','x3750'].includes(name))
   assert.ok(v.status==='NG'&&v.ratio>1&&v.complete===false);
  else assert.ok(v.status==='OK'&&v.ratio<=1+1e-10&&v.complete===true,
    name+' '+m+' '+items[i]+' '+src.node+' '+src.comboId);
 }
 return p;
}

function consume(packet,model,q,name){
 assert.ok(packet.trial==='R35'&&packet.name===name&&packet.sourceHash===sourceHash&&
  packet.designTransferAllowed===false&&packet.cases.length===1800);
 assert.deepEqual(packet.dimensions,configs[name]??envelopeTrials[name]);assert.deepEqual(packet.items,items);
 const m=design(model,name),fixtures=m.designDetails.foundations;
 const results=[],proof=[];
 let j=0;
 for(const method of methods){
  let min=Infinity,max=-Infinity,count=0,partial=0;
  const peaks=items.map(()=>0),notMet=items.map(()=>0);
  for(const c of q.values)for(const g of fixtures){
   const row=packet.cases[j++];
   const pressure=traceRow(row,c,method,g,name);
   if(pressure.partial)partial++;
   min=Math.min(pressure.trialMinKPa,min);max=Math.max(pressure.qMaxKPa,max);
   for(const [k,v]of row.result.entries()){
    peaks[k]=Math.max(peaks[k],v.ratio);
    if(!v.complete)notMet[k]++;
   }
   if(row.result.every(v=>v.complete))count++;
   proof.push([method,c.comboId,c.offset,g.nodeId,...row.result.map(v=>round(v.ratio))]);
  }
  results.push({method,partial,complete:count,notMet,trialMin:round(min),qMax:round(max),maxRatios:peaks.map(round)});
 }
 return {...geometry(model,name),results,digest:hash(proof)};
}

// Sensitivity on corner dimensions only. Rebuild the bars, including any
// jump in the count, instead of assuming a fixed centre-band population.
// Only nominal dimensions above undergo the ten strength/detail checks.
function dimensions(model,q,mm){
 const prototype=design(model,'centred').designDetails.foundations[0];
 let worstPressure=Infinity,worstSpacing=Infinity,worstDistribution=0,count=0;
 let lowest=null,closest=null,clearance=Infinity,overlap=0,notFull=0;
 const signs=[-1,1];
 for(const x of signs)for(const y of signs)for(const i of signs)for(const j of signs)for(const k of signs){
  const b=3775+mm*i,l=3178+mm*j,h=585+mm*k,dim=[b,l,h,10*x,10*y];
  const f={...prototype,B:b/1000,L:l/1000,thickness:h/1000,columnOffsetX:x*.01,columnOffsetY:y*.01};
  const grid=bars(model,f);
  clearance=Math.min(clearance,4600-b-20,3400-l-20);
  worstDistribution=Math.max(worstDistribution,grid.fraction);
  if(grid.minGapMm<0)overlap++;
  if(grid.marginMm<worstSpacing){
   worstSpacing=grid.marginMm;closest={dim,clearance:grid.minGapMm,counts:grid.counts,centre:grid.centre};
  }
  for(const c of q.values)for(const r of c.supports)for(const method of methods){
   const [rx,ry,rz,rmx,rmy]=r[method];
   const N=rz+2.4*9.80665*f.thickness*f.B*f.L*c.factors.D;
   const Mx=rmx-f.thickness*ry+f.columnOffsetY*rz,My=rmy+f.thickness*rx-f.columnOffsetX*rz;
   const p=(N-6*(Math.abs(My)/f.B+Math.abs(Mx)/f.L))/(f.B*f.L);
   if(p<=0)notFull++;
   if(p<worstPressure-1e-10){worstPressure=p;lowest={dim,at:[c.comboId,c.offset,r.node,method]};}
   count++;
  }
 }
 assert.equal(count,57600);
 return {mm,count,layouts:32,clearance,notFull,overlap,worstPressure:round(worstPressure),
  lowest,worstSpacing,closest,worstDistribution,approved:false};
}
function sensitivity(model,q){
 const narrow=dimensions(model,q,2),wide=dimensions(model,q,5);
 assert.ok(narrow.clearance===200&&!narrow.notFull&&!narrow.overlap&&narrow.worstSpacing>0&&
  wide.clearance<200&&wide.overlap>0&&wide.notFull>0);
 return [narrow,wide];
}


// Additional R35 tolerancing experiment, independent of the 3775 mm trial.
// The automatic layout puts n bars at the midpoints of n equal intervals
// in the column-centred band. Bound one unavoidable distance for each n.
function countBounds(model){
 const f=model.designDetails.foundations[0],bar=f.reinforcement.topL;
 const main=model.designDetails.reinforcement.find(a=>a.memberId===f.columnMemberId).bars;
 const low=3160,high=3175;
 const limit=1000*((bar.diameter+main[0].diameter)/2+
  minimumFlexuralBarClearSpacing(bar.diameter,f.aggregateMaxSize));
 const possible=[];
 for(let n=1;n<=100;n++){
  // If even one grid line stays too close to a bar at both extreme
  // lengths, its affine coordinate stays too close in between as well.
  const blocked=Array.from({length:n},(_,i)=>(i+.5)/n-.5).some(k=>main.some(p=>
   Math.max(Math.abs(low*k-1000*p.y),Math.abs(high*k-1000*p.y))<limit));
  if(!blocked)possible.push(n);
 }
 const large=possible.filter(k=>k>=14);
 assert.deepEqual(large,[22,24]);
 return {limitMm:round(limit),lengthMm:[low,high],admissibleCountsFrom14:large,
  minRatioLowerBound:round(1008/1012)};
}
function extension(f){
 // D13 bottom bars only. At c/db >= 2.5 the 300 mm minimum governs.
 const b=f.reinforcement.bottomB;
 const d=f.thickness-f.cover-b.diameter;
 let spare=Infinity;
 for(const axis of ['B','L']){
  const r=f.reinforcement['bottom'+axis],spacing=footingBarLayout(f,'bottom',axis).minimumSpacing;
  assert.ok(r.designation==='D13'&&r.diameter===.0127&&spacing/2>=2.5*r.diameter);
  const ld=Math.max(.30,.9*r.diameter*400*.8/(Math.sqrt(40)*2.5));
  const off=axis==='B'?f.columnOffsetX:f.columnOffsetY;
  const clear=(f[axis]-f.columnWidth-d)/2-f.cover-Math.abs(off);
  spare=Math.min(spare,clear-f.thickness-ld);
 }
 return spare*1000;
}
function qualification(model,q){
 const f=design(model,'nominal').designDetails.foundations[0];
 let regenerated=Infinity,fixed=Infinity,ratio=0,ratioFixed=0,layouts=0,minExtension=Infinity;
 let minQ=Infinity,at=null,actions=0,plan=Infinity;
 const centralCounts=new Set();
 for(let b=3760;b<=3770;b++)for(let l=3170;l<=3180;l++)for(const x of [-10,10])for(const y of [-10,10]){
  const trial={...f,B:b/1000,L:l/1000,columnOffsetX:x/1000,columnOffsetY:y/1000};
  plan=Math.min(plan,4600-b-20,3400-l-20);
  const grid=bars(model,trial),held=bars(model,trial,f);
  assert.ok(grid.positionOK&&held.positionOK);
  layouts++;
  centralCounts.add(grid.centre.join('/'));
  ratio=Math.max(ratio,grid.fraction);ratioFixed=Math.max(ratioFixed,held.fraction);
  regenerated=Math.min(regenerated,grid.marginMm);fixed=Math.min(fixed,held.marginMm);
  for(const h of [588,598]){
   const g={...trial,thickness:h/1000};
   minExtension=Math.min(minExtension,extension(g));
   if(![3760,3770].includes(b)||![3170,3180].includes(l))continue;
   for(const c of q.values)for(const s of c.supports)for(const method of methods){
    const [rx,ry,rz,mx,my]=s[method],N=rz+2.4*9.80665*g.B*g.L*g.thickness*c.factors.D;
    const tx=mx+rz*g.columnOffsetY-g.thickness*ry,ty=my-rz*g.columnOffsetX+g.thickness*rx;
    const trialQ=(N-6*(Math.abs(tx)/g.L+Math.abs(ty)/g.B))/(g.B*g.L);
    if(trialQ<minQ-1e-10){
     const p=pressure(g,c,Object.fromEntries(fields.map((field,z)=>[field,s[method][z]])));
     near(trialQ,p.trialMinKPa);
     minQ=trialQ;
     at={dimensions:[b,l,h,x,y],combo:c.comboId,offset:c.offset,node:s.node,method};
    }
    actions++;
   }
  }
 }
 assert.ok(actions===57600&&layouts===484&&plan===200&&minQ>0&&minExtension>0);
 return {bounds:countBounds(model),layouts,actions,minQ:round(minQ),at,plan,ratio,ratioFixed,
  regenerated,fixed,minExtensionMm:round(minExtension),centralCounts:[...centralCounts].sort()};
}

function inventory(){
 const n=names.length;
 return {version:variant?.version??(extended?'rc35-footing-tolerance-v1':'rc35-footing-options-v1'),trial:'R35',sourceHash,items,methods,
  records:n*3*100*6,checks:n*3*100*6*10,columns:6,cases:100,units:{length:'mm',pressure:'kPa'},
  status:'NOT_CHECKED',groundVerified:false,stabilityFactorsVerified:false,
  methodReviewRequired:true,designTransferAllowed:false,selected:false,
  fabricationApproved:false,sourceRowsReclassified:0};
}
function summarize(dir,model,q){
 const options=names.map(name=>consume(read(join(dir,name+'.json')),model,q,name));
 return {...inventory(),options,dimensions:screen(model,q)};
}

// CI without the large replay files. Regenerate all signed reactions,
// load shifts, pressure records, rebar geometry and one native governing
// reaction per method and option. The complete item replay is "check".
function verify(data,model,q,native=true){
 const {options,dimensions,...header}=data;
 assert.deepEqual(dimensions,screen(model,q));
 assert.deepEqual(header,inventory());
 assert.equal(options.length,names.length);
 for(const [i,name]of names.entries()){
  const {results,digest,...shape}=options[i];
  assert.deepEqual(shape,geometry(model,name));
  assert.match(digest,/^[a-f0-9]{64}$/);
  const m=design(model,name),fixtures=m.designDetails.foundations;
  assert.ok(shape.arrangement.positionOK===!['x3650','x3750'].includes(name));
  if(shape.fixed)assert.ok(shape.fixed.positionOK);
  assert.equal(results.length,3);
  for(const [k,method] of methods.entries()){
   const r=results[k],wide=['x3650','x3750'].includes(name);
   assert.equal(r.method,method);
   assert.equal(r.complete,wide?0:600);
   assert.equal(r.partial,name==='source'?8:0);
   assert.equal(r.maxRatios.length,items.length);
   assert.deepEqual(r.notMet,items.map(t=>wide&&t==='distribution'?600:0));
   let trialMin=Infinity,qMax=-Infinity,partial=0,critical=null;
   for(const c of q.values){
    const combo=m.loadCombinations.find(v=>v.id===c.comboId);
    assert.deepEqual(combo.factors,c.factors);
    const reactions=Object.fromEntries(c.supports.map(a=>[a.node,Object.fromEntries(fields.map((v,j)=>[v,a[method][j]]))]));
    for(const f of fixtures){
     const p=pressure(f,combo,reactions[f.nodeId]);
     if(p.partial)partial++;
     if(p.trialMinKPa<trialMin){
      trialMin=p.trialMinKPa;critical={f,set:{combo,reactions}};
     }
     qMax=Math.max(qMax,p.qMaxKPa);
    }
   }
   assert.equal(r.partial,partial);assert.equal(r.trialMin,round(trialMin));assert.equal(r.qMax,round(qMax));
   for(const [j,v]of r.maxRatios.entries()){
    assert.ok(Number.isFinite(v)&&v>=0&&((v>1)===(wide&&items[j]==='distribution')));
   }
   if(native){
    const row=check(m,critical.f,critical.set);
    for(const [j,v]of row.result.entries()){
     assert.equal(v.complete,!r.notMet[j]);
     assert.ok(v.ratio<=r.maxRatios[j]+1e-7);
     if(items[j]==='distribution')near(round(v.ratio),r.maxRatios[j]);
    }
   }
  }
 }
}

function negatives(data,model,q){
 verify(data,model,q,false);
 for(const mutate of [
  x=>{x.sourceHash='0'.repeat(64);},
  x=>{x.groundVerified=true;},
  x=>{x.selected=true;},
  x=>{x.options.pop();},
  x=>{x.dimensions=undefined;},
  x=>{x.options[0].results[0].partial++;},
  x=>{x.options[1].results[0].complete++;},
  x=>{x.options[2].arrangement.positionOK=!x.options[2].arrangement.positionOK;},
  x=>{x.options.at(-1).results[1].trialMin+=.001;},
  x=>{x.options.at(-1).fixed.marginMm++;},
  x=>{x.options.at(-1).results[2].notMet[0]++;},
  x=>{x.options.at(-1).results[0].maxRatios[1]=null;}
 ]){
  const r=structuredClone(data);
  mutate(r);assert.throws(()=>verify(r,model,q,false));
 }
}

const names=Object.keys(extended?envelopeTrials:configs);
const screen=variant?(m,q)=>variant.screen(m,q,{design,bars,extension,pressure,check,methods,fields,items,round,near})
 :extended?qualification:sensitivity;
const [mode,...args]=argv.slice(!variant&&extended?1:0);
const arity={run:2,compare:2,check:2,verify:1,test:1};
assert.ok(Object.hasOwn(arity,mode)&&args.length===arity[mode],
 'mode parameters (docs/elastic/RC35-support.md)');
if(mode==='run'){
 assert.ok(names.includes(args[0]));run(...args);
}
else{
 const model=studyFrame('R35'),q=supportActions('R35');
 if(mode==='verify')verify(read(args[0]),model,q);
 else if(mode==='test')negatives(read(args[0]),model,q);
 else{
  const data=summarize(args[0],model,q);
  verify(data,model,q);
  if(mode==='check')assert.deepEqual(data,read(args[1]));
  else save(args[1],data);
 }
}
console.log(variant?.version??'R35 footing options',mode,'OK');
}

if(import.meta.main)runFootingStudy(process.argv.slice(2));
