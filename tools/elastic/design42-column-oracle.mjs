// Fixed-action oracle. Never call the optimizer's layout/price/candidate
// generators to produce the expected answer. Run every section, including
// those bypassed by the production screens, using fresh calculation state.
// More trials: node tools/elastic/design42-column-oracle.mjs --random=100 --seed=42
import assert from 'node:assert/strict';
import {DESIGN_VERSION,evaluateSection,runDesign} from '../../src/design/engine/index.js';
import {columnPool} from '../../src/design/engine/columnPool.js';
import {cageKey,columnProbes,momentVeto,shearVeto} from '../../src/design/engine/columnActions.js';

const keys=['b','h','diameter','top','bottom','side','tie','spacing','cover'];
const layout=s=>Object.fromEntries(keys.map(k=>[k,s[k]]));
const cut=(p={})=>({comboId:'U1',x:.25,side:'point',N:-1200,Vy:75,Vz:35,T:0,My:0,Mz:0,...p});
const base={id:'C',kind:'column',b:500,h:550,length:3.9,fc:30,fy:400,fyt:400,cover:45,
  aggregate:20,tolerance:5,diameter:22,tie:10,top:4,bottom:4,side:2,spacing:150};
const checks={sets:0,candidates:0,eligible:0,changed:0,unresolved:0,detail:0,shear:0,pm:0,
  reserve:0,reused:0,interior:0};
const orderBy=(a,b)=>{
  for(const [i,v] of a.entries())if(Math.abs(v-b[i])>1e-10*Math.max(1,v,b[i]))return v-b[i];
  return 0;
};
const sorted=arr=>arr.slice().sort((a,b)=>a-b);

// The one case omitting both face lists has fixed b=500 mm, admitting
// paired counts 2 through 8. In reinforcement-only mode both dimensions are fixed.
function product(seed,column,locked){
  const ranges={};
  for(const k of keys){
    if(locked.includes(k))ranges[k]=[seed[k]];
    else if(column[k])ranges[k]=sorted(column[k]);
  }
  const counts=(ranges.top??ranges.bottom??[2,3,4,5,6,7,8]).filter(v=>!ranges.bottom||ranges.bottom.includes(v));
  ranges.top=ranges.bottom=counts;
  let all=[{}];
  for(const k of keys)all=all.flatMap(row=>(k==='bottom'?[row.top]:ranges[k]).map(v=>({...row,[k]:v})));
  return {ranges,all};
}

