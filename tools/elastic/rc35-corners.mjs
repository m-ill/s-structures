// R35 finite corner audit only. From the repository root, with fresh
// pre-existing CACHE and DIRECT directories, run the following modes:
//   run CACHE                     (all 32 corners, exact point reuse)
//   direct DIRECT c01 c02 c22     (native reference evaluations)
//   summary CACHE NEW_JSON DIRECT (raw replay plus native governing checks)
//   check CACHE JSON DIRECT       (complete comparison to the summary)
//   verify JSON                   (geometry, pressure and native governing rows)
//   test CACHE DIRECT              (reject stale, missing, and altered records)
// Only run installs the local resolver. No model write or design transfer.
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,writeFileSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const local=file=>import(pathToFileURL(resolve(file)).href);
const plans={};
for(const b of [3885,3895])for(const l of [3165,3175])for(const h of [580,590])
 for(const x of [-10,10])for(const y of [-10,10]){
  const id='c'+String(Object.keys(plans).length+1).padStart(2,'0');
  plans[id]=[b,l,h,x,y];
 }
const ids=Object.keys(plans);
const anchorIds=['c01','c02','c22'];
const order=['c02','c01','c22',...ids.filter(id=>!anchorIds.includes(id))];
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const round=x=>Math.round(x*1e7)/1e7;
const save=(file,data)=>writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

// Reuse only the engine's own exact section evaluator for the four footing
// cuts. The key is section dimensions, fc, fy, Es, axial force, ordered
// bar coordinates and actual/physical areas. Angular equations and convergence
// remain those of the unmodified application. No source files are rewritten.
export let evaluations=0;
let evaluator;
if(!import.meta.main&&new URL(import.meta.url).search==='?section'){
 const {createKdsSectionEvaluator}=await local('src/design/rc/kdsStrength.js');
 evaluator=createKdsSectionEvaluator();
}
export function evaluateKdsSection(section,bars,material,demand){
 assert.ok(section.kind==='footing'&&demand.N===0&&demand.My===0);
 evaluations++;
 return evaluator(section,bars,material,demand);
}
async function cachedModule(){
 const from=pathToFileURL(resolve('src/design/foundation/footingSectionReview.js')).href;
 const original=pathToFileURL(resolve('src/design/rc/kdsStrength.js')).href;
 const alias=new URL('?section',import.meta.url).href;
 registerHooks({resolve(specifier,context,next){
  const hit=next(specifier,context);
  return context.parentURL===from&&hit.url===original?{url:alias,shortCircuit:true}:hit;
 }});
 return import(alias);
}

async function replay(mode,dir,args){
 const reused=mode==='run'?await cachedModule():null;
 const {bandInputs}=await local('src/design/rc31/rc35Bands.js');
 const {runFootingStudy}=await local('tools/elastic/rc35-footings.mjs');
 const variant={version:variantVersion,plans,prepare:g=>bandInputs(g,'balance')};
 const todo=args.length?args:order;
 assert.ok(todo.every(id=>ids.includes(id))&&new Set(todo).size===todo.length);
 for(const id of todo){
  const file=join(dir,id+'.json');
  if(existsSync(file)){
   const packet=read(file);
   assert.equal(packet.name,id);assert.equal(packet.cases.length,1800);
   assert.deepEqual(packet.dimensions,plans[id]);
   const prior=read(join(dir,id+'.time.json'));
   assert.ok(prior.mode===mode&&prior.id===id&&prior.rawDigest===hash(packet.cases));
   continue;
  }
  const start=performance.now(),prior=reused?.evaluations;
  runFootingStudy(['run',id,file],variant);
  const elapsed=round((performance.now()-start)/1000);
  const packet=read(file),calls=reused?reused.evaluations-prior:0;
  if(reused)assert.equal(calls,4*1800);
  const bad=packet.cases.filter(c=>c.result.some(t=>!t.complete));
  const record={id,mode,elapsed,calls,rawDigest:hash(packet.cases),incomplete:bad.length};
  save(join(dir,id+'.time.json'),record);
  console.log(id,plans[id],elapsed,'s',calls,'reused-evaluator calls',bad.length,'incomplete',bad[0]??'');
 }
}

const fields=['rx','ry','rz','rmx','rmy','rmz'];
const methods=['first','direct','sway'];
const items=['anchorage','distribution','depth','spacing','column-transfer','punching',
 'flexure','one-way-shear','reinforcement','overturning'];
