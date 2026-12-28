// Five separately identified review sheets. Keep all thirteen source bodies
// and their original input identity. The new sheet count is the only edit.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {report38} from '../../src/report/danb/rc38Report.js';
import {standaloneReport,framePages,header,keyValues,note,table} from '../../src/report/danb/reportKit.js';
const digest=s=>createHash('sha256').update(s).digest('hex');
const reference='docs/checks/rc38-complete.html';
// Fixed coordinates in mm are printed alongside a scale drawing so that
// the inch-to-pixel conversions of individual browsers cannot change them.
const teal='#17665b',clay='#a44f23',ink='#233e42';
const txt=(x,y,s,fill=ink,a='start',size=14)=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="700" fill="'+fill+'" text-anchor="'+a+'">'+s+'</text>';
const path=(d,c=ink,w=1)=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'"/>';
const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
const svg=(h,desc,body)=>'<svg viewBox="0 0 700 '+h+'" role="img" aria-label="'+desc+'" style="display:block;width:100%;margin:3mm 0;border:1px solid #d0dfdd;border-radius:5px">'+
 '<rect x="0" y="0" width="700" height="'+h+'" fill="#f8faf9"/>'+body+'</svg>';
function y3Drawing(){
 const scale=.34,left=55,top=24,mid=left+136*scale,cy=z=>top+(768-z)*scale;
 const rows=[[677,55,15.9,'D16 상단'],[535.5,62.645,12.7,'D13'],[393.75,64.230,9.53,'D10'],
  [306.25,64.230,9.53,'D10'],[164.5,55,15.9,'D16 하단']];
 let b='<rect x="55" y="24" width="92.48" height="236.64" fill="#e6edeb" stroke="#8ca9a6"/>';
 const y=cy(211.25);
 b+=path('M42 '+y+'H153L169 '+(y+7)+'H189',clay,1.1)+txt(195,y+11,'후프 중심 211.25',clay);
 for(const [i,[h,z,d,label]]of rows.entries()){
  const colour=i===4||i===3?teal:ink;
  for(const s of [-1,1])b+=dot(mid+s*z*scale,cy(h),d*scale/2,colour);
  const target=cy(h)+(i===4?14:i===3?-4:0);
  b+=path('M133 '+cy(h)+'H151L172 '+target+'H189','#74938f')+
   txt(195,target+4,label+' 2본 · '+h,colour);
 }
 b+=txt(mid,283,'272 × 696',teal,'middle',13)+txt(195,283,'X 보 하단 기준 · mm',ink,'start',12);
 b+=path('M370 24V274','#cfded9')+txt(392,41,'횡방향 철근과의 실제 순거리',teal,'start',15);
 const v=z=>227-(z-150)*2.42;
 b+=dot(456,v(211.25),11.1*2.42,clay)+dot(456,v(164.5),7.95*2.42,teal)+
  txt(502,81,'D22  ·  211.25')+txt(502,196,'D16  ·  164.50');
 const t=v(211.25-11.1),u=v(164.5+7.95);
 b+=path('M456 '+t+'H536M456 '+u+'H536M526 '+t+'V'+u,'#68847e')+txt(540,(t+u)/2+5,'27.700 mm',teal,'start',16);
 b+=txt(392,246,'46.75 − 11.10 − 7.95 = 27.70',ink)+txt(392,271,'확대도  ·  원호와 결속선 생략',ink,'start',12);
 return svg(303,'3층 Y보의 열별 주근 좌표와 아래 D16 및 기둥 후프 사이의 간격',b);
}
function columnPlans(){
 let g='';
 for(const [i,n]of [0,8,12].entries()){
  const o=125+225*i,u=n?282.80365:281.32545,v=n?146.87704:146.26475,c=n===12?215.31891:213.71891;
  g+=txt(o,22,['기초 103','혼용 8','혼용 12'][i],ink,'middle')+
   '<g transform="translate('+o+' 127) scale(.23)"><rect x="-400" y="-400" width="800" height="800" fill="white" stroke="#7d9295" stroke-width="4"/>';
  const draw=(x,y,small)=>dot(x,y,small?11.1:12.7,small?clay:teal);
  for(const a of [-1,1]){
   for(const b of [-1,1]){
    g+=draw(a*308.813,b*308.813,false)+draw(a*u,b*v,n>0)+draw(a*v,b*u,n>0);
   }
   g+=draw(a*c,0,n===12)+draw(0,a*c,n===12);
  }
  g+='</g>'+txt(o,240,(16-n)+'D25'+(n?' + '+n+'D22':''),ink,'middle',13);
 }
 g+=dot(59,265,5,teal)+txt(71,269,'D25')+dot(125,265,4.5,clay)+txt(137,269,'D22')+
  txt(649,269,'800 × 800 mm  ·  축근 중심 배치만 표시',ink,'end',12);
 return svg(286,'세 가지 기둥 단면의 D25와 D22 주근 위치 및 가닥 수',g);
}
function sensitivityChart(){
 const rows=[['상한 미적용',1152,788],['추가 0',1036,0],['추가 250',1152,0],['추가 1,000',1152,0],['추가 5,000',1152,788]];
 let b=txt(24,26,'추가 응력비가 1을 넘은 수',ink,'start',15)+dot(461,21,6,teal)+txt(474,26,'2층')+dot(540,21,6,clay)+txt(554,26,'3층');
 rows.forEach(([label,m,n],i)=>{
  const y=50+32*i;
  b+=txt(24,y+11,label,ink,'start',13);
  const bar=(x,length,colour)=>'<rect x="'+x+'" y="'+y+'" width="'+length*.23+'" height="14" fill="'+colour+'"/>';
  b+=bar(142,m,teal)+bar(142+.23*m,n,clay)+txt(675,y+12,n?'1,940':m===1036?'1,036':'1,152',ink,'end');
 });
 return svg(212,'접합부별 추가 저항을 바꾼 다섯 경우의 2층과 3층 초과 개수',b);
}
function insight(){
 const r=[['C102',.69938,-1.71260,-.24982,-1.82910],['C201',-.03797,-.04940,-.54828,.49192]];
 let b=txt(26,25,'비대칭 재료안  ·  MAX-EX-P  ·  기둥 My',ink,'start',15)+
  txt(674,25,'1차 모멘트  /  kN·m',ink,'end',13);
 for(const [i,[id,p,q,x,y]]of r.entries()){
  const left=38+i*342,w=268,at=(m)=>126-m*46;
  b+=txt(left,56,id+(i?'  ·  영점 신설':'  ·  영점 소멸'),i?clay:teal)+path('M'+left+' 126h'+w,'#abc0bc',1.1);
  for(const [a,c,col]of [[p,q,'#597589'],[x,y,clay]]){
   b+=path('M'+left+' '+at(a)+'L'+(left+w)+' '+at(c),col,2.6);
   b+=dot(left,at(a),3.5,col)+dot(left+w,at(c),3.5,col);
   if(a*c<0)b+=dot(left+w*a/(a-c),126,5.3,col);
  }
  b+=txt(left,236,'i단',ink,'middle',12)+txt(left+w,236,'j단',ink,'middle',12);
 }
 b+=path('M258 258h24','#597589',3)+txt(291,263,'C38')+path('M363 258h24',clay,3)+txt(396,263,'비대칭');
 return svg(280,'C102의 1차 모멘트 영점 소멸과 C201의 영점 신설',b);
}