function verify(name,{spec={},cuts=[cut()],catalog={},locks=[],target=1,goal='steel',
  mode='both',columnStrain='conservative'}={}){
  const seed={...base,...spec};
  const column={...Object.fromEntries(keys.map(k=>[k,[seed[k]]])),...catalog};
  for(const k of ['top','bottom'])if(column[k]===null)delete column[k];
  const fixed=mode==='reinforcement'?[...locks,'b','h']:locks;
  const {ranges,all}=product(seed,column,fixed);
  const settings={mode,columnSearch:'perimeter',columnStrain,goal,target,maxTrials:2000};
  const schedule=[{...seed,comboIds:[...new Set(cuts.map(d=>d.comboId))],demands:cuts}];
  const request={version:DESIGN_VERSION,actionScope:'strength-cuts-mm-m-kN-MPa',
    settings,catalog:{column},members:[{id:seed.id,locks}],schedule};
  const initialColumnQualified=cuts.some(c=>-c.N>=seed.fc*seed.b*seed.h/10000);
  const origin={...seed,initialColumnQualified,material:'rc'};
  const score=({rebarKg:m,concreteM3:v})=>goal==='steel'?[m,v]:[v,m];

  function measure(s){
    const peaks=new Map(),violations=new Set();
    const r=evaluateSection(s,cuts,{columnStrain,initialColumnQualified,onForce:(ratio,at,id)=>{
      const prev=peaks.get(at.comboId);
      if(!prev||prev.ratio<ratio)peaks.set(at.comboId,{ratio,at:{...at,sourceCheck:id}});
      if(ratio>target)violations.add(id);
    }});
    assert.equal(r.stoppedEarly,undefined,name);
    assert.equal(r.forceRatio,peaks.size?Math.max(...Array.from(peaks.values(),v=>v.ratio)):null,name);
    const eligible=r.status==='OK'&&!r.incomplete&&!violations.size;
    const cost=score({rebarKg:r.steelKg,concreteM3:r.concreteM3});
    const failed=id=>violations.has(id)||r.problems.some(p=>p.id===id&&p.status==='NG');
    return {r,peaks,cost,s,eligible,failed};
  }
  const original=measure(origin);
  // Pair the NEW proposals only. An existing unequal layout is retained
  // if both original faces belonged to their own input lists before pairing.
  const inside=keys.every(k=>!column[k]||column[k].includes(seed[k]));
  let best=inside&&original.eligible?original:null;
  const canKeep=!!best;

  // Exercise production vetoes on ALL candidates, even those more
  // expensive than the first feasible one. A rejection needs evidence in
  // that same check, not just an unrelated NG somewhere on the member.
  const env={settings,context:{},price:score};
  const group={members:[0],catalog:ranges,symmetric:true};
  const stats={total:0,rejected:0,unavailable:0,details:{clearance:0,ties:0,bend:0,reinforcement:0}};
  const pool=columnPool(env,{specs:[origin]},group,stats);
  const byOrder=new Map(pool.map(c=>[c.order,c]));
  assert.equal(stats.total,all.length,name);
  assert.equal(byOrder.size,pool.length,name);
  assert.equal(pool.length+stats.rejected,all.length,name);
  const prepared=new WeakMap(),buckets=new Map(),retained=[];
  for(const [i,change] of all.entries()){
    const label=name+' #'+(i+1)+' '+JSON.stringify(change);
    const candidate={...origin,...change};
    if(keys.some(k=>k!=='spacing'&&candidate[k]!==seed[k]))delete candidate.centroidDepth;
    const result=measure(candidate);
    const {r,cost,failed,eligible}=result;
    checks.candidates++;
    if(eligible){
      checks.eligible++;
      if(!best||orderBy(cost,best.cost)<0)best=result;
    }else if(r.status==='OK')checks.reserve++;
    if(r.incomplete)checks.unresolved++;
    if(r.checks.some(c=>c.id.startsWith('rc-shear-')&&c.status==='NG'&&
      c.spacing>change.spacing-2*seed.tolerance&&c.spacing<change.spacing+2*seed.tolerance&&
      c.spacing!==change.spacing))checks.interior++;
    const item=byOrder.get(i+1);
    if(!item){
      assert.ok(['rc-spacing','rc-ties','rc-bend','rc-reinforcement-ratio'].some(failed),label);
      checks.detail++;
      continue;
    }
    assert.deepEqual(item.change,change,label);
    assert.deepEqual(item.cost,cost,label);
    retained.push({cost,order:i+1});
    const probes=columnProbes(env,[candidate],[0],schedule,prepared);
    if(shearVeto(probes,target)){
      assert.ok(failed('rc-shear-y')||failed('rc-shear-z'),label);
      checks.shear++;
    }
    const veto=momentVeto(probes,env);
    if(veto){
      assert.ok(failed('rc-section-strength')||failed('rc-axial-bound'),label);
      checks.pm++;
    }
    const key=cageKey(change);
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push({label,eligible,pm:veto||r.problems.some(p=>p.id==='rc-section-strength'&&p.status==='NG')});
  }
  for(const items of buckets.values())if(items.some(c=>c.pm)){
    for(const row of items)assert.ok(!row.eligible,row.label+' incorrectly discarded by a repeated cage');
  }
  retained.sort((a,b)=>orderBy(a.cost,b.cost)||a.order-b.order);
  assert.deepEqual(pool.map(c=>c.order),retained.map(c=>c.order),name);

  const actual=runDesign(request),row=actual.after.rows[0],review=actual.columnReview.items[0];
  const chosen=best??original,changed=chosen!==original;
  assert.deepEqual(actual.groups[0].catalog,ranges,name);
  assert.deepEqual(actual.groups[0].retainedUnequal,inside&&seed.top!==seed.bottom?[seed.id]:[],name);
  assert.equal(review.total,all.length,name);
  assert.equal(review.deferred,0,name);
  assert.equal(review.initialEligible,canKeep,name);
  assert.equal(review.changed,changed,name);
  assert.deepEqual(layout(row.spec),layout(chosen.s),name);
  assert.equal(row.spec.centroidDepth,chosen.s.centroidDepth,name);
  assert.deepEqual(row.bars,chosen.r.bars,name);
  assert.deepEqual(row.states,chosen.r.states,name);
  assert.equal(row.forceRatio,chosen.r.forceRatio,name);
  assert.deepEqual(row.checks.filter(c=>!['reserve','catalog'].includes(c.id)),chosen.r.checks,name);
  const expectedReserve=target===1?[]:[...chosen.peaks.values()].map(({ratio,at})=>
    ({demand:ratio,capacity:target,status:ratio>target?'NG':'OK',at}));
  assert.deepEqual(row.checks.filter(c=>c.id==='reserve').map(({demand,capacity,status,at})=>
    ({demand,capacity,status,at})),expectedReserve,name);
  assert.equal(row.status==='OK'&&!row.incomplete,!!best,name);
  assert.deepEqual(actual.changed,changed?[seed.id]:[],name);
  assert.equal(actual.after.summary.objective,chosen.cost[0],name);
  assert.equal(actual.designTransferAllowed,false,name);
  checks.sets++;
  checks.changed+=+changed;
  checks.reused+=review.repeatRejected;
  return row;
}