function anchorComparison(cached,direct){
 assert.deepEqual(cached.dimensions,direct.dimensions);
 assert.deepEqual(cached.items,direct.items);
 assert.equal(cached.sourceHash,direct.sourceHash);
 assert.equal(cached.designTransferAllowed,false);assert.equal(direct.designTransferAllowed,false);
 assert.equal(cached.cases.length,1800);assert.equal(direct.cases.length,1800);
 let maxError=0,changed=0,counts=0;
 const dominant=packet=>methods.map(method=>items.map((_,i)=>{
  let peak=-Infinity,at=null;
  for(const [n,c] of packet.cases.entries())if(c.method===method&&c.result[i].ratio>peak){
    peak=c.result[i].ratio;at=n;
  }
  return at;
 }));
 for(let n=0;n<1800;n++){
  const {result:a,...p}=cached.cases[n],{result:b,...q}=direct.cases[n];
  assert.deepEqual(p,q);assert.equal(a.length,10);assert.equal(b.length,10);
  for(const [j,v] of a.entries()){
   const w=b[j];assert.equal(v.status,w.status);assert.equal(v.complete,w.complete);
   if(v.ratio!==w.ratio)changed++;
   assert.equal(v.ratio===null,w.ratio===null);
   maxError=Math.max(maxError,Math.abs(v.ratio-w.ratio));counts++;
  }
 }
 const sameGoverning=JSON.stringify(dominant(cached))===JSON.stringify(dominant(direct));
 return {id:cached.name,counts,changed,maxError,sameGoverning,sameRawRows:hash(cached.cases)===hash(direct.cases)};
}
function compareAnchors(dir,anchors){
 const out=[];
 for(const pair of anchors){
  const [id,...raw]=pair.split('=');
  const a=read(join(dir,id+'.json')),b=read(raw.join('='));
  assert.equal(a.name,id);assert.deepEqual(a.dimensions,plans[id]);
  out.push(anchorComparison(a,b));
 }
 console.log(JSON.stringify(out));
 assert.ok(out.length>0&&out.every(r=>r.changed===0&&r.sameGoverning&&r.sameRawRows));
}

function pairedNegatives(dir,refs){
 const a=read(join(dir,'c01.json')),b=read(join(refs,'c01.json'));
 const validate=t=>{
  const paired=anchorComparison(a,t);
  assert.ok(paired.sameGoverning&&paired.sameRawRows&&!paired.changed);
 };
 validate(b);
 for(const mutate of [
  t=>{t.sourceHash='';},t=>{t.dimensions[2]++;},t=>{t.designTransferAllowed=true;},
  t=>{t.cases.pop();},t=>{t.cases[9].reaction.rz++;},t=>{t.cases[15].offset+=.05;},
  t=>{t.cases[0].result[0].complete=false;},t=>{t.cases[0].result[0].status='NG';},
  t=>{t.cases[2].result[5].ratio+=1e-10;},t=>{t.cases.at(-1).result[3].ratio=2;}
 ]){
  const altered=structuredClone(b);
  mutate(altered);assert.throws(()=>validate(altered));
 }
 console.log('R35 corner replay mutations rejected');
}

