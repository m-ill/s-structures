import * as numeric from './numeric.js';
import { attachWorksheetCurve } from './precastCurve.js';
import { deepWeb } from '../rc/kdsDeepBeam.js';
import { beamWorksheet } from './beamWorksheet.js';
import { evaluateKdsSection } from '../rc/kdsStrength.js';
import { kdsMemberShear } from '../rc/kdsShear.js';
import { kdsTorsionThreshold } from '../rc/kdsTorsion.js';
import {roundedInput,resolution} from './precastResolution.js';
import {columnMomentResolution} from './columnBounds.js';
import { precastReview } from './precast.js';
import { rebar, auditFor, requireInput, positive, count } from './precastCommon.js';

// The primary calculation retains individual layers. The centroid alternative
// is only a method sensitivity; never select it by proximity to a printed value.
function layout(o,s,centroid) {
  const {widthMm:b,depthMm:h}=o, bars=[],out={bars};
  for (const k of ['top','bottom']) {
    const row=s[k], {areaMm2:A,diameterMm:d}=rebar(row.bar);
    const edge=row.centerMm??o.centerMm;
    requireInput(positive(b,h,A,d,edge)&&2*edge<b && row.layers.length<=8,'주근 중심과 층 확인');
    let sum=0,n=0;
    const place=(p,ci)=>{
      for (let i=0;i<p;i++) bars.push({face:k,area:A/1e6,
        y:(k==='top'?1:-1)*(h/2-ci)/1000,z:p===1?0:(b-2*edge)*(i/(p-1)-.5)/1000});
    };
    for (const [i,p] of row.layers.entries()) {
      const ci=edge+i*(d+(o.layerClearMm??25));
      requireInput(count(p)&&ci<h/2&&(p-1)*d<=b-2*edge,'주근 단면·순간격 확인');
      sum+=ci*p; n+=p;
      if (!centroid) place(p,ci);
    }
    requireInput(n>0,'주근 개수 확인');
    if (centroid) place(n,sum/n);
    out[k]={d:h-sum/n,A:A*n};
  }
  return out;
}
function moment(o,s,cache,centroid=false) {
  const {widthMm:b,depthMm:h,fc,fy}=o;
  const key=JSON.stringify([b,h,fc,fy,s.top,s.bottom,o.centerMm,o.layerClearMm,centroid]);
  if (cache.has(key)) return cache.get(key);
  const x=layout(o,s,centroid);
  for (const k of ['top','bottom']) {
    const q=evaluateKdsSection({rotation:numeric.axes,kind:'beam',B:b/1000,H:h/1000},x.bars,{fc,fy,Es:200000},
      {N:0,My:0,Mz:k==='top'?1:-1});
    Object.assign(x[k],{capacity:q.capacity,phi:q.phi,reason:q.reason,status:q.status,
      limit:q.minStrain,strain:q.minimumTensionStrain});
  }
  cache.set(key,x);
  return x;
}
function shear(o,s,x,v,reference=false) {
  const {widthMm:b,depthMm:h,fc, fys}=o;
  const t=s.tie;
  requireInput(count(t.legs)&&t.legs>=2&&positive(t.spacingMm),'전단근 다리 수·간격 확인');
  const side=v.negativeKNm>v.positiveKNm?'top':'bottom';
  const d=reference?x[side].d:Math.min(x.top.d,x.bottom.d);
  const N=reference?0:Math.max(0,-v.minN);
  return kdsMemberShear({fck:fc,fy:fys,bw:b,h,d,Ag:b*h,Av:rebar(t.bar).areaMm2*t.legs,s:t.spacingMm,N,V:v.shearKN});
}

