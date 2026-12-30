import {getRebarProductCatalog,REBAR_CATALOG_ID} from '../../materials/rebarProductCatalog.js';

// mm and MPa except member lengths (m). A designation is a catalog key,
// never a diameter for computing area. No substitution for unknown sizes.
const sizes=new Map(getRebarProductCatalog().products.map(p=>[+p.designation.slice(1),p]));
const positive=x=>Number.isFinite(x)&&x>0;
function profile(s){
 const main=sizes.get(s?.diameter),tie=sizes.get(s?.tie);
 if(!main||!tie||s.tie>16)return null;
 const db=main.diameterMm,dt=tie.diameterMm;
 // KDS 14 20 50 4.1.2(2). Inset to the centre of a corner bar
 // tangent to the rounded inside bend, used for all bars on its row.
 const radius=Math.max(2*dt,db/2);
 return {main,tie,db,dt,radius,offset:dt+radius-(radius-db/2)/Math.SQRT2};
}

export function coverForCentroid(spec,depthMm){
 const p=profile(spec);
 return p&&positive(depthMm)&&depthMm>p.offset?depthMm-p.offset:null;
}

export function dimensions(s){
 const p=profile(s);
 if(!p)return {reason:'BAR_OR_TIE_DESIGNATION_UNSUPPORTED'};
 const {kind,b,h,top,bottom,side,length,spacing,cover,centroidDepth,legs=2}=s;
 if(!['beam','column'].includes(kind)||![b,h,length,spacing,cover].every(positive)||
    Math.max(b,h,length,spacing,cover)>1e5||spacing<1||length<1e-3||
    centroidDepth!==undefined&&(!positive(centroidDepth)||centroidDepth>1e5)||
    ![top,bottom,side,legs].every(Number.isInteger)||top<2||bottom<2||side<0||legs<2||legs>12||
    top+bottom+2*side>100)return {reason:'RECTANGULAR_SECTION_INPUT_REQUIRED'};
 const requiredInset=cover+p.offset,inset=centroidDepth??requiredInset;
 const count=top+bottom+2*side,area=count*p.main.areaMm2;
 const tieCount=Math.ceil(length*1000/spacing);
 // One perimeter tie with three quarter turns and two 135° hooks,
 // 6db tails. First/last offsets <= s/2. Additional shear legs,
 // if declared, have two 135° ends. Development, splices and other
 // cross ties are excluded. This is not a cutting schedule.
 const rc=p.radius+p.dt/2;
 const interior=h-2*cover-p.dt+(1.5*Math.PI-2)*rc+12*p.dt;
 const tieLength=(2*(b+h-4*cover-2*p.dt)+(3*Math.PI-8)*rc+12*p.dt+(legs-2)*interior)/1000;
 const mainKg=count*length*p.main.unitMassKgPerM,tieKg=tieCount*tieLength*p.tie.unitMassKgPerM;
 const quantity={steelKg:tieLength>0?mainKg+tieKg:null,concreteM3:b*h*length/1e6,
  mainKg,tieKg:tieLength>0?tieKg:null,tieCount,tieLength:tieLength>0?tieLength:null,
  barCount:count,barAreaMm2:p.main.areaMm2,totalAreaMm2:area,tieAreaMm2:p.tie.areaMm2,
  catalog:REBAR_CATALOG_ID,quantityBasis:legs===2?'straight-main-and-outer-ties-only':'estimated-interior-legs'};
 return {...p,count,area,inset,requiredInset,quantity};
}
export function sectionEstimate(spec){
 const g=dimensions(spec);
 return g.quantity??{steelKg:null,concreteM3:null,reason:g.reason};
}

export function inputIssue(s){
 const {fc,fy,fyt,aggregate,tolerance,clearLength,length,lapRequired}=s;
 if(![fc,fy,fyt].every(positive)||fc<18||fc>90||fy<1||fy>600||fyt<1||fyt>500)return 'SECTION_MATERIAL_OUTSIDE_SCOPE';
 if(!positive(aggregate)||aggregate>1e5||!Number.isFinite(tolerance)||tolerance<0||tolerance>1e4||
    lapRequired!==undefined&&typeof lapRequired!=='boolean'||
    s.externalReference!==undefined&&typeof s.externalReference!=='string'||
    [s.fireCover,s.abrasionCover].some(n=>n!==undefined&&(!Number.isFinite(n)||n<0))||
    clearLength!==undefined&&(!positive(clearLength)||clearLength>length))return 'SECTION_DETAIL_INPUT_REQUIRED';
 return null;
}

export function barLayout(s,g,inset){
 const y=s.h/2-inset,z=s.b/2-inset,bars=[];
 const add=(a,b,face)=>bars.push({face,y:a/1000,z:b/1000,diameter:g.db/1000,
  area:g.main.areaMm2/1e6,designation:g.main.designation,nominalAreaMm2:g.main.areaMm2});
 for(const [count,sign,face] of [[s.top,1,'top'],[s.bottom,-1,'bottom']])
  for(let i=0;i<count;i++)add(sign*y,z*(2*i-count+1)/(count-1),face);
 for(let i=1;i<=s.side;i++){
  const a=y*(2*i-s.side-1)/(s.side+1);
  add(a,-z,'side');add(a,z,'side');
 }
 return bars;
}

// Same effective depths as kdsShear: lesser of both tensile half-section
// centroids. Middle bars are exactly zero and belong to neither half.
export function depths(s,inset){
 const {b,h,top,bottom,side}=s,y=h/2-inset,z=b/2-inset;
 const m=Math.min(top,bottom),n=Math.floor(side/2);
 const zSum=k=>Math.floor(k/2)*Math.ceil(k/2)/(k-1);
 return {y:h/2+y*(m+2*n*(side-n)/(side+1))/(m+2*n),
  z:b/2+z*(side+zSum(top)+zSum(bottom))/(side+Math.floor(top/2)+Math.floor(bottom/2))};
}