function relief(){
 return `<svg viewBox="0 0 700 184" role="img" aria-label="X보 B7·8 역곡선 한쪽 끝 상세. 중심에서 340부터 396 mm 사이에 2.2 mm만큼 낮아져 보의 직선부로 이어진다." style="display:block;width:100%;margin:3mm 0;border:1px solid #d0dfdd;border-radius:5px">
 <rect x="0" y="0" width="700" height="184" fill="#f8faf9"/>
 <path fill="#e5f1ed" d="M0 0H248V184H0Z"/>
 <g stroke="#869d99" stroke-dasharray="4 4" fill="none">
 <path d="M248 0V184M514 0V184M259 36V143M378 36V143M497 36V143M565 36V143"/>
 <path d="M53 55H593M53 111H593"/></g>
 <path d="M45 55H259Q318.59 55 378 83Q437.41 111 497 111H664" fill="none" stroke="#17665b" stroke-width="5"/>
 <g fill="#174e47"><circle cx="259" cy="55" r="5"/><circle cx="378" cy="83" r="5"/><circle cx="497" cy="111" r="5"/></g>
 <g font-size="13" fill="#173731" font-weight="700">
 <text x="20" y="25">X 보  ·  B7·8 한쪽 끝</text><text x="20" y="83">심부 직선부</text>
 <text x="261" y="23">R 356.914</text><text x="378" y="23">접선각 4.499°</text>
 <text x="524" y="23">첫 외곽 후프</text>
 <text x="259" y="160" text-anchor="middle">340</text>
 <text x="378" y="160" text-anchor="middle">368</text>
 <text x="497" y="160" text-anchor="end">396</text>
 <text x="520" y="178" text-anchor="middle">면 400</text>
 <text x="565" y="160" text-anchor="middle">412</text>
 <text x="20" y="147">기둥 중심 기준 · mm</text><text x="20" y="168" fill="#486660" font-weight="400">높이 방향 확대 개념도</text>
 </g>
 <path d="M572 55H586M579 55V111M572 111H586" fill="none" stroke="#a35325" stroke-width="1.5"/>
 <text x="591" y="87" fill="#994520" font-weight="700" font-size="15">2.2 mm</text></svg>`;
}
function layout(){
 return header(26,'부록 A   골재 통과 여유를 늘린 배치','민감도 검토 · 세 안 모두 미채택')+
  note('층별 보와 기둥 단면, 철근 수와 지름을 유지했다. X 보 9개에서 측면 D13 네 가닥씩 총 36가닥을 조정했다. 양쪽 패널 안에서 B5·6은 2.2 mm 낮추고 B7·8은 2.2 mm 높였다. 순경간에 들어가기 전 서로 반대 방향인 두 원호를 거쳐 직선으로 이어진다.')+
  relief()+
  table(['골재 20 mm','C38 본문','축근 유지','피복 조정','기초 103'],[
   ['전체 공칭 하한','26.810','27.700','27.752','27.700'],
   ['양측 0.5 이동 후','25.810','26.700','26.752','26.700'],
   ['요구 26.667 대비','−0.857','+0.033','+0.086','+0.033'],
   ['기초 내 후프 피치','103.0','103.0','103.5','103.0']
  ])+
  note('숫자는 반올림했다. 철근 표면의 각 점이 공간거리 t 이내로 이동할 때 비결속 쌍의 순거리 하한에서 2t를 차감했다. 각 안 6,168개 철근의 19,019,028쌍을 선별했다. 공칭 의도 접촉은 따로 검토했다. 이동 후의 결속 유지와 현장 타설성은 미확인이다.')+
  table(['층','패널 후프 중심 6단 · 기초 103','X 보 순구간 주근 높이'],[
   [1,'68 · 206 · 337.5 · 472.5 · 604 · 742','115 · 256.7 · 418.3 · 558.5 · 695'],
   [2,'69.5 · 211 · 348 · 487 · 624 · 765.5','118 · 267.2 · 428.8 · 578.5 · 717'],
   [3,'70 · 211.25 · 350 · 490 · 630 · 770','118 · 269.2 · 430.8 · 584.5 · 722']
  ])+
  note('높이는 층별 X 보 하단 기준이다. 지지면과 기둥 심부의 배근 높이를 구분한다. 보 연결철근은 외곽 후프에서 반 간격 뒤에 놓고 교대 1,242곳을 확인했다.')+
  header(27,'0.5 mm 민감도에서 남는 제약','기준 허용공차 미확정')+
  keyValues([
   ['축근 유지','골재 간격은 확보되지만 피복과 첫 후프의 위치, 축부 전이 피치가 부족하다.'],
   ['피복 조정','기둥 외곽을 0.5 mm 들이고 보 첫 후프를 면에서 12 mm에 뒀다. 기초 내에도 104 mm를 적용하면 103.5 + 1 = 104.5 mm로 초과한다.'],
   ['기초 103','후프를 기초 상면에서 68·171·274·377·480 mm에 두었다. 지상 첫 단까지도 103 mm다. 3층 Y 보도 조정했다. 피복 및 피치에 추가 여유가 없다.']
  ])+
  table(['기초 배치 · mm','후프 피치','상부망 중심 깊이','기둥 매입','끝 피복'],[
   ['피복 조정','103.50','119.75 · 223.25','618.0','90.5'],
   ['기초 103','103.00','119.50 · 222.50','618.0','90.5']
  ])+
  note('기초 상부 철근망도 함께 옮겼다. 상부망 위치를 그대로 둔 채 후프만 이동하면 두 방향의 공칭 순거리가 27.45 mm와 26.95 mm가 되어 양측 0.5 mm 여유를 확보하지 못한다.')+
  note('양측 0.6 mm 반례   N100의 BX10과 BY100의 B9 두 가닥은 40.5 − 1.2 − 12.7 = 26.6 mm로 미달한다. 움직임 가정은 시공 공차 규정이 아니다.',true);
}