function referenceBeam(o,cache) {
  const {result:r,compare,hold}=auditFor({...o,kind:'beam',method:'layered'},{});
  try {
    const x=moment(o,o,cache),c=moment(o,o,cache,true);
    for (const [j,k] of [['Top','top'],['Bot','bottom']]) {
      compare('rho'+j,'철근비 '+j,x[k].A/(x[k].d*o.widthMm),'');
      compare('phi'+j,'강도감소계수 '+j,x[k].phi,'');
      compare('phiMn'+j,'개별 철근 '+j,x[k].capacity,'kN·m');
      const a=r.comparisons.at(-1);
      if (a?.id==='phiMn'+j && Number.isFinite(c[k].capacity)) {
        a.centroid=c[k].capacity;
        a.centroidDelta=c[k].capacity-a.printed;
      }
      const alt=beamWorksheet(o,k);
      if (alt) for (const [id,value] of [['phi'+j,alt.phi],['phiMn'+j,alt.capacity]]) {
        const v=r.comparisons.find(row=>row.id===id);
        if (v) v.worksheet={value,delta:value-v.printed,match:Math.abs(value-v.printed)<=.5*10**-v.digits+1e-9,
          method:alt.method,branch:alt.branch,residual:alt.residual,settingsConfirmed:false};
      }
      if (x[k].reason) hold(x[k].reason);
    }
    const v=shear(o,o,x,o,true);
    if (Number.isFinite(v.Vc)) {
      compare('phiVc','콘크리트',v.phi*v.Vc,'kN');
      compare('phiVs','전단근',v.phi*v.VsProvided,'kN');
      compare('phiVn','전단 합계',v.phi*(v.Vc+v.VsProvided),'kN');
      compare('smax','전단근 간격 한계',v.spacingBasisDiagnostic?.requiredLimit??v.maxSpacing,'mm');
    } else hold('전단 산정 조건');
    r.position=o.position;
    r.forces={negative:o.negativeKNm,positive:o.positiveKNm,shear:o.shearKN};
    r.status=r.comparisons.some(a=>!a.match)||r.holds.length?'REVIEW':'OK';
  } catch (e) { hold(e.message); }
  return r;
}
function referenceColumn(o) {
  const r=precastReview(o);
  if (!o.inputMoments) return r;
  const audit=auditFor(o,{}),{compare,result}=audit;
  const ray=r.capacity.proportional;
  if (ray) {
    const moment=Math.hypot(o.reference.mxKNm,o.reference.myKNm);
    r.comparisons=r.comparisons.filter(x=>x.id!=='pmRatio'&&x.id!=='mStrength');
    const phiM=ray.rawM??ray.m;
    compare('mStrength','축상한 적용 전 비례 휨강도',phiM,'kN·m');
    compare('pmRatio','비례 휨 이용률',moment?moment/phiM:0,'');
  }
  const {compressionKN:P}=o.reference;
  for (const [i,x] of ['x','y'].entries()) {
    const [b,h]=i?[o.depthMm,o.widthMm]:[o.widthMm,o.depthMm];
    const k=o['k'+x],L=o.spanM*1000,cm=o['cm'+x],M=Math.abs(o.inputMoments[i]);
    const active=k*L/(.3*h)>Math.min(40,34-30*(cm-.6));
    const min=P*(.015+.00003*h);
    const ec=o.ec??8500*numeric.cbrt(o.fc+4),ig=b*h**3/12;
    const pc=Math.PI**2*.4*ec*ig/(1+o.betaDns)/(k*L)**2/1000;
    const delta=active?(P<.75*pc?Math.max(1,cm/(1-P/(.75*pc))):null):1;
    const moment=delta==null?null:delta*(active?Math.max(M,min):M);
    compare('min'+x,'최소 편심모멘트 '+x,min,'kN·m');
    compare('delta'+x,'비횡이동 확대 '+x,delta,'');
    const pu=roundedInput(audit,'Pu',P,'kN');
    if(pu)resolution(audit,'min'+x,[pu],pu.band.map(v=>v*(.015+.00003*h)));
    const id='actual'+x, row=o.printed?.[id];
    if (row) {
      const printed=Math.abs(row[0]);
      const a=auditFor({...o,printed:{[id]:[printed,...row.slice(1)]}},{});
      a.compare(id,'확대 모멘트 크기 '+x,moment,'kN·m');
      result.comparisons.push(...a.result.comparisons);
      columnMomentResolution(audit,{x,pu,k,cm,L,h,M,pc,active});
      if (Math.sign(o.inputMoments[i])!==Math.sign(row[0])) r.holds.push('최소 모멘트 또는 확대 시 부호 기준 확인');
    }
  }
  r.comparisons.push(...result.comparisons);
  if (r.capacity.worksheetCurve) attachWorksheetCurve(r.comparisons,r.capacity.worksheetCurve);
  return r;
}

