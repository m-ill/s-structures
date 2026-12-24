// Cross-check the S40 foundation alternatives without transferring results
// between the 3178 mm square and the 4240 mm rectangular footing.
import assert from 'node:assert/strict';
import {evaluateProvidedFooting} from '../../src/design/foundation/providedFooting.js';
import {stableHash} from '../../src/core/stableHash.js';

const nodes=['N000','N001','N002','N010','N011','N012'];
const checks=['anchorage','column-transfer','depth','distribution','flexure','one-way-shear',
 'overturning','punching','reinforcement','spacing'];
const coordinates=['-10,-10','-10,10','0,0','10,-10','10,10'];
const ids=list=>[...new Set(list)].sort();
const sorted=values=>[...values].sort();
const point=x=>[x.dxMm,x.dyMm].join();
const joint=(c,id,e)=>[c,id,e].join('/');

function verifyFootingRow(model,v,r,mode,set,stats){
 const f=model.designDetails.foundations.find(b=>b.nodeId===r.node);
 const all=evaluateProvidedFooting(model,f,set);
 assert.deepEqual(Object.keys(all).sort(),sorted([...checks,'ground-review','bearing','sliding','settlement']
   .map(id=>'foundation-'+id)));
 const key=name=>all['foundation-'+name];
 for(const id of checks){
  const row=key(id);
  assert.ok(row.status==='OK'&&!row.incomplete&&Number.isFinite(row.ratio)&&
    Math.abs(row.ratio-r.ratios[id])<=1e-11,id);
  if(row.methodReviewRequired)stats.methodReview[id]=(stats.methodReview[id]??0)+1;
  stats.compared++;
 }
 const overturn=key('overturning'),punch=key('punching');
 assert.ok(overturn.reason.includes('CODE_STABILITY_FACTORS_PENDING'));
 assert.ok(Math.abs(overturn.contact.qmin-r.qmin)<1e-8&&Math.abs(overturn.contact.qmax-r.qmax)<1e-8);
 for(const field of ['extensionRatio','shearRatio']){
  const ratio=punch[field];assert.ok(Number.isFinite(ratio)&&ratio>=0&&ratio<=1);
  if(ratio>(stats[field]?.ratio??-1)){
   stats[field]={ratio,mode,node:r.node,comboId:r.comboId,offset:r.offset,dxMm:v.dxMm,dyMm:v.dyMm};
  }
 }
 for(const id of ['bearing','ground-review','sliding','settlement']){
  const s=key(id).status;
  assert.ok(['NOT_CHECKED','N_A'].includes(s));
  const dst=stats.excluded[id]??={};dst[s]=(dst[s]??0)+1;
 }
}
function independentlyCheckPlan(model,proposal){
 const footings=proposal.foundations,plan=[];
 assert.deepEqual(footings.map(f=>f.nodeId).sort(),nodes);
 assert.deepEqual(model.designDetails.foundations.map(f=>[f.B,f.L,f.thickness]),
   nodes.map(()=>[3.178,3.178,.585]));
 for(const [i,f] of footings.entries()){
  assert.deepEqual([f.B,f.L,f.thickness,f.footprintClearance],[4.24,3.178,.585,.2]);
  const a=model.nodes.find(n=>n.id===f.nodeId);
  for(const b of footings.slice(i+1)){
   const t=model.nodes.find(n=>n.id===b.nodeId);
   // Each plate can translate independently within a 10 mm box.
   const gap=(p,L)=>Math.max(0,Math.max(a[p],t[p])-L/2-.01-(Math.min(a[p],t[p])+L/2+.01));
   const mm=1000*Math.hypot(gap('x',f.B),gap('y',f.L));
   assert.ok(Number.isFinite(mm)&&mm>=1000*f.footprintClearance-1e-7);
   plan.push({a:f.nodeId,b:b.nodeId,mm});
  }
 }
 assert.equal(plan.length,15);
 return plan;
}