function strength(){
 return header(28,'부록 B   철근 위치 변경 후 단면 검산','기초 103 배치 · 기둥 16D25')+
  note('기둥과 보의 콘크리트 단면, 탄성 강성, 자중과 하중조건은 본문과 같다. 1.4배 초과 결과를 유지하고, 바뀐 철근 좌표를 적용해 같은 위치에서 축력과 이축 휨을 다시 평가했다.')+
  table(['구분','직접해','확대법','두 방법 중 최대비','강도 NG'],[
   ['본문과 같은 위치','41,931','24,196','0.747859',0],
   ['양 지지면¹','7,800','7,800','0.478183',0],
   ['굽힘 시작·중간·끝','5,400','5,400','0.516010',0],
   ['굽힘부 4가닥 제외','5,400','5,400','0.679824',0]
  ])+
  note('¹ 지지면은 본문과 같은 위치에 포함했다. 굽힘부에서는 길이 방향 340·368·396 mm 위치를 양단에서 각각 검토했다. 해당 높이에 철근을 투영한 경우와 B5~8을 함께 제외한 경우를 비교했다. 공급 철근량, 전단 저항이나 정착 길이에서 네 가닥을 제외해도 된다는 의미는 아니다.')+
  header(29,'3층 Y 보의 최소 철근량','인장측 두 줄 네 가닥 · 1.4 b d / fy')+
  keyValues([
   ['비교 위치','BY300·301·310·311의 하단. 3층 X 보 하단을 높이 0으로 놓았다. 인장측 4가닥 단면적은 539.86 mm²다.'],
   ['변경 내용','연속 D16 네 가닥을 1.5 mm 올리고 3층 패널의 두 번째 후프 중심을 210에서 211.25 mm로 옮겼다. 후프와의 순거리는 27.700 mm다.']
  ])+
  y3Drawing()+
  table(['아래 D16 높이','유효깊이 d','공칭 요구비','d + 0.5 mm','초과 수¹'],[
   ['163.00','567.146','1.000116','1.000998','4 / 4'],
   ['163.25','566.962','0.999792','1.000673','0 / 4'],
   ['164.50','566.042','0.998170','0.999052','0 / 0']
  ])+
  note('¹ 보 21개 양면 42건의 공칭 / 깊이 0.5 mm 증가 민감도다. 모서리 두 가닥만 산입하면 42건 모두 초과한다. 최대 요구비는 1.762715다. 여기의 1.4는 최소 철근량 산식의 계수이며 2차 모멘트 판정과 구분한다.')+
  note('D13 한 가닥이 항복응력 400 MPa에 도달한다고 가정하면 인장력 50.68 kN, 회전부 횡성분 약 3.98 kN, 원호의 반경 방향 선하중 약 142 kN/m다. 굽힘부의 국부 지지, 쪼갬, 반복하중 및 정착은 확인되지 않았다.',true);
}

