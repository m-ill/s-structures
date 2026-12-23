import assert from 'node:assert/strict';
import {baseRcFrame} from '../src/design/rc31/profile.js';
import {applyMemberDetails} from '../src/design/rc31/members.js';
import {applyJointDetails} from '../src/design/rc31/joints.js';
import {buildBarFabrication} from '../src/design/rc/barGeometry.js';
import {prepareThroughBarLinks} from '../src/design/rc/throughBarSchedule.js';
import {prepareDetailGeometry} from '../src/design/rc/preparedDetailGeometry.js';
import {evaluateProvidedAnchorage} from '../src/design/rc/providedAnchorage.js';
import {evaluateProvidedKdsConfinement} from '../src/design/rc/kdsConfinement.js';
import {evaluateProvidedKdsDetailing} from '../src/design/rc/kdsDetailing.js';
import {evaluateProvidedDeflection} from '../src/design/rc/kdsServiceability.js';
import {evaluateCrackWidthStation} from '../src/design/rc/providedCrackWidth.js';
import {createKdsSectionEvaluator,evaluateKdsSection} from '../src/design/rc/kdsStrength.js';

const config={columnWidth:.625,beamWidth:.26,beamDepthX:.84,beamDepthY:.7,fck:36,
  roofHead:.06,columnHoop:10,closureSeparation:.018,jointSpacing:.07};
function frame(diameter){
  const params={...config,mainX:diameter,sideX:diameter,sideY:diameter,mainY:13,allStraight:true};
  return applyJointDetails(applyMemberDetails(baseRcFrame(params),params),params);
}
const detail=(m,id)=>m.designDetails.reinforcement.find(r=>r.memberId===id);
const member=(m,id)=>m.members.find(r=>r.id===id);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,actual+' vs '+expected);
const good=frame(13),preliminary=frame(10);
assert.equal(good.members.length,39);
assert.equal(new Set(good.designDetails.reinforcement.map(r=>r.memberId)).size,39);
assert.throws(()=>applyMemberDetails(good),/FRESH_MEMBER_MODEL_REQUIRED/);
const badFrame=baseRcFrame(config);
assert.throws(()=>applyMemberDetails(badFrame,{roofEndExtension:-1}));
assert.equal(badFrame.designDetails.reinforcement?.length??0,0);

const column=detail(good,'C100'),beam=detail(good,'BX11');
assert.equal(column.bars.length,16);
near(column.bars[0].area,286.5e-6);
near(beam.bars[0].diameter,.0127);
const links=prepareThroughBarLinks(good);
assert.equal(links.groups.filter(g=>g.parts.length===3).length,6*16);
assert.equal(links.groups.filter(g=>g.parts.length===2).length,6*10);
const offset=structuredClone(good);
detail(offset,'C200').bars[0].z+=.001;
assert.equal(prepareThroughBarLinks(offset).ends.has('R-C100@1'),false);
const mismatched=structuredClone(good);
detail(mismatched,'C200').lapRequired=true;
assert.equal(prepareThroughBarLinks(mismatched).ends.has('R-C100@1'),false);

const mixed={...beam,startFabricationShape:'L90',startBendInsideRadius:.04,startHookTailLength:.16};
const shape=(d,b)=>buildBarFabrication(d,b,{length:4.6,H:.84});
assert.equal(shape(mixed,beam.bars[0]).ends.start.shape,'L90');
assert.equal(shape(mixed,beam.bars[5]).ends.start.shape,'straight');
assert.equal(shape({...mixed,barLayerGroups:undefined},beam.bars[5]).cutLength,null);
assert.equal(shape(mixed,{...beam.bars[5],z:0}).cutLength,null);

