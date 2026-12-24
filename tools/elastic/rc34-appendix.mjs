// Print the numerical comparisons as a DANB appendix, separately from
// the selected model. Use a verified RC34 evidence folder and a new path.
// node tools/elastic/rc34-appendix.mjs verification/evidence/rc34 NEW_DIR
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {DANB_TEMPLATE,framePages,standaloneReport,header,cover,keyValues,table,note,esc} from '../../src/report/danb/reportKit.js';
import {verifyTrialStudies} from './rc34-verify-trials.mjs';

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
const s=json('s40-review'),alt=s.alternatives,base=s.option;
const tests=['P','T','W','J0','S40'];
const trial=Object.fromEntries(tests.map(x=>[x,json('restraint-'+x)]));
const j=trial.J0,u=trial.S40;
const forces=json('forces-detail'),other=json('forces-S40');
const format=(n,d=4)=>{assert.ok(Number.isFinite(n));return n.toFixed(d);};
const fm=(n,d=4)=>Number(format(n,d));
const mm=n=>fm(n*1000,3);
const label=key=>key==='detail'?'원 상세':key;
const title='3층 RC 골조 보완안 비교';
const status='검토용 · 설계 이관 차단';
const pag=(i,name,ref=status)=>header(i,name,ref);
const body=[];
const h=u.meshes[8],center=h.strength.amplification,ecc=h.eccentric.amplification;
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
function elevation(){
 let a=labelAt(19,23,'S40  ·  3층 골조',blue)+labelAt(664,24,'층 높이  m  /  단면  mm','#52626c','end');
 for(const [i,span] of [[0,4.6],[1,6.8]]){
  const x=[118,385][i],scale=15,base=194;
  for(let j=0;j<=i+1;j++){
   const x0=x+j*scale*span/(i+1);
   a+=box(x0-4.95,base-9.6*scale,9.9,9.6*scale,'#657d86')+
     box(x0-14,base,28,7,'#263842');
  }
  for(const [l,z] of [3.6,6.6,9.6].entries()){
   const y=base-z*scale,d=scale*(i?[.665,.665,.682]:[.819,.82,.84])[l];
   a+=box(x-5,y-d/2,span*scale+10,d,blue);
   if(!i)a+=labelAt(x-15,y+4,'+'+format(z,1),blue,'end');
   a+=labelAt(x+span*scale+17,y+4,((i?['260 × 665','265 × 665','266 × 682']:['260 × 819','272 × 820','274 × 840'])[l])+' mm');
  }
  a+=labelAt(x+span*scale/2,223,i?'Y  ·  3.4 + 3.4':'X  ·  4.6',blue,'middle',13);
 }
 return diagram('X축·Y축 입면과 보 단면',237,a);
}
function ratioPlot(){
 let a=labelAt(16,22,'추가 편심의 단부 모멘트 절댓값 비  ·  원 상세',blue)+labelAt(657,22,'1.4배 초과 '+forces.ends.length+'건',red,'end');
 const X=r=>194+(r-1.35)*1760;
 for(const v of [1.35,1.4,1.45,1.5,1.55,1.6]){
  const x=X(v),c=v===1.4?red:'#697d87';
  a+=line(x,48,x,186,v===1.4?red:'#d3dde2',1.2,v===1.4?'4 2':'')+labelAt(x,42,format(v,2),c,'middle');
 }
 for(const [i,r] of forces.ends.entries()){
  const y=i*16+62,q=Math.abs(r.second/r.first);
  a+=labelAt(16,y+4,r.member+' · '+r.comboId+'  '+(100*r.offset>0?'+5%':'−5%'),'#304650','start',11)+
    line(X(1.4),y,X(q),y,'#c98872',2)+dot(X(q),y,3.5,red)+labelAt(X(q)+9,y+4,format(q,3),red,'start',11);
 }
 return diagram('원 상세 단부비와 1.4 한계',199,a);
}
function pattern(){
 let a=labelAt(16,23,'S40  ·  추가 편심 5% 초과 단부 수',blue)+labelAt(663,23,'개별 하중 표본 · 연결 보간 없음','#52626c','end');
 for(const i of [0,4,8,12]){
  const y=161-i*9;
  a+=line(51,y,664,y)+labelAt(38,y+4,i,'#52626c','end');
 }
 for(const [i,e] of E.entries()){
  const n=limits(u,e).eccentric.overFive,x=97+i*86,y=161-n*9;
  a+=box(x-18,y,36,n*9,e===1?blue:'#7d9fa5')+labelAt(x,y-7,n,blue,'middle')+
   labelAt(x,181,format(e,4),e===1?blue:'#263842','middle');
 }
 return diagram('지진력 배율별 5% 초과',193,a);
}
function footprint(){
 let g=labelAt(18,23,'기초 배치  ·  S40 고정점',blue)+labelAt(666,23,'붉은 점은 정사각형 기초의 접촉 주의 지점',red,'end');
 const scale=16;
 for(const i of [0,1]){
  const x0=80+330*i,B=scale*(i?4.24:3.178),L=3.178*scale;
  for(const j of [0,1])for(const l of [0,1,2]){
   const x=x0+4.6*scale*j,y=178-l*3.4*scale,node='N0'+j+l;
   const warning=!i&&a.issues.some(v=>v.node===node);
   g+=box(x-B/2,y-L/2,B,L,i?'#e0eff0':'#edf1f3',i?'#658894':'#9baab2')+
    dot(x,y-5,5,warning?red:blue)+labelAt(x,y+13,node,warning?red:blue,'middle',10);
  }
  const xx=x0+123;
  g+=labelAt(xx,77,i?'확폭안':'정사각형',blue)+
   labelAt(xx,98,(i?'4,240':'3,178')+' × 3,178 mm')+
   labelAt(xx,134,'허용응력용 부분 접촉')+
   labelAt(xx,158,(i?base.partial:s.pressure.partial)+' / 1,560',i?blue:red,'start',17);
 }
 return diagram('기초 위치와 주의 지점',221,g);
}
const bars=(items)=>'<div style="border:1px solid #c6d1de;padding:14px 18px;margin:10px 0;font-size:12px">'+items.map(
 ([name,v,total,value,colour])=>{
  positive(v,total);
  return '<div style="display:grid;grid-template-columns:140px 1fr 104px;gap:10px;align-items:center;margin:9px 0">'+
   '<span>'+esc(name)+'</span><span style="background:#edf1f5;height:10px">'+
   '<span style="display:block;width:'+format(100*v/total,3)+'%;height:100%;background:'+colour+'"></span></span>'+
   '<b style="text-align:right">'+esc(value)+'</b></div>';
 }).join('')+'</div>';
