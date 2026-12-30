// Independent synthetic inverse calculations. Prescribe the nominal strain,
// derive c, calculate the resultants, then feed a fraction of the design
// moment to the production solver. No application imports or external data.
import assert from 'node:assert/strict';

export const grades=[
 // MPa, yield, minimum flexural, tension-controlled
 [300,.0015,.004,.005],[400,.002,.004,.005],[500,.0025,.005,.00625],
 [550,.00275,.0055,.006875],[600,.003,.006,.0075]
];
const fc=30,Es=200000,ecu=.0033,stress=25.5;

export function uniaxial([fy,ey,min,limit],delta,Pu,multiple=false){
 const b=multiple?460:600,h=multiple?600:700,d=multiple?540:630;
 const et=min+delta,phi=.65+.2*(et-ey)/(limit-ey);
 const c=ecu*d/(ecu+et),a=.8*c,C=stress*a*b;
 const dp=multiple?a-1:70,compressionArea=multiple?2200:1100;
 const Cs=(Math.min(fy,Es*ecu*(1-dp/c))-stress)*compressionArea;
 const As=(C+Cs-Pu*1000/phi)/fy;
 assert.ok(dp<a&&d>a&&et>ey&&et<limit&&As>0);
 const Mn=(C*(h-a)/2+Cs*(h/2-dp)+As*fy*(d-h/2))/1e6;
 const bars=[];
 for(const z of [-.19,.19])bars.push(
  {y:(h/2-dp)/1000,z,area:compressionArea/2e6},
  {y:(h/2-d)/1000,z,area:As/2e6});
 return {section:{B:b/1000,H:h/1000},material:{fc,fy,Es},bars,et,c:c/1000,phi,
  expected:{N:-Pu/phi,My:0,Mz:-Mn},
  demand:{N:-Pu,My:0,Mz:.45*phi*Mn,signConvention:'solver-native'}};
}

export function biaxial([fy,ey,min,limit],delta,sy,sz){
 const b=500,h=650,theta=.68,uy=Math.cos(theta),uz=Math.sin(theta);
 const et=min+delta,phi=.65+.2*(et-ey)/(limit-ey);
 const d=(h-65)*uy+(b-65)*uz,c=ecu*d/(ecu+et),a=.8*c;
 // A triangular compressed corner has area a²/(2 cosθ sinθ) and
 // centroid one third of the two legs away from the loaded corner.
 assert.ok(a<h*uy&&a<b*uz&&et>ey&&et<limit);
 const C=stress*a*a/(2*uy*uz),cy=sy*(h/2-a/(3*uy)),cz=sz*(b/2-a/(3*uz));
 const bars=[],A=1150;
 let P=-C,U=C*cz,V=-C*cy;
 for(const i of [-1,1])for(const j of [-1,1]){
  const y=i*(h/2-65),z=j*(b/2-65);
  const depth=(h/2-sy*y)*uy+(b/2-sz*z)*uz;
  const e=ecu*(depth/c-1),force=A*(Math.max(-fy,Math.min(fy,e*Es))+(depth<=a?stress:0));
  P+=force;U-=z*force;V+=y*force;
  bars.push({y:y/1e3,z:z/1e3,area:A/1e6});
 }
 const expected={N:P/1000,My:U/1e6,Mz:V/1e6};
 return {section:{B:b/1000,H:h/1000},material:{fc,fy,Es},bars,et,c:c/1000,phi,expected,
  demand:{N:phi*expected.N,My:.45*phi*expected.My,Mz:-.45*phi*expected.Mz,signConvention:'solver-native'}};
}