// External-side allocation is an extra minimum-steel sensitivity; the
// denominator is each side's own provided area. It is not a code approval.
function gridCheck(model,g,mesh,layout,minClear){
 const bars=model.designDetails.reinforcement.find(d=>d.memberId===g.columnMemberId&&d.start===0).bars;
 assert.equal(bars.length,16);
 const checks={columnGap:Infinity,columnMargin:Infinity,parallelGap:Infinity,parallelMargin:Infinity,
  edgeCover:Infinity,oppositeCover:Infinity,centerRatio:0,splitRatio:0,extension:Infinity};
 const basis=mesh.reinforcement;
 const expected={topB:22,topL:24,bottomB:32,bottomL:48};
 for(const face of ['top','bottom'])for(const axis of ['B','L']){
  const acrossY=axis==='B',width=acrossY?g.L:g.B,off=acrossY?g.columnOffsetY:g.columnOffsetX;
  const bar=basis[face+axis],r=bar.diameter/2,grid=layout(mesh,face,axis),p=grid.positions;
  assert.equal(grid.status,'OK');assert.equal(p.length,expected[face+axis]);
  const depth=g.cover+r+(acrossY?0:basis[face+'B'].diameter);
  const dz=face==='top'?0:g.thickness-depth-g.columnEmbedmentLength;
  assert.ok(dz>=0);
  const minimum=minClear(bar.diameter,g.aggregateMaxSize);
  const parallelGap=grid.minimumSpacing-bar.diameter;
  checks.parallelGap=Math.min(checks.parallelGap,1000*parallelGap);
  checks.parallelMargin=Math.min(checks.parallelMargin,1000*(parallelGap-minimum));
  checks.edgeCover=Math.min(checks.edgeCover,1000*(p[0]-r));
  checks.oppositeCover=Math.min(checks.oppositeCover,1000*(width-p.at(-1)-r));
  for(const u of p)for(const c of bars){
   const distance=Math.abs(u-width/2-off-(acrossY?c.z:c.y));
   const gap=face==='top'?distance-c.diameter/2-r:Math.hypot(Math.max(0,distance-c.diameter/2),dz)-r;
   checks.columnGap=Math.min(checks.columnGap,1000*gap);
   checks.columnMargin=Math.min(checks.columnMargin,1000*(gap-minimum));
  }
  if(face==='bottom'){
   assert.ok(bar.designation==='D13'&&grid.minimumSpacing>=5*bar.diameter);
   const d=g.thickness-g.cover-basis.bottomB.diameter;
   const offset=acrossY?g.columnOffsetX:g.columnOffsetY;
   const length=(g[axis]-g.columnWidth-d)/2-g.cover-Math.abs(offset);
   const ld=Math.max(.3,.9*bar.diameter*400*.8/(Math.sqrt(40)*2.5));
   checks.extension=Math.min(checks.extension,1000*(length-g.thickness-ld));
  }
  if(!acrossY){
   const left=(g.B-g.L)/2+off,right=g.B-g.L-left;
   const n=p.filter(u=>u<left-1e-10).length,m=p.filter(u=>u>g.B-right+1e-10).length;
   const center=p.length-n-m,fraction=2*g.L/(g.B+g.L);
   assert.deepEqual([n,center,m],face==='top'?[1,22,1]:[2,44,2]);
   const base=.002*g.B*g.thickness/bar.area;
   checks.centerRatio=Math.max(checks.centerRatio,fraction*p.length/center);
   checks.splitRatio=Math.max(checks.splitRatio,base*fraction/center,
    base*left/(g.B+g.L)/n,base*right/(g.B+g.L)/m);
  }
 }
 return Object.fromEntries(Object.entries(checks).map(([k,v])=>[k,round(v)]));
}
function trialModel(model,dim,api){
 const m=structuredClone(model),[b,l,h,x,y]=dim;
 const fixtures=m.designDetails.foundations;
 assert.equal(fixtures.length,6);
 for(const g of fixtures){
  Object.assign(g,{B:b/1000,L:l/1000,thickness:h/1000,columnOffsetX:x/1000,columnOffsetY:y/1000,
   barDistribution:'kds-centered-band'});
  api.bandInputs(g,'balance');
  assert.ok(g.cover===.09&&g.columnWidth===.675&&g.columnDepth===.675&&g.columnEmbedmentLength===.4);
 }
 assert.ok(api.validateModel(m).ok);
 m.loadCombinations.push(...api.studyCases(model,true).slice(34,76).map(c=>c.combo));
 return m;
}

