import {kdsStrengthPhi,kdsStressBlock} from '../rc/kdsStrength.js';
import {count,positive,rebar} from './precastCommon.js';

// An independent worksheet comparison in mm, MPa and N. The compression
// centroid, search interval and one-sided 1% force residual reproduce the
// observed rounding pattern. The original solver settings are unconfirmed.
// Never use this tolerance or these results for the design strength check.
const Es=200000;
const searchTolerance=.01;

function steelGroup(row,o) {
  if (!row || !Array.isArray(row.layers) || !row.layers.length || row.layers.length>8) return;
  let product;
  try { product=rebar(row.bar); } catch { return; }
  const {areaMm2,diameterMm}=product;
  const edge=row.centerMm??o.centerMm,clear=o.layerClearMm??25;
  if (!positive(edge,areaMm2,diameterMm) || edge<diameterMm/2 || 2*edge>=o.widthMm ||
      !Number.isFinite(clear) || clear<0) return;
  let bars=0,firstMoment=0;
  for (const [i,n] of row.layers.entries()) {
    const center=edge+i*(diameterMm+clear);
    if (!count(n) || center>=o.depthMm/2 || (n-1)*diameterMm>o.widthMm-2*edge) return;
    bars+=n;
    firstMoment+=n*center;
  }
  return {area:bars*areaMm2,centroid:firstMoment/bars,edge};
}

export function beamWorksheet(o,face='top') {
  if (!o || !['top','bottom'].includes(face)) return;
  const {widthMm:b,depthMm:h,fc,fy}=o;
  if (!positive(b,h,fc,fy)) return;
  const law=kdsStressBlock(fc);
  if (!law || law.kind==='parabolic-linear') return;
  const tension=steelGroup(o[face],o);
  const opposite=steelGroup(o[face==='top'?'bottom':'top'],o);
  if (!tension || !opposite) return;
  const {alpha,beta,epscu}=law;
  const d=h-tension.centroid,dp=opposite.centroid,dt=h-tension.edge;
  const T=tension.area*fy,stress=alpha*fc;
  if (!positive(d,dp,dt,T,stress)) return;
  let lo=0,hi=d;
  // At an accepted trial the compressive resultant approaches T from below.
  for (let steps=1;steps<=64;steps++) {
    const trial=(lo+hi)/2;
    if (!(lo<trial && trial<hi)) return;
    let c=trial,a=beta*c;
    const fs=Math.max(0,Math.min(fy,Es*epscu*(1-dp/c)));
    let Cc=stress*b*a,Cs=opposite.area*(fs-(dp<a?stress:0));
    const searchResidual=(T-Cc-Cs)/T;
    if (!Number.isFinite(searchResidual)) return;
    if (searchResidual>searchTolerance) { lo=trial; continue; }
    if (searchResidual<0) { hi=trial; continue; }

    // A row outside the trial compression zone contributes no compression.
    // In this branch the singly reinforced block depth follows from Cc=T.
    const singly=trial<=dp;
    if (singly) {
      a=T/(stress*b);
      c=a/beta;
      Cc=T;
      Cs=0;
    }
    if (!positive(c,a) || !(c<d) || epscu*(d/c-1)<fy/Es) return;
    const strain=epscu*(dt/c-1),phi=kdsStrengthPhi(strain,fy,Es);
    const nominal=(Cc*(d-a/2)+Cs*(d-dp))/1e6;
    const capacity=phi*nominal;
    if (!positive(phi,capacity,nominal,strain)) return;
    return {
      capacity,phi,nominal,strain,d,dp,dt,c,a,steps,trial,
      residual:(T-Cc-Cs)/T,searchResidual,searchTolerance,
      tensionKN:T/1000,concreteKN:Cc/1000,compressionSteelKN:Cs/1000,
      method:'worksheet-centroid-bisection',branch:singly?'single':'compression-centroid',
      settingsConfirmed:false,designTransferAllowed:false
    };
  }
}