export function alternativeCoverage(base,linearBase,option,{model,direct,linear,factored}){
 const replay={compared:0,methodReview:{},excluded:{}};
 const foundationList=option.proposal.foundations;
 assert.equal(option.optionHash,stableHash(foundationList));
 assert.deepEqual(base.widths.filter(b=>b.isInput).map(b=>b.sideMm),[3178]);
 const gaps=independentlyCheckPlan(model,option.proposal);
 const minGapMm=Math.min(...gaps.map(p=>p.mm));
 assert.ok(Math.abs(minGapMm-option.summary.gapAtOffsetMm)<1e-7);
 const hash=base.sourceHash;
 assert.equal(linearBase.sourceHash,hash);assert.equal(option.sourceHash,hash);
 for(const b of [base,linearBase,option]){
  assert.equal(b.designTransferAllowed,false);assert.equal(b.methodReviewRequired,true);
 }
 assert.equal(option.status,'REVIEW_REQUIRED');
 assert.equal(option.appliedToModel,false);assert.equal(option.soilApproved,false);
 assert.deepEqual(option.reasons,[]);
 assert.deepEqual(sorted(option.checks.map(point)),coordinates);
 const initial=b=>b.rows.filter(x=>x.purpose==='strength');
 const pairs=initial(base).map(v=>joint(v.comboId,v.entityId.slice('foundation:'.length),0)).sort();
 const combos=ids(initial(base).map(r=>r.comboId));
 assert.equal(combos.length,18);
 assert.deepEqual(pairs,sorted(combos.flatMap(c=>nodes.map(id=>joint(c,id,0)))));
 const shifted=combos.filter(c=>/^(MIN|MAX)-E[XY]-[PN]$/.test(c));
 assert.equal(shifted.length,8);
 const extra=sorted(shifted.flatMap(c=>nodes.flatMap(id=>[-.05,.05].map(e=>joint(c,id,e)))));
 const square={};
 for(const [name,b] of [['direct',base],['linear',linearBase]]){
  const rows=initial(b);
  assert.deepEqual(rows.map(r=>joint(r.comboId,r.entityId.replace(/^foundation:/,''),0)).sort(),pairs);
  for(const row of rows)assert.deepEqual(sorted(row.missing),['foundation-column-transfer',
   'foundation-overturning','foundation-plan-clearance','foundation-punching']);
  const issues=rows.filter(r=>r.contactLimit.perAxisMm<=10)
   .map(r=>({comboId:r.comboId,node:r.entityId.slice(11),limitMm:r.contactLimit.perAxisMm}));
  assert.equal(b.assembly.fullContactAtOffset,issues.length===0);
  assert.equal(b.assembly.qMinAtOffset>0,issues.length===0);
  square[name]={nominalMinKPa:b.summary.minPressure,limitMm:b.summary.contactLimitMm,
   offsetMinKPa:b.assembly.qMinAtOffset,issues};
 }
 const service=option.service;
 const asd=ids(service.map(r=>r.comboId));
 assert.equal(asd.length,52);
 assert.deepEqual(sorted(service.map(v=>joint(v.comboId,v.node,point(v)))),
  sorted(asd.flatMap(c=>nodes.flatMap(id=>coordinates.map(x=>joint(c,id,x))))));
 assert.ok(service.every(r=>r.partial===false&&r.qMinKPa>0&&r.qMaxKPa>=r.qMinKPa&&Number.isFinite(r.qMaxKPa)));
 const peaks={},matches=new Map(pairs.map(k=>[k,0]));
 let total=0,min=Infinity,max=-Infinity;
 for(const p of option.checks){
  const foundations=foundationList.map(f=>({...f,columnOffsetX:p.dxMm/1000,columnOffsetY:p.dyMm/1000}));
  const placed={...model,designDetails:{...model.designDetails,foundations}};
  assert.equal(p.checked,408);
  assert.deepEqual(Object.keys(p.records).sort(),['direct','directEccentric','linear','linearEccentric']);
  for(const [name,v] of Object.entries(p.records)){
   const isExtra=name.endsWith('Eccentric'),mode=name.replace('Eccentric','');
   assert.deepEqual(v.rows.map(r=>joint(r.comboId,r.node,r.offset)).sort(),isExtra?extra:pairs);
   assert.equal(v.checkedItemsWithinLimits,v.rows.length);assert.equal(v.computed,v.rows.length);
   for(const r of v.rows){
    assert.equal(r.mode,mode);
    assert.deepEqual(r.open,[]);assert.deepEqual(Object.keys(r.ratios).sort(),checks);
    assert.ok(r.qmin>0&&r.qmax>=r.qmin&&Number.isFinite(r.qmax));
    const combo=model.loadCombinations.find(c=>c.id===r.comboId);
    assert.equal(combo.type,'strength');
    const action=isExtra?factored.rows.find(c=>c.comboId===r.comboId&&c.offset===r.offset)[mode]:
      (mode==='direct'?direct:linear).responses.find(a=>a.id===r.comboId);
    const reactions=Object.fromEntries(action.reactions.map(a=>[a.node,a]));
    assert.deepEqual(Object.keys(reactions).sort(),nodes);
    verifyFootingRow(placed,p,r,mode,{combo,reactions},replay);
    min=Math.min(min,r.qmin);max=Math.max(max,r.qmax);total++;
    const key=joint(r.comboId,r.node,r.offset);
    if(!isExtra)matches.set(key,matches.get(key)+1);
    for(const [field,ratio] of Object.entries(r.ratios)){
     assert.ok(Number.isFinite(ratio)&&ratio>=0&&ratio<=1);
     if(!peaks[field]||ratio>peaks[field].ratio){
      peaks[field]={ratio,case:key,mode,dxMm:p.dxMm,dyMm:p.dyMm};
     }
    }
   }
  }
 }
 assert.equal(total,2040);assert.equal(matches.size,108);
 assert.ok([...matches.values()].every(n=>n===10));
 const {regenerationReview,extension}=option.risks;
 assert.equal(replay.compared,20400);
 return {sourceHash:hash,optionHash:option.optionHash,square,
  replay,plan:{pairs:gaps.length,minGapMm,minimumRequiredMm:200,positionMm:10,siteConfirmed:false},
  sensitivity:{regenerationReview,atTwoPointFiveMm:extension.atTwoPointFiveMm,atEndFiftyMm:extension.atEndFiftyMm},
  expanded:{strengthRows:total,serviceBasis:'linear',serviceRows:service.length,matchedCaseKeys:matches.size,
   strengthKeysHash:stableHash(pairs),checks:checks.length,peaks,strengthMinKPa:min,strengthMaxKPa:max},
  originalReclassified:0,designTransferAllowed:false,appliedToModel:false,soilApproved:false,methodReviewRequired:true};
}