function mixed(){
 return header(30,'부록 C   기둥 주근 지름과 전단 여유','기초 103 배치 · 800 mm 정사각 기둥')+
  note('모서리의 D25 네 가닥과 외곽 D22 후프는 유지한다. 혼용 8은 팔각 후프가 지지하는 여덟 가닥을 D22로 바꾸고 혼용 12는 마름모 후프의 네 가닥도 바꾼다. 작은 지름에 맞춰 접촉 중심을 다시 산정했다.')+
  columnPlans()+
  table(['항목','16D25','혼용 8','혼용 12'],[
   ['축근 면적 mm²','8,107.2','7,150.4','6,672.0'],
   ['총단면 대비 철근비','1.26675%','1.11725%','1.04250%'],
   ['Vu·Tu 최대비','0.398020','0.398020','0.398020'],
   ['Ve·Tu 최대비','1.049048','0.983510','0.966074'],
   ['추가 초과²','1,920','0','0'],
   ['기둥별 축력 범위¹','1.049049','0.983865','0.966259'],
   ['분리 최댓값¹','1.049049','0.999915','0.985793']
  ])+
  note('¹ 두 방법과 100조건에서 같은 기둥·축의 축력 범위, 최대 비틀림과 전단을 사용했다. 인장 철근 구성이 바뀌는 위치에서 양측 값을 비교했다. 마지막 행은 Mpr 최대와 d 최소를 서로 다른 축력에서도 조합한 보수적 수치다. ² 각 방법의 초과 행 수다.')+
  note('혼용 12의 축력 158.083~192.539 kN에서는 등가 압축블록 내부 철근의 콘크리트 치환 방식 때문에 중립축 해가 두 개 존재할 수 있다. 7,200행 중 376행에서 두 해를 모두 구해 불리한 쪽을 반영했다.')+
  header(31,'횡보강 간격과 배치 한계','KDS 14 20 80 4.5.4(2) 및 4.6.2')+
  table(['비교','16D25','혼용 8','혼용 12'],[
   ['6db · mm','152.4','133.2','133.2'],
   ['최대 피치 mm','141.5','141.5','141.5'],
   ['초과 수 / 90','0','78','78'],
   ['순거리 mm','27.700','27.700','27.700']
  ])+
  note('db는 두 종류 중 작은 주근 지름을 적용한 민감도다. 1층의 하단 보 두 방향 철근이 차지하는 영역 때문에 같은 평면의 외곽 후프 중심을 추가할 수 없는 폭은 137.433 mm다. 현재 배치에서는 후프를 더 넣어도 133.2 mm가 되지 않는다.')+
  note('두 혼용안은 18곳 모두 간격 초과가 생겨 미채택이다. 축력에 따른 부재 분류, 철근 혼용, 횡지지 경로 및 제작 상세도 미확정이다. 다음 접합부 상한 검토는 본문 배근만 사용한다.',true);
}

