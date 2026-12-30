// KDS 14 31 10:2024 4.4.3.2. The interaction denominators below use
// factored design strengths only. No service allowable enters this module.
const pos=x=>Number.isFinite(x)&&x>0;
const part=(d,c)=>d===0?0:pos(c)?Math.abs(d)/c:NaN;

// One axis of a uniform tube. For rounded corners with unknown radii,
// omit the four returns in this estimate and retain the KDS flat widths.
// For a welded plate box the sharp-corner rectangles are explicit.
function boxAxis(B,H,t,built) {
 const b=B-(built?2:3)*t,h=H-(built?2:3)*t;
 const flange=built?B:b;
 const I=t*(h**3+flange*t**2)/6+flange*t*(H-t)**2/2;
 const Z=t*(h**2/2+flange*(H-t));
 return {I,Z,S:2*I/H,flange:b/t,web:h/t,Aw:2*h*t};
}

export function tubeGeometry({shape,b,h,designThickness:t,fabrication}) {
 if(shape==='PIPE'){
  const di=h-2*t,I=Math.PI*(h**4-di**4)/64;
  const axis={I,Z:(h**3-di**3)/6,S:2*I/h};
  return {A:Math.PI*(h-t)*t,y:axis,z:axis,sectionBasis:'annulus'};
 }
 const built=fabrication==='built-up',A=2*t*(b+h-(built?2:6)*t);
 return {A,y:boxAxis(h,b,t,built),z:boxAxis(b,h,t,built),
  sectionBasis:built?'plate-box':'flat-walls'};
}

// Tables 4.2-2, 4.3-2 and equations 4.3-41,42,45 through 49. Slender
// rectangular flanges require effective sections not represented here.
function moment({S,Z,flange,web},{shape,E,fy,slenderness:d}) {
 const Mp=fy*Z,k=Math.sqrt(E/fy);
 if(shape==='PIPE'){
  const l=d*fy/E;
  if(l>=.45)return null;
  const Mn=l<=.07?Mp:l<=.31?(.021*E/d+fy)*S:.33*E*S/d;
  return .9*Math.min(Mp,Mn)/1e6;
 }
 if(flange>1.40*k||web>5.70*k)return null;
 const ff=flange<=1.12*k?0:3.57*flange/k-4;
 const wf=web<=2.42*k?0:.305*web/k-.738;
 return .9*(Mp-(Mp-fy*S)*Math.max(0,ff,wf))/1e6;
}

// 4.3.2.1.2.5–6. Taking only the length-independent lower bound of
// max(4.3-99,4.3-100) avoids a guessed zero-shear location for a pipe.
function shear({Aw,web},A,{shape,E,fy,slenderness}) {
 if(shape==='PIPE')return .9*Math.min(.6*fy,.78*E/slenderness**1.5)*A/2000;
 const k=Math.sqrt(5*E/fy),c=web<=1.1*k?1:web<=1.37*k?1.1*k/web:1.51*(k/web)**2;
 return .9*.6*fy*Aw*c/1000;
}

// Gross, unperforated member with all walls engaged. Connection, net area,
// effective length and frame stability remain independent design inputs.
function axial(section,p,material,keys) {
 const {A,y,z}=section,{E,fy,length,shape,slenderness}=p;
 const Pt=Math.min(.90*fy,.75*material.Fu/1000)*A/1000;
 const limit=shape==='PIPE' ? .11*E/fy : 1.40*Math.sqrt(E/fy);
 const {ky,kz}=keys;
 if(slenderness>limit||![ky,kz].every(pos))return {Pt,Pc:null};
 const klr=length*1000*Math.max(ky*Math.sqrt(A/y.I),kz*Math.sqrt(A/z.I));
 const Fe=Math.PI**2*E/klr**2;
 const f=fy/Fe<=2.25?fy*.658**(fy/Fe):.877*Fe;
 return {Pt,Pc:.90*f*A/1000,klr,ky,kz};
}

export function tubeStrength(p,material,keys) {
 const g=tubeGeometry(p);
 // Local y force bends about z. Reversing the section rotates both
 // flexural and shear denominators, never the applied force components.
 return {sectionBasis:g.sectionBasis,A:g.A,...axial(g,p,material,keys),
  Mry:moment(g.y,p),Mrz:moment(g.z,p),Vry:shear(g.z,g.A,p),Vrz:shear(g.y,g.A,p)};
}

export function tubeInteraction(cut,torque,strength) {
 const {N,My,Mz,Vy,Vz}=cut;
 const {Pt,Pc,Mry,Mrz,Vry,Vrz}=strength;
 const {torsion:p,ratio:t}=torque;
 // Round tubes have no preferred axis. KDS 4.4-11 gives scalar moment
 // and shear terms. For biaxial BOX action this screen uses an absolute
 // sum in each term, an explicit project policy, not a code interpretation.
 const add=p.shape==='PIPE'?Math.hypot:(a,b)=>a+b;
 const myRatio=part(My,Mry),mzRatio=part(Mz,Mrz),vyRatio=part(Vy,Vry),vzRatio=part(Vz,Vrz);
 // Equations 4.4-1 and 4.4-2 explicitly add both moment ratios.
 const n=part(N,N<0?Pc:Pt),m=p.interactionRequired?add(myRatio,mzRatio):myRatio+mzRatio,v=add(vyRatio,vzRatio);
 if(![n,m,v,t].every(Number.isFinite))return {reason:'STEEL_TORSION_STRENGTH_REVIEW'};
 const branch=p.interactionRequired?'4.4-11':n>=.2?'4.4-1':'4.4-2';
 const interaction=p.interactionRequired?n+m+(v+t)**2:n>=.2?n+8*m/9:n/2+m;
 return {ratio:Math.max(interaction,v),torsion:{...p,...strength,branch,torqueBranch:p.branch,
  myRatio,mzRatio,vyRatio,vzRatio,
  method:'KDS 14 31 10:2024 4.4.3.2',axialRatio:n,bendingRatio:m,shearRatio:v,torqueRatio:t,interaction}};
}
