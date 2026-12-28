export function aggregate38(gapMm,sizeMm=20,toleranceMm=0){
 if(!([gapMm,sizeMm,toleranceMm].every(Number.isFinite)&&sizeMm>0&&toleranceMm>=0))throw Error('RC38_AGGREGATE_INPUT');
 const lower=gapMm-2*toleranceMm,required=4*sizeMm/3;
 return {sizeMm,required,lower,toleranceMm,margin:lower-required,allowedMm:.75*Math.max(lower,0),
  status:lower>=required?'OK':'NG',fabricationApproved:false};
}
