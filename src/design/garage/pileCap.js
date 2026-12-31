import * as numeric from './numeric.js';
import {rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';
import {kdsStressBlock,kdsStrengthPhi} from '../rc/kdsStrength.js';
import {flexuralStrainLimit} from '../rc/kdsStrain.js';
import {footingMinimumSteel} from '../foundation/footingMinimumSteel.js';
import {footingCriticalPerimeter} from '../foundation/footingCriticalPerimeter.js';
import {kdsPunchingCapacity} from '../foundation/kdsPunchingCapacity.js';

const positive = (...v) => v.every(n=>Number.isFinite(n)&&n>0);
const sum = (piles,f) => piles.reduce((s,p)=>s+p.reaction*f(p),0);
const fraction = (offset,D) => Math.max(0,Math.min(1,.5+offset/D));

function section(r,s,axis,d,bar,check,hold) {
  const {column,width,length,depth,fy,fck,diameter:D} = s;
  const X=axis==='X', key=X?'x':'y', span=X?width:length, strip=X?length:width;
  const face=(X?column.width:column.length)/2, spacing=s.bars[key].spacing;
  const As=1000*bar.areaMm2/spacing;
  const minimum=footingMinimumSteel({width:1,thickness:depth/1000,fy,area:As/1e6,spacing:spacing/1000});
  const maxSpacing=Math.min(minimum.maximumSpacing*1000,bar.areaMm2/(minimum.requiredArea*1000));
  check(r,'space'+axis,axis+' 방향 철근 간격',spacing,maxSpacing,'mm',{area:As,required:minimum.requiredArea*1e6});
  const law=kdsStressBlock(fck), a=As*fy/(1000*law.alpha*fck), Es=200000;
  const strain=law.epscu*(law.beta*d/a-1), limit=flexuralStrainLimit(fy,Es);
  check(r,'strain'+axis,axis+' 방향 최소 인장변형률',limit,Math.max(0,strain),'');
  const phi=kdsStrengthPhi(strain,fy,Es);
  const capacity=strain>=limit ? phi*As*fy*(d-a/2)/1e6 : null;
  const sides=[-1,1].map(sign=>{
    const arm=p=>sign*(p[key]-column[key])-face;
    const reach=span/2-face-sign*column[key];
    const gross=sum(r.piles,p=>Math.max(0,arm(p)))/strip;
    const moment=gross-r.factoredWeight*reach**2/(2*span*strip);
    // KDS 14 20 70 4.2.2.2(4): interpolate across the projected diameter.
    const grossShear=sum(r.piles,p=>fraction(arm(p)-d,D));
    const shear=grossShear-r.factoredWeight*Math.max(0,reach-d)/span;
    return {sign,reach,gross,moment,grossShear,shear};
  });
  if (sides.some(q=>q.moment< -1e-8)) hold(r,'상부근 부모멘트 검토 필요');
  const gross=Math.max(...sides.map(q=>q.gross));
  const moment=Math.max(0,...sides.map(q=>q.moment));
  check(r,'moment'+axis,axis+' 방향 하부근 휨',moment,capacity,'kN·m/m',{gross,phi,strain,d,sides});
  const shear=Math.max(...sides.map(q=>Math.abs(q.shear)));
  check(r,'oneWay'+axis,axis+' 방향 1방향 전단',shear,.75*Math.sqrt(fck)*strip*d/6000,'kN',
    {gross:Math.max(...sides.map(q=>Math.abs(q.grossShear)))});
  return As/(1000*d);
}

// Equal-shaped minimum paths can cut through different piles. Check every
// tied path. Material resistance alone does not establish anchorage.
function punching(r,s,d,rho,check,hold) {
  const {column:c,width:B,length:L,diameter:D,fck} = s;
  const capacity=(b0,columnPosition)=>kdsPunchingCapacity({fck,d,b0,rho,lambda:1,columnPosition}).capacity;
  let governing;
  for (const [index,p] of r.piles.entries()) {
    const ex=B/2-Math.abs(p.x),ey=L/2-Math.abs(p.y),circ=Math.PI*(D+d);
    const interior=capacity(circ,'interior');
    const edge=capacity(circ/2+2*Math.min(ex,ey),'edge');
    const corner=capacity(circ/4+ex+ey,'corner');
    const limit=Math.min(interior,edge,corner);
    if (!positive(limit)) return hold(r,'말뚝 뚫림전단 식 적용 범위 확인');
    p.punching={interior,edge,corner,capacity:limit};
    if (!governing || p.reaction/limit>governing.ratio)
      governing={index,demand:p.reaction,capacity:limit,ratio:p.reaction/limit};
    if (r.piles.slice(0,index).some(q=>Math.hypot(p.x-q.x,p.y-q.y)<D+d))
      hold(r,'인접 말뚝 위험둘레 중첩 검토');
  }
  check(r,'pilePunching','말뚝별 뚫림전단',Math.max(0,governing.demand),governing.capacity,'kN',{index:governing.index});
  const path=footingCriticalPerimeter({B,L,columnWidth:c.width,columnDepth:c.length,columnOffsetX:c.x,columnOffsetY:c.y},d);
  if (!path.ok) return hold(r,'기둥 위험둘레·반대쪽 자유단 확인');
  const cuts=path.equivalent.map(g=>{
    const {xmin,xmax,ymin,ymax}=g.bounds;
    const exterior=sum(r.piles,p=>{
      const offset=Math.max(...g.segments.map(t=>t.axis==='B'?t.side*(p.x-t.a[0]):t.side*(p.y-t.a[1])));
      return fraction(offset,D);
    });
    const outside=1-(xmax-xmin)*(ymax-ymin)/(B*L);
    const force=exterior-r.factoredWeight*outside;
    const limit=capacity(g.length,g.columnPosition);
    return {force,limit,position:g.columnPosition,b0:g.length,open:g.openSides};
  });
  const critical=cuts.reduce((a,b)=>Math.abs(a.force)*b.limit>Math.abs(b.force)*a.limit?a:b);
  check(r,'columnPunching','기둥 뚫림전단',Math.abs(critical.force),critical.limit,'kN',critical);
  if (critical.open.length) hold(r,'자유단 위험단면 및 편심전단 확인');
}

export function reviewCap(r,s,load,check,hold) {
  const {column:c,depth,cover,fck,fy,bars}=s;
  hold(r,'말뚝 두부 높이·스트럿 타이·연장 정착 검토');
  if (s.width!==s.length) hold(r,'직사각형 기초 단변 철근 유효폭 배분 확인');
  if (load.Mx || load.My || c.x || c.y) hold(r,'휨모멘트 전달과 편심전단 검토');
  if (!positive(cover,fck,fy,bars?.x?.spacing,bars?.y?.spacing) ||
      fck<18 || fck>90 || fy>600 || kdsStressBlock(fck)?.kind)
    return hold(r,'기초판 재료·피복·양방향 배근 확인');
  let bx,by;
  try {
    bx=rebarCatalogProduct(bars.x);
    by=rebarCatalogProduct(bars.y);
  } catch { return hold(r,'철근 지름 확인'); }
  const first=s.firstLayer===undefined?'x':s.firstLayer;
  const dx=depth-cover-bx.diameterMm/2-(first==='y'?by.diameterMm:0);
  const dy=depth-cover-by.diameterMm/2-(first==='x'?bx.diameterMm:0);
  if (!['x','y'].includes(first) || !(dy>by.diameterMm/2 && dx>bx.diameterMm/2 &&
      bars.x.spacing>bx.diameterMm && bars.y.spacing>by.diameterMm))
    return hold(r,'기초판 유효깊이·철근 간격 확인');
  check(r,'depth','말뚝기초 하부근 깊이',300,Math.min(dx,dy),'mm');
  const rhoX=section(r,s,'X',dx,bx,check,hold);
  const rhoY=section(r,s,'Y',dy,by,check,hold);
  // Same first-layer depth convention as the worksheet. Only local screening.
  punching(r,s,Math.max(dx,dy),(rhoX+rhoY)/2,check,hold);
}

// The reference worksheet uses pile-head area, unlike the projected-diameter
// interpolation above. This is a diagnostic envelope, not a code capacity.
// The alternative paths, strip participation and dead-load area are inferred.
// Do not substitute the envelope for the independent critical-perimeter check.
export function worksheetPunching(r,s) {
  const dx=r.checks.find(c=>c.id==='momentX')?.d;
  const dy=r.checks.find(c=>c.id==='momentY')?.d;
  if (!positive(dx,dy)||r.min<0) return;
  const {column:c,width:B,length:L,diameter:D,fck}=s;
  const d=dx,h=c.width+c.length+2*d;
  const rho=(r.checks.find(q=>q.id==='spaceX').area/dx+r.checks.find(q=>q.id==='spaceY').area/dy)/2000;
  function share(t) {
    if (t>=1) return 0;
    if (t<=-1) return 1;
    return (numeric.acos(t)-t*Math.sqrt(1-t*t))/Math.PI;
  }
  // Two intersecting slices would count the same part of the pile twice.
  // The inferred worksheet model has no verified rule for that geometry.
  if (r.piles.some(p=>Math.hypot(Math.max(0,(c.width+d-2*Math.abs(p.x-c.x))/D),
      Math.max(0,(c.length+d-2*Math.abs(p.y-c.y))/D))<1-1e-12)) return;
  const x=sum(r.piles,p=>share((c.width+d-2*Math.abs(p.x-c.x))/D));
  const y=sum(r.piles,p=>share((c.length+d-2*Math.abs(p.y-c.y))/D));
  const deduction=r.factoredWeight*2*d*(h-d)/(B*L);
  const paths=[['interior',2*h,x+y],['edge',B+h,y],['edge',L+h,x],['corner',(B+L+h)/2,0]]
    .map(([columnPosition,b0,gross])=>{
      const {capacity}=kdsPunchingCapacity({fck,d,b0,rho,lambda:1,columnPosition});
      const force=gross-deduction;
      return {columnPosition,b0,force,capacity,ratio:Math.abs(force)/capacity};
    });
  if (paths.some(q=>!positive(q.capacity)||!Number.isFinite(q.ratio))) return;
  return {...paths.reduce((a,b)=>a.ratio>=b.ratio?a:b),paths,deduction,x,y,designTransferAllowed:false};
}
