// Compact, offline review companion for the fixed public pilot.
// node tools/elastic/rc34-review-index.mjs RUN CHECKS NEW_FILE.html
// Add "pages" as the fourth argument for reports/rc34/index.html.
// Place danb.pdf, s40-danb.pdf and c675-danb.pdf in the same folder for the report links.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {stableHash} from '../../src/core/stableHash.js';
import {caseSection} from '../../src/design/rc31/rc34Magnification.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {offsetSummary} from '../../src/design/rc31/rc34OffsetStability.js';

const [run,checks,target,mode='local',...extra]=process.argv.slice(2);
assert.ok(run&&checks&&target?.endsWith('.html')&&!extra.length&&['local','pages'].includes(mode));
const primary=mode==='pages'?'../../verification/evidence/rc34/three-storey-danb.pdf':'./danb.pdf';
const variant=mode==='pages'?'../../verification/evidence/rc34/c675-danb.pdf':'./c675-danb.pdf';
const appendix=mode==='pages'?'../../verification/evidence/rc34/s40-danb.pdf':'./s40-danb.pdf';
const data=(folder,file)=>JSON.parse(readFileSync(join(folder,file+'.json'),'utf8'));
const {digest,...v}=data(run,'detail-review');
const model=extractProductModel(readFileSync(join(run,'detail-book.json'),'utf8'));
assert.equal(frameHash(model),v.sourceHash);
assert.equal(stableHash(v),digest);
assert.equal(v.sourceHash,'5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948');
assert.ok(v.external.matched&&v.selected===false&&!v.designTransferAllowed&&!v.summary.candidateBoundsMet);
const s=v.summary;
assert.deepEqual(s.eccentric,offsetSummary(model,v.baseSeismic));
assert.deepEqual([s.direct.NG,s.eccentric.endExcess,s.eccentric.overFive,s.pending.source,s.pending.computed,
 s.pending.open,s.pending.reclassified],[692,8,18,999,927,72,0]);

const stageNames={detail:'상세 후보',P:'P',T:'T',W:'W',J0:'J0',S40:'S40',C675:'C675'};
const variants=Object.keys(stageNames).map(key=>{
 const r=data(checks,'restraint-'+key),a=r.meshes[8],b=a.strength,c=a.eccentric;
 const u=b.amplification,w=c.amplification;
 assert.equal(r.trial,key);
 assert.ok(!r.selected&&!r.designTransferAllowed&&r.methodReviewRequired&&u.checked===702&&w.checked===624);
 if(key==='detail'){
  assert.equal(r.sourceHash,v.sourceHash);
  assert.equal(r.offsetComparison.verifiedReportAxes,1248);
  assert.equal(u.endsOverLimit.length,0);
  assert.equal(w.endsOverLimit.length,s.eccentric.endExcess);
  assert.deepEqual(r.direct.counts,s.direct);
  assert.deepEqual(r.linear.counts,s.linear);
 }
 const nominal=x=>x.endsOverLimit.filter(e=>e.memberId.startsWith('C')).length;
 const maximum=part=>r.sensitivity?Math.max(...r.sensitivity.counts.map(t=>t[part].overLimit)):null;
 return [stageNames[key],r.direct.counts.NG,r.linear.counts.NG,b.overFive,c.overFive,
  nominal(u),nominal(w),maximum('strength'),maximum('eccentric'),u.intervals,w.intervals,
  b.bothTiny+c.bothTiny,b.undefinedRatioEnds+c.undefinedRatioEnds,r.sensitivity?.linearZeros.length??null];
});
const round=(x,n=6)=>{assert.ok(Number.isFinite(x));return +x.toFixed(n);};
const mm=x=>round(1000*x,4);
const f=x=>round(x,7);
const ordered=(rows,j)=>rows.sort((a,b)=>b[j]-a[j]);
const groups={
 memberStrength:'부재 강도',columnService:'기둥 사용성',beamService:'보 사용성',
 baseStrength:'기초 강도',baseService:'기초 사용성',externalGround:'지반 자료'
};
const ends=v.baseSeismic.rows.flatMap(r=>r.axes.flatMap(a=>a.ends.filter(e=>e.overFive||e.overLimit).map(e=>
 [a.memberId,r.comboId,100*r.offset,a.axis,e.end,f(e.first),f(e.second),e.ratio==null?null:round(e.ratio),
  e.signReversed?'반전':'동일',e.overLimit?'1.4배 초과':'5%만 초과'])));
