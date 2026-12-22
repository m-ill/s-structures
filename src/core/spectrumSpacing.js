import { NEGLIGIBLE_PARTICIPATION } from './directionalMass.js';

// A diagnostic, not a change of combination method or a code qualification.
// Report the tightest contributing pair per direction. For a repeated pair
// the basis is arbitrary, so participation in either vector is significant.
export function reviewSpectrumSpacing(modes, directions, method) {
  if (method!=='SRSS' || !Array.isArray(modes) || modes.length<2) return null;
  const frequencyGapLimit=0.1;
  const closest=[];
  for (const direction of directions) {
    let best;
    for (let i=0;i<modes.length-1;i++) for (let j=i+1;j<modes.length;j++) {
      const a=modes[i], b=modes[j];
      if (!(a.omega>0 && b.omega>0)) continue;
      const gap=Math.abs(a.omega-b.omega)/Math.min(a.omega,b.omega);
      if (gap>frequencyGapLimit+1e-12 || (best && best.relativeGap<=gap)) continue;
      const left=a.participation?.[direction]?.massRatio>NEGLIGIBLE_PARTICIPATION;
      const right=b.participation?.[direction]?.massRatio>NEGLIGIBLE_PARTICIPATION;
      if (!(left && right) && !(gap<=1e-12 && (left || right))) continue;
      best={direction,firstMode:i+1,secondMode:j+1,relativeGap:gap};
    }
    if (best) closest.push(best);
  }
  return closest.length ? {code:'DYNAMIC_SRSS_CLOSE_MODES',frequencyGapLimit,closest} : null;
}