function transfer(){
 return header(32,'부록 D   접합부로 전달되는 기둥 전단력','C38 본문 형상 · KDS 14 20 80 4.5.5(1)')+
  note('접합부에 연결된 보의 예상 휨강도로 전단력의 상한을 검토했다. 해석한 계수전단력은 언제나 하한이다. 중간층 상하 기둥의 작용 방향과 분담률을 고정하지 않았다. 아래는 이 가정에서 작용 가능한 힘을 넓게 잡은 계산이다.')+
  keyValues([
   ['각 층의 두 변수','아래·위 접합면에 작용하는 모멘트 p, q의 절댓값을 같은 축력에서의 정·부 예상강도 중 큰 값으로 제한했다.'],
   ['층별 평형','V = (p + q) / ℓ. 접합부 중심으로 옮긴 모멘트 B = p + V h하 / 2, T = q + V h상 / 2. ℓ은 순높이, h는 패널 높이다.'],
   ['접합부 조건','|T아래층 + B위층| ≤ J. 지붕의 위 기둥은 없고 기초의 별도 회전강도 상한은 두지 않았다. 층별로 V의 최댓값을 따로 구했다.'],
   ['J의 구성','방향별 보 예상강도와 400 mm 편심 전단, 패널 내부 등분포하중, 직교 보의 탄성 비틀림에 추가 모멘트를 더했다.']
  ])+
  header(33,'접합부마다 더한 모멘트에 따른 변화','각 해석법 3,600개 기둥·축·조건')+
  table(['추가 kN·m','1층 초과','2층 초과','3층 초과','각 방법 합계','3층 최대비¹'],[
   ['본문 상한 미적용',0,'1,152',788,'1,940','1.012498'],
   [0,0,'1,036',0,'1,036','0.593529'],
   [250,0,'1,152',0,'1,152','0.670294'],
   ['1,000',0,'1,152',0,'1,152','0.900594'],
   ['5,000',0,'1,152',788,'1,940','1.012498']
  ])+
  sensitivityChart()+
  note('¹ 두 해석법 중 큰 값이다. 초과 수는 직접해와 확대법에서 같다. V와 탄성 비틀림을 결합했다. 2층 감소분 116건은 18 kN·m만 더해도 모두 복귀한다. 3층은 약 1,324 kN·m에서 초과가 다시 시작한다.')+
  table(['지배 예 · 직접해 C211 Y','아래 T','위 B','합계 kN·m'],[
   ['1층 접합부','−1,481.808','+1,976.057','494.250'],
   ['2층 접합부','+1,992.593','−1,487.795','504.798'],
   ['지붕 접합부','+552.198','0','552.198']
  ])+
  note('상하 기둥 모멘트의 상쇄를 허용하면 2층 양면에서 예상강도를 전부 발휘하는 평형해가 있다. 최대비 1.049163 / 1.049172가 남는다. 별도 HiGHS 선형계획 28,800회와의 전단력 차이는 6.83×10⁻¹³ kN 이내였다.')+
  note('소변위 정역학에서 검토했다. 변형 후 축력의 편심, 두 축의 동시 소성화, 슬래브의 참여, 실제 재료와 분담은 확인되지 않았다. 본문 전단력과 초과 기록은 유지한다.',true);
}