assert.equal(new Set(ends.filter(r=>r.at(-1)==='1.4배 초과').map(r=>r[0])).size,6);
const uniqueCases=initial=>new Set(v.cuts.detail.rows.filter(r=>r.memberId.startsWith(initial))
 .map(r=>r.memberId+'|'+r.comboId)).size;
assert.deepEqual([uniqueCases('C'),uniqueCases('B')],[314,378]);
const schedule=v.details.candidate.schedule;
const zones=v.cuts.detail.rows.map(r=>{
 const a=schedule.find(s=>s.id===r.memberId);
 return [r.memberId,r.comboId,r.axis,r.index,mm(r.start),mm(r.end),mm(r.x),round(r.excess,8),
  f(r.firstMoment),f(r.secondMoment),round(r.N,4),round(r.Vy,4),round(r.Vz,4),round(r.T,4),round(r.My,4),
  round(r.Mz,4),round(r.section),round(r.shearY),round(r.shearZ),round(r.torsion),
  r.end<a.start||r.start>a.end?'패널':'순경간'];
});
const ties=schedule.map(r=>[r.id,({joint:'패널',column:'기둥',beam:'보'})[r.kind],mm(r.start),mm(r.end),r.count,
 mm(r.spacing),r.proposed.ties,round(r.proposed.mass,2),mm(r.first),mm(r.last)]);
const joints=v.joints.joints.map(j=>[j.node,j.axis,j.cases,round(j.panel.envelope,3),round(j.panel.capacity,3),
 round(j.panel.ratio),round(j.relation.ratio),round(j.panel.tensionPlusShearRatio)]);
const bases=v.pressure.rows.map((r,i)=>{
 const a=v.option.service[i];
 for(const key of ['comboId','node','dxMm','dyMm'])assert.equal(a[key],r[key]);
 return [r.node,r.comboId,r.dxMm,r.dyMm,round(r.trialMinKPa,4),round(r.areaRatio*100,4),round(r.qMaxKPa,4),
  round(a.qMinKPa,4),round(a.qMaxKPa,4),r.partial?'부분 접촉':'전면 접촉'];
});
const open=v.ledger.rows.map(r=>[r.entityId.replace('foundation:',''),r.comboId,groups[r.group],
 r.computed?(r.pending==='DIRECT_NG_AND_METHOD_REVIEW'?'직접 NG':'방법 검토'):'외부 확인',
 r.checkId,r.missing.length?r.missing.join(', '):r.sourceReason]);
assert.deepEqual([ends.length,zones.length,ties.length,joints.length,bases.length,open.length],[18,1186,57,36,1560,999]);
assert.equal(open.filter(r=>r[3]==='외부 확인').length,72);
assert.equal(open.filter(r=>r[3]==='직접 NG').length,692);
assert.equal(zones.filter(r=>r.at(-1)==='패널').length,34);
const offsetForces=data(checks,'forces-detail'),offsetCuts=data(checks,'cuts-detail');
assert.equal(offsetForces.sourceHash,v.sourceHash);
assert.equal(offsetCuts.sourceHash,v.sourceHash);
assert.equal(offsetForces.designTransferAllowed,false);
assert.equal(offsetCuts.designTransferAllowed,false);
assert.equal(offsetForces.cutsSHA256,createHash('sha256').update(readFileSync(join(checks,'cuts-detail.json'))).digest('hex'));
assert.equal(offsetForces.comparisons,6024);
assert.equal(offsetCuts.rows.length,v.summary.eccentric.intervals);
assert.equal(offsetCuts.rows.filter(r=>r.physicalEnd).length,8);
const extraCuts=offsetCuts.rows.map(r=>[r.member,r.comboId,r.offset*100,r.axis,r.physicalEnd?'단부 1.4배 초과':'영점 포함',
 r.index,mm(r.start),mm(r.end),mm(r.x),round(r.excess,8),f(r.first),f(r.second),round(r.N,4),round(r.Vy,4),round(r.Vz,4),round(r.T,4),
 round(r.My,4),round(r.Mz,4),round(r.section),round(r.shearY),round(r.shearZ),round(r.torsion)]);
