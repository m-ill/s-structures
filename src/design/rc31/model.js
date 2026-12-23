import {baseRcFrame} from './profile.js';
import {applyMemberDetails} from './members.js';
import {applyJointDetails} from './joints.js';
import {applyFootingDetails} from './footings.js';
import {validateModel} from '../../core/model.js';
import {TIMOSHENKO_CONSISTENT_KG} from '../../core/shearDeformation.js';

export const RC31_PRELIMINARY=Object.freeze({
  columnWidth:.625,beamWidth:.26,beamDepthX:.84,beamDepthY:.70,fck:36,
  roofHead:.06,roofEndExtension:.48,columnFaceCount:5,columnHoop:10,
  allStraight:true,mainX:10,mainY:13,sideX:10,sideY:10,
  closureSeparation:.018,jointSpacing:.07,footingWidth:3.15,
  footingThickness:.60,footingEmbedment:.455,footingBottomSpacing:150
});

export function createRc31Model(options={}){
 const config={...RC31_PRELIMINARY,...options};
 const model=baseRcFrame(config);
 // Match Book normalization on first construction. Omitted defaults would
 // otherwise give a new workflow identity after saving and reopening.
 model.links=[];
 for(const member of model.members){
  member.localAxis={roll:0,strongAxis:'z'};
  member.releases={i:'rigid',j:'rigid'};
 }
 Object.assign(model.analysisSettings,{
  pDeltaMethod:'direct',elasticGeometricStiffness:TIMOSHENKO_CONSISTENT_KG,
  // Keep the initial linear seed on the direct factorization path. Iterative
  // residuals on a large mesh can exceed the strict physical cut tolerance.
  sparseThreshold:2048,maxWorkingBytes:768*1024**2
 });
 for(const add of [applyMemberDetails,applyJointDetails,applyFootingDetails])add(model,config);
 const valid=validateModel(model);
 if(!valid.ok)throw Error('RC31_INPUT_INVALID '+JSON.stringify(valid.errors.slice(0,2)));
 return model;
}