async function summarize(dir,summaryPath,action,refs){
 const api={};
 for(const p of ['tools/elastic/rc35-support.mjs','src/design/rc31/rc35Bands.js',
  'src/design/rc31/rc35Models.js','src/core/model.js','src/design/foundation/footingBarLayout.js',
  'src/design/rc/kdsSpacing.js','src/design/foundation/providedFooting.js']){
  Object.assign(api,await local(p));
 }
 const model=api.studyFrame('R35'),sourceHash=api.RC35_FRAMES.R35;
 const q=api.supportActions('R35');
 const reference=trialModel(model,[3890,3170,585,0,0],api).designDetails.foundations;
 const data={version:variantVersion,trial:'R35',sourceHash,methods,items,status:'NOT_CHECKED',
  groundVerified:false,stabilityFactorsVerified:false,methodReviewRequired:true,
  designTransferAllowed:false,selected:false,fabricationApproved:false,
  external:{'ground-review':['NOT_CHECKED','INDEPENDENT_GROUND_REVIEW_EVIDENCE_REQUIRED'],
   bearing:['NOT_CHECKED','SERVICE_REACTION_REQUIRED'],
   sliding:['N_A','CHECK_REQUIRES_SERVICE_COMBINATION'],
   settlement:['N_A','CHECK_REQUIRES_SERVICE_COMBINATION']},
  scope:'32 dimension and position extremes only; regenerated detailing for strength; fixed mesh is geometry only',
  cases:100,nodes:6,corners:32,actions:57600,checks:576000,recordOrder:'method,combo/offset,node',
  nativeAnchors:anchorIds,anchorChecks:54000,anchorMethodPeaks:90,meshChecks:384,geometryIssues:[],
  units:{dimensions:'mm',geometry:'mm',pressure:'kPa'},
  meshFields:['columnGap','columnMargin','parallelGap','parallelMargin','edgeCover',
   'oppositeCover','extension','centerRatio','splitRatio'],
  splitRatioBasis:'both faces minimum by gross strip width; sensitivity only',bad:[],results:[]};
 assert.equal(q.values.length,100);
 const old=action==='verify'?read(summaryPath):null;
 if(!old)assert.notEqual(realpathSync(dir),realpathSync(refs),'distinct replay directories required');
 const near=(p,v)=>assert.ok(Number.isFinite(p)&&Number.isFinite(v)&&Math.abs(p-v)<1e-7);
 const expected={regenerated:[],fixed:[]};
 let directRows=0;
 const casesByNumber=new Map();
 for(const [idx,id] of ids.entries()){
  const dim=plans[id],m=trialModel(model,dim,api),gs=m.designDetails.foundations;
  const packet=old?null:read(join(dir,id+'.json'));
  if(packet){
   assert.ok(packet.trial==='R35'&&packet.name===id&&packet.sourceHash===sourceHash);
   assert.deepEqual(packet.dimensions,dim);assert.deepEqual(packet.items,items);
   assert.equal(packet.designTransferAllowed,false);assert.equal(packet.cases.length,1800);
   if(anchorIds.includes(id)){
    const native=read(join(refs,id+'.json'));
    assert.equal(native.name,id);
    const paired=anchorComparison(packet,native);
    assert.ok(paired.sameRawRows&&paired.sameGoverning&&paired.counts===18000&&paired.maxError===0);
   }
  }
  const row={id,dimensions:dim,planClearance:Math.min(4600-dim[0]-20,3400-dim[1]-20),
   minQ:Infinity,maxQ:-Infinity,minRecord:null,maxRecord:null,
   peak:items.map(()=>-Infinity),at:items.map(()=>null),notMet:items.map(()=>0)};
  for(const key of Object.keys(expected)){
   const grids=gs.map((g,i)=>gridCheck(m,g,key==='fixed'?reference[i]:g,
    api.footingBarLayout,api.minimumFlexuralBarClearSpacing));
   for(const g of grids)assert.deepEqual(g,grids[0]);
   const a=grids[0];
   expected[key].push(a);
   if(a.columnMargin<0||a.parallelMargin<0||a.edgeCover<90||a.oppositeCover<90||
      a.centerRatio>1||a.extension<0||row.planClearance<200)data.geometryIssues.push([id,key,a]);
   row[key]=data.meshFields.map(k=>a[k]);
  }
  if(old){
   const r=old.results[idx];
   assert.ok(r.peak.length===10&&r.peak.every(v=>Number.isFinite(v)&&v>=0&&v<=1+1e-10));
   assert.ok(r.at.length===10&&r.at.every(i=>Number.isInteger(i)&&i>=0&&i<1800));
   assert.match(r.digest,/^[a-f0-9]{64}$/);
   row.peak=r.peak;row.at=r.at;
  }
  const records=[],proof=[];
  // Resolve near-ties before storing the row number. Local recomputations
  // compare unrounded values. Portable proof digests use rounded ratios.
  for(const method of methods)for(const c of q.values){
   const combo=m.loadCombinations.find(t=>t.id===c.comboId);
   assert.deepEqual(combo.factors,c.factors);
   const reactions=Object.fromEntries(c.supports.map(s=>[s.node,
    Object.fromEntries(fields.map((key,k)=>[key,s[method][k]]))]));
   for(const g of gs){
    const n=records.length,r=reactions[g.nodeId],h=g.thickness;
    const N=r.rz+2.4*9.80665*h*g.B*g.L*c.factors.D;
    const mx=r.rmx-h*r.ry+g.columnOffsetY*r.rz,my=r.rmy+h*r.rx-g.columnOffsetX*r.rz;
    const e=6*(Math.abs(mx)/g.L+Math.abs(my)/g.B),a=(N-e)/(g.B*g.L),b=(N+e)/(g.B*g.L);
    if(a<row.minQ-1e-10){row.minQ=a;row.minRecord=n;}
    if(b>row.maxQ+1e-10){row.maxQ=b;row.maxRecord=n;}
    assert.ok(a>0&&Number.isFinite(b));
    const desc=[method,c.comboId,c.offset,g.nodeId];
    records.push({desc,g,set:{combo,reactions}});
    if(idx===0)casesByNumber.set(n,desc);
    if(!packet)continue;
    const raw=packet.cases[n];
    assert.deepEqual([raw.method,raw.comboId,raw.offset,raw.node],desc);
    assert.deepEqual(raw.reaction,r);near(a,raw.pressure[0]);near(b,raw.pressure[1]);near(raw.pressure[2],1);
    assert.equal(raw.result.length,10);
    proof.push([desc,...raw.result.map(u=>[u.status,u.complete,u.ratio===null?null:round(u.ratio)])]);
    for(const [k,out] of raw.result.entries()){
     const good=out.complete&&out.status==='OK'&&Number.isFinite(out.ratio)&&out.ratio>=0&&out.ratio<=1+1e-10;
     if(!good){row.notMet[k]++;data.bad.push([id,n,desc,items[k],out]);}
     if(Number.isFinite(out.ratio)&&round(out.ratio)>round(row.peak[k])){row.peak[k]=out.ratio;row.at[k]=n;}
    }
   }
  }
  assert.equal(records.length,1800);
  row.peak=row.peak.map(round);row.minQ=round(row.minQ);row.maxQ=round(row.maxQ);
  row.digest=packet?hash(proof):old.results[idx].digest;
  for(const n of new Set([...row.at,row.minRecord,row.maxRecord])){
    const {g,set}=records[n],native=api.evaluateProvidedFooting(m,g,set);
    assert.equal(set.combo.type,'strength');
    for(const [key,state] of Object.entries(data.external)){
     const gnd=native['foundation-'+key];
     assert.deepEqual([gnd.status,gnd.reason],state);assert.equal(gnd.ratio,null);
    }
    const over=native['foundation-overturning'];
    assert.equal(over.reason,'COMPRESSION_RESULTANT_POSITION_ONLY; CODE_STABILITY_FACTORS_PENDING');
    if(n===row.minRecord)near(row.minQ,over.contact.qmin);
    if(n===row.maxRecord)near(row.maxQ,over.contact.qmax);
    for(const [k,item] of items.entries()){
     const out=native['foundation-'+item];
     if(packet){
      const other=packet.cases[n].result[k];
      assert.equal(out.status,other.status);assert.equal(out.ratio,other.ratio);
     }
     if(n===row.at[k])near(out.ratio,row.peak[k]);
     if(!row.notMet[k])assert.ok(out.status==='OK'&&!out.incomplete&&!out.incompleteReasons?.length&&Number.isFinite(out.ratio)&&out.ratio<=row.peak[k]+1e-7);
    }
    directRows++;
  }
  data.results.push(row);
 }
 const rows=data.results;
 data.geometry={};
 for(const [key,grids] of Object.entries(expected)){
  data.geometry[key]=Object.fromEntries(Object.keys(grids[0]).map(k=>[k,
   (k.endsWith('Ratio')?Math.max:Math.min)(...grids.map(g=>g[k]))]));
 }
 const min=rows.reduce((a,b)=>a.minQ<=b.minQ?a:b);
 const max=rows.reduce((a,b)=>a.maxQ>=b.maxQ?a:b);
 data.totals={notMet:data.bad.length,minQ:[min.minQ,min.id,min.minRecord],
  maxQ:[max.maxQ,max.id,max.maxRecord],minimumPlanClearance:Math.min(...rows.map(r=>r.planClearance)),
  peak:items.map((_,k)=>{
   const r=rows.reduce((a,b)=>a.peak[k]>=b.peak[k]?a:b);
   return [r.peak[k],r.id,r.at[k]];
  }),directRows};
 data.controls=Object.fromEntries([data.totals.minQ,data.totals.maxQ,...data.totals.peak]
  .map(([,,n])=>[n,casesByNumber.get(n)]));
 if(action==='check'||action==='verify')assert.deepEqual(data,old??read(summaryPath));
 else{
  if(!data.bad.length)assert.ok(Buffer.byteLength(JSON.stringify(data)+'\n')<25000,'summary size');
  save(summaryPath,data);
 }
 console.log(JSON.stringify({totals:data.totals,geometry:data.geometry,firstIssue:data.bad[0]}));
}
const variantVersion='rc35-balance-corners-v1';
if(import.meta.main){
 const [mode,dir,...args]=process.argv.slice(2);
 assert.ok(dir,'expected mode and path');
 if(mode==='run'||mode==='direct')await replay(mode,dir,args);
 else if(mode==='pairs')compareAnchors(dir,args);
 else if(mode==='test'&&args.length===1)pairedNegatives(dir,args[0]);
 else if(mode==='verify'&&!args.length)await summarize(null,dir,mode);
 else if(['summary','check'].includes(mode)&&args.length===2)await summarize(dir,args[0],mode,args[1]);
 else throw new Error('Expected run, direct, pairs, test, summary, check or verify and corresponding paths');
}
