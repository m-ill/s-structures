// KDS 14 20 22:2022 4.7 and 14 20 24:2021 4.1–4.4.
// Rectangular, full-width bearing, uncoated normal-weight RC. Units:
// lengths in mm, forces in kN, stresses in MPa, areas in mm².
import {tensionDevelopment} from './kdsAnchorage.js';
import {kdsFlexuralMinimum} from './kdsDetailing.js';

const positiveTie=s=>(s.deepBeam.load==='cantilever-uniform')!==(s.deepBeam.loadedFace==='negative');

export function deepWeb(s,g,axis,depthMm,spacing){
 const y=axis==='y',heightMm=y?s.h:s.b,widthMm=y?s.b:s.h;
 const extra=y?s.side:Math.min(s.top,s.bottom)-2;
 // Only two exterior stirrup legs. The outer corners bound the pitch
 // but never double as distributed horizontal web reinforcement.
 const horizontalSpacing=(heightMm-2*g.inset)/(extra+1)+(spacing-s.spacing);
 const Av=2*g.tie.areaMm2,Avh=extra>0?2*g.main.areaMm2:0;
 const phiLimitKN=.75*5/6*Math.min(Math.sqrt(s.fc),8.4)*widthMm*depthMm/1000;
 return {heightMm,widthMm,depthMm,phiLimitKN,Av,Avh,spacing,horizontalSpacing,
  minAv:.0025*widthMm*spacing,minAvh:.0015*widthMm*horizontalSpacing,
  maxSpacing:Math.min(depthMm/5,300)};
}

// Conservative lower bound on c for all rows carried into the anchor
// zone. No reduction for excess steel. Only an explicit matching-hoops
// declaration extends the same two effective legs to every anchor zone.
export function deepDevelopment(s,g,axis,web,endWidthMm){
 const t=s.tolerance,cant=s.deepBeam.load==='cantilever-uniform';
 const pitch=Math.min((s.b-2*g.inset)/(Math.max(s.top,s.bottom)-1),(s.h-2*g.inset)/(s.side+1));
 const c=Math.min(g.inset-t,pitch/2-t);
 const below=axis==='z'||positiveTie(s)?s.h-g.inset:
  web==='distributed'&&s.side?s.h-g.inset-(s.h-2*g.inset)/(s.side+1):g.inset;
 const anchor=s.deepBeam.anchor??'unconfined',n=Math.max(s.top,s.bottom,s.side+2);
 const Atr=anchor==='matching-hoops'?2*g.tie.areaMm2:0,anchorPitchMm=s.spacing+2*t;
 const Ktr=40*Atr/(anchorPitchMm*n);
 const ld=tensionDevelopment({db:g.db,fy:s.fy,fck:s.fc,lambda:1,c,Ktr,
  topBar:below+t>300,coating:'uncoated',sizeFactor:s.diameter<=19?.8:1});
 // In a cantilever, also anchor the tie past the outer edge of the
 // idealized upper nodal zone. The support input is a net available
 // length measured from the extended nodal boundary, not plate width.
 const support=s.deepBeam.developmentMm??null;
 const tip=cant?s.length*500-endWidthMm/2-s.cover-t:null;
 return {requiredMm:ld.requiredMm,providedMm:support===null?null:cant?Math.min(support,tip):support,
  supportAvailableMm:support,tipAvailableMm:tip,cMm:c,topBar:below+t>300,
  anchor,n,Atr,anchorPitchMm,Ktr,confinement:ld.factors?.confinement??null,anchorIssue:ld.reason??null};
}

