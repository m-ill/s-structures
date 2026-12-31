import {footingMinimumSteel} from '../foundation/footingMinimumSteel.js';
import {tensionControlLimit} from '../rc/kdsStrain.js';
import {resistance,shear} from './plateCommon.js';
import {auditFor,positive,rebar} from './precastCommon.js';

// One-metre, singly reinforced strip. Alternating bars are at the supplied
// pitch, not two independent full mats. The inner layer needs its actual
// supporting bar. The legacy worksheet uses a different depth convention.
function strip(input,worksheet) {
  const {depth,cover,fc,fy,bars,spacing,axis,crossBar}=input||{};
  const out={designTransferAllowed:false,status:'NOT_CHECKED',holds:[]};
  const hold=note=>{out.holds.push(note);return out;};
  if (!positive(depth,cover,fc,fy,spacing)||fc<18||fc>40||fy>600||
      !['minor','major'].includes(axis)||!Array.isArray(bars)||![1,2].includes(bars.length))
    return hold('매트 단면·철근·재료 입력 확인');
  const minor=axis==='minor';
  let b,cross=0;
  try {
    b=bars.map(rebar);
    if (minor) cross=rebar(crossBar).diameterMm;
  } catch {return hold('매트 철근 규격 및 교차근 확인');}
  const mean=k=>b.reduce((s,r)=>s+r[k],0)/b.length;
  const db=mean('diameterMm'),barArea=mean('areaMm2');
  const d=depth-cover-(minor&&worksheet?db+cross/2:cross+db/2);
  if (!positive(d-db/2)||b.some(r=>r.diameterMm>=spacing)) return hold('매트 유효깊이·철근 간격 확인');
  const area=barArea*1000/spacing;
  const min=footingMinimumSteel({width:1,thickness:depth/1000,fy,area:area/1e6,spacing:spacing/1000});
  const requiredArea=min.requiredArea*1e6;
  const maxSpacing=Math.min(min.maximumSpacing*1000,barArea*1000/requiredArea);
  const {mn,eps}=resistance(area,fc,fy,d);
  if (!positive(d,area,requiredArea,maxSpacing)||!Number.isFinite(mn+eps)) return hold('매트 산정 범위 확인');
  const controlled=eps>=tensionControlLimit(fy,200000);
  Object.assign(out,{d,area,requiredArea,maxSpacing,spacing10:Math.floor(maxSpacing/10+1e-10)*10,
    minimumStatus:min.status,strain:eps,moment:controlled?mn:null,shear:shear(fc,d)});
  if (min.status==='NG') out.status='NG';
  if (!controlled) hold('인장지배 범위 밖 · 변형률 적합 및 강도감소계수 확인');
  if (bars.length>1) hold('교대배근 평균 단면 · 실제 층위와 국부 간격 확인');
  return hold('1 m 띠단면 · 지점부 뚫림전단·정착·균열 별도');
}

export function pileMatStrip(input) {
  return strip(input,false);
}

export function comparePileMatTable(item) {
  item=item||{};
  const r=auditFor(item,{}), rows=[];
  r.result.rows=rows;
  r.hold('원표 대조용 깊이 · 실제 단면은 교차근과 시공 순서에 따라 별도 산정');
  const {spacings,entries,crossBar}=item;
  if (!Array.isArray(spacings)||!spacings.length||!Array.isArray(entries)||!entries.length) {
    r.hold('매트 대조표 입력 확인');
    return r.result;
  }
  for (const q of entries) {
    if (!q?.id||!Array.isArray(q.bars)) {r.hold('배근 조합 확인');continue;}
    const key=q.id, label=(q.axis==='major'?'주방향 ':'부방향 ')+q.bars.map(n=>'D'+n).join('+');
    const cases=spacings.map((spacing,j)=>{
      const v=strip({...item,axis:q.axis,bars:q.bars,spacing},true);
      r.compare(key+'.m'+j,label+' @'+spacing+' 휨',v.moment,'kN·m/m');
      return {spacing,area:v.area,moment:v.moment,minimumStatus:v.minimumStatus,d:v.d,spacing10:v.spacing10};
    });
    r.compare(key+'.spacing',label+' 최소 철근량 기준 최대 간격',cases[0].spacing10,'mm');
    rows.push({key,label,cases});
  }
  try {
    const d=item.depth-item.cover-rebar(crossBar).diameterMm/2;
    const V=positive(d,item.cover,item.fc)&&item.fc<=40?shear(item.fc,d):null;
    r.compare('shear','1 m 폭 콘크리트 전단강도',V,'kN/m');
    r.capacity.shear=V;
  } catch {r.hold('기준 철근 확인');}
  if (r.result.comparisons.some(c=>!c.match)) r.hold('매트 원표 차이 확인');
  return r.result;
}