function limits(){
 return header(34,'부록 E   직접해의 690쌍이 남는 이유','기본 18조합 · 1차 모멘트 영점 추적')+
  note('C38에서 한 점 이상 영점을 갖는 부재·조합·주축은 882개다. 전길이 영점 1,134개 중 1,096개가 순경간 안에 있다. 영점 한 점의 비율을 계산하지 않고 주변의 유한한 초과 폭까지 확인했다.')+
  table(['순경간 분류','전체 쌍','영점 위치','개수','남은 쌍'],[
   ['기둥',324,'두 축 / My만 / Mz만 / 없음','160 / 24 / 128 / 12',312],
   ['X 보',162,'Mz 한 곳 / 두 곳','36 / 126',162],
   ['Y 보',216,'Mz 한 곳 / 두 곳','96 / 120',216]
  ])+
  keyValues([
   ['보 246쌍','순경간에 1차 영점이 두 곳이다. 양 해석의 등분포하중이 같으므로 모멘트 차이는 1차식이다.'],
   ['두 곳 모두 만족하려면','수치 오차가 없으면 양쪽 영점에서 모멘트 차이도 0이어야 한다. 서로 다른 두 점에서 0인 1차식은 부재 양단에서도 0이다.'],
   ['수치 여유를 포함해도','허용할 수 있는 단부 차이의 상한은 최대 1.891×10⁻⁹ kN·m다. 실제 양단 차이 중 큰 쪽이 개별 상한의 최소 1,641배였다.']
  ])+
  header(35,'강도 등급과 배치 변경을 통한 재해석','공칭 30·36·40 MPa · 미채택')+
  table(['골조','직접 18¹','확대 18¹','직접 100','확대 100','5% 초과²'],[
   ['C38','690 / 690','432 / 408','3,842','2,694','0 / 0'],
   ['대칭','690 / 688','484 / 450','3,842','2,898','0 / 0'],
   ['비대칭','688 / 688','538 / 498','3,834','3,310','4 / 4']
  ])+
  note('¹ 전길이 / 순경간 쌍 수. 100조건 열은 전길이다. ² 전체 기둥 단부의 5% 증가 초과 수를 직접 / 확대 순으로 적었다. 두 안 모두 4·8·16분할의 분류가 같다.')+
  insight()+
  table(['부재','C38 i단','C38 j단','비대칭 i단','비대칭 j단'],[
   ['C102','+0.69938','−1.71260','−0.24982','−1.82910'],
   ['C201','−0.03797','−0.04940','−0.54828','+0.49192']
  ])+
  note('대칭안에서 2쌍은 패널로 이동했다. 비대칭안에서는 직접해 4쌍이 사라지고 2쌍이 새로 생겼다. 직접 초과 구간은 1,134개에서 1,152개로 늘었고 확대법과 단부 증가율도 악화됐다.')+
  note('별도 대칭 배치 80,190개의 1차 부호 선별에서 기둥 영점 보유쌍은 최소 312개였다. 이 수치를 2차 초과의 하한으로 사용하지 않았다. 대안의 상세 자격과 외부 해석기 비교는 미완료다.')+
  note('본문 C38의 판정을 유지한다. KDS 1.4배 비교 위치, 변곡점 예외와 사업 적용판은 소관 부처 확인이 필요하다. 본 부록의 계산으로 설계·제작·기초·지반 적합성을 승인하지 않는다.',true);
}