const blue='#1a596f',red='#a3442e';
body.push(cover({title,badge:'RC34 부록',project:'3층 RC 공개 검증 모델',key:'비교안',value:'S40 · FC40 · 별도 검토',
 big:[['기본 위치별 NG',center.cases+' / '+center.checked,'건','18개 강도조합 · 원 판정 유지'],
      ['추가 편심 단부 1.4배 초과',forces.ends.length+' → '+other.ends.length,'건','원 상세 → S40 · 자동 채택 안 함']],
 sub:[['기초 폭',base.widthMm.toLocaleString('en-US'),'mm','확폭안'],['편심 위치별 NG',ecc.cases,'건','624건 중'],['기본 5% 초과',h.strength.overFive,'건','/ 1,296'],['편심 5% 초과',h.eccentric.overFive,'건','/ 1,152'],
      ['위치별 재검산',base.checked.toLocaleString('en-US'),'건','10개 항목'] ]})+
 pag(1,'직접 2차 해석과 보완안','KDS 14 20 20 · 4.4')+
 note('S40은 층별 보 치수를 바꿔 다시 해석한 후보입니다. 기둥 660 × 660 mm와 골조·기초 콘크리트 강도 40 MPa를 유지했습니다. 기존 계산서의 선택안은 바꾸지 않습니다.',true)+
 table(['층','원 상세 X보','S40 X보','원 상세 Y보','S40 Y보'],[
  ['1층','260 × 840','260 × 819','260 × 680','260 × 665'],
  ['2층','260 × 840','272 × 820','260 × 680','265 × 665'],
  ['3층','260 × 840','274 × 840','260 × 680','266 × 682']])+
 note('보 폭 × 높이 단위는 mm입니다. 변경한 단면의 자중과 강성을 반영했습니다.')+
 elevation()+
 pag(2,'5개 비교안의 결과','기본 18조합 · 추가 편심 16조합')+
 table(['후보','직접법 NG','1차 NG','기본 5% 초과','편심 5% 초과','편심 1.4배 초과'],tests.map(key=>{
   const t=trial[key],m=t.meshes[8];
   return [label(key),t.direct.counts.NG,t.linear.counts.NG,m.strength.overFive,m.eccentric.overFive,
    m.eccentric.amplification.endsOverLimit.length];
 }))+
 note('NG 열은 기본 조합 기준입니다. P와 J0은 위치별 692건 이외에 접합부 미달이 있습니다. 5% 열은 기둥 단부 증가율, 1.4배 열은 부재 단부 초과입니다. 모든 후보의 추가 편심 624건에 위치별 초과가 남았습니다.')+
 note('검토용 합성 예제입니다. 해석 방법, 지진 조건, 재료, 현장과 지반을 확인하기 전에는 설계 및 제작에 사용할 수 없습니다.',true));