export function rcReferences(rc,cache=new Map()) {
  return [...rc.beamCases.map(o=>referenceBeam(o,cache)),...rc.columnCases.map(referenceColumn)];
}

export function rcBeam(o,actions,cache) {
  const {result:r,check,hold}=auditFor({...o,method:'layered'},actions);
  const {widthMm:b,depthMm:h}=o;
  for (const [i,s] of o.stations.entries()) {
    const v=actions.stations[i],key=i+'.';
    const x=moment(o,s,cache);
    for (const [k,title,f] of [['top','상부','negativeKNm'],['bottom','하부','positiveKNm']]) {
      const a=x[k];
      check(key+k,s.name+' '+title,v[f],a.capacity,'kN·m','개별 철근 순수휨',a.status==='NOT_CHECKED'?a.status:null);
      if (positive(a.limit,a.strain)) check(key+k+'Et',title+' 인장변형률',a.limit,a.strain,'','휨');
      if (a.reason) hold(a.reason);
    }
    const q=shear(o,s,x,v);
    const deep=actions.clearM*1000<=4*h;
    if (deep) {
      hold('깊은 보 후보 · 작용면과 압축대, 비선형해석 또는 스트럿·타이 설계 필요');
      // The upper bound alone cannot be a design resistance. Preserve an
      // explicit unresolved check even if all necessary screens pass.
      const pitch=s.tie.spacingMm, extra=s.side;
      const spec={b,h,fc:o.fc,side:extra?.countPerFace??0,spacing:pitch};
      const using={tie:rebar(s.tie.bar),main:rebar(extra?.bar??s.top.bar),inset:extra?.centerMm??o.centerMm};
      const web=deepWeb(spec,using,'y',Math.min(x.top.d,x.bottom.d),pitch);
      const av=s.tie.legs*using.tie.areaMm2;
      const target=Math.min(web.maxSpacing,av/(.0025*b));
      (r.deep??=[]).push({position:s.name,clearM:actions.clearM,shearKN:v.shearKN,
        limitKN:web.phiLimitKN,overLimit:v.shearKN>web.phiLimitKN,verticalMm2:av,pitch,target,
        verticalLow:pitch>target,outerOnlyMm2:web.Av,needVerticalMm2:web.minAv,
        horizontal:extra?{pitch:web.horizontalSpacing,provided:web.Avh,required:web.minAvh,
          max:web.maxSpacing}:null,status:'NOT_CHECKED'});
    }
    check(key+'V',s.name+' 전단',v.shearKN,deep?null:q.capacity,'kN',
      deep?'깊은 보 조건부 상한 별첨':'양면 최소 유효깊이·축압축 증가 제외',deep||q.status==='NOT_CHECKED'?'NOT_CHECKED':null);
    if (!deep && !q.usedConcreteOnly) {
      check(key+'spacing','전단근 간격',s.tie.spacingMm,q.maxSpacing,'mm','배치');
      check(key+'minimum','최소 전단근',q.minAv,s.tie.legs*rebar(s.tie.bar).areaMm2,'mm²','배치');
    }
    const t=kdsTorsionThreshold({B:b/1000,H:h/1000,fck:o.fc,lambda:1,N:-v.torsionN,T:v.torsionKNm});
    if (v.torsionKNm>1e-7 && t.status!=='OK') hold('비틀림·전단 상호작용과 폐쇄근 확인');
    if (v.maxAxial>1e-5||v.weakKNm>1e-5) hold('약축과 축력 상호작용 별도');
  }
  r.status=r.checks.some(c=>c.status==='NG')?'NG':r.checks.some(c=>c.status==='NOT_CHECKED')?'NOT_CHECKED':r.holds.length?'REVIEW':'OK';
  return r;
}