// Resolve each diagonal separately. R = C sin θ, H = C cos θ.
// Farthest or nearest support is not necessarily governing. Node widths
// are geometric projections; no triaxial or compression steel enhancement.
export function deepStrut(s,g,axis,inset,web,model,leg){
 const {heightMm:h,widthMm:b,Av,spacing}=web;
 const {load,supportMm,loadMm}=s.deepBeam,cant=load==='cantilever-uniform';
 const {armMm:a,reaction:R}=leg,z=h-2*inset,back=2*(g.inset-s.tolerance);
 const end=loadMm?loadMm/2:Math.min(h,s.length*(cant?500:250));
 const clearArmMm=a-(supportMm+(loadMm??end))/2;
 if(!(a>0&&back>0&&z>back&&clearArmMm>0))return null;
 const len=Math.hypot(a,z),sin=z/len,cos=a/len,tan=z/a;
 const thetaDeg=Math.atan2(z,a)*180/Math.PI;
 const supportStrutMm=supportMm*sin+back*cos,loadStrutMm=end*sin+back*cos;
 // 4.2.3(2),(3): use only the two vertical legs, no credit for horizontal
 // bars in this alternate route. Two clear pitches between nodal zones
 // are a conservative model guard, not a numeric KDS minimum.
 const crossing=Av/(b*spacing)*cos**2,gammaDeg=90-thetaDeg;
 const crossingMet=s.fc<=40&&crossing>=.003&&gammaDeg>=40&&clearArmMm>=2*spacing;
 // Only take bottle-shaped credit where both ends can expand at 2:1
 // to a wider middle inside the available rectangular envelope.
 const midWidthMm=Math.min(h/cos,a/sin,Math.min(supportStrutMm,loadStrutMm)+len/2);
 const bottle=midWidthMm>Math.max(supportStrutMm,loadStrutMm);
 const betaS=bottle&&crossingMet?.75:.60,bs=cant?1:.8,bl=cant?.8:1;
 const unit=.75*.85*s.fc*b/1000;
 const phiStrutKN=unit*betaS*Math.min(supportStrutMm,loadStrutMm);
 const tieBars=axis==='y'?(positiveTie(s)?s.top:s.bottom):s.side+2;
 const phiTieKN=.85*s.fy*tieBars*g.main.areaMm2/1000;
 // Every face capacity below is converted back to an equivalent vertical
 // reaction before comparison. Back faces bound the tie/chord force H.
 const faces={
  supportBearing:unit*bs*supportMm,supportDiagonal:unit*bs*supportStrutMm*sin,
  supportBack:unit*bs*back*tan,loadBearing:unit*bl*end,
  loadDiagonal:unit*bl*loadStrutMm*sin,loadBack:unit*bl*back*tan
 };
 const phiNodeKN=Math.min(...Object.values(faces));
 const capacities={strut:phiStrutKN*sin,tie:phiTieKN*tan,node:phiNodeKN};
 const phiVnKN=Math.min(...Object.values(capacities));
 // KDS 14 20 20 4.2.4(3) independently of the linear PM reference.
 // At the face of a cantilever subtract the support-node offset.
 const faceArmMm=a-(cant?supportMm/2:0),momentKNm=phiVnKN*faceArmMm/1000;
 const minimum=kdsFlexuralMinimum({B:b/1000,H:h/1000,fck:s.fc,lambda:1,designMomentCapacity:momentKNm});
 return {side:leg.side,reactionKN:R,armMm:a,faceArmMm,clearArmMm,leverMm:z,thetaDeg,betaS,gammaDeg,crossing,
  crossingMet,bottle,midWidthMm,supportMm,endWidthMm:end,backMm:back,supportStrutMm,loadStrutMm,
  strutKN:R/sin,tieKN:R/tan,tieBars,tieFace:positiveTie(s)?'positive':'negative',
  phiStrutKN,phiTieKN,phiNodeKN,phiVnKN,
  momentKNm,minMomentKNm:minimum.requiredCapacity,McrKNm:minimum.Mcr,
  capacities,faces,pointKN:model.pointKN,pointM:model.pointM,udlKNm:model.udlKNm,
  ...deepDevelopment(s,g,axis,web.web,end)};
}
