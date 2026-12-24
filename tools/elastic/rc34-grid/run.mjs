// From repository root with Node 24. Only uses locally generated public S40 inputs.
// node --single-threaded tools/elastic/rc34-grid/run.mjs FIT OFF OUT [--base-only] [--reference DETAIL]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {C675,dimensions675,connectTrial,product,layoutModule,proposal675,complete} from './study.mjs';
const [fit,off,out,...args]=process.argv.slice(2);
const c675=args[0]==='--c675';
if(c675)args.shift();
const corners=c675&&args[0]==='--corners';
if(corners)args.shift();
const baseOnly=!c675&&args[0]==='--base-only';
if(baseOnly)args.shift();
const ref=!c675&&args.length===2&&args[0]==='--reference'?args[1]:null;
assert(fit&&off&&out&&(!args.length||ref)&&!fs.existsSync(out),
       'FIT OFF NEW_DIRECTORY [--base-only] [--reference DETAIL] | --c675 [--corners]');
if(!baseOnly)connectTrial();
const app=p=>import(product(p));
const {stableHash}=await app('core/stableHash');
const {frameHash}=await app('design/rc31/analysis');
const {validateModel}=await app('core/model');
const {requireEccentricReactions}=await app('design/rc31/rc34BaseOption');
const {rebarCatalogProduct}=await app('materials/rebarProductCatalog');
const {evaluateProvidedFooting,footingContact}=await app('design/foundation/providedFooting');
const {footingBarLayout}=await import(layoutModule);
const {resolveFootingLoadLedger}=await app('design/foundation/footingLoadLedger');
const {groundReviewScope}=await app('design/foundation/groundReview');
const dirs={fit,off,ref};
const files={};
function read(folder,key){
 const file=fs.readFileSync(join(dirs[folder],key+'.json'));
 files[folder+'/'+key]=createHash('sha256').update(file).digest('hex');
 return JSON.parse(file);
}
const sourceHash=c675?C675:'8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358';
const book=read('fit','test-book'),model=book.pages[0].model;
const direct=read('fit','direct'),linear=read('fit','linear'),raw=read('fit','physical'),offsets=read('off','offsets');
assert(book.fixtureVersion==='rc34-column-study-v1'&&book.pages.length===1&&validateModel(model).ok);
assert.equal(frameHash(model),sourceHash);
for(const r of [direct,linear,offsets]){
 assert.equal(r.sourceHash,sourceHash);assert.equal(r.designTransferAllowed,false);
}
requireEccentricReactions(model,offsets.rows);
const initial=model.designDetails.foundations;
const index=(rows,k)=>{
 const m=new Map(rows.map(r=>[r[k],r]));assert.equal(m.size,rows.length);return m;
};
const combos=index(model.loadCombinations,'id');
const nodes=index(model.nodes,'id'),members=index(model.members,'id');
assert.equal(index(initial,'nodeId').size,6);
const axes=['rx','ry','rz','rmx','rmy','rmz'];
let error=0;
const trials=[];
function add(method,combo,t,run,physical){
 const set={combo,reactions:Object.fromEntries(index(run.reactions,'node'))};
 assert.equal(run.reactions.length,6);
 if(physical)assert(physical.method==='direct'&&physical.combo.id===combo.id);
 for(const f of initial){
  const n=f.nodeId,r=set.reactions[n];
  assert(r&&axes.every(k=>Number.isFinite(r[k])));
  if(!physical)continue;
  const col=members.get(f.columnMemberId),p=nodes.get(n),q=nodes.get(col.n2);
  assert(col.n1===n&&p.support==='fixed'&&p.x===q.x&&p.y===q.y&&p.z<q.z&&col.localAxis.roll===0);
  const loads=model.loads.filter(v=>v.node===n);
  assert(loads.length===1&&loads[0].case==='D'&&loads[0].dir==='-z');
  const bar=physical.memberResults[col.id].end;
  const expect=[bar[1],bar[2],bar[0]+loads[0].P*combo.factors.D,bar[4],bar[5],bar[3]];
  axes.forEach((key,i)=>{
   assert.equal(r[key],physical.reactions[n][key]);
   error=Math.max(error,Math.abs(r[key]-expect[i]));
  });
 }
 if(combo.type==='strength')trials.push({method,id:combo.id,t,set});
}
for(const [method,run] of [['direct',direct],['linear',linear]]){
 const by=index(run.responses,'id');
 assert(by.size===21&&by.size===combos.size);
 for(const [id,c] of combos){
  const r=by.get(id);
  assert(r.mesh.converged&&r.profileHash===direct.responses[0].profileHash);
  add(method,c,0,r,method==='direct'?raw[id]:null);
 }
}
for(const r of offsets.rows){
 const entry=read('off',r.comboId+'-'+r.sourceHash);
 assert(entry.comboId===r.comboId&&entry.sourceHash===r.sourceHash&&entry.designTransferAllowed===false);
 for(const kind of ['direct','linear'])add(kind+'Eccentric',combos.get(r.comboId),r.offset,r[kind],
   kind==='direct'?entry.physical:null);
}
assert(trials.length===68&&error<1e-7);
const cases=c675?(corners?dimensions675:{d00:dimensions675.d00}):baseOnly?{base:[4240,3178,585]}:
 {base:[4240,3178,585],d00:[4244,3176,583],dnn:[4242,3174,583],dnp:[4242,3178,583],dpn:[4246,3174,583],dpp:[4246,3178,583]};
