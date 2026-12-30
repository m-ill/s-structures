// The declaration represents a specific load path, not a precomputed
// strength or a flag for bypassing the deep-beam checks. Dimensions in mm.
const size=v=>Number.isFinite(v)&&v>=1&&v<=100000;
const fields=['axis','load','supportMm','loadMm','developmentMm','web','anchor','loadedFace'];
export function validDeepBeam(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||!Object.keys(v).every(k=>fields.includes(k)))return false;
 const point=['point','midpoint'].includes(v.load);
 return ['y','z'].includes(v.axis)&&(point||['uniform','cantilever-uniform'].includes(v.load))&&
  size(v.supportMm)&&(point?size(v.loadMm):!Object.hasOwn(v,'loadMm'))&&
  (!Object.hasOwn(v,'developmentMm')||size(v.developmentMm))&&
  (!Object.hasOwn(v,'web')||['distributed','crossing'].includes(v.web))&&
  (!Object.hasOwn(v,'loadedFace')||['positive','negative'].includes(v.loadedFace))&&
  (!Object.hasOwn(v,'anchor')||['unconfined','matching-hoops'].includes(v.anchor));
}