verify('paired faces and reversed cuts',{catalog:{b:[500,400],h:[550,450],diameter:[22,19],
  top:[5,3,4,2],bottom:[4,2,3],side:[2,1],spacing:[200,75,150]},target:.82,
  cuts:[cut({My:-120,Mz:115,Vy:120}),cut({side:'left',N:80,Mz:-40,Vy:45,Vz:-100})]});
verify('implicit faces from asymmetric seed',{spec:{bottom:3},mode:'reinforcement',
  catalog:{top:null,bottom:null,spacing:[100,150,175]},
  cuts:[cut({side:'left',N:-1300,Vz:160}),cut({side:'right',N:100,Vz:-120})]});
for(const bottom of [[3,4],[4]]){
  const incumbent=verify('unequal incumbent '+bottom,{spec:{bottom:3},catalog:{top:[4],bottom}});
  assert.equal(incumbent.spec.bottom,bottom[0]);
}
// The middle cut is neither an axial extreme nor the largest scaled
// moment. Only evaluating every original cut reveals its weak-axis demand.
const middle=verify('non-peak cut governs',{target:.85,catalog:{diameter:[19,22,25],spacing:[100,150,175]},
  cuts:[cut({N:0,Mz:55}),cut({N:-80,My:310,x:.4}),cut({N:-1300,Mz:365,x:.7})]});
assert.equal(middle.spec.diameter,25);
assert.equal(middle.checks.find(c=>c.id==='reserve').at.x,.4);
const measured=verify('locked face and surveyed centroid',{spec:{centroidDepth:85},
  mode:'reinforcement',locks:['top'],catalog:{b:[450,500],h:[500,550],top:[3,4],bottom:[5,4],
    spacing:[90,150,200]},cuts:[cut({N:-2000})]});
assert.equal(measured.spec.centroidDepth,85);
assert.equal(measured.spec.spacing,200);
const reset=verify('bend conflict and recentering',{spec:{centroidDepth:60},locks:['bottom'],
  catalog:{top:null,bottom:[3,4],tie:[13,10],spacing:[125,200]}});
assert.equal(reset.spec.centroidDepth,undefined);
const pitch=verify('interior pitch and reserve',{spec:{tie:13,spacing:115},target:.332,
  catalog:{spacing:[90,95,100,105,110,115,120,125,130,190]},cuts:[cut({Vy:150,Vz:60})]});
assert.equal(pitch.spec.spacing,95);
for(const columnStrain of ['combined','conservative'])verify('qualified '+columnStrain,{
  spec:{b:550,h:620,fc:35,fy:600,fyt:500,cover:50,diameter:25,side:3,tie:13,spacing:135},
  cuts:[cut({N:-800,My:60,Mz:115}),cut({comboId:'U2',N:-1700})],columnStrain,target:.93,
  catalog:{b:[550,600],h:[620,700],top:[4,5],bottom:null,side:[2,3],spacing:[135,175]}});