body.push(pag(3,'원 상세의 추가 편심 단부 초과','직접 2차 · 기둥 6개')+
 note('총 1,004개 초과 구간 중 996개는 1차 모멘트가 0인 위치를 포함합니다. 아래 8개는 1차 모멘트가 0이 아닌 단부에서 확인한 초과입니다. 모멘트 단위는 kN·m입니다.',true)+
 table(['부재','조합','편심','축·끝','1차','2차','절댓값 비'],forces.ends.map(r=>
  [r.member,r.comboId,r.offset<0?'−5%':'+5%',r.axis+' '+r.ends,format(r.first,6),format(r.second,6),format(Math.abs(r.second/r.first),4)]))+
 note('부재 시작점을 i, 끝점을 j로 표기했습니다. S40의 같은 편심 16조합에서 단부 1.4배 초과는 0건입니다. 기둥 단부 5% 초과는 원 상세 18건에서 S40 8건으로 줄었습니다.')+
 ratioPlot()+
 pag(4,'편심 초과점의 동시 단면력','OpenSees 3.8.0 · 6성분 대조')+
 table(['비교안','위치 수','비교 성분 수','축력·휨','전단 Y','전단 Z','비틀림'],[forces,other].map(t=>
  [label(t.trial),t.criticalStations,t.comparisons,...['section','shearY','shearZ','torsion'].map(k=>format(t.sectionChecksByApplication[k].ratio,5))]))+
 note('초과 구간에서 |M₂| − 1.4 |M₁|가 가장 큰 위치의 축력, 양방향 휨·전단, 비틀림을 대조했습니다. 각 열은 별도 위치에서 지배할 수 있습니다. 비틀림은 생략 여부를 검토하는 한계에 대한 비입니다.')+
 keyValues([forces,other].map(t=>[label(t.trial)+' 최대 절대차',
  '힘 '+Math.max(...['N','Vy','Vz'].map(id=>t.absoluteMax[id])).toExponential(3)+' kN · 모멘트 '+
    Math.max(...['T','My','Mz'].map(id=>t.absoluteMax[id])).toExponential(3)+' kN·m']))+
 pag(5,'S40의 위치별 확대 한계','OpenSees · 부재당 균등 8분할')+
 table(['구분','부재·조합','초과','축','구간','1차 영점 포함','최대 폭 (mm)'],[center,ecc].map((a,i)=>
  [i?'추가 편심':'기본 강도',a.checked,a.cases,a.axes,a.intervals,a.firstZeroIntervals,mm(a.maxWidthM)]))+
 note('1차 영점이 이동하면 작은 2차 모멘트에도 위치별 초과가 생깁니다. 단부와 부호별 극값에서 1.4배 이내여도 영점 부근을 생략하지 않았습니다. 외부 해석기는 단면력 수치를 대조하며 설계법의 적합성을 판정하지 않습니다.',true));

