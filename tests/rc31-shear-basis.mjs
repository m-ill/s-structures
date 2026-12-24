import assert from 'node:assert/strict';
import {kdsMemberShear} from '../src/design/rc/kdsShear.js';
import {createModel} from '../src/core/model.js';
import {stagePracticalDesignInput} from '../src/modeling/practicalDesignInputs.js';
import {evaluatePracticalDesign} from '../src/design/evaluation/practicalEvaluation.js';

const input={fck:25,fy:400,bw:300,h:600,d:500,Ag:180000,Av:253.4,s:175,N:0,V:250};
const calc=fields=>kdsMemberShear({...input,...fields});
const row=calc(),diag=row.spacingBasisDiagnostic;
assert.equal(row.status,'NG');
assert.equal(row.reason,'SHEAR_REINFORCEMENT_SPACING_EXCEEDED');
assert.equal(row.designTransferAllowed,false);
assert.ok(Math.abs(row.capacity-310.95)<1e-10);
assert.equal(row.maxSpacing,125);
assert.equal(diag.governingBasis,'capped-provided-vs');
assert.equal(diag.requiredLimitIsReferenceOnly,true);
assert.deepEqual(diag.units,{force:'kN',length:'mm'});
assert.equal(diag.thresholdVs,250);
assert.equal(diag.providedVs,289.6);
assert.equal(diag.cappedProvidedVs,row.Vs);
assert.equal(diag.requiredVs,250/.75-125);
assert.equal(diag.spacing,175);
assert.equal(diag.providedLimit,125);
assert.equal(diag.requiredLimit,250);
assert.equal(diag.withinProvidedLimit,false);
assert.equal(diag.withinRequiredLimit,true);
assert.equal(diag.spacingOutcomeDiffers,true);

// The required-strength comparison never supplies acceptable repair spacings.
const grid=Array.from({length:20},(_,i)=>(i+1)*25);
assert.deepEqual(grid.filter((s,i)=>row.spacingRepair.feasibleSpacingMask&(1<<i)),[25,50,75,100,125,225]);
assert.equal(calc({s:125}).status,'OK');
assert.equal(calc({s:125}).spacingBasisDiagnostic.spacingOutcomeDiffers,false);
assert.equal(calc({s:225}).spacingBasisDiagnostic,undefined);
assert.equal(calc({s:225}).status,'OK');

// Equality does not halve the limit. Check the opposite discrepancy, too.
assert.equal(calc({Av:218.75}).spacingBasisDiagnostic,undefined);
assert.equal(calc({Av:218.75}).maxSpacing,250);
assert.equal(calc({Av:218.751}).spacingBasisDiagnostic.providedLimit,125);
assert.equal(calc({V:281.25}).spacingBasisDiagnostic.requiredLimit,250);
assert.equal(calc({V:281.251}).spacingBasisDiagnostic,undefined);
const reverse=calc({s:225,V:300});
assert.equal(reverse.status,'NG');
assert.ok(reverse.ratio>1);
assert.equal(reverse.spacingBasisDiagnostic.requiredLimit,125);
assert.equal(reverse.spacingBasisDiagnostic.providedLimit,250);
assert.equal(reverse.spacingBasisDiagnostic.spacingOutcomeDiffers,true);

const capped=calc({s:25});
assert.equal(capped.spacingBasisDiagnostic.providedVs,capped.VsProvided);
assert.equal(capped.spacingBasisDiagnostic.cappedProvidedVs,capped.VsUpperBound);
assert.ok(capped.VsProvided>capped.VsUpperBound);
const unloaded=calc({V:0});
assert.equal(unloaded.status,'OK');
assert.equal(unloaded.spacingBasisDiagnostic.spacingCheckApplied,false);
assert.equal(unloaded.spacingBasisDiagnostic.spacingOutcomeDiffers,false);
assert.equal(calc({s:0}).spacingBasisDiagnostic,undefined);

// Full practical checks retain the governing station, original basis and reason.
const model=createModel();
model.nodes=[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'B',x:3,y:0,z:0}];
model.members=[{id:'AB',n1:'A',n2:'B',type:'frame',matId:'concrete',secId:'rc3060'}];
model.loadCombinations=[{id:'C',type:'strength',factors:{}}];
stagePracticalDesignInput(model,{
 type:'reinforcement-record',id:'R',name:'spacing diagnostic',version:1,memberId:'AB',
 start:0,end:1,cover:.04,barMaterialId:'steel@1',sourceNote:'synthetic numerical test',
 bars:[-1,1].flatMap(y=>[-1,1].map(z=>({y:y*.2,z:z*.08,diameter:20}))),
 stirrupDiameter:16,stirrupSpacing:175,stirrupLegs:2,shearStandard:'KDS-142022-2022',
 shearScope:'ordinary-prismatic-no-opening',concreteWeight:'normal',stirrupForm:'closed-rectangular-two-leg'
},[]);
const set={ok:true,combo:{id:'C'},memberResults:{AB:{
 xs:[0,3],N:[0,0],My:[0,0],Mz:[30,-30],Vy:[0,250],Vz:[0,0],T:[0,0]
}}};
const design=evaluatePracticalDesign(model,{byCombo:{C:set}},{resultSet:set});
const shear=design.checks.find(x=>x.checkId==='rc-shear-y');
assert.equal(shear.status,'NG');
assert.equal(shear.reason,'SHEAR_REINFORCEMENT_SPACING_EXCEEDED');
assert.equal(shear.codeBasis.status,'CLAUSE_APPLIED');
assert.equal(shear.concurrentDemand.x,3);
assert.equal(shear.locationCoverage.total,2);
assert.equal(shear.spacingBasisDiagnostic.spacingOutcomeDiffers,true);
assert.equal(shear.spacingBasisDiagnostic.providedLimit,shear.maxSpacing);
assert.equal(shear.spacingBasisDiagnostic.spacingCheckApplied,true);
assert.equal(shear.spacingRepairRegions[0].needsRepair,true);
assert.equal(design.complete,false);
console.log('PASS shear spacing reference diagnostic, boundary, repair mask and governing check');