const positions=[[0,0],[-10,-10],[-10,10],[10,-10],[10,10]];
const checks=['anchorage','distribution','depth','spacing','column-transfer','punching','flexure','one-way-shear','reinforcement','overturning'];
const baseHash=c675?null:'eb0e05a4ed9e8167789289c35126eb77fcb6f0c71b7393acca255e00d977ccca';
function variant(g,name){
 if(c675)return proposal675(g,name);
 const [x,y,h]=cases[name];
 const f=structuredClone(g);
 f.B=x/1000;f.L=y/1000;f.thickness=h/1000;
 f.barDistribution='kds-centered-band';
 f.reinforcement.bottomL.spacing=.115;
 const t=rebarCatalogProduct({diameter:name==='base'?19:16});
 f.reinforcement.topL={diameter:t.diameterMm/1000,area:t.areaMm2/1e6,designation:t.designation,
   unitMassKgPerM:t.unitMassKgPerM,areaBasis:'specified-nominal',spacing:.225};
 if(name!=='base'){f.experimentalTopBCentre=true;f.reinforcement.topB.spacing=.136;}
 return f;
}
if(!c675)assert.equal(stableHash(initial.map(f=>variant(f,'base'))),baseHash);
const scopes=new Set();
if(ref){
 const old=read('ref','detail-book').pages[0].model;
 const {digest,...r}=read('ref','detail-review');
 assert.equal(stableHash(r),digest);assert.equal(frameHash(old),r.sourceHash);
 assert.notEqual(r.sourceHash,sourceHash);
 assert.deepEqual(old.designDetails.foundations,initial);
 assert.equal(stableHash(r.option.proposal.foundations),baseHash);
 assert.equal(r.option.optionHash,baseHash);
 assert(r.option.soilApproved===false&&r.option.appliedToModel===false);
 for(const row of r.direct.footingReview.rows)if(row.purpose==='service')scopes.add(row.scopeHash);
 assert.equal(scopes.size,18);
}
function scopeList(bases,square=false){
 const list=[];
 for(const c of combos.values())if(c.type==='service')for(const f of bases){
  const set=raw[c.id],node=f.nodeId;
  const ledger=resolveFootingLoadLedger(model,f,set.reactions[node],c);
  assert(ledger.ok);
  const contact=footingContact({B:f.B,L:f.L,N:ledger.totalN,Mx:ledger.totalMx,My:ledger.totalMy});
  assert(contact.ok);
  const scope=groundReviewScope(f,model.designDetails.ground[0],set,{loadLedger:ledger,contact});
  assert(!scopes.has(scope));scopes.add(scope);
  if(square)assert.equal(direct.footingReview.rows.find(r=>r.entityId==='foundation:'+node&&r.comboId===c.id).scopeHash,scope);
  list.push({node,caseId:c.id,scope,N:ledger.totalN,pressureMin:contact.qmin,pressureMax:contact.qmax});
 }
 assert(list.length===18);return list;
}
const metadata={version:1,sourceHash,baseHash,files,cases,checks,positions,physicalError:error,reactionHash:stableHash(trials),
 square:scopeList(initial,true),methodReviewRequired:true,designTransferAllowed:false,soilApproved:false};
fs.mkdirSync(out);
const save=(name,data)=>fs.writeFileSync(join(out,name+'.json'),JSON.stringify({...data,digest:stableHash(data)})+'\n',{flag:'wx'});
save('inputs',metadata);
for(const name of Object.keys(cases)){
 const bases=initial.map(g=>variant(g,name));
 const optionHash=stableHash(bases);
 const rows=[],mats=[];
 const scopes=scopeList(bases);
 for(const [dx,dy] of positions){
  const fs=bases.map(f=>({...f,columnOffsetX:dx/1000,columnOffsetY:dy/1000}));
  const sample=fs[0],layout={};
  for(const face of ['top','bottom'])for(const axis of ['B','L']){
   const g=footingBarLayout(sample,face,axis);assert.equal(g.status,'OK');
   layout[face+axis]=g.positions.map(v=>1000*v);
  }
  if(c675)assert(Math.abs(layout.topL[3]-layout.topL[2]-136)<1e-8);
  if(name!=='base')assert(Math.abs(layout.topB[0]+layout.topB.at(-1)-1000*sample.L)<1e-8);
  mats.push({dx,dy,layout});
  const variantModel={...model,designDetails:{...model.designDetails,foundations:fs}};
  for(const {method,id,t,set} of trials)for(const f of fs){
   const q=evaluateProvidedFooting(variantModel,f,set);
   const ratios=checks.map(n=>{
    const check=q['foundation-'+n];
    return complete(check,[name,id,method,f.nodeId,dx,dy,n].join(' '));
   });
   const {qmin,qmax}=q['foundation-overturning'].contact;
   const p=q['foundation-punching'];
   const {V,Mx,My}=p.transfer.actions;
   assert(qmin>0&&p.methodReviewRequired&&p.transfer.independentMethodReview==='pending');
   const shear=[V,Mx,My,p.demand,p.capacity,p.shearRatio,p.extensionRatio,p.input.rho];
   assert(shear.every(Number.isFinite));
   rows.push({key:[method,id,t,f.nodeId,dx,dy],qmin,qmax,ratios,shear});
  }
  console.error(name,rows.length,'/ 2040');
 }
 assert(rows.length===2040&&new Set(rows.map(r=>r.key.join())).size===2040&&frameHash(model)===sourceHash);
 save(name,{name,sourceHash,optionHash,reactionHash:metadata.reactionHash,bases,mats,rows,scopes,
            methodReviewRequired:true,designTransferAllowed:false,soilApproved:false,selected:false});
}
const {writeBearing}=await import('./bearing.mjs');
await writeBearing(fit,off,out);
