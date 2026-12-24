// Print the numerical comparisons as a DANB appendix, separately from
// the selected model. Use a verified RC34 evidence folder and a new path.
// node tools/elastic/rc34-c675-appendix.mjs verification/evidence/rc34 NEW_DIR
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {DANB_TEMPLATE,framePages,standaloneReport,header,cover,keyValues,table,note,esc} from '../../src/report/danb/reportKit.js';
import {verifyTrialStudies} from './rc34-verify-trials.mjs';
import {verifySupplements} from './rc34-verify-supplements.mjs';

const [folder,out,...rest]=process.argv.slice(2);
assert.ok(out&&rest.length===0);
const file=id=>readFileSync(join(folder,id));
const json=id=>JSON.parse(file(id+'.json'));
const sha=id=>createHash('sha256').update(file(id)).digest('hex');
const run={sourceHash:'5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948'};
const trialHashes={detail:run.sourceHash,C675:'9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3',...{"P":"11108a4337a04f6b585beb53ad72f0762f226cd2c0ecd7186ca42ec53288f97d","T":"c32254a2d2e8b5941e947f7a53d9b0887ead7a9eb1ed0c5ba2344ad607897372","W":"bbc152135fae54cb14c02106d0c8261d75d01be22a1f3ebd2f8312449734ca8e","J0":"82f3e48e7b7191d62195992bb160cd5d05d78dc68d135e3ede722cbf81b4acda","S40":"8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358"}};
const positive=(n,max)=>assert.ok(Number.isFinite(n)&&n>=0&&n<=max);
const near=(a,b,t=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=t);
const isHash=s=>assert.match(s,/^[0-9a-f]{64}$/);
verifyTrialStudies({json,sha,trialHashes,positive,near,isHash});
verifySupplements({json,trialHashes,positive,near,isHash});
const format=(n,d=4)=>{assert.ok(Number.isFinite(n));return n.toFixed(d);};
const fm=(n,d=4)=>Number(format(n,d));
const mm=n=>fm(n*1000,3);
const label=key=>key==='detail'?'원 상세':key;
const title='3층 RC 골조의 2차 휨과 상세 검산';
const status='검토용 · 설계 이관 차단';
const pag=(i,name,ref=status)=>header(i,name,ref);
const body=[];
const labelAt=(x,y,value,colour='#263842',anchor='start',size=12)=>
 '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+colour+'" text-anchor="'+anchor+'">'+esc(value)+'</text>';
const line=(x,y,u,v,colour='#c7d1d6',width=1,dash='')=>
 '<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" stroke="'+colour+'" stroke-width="'+width+'" stroke-dasharray="'+dash+'"/>';
const box=(x,y,w,h,colour,edge='none')=>
 '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+colour+'" stroke="'+edge+'"/>';
const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
function diagram(name,height,draw){
 return '<svg width="100%" style="display:block;margin:12px 0" viewBox="0 0 690 '+height+
  '" role="img" aria-label="'+esc(name)+'" xmlns="http://www.w3.org/2000/svg">'+
  box(.5,.5,689,height-1,'#f8fafb','#cbd5da')+draw+'</svg>';
}

