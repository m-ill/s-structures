import {roundedInput,resolution} from './precastResolution.js';

// A printed intermediate result on the same worksheet can narrow the
// admissible range of an input. Never use it to infer a missing input.
function restrict(input,printed,key,invert) {
  const cell=printed?.[key];
  if (cell==null) return input;
  if (!Array.isArray(cell)) return;
  if (cell[3]&&cell[3]!=='worksheet') return input;
  const [value,digits,page]=cell;
  if (!Number.isFinite(value)||!Number.isInteger(digits)||digits<0||digits>10) return;
  const half=.5*10**-digits;
  const [lo,hi]=invert(value-half,value+half);
  const allowed=[Math.max(input.band[0],lo),Math.min(input.band[1],hi)];
  if (!(allowed[0]<=allowed[1])) return;
  return {...input,allowed,condition:{id:key,value,digits,page}};
}

// Companion cells constrain the diagnostic only. Design actions, nominal
// calculations and the original printed-input intervals stay unchanged.
export function columnMomentResolution(audit,{x,pu,k,cm,L,h,M,pc,active}) {
  const {item:o}=audit,dir=x.toUpperCase();
  const K=roundedInput(audit,'K'+dir,k,''),C=roundedInput(audit,'Cm'+dir,cm,'');
  const beta=roundedInput(audit,'beta',o.betaDns,'');
  const mv=roundedInput(audit,'M'+dir,M,'kN·m');
  if (!pu||!K||!C||!beta||(!mv&&M!==0)||!(L>0&&h>0&&pc>0)) return;
  const kk=restrict(K,o.printed,'klr'+dir,(a,b)=>[a*.3*h/L,b*.3*h/L]);
  // min(40, 52-30 Cm) is constant for Cm <= 0.4. A cell containing
  // 40 gives no lower bound on Cm. A cell above 40 has no preimage.
  const mm=restrict(C,o.printed,'limit'+dir,(a,b)=>[
    a>40?Infinity:b>=40?-Infinity:(52-b)/30,(52-a)/30
  ]);
  if (!kk||!mm) return;

  // Extremes are monotone on a single branch. Reject a switch in
  // slenderness or a critical-load pole even in the wider input band.
  const ends=(ks,cs)=>[0,1].map(i=>{
    const K=ks[i],C=cs[i],N=pu.band[i],B=beta.band[i];
    const critical=pc*(1+o.betaDns)/(1+B)*(k/K)**2;
    if ((K*L/(.3*h)>Math.min(40,34-30*(C-.6)))!==active||N>=.75*critical) return null;
    const zoom=active?Math.max(1,C/(1-N/(.75*critical))):1;
    const bend=mv?mv.band[i]:M;
    return {zoom,actual:zoom*(active?Math.max(bend,N*(.015+.00003*h)):bend)};
  });
  const raw=ends(K.band,C.band);
  if (!raw.every(Boolean)) return;
  const constrained=kk.allowed||mm.allowed;
  const bounds=constrained?ends(kk.allowed??K.band,mm.allowed??C.band):raw;
  if (!bounds.every(Boolean)) return;
  const inputs=[pu,kk,mm,beta];
  function compare(key,field,sources) {
    // The displayed K itself may lie outside the narrower interval, so
    // check containment of the nominal calculation in the original one.
    resolution(audit,key,sources,raw.map(r=>r[field]));
    const row=audit.result.comparisons.find(r=>r.id===key);
    if (!constrained||!row?.inputBand) return;
    const [lo,hi]=bounds.map(r=>r[field]),half=.5*10**-row.digits;
    row.unconditionedBand=row.inputBand;
    row.inputBand=[lo,hi];
    row.withinResolution=row.printed+half>=lo&&row.printed-half<=hi;
  }
  compare('delta'+x,'zoom',inputs);
  compare('actual'+x,'actual',mv?[...inputs,mv]:inputs);
}
