// Each original cut comes from a force-component extremum, a jump side,
// a warping extremum, a load breakpoint or a user station. Component
// magnitudes are bounded by adjacent cuts within any such interval.
// Use their maxima ONLY to certify a safe upper bound. Never attach an
// invented simultaneous load vector or an NG verdict to that bound.
const max=Math.max;
function stresses(a,b,method) {
 const factored=method==='open';
 const Fa=factored?a.phi*a.fy:Math.min(a.Fa,b.Fa),Fb=factored?Fa:Math.min(a.Fb,b.Fb),Fv=factored ? .6*Fa : a.Fv;
 const amp=factored?1:max(a.amplified??1,b.amplified??1);
 const pair=a.shape==='PIPE'?Math.hypot:(y,z)=>y+z;
 const n=max(a.sigmaN,b.sigmaN)/Fa+
  amp*(max(a.sigmaW,b.sigmaW)+pair(max(a.sigmaY,b.sigmaY),max(a.sigmaZ,b.sigmaZ)))/Fb;
 // On an interval of uniform T, c|u|+d|T-u| is convex in u.
 const v=(max(a.tauSV+a.tauW,b.tauSV+b.tauW)+pair(max(a.tauY,b.tauY),max(a.tauZ,b.tauZ)))/Fv;
 return factored?max(n,v):Math.hypot(n,v);
}

function interaction(a,b,reversal,axialReversal) {
 const pair=a.shape==='PIPE'?Math.hypot:(y,z)=>y+z;
 const n=max(a.axialRatio,b.axialRatio);
 const my=max(a.myRatio,b.myRatio),mz=max(a.mzRatio,b.mzRatio);
 const m=my+mz;
 const v=pair(max(a.vyRatio,b.vyRatio),max(a.vzRatio,b.vzRatio));
 const high=n+pair(my,mz)+(v+max(a.torqueRatio,b.torqueRatio))**2;
 if(a.interactionRequired&&b.interactionRequired&&!reversal)return high;
 // If the axial ratio crosses .2, test both one-sided limiting values.
 const low=axialReversal||Math.min(a.axialRatio,b.axialRatio)<.2?Math.min(.2,n)/2+m:0;
 return max(v,low,n>=.2?n+8*m/9:0,a.interactionRequired||b.interactionRequired?high:0);
}

export function torsionIntervals(emit) {
 let previous,worst,peak=0;
 return {
  point(d,t,method,ratio) {
   peak=max(peak,ratio);
   if(previous&&d.x>previous.d.x){
    const reversal=Math.sign(previous.d.T)!==Math.sign(d.T);
    const axialReversal=Math.sign(previous.d.N)!==Math.sign(d.N);
    const upper=method==='tube'?interaction(previous.t,t,reversal,axialReversal):stresses(previous.t,t,method);
    if(upper>1&&(!worst||upper>worst.upper))
     worst={d:previous.d,end:d.x,upper,shape:t.shape,method};
   }
   previous={d,t};
  },
  gap(){previous=null;},
  finish(){
   if(!worst||peak>1)return;
   const {d,end,upper,shape,method}=worst;
   emit({id:'steel-torsion-interval',status:'NOT_CHECKED',reason:'STEEL_TORSION_INTERVAL_REVIEW',
    ratio:null,demand:null,capacity:null,unit:'–',torsion:{shape,scope:'interval',method,
     intervalStart:d.x,intervalEnd:end,upperBound:upper,sampledPeak:peak}},d);
  }
 };
}
