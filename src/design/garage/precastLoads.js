import * as numeric from './numeric.js';
import {positive,natural,requireInput} from './precastCommon.js';

// Dimensions in mm, transformed to the PC modulus. The two axes pass through
// the centroid. y is measured upward from the soffit. The web is centred.
function assembled(parts,b,h,ecMPa){
 let areaMm2=0,sy=0,iy=0,iz=0;
 for(const [w,t,bottom,n=1] of parts){
  const a=w*t*n,cy=bottom+t/2;
  areaMm2+=a;sy+=a*cy;iy+=a*w*w/12;iz+=a*(cy*cy+t*t/12);
 }
 const y=sy/areaMm2;
 return {b,h,A:areaMm2/1e6,Iy:iy/1e12,Iz:(iz-areaMm2*y*y)/1e12,y,areaMm2,ecMPa};
}

export function sectionLoads(o,a={}){
 const {kind,widthMm:b,depthMm:h,pcDepthMm:hp,unitWeight:g}=o;
 const spanM=a.spanM??o.spanM;
 const slab=kind==='slab',column=kind==='column';
 const staged=slab||o.method==='staged';
 const tributaryM=a.tributaryM??o.tributaryM;
 // A girder can carry only direct line loads. Never create area loads for
 // that case. A unit divisor keeps line actions intact in the strip kernel.
 const lineOnly=staged&&!slab&&tributaryM===0;
 if(lineOnly)requireInput(natural(a.wetKNm,a.workKNm,a.deadKNm,a.liveKNm)&&a.deadKPa===undefined&&a.liveKPa===undefined&&
  a.workingKPa===undefined,'지배면적이 없는 보의 전 단계 선하중 확인');
 const tw=lineOnly?1:tributaryM;
 const supportMm=a.supportMm??o.supportMm??0;
 const nominal=o.seatMm??0,seatMm=a.supportMm===undefined?nominal:Math.min(nominal,supportMm/2);
 const clearM=spanM-supportMm/1000,pcSpanM=clearM+2*seatMm/1000;
 const top=o.toppingMm??0,bearing=o.slabBearingMm??0;
 const rib=o.pcUpperHeightMm??0,wr=o.pcUpperWidthMm??0;
 const base=hp-rib,webMm=b-2*bearing;
 requireInput(positive(b,h,hp,g,spanM,clearM,base,webMm,o.fc)&&h>=hp&&
  natural(rib,wr,seatMm,supportMm,top,bearing)&&seatMm*2<=supportMm&&
  (!rib||wr>0&&wr<=webMm),'제작 단면·받침·경간·단위중량 확인');
 const modulus=(fc,offset,input)=>natural(offset)?8500*numeric.cbrt(fc+offset):input;
 const ecMPa=modulus(o.fc,o.ecOffset,o.ec);
 const components=[[b,base,0],[wr,rib,base]];
 let pc=assembled(components,b,hp,ecMPa);
 let composite=assembled([[b,h,0]],b,h,ecMPa);
 let castArea=column?0:webMm*(h-top-base)-wr*rib;
 requireInput(natural(castArea),'보 접합부 타설 치수 확인');
 if(staged){
  const castEc=modulus(o.castFc,o.castOffset,o.castEc);
  requireInput(positive(tw,o.castFc,castEc,ecMPa,top)&&h-top>=hp,'합성 재료·두께·하중폭 확인');
  const n=castEc/ecMPa;
  if(slab){
   const {pcArea:areaMm2,pcY:y,pcI}=o;
   requireInput(positive(areaMm2,y,hp-y,pcI)&&areaMm2<=b*hp&&pcI<=b*hp**3/12&&hp+top===h,'중공판 순단면·도심·단면2차모멘트 확인');
   pc={b,h:hp,A:areaMm2/1e6,Iz:pcI/1e12,y,areaMm2,ecMPa};
   const added=b*top*n,z=hp+top/2,at=areaMm2+added;
   composite={b,h,A:at/1e6,Iz:(pcI+added*top*top/12+areaMm2*added/at*(z-y)**2)/1e12,
    y:(areaMm2*y+added*z)/at,areaMm2:at,ecMPa};
  }else{
   const flange=o.effectiveWidthMm??spanM*250;
   requireInput(positive(flange),'합성보 상판 유효폭 확인');
   composite=assembled([...components,[webMm,h-top-base,base,n],[wr,rib,base,-n],
    [flange,top,h-top,n]],Math.max(b,flange),h,ecMPa);
   composite.flangeMm=flange;
  }
 }
 const selfKNm=pc.A*g,castWebKNm=castArea*g/1e6;
 const compositeSelfKNm=slab?selfKNm+b*top*g/1e6:b*h*g/1e6;
 const support=column?'column':slab?'simple-bearing':staged?(o.simple?'simple-bearing':'simple-to-continuous'):'frame';
 const p={spanM,pcSpanM,clearM,seatMm,supportMm,support,pc,composite,volumeM3:pc.A*pcSpanM,
  selfKNm,castWebKNm,compositeSelfKNm,webMm,slabBearingMm:bearing,toppingMm:top};
 if(!staged){
  for(const k of ['deadKNm','liveKNm','wetKNm','workKNm','tributaryM'])if(natural(a[k]))p[k]=a[k];
  return p;
 }
 const q=o.load;
 requireInput(q&&natural(q.finish,q.soil,q.live,q.working,q.topping,slab?0:q.panel),'고정·활·시공 하중 확인');
 const self=selfKNm/tw;
 const wetKPa=a.wetKNm===undefined?self+(slab?0:q.panel)+q.topping:a.wetKNm/tw;
 const workingKPa=a.workKNm===undefined?a.workingKPa??q.working:a.workKNm/tw;
 let panel=slab?0:q.panel,topping=q.topping;
 if(a.wetKNm!==undefined){
  // The frame total already includes the web and the plan overlap
  // deduction. The residual is never added to the total a second time.
  const wing=lineOnly?0:Math.max(0,wetKPa-self-castWebKNm/tw);
  topping=Math.min(q.topping,wing);panel=wing-topping;
  p.castAdjustmentKNm=a.wetKNm-selfKNm-wing*tw;
 }
 if(seatMm<nominal)p.seatReduced=true;
 if(lineOnly)p.lineOnly=true;
 const deadKPa=a.deadKNm!==undefined?a.deadKNm/tw:(a.deadKPa??wetKPa+q.finish+q.soil);
 const liveKPa=a.liveKNm!==undefined?a.liveKNm/tw:(a.liveKPa??q.live);
 const soilKPa=Math.min(lineOnly?0:q.soil,Math.max(0,deadKPa-wetKPa)),finishKPa=deadKPa-wetKPa-soilKPa;
 const frameLiveKPa=slab?(o.frameLiveKPa??liveKPa):liveKPa;
 requireInput(natural(deadKPa,liveKPa,wetKPa,workingKPa,frameLiveKPa)&&(a.wetKNm===undefined||deadKPa+1e-6>=wetKPa),'면하중과 지배 폭·타설분 중복 확인');
 return {...p,tributaryM,...(slab?{selfKPa:self}:{}),deadKPa,liveKPa,frameLiveKPa,deadKNm:deadKPa*tw,
  liveKNm:liveKPa*tw,wetKPa,panelKPa:panel,toppingKPa:topping,finishKPa,soilKPa,workingKPa,wetKNm:wetKPa*tw,workKNm:workingKPa*tw,
  frameLiveKNm:frameLiveKPa*tw,reactionDeadKN:deadKPa*tw*spanM/2,reactionFrameLiveKN:frameLiveKPa*tw*spanM/2};
}