const s=json('c675-review'),b=json('c675-joints'),m=json('c675-mechanism'),q=s.placement;
const grid=json('grid-c675'),placements=Object.values(grid.options);
const keyset=['detail','S40','C675'];
const methods=keyset.map(n=>json('restraint-'+n));
const envelopes=keyset.map(n=>json('moments-'+n));
const sci=json('scipy').models;
const r=methods[2],t=m.runs.find(r=>r.divisions===8);
const blue='#15566e',red='#a13a22',gold='#bf7444',ink='#334c59';
const records=methods.map(u=>u.meshes[8]);
const comp=(i,j)=>envelopes[i].runs.find(r=>r.mesh===8)[j?'combined':'nominal'];
function ends(){
 let g=labelAt(18,22,'기둥 단부 모멘트 5% 초과  ·  개수',blue)+
  box(407,12,12,10,blue)+labelAt(427,22,'기본 18조합',ink)+
  box(540,12,12,10,gold)+labelAt(560,22,'편심 16조합',ink);
 records.forEach((d,i)=>{
  const a=d.strength.overFive,c=d.eccentric.overFive,y=37+42*i;
  g+=labelAt(18,y+20,label(keyset[i]),ink)+line(103,y-2,103,y+31);
  for(const [j,k] of [a,c].entries()){
   g+=box(103,y+j*16,k*28,12,j?gold:blue)+labelAt(111+k*28,y+j*16+11,k,j?red:blue);
  }
 });
 return diagram('원 상세 및 두 후보 단부 증가율 비교',169,g);
}
body.push(cover({title,badge:'RC34 검산',project:'3층 RC 공개 예제',key:'시험안',value:'C675 · 미채택',
 big:[['기본 위치별 NG',s.direct.NG+' / 702','건','강도 18조합 · 기둥 18개 · 보 21개'],
 ['편심 단부 1.4배 초과',methods[0].offsetComparison.overLimit.length+' → '+r.offsetComparison.overLimit.length,'건','기둥 660 → 675 mm와 층별 보 변경']],
 sub:[['기본 5% 초과',records[2].strength.overFive,'건','기둥 단부'],['편심 5% 초과',s.eccentric.overFive,'건','기둥 단부'],
 ['미검토',s.pending.source,'건','상세 후보와 동수'],['수치 연결',s.pending.computed,'건','NG 포함'],['보류',s.pending.open,'건','기초와 지반']]})+
 pag(1,'보완안에 따른 반응','KDS 14 20 20 · 4.4.2 / 4.4.5')+
 note('단부의 증가율은 줄었지만 부재 내부에 같은 조합의 1.4배 초과가 남습니다. 원래 판정을 유지하고 설계 이관을 차단합니다.',true)+
 table(['모델','기본 NG','기본 1.4배 단부','편심 1.4배 단부','기본 구간','편심 구간'],records.map((d,i)=>[
 label(keyset[i]),methods[i].direct.counts.NG,d.strength.amplification.endsOverLimit.length,d.eccentric.amplification.endsOverLimit.length,
 d.strength.amplification.intervals,d.eccentric.amplification.intervals]))+
 ends()+
 pag(2,'C675 단면과 해석 입력','폭 × 높이  mm')+
 table(['층','기둥','X방향 보','Y방향 보','층고'],[
 ['1층','675 × 675','260 × 820','260 × 665','3,600'],['2층','675 × 675','274 × 820','265 × 665','3,000'],
 ['3층','675 × 675','274 × 840','266 × 680','3,000']])+
 keyValues([['콘크리트','골조와 기초 40 MPa · 단면 변경에 따라 자중과 강성 재계산'],
 ['해석 단계','기본 21조합과 추가 편심 16조합을 1차와 직접 2차로 각각 해석'],
 ['조건 변화','지진력을 0.99~1.01배로 바꾼 '+r.sensitivity.counts.length+'개 표본에서도 기본 5% 초과 4건, 편심 0건'],
 ['모델 해시',s.sourceHash]])+
 note('공개 예제의 수치 비교입니다. 5% 검사는 기둥의 횡구속 가정과 관련되며, 부재의 1.4배 확대 제한 및 단면 강도와 구분합니다.'));