const compare=a=>a.strength.overFive+' / '+a.eccentric.overFive;
const E=[.99,.999,.9999,1,1.0001,1.001,1.01];
const limits=(t,scale)=>t.sensitivity.counts.find(x=>x.scale===scale);
body.push(pag(6,'단부 모멘트 증가율과 층 안정성','KDS 14 20 20 · 4.4.5')+
 keyValues([
  ['층전단이 있는 방향',u.screen.observed+'건 · Q 최대 '+format(u.screen.maxQ,6)],
  ['층전단이 0인 방향',u.screen.undefinedQ+'건 · Q 미정 · 풍·지진 패턴의 별도 상한을 대신 대입하지 않음'],
  ['기둥 단부 5% 초과',h.strength.overFive+' / 1,296건 · 추가 편심 '+h.eccentric.overFive+' / 1,152건'],
  ['최소 편심과 확대','최소 편심 지배 '+s.magnification.minimumControls+'축 · 원 단부 대비 1.4배 초과 '+s.magnification.rawExcess+'축 · 확대계수 최대 '+format(s.magnification.maxDelta,6)]])+
 table(['S40 유한비 최대','위치','조합','축·끝','1차 (kN·m)','2차 (kN·m)','비'],[h.strength,h.eccentric].map(({maxFiniteRatio:r},i)=>
  [i?'편심 '+(100*r.offset)+'%':'기본',r.memberId,r.comboId,r.axis+' '+r.end,format(r.firstKNm,6),format(r.secondKNm,6),format(r.ratio,4)]))+
 note('k = 1과 r = 0.3h를 가정한 기둥 최대 세장비는 '+format(u.screen.maxSlenderness,3)+'입니다. 횡구속과 유효길이에 대한 검토가 남습니다. 최소 편심에 따른 설계 모멘트와 실제 단부 모멘트의 증가율을 구분합니다.')+
 pag(7,'지진력 크기를 바꿨을 때의 단부 변화','8분할 · 지진력 성분만 조정')+
 table(['지진력 배율','J0 기본 / 편심','S40 기본 / 편심','J0 1.4배 초과','S40 1.4배 초과'],E.map(scale=>{
  const a=limits(j,scale),b=limits(u,scale);
  return [format(scale,4),compare(a),compare(b),a.eccentric.overLimit,b.eccentric.overLimit];
 }))+
 note('가운데 두 열은 기둥 단부가 5%를 넘은 건수입니다. 마지막 두 열은 추가 편심에서 1.4배를 넘은 건수입니다. 양 끝의 배율 사이 모든 하중을 만족한다는 뜻은 아닙니다.')+
 pattern()+
 note('J0은 기준 하중의 5% 초과가 0건이지만 두 해석에서 휨 부호가 바뀐 단부가 6곳입니다. 별도 보간한 배율 '+[...new Set(j.sensitivity.linearZeros.map(v=>v.scale))].map(scale=>format(scale,10)).join(' 및 ')+
 '에서는 1차 모멘트가 0에 가까워지면서 2차 값이 남습니다. 접합부 NG 252건도 유지됩니다.',true)+
 note('S40에서는 동일한 7개 표본의 단부 1.4배 초과가 0건입니다. 기준 하중에서 양쪽 모멘트가 함께 미소한 단부 60개는 비로 판정하지 않았습니다.'));

