// Compression-only normal traction. Integrate the production contact
// polygon a second time by triangles, including the pressure first moments.
import {footingContact} from '../foundation/providedFooting.js';
import {requireBase as need} from './rc34BaseStrength.js';

export function pressurePlane(B,L,N,Mx,My){
 need([B,L,N].every(x=>x>0&&Number.isFinite(x))&&[Mx,My].every(Number.isFinite),'CONTACT_INPUT');
 const s=footingContact({B,L,N,Mx,My});
 need(s.ok&&s.polygon?.length>=3,'CONTACT_RESULTANT');
 const [a,b,c]=s.pressurePlane;
 const trialMinKPa=(N-6*(Math.abs(My)/B+Math.abs(Mx)/L))/(B*L);
 let area=0,F=0,X=0,Y=0;
 for(let i=2;i<s.polygon.length;i++){
  const t=[s.polygon[0],s.polygon[i-1],s.polygon[i]];
  const [[u,v],[x,y],[w,z]]=t;
  const A=Math.abs((x-u)*(z-v)-(y-v)*(w-u))/2;
  const p=t.map(([xx,yy])=>a+b*xx+c*yy),sum=p[0]+p[1]+p[2];
  need(p.every(q=>q>=-1e-8&&q<=s.qmax+1e-8),'CONTACT_PRESSURE');
  area+=A;F+=A*sum/3;
  // Integral of a product of two barycentric coordinates is A/6
  // for equal indices and A/12 for different indices.
  for(const [j,[xx,yy]] of t.entries()){
   X+=A*(sum+p[j])*xx/12;Y+=A*(sum+p[j])*yy/12;
  }
 }
 const forceResidualKN=Math.abs(F-N),momentResidualKNm=Math.max(Math.abs(X+My),Math.abs(Y-Mx));
 const areaRatio=area/(B*L),partial=s.contact!=='full';
 need(areaRatio>0&&areaRatio<=1+1e-12&&Math.abs(area-s.area)<1e-9&&
  forceResidualKN<1e-7&&momentResidualKNm<1e-7&&s.qmax>=N/(B*L)-1e-9&&
  Math.abs(Math.max(0,trialMinKPa)-s.qmin)<1e-8,'CONTACT_BALANCE');
 return {partial,trialMinKPa,qMinKPa:s.qmin,qMaxKPa:s.qmax,areaM2:area,areaRatio,
  planeKPa:s.pressurePlane,iterations:s.iterations??0,forceResidualKN,momentResidualKNm};
}
