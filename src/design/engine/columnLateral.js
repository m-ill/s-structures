import {dimensions} from './sectionLayout.js';

const limitMm=150;
const base=()=>({status:'NOT_CHECKED',designTransferAllowed:false,
 scope:'corners-only',clause:'KDS 14 20 50:2022 4.4.2(3)③',limitMm});

// KDS 14 20 50 4.4.2(3)③. Assume only the corner bars are supported.
// Two consecutive interior bars preclude alternate support. The clear
// distance is between the supported bars, even when other bars intervene.
function faceCheck(face,multiplicity,bars,width,g,t){
 const raw=width-2*g.inset-g.db;
 // Preserve equality for decimal dimensions after cancellation.
 const near=x=>Math.abs(x-limitMm)<=4*Number.EPSILON*width?limitMm:x;
 const clearMm=near(raw),lowerMm=near(raw-2*t),upperMm=near(raw+2*t);
 const reasons=[];
 if(bars>=4)reasons.push('ALTERNATE_BAR_UNSUPPORTED');
 if(clearMm>=limitMm)reasons.push('CORNER_CLEAR_150');
 else if(upperMm>=limitMm)reasons.push('CORNER_CLEAR_150_TOLERANCE');
 return {face,multiplicity,bars,clearMm,lowerMm,upperMm,reasons};
}

// Advisory only. No credit for extra shear legs, no crosstie takeoff,
// automatic detailing, waiver, structural capacity or seismic check.
export function columnLateral(s){
 if(s?.kind!=='column'||(s.material!==undefined&&s.material!=='rc'))return null;
 const g=dimensions(s),t=s.tolerance;
 if(g.reason||!Number.isFinite(t)||t<0||t>=s.cover||g.inset<g.requiredInset||
    Math.min((s.b-2*g.inset)/(Math.max(s.top,s.bottom)-1),(s.h-2*g.inset)/(s.side+1))<=g.db+2*t)
  return {...base(),requiresAdditionalReview:null,reasons:['LATERAL_GEOMETRY_UNAVAILABLE'],
   maxClearMm:null,maxClearLowerMm:null,maxClearUpperMm:null,faces:[]};
 const faces=[faceCheck('top',1,s.top,s.b,g,t),faceCheck('bottom',1,s.bottom,s.b,g,t),
  faceCheck('side',2,s.side+2,s.h,g,t)];
 const reasons=[...new Set(faces.flatMap(f=>f.reasons))];
 return {...base(),requiresAdditionalReview:reasons.length>0,reasons,faces,
  maxClearMm:Math.max(...faces.map(f=>f.clearMm)),
  maxClearLowerMm:Math.max(...faces.map(f=>f.lowerMm)),
  maxClearUpperMm:Math.max(...faces.map(f=>f.upperMm))};
}