function station(){
 const ex=sci[0].native[1].signed.positions.insidePeaks[0];
 const lo=mm(ex.startM),hi=mm(ex.endM),at=mm(ex.xM);
 const u=n=>76+530*(n-lo)/(hi-lo);
 return diagram('BX11 순경간 최대 초과 구간 확대도',152,
  labelAt(16,22,ex.member+'  ·  '+ex.axis+' 부방향  /  i단에서 거리  mm',blue)+
  labelAt(672,22,'공동 지배  '+ex.secondCases.join('  ·  '),ink,'end')+
  box(76,60,530,11,'#d6e4e8')+line(76,65.5,606,65.5,red,3)+
  line(76,51,76,81,blue)+line(606,51,606,81,blue)+
  dot(u(at),65.5,5,red)+labelAt(u(at),49,'최대 '+at,red,'middle')+
  labelAt(76,100,lo,ink,'middle')+labelAt(606,100,hi,ink,'middle')+
  labelAt(345,100,'구간 폭 '+format(1000*(ex.endM-ex.startM),3)+' mm',blue,'middle')+
  labelAt(345,133,'같은 단면의 2차 부방향 최대 '+format(ex.signedSecondKNm,6)+'   /   절댓값 최대 '+format(ex.absoluteSecondKNm,6)+'  kN·m',ink,'middle'));
}
body.push(pag(3,'692건의 위치와 정·부 휨','기둥 660 mm 원 상세 · C675 비교')+
 note('같은 조합·축·위치의 1차와 2차 모멘트를 먼저 대조했습니다. 그다음 같은 단면에서 조합 전체의 최대 절댓값과 정·부 방향별 최대값을 별도로 구했습니다. 두 포락이 같은 조합에서 발생할 필요는 없습니다.')+
 table(['모델','조합 수','기존 초과','절댓값 지배','방향별 단독','공동만','방향별 구간','순경간 안'],
 sci.flatMap(z=>z.native.map((a,j)=>[z.model,a.cases,comp(z.model==='C660'?0:2,j).failedMemberCases,
  comp(z.model==='C660'?0:2,j).controllingFailedMemberCases,a.signed.soleSomewhere,a.signed.onlyShared,a.signed.intervals,a.signed.positions.inside])))+
 note('지배는 원 초과 구간 안에서 해당 조합이 2차 휨의 최대값을 만드는 부재·조합 수입니다. 34조합에는 18조합이 포함됩니다. 같은 행과 구간을 더하지 않습니다. 순경간 안 78곳은 보 42곳과 기둥 36곳입니다.')+
 station()+
 pag(4,'외부 해석과 동시 단면력 검산','OpenSees 3.8.0 · 8분할')+
 table(['모델','조합 수','절댓값 포락 최대비','방향별 구간','동률 추가','개별 최대','단면비','전단비'],envelopes.flatMap((e,i)=>['nominal','combined'].map((g,j)=>{
  const a=comp(i,j),v=e.sectionChecks[g],u=v.individual.maximum;
  return [label(keyset[i]),a.cases,format(a.amplification.value,6),a.signed.intervals,v.ties.stations,v.individual.stations,
   format(u.section.ratio,5),format(Math.max(u.shearY.ratio,u.shearZ.ratio),5)];
 })))+
 note('방향별로 1차·2차 포락의 1.4배 초과가 최대인 위치와 동률인 모든 조합을 확인했습니다. 각 조합이 1차 방향별 포락의 1.4배를 넘는 구간도 별도로 나눠 최대 초과점마다 동시 축력·휨·전단·비틀림을 계산했습니다. 표의 단면비와 전단비는 개별 최대점들에서 가장 큰 값입니다.')+
 keyValues([['영점 판단','최대 초과점마다 같은 방향의 1차 포락이 10⁻⁹ kN·m 이하 · 영점은 분모에서 제외'],
 ['분할 대조','OpenSees 4·8·12분할과 독립 계산의 앱 분할 및 4·6·8분할 · 두 모델의 방향별 구간 수 일치'],
 ['한계','검산한 위치의 단면비는 전 구간 상한이 아닙니다. 다른 조합의 단면력을 섞어 설계하지 않습니다.']])+
 note('조합별 1.4배 한계는 유지합니다. 포락 비교만으로 기준 적용, 횡구속 또는 설계 적합성을 판정하지 않습니다.',true));