const z=json('S40-trial'),p=json('S40-offset-panel').confinement,legs=p.byNominalLegCount;
const max=json('candidate-summary').withOffsets.S40;
body.push(pag(8,'횡보강과 접합부의 계산 범위','KDS 14 20 80 · 상세 확인 필요')+
 keyValues([['검토 범위','강도 18조합과 편심 16조합 · 각 해석법별 부재축 1,938개와 접합부 1,224방향'],
  ['기본 횡보강 제안','기둥 18개 · 보 42단부 · 접합부 18개 · 후프 '+z.quantity.levels.toLocaleString('en-US')+'단'],
  ['보조띠철근',z.quantity.ties.toLocaleString('en-US')+'개 · 양끝 '+z.hookContacts.toLocaleString('en-US')+'곳 · 지지 철근 순거리 최대 '+mm(z.maxSupportedClear)+' mm'],
  ['보 정착','직선 '+s.joints.anchorage.straightBars+'단 · 관통 '+s.joints.anchorage.throughPairs+'쌍 · 심부 반대 면까지의 길이 단축 여유 0 mm']])+
 table(['최대 검토비','횡보강 5다리','비틀림 문턱','패널 전단','기둥·보 휨 비교'],['direct','linear'].map((method,i)=>{
  const a=max[method].maxima;
  return [i?'탄성 1차':'직접 2차',...['trial','torque','panel','columnBeam'].map(k=>format(a[k],6))];
 }))+
 note('구속철근으로 작동하는 보조띠철근의 다리 수에 따라 검토비가 달라집니다. 강재 인증, 내진 갈고리와 유효 다리 수는 별도 확인 대상입니다.')+
 pag(9,'유효 다리 수와 간격','S40 · D10 · 공칭 피치 70 mm')+
 table(['인정 다리 수','제공량 (mm²)','필요 / 제공','수량상 최대 피치 (mm)','초과 구역 수'],[2,3,4,5].map(n=>
  [n,legs[n].providedMM2,format(legs[n].ratioAt70,4),format(legs[n].limitMM,3),legs[n].exceed]))+
 bars([['4다리 제공량',legs[4].providedMM2,380,format(legs[4].providedMM2,2)+' mm²',red],
  ['최상층 소요량',p.requiredMM2At70[1],380,format(p.requiredMM2At70[1],2)+' mm²','#677983'],
  ['5다리 제공량',legs[5].providedMM2,380,format(legs[5].providedMM2,2)+' mm²',blue]])+
 note('최상층 6개 패널의 필요량은 '+format(p.requiredMM2At70[1],3)+' mm²입니다. 4다리의 수량상 허용 피치가 70 mm보다 작습니다. 피치를 줄일 때 보 주근 위치, 후프·꼬리 및 인접 단과의 간섭을 함께 재검토해야 합니다.',true)+
 pag(10,'2층 보 주근과의 이격','최소 이격 · mm')+
 bars([['기존 배치',.78296,3,'0.783 mm',red],['기본 교대안',mm(s.placement.criticalClearance.lowerBound),3,mm(s.placement.criticalClearance.lowerBound)+' mm',blue],
  ['폐합 13 · 꼬리 76',mm(z.panelBar.lowerBound),3,mm(z.panelBar.lowerBound)+' mm',blue]])+
 note('마지막 배치는 보조띠철근의 폐합과 꼬리 길이를 조정한 별도 검토안입니다. 후프와 보조띠 사이 최소 이격은 '+mm(z.hoopTie.lowerBound)+' mm입니다. 가공과 타설 공차에 대한 승인이 필요합니다.'));