verify('excess moment and repeated pitches',{catalog:{b:[425,500],top:[3,4],bottom:[4,3],
  diameter:[19,22,25],spacing:[75,95,145,155]},cuts:[cut({Mz:900})]});
verify('short clear length and multiple legs',{spec:{legs:4,clearLength:2},
  catalog:{b:[450,500],h:[450,550],spacing:[110,150]}});
verify('aggregate tie and reinforcement limits',{spec:{aggregate:35,tolerance:10,cover:55},
  catalog:{b:[280,500],top:[2,5,7],bottom:null,spacing:[50,145,400],diameter:[16,35]}});
const corners=verify('four corner bars and larger ties',{spec:{b:350,h:350,diameter:35,
  top:2,bottom:2,side:0,tie:10},catalog:{side:[2,0,1],tie:[10,13],spacing:[90,150]},
  cuts:[cut({N:-1100,Vy:0,Vz:0})],target:.9});
assert.equal(corners.spec.tie,13);
assert.equal(corners.bars.length,4);
for(const [governs,demand] of [['rc-shear-y',cut({N:-1350,Mz:160})],
  ['rc-section-strength',cut({N:-1350,Mz:260})],['rc-axial-bound',cut({N:-1350,Vy:10,Mz:40})]]){
  const near=evaluateSection(base,[demand]).forceRatio;
  for(const target of [near,near-1e-11]){
    const row=verify('inclusive reserve '+target,{target,
      catalog:{spacing:[150,155],diameter:[22,25]},cuts:[demand]});
    const reserve=row.checks.find(c=>c.id==='reserve');
    if(target===near)assert.equal(reserve.at.sourceCheck,governs);
    // The larger main bars slightly reduce the available shear depth.
    const exhausted=target<near&&governs==='rc-shear-y';
    assert.equal(row.spec.diameter,target===near||exhausted?22:25);
    assert.equal(reserve.status,exhausted?'NG':'OK');
  }
}

const option=(key,fallback)=>Number(process.argv.slice(2).find(s=>s.startsWith('--'+key+'='))?.split('=')[1]??fallback);
const count=option('random',16),seed=option('seed',4217);
assert.ok(Number.isSafeInteger(count)&&count>=0&&Number.isSafeInteger(seed));
let state=seed>>>0;
const choose=a=>a[Math.floor(((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)*a.length)];
for(let i=0;i<count;i++){
  const tolerance=choose([0,4,8,12]),top=choose([3,4,5]);
  const spec={fc:choose([24,30,40]),fy:choose([400,500,600]),fyt:choose([400,500]),
    top,bottom:i%4===0?3:top,tolerance,cover:40+tolerance,aggregate:choose([20,25,32]),
    ...(i%3===1?{centroidDepth:choose([63,82,97])}:{})};
  const catalog={spacing:[200,115,150],top:[5,4,3],bottom:[4,3,5]};
  const alternatives=[['b',[500,420]],['h',[550,475]],['tie',[13,10]],['cover',[55,spec.cover]],
    ['diameter',[19,22]],['side',[1,2]]];
  for(let j=0;j<2;j++){
    const [k,values]=choose(alternatives);
    catalog[k]=values;
  }
  const locks=choose([[],['top'],['bottom'],['tie','h'],['spacing']]);
  const cuts=[cut({N:choose([-1600,-700,-380,90]),Vy:choose([-180,30,135,220]),Mz:choose([-160,50,300])}),
    cut({comboId:'U2',x:3.5,side:'right',N:choose([-2000,-650,0]),Vz:choose([-210,-90,50]),
      My:choose([-130,60,90]),Mz:choose([0,55]),T:i%9===8?50:0})];
  verify('random '+seed+'/'+i,{spec,cuts,locks,catalog,goal:choose(['concrete','steel']),
    mode:choose(['reinforcement','both']),target:choose([1,.95,.78,.55]),
    columnStrain:choose(['combined','conservative'])});
}
for(const [k,n] of Object.entries(checks))assert.ok(n>0,'unexercised '+k);
console.log('Column exhaustive fixed-cut oracle passed',JSON.stringify({seed,random:count,...checks}));
