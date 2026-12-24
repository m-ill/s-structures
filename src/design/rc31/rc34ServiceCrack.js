import {serviceCheck as check,serviceSolve} from './rc34ServiceField.js';

// Cross-section equilibrium by strip integration, independent of the polygon
// clipping kernel. The two Gauss abscissae integrate cubics exactly between
// changes in the intersection of the neutral axis with the concrete square.
// Strain = e + y*ry + z*rz. Conjugate actions = [N, Mz(section), -My(section)].
function stiffness({B,bars,E,Es},[e,ry,rz]) {
  const h=B/2,knots=[-h,h],K=[[0,0,0],[0,0,0],[0,0,0]];
  if(rz) for(const y of [-h,h]){
    const z=-(e+ry*y)/rz;
    if(Math.abs(z)<h) knots.push(z);
  }
  knots.sort((a,b)=>a-b);
  for(let i=1;i<knots.length;i++){
    const dz=(knots[i]-knots[i-1])/2;
    for(const sign of [-1,1]){
      const z=knots[i-1]+dz*(1+sign/Math.sqrt(3)),c=e+rz*z;
      if(!ry && c>0) continue;
      const cut=ry?Math.min(h,Math.max(-h,-c/ry)):0;
      const a=ry<0?cut:-h,b=ry>0?cut:h;
      const f=E*dz*(b-a),m=f*(a+b)/2;
      K[0][0]+=f; K[0][1]+=m; K[0][2]+=z*f;
      K[1][1]+=f*(a*a+a*b+b*b)/3; K[1][2]+=z*m; K[2][2]+=z*z*f;
    }
  }
  for(const {y,z,area} of bars){
    const f=area*(Es-(e+ry*y+rz*z<=0?E:0));
    K[0][0]+=f; K[0][1]+=y*f; K[0][2]+=z*f;
    K[1][1]+=y*y*f; K[1][2]+=y*z*f; K[2][2]+=z*z*f;
  }
  K[1][0]=K[0][1]; K[2][0]=K[0][2]; K[2][1]=K[1][2];
  return K;
}

function section(s,actions) {
  const {B,E,Es,bars,fy,fc}=s;
  let x=[0,0,0],residual=Infinity,elastic;
  for(let i=0;i<32;i++){
    const K=stiffness(s,x);
    residual=Math.max(...K.map(([a,b,c],j)=>Math.abs(a*x[0]+b*x[1]+c*x[2]-actions[j])));
    if(residual<1e-9) break;
    x=serviceSolve(K,actions);
    if(i===0) elastic=E*(x[0]+B*(Math.abs(x[1])+Math.abs(x[2]))/2)/1000;
  }
  const [e,ry,rz]=x,r=Math.hypot(ry,rz),span=B*(Math.abs(ry)+Math.abs(rz));
  const strains=bars.map(({y,z})=>e+y*ry+z*rz);
  const maxStressMPa=Math.max(...strains)*Es/1000;
  check(residual<1e-9 && Number.isFinite(elastic) && (span/2-e)*E<=fc*1000 &&
    Math.max(...strains.map(Math.abs))*Es<=fy*1000,'SECTION_EQUILIBRIUM');
  const info={maxStressMPa,elasticCornerMPa:elastic,residual,widthBoundMm:0};
  if(e+span/2<=0) return {...info,basis:'compression'};
  const tensile=bars.filter((_,i)=>strains[i]>0);
  if(!tensile.length){
    check(elastic<s.ft,'CRACK_INITIATION');
    return {...info,basis:'no-tensile-steel'};
  }
  check(e<span/2 && r>0,'NEUTRAL_AXIS');
  // Project rule for oblique bending. Check both spacing bounds with k2=1,
  // using the largest tension cover and no beneficial tension stiffening.
  const width=span/r,depth=(e+span/2)/r;
  const area=tensile.reduce((a,b)=>a+b.area,0);
  const cover=Math.max(...tensile.map(b=>b.cover)),diameter=Math.max(...tensile.map(b=>b.diameter));
  const spacing=Math.max(.75*depth,2*cover+.2*diameter*width*depth/(3*area));
  const widthBoundMm=1.7*spacing*1000*Math.max(...strains);
  check(Number.isFinite(widthBoundMm) && widthBoundMm>0,'CRACK_WIDTH');
  return {...info,basis:'biaxial-projection',widthBoundMm,spacingMm:spacing*1000,tensileBars:tensile.length};
}

// Sample recovered piece-end moment interpolation. This is a finite
// station comparison, not an assertion about unsampled crack maxima.
export function serviceCrack(s,field,steps=20) {
  check(Number.isInteger(steps) && steps>=1 && steps<=100,'STEPS');
  const [v,w]=field.axes,rows=[],n=v.parts.length;
  for(let j=0;j<=n*steps;j++){
    const i=Math.min(n-1,Math.floor(j/steps)),t=j/steps-i;
    const m=axis=>(1-t)*axis.parts[i].force[1]-t*axis.parts[i].force[3];
    // At i: solver My=end[4], Mz=-end[5]. Both conjugates therefore
    // equal the i-end moments of their respective scalar bending planes.
    rows.push({xM:j/(n*steps)*field.L,...section(s,[field.end[6],m(v),m(w)])});
  }
  return {...rows.reduce((a,b)=>a.widthBoundMm>=b.widthBoundMm?a:b),
    stations:rows.length,maxElasticCornerMPa:Math.max(...rows.map(x=>x.elasticCornerMPa)),
    maxResidual:Math.max(...rows.map(x=>x.residual)),
    dryLimitMm:Math.max(.4,6*Math.min(...s.bars.map(x=>x.cover)))};
}