export function fullReport38(){
 const base=report38(),n=base.pages.length;
 assert(n===13&&!base.designTransferAllowed&&!base.fabricationApproved&&!base.groundVerified);
 const bodies=[layout(),strength(),mixed(),transfer(),limits()];
 const h=digest(JSON.stringify([base.reviewHash,...bodies]));
 const full=n+bodies.length;
 const pages=base.pages.map((p,i)=>{
  const key='<span class="r">'+(i+1)+' / '+n+'</span>';
  assert.equal(p.split(key).length,2);
  return p.replace(key,'<span class="r">'+(i+1)+' / '+full+'</span>');
 });
 pages.push(...framePages([...Array(n).fill(''),...bodies],base.sourceHash,{from:n,sourceId:h}).slice(n));
 assert.equal(pages.length,18);
 pages.forEach((p,i)=>{
  assert.match(p,new RegExp('class="r">'+(i+1)+' / '+full+'</span>'));
  assert(p.includes((i<n?base.sourceHash:h).slice(0,12)));
  assert.doesNotMatch(p,/NaN|undefined|Infinity/);
 });
 return {...base,title:base.title+' · 배치 민감도 및 1.4배 검산 부록',appendixHash:h,pages};
}
if(import.meta.main){
 const [op,file]=process.argv.slice(2);
 const r=fullReport38();
 const data=(await standaloneReport(r,{preview:true})).replaceAll(new URL('../../assets/fonts/danb/',import.meta.url).href,'../../assets/fonts/danb/');
 assert.equal(data.split('../../assets/fonts/danb/').length,4);
 assert.doesNotMatch(data,/file:\/\/|<script|@import|C:[/\\]|F:[/\\]/i);
 if(op==='--write'&&file&&process.argv.length===4)writeFileSync(file,data,{flag:'wx'});
 else{
  assert(op==='--check'&&process.argv.length===3,'--check or --write NEW_HTML');
  assert.equal(digest(readFileSync(reference,'utf8').replaceAll('\r\n','\n')),digest(data),'Appendix or source pages changed');
 }
 console.log(JSON.stringify({template:r.template,sha256:digest(data),bytes:Buffer.byteLength(data),pages:r.pages.length,
  source:r.sourceHash,appendix:r.appendixHash,status:r.status,designTransferAllowed:r.designTransferAllowed}));
}
