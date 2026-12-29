// Independent bounds for the RC31 square, solid, interior footings. SI except
// stresses in MPa or kPa as named. No splice, opening or flexural credit.
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {footingBarLayout} from '../foundation/footingBarLayout.js';
import {requiresOffsetAwareDesign} from '../../core/memberDesignGeometry.js';

export function requireBase(test,detail) {
  if (!test) throw Error('RC34_BASE_'+detail);
}
export function matchBase(value,expected,detail) {
  requireBase(Number.isFinite(value) && Number.isFinite(expected) &&
    Math.abs(value-expected)<=1e-9*Math.max(1,Math.abs(expected)),detail);
}
const sum=(items,fn)=>items.reduce((s,b)=>s+fn(b),0);

// KDS 14 20 52 (2024) 4.1.2 and 4.1.3. Normal weight, uncoated
// straight D13/D16/D19/D25/D29 bars, no Ktr or excess-steel credit.
export function development(bar,fc,c,top=false) {
  const db=bar.diameter;
  requireBase(['D13','D16','D19','D25','D29'].includes(bar.designation) && c>db/2 && fc>=18 && fc<=70,'BAR_SCOPE');
  const [size,area]={D13:[.0127,.0001267],D16:[.0159,.0001986],D19:[.0191,.0002865],D25:[.0254,.0005067],D29:[.0286,.0006424]}[bar.designation];
  matchBase(db,size,'BAR_DIAMETER');
  matchBase(bar.area,area,'BAR_AREA');
  // Use the validated nominal size. 19.1 / 1000 rounds one ULP above .0191.
  const gamma=size>.0191?1:.8;
  const tension=.9*db*400*gamma*(top?1.3:1)/(Math.sqrt(fc)*Math.min(2.5,c/db));
  return Math.max(.3,tension,.25*db*400/Math.sqrt(fc),.043*db*400);
}

// Straight horizontal bars and flat-cut vertical bars. The horizontal bar
// spans the entire column. The nearest point to its axis on the vertical
// cylinder lies in the plane normal to that axis through the bar centre.
function assembly(f,bars,fc) {
  const layers=[],h=f.thickness,mat=f.reinforcement;
  const available=(f.B-f.columnWidth)/2-f.cover;
  let crossings=0;
  for(const face of ['bottom','top'])for(const axis of ['B','L']) {
    const bar=mat[face+axis],layout=footingBarLayout(f,face,axis);
    const top=face==='top';
    requireBase(bar?.designation===(top?'D16':'D13') && layout.status==='OK' && layout.count>1,'MAT_LAYOUT');
    const radius=bar.diameter/2,offset=f.cover+radius+(axis==='L'?mat[face+'B'].diameter:0);
    const depth=top?offset:h-offset;
    const required=development(bar,fc,Math.min(f.cover+radius,layout.minimumSpacing/2),h-depth>.3);
    const dz=Math.max(0,depth-f.columnEmbedmentLength);
    let minClear=Infinity;
    for(const p of bars)for(const position of layout.positions) {
      const transverse=Math.abs(position-f.B/2-(axis==='B'?p.y:p.x));
      const gap=Math.hypot(Math.max(0,transverse-p.diameter/2),dz)-radius;
      minClear=Math.min(minClear,gap);
      crossings++;
    }
    layers.push({face,axis,count:layout.count,depth,minClear,required,available,ratio:required/available});
  }
  const placement=Math.max(.025,mat.topB.diameter,4*f.aggregateMaxSize/3);
  const stackGap=h-2*(f.cover+mat.bottomB.diameter+mat.topB.diameter);
  const minClear=Math.min(stackGap,...layers.map(l=>l.minClear));
  return {layers,crossings,stackGap,minClear,placement,clearanceMet:minClear>=placement,
    anchorageRatio:Math.max(...layers.map(l=>l.ratio))};
}