function mechanism(){
 let g=labelAt(16,22,'단부 My 증가분의 분해  /  기둥 하단',blue)+
  box(405,12,13,10,red)+labelAt(426,22,'활하중과 EX',ink)+
  box(545,12,13,10,'#93b4be')+labelAt(567,22,'나머지 합',ink);
 t.rows.forEach((p,i)=>{
  const f=p.LHoddKNm/p.incrementKNm,top=40+32*i;
  g+=labelAt(16,top+13,p.column+'  ·  '+p.combo,ink)+box(165,top,432,17,'#93b4be')+
   box(165,top,432*f,17,red)+labelAt(665,top+13,format(100*f,2)+'%',red,'end');
 });
 return diagram('활하중의 비대칭 축력과 지진 변형의 기여',180,g);
}
body.push(pag(5,'기본 5% 초과가 남은 기둥 4개','C675 · 기둥 My-i · kN·m')+
 note('해당 기둥의 두 단부에서 1차 My의 부호가 같습니다. 네 건에는 기둥 길이 안의 1차 영점 이동으로 설명할 수 없는 증가분이 있습니다.',true)+
 table(['기둥','조합','1차 하단','1차 상단','2차 하단','2차 / 1차','5% 초과량'],
 t.rows.map(a=>[a.column,a.combo,...a.firstKNm.map(n=>format(n,6)),format(a.secondKNm[0],6),format(a.ratio,5),format(a.excessKNm,6)]))+
 mechanism()+
 note('1·2층 외측 X보의 원래 활하중은 각각 '+format(m.liveKNPerM.BX10,4)+'와 '+format(m.liveKNPerM.BX12,4)+' kN/m입니다. 이 차이를 유지했습니다. 비대칭 활하중이 만드는 축력장과 횡방향 지진 변형의 상호작용을 계산했습니다.')+
 keyValues([['계산 방식','수렴한 축력장의 기하강성과 변형을 각각 고정·활·지진하중 성분으로 분해'],
 ['의미','부호가 있는 기여량을 단부 증가분으로 나눈 비율입니다. 별도 2차 해석을 선형 합산하지 않습니다.'],
 ['대조 범위','4·6·8분할에서 각각 단부 1,512개 · 앱의 원래 분할과 21개 조합 대조']])+
 pag(6,'수렴과 설계 조건을 분리한 판정','KDS 14 20 20 · 4.4')+
 table(['해석 분할','기본 5% 초과','편심 5% 초과','기본 1.4배 단부','편심 1.4배 단부'],Object.entries(r.meshes).map(([n,a])=>[
 n,a.strength.overFive,a.eccentric.overFive,a.strength.amplification.endsOverLimit.length,a.eccentric.amplification.endsOverLimit.length]))+
 keyValues([['변위·모멘트','직접 해석과 OpenSees의 기본 단부 모멘트 최대차 '+r.centredComparison.absoluteMax.endMomentKNm.toExponential(3)+' kN·m'],
 ['사용 제한','횡구속 조건과 유효길이, 단면 강성, 편심 및 개별 조합의 1.4배 한계를 확인해야 합니다.']])+
 note('단부의 5% 초과와 같은 위치의 1.4배 초과는 서로 다른 검사입니다. 작은 절대량도 초과 건수에 포함합니다.'));