const t={x:1,side:'point',N:0,My:0,Mz:100,comboId:'ULS-G2'};
for(const [model,expected] of [[preliminary,'NG'],[good,'OK']]){
  const x=detail(model,'BX11'),m=member(model,'BX11');
  const ratio=evaluateProvidedKdsDetailing(model,m,[x],[t])['rc-reinforcement-ratio'];
  assert.equal(ratio.status,expected);
  // Restrict the expensive physical preparation to a complete vertical run,
  // one X beam, and the through joint spanning both Y beams.
  const part=structuredClone(model);
  const chosen=['C100','C200','C300','C101','C201','C301','BX11','BY100','BY101'];
  part.designDetails.reinforcement=part.designDetails.reinforcement.filter(d=>chosen.includes(d.memberId));
  part.designDetails.connections=part.designDetails.connections.filter(j=>j.nodeId==='N101');
  if(expected==='NG')for(const id of ['C100','C200','C300'])detail(part,id).barStockLength=10;
  const prepared=prepareDetailGeometry(part);
  for(const id of ['C100','C200','C300','BX11','BY100','BY101']){
    const owner=member(part,id),d=detail(part,id);
    const conf=evaluateProvidedKdsConfinement(part,owner,[d],[t],{preparedDetails:prepared})['rc-confinement'];
    assert.equal(conf.status,id.startsWith('C')?'OK':expected,id+' '+conf.reason);
    assert.equal(conf.specialFrame.methodReviewRequired,true);
    if(conf.status==='NG')assert.ok(conf.specialFrame.checks.some(c=>c.id==='beam-minimum-face-steel'&&c.status==='NG'));
    const a=evaluateProvidedAnchorage(part,owner,[d],prepared);
    assert.equal(a.status,id.startsWith('C')?expected:'OK',id+' '+a.reason);
    const stock=a.calculations.filter(c=>c.kind==='stock-length');
    assert.equal(stock.length,d.bars.length);
    if(id.startsWith('C')){
      near(stock[0].requiredMm,10495);
      if(expected==='NG')assert.equal(a.reason,'UNSPLICED_BAR_EXCEEDS_STOCK_LENGTH');
    }
    if(id.startsWith('BY'))assert.equal(stock[0].fragments,2);
    if(id==='C100'&&expected==='OK'){
      const missing={...d,barStockLength:undefined};
      const incomplete=evaluateProvidedKdsConfinement(part,owner,[missing],[t],{preparedDetails:prepared})['rc-confinement'];
      assert.equal(incomplete.specialFrame.status,'NOT_CHECKED');
      assert.equal(incomplete.incomplete,true);
    }
  }
}
const c=member(good,'C100');
const noProof=evaluateProvidedDeflection(good,c,[column],{combo:{id:'SLS-DL'}},{});
assert.equal(noProof.status,'NOT_CHECKED');
const crack=(d,demand)=>evaluateCrackWidthStation(good,c,d,
  {comboId:'D-ONLY',...demand},{B:625,H:625},{});
assert.equal(crack(column,{N:-100,My:1,Mz:1}).ratio,0);
const demand={N:-60,My:18,Mz:20};
const checked=crack(column,demand);
assert.ok(checked.ratio>0&&checked.ratio<1);
assert.ok(checked.meanSpacingUpper>=checked.spacingBounds.sparse);
assert.equal(checked.methodReviewRequired,true);
assert.equal(checked.designTransferAllowed,false);
assert.equal(crack({...column,serviceabilityMode:'instant-live-frame'},demand).status,'NOT_CHECKED');
assert.equal(crack({...column,crackTensileStrengthReference:''},demand).status,'NOT_CHECKED');

const cached=createKdsSectionEvaluator(),geometry={B:.625,H:.625},material={fc:36,fy:400,Es:200000};
for(const bars of [column.bars,column.bars.slice(0,-1),column.bars]){
  for(const load of [demand,{...demand,My:-20},{...demand,N:-350},demand])
    assert.deepEqual(cached(geometry,bars,material,load),evaluateKdsSection(geometry,bars,material,load));
}
console.log('PASS RC31 member details, physical through bars, stock, special frame checks, service envelopes and axial equilibrium');