export function baseSection(model,f) {
  const member=model.members.find(m=>m.id===f.columnMemberId);
  const sec=resolveSectionRecord(model,member?.secId);
  const end=model.nodes.find(n=>n.id===member?.n2),start=model.nodes.find(n=>n.id===f.nodeId);
  const details=model.designDetails.reinforcement.filter(r=>r.memberId===member?.id && r.start===0);
  const [detail]=details,rb=f.reinforcement,c=f.columnWidth,h=f.thickness;
  const mat=id=>resolveMaterialRecord(model,id),fc=mat(f.materialId)?.strength?.concrete?.fck;
  const columnFc=mat(member?.matId)?.strength?.concrete?.fck;
  requireBase(member?.n1===f.nodeId && !requiresOffsetAwareDesign(member) && !member.localAxis?.roll &&
    !member.localAxis?.refVector && member.type==='frame' &&
    end?.x===start.x && end?.y===start.y && end.z>start.z && sec?.shape==='RECT' &&
    sec.params.H===sec.params.B && sec.params.B===c*1000 && c===f.columnDepth &&
    details.length===1 && detail.lapRequired===false && detail.startFabricationShape==='straight' &&
    detail.reinforcementForm==='single-deformed' && !detail.topAnchorBolts &&
    (end.z-start.z)*detail.end>=f.columnDevelopmentAbove && detail.barCoating==='uncoated' &&
    f.columnTransferType==='cast-in-place-continuous-straight-bars' && f.columnInterfaceClean===true &&
    f.columnInterfaceSurface==='roughened-6mm' && f.concreteWeight==='normal' && f.barCoating==='uncoated' &&
    f.columnInterfacePreparationReference?.trim() &&
    [c,f.B,f.cover,h,f.columnEmbedmentLength,f.columnDevelopmentAbove,f.aggregateMaxSize]
      .every(v=>Number.isFinite(v) && v>0) && f.columnEmbedmentLength<h && h>2*f.cover &&
    [rb.materialId,detail.barMaterialId].every(id=>mat(id)?.strength?.steel?.Fy===400),'COLUMN_SCOPE');
  matchBase(f.columnEmbedmentLength,detail.startExtension-detail.endSetbackStart,'PROJECTION');
  const bars=detail.bars.map(({y,z,...bar})=>({...bar,x:y,y:z}));
  const area=sum(bars,b=>b.area),cx=sum(bars,b=>b.x*b.area)/area,cy=sum(bars,b=>b.y*b.area)/area;
  let core=c/2,below=0,above=0;
  for(const b of bars) {
    requireBase(['D19','D25','D29'].includes(b.designation) && b.area>0,'COLUMN_BARS');
    b.u=b.x-cx; b.v=b.y-cy;
    const radius=Math.max(Math.abs(b.x),Math.abs(b.y));
    const half=Math.min(...bars.filter(p=>p!==b).map(p=>Math.hypot(p.x-b.x,p.y-b.y)/2));
    const outer=Math.min(half,c/2-radius);
    requireBase(outer>b.diameter,'LOCAL_CONTACT');
    b.ring=Math.PI*(outer**2-b.diameter**2);
    core=Math.min(core,radius-outer);
    below=Math.max(below,development(b,fc,Math.min(half,f.B/2-radius)));
    above=Math.max(above,development(b,columnFc,outer));
  }
  const xx=sum(bars,b=>b.area*b.u**2),yy=sum(bars,b=>b.area*b.v**2),xy=sum(bars,b=>b.area*b.u*b.v);
  const det=xx*yy-xy**2,weak=Math.min(fc,columnFc);
  requireBase(det>0 && core>0 && Number.isFinite(area),'COLUMN_LAYOUT');
  const bearing=.65*.85*weak*1000,shear=.75*Math.min(.2*weak,3.3+.08*weak,11)*1000;
  const minimumSteelRatio=.005*c*c/area;
  const developmentRatio=Math.max(below/f.columnEmbedmentLength,above/f.columnDevelopmentAbove);

  // KDS 14 20 22 4.11.1-2. Count the actual bars across b + 2h.
  const dB=h-f.cover-rb.bottomB.diameter/2,dL=h-f.cover-rb.bottomB.diameter-rb.bottomL.diameter/2;
  const d=(dB+dL)/2,b=c+d,strip=b+2*h;
  requireBase(dL>0 && f.B>=strip && f.barShape==='straight' && f.barDistribution==='uniform' &&
    f.punchingStandard==='KDS-142022-2022' && f.punchingPerimeterScope==='interior-solid-no-openings' &&
    f.punchingMomentMethod==='conservative-perimeter-shear','PUNCHING_SCOPE');
  let rho=0,ld=0;
  for(const axis of ['B','L']) {
    const bar=rb['bottom'+axis],layout=footingBarLayout(f,'bottom',axis);
    requireBase(layout.status==='OK' && bar.designation==='D13','MAT_LAYOUT');
    const count=layout.positions.filter(p=>Math.abs(p-f.B/2)<=strip/2+1e-10).length;
    rho+=.5*count*bar.area/(strip*(axis==='B'?dB:dL));
    ld=Math.max(ld,development(bar,fc,Math.min(f.cover+bar.diameter/2,layout.minimumSpacing/2)));
  }
  requireBase(rho>0 && rho<=.03,'PUNCHING_STEEL');
  const r=Math.max(.005,rho)/fc,cu=25*Math.sqrt(r)-300*r;
  const ks=z=>Math.max(.75,Math.min(1.1,(.3/z)**.25)),kb=z=>Math.min(1.25,2*Math.sqrt(z/(c+z)));
  const ft=.2*Math.sqrt(fc),stress=Math.sqrt(ft*(ft+2*fc/3))*cu;
  const frontKPa=750*Math.min(ks(d)*kb(d)*stress,.58*fc*cu),sideKPa=750*Math.min(.63*Math.sqrt(fc),.25*fc);
  // For d +/-13 mm, even counting every D13 bar in the narrowest
  // strip leaves rho below the same 0.005 floor. Bound ks and kb separately.
  const minD=dL-.013,all=footingBarLayout(f,'bottom','B').area;
  requireBase(minD>.2 && all/((strip-.013)*minD)<=.005,'DEPTH_SENSITIVITY_SCOPE');
  const lowerKPa=Math.min(sideKPa,750*Math.min(ks(d+.013)*kb(d-.013)*stress,.58*fc*cu));
  return {b,d,rho,ld,frontKPa,sideKPa,extensionRatio:(h+ld)/((f.B-b)/2-f.cover),
    minD,lowerKPa,oneWayKPa:750*Math.sqrt(fc)/6,
    assembly:assembly(f,bars,fc),bars,below,above,minimumSteelRatio,developmentRatio,cx,cy,area,xx,yy,xy,det,
    bearing,shear,coreArea:4*core**2,density:mat(f.materialId).elastic.rho};
}