const full=b.modes.direct.fullStrength;
function legs(){
 let g=labelAt(17,23,'D10 횡보강 구속철근량  ·  피치 70 mm 가정',blue)+labelAt(669,23,'요구량 / 제공량',ink,'end');
 for(const i of [2,3,4,5]){
  const y=40+(i-2)*31,p=b.legs[i];
  g+=labelAt(17,y+12,i+'다리',ink)+box(90,y,220*p.ratioAt70,15,p.ratioAt70>1?red:blue)+
   labelAt(666,y+12,format(p.ratioAt70,4),p.ratioAt70>1?red:blue,'end');
 }
 return diagram('인정 다리 수에 따른 철근량 요구비',188,g+line(310,32,310,163,ink,1.5,'4 3')+labelAt(310,179,'한계 1.0',ink,'middle'));
}
body.push(pag(7,'기둥 횡보강과 패널 간격','C675 · 제작도 승인 보류')+
 keyValues([['검토한 교대 배치','보 단부 '+q.faceCount+'곳 · 기둥 '+q.columnCount+'개 · 패널 '+q.jointCount+'곳 · 경계 '+q.panelInterfaces+'곳'],
 ['형상 대조','후프 '+q.quantity.levels+'단 · 연결근 '+q.quantity.ties+'개 · 연결근 단부 '+q.hookContacts+'곳 · 패널 중복 '+b.geometry.overlapRemoved+'단 해소'],
 ['최소 이격','후프와 연결근 '+format(b.geometry.minHoopToTie,3)+' mm · 보 주근과 횡보강 '+format(b.geometry.minBeamToCage,3)+' mm · 지지 순거리 150 mm 대비 여유 '+format(150-1000*q.maxSupportedClear,3)+' mm']])+
 legs()+
 table(['인정 다리','제공량 mm²','구속 피치 상한 mm','원 배치 초과 구역','전단비 @70','전단 초과 축'],[2,3,4,5].map(i=>{
  const l=b.legs[i],w=full.columnShearAt70[i];return [i,format(l.providedMM2,2),format(l.limitMM,3),l.exceed,format(w.peak,5),w.over];
 }))+
 note('4다리는 70 mm 전단비가 1 미만이어도 구속철근량이 부족합니다. D10 4다리의 구속 간격 상한은 '+format(b.legs[4].limitMM,3)+' mm입니다. 65 mm로 줄인 균등 배치도 패널 중앙의 간섭이 남습니다. 실제 연결근의 내진 유효성 확인이 필요합니다.',true)+
 pag(8,'내진 접합부 및 정착','기본 18조합과 편심 16조합')+
 table(['해석','부재축','패널 방향','5다리 전단비','패널 전단비','기둥·보 비교비','비틀림비'],[b.modes.direct,b.modes.linear].map((v,i)=>{
  const a=v.fullStrength,h=a.maxima;return [i?'1차':'직접 2차',a.memberAxes,a.panelPlanes,...[h.trial,h.panel,h.columnBeam,h.torque].map(n=>format(n,5))];
 }))+
 keyValues([['패널과 관통근','지배 '+s.joints.panel.node+' '+s.joints.panel.axis+'방향 · 기둥 폭 675 mm · 보 연속 관통 '+b.anchorage.throughPairs+'쌍'],
 ['직선 정착','단부 '+b.anchorage.straight+'곳 · 직선 인장 길이 여유 '+format(1000*s.joints.anchorage.minDevelopmentSurplus,3)+' mm · 심부 반대면 도달 여유 0 mm'],
 ['잔여 조건','상부 Y보 순경간과 4h의 차이 '+b.geometry.minBeamClearMinus4H+' mm · 기둥 주근비 '+format(100*b.geometry.longitudinalFraction,4)+'%']])+
 note('연결근 3개의 유효성을 인정하는 가정의 수치입니다. 제작 및 타설 공차, 내진 상세 적용과 슬래브 참여, 다중 평형해를 확인해야 합니다. 도달 여유가 없어 정착근을 줄일 수 없습니다.'));
