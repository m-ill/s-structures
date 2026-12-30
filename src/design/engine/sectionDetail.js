import {kdsRectangularCover} from '../rc/kdsCover.js';
import {kdsCompressionReinforcement} from '../rc/kdsDetailing.js';
import {barLayout,depths,dimensions,inputIssue} from './sectionLayout.js';

export function check(id,demand,capacity,unit,reason,extra={}){
 const ratio=capacity>0?demand/capacity:null;
 const ng=capacity<=0||!Number.isFinite(ratio)||ratio>1;
 return {id,demand,capacity,unit,status:ng?'NG':'OK',ratio:Number.isFinite(ratio)?ratio:null,
  reason:ng?reason:null,at:null,...extra};
}
export const missing=(id,reason,at=null)=>({id,status:'NOT_CHECKED',reason,at,
 demand:null,capacity:null,unit:null,ratio:null});

// Closed rectangular outer tie. KDS 14 20 50 4.2.2, 4.4.1 and
// 4.4.2(3); aggregate size per KDS 14 20 01 3.1.1(2).
export function layoutLimits(s,g,compression){
 const {b,h,top,bottom,side,spacing,aggregate,tolerance:t}=s;
 const pitch=Math.min((b-2*g.inset)/(Math.max(top,bottom)-1),(h-2*g.inset)/(side+1));
 const gap=pitch-g.db-2*t,minGap=Math.max(compression?40:25,g.db*(compression?1.5:1),4*aggregate/3);
 const tieGap=spacing-g.dt-2*t,minTieGap=Math.max(25,g.dt,4*aggregate/3);
 const bendSpan=2*(s.cover+t+g.dt+g.radius);
 return {gap,minGap,tieGap,minTieGap,bendSpan,formLimit:Math.min(b,h)/5,
  maxSpacing:Math.min(16*g.db,48*g.dt,b,h),minTie:g.db<=32?9.53:12.7};
}

function coverCheck(s,g){
 const {b,h,fc,cover,tolerance:t}=s,exposure=s.exposure??'indoor';
 if(cover<=t)return check('rc-cover',0,cover-t,'mm','COVER_RESERVE_EXHAUSTED');
 const result=kdsRectangularCover({B:b/1000,H:h/1000,fck:fc,cover:(cover-t)/1000,
  stirrupDiameter:g.dt/1000,bars:barLayout(s,g,g.inset-t),exposure,
  chloride:s.chloride??'none',fireCover:(s.fireCover??0)/1000,abrasionCover:(s.abrasionCover??0)/1000,
  externalReference:s.externalReference});
 if(!result.checks)return missing('rc-cover',result.reason);
 const x=result.checks.reduce((a,b)=>a.required*b.provided>b.required*a.provided?a:b);
 return check('rc-cover',x.required*1000,x.provided*1000,'mm',result.reason,
  {exposure,chloride:result.chloride,location:x.bar});
}

export function detailRows(s,g,compression){
 const a=layoutLimits(s,g,compression),spacing=s.spacing+2*s.tolerance;
 const rows=[coverCheck(s,g)];
 // For these single outer rows the nearest pair is adjacent along
 // one of the four faces. Check both end bars even with no side bars.
 const clear=[['longitudinal',a.minGap,a.gap],['transverse',a.minTieGap,a.tieGap],
  ['aggregate',s.aggregate,a.formLimit]].map(([location,u,r])=>
  check('rc-spacing',u,r,'mm','CLEAR_SPACING_OR_AGGREGATE_LIMIT',{location,...a}));
 rows.push(clear.reduce((x,y)=>(x.ratio??Infinity)>=(y.ratio??Infinity)?x:y));
 // KDS 14 20 20 4.2.3(6). Service stresses and skin-bar spacing
 // cannot be established from a strength tuple.
 if(s.kind==='beam'&&s.h>900)rows.push(s.side?missing('rc-skin','BEAM_SKIN_SPACING_REVIEW_REQUIRED'):
  check('rc-skin',1,0,'side','BEAM_SKIN_REINFORCEMENT_REQUIRED'));
 const width=Math.min(s.b,s.h);
 const bend=a.bendSpan>width?
  check('rc-bend',a.bendSpan,width,'mm','TIE_BEND_REGION_TOO_SMALL',{insideRadius:g.radius}):
  check('rc-bend',g.requiredInset,g.inset,'mm','MAIN_BAR_INSIDE_TIE_BEND',{insideRadius:g.radius});
 // This is a fixed contact condition, not strength utilization.
 if(bend.status==='OK')bend.ratio=null;
 rows.push(bend,g.dt<a.minTie?check('rc-ties',a.minTie,g.dt,'mm','TIE_DIAMETER_TOO_SMALL'):
  check('rc-ties',spacing,a.maxSpacing,'mm','TIE_SPACING_TOO_LARGE',
   {diameter:g.dt,minDiameter:a.minTie}));
 if(compression){
  const p=kdsCompressionReinforcement({grossArea:s.b*s.h/1e6,steelArea:g.area/1e6,
   barCount:g.count,lapRequired:s.lapRequired!==false});
  if(!p.providedRatio)rows.push(missing('rc-reinforcement-ratio',p.reason));
  else{
   const lower=p.minRatio/p.providedRatio>=p.providedRatio/p.maxRatio;
   const byCount=p.ratio===4/g.count;
   rows.push({id:'rc-reinforcement-ratio',status:p.status,reason:p.reason,ratio:p.ratio,
    demand:byCount?4:lower?p.minRatio:p.providedRatio,capacity:byCount?g.count:lower?p.providedRatio:p.maxRatio,
    unit:byCount?'bars':'ratio',at:null,providedRatio:p.providedRatio,minRatio:p.minRatio,maxRatio:p.maxRatio,
    barCount:g.count});
  }
 }
 return rows;
}

// Optional spacing cap only. Classification, support faces, first hoop,
// plastic hinge locations and transverse restraint remain independent.
// KDS 14 20 80 4.3.4(2) and 4.4.3(2), local y depth.
export function beamEndSpacing(s){
 const id='rc-beam-end-spacing',g=dimensions(s),reason=g.reason??inputIssue(s);
 if(reason||s.kind!=='beam')return missing(id,reason??'RECTANGULAR_BEAM_REQUIRED');
 if(2*(g.inset+s.tolerance)>=Math.min(s.b,s.h))return missing(id,'SECTION_GEOMETRY_OUTSIDE_SOLVER');
 const d=depths(s,g.inset+s.tolerance).y;
 return check(id,s.spacing+2*s.tolerance,Math.min(d/4,8*g.db,24*g.dt,300),'mm',
  'BEAM_END_SPACING_EXCEEDED',{effectiveDepth:d,mainDiameter:g.db,tieDiameter:g.dt,
   scope:'beam-end-pitch-only',designTransferAllowed:false});
}