// A second statically admissible field, independent of the production strain
// solver. A central square carries compression. Bars carry a pure moment
// couple. Disjoint rings outside the square carry shear and local clamping.
function transfer(s,r) {
  const {xx,yy,xy,det,cx,cy}=s;
  const a=(-r.rmy*yy-r.rmx*xy)/det,b=(r.rmx*xx+r.rmy*xy)/det;
  const omega=(r.rmz-cx*r.ry+cy*r.rx)/(xx+yy);
  let steel=0,local=0,mx=0,my=0,t=0,x=0,y=0,z=0;
  for(const p of s.bars) {
    const force=p.area*(a*p.u+b*p.v);
    const vx=p.area*(r.rx/s.area-omega*p.v),vy=p.area*(r.ry/s.area+omega*p.u);
    const v=Math.hypot(vx,vy),clamp=v/.75; // mu=1, no credit for permanent compression
    steel=Math.max(steel,(Math.abs(force)+clamp)/(.65*400*1000*p.area));
    local=Math.max(local,(clamp/s.bearing+v/s.shear)/p.ring);
    x+=vx; y+=vy; z+=force;
    mx+=force*p.y; my-=force*p.x; t+=p.x*vy-p.y*vx;
  }
  const residual=Math.max(...[x-r.rx,y-r.ry,z,mx-r.rmx,my-r.rmy,t-r.rmz].map(Math.abs));
  requireBase(residual<1e-8 && r.rz>0,'INTERFACE_BALANCE');
  const compression=r.rz/(s.bearing*s.coreArea);
  return {steel,local,compression,residual,ratio:Math.max(steel,local,compression,s.minimumSteelRatio,s.developmentRatio)};
}

// KDS 14 20 22 4.11.7 (13)-(18). For the square perimeter with full linear
// soil pressure the inner resultant scales with b² and its moments with b⁴.
// The same linear stress slope is limited on both faces and both sides.
// Ignore all M_F. M_S and M_T include phi_v, with direct shear deducted once.
export function baseStrength(s,f,r,mx,my) {
  const {b,d,frontKPa,sideKPa}=s,k=b/f.B;
  const V=r.rz*(1-k**2),Mx=mx*(1-k**4),My=my*(1-k**4);
  const direct=V/(4*b*d),limit=Math.min(frontKPa,sideKPa);
  const slope=Math.max(0,2*(limit-direct)/b);
  const MS=slope*d*b**3/2,MT=slope*d*b**3/6;
  const interaction=slope>0?(Math.abs(Mx)+Math.abs(My))/(MS+MT):direct===limit && !Mx && !My?0:null;
  const shearRatio=(direct+3*(Math.abs(Mx)+Math.abs(My))/(4*d*b*b))/limit;
  // Upper bounds for full contact under up to 10 mm relative offset in x
  // and y, including adverse net pressure and the widest inner perimeter.
  const sumM=Math.abs(mx)+Math.abs(my),net=r.rz/f.B**2+6*(sumM+.02*r.rz)/f.B**3;
  const vMax=r.rz+net*(b+.013)**2,mMax=sumM+net*(b+.013)**3/2;
  const punching=(vMax+3*mMax/(b-.013))/(4*(b-.013)*(d-.013)*s.lowerKPa);
  const oneWay=net*Math.max(0,(f.B-f.columnWidth)/2+.01-s.minD)/(s.minD*s.oneWayKPa);
  return {transfer:transfer(s,r),shearBounds:{punching,oneWay},punching:{V,Mx,My,direct,MS,MT,interaction,shearRatio,
    ratio:Math.max(shearRatio,s.extensionRatio)}};
}