assert.ok(offsetCuts.rows.every(r=>r.met&&Boolean(r.firstZero)!==Boolean(r.physicalEnd)));
const fields=['distribution','punching','reinforcement','column-transfer','spacing','anchorage','depth','flexure','one-way-shear','overturning'];
const footing=v.option.checks.flatMap(p=>Object.values(p.records).flatMap(g=>g.rows.map(r=>{
 assert.deepEqual(r.open,[]);
 const ratios=fields.map(k=>r.ratios[k]);
 assert.ok(ratios.every(n=>n>=0&&n<=1)&&r.qmin>0);
 return [r.node,r.comboId,r.mode==='direct'?'직접 2차':'탄성 1차',r.offset*100,p.dxMm,p.dyMm,round(r.qmin,4),round(r.qmax,4),...ratios.map(x=>round(x))];
})));
assert.equal(footing.length,2040);
assert.equal(new Set(footing.map(r=>r.slice(0,6).join('|'))).size,2040);
const tiesTrial=data(checks,'tie-layout');
assert.equal(tiesTrial.fabricationApproved,false);
const extraTies=['base','s40'].flatMap((key,i)=>tiesTrial.books[key].proposals.map(p=>[
 i?'S40':'상세 후보',p.name,p.creditedLegs,p.levels,round(p.maxPitch,3),round(p.limit,3),round(p.ratio,5),
 round(p.minimum,3),round(p.kg,1),round(p.columnBarShift,3),round(p.terminalShortening,3),
 p.farCoreMargin,p.eligibleCT.map(q=>q.join(' 또는 ')).join(' / ')]));
const grids=['S40','C675'].flatMap(key=>{
 const grid=data(checks,'grid-'+key.toLowerCase());
 assert.equal(grid.sourceHash,data(checks,'restraint-'+key).sourceHash);
 assert.ok(grid.designTransferAllowed===false&&grid.soilApproved===false&&grid.fabricationApproved===false);
 return Object.entries(grid.options).map(([name,item])=>{
  const {size,detail:d,strength:h,supplemental:g}=item;
  assert.deepEqual([h.count,h.checks,g.count],[2040,10,1560]);
  return [key,name==='base'?'확폭':name==='d00'?'중앙 배치':'모서리 치수',...size,
   round(g.minKPa[0],3),round(g.maxKPa[0],3),g.partial,round(h.peakRatios.punching,4),
   round(h.peakRatios.distribution,4),round(d.extraApproach,3),
   d.fixedCenter??null,d.fixedEdge??null,round(d.extensionL,3),d.fixedExtension??null,round(d.bottom,3),
   g.affineOverOne];
 });
});
const problem=data(checks,'c675-mechanism');
assert.equal(problem.comparedAppCases,21);
const remaining=problem.runs.find(a=>a.divisions===8).rows.map(r=>[r.column,r.combo,r.component,
 f(r.firstKNm[0]),f(r.secondKNm[0]),round(r.ratio),f(r.excessKNm),f(r.incrementKNm),
 f(r.LHoddKNm),round(100*r.LHoddKNm/r.incrementKNm,2),f(r.firstKNm[1]),f(r.orthogonalMzIKNm[1])]);
