// Same member, axis, combination and physical end. The five percent
// restraint test and the 1.4 limit are separate. Never divide by a small
// first-order moment to decide an exceedance.
export function endMoment(first,second,limit){
 if(!Number.isFinite(first)||!Number.isFinite(second)||![1.05,1.4].includes(limit))
  throw Error('RC34_END_MOMENT_INPUT');
 const a=Math.abs(first),b=Math.abs(second),extra=b-limit*a,tolerance=1e-9+1e-9*Math.max(a,b);
 return {extra,tolerance,exceeds:extra>tolerance,ratio:a>1e-9?b/a:null,
  signReversed:a>1e-9&&b>1e-9&&Math.sign(first)!==Math.sign(second)};
}
