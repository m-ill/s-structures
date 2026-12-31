import {tensionControlLimit} from '../rc/kdsStrain.js';
import {positive,natural,requireInput,rebar} from './precastCommon.js';

// A plate result is always reported per metre. A proprietary ribbed or
// trussed unit is calculated at its own width and converted at the boundary.
export function barLayer(layer){
 const a=rebar(layer?.bar),b=layer.alternateBar===undefined?a:rebar(layer.alternateBar);
 // Alternating bars share one stated pitch. Use the larger diameter for
 // cover and the mean steel area, not two full layers at that pitch.
 const db=Math.max(a.diameterMm,b.diameterMm),areaMm2=(a.areaMm2+b.areaMm2)/2;
 const s=layer.spacingMm;
 requireInput(positive(s)&&s>db,'철근 중심간격 확인');
 return {s,db,area:areaMm2*1000/s};
}

export const minArea=(t,fy)=>Math.min(1800,1000*t*Math.max(.0014,Math.min(.002,.8/fy)));
export const shear=(fc,d)=>.75*Math.sqrt(fc)*d/6;
export const cracked=(m,mc,ig,ic)=>m>mc?ic+(ig-ic)*(mc/m)**3:ig;

export function rectangle(mu,fc,fy,d,b=1000){
 const c=.85*fc*b;
 const arg=1-2*mu*1e6/(.85*c*d**2);
 return arg>=0?c*d*(1-Math.sqrt(arg))/fy:null;
}

export function resistance(area,fc,fy,d,b=1000){
 const a=area*fy/(.85*fc*b),eps=.0033*(.8*d/a-1);
 return {eps,mn:.85*area*fy*(d-a/2)/1e6};
}

export function flexure(r,label,key,mu,area,fy,d,b=1000){
 const {fc}=r.item;
 const {mn,eps}=resistance(area,fc,fy,d,b);
 // Do not use a tension-controlled strength factor for a section outside that range.
 const sufficient=eps>=tensionControlLimit(fy,200000);
 if(!sufficient)r.hold(label+' 인장지배 범위 밖. 변형률 적합해석과 강도감소계수 재검토');
 r.capacity[key+'KNm']=sufficient?mn:null;
 r.forces[key+'KNm']=mu;
 r.check(key,label,mu,sufficient?mn:null,'kN·m/m','strength');
}

export function force(r,key,fallback){
 const value=r.actual[key];
 return value===undefined?fallback:Math.abs(value);
}

export function continuity(r){
 const {liveKPa,deadKPa}=r.result.loads;
 const c=r.item.continuity;
 if(!c||!positive(c.spanCount)||!Number.isInteger(c.spanCount)||c.spanCount<2||
    !natural(c.adjacentDifference)||c.adjacentDifference>.2||!c.uniform||liveKPa>3*deadKPa){
  r.hold('연속경간 근사식의 인접 경간차·균일 단면·등분포하중·활하중 제한 확인');
 }
}
