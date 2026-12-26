import {studyOptions} from './rc35Models.js';
import {createRc31Model} from './model.js';
import {frameHash} from './analysis.js';
import {centres36} from './rc36Centres.js';
import {require36 as need} from './rc36Fields.js';

export const RC36_HASH='ef92aed23881260dc311ac841a9a1a0e537eda34cfe4f437346aa99f40bf6894';
export const RC36_D13_HASH='57522120a8738ced22bbbb6c0bed526fd496f3e210f73e8032ed4a899b08ae4a';

// [BX on y0, BX on y1, BX on y2, BY (both bays)] per storey, millimetres.
// The two outside X stems have exactly equal B(H-150), hence equal
// weights but not equal moments of inertia. No support or load was moved.
const sizes=[
 [[264,820],[264,810],[268,810],[265,655]],
 [[266,840],[274,825],[266,840],[266,680]],
 [[274,815],[274,840],[266,835],[265,670]]
];
export function trialOptions36(){
 const opt=studyOptions('R35');
 for(const [id,beam]of Object.entries(opt.beamDimensions)){
  const cells=sizes[Number(id[2])-1];
  const stem=([w,h])=>w*(h-150);
  need(stem(cells[0])===stem(cells[2]),'MASS_CENTRE');
  const [B,H]=cells[id[1]==='X'?Number(id[3]):3];
  Object.assign(beam,{B,H});
 }
 return opt;
}

// These are trial frames. Neither model is a construction layout. In
// particular the level-by-level transverse layout is evaluated separately.
export function trialFrame36(hoop=10){
 need(hoop===10||hoop===13,'TRIAL_HOOP');
 const opt=trialOptions36();
 if(hoop===13)Object.assign(opt,{columnHoop:13,closureSeparation:.016});
 const model=createRc31Model(opt);
 for(const d of model.designDetails.reinforcement){
  const fixture=centres36(d.memberId,hoop);
  need(fixture?.length===d.bars.length,'BAR_COUNT');
  d.bars.forEach((bar,i)=>{
   const [y,z]=fixture[i];
   need(Math.max(Math.abs(y-bar.y),Math.abs(z-bar.z))<=1e-10,'BAR_POSITION');
   bar.y=y;bar.z=z;
  });
 }
 need(frameHash(model)===(hoop===13?RC36_D13_HASH:RC36_HASH),'SOURCE_CHANGED');
 return model;
}