function basePlan(){
 const W=212.2,H=158.85;
 let a=box(14,16,W,H,'#f6fbfc',blue);
 for(let i=0;i<22;i++)a+=line(19,16+H/2+(i-10.5)*6.8,221,16+H/2+(i-10.5)*6.8,blue,.8);
 for(let i=0;i<24;i++){
  const x=14+W/2+(i-11.5)*6.8;
  a+=line(x,21,x,170,'#528375',.8);
 }
 const x=14+(W-33.75)/2,y=16+(H-33.75)/2;
 a+=box(x,y,33.75,33.75,'#e6e9e7',ink)+labelAt(x+16.875,y+20,'675',ink,'middle',11);
 const more=[['공칭 기초', '4,244 × 3,177 × 580 mm'],['상부 X방향','D16 22본 · 136 mm 중앙 배치'],
 ['상부 Y방향','D16 중앙 24본 @136 · 양쪽 외측 각 2본'],['하부 철근망','D13 입력 최대 간격 95 / 115 mm'],
 ['피복 / 기둥근 묻힘','89 / 400 mm']];
 more.forEach(([k,v],i)=>{a+=labelAt(251,39+29*i,k,ink)+labelAt(399,39+29*i,v,blue);});
 return diagram('독립기초 상부 중앙대와 기둥 위치',207,
 a+labelAt(17,194,'중앙대 개념도 · 외측 4본은 생략했습니다.',ink,'start',11));
}
body.push(pag(9,'C675 독립기초 별도 배치','고정단 반력 · 기초 6개')+
 note('3,178 mm 정사각형의 원래 기초는 추가 허용응력 조합에서 부분 접촉 '+s.pressure.partial+'건입니다. 원래 배치로 폭만 늘린 후보는 채택되지 않았습니다. 아래에서는 기둥 중심에 맞춘 별도 철근 좌표로 다시 계산했습니다.',true)+
 basePlan()+
 table(['X / Y mm','허용 최소 kPa','허용 최대 kPa','부분 접촉','뚫림비','분포비','이격 mm','연장 mm'],
 placements.map(g=>[g.size.slice(0,2).join(' / '),format(g.supplemental.minKPa[0],3),format(g.supplemental.maxKPa[0],3),
 g.supplemental.partial,format(g.strength.peakRatios.punching,5),format(g.strength.peakRatios.distribution,5),
 format(g.detail.fixedEdge,3),format(g.detail.fixedExtension,3)]))+
 note('각 치수에서 강도 2,040개 위치의 10개 항목과 허용응력용 접촉압 1,560행을 별도로 확인했습니다. 지진 작용점의 ±5% 이동과 기초당 5개 기둥 위치를 포함합니다. 발췌한 여유는 한쪽 끝을 기준으로 고정한 철근망의 값입니다.')+
 pag(10,'상세 민감도와 외부 확인','사용 금지 조건')+
 keyValues([['이격 가정','평면 10 mm 이동 및 각 철근 2.5 mm 접근 · 네 가지 실치수 변화에서 상부 최소 '+format(Math.min(...placements.map(v=>v.detail.fixedEdge)),3)+' mm'],
 ['하부 연장','유효깊이 13 mm 변화 및 단부 25 mm 단축 시 최소 '+format(Math.min(...placements.map(v=>v.detail.fixedExtension)),3)+' mm · 공칭 단부 50 mm 단축 시 '+format(placements[0].detail.extensionLIf50Shorter,3)+' mm'],
 ['철근 배치','상부 Y방향 최대간격만으로 중앙 피치 136 mm를 지정할 수 없습니다. 별도 검산용 위치 규칙입니다.'],
 ['원 기초 판정','기초 강도 종합 '+s.groups.baseStrength.open+'건과 지반 관련 72건에 대한 보류 유지 · 재분류 0건']])+
 note('전체 기초 치수와 철근 정착, 피복, 지지력·침하·부등침하와 활동, 부지 경계 및 실제 지반 조건을 확인해야 합니다. 시공 공차로 사용할 수 없습니다.',true));

const report={ok:true,title,template:DANB_TEMPLATE,pages:framePages(body,s.sourceHash),sourceHash:s.sourceHash,designTransferAllowed:false};
const html=await standaloneReport(report);
assert.ok(!/undefined|NaN|Infinity/.test(body.join('')));
mkdirSync(out);
writeFileSync(join(out,'danb.html'),html,{flag:'wx'});
const info={trial:s.trial,sourceHash:s.sourceHash,optionHash:grid.options.d00.optionHash,report:{template:report.template,pages:body.length},
 selected:false,designTransferAllowed:false,methodReviewRequired:true};
writeFileSync(join(out,'summary.json'),JSON.stringify(info,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(info));