const x=alt.expanded,a=alt.square.direct,constants=alt.sensitivity;
const peakNames={'anchorage':'정착','distribution':'철근 분포','depth':'두께','spacing':'간격',
 'column-transfer':'기둥력 전달','punching':'뚫림','flexure':'휨','one-way-shear':'1방향 전단',
 'reinforcement':'철근량','overturning':'합력 위치'};
body.push(pag(11,'기초 접촉과 보완 효과','S40 · 고정단 반력 · 기초 6개')+
 note('원 상세와 S40은 서로 다른 골조입니다. 여기서는 S40을 해석한 반력에 정사각형 기초와 X방향 확폭안을 각각 적용했습니다. 기초 두께는 모두 585 mm입니다.',true)+
 table(['비교안 (mm)','계수조합의 접촉','허용응력용 부분 접촉','총접지압 범위 (kPa)'],[
  ['3,178 × 3,178','위치 변화 시 4건 주의',s.pressure.partial+' / 1,560','압축 영역 재평형 필요'],
  ['4,240 × 3,178','강도 2,040행 전면 접촉',base.partial+' / 1,560',format(base.minimum.qMinKPa,3)+' ~ '+format(base.maximum.qMaxKPa,3)]
 ])+
 note('정사각형 기초의 직접법 기본 18조합에서 위치 오차 한계는 축당 '+format(a.limitMm,3)+' mm입니다. 두 축으로 10 mm씩 옮기면 MIN-EY 양방향의 모서리 기초 4곳에서 전면 접촉식 최소 압력이 '+format(a.offsetMinKPa,5)+' kPa입니다. 위 표의 허용응력용 총접지압은 1차 반력으로 계산했습니다.')+
 footprint()+
 pag(12,'확폭안의 강도·상세 최대비','강도 2,040행 · 항목별 최대 지점')+
 table(['항목','최대비','대상 조합 / 기초 / 편심률','해석','위치 (mm)'],Object.entries(x.peaks).sort((a,b)=>b[1].ratio-a[1].ratio).map(([id,q])=>
  [peakNames[id],format(q.ratio,6),q.case,q.mode==='direct'?'2차':'1차',q.dxMm+' / '+q.dyMm]))+
 note('기본 18조합과 편심 16조합을 1차·2차, 6개 기초와 5개 위치로 확인했습니다. 기본 강도 108개 키는 각각 10회 대조했습니다. 합력 위치로 전도 안전율을 판단하지 않습니다.')+
 keyValues([['배치 한계','최소 기초 간격 '+fm(alt.plan.minGapMm,1)+' mm · 추가 콘크리트 '+format(base.volumeChangeM3,3)+' m³'],
  ['철근망 단축','평면 10 · 깊이 13 · 단부 25 mm와 철근별 2.5 mm 접근 시 하부 Y 연장 여유 '+format(constants.atTwoPointFiveMm,3)+' mm · 단부 50 mm 단축 시 '+format(constants.atEndFiftyMm,3)+' mm'],
  ['보류 사항','S40 당초 미검토 999건 중 수치 연결 819건 · 정사각형 기초 강도 108건 및 지반 관련 72건 보류']])+
 note('확폭 근거는 기존 기초의 판정을 변경하지 않습니다. 지지력, 침하·부등침하, 마찰·수위, 노출, 정착 및 부지 경계에 대한 외부 확인이 필요합니다.',true));

const report={ok:true,title,template:DANB_TEMPLATE,pages:framePages(body,s.sourceHash),sourceHash:s.sourceHash,designTransferAllowed:false};
const html=await standaloneReport(report);
assert.ok(!/undefined|NaN|Infinity/.test(body.join('')));
mkdirSync(out);
writeFileSync(join(out,'danb.html'),html,{flag:'wx'});
const info={trial:s.trial,sourceHash:s.sourceHash,optionHash:alt.optionHash,report:{template:report.template,pages:body.length},
 selected:false,designTransferAllowed:false,methodReviewRequired:true};
writeFileSync(join(out,'summary.json'),JSON.stringify(info,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(info));