const envelope=[],signedRows=[];
for(const key of ['detail','S40','C675']){
 const m=data(checks,'moments-'+key), cuts=data(checks,'signed-'+key);
 assert.equal(data(checks,'restraint-'+key).sourceHash,m.sourceHash);
 assert.equal(cuts.sourceHash,m.sourceHash);assert.equal(cuts.mesh,8);
 assert.equal(createHash('sha256').update(readFileSync(join(checks,'signed-'+key+'.json'))).digest('hex'),m.rowsSha256);
 for(const mesh of m.runs)for(const group of ['nominal','combined']){
  const x=mesh[group],d=x.signed,peak=x.amplification;
  envelope.push([stageNames[key],mesh.mesh,x.cases,x.failedMemberCases,x.controllingFailedMemberCases,
   d.controllingFailedMemberCases,d.intervals,d.overAxes,round(peak.value),x.overEnvelopeAxes,
   x.undefinedAxes,peak.member,peak.axis,mm(peak.x),round(100*x.nominalMaximumShare.value,2),
   x.eccentricMaximumShare?round(100*x.eccentricMaximumShare.value,2):null]);
 }
 for(const r of cuts.rows){
  assert.ok(r.met&&r.over);
  const origin={envelope:'포락 최대',tie:'공동 최대',each:'개별 최대'}[r.trialPeak];
  signedRows.push([stageNames[key],r.count,origin,r.member,r.axis,r.sign==='positive'?'정':'부',
   r.second[0],100*r.second[1],mm(r.x),mm(r.start),mm(r.end),f(r.firstKNm),f(r.secondKNm),
   f(r.excessKNm),...r.actions.map(f),round(r.section),round(r.shearY),round(r.shearZ),round(r.torsion)]);
 }
}
assert.deepEqual([extraTies.length,remaining.length,envelope.length,signedRows.length,grids.length],[8,4,18,1150,11]);
const datasets=[
 ['단부 초과','부재|강도 조합|편심 %|축|단|1차 kN·m|2차 kN·m|절댓값 배율|부호|구분',
  '편심 16조합의 기둥 1,152단 중 5% 초과 18곳입니다. 1.4배 초과 8곳이 포함됩니다. i단은 기둥 하단, j단은 상단입니다.',ordered(ends,7)],
 ['기본 692건','부재|강도 조합|축|구간|시작 mm|끝 mm|최대점 mm|초과 kN·m|1차 kN·m|2차 kN·m|N kN|Vy kN|Vz kN|T kN·m|My kN·m|Mz kN·m|단면비|전단 Y|전단 Z|비틀림비|위치',
  '부재·조합 692건을 구성하는 1,186구간입니다. 부재 번호를 누르면 i단 기준으로 초과 위치가 표시됩니다. 최대 초과점에서 동시에 작용하는 힘을 표시합니다. 축력은 압축이 음수입니다.',ordered(zones,7)],
 ['횡보강','부재·절점|구역|시작 mm|끝 mm|후프 단수|간격 mm|연결근 수|중량 kg|첫 위치 mm|끝 위치 mm',
  '시공 전 검토용 교대 배치안입니다. 배치 각도와 단부 정착, 제작 공차는 별도 확인해야 합니다.',ties],
 ['접합부','절점|방향|조합 수|전단 상계 kN|강도 kN|패널 전단비|기둥·보 비교비|인장층 가정비',
  '절점 18곳의 두 방향을 비교합니다. 전 주근과 불리한 전단을 함께 고려한 상계입니다. 실제 유효 철근, 슬래브 참여와 정착 상세 확인이 필요합니다.',ordered(joints,5)],
 ['기초 접촉','기초|허용응력 조합|Δx mm|Δy mm|전면 가정 최소 kPa|접촉 %|재평형 최대 kPa|확폭 최소 kPa|확폭 최대 kPa|기존 접촉',
  '3,178 mm 정방형과 X방향 4,240 mm 확폭안을 대조합니다. 6기초 × 52조합 × 5위치입니다. 접촉 결과만으로 지반 지지력·침하·활동을 승인할 수 없습니다.',bases.sort((a,b)=>a[4]-b[4])],
 ['미검토 사유','대상|조합|검토|남은 확인|원 판정 항목|보류 사유',
  '원본 미검토 999건 중 927건에 수치를 연결했습니다. 직접 NG 692건을 포함합니다. 나머지 72건은 지반 검토 54건과 이에 의존하는 종합 18건입니다.',open],
 ['보완안 비교','안|기본 2차 NG|기본 1차 NG|기본 5%|편심 5%|기본 1.4배|편심 1.4배|기본 E 표본 최대|편심 E 표본 최대|기본 구간|편심 구간|양쪽 미소|배율 미정|추가 영점 단부',
  '기둥 단부의 5% 및 1.4배 초과를 셌습니다. E 표본 최대는 지진력 99·99.9·99.99·100·100.01·100.1·101%와 1차 영점 재해석에서 나온 1.4배 초과 개수의 최댓값입니다. 미소 기준은 10⁻⁹ kN·m로, 공칭값에서 두 해석 모두 미소인 경우와 1차만 미소인 배율 미정을 구분합니다. 추가 영점은 하중을 바꿔 확인한 단부입니다. 표본 사이의 결과는 보증하지 않습니다.',variants],
 ['편심 초과 구간','부재|조합|편심 %|축|위치 구분|구간|시작 mm|끝 mm|최대점 mm|초과 kN·m|1차 kN·m|2차 kN·m|N kN|Vy kN|Vz kN|T kN·m|My kN·m|Mz kN·m|단면비|전단 Y|전단 Z|비틀림비',
  '추가 편심 16조합의 624건에 걸친 1,004구간입니다. 단부 8곳과 1차 영점을 포함하는 996구간의 최대 초과점에서 단면력 6,024개를 OpenSees와 대조했습니다.',ordered(extraCuts,9)],
 ['기초 강도','기초|조합|해석|편심 %|Δx mm|Δy mm|최소 kPa|최대 kPa|철근 분포|뚫림|철근량|기둥력 전달|간격|정착|깊이|휨|1방향 전단|합력 위치',
  '원 상세의 폭 4,240 mm 확폭안입니다. 6기초 × 강도 34조합 × 5위치 × 해석법 2종입니다. 철근 분포 이후는 검토비이며 합력 위치만으로 전도 안전율을 판정할 수 없습니다.',ordered(footing,9)],
 ['배치 비교','모델|배치안|인정 다리|단수|최대 피치 mm|상한 mm|구속비|최소 여유 mm|중량 kg|기둥근 이동 mm|보근 단축 mm|심부 도달 여유 mm|유효 연결근 조합',
  '기둥·패널에서 각 방향에 인정하는 다리 수를 바꿔 비교합니다. 실제 연결근 6개는 유지합니다. 단부 336곳 모두 심부 반대면 도달 여유가 없습니다. 변경안은 제작 전 검토용입니다.',extraTies],
 ['기초 치수','안|변경|X mm|Y mm|두께 mm|허용조합 최소 kPa|허용조합 최대 kPa|부분 접촉|뚫림비|분포비|재생성 mm|중심 기준 mm|끝 기준 mm|하부 연장 mm|끝 기준 연장 mm|수직 여유 mm|선형 전단장 1 초과',
  '각 치수에서 강도 2,040행과 접촉압 1,560행을 따로 검산했습니다. 재생성·중심·끝 기준은 상부 이격의 잔여 길이입니다. 음수는 부족합니다. 지반과 마찰, 시공 허용오차는 미확인입니다.',grids],
 ['방향별 휨','모델|조합 수|산정 위치|부재|축|부호|2차 지배 조합|편심 %|최대점 mm|시작 mm|끝 mm|1차 크기 kN·m|2차 크기 kN·m|초과 kN·m|N kN|Vy kN|Vz kN|T kN·m|My kN·m|Mz kN·m|단면비|전단 Y|전단 Z|비틀림비',
  '같은 단면의 정·부 휨 포락을 별도로 비교했습니다. 34조합은 기본 18조합을 포함합니다. 8분할 OpenSees에서 방향별 최대 초과점과 공동 지배, 각 조합이 1차 포락의 1.4배를 넘는 구간의 최대 초과점을 각각 검산했습니다. 위치는 중복될 수 있습니다. 검토비는 해당 점의 값입니다.',signedRows],
 ['포락 비교','모델|분할|조합 수|원 초과|절댓값 지배|부호별 지배|부호별 초과 구간|해당 축|절댓값 포락 최대비|절댓값 1.4배 초과 축|미소 축|최대비 부재|축|위치 mm|기본 점유율 %|편심 점유율 %',
  '같은 부재·위치·축에서 조합 전체의 최댓값을 비교합니다. 지배는 원 초과 중 2차 포락을 만드는 부재·조합 수이며 동률을 포함합니다. 점유율은 원 초과 구간에서의 최대 절댓값 비중입니다. 이 비교로 같은 조합의 확대 판정을 바꾸지 않습니다.',envelope],
 ['C675 잔여 4건','기둥|강도 조합|단부|1차 kN·m|2차 kN·m|증폭비|5% 초과 kN·m|증가분 kN·m|비대칭 기여 kN·m|기여율 %|1차 j단 kN·m|직교 2차 kN·m',
  'C675 기둥에서 5% 초과가 남은 단부입니다. 단부 1.4배 초과는 0건입니다. 8분할로 1층과 3층의 활하중 비대칭 축력과 지진 횡변형이 증가분에 미친 영향을 분해했습니다. 원 활하중은 유지합니다.',remaining]
];
for(const [,header,,rows] of datasets){
 const n=header.split('|').length;
 assert.ok(rows.every(r=>r.length===n&&r.every(x=>typeof x==='string'||Number.isFinite(x)||x===null)));
}
const encoded=JSON.stringify(datasets).replaceAll('<','\\u003c');
const html=`<!doctype html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'">
<title>3층 RC 검토표 · S-Structures</title>
<style>
:root{color-scheme:light;--line:#d6e0e2;--ink:#142f3b;--teal:#006f69;--warm:#a84013}
*{box-sizing:border-box}body{margin:0;background:#f3f6f7;color:var(--ink);font:15px/1.55 "Malgun Gothic",system-ui,sans-serif;word-break:keep-all}
main{width:min(1440px,96%);margin:26px auto}header,.band,.row,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{border-bottom:2px solid #0e4d57;padding-bottom:16px}h1,h2,p{margin:0}h1{font-size:28px;letter-spacing:-1px}h2{font-size:19px}
small,.muted{color:#49616d;font-size:13px}b{font-weight:700}a{color:var(--teal);font-weight:700;text-underline-offset:4px}
.mark{font-weight:700;letter-spacing:1.2px;color:var(--teal);font-size:12px}.warn{color:var(--warm);font-weight:700}
.band{justify-content:flex-start;margin:18px 0;background:#ffefe4;padding:11px 15px;border-left:4px solid #b54e1a;font-size:14px}
.nums{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
.nums div,section{border:1px solid var(--line);background:white;border-radius:8px}
.nums div{padding:13px 18px;display:grid;gap:2px}.nums strong{font-variant-numeric:tabular-nums;font-size:28px;line-height:1.3}
nav{justify-content:flex-start;gap:6px;margin:0 0 10px}button,input,select{font:inherit;border:1px solid #b8c9cc;border-radius:6px;background:#fff;color:inherit;padding:8px 12px;min-height:40px}
button{cursor:pointer;font-weight:600}button:hover:not(:disabled){border-color:var(--teal);background:#e6f4f4;color:#0e454d}
button:disabled{cursor:default;opacity:.5}button[aria-pressed=true]{background:#084e58;color:white;border-color:#084e58}
:focus-visible{outline:3px solid #3280ce;outline-offset:2px}
.bar{padding:17px 18px 12px}.bar p{margin:6px 0 12px;max-width:1080px}.row{gap:8px;justify-content:flex-start}.row *{font-size:14px}
input{width:min(290px,100%)}#count{margin-left:auto;font-weight:700;color:var(--teal)}
#wrap{max-height:53vh;min-height:120px;overflow:auto;border-block:1px solid var(--line)}
table{border-spacing:0;border-collapse:separate;width:100%;text-align:right;white-space:nowrap;font-size:13px;font-variant-numeric:tabular-nums}
td,th{padding:10px 14px;border-bottom:1px solid #e2e9eb;background:white}
th{position:sticky;top:0;z-index:2;font-weight:700;background:#e9f1f3;text-align:right}
th:first-child,td:first-child{position:sticky;left:0;text-align:left;border-right:1px solid var(--line);font-weight:700;z-index:1}
th:first-child{z-index:3}tr:nth-child(even) td{background:#f8fafb}tr:hover td{background:#edf8f6}
th button{background:none;border:0;padding:0;font-size:13px;min-height:21px;border-radius:2px}
td.flag{color:var(--warm);font-weight:bold}.bottom{justify-content:flex-end;padding:10px 15px}.bottom span{margin-right:auto}
footer{padding:14px 3px}summary{cursor:pointer;margin-bottom:5px;font-weight:700}code{overflow-wrap:anywhere;word-break:break-all}
.sectionLink{padding:0;min-height:24px;background:transparent;color:var(--teal);border:0;text-decoration:underline;text-underline-offset:3px}
#station{padding:10px 18px 12px;background:#f3f9f9;border-top:1px solid var(--line)}
.member{margin:15px 18px 11px;height:7px;position:relative;background:#c1d5dc}
.member:before,.member:after{position:absolute;top:-7px;font-size:12px;font-weight:bold}
.member:before{content:'i';left:-15px}.member:after{content:'j';right:-15px}
.member span,.member b{position:absolute;top:0;min-width:2px;height:7px;background:var(--warm)}
.member b{top:-5px;width:2px;height:17px}
tr.selected td{background:#e8f5f3!important}
@media(max-width:780px){main{margin:16px auto;width:94%}.nums{grid-template-columns:1fr 1fr;gap:8px}
 .nums div{padding:10px}.nums strong{font-size:24px}.nums small{font-size:12px}h1{font-size:22px}.bar{padding:12px}nav button{font-size:14px;padding:6px 9px}
 #count{margin-left:0}#wrap{max-height:62vh}td,th{padding:8px 11px}}
</style></head>
<body><main>
<header><div><div class="mark">S-STRUCTURES &nbsp; / &nbsp; RC 34</div><h1>3층 철근콘크리트 골조 검토표</h1></div>
<div class="row"><a href="${primary}">단비 계산서 31쪽 ↗</a><a href="${appendix}">S40 비교 부록 5쪽 ↗</a><a href="${variant}">C675 검산 부록 5쪽 ↗</a></div></header>
<div class="band"><b class="warn">설계 전달 보류</b>이 예제는 시공용으로 승인되지 않았습니다. 부재 초과, 지반 자료와 상세 검토가 남아 있습니다.</div>
<div class="nums">
<div><span>기본 2차 해석 NG</span><strong class="warn">692 / 702</strong><small>기둥 314건 · 보 378건</small></div>
<div><span>기본 단부 1.4배 초과</span><strong>0곳</strong><small>1차 영점을 포함한 1,186구간 초과</small></div>
<div><span>편심 단부 1.4배 초과</span><strong class="warn">8곳</strong><small>별도 16조합 · 기둥 6개</small></div>
<div><span>미검토 중 계산 보충</span><strong>927 / 999</strong><small>외부 자료 대기 72건 · 승인 전환 0건</small></div>
</div>
<nav id="nav" aria-label="결과 선택"></nav>
<section aria-labelledby="heading">
<div class="bar"><h2 id="heading"></h2><p id="hint"></p>
<div class="row"><input type="search" id="search" aria-label="결과 검색" placeholder="부재·조합·사유 검색">
<select id="filter" aria-label="유형 필터"></select><button id="clear">초기화</button><button id="csv">검색 결과 CSV 저장</button>
<span id="count" role="status"></span></div></div>
<div id="station" hidden aria-live="polite"></div>
<div id="wrap" tabindex="0" role="region" aria-label="검토표 가로 스크롤">
<table aria-labelledby="heading"><thead id="thead"></thead><tbody id="tbody"></tbody></table></div>
<div class="row bottom"><span id="page"></span><button id="prev">이전</button><button id="next">다음</button></div></section>
<footer class="muted"><details><summary>판정 기준과 원본 확인</summary>
<p>1.4배는 같은 부재·축·위치에서 절댓값을 비교했습니다. 5%는 기둥 단부의 횡구속 검토 조건입니다. 1차 영점 이동은 수치 검토로 분리하되 원판정을 유지합니다. 화면은 표시 자릿수에서 반올림하며 실제 판정은 저장된 원값을 사용합니다.</p>
<p>검증용 공개 모델 · 골조 SHA-256 <code>${v.sourceHash}</code></p>
<p>상세 검토 SHA-256 <code>${digest}</code></p></details></footer></main>
<script type="application/json" id="spans">${JSON.stringify(Object.fromEntries(model.members.map(m=>[m.id,mm(caseSection(model,m).length)])))}</script>
<script type="application/json" id="data">${encoded}</script>
<script>
'use strict';
const sets=JSON.parse(document.getElementById('data').textContent), get=id=>document.getElementById(id);
const el=(tag,content)=>{const t=document.createElement(tag);t.textContent=content;return t};
const typeIndex=[9,20,1,1,9,3,-1,4,2,0,0,0,0,1], size=50;
let index=0, sorted=-1, direction=1, page=0;
const focusRegion=get('station');
const spans=JSON.parse(document.getElementById('spans').textContent);
function inspect(row){
 const geometry={1:[0,1,2,4,5,6],7:[0,1,3,6,7,8],11:[3,6,4,9,10,8]}[index];
 if(!geometry||!row){focusRegion.hidden=true;return}
 const [id,caseId,axis,from,to,at]=geometry.map(i=>row[i]);
 const L=spans[id];
 const number=x=>Number(x.toFixed(4)).toLocaleString('ko-KR',{maximumFractionDigits:4});
 const title=el('strong',id+' · '+caseId+' · '+axis+'   /   '+number(L)+' mm');
 const line=el('div','');
 line.className='member';
 const windowMark=el('span','');
 windowMark.style.left=(100*from/L)+'%';
 windowMark.style.width=(100*(to-from)/L)+'%';
 const peak=el('b','');
 peak.style.left=(100*at/L)+'%';
 line.append(windowMark,peak);
 const note=el('div','i단에서 '+number(at)+' mm  ·  초과 범위 '+number(from)+' ~ '+number(to)+' mm  ·  폭 '+number(to-from)+' mm');
 note.className='muted';
 focusRegion.replaceChildren(title,line,note);focusRegion.hidden=false;
}
const route=['ends','zones','ties','joints','pressure','open','trials','offsets','footing','bars','grid','signed','envelopes','c675'];
function go(i){
 select(i);
 if(location.hash!=='#'+route[i])location.hash=route[i];
}
function fromLink(){select(Math.max(0,route.indexOf(location.hash.slice(1))))}
window.addEventListener('hashchange',()=>{if(location.hash!=='#'+route[index])fromLink()});
const labels=sets.map(([title],i)=>{const b=el('button',title);b.onclick=()=>go(i);get('nav').append(b);return b});
function select(i){
 index=i; sorted=-1; page=0; get('search').value='';
 labels.forEach((b,k)=>b.setAttribute('aria-pressed',k===i?'true':'false'));
 const [title,,note,rows]=sets[i];
 get('heading').textContent=title;get('hint').textContent=note;
 const f=get('filter'),j=typeIndex[i];f.hidden=j<0;f.replaceChildren(new Option('모든 유형',''));
 if(j>=0)for(const name of new Set(rows.map(r=>r[j])))f.add(new Option(name,name));
 get('wrap').scrollLeft=0;render();
}
function render(){
 const [,header,,raw]=sets[index], terms=get('search').value.trim().toLowerCase().split(/\\s+/), kind=get('filter').value;
 const rows=raw.filter(r=>(!kind||r[typeIndex[index]]===kind)&&terms.every(t=>r.join(' ').toLowerCase().includes(t)));
 const n=rows.length, total=Math.max(1,Math.ceil(n/size));page=Math.max(0,Math.min(page,total-1));
 get('count').textContent=n.toLocaleString('ko-KR')+' / '+raw.length.toLocaleString('ko-KR')+'건';
 if(sorted>=0)rows.sort((a,b)=>{
  const x=a[sorted],y=b[sorted];if(x===y)return 0;if(x===null)return 1;if(y===null)return -1;
  return direction*(typeof x==='number'?x-y:x.localeCompare(y,'ko',{numeric:true}));
 });
 const csv=get('csv');
 csv.disabled=n===0;
 csv.onclick=()=>{
  const quote=x=>{
   if(typeof x==='number')return String(x);
   const raw=String(x??'');
   const safe=/^[\\s]*[=+@-]/.test(raw)?"'"+raw:raw;
   return '"'+safe.replaceAll('"','""')+'"';
  };
  const records=[header.split('|'),...rows].map(r=>r.map(quote).join(',')).join('\\r\\n');
  const link=el('a','');
  link.download='RC34-'+sets[index][0]+'-'+rows.length+'.csv';
  const uri=URL.createObjectURL(new Blob(['\\uFEFF',records,'\\r\\n'],{type:'text/csv;charset=utf-8'}));
  link.href=uri;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(uri),30000);
 };
 const heading=el('tr','');get('thead').replaceChildren(heading);
 header.split('|').forEach((name,i)=>{
  const cell=el('th',''),active=sorted===i;cell.scope='col';
  if(active)cell.setAttribute('aria-sort',direction===1?'ascending':'descending');
  const b=el('button',name+(active?(direction===1?' ↑':' ↓'):''));
  b.onclick=()=>{direction=active?-direction:1;sorted=i;page=0;render();get('thead').querySelectorAll('button')[i].focus()};
  cell.append(b);heading.append(cell);
 });
 inspect(rows[page*size]);
 get('tbody').replaceChildren(...rows.slice(page*size,(page+1)*size).map(row=>{
  const t=el('tr','');for(const val of row){const cell=el('td',val??'—');
   if(t.children.length===(index===11?3:0)&&[1,7,11].includes(index)){
    const b=el('button',String(val));b.title='이 부재의 초과 위치 보기';b.className='sectionLink';
    const choose=()=>{inspect(row);for(const entry of get('tbody').children)entry.classList.toggle('selected',entry===t)};
    if(row===rows[page*size])t.className='selected';
    b.onclick=choose;cell.replaceChildren(b);
   }
   if(['1.4배 초과','직접 NG','외부 확인','부분 접촉','단부 1.4배 초과'].includes(val))cell.className='flag';t.append(cell);
  }return t;
 }));
 get('page').textContent=n?(page+1)+' / '+total+' 페이지':'일치하는 결과가 없습니다';
 get('prev').disabled=!page;get('next').disabled=page+1>=total;get('wrap').scrollTop=0;
}
get('prev').onclick=()=>{page--;render()};get('next').onclick=()=>{page++;render()};
get('clear').onclick=()=>select(index);get('filter').onchange=get('search').oninput=()=>{page=0;render()};
fromLink();
</script></body></html>`;
assert.doesNotMatch(html,/NaN|undefined|Infinity/);
writeFileSync(target,html,{flag:'wx'});
console.log(JSON.stringify({sha256:stableHash(v),sections:datasets.map(r=>r[3].length),bytes:Buffer.byteLength(html)}));
