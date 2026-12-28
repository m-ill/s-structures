import {read38} from '../../design/rc31/rc38Packet.js';
import {aggregate38} from '../../design/rc31/rc38Aggregate.js';
import {plan38,elevation38,chart38,moments38} from '../../report/danb/rc38Draw.js';
import {esc} from '../../report/danb/reportKit.js';

const {geometry:g,scope:s,strength:t,extra:e}=read38();
const f=(v,n=3)=>Number(v).toFixed(n);
const stat=(label,value,sub,warning=false)=>'<div class="stat'+(warning?' hot':'')+'"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>';
const card=(name,body,action='')=>'<article class="panel"><div class="row head"><h2>'+name+'</h2>'+action+'</div>'+body+'</article>';
const button=(key,value,name,on=false)=>'<button type="button" data-'+key+'="'+esc(value)+'" aria-pressed="'+on+'">'+esc(name)+'</button>';
const opt=(v,name,on=false)=>'<option value="'+esc(v)+'"'+(on?' selected':'')+'>'+esc(name)+'</option>';
const grid=(head,list)=>'<div class="overflow" tabindex="0" role="region" aria-label="'+esc(head.join(' · '))+'"><table><thead><tr>'+
 head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
 list.map(a=>'<tr>'+a.map((v,i)=>i?'<td>'+esc(v)+'</td>':'<th scope="row">'+esc(v)+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
const tags={removed:'해소',added:'신규',clearBoth:'양쪽 미초과',overlap:'위치 겹침',relocated:'위치 이동'};
const ecc=v=>v?(v>0?'+':'')+Math.round(v*100)+'%':'0%';
const title=r=>r.member+'  /  '+r.combo+'  /  '+ecc(r.offset);

export function scenario(a){
 const p=g.cases.find(p=>p.id===a.node);
 const q=aggregate38(p.minimum,a.size,a.tolerance);
 const pass=g.cases.filter(p=>aggregate38(p.minimum,a.size,a.tolerance).status==='OK').length;
 return '<div class="scenario '+(q.status==='NG'?'bad':'')+'"><span>'+pass+' / 18곳 충족</span><b>'+
  (q.margin>=0?'+':'')+f(q.margin)+' mm</b></div>'+
  '<p>순간격 '+f(q.lower)+' mm · 요구 '+f(q.required)+' mm<br>순간격 기준 골재 치수 상한 '+f(q.allowedMm,4)+' mm</p>'+
  '<p class="hint">두 철근이 각각 지정한 만큼 가까워지는 가정입니다. 입력한 값은 화면 비교에만 쓰고 계산서는 공칭 G20을 유지합니다.</p>';
}
export function jointView(a){
 const p=g.cases.find(p=>p.id===a.node),layout=g.panels[p.floor-1];
 const panel=a.panels?.find(t=>t.id===a.node),layer=panel?.layers[a.layer];
 const site=t.planes.filter(k=>k[0]===a.node);
 return '<div class="metrics">'+stat('골재 간격 · 공칭','18 / 18','G20 기준 충족')+
  stat('최소 순간격',f(g.main.lower)+' mm','여유 '+f(g.main.margin)+' mm')+
  stat('직접 2차 · 18조합','692 → 690','1.4배 초과 쌍',true)+
  stat('상세 설계','확인 필요','구속 · 정착 · 공차',true)+'</div>'+
  '<div class="split"><article class="panel workstation"><div class="row head"><h2>'+a.node+' <small>접합부 상세 · mm</small></h2>'+
  '<div class="segments">'+['평면','입체','높이'].map((v,i)=>button('diagram',i,v,a.diagram===i)).join('')+'</div></div>'+
  '<div class="blueprint">'+(a.diagram===2?elevation38(layout,a.layer):plan38(a.focus,a.diagram===1))+'</div>'+
  '<div class="segments center">'+(a.diagram===2?layout.H.map((h,i)=>button('layer',i,(i+1)+'단',a.layer===i)):
   ['전체','외곽','팔각','마름모'].map((n,i)=>button('focus',i-1,n,a.focus===i-1))).join('')+'</div>'+
  (a.diagram===2?'<p>'+(a.layer+1)+'단의 높이 '+f(layout.H[a.layer])+' mm'+(layer?' · 보근 '+esc(layer.mark)+'과의 거리 하한 '+f(layer.low)+' mm':'')+'</p>':
   '<p>800각 기둥의 D25 주근 16개와 외곽 D22, 내부 D10 후프 두 개입니다. 이 형상은 세 층에서 같습니다.</p>')+'</article>'+
  '<div class="stack">'+card('접합부 선택',
   '<div class="nodes" aria-label="현재 층 접합부 위치">'+g.cases.filter(t=>t.floor===p.floor)
    .map(q=>button('node',q.id,q.id,q.id===p.id)).join('')+'</div>'+
   '<div class="axialHint">열은 +Y 방향 →　행은 +X 방향 ↓</div><div class="facts"><p>후프 피치 <b>'+f(p.pitch)+' mm</b></p><p>요구량 <b>'+f(p.requiredMm2,1)+' mm²</b></p></div>'+
   '<p>주근 '+p.pairs+'쌍 · 보근과 후프 '+p.count+'쌍<br>패널 전단비 X '+f(site.find(r=>r[1]==='X')[2],4)+' / Y '+f(site.find(r=>r[1]==='Y')[2],4)+'</p>',
   '<div class="segments">'+[1,2,3].map(k=>button('floor',k,k+'층',k===p.floor)).join('')+'</div>')+
   card('골재와 위치 오차','<div class="row"><label for="size">굵은 골재</label><select id="size">'+[13,15,16,19,20,25,32].map(n=>opt(n,n+' mm',n===a.size)).join('')+'</select></div>'+
   '<div class="row"><label for="tolerance">철근 1개당 오차</label><output id="tolText" for="tolerance">'+f(a.tolerance,2)+' mm</output></div>'+
   '<input type="range" id="tolerance" min="0" max="5" step="0.01" value="'+a.tolerance+'">'+
   '<div id="outcome" aria-live="polite">'+scenario(a)+'</div>','<button class="text" id="reset">공칭 복원</button>')+'</div></div>'+
  card('횡구속과 배근의 한계','<p class="warning">공칭 간격 여유는 철근 1개당 약 0.072 mm에 해당합니다. 리브·결속선·제작 공차와 다짐은 검증되지 않았습니다. 한 후프를 따라 재는 가정의 최대 지지 순간격 '+f(g.contacts.sameHoop)+' mm는 150 mm를 넘습니다.</p>'+
   grid(['검토 위치','간격 하한 mm','검산 범위'],[
    ['보 주근·기둥 주근 등',f(p.minBars),'접합부 한 곳의 주근 36개'],
    ['보 주근·패널 후프',f(p.beamGap),'6단 × 3종의 후프'],
    ['인접 단',f(g.adjacentMin),'6개 기둥선의 588개 간격'],
    ['다른 주근·기둥 후프',f(g.other),'지지하는 주근을 제외한 거리'],
    ['보 횡철근',f(g.shortest),'연결철근과 후프의 두 교대 방향']
   ])+'<p>같은 철근의 폐쇄부와 의도한 지지 접촉은 겹침을 따로 확인합니다. 내부 마름모의 투영 중심간격 '+f(g.contacts.middle)+' mm에 350 mm 한계를 적용할지는 미확정입니다. 내부 후프의 횡구속·전단 기여는 산입하지 않았습니다.</p>',
   '<button data-file="coordinates" '+(a.rows?'':'disabled')+'>좌표표 JSON</button>');
}

export function list38(a){
 if(!a.rows)return [];
 const terms=a.filter.trim().toUpperCase().split(/\s+/);
 return a.rows[a.method].filter(r=>(a.scope==='all'||r.isBase)&&
  (a.change==='any'||(a.change==='over'?r.over:a.change===r.change))&&
  terms.every(t=>title(r).toUpperCase().includes(t)));
}
export function choices(a,list){
 return '<div class="row"><small>'+list.length.toLocaleString('ko-KR')+'쌍 검색</small><div class="segments">'+
  '<button id="back" aria-label="이전 쌍" '+(!list.length?'disabled':'')+'>←</button><button id="next" aria-label="다음 쌍" '+(!list.length?'disabled':'')+'>→</button></div></div>'+
  (list.length?'<select id="pair" aria-label="부재와 조합">'+list.map((r,i)=>opt(i,title(r)+' · '+tags[r.change],r.key===a.key)).join('')+'</select>':
  '<p>조건에 맞는 쌍이 없습니다. 검색어나 필터를 바꿔 주세요.</p>');
}
export function station38(a,record,axis,zone){
 if(!record){
  const r=a.rows[a.method].find(t=>t.key===a.key);
  record=a.prior?r.previous:r;
  const axes=record.zones.map(z=>z.axis);
  axis=a.axis??(axes.includes('Mz')?'Mz':axes[0]??'Mz');
  zone=record.zones.filter(z=>z.axis===axis)[a.zone];
 }
 const w=zone?.witness;
 const scale=zone?[zone.start,zone.end]:[0,record.length];
 const distance=w&&a.station===null?w.x:scale[0]+(scale[1]-scale[0])*(a.station??.5);
 const loc=moments38(record,axis,distance);
 const value='<div class="readout"><span>1차<b>'+loc.a.toPrecision(6)+'</b></span><span>2차 전체<b>'+loc.b.toPrecision(6)+'</b></span><span>절댓값 차이<b>'+loc.excess.toPrecision(5)+'</b></span></div>';
 return {chart:chart38(record,axis,zone,distance),value,label:'i단에서 '+f(distance*1000,zone?6:3)+' mm',
  tick:Math.round(10000*(distance-scale[0])/(scale[1]-scale[0]))};
}
export function momentView(a){
 const x=s.trial[a.method][a.scope],old=s.baseline[a.method][a.scope],c=s.changes[a.method][a.scope];
 const head='<div class="metrics">'+stat('전 길이 초과',old.over+' → '+x.over,'부재·조합 기준',true)+
  stat('해소 / 신규',c.removed+' / '+c.added,'이전 형상과 비교')+stat('위치 이동',c.relocated+'쌍','동일 축 구간 비겹침')+stat('단부 / 지지면',x.endOver+' / '+x.faceOver,'각 '+x.ends.toLocaleString('ko-KR')+'개 축·단부 값')+'</div>';
 if(!a.rows)return head+card('부재별 검토','<p>두 형상의 단면력을 계산한 뒤 전 길이 초과 구간을 표시합니다. 중단했으면 다시 검산을 누르세요.</p>');
 const list=list38(a),r=list.find(t=>t.key===a.key)??list[0];
 const filter=card('조건 선택','<label>해석 방법<select id="method">'+opt('direct','직접 2차',a.method==='direct')+opt('sway','횡변위 확대',a.method==='sway')+'</select></label>'+
  '<label>검토 범위<select id="scope">'+opt('basic','기본 18조합',a.scope==='basic')+opt('all','전체 100조건',a.scope==='all')+'</select></label>'+
  '<label>변경 구분<select id="change">'+Object.entries({any:'전체',over:'C38 초과',...tags}).map(([v,k])=>opt(v,k,a.change===v)).join('')+'</select></label>'+
  '<form id="filter" role="search"><label for="terms">부재 · 조합 · 편심</label><div class="row"><input id="terms" type="search" autocomplete="off" value="'+esc(a.filter)+'" placeholder="BX11 또는 MIN-EX-N"><button>적용</button></div></form>'+
  '<div id="choices">'+choices(a,list)+'</div><button class="text" id="resetFilter">검색·구분 초기화</button>');
 if(!r)return head+'<div class="explore">'+filter+card('초과 구간','<p>필터를 조정하면 상세 비교가 표시됩니다.</p>')+'</div>';
 a.key=r.key;
 const record=a.prior?r.previous:r;
 const axes=record.zones.map(z=>z.axis),axis=a.axis??(axes.includes('Mz')?'Mz':axes[0]??'Mz');
 const zones=record.zones.filter(z=>z.axis===axis);
 if(a.zone>=zones.length)a.zone=zones.length-1;
 const zone=zones[a.zone],w=zone?.witness;
 const graph=station38(a,record,axis,zone);
 const tools='<div class="segments">'+['J37','C38'].map((n,i)=>button('prior',+!i,n,a.prior===!i)).join('')+'</div>';
 const peak=card(esc(r.member)+' · '+tags[r.change],'<p class="line-id">'+esc(r.combo)+' · 편심 '+ecc(r.offset)+' · '+axis+' · '+(a.prior?'J37 이전':'C38 변경')+'</p>'+
  '<div class="row"><div class="segments">'+['My','Mz'].map(k=>button('axis',k,k,axis===k)).join('')+'</div>'+
  '<select id="zone" aria-label="표시 구간">'+opt(-1,'전 길이',!zone)+zones.map((z,i)=>opt(i,'초과 '+(i+1)+' · '+f((z.end-z.start)*1000,5)+' mm',zone===z)).join('')+'</select></div>'+
  '<div id="plot">'+graph.chart+'</div>'+
  '<label class="station">'+graph.label+'<input aria-label="검산 위치" id="at" type="range" min="0" max="10000" step="1" value="'+graph.tick+'"></label>'+
  '<div id="reading">'+graph.value+'</div>'+
  '<p>단위 kN·m. 차이는 |MⅡ| − 1.4|MⅠ|입니다. 면 위치는 i단에서 '+f(record.lo)+' m와 '+f(record.hi)+' m입니다. '+(zone?'슬라이더는 이 구간의 양 끝 사이를 움직입니다.':'주황 표시는 작은 폭도 보이도록 넓혔습니다.')+'</p>'+
  (w?'<button id="witness" class="text">영점 밖 검산점으로 이동</button>':''),tools);
 const table=card('두 형상의 모든 초과 구간',grid(['형상','축','시작 mm','끝 mm','순경간','최대 초과 kN·m','비영점 검산'],[r.previous,r].flatMap((b,i)=>b.zones.length?
  b.zones.map(z=>[i?'C38':'J37',z.axis,f(1000*z.start,7),f(1000*z.end,7),z.overClear?'포함':'외부',z.amount.toPrecision(6),z.witness?'확인':'미확인']):
  [[i?'C38':'J37','미초과','—','—','—','—','—']]))+
  '<p>초과 쌍과 최종 설계 판정을 구분합니다. 기준 해석과 장주효과 생략은 미확정입니다.</p>','<button data-file="zones">구간 CSV</button>');
 return head+'<div class="explore">'+filter+peak+'</div>'+table;
}

export function capacityView(){
 const {direct:d,sway:m}=t.routes,b=g.base;
 const list=[['축력·2축 휨','sections'],['지지면 단면','atFaces'],['초과 구간의 비영점','nonzero'],
  ['기둥 140 mm 가정','sensitivity'],['기둥 전단 104 mm','columnShear'],['보 전단','beamShear'],['패널 전단','panel'],
  ['기둥·보 강도 관계','hierarchy'],['비틀림 생략 한계','torsion'],['기둥 Vu와 Tu','elasticColumn'],['보 Vu와 Tu','elasticBeam'],
  ['기둥 합벡터 참고','biaxialColumn'],['Ve와 Tu의 횡철근량','steelFlow'],['기둥 추가 응력 등','columnReserve'],['보 추가 검토','beamReserve']];
 return '<div class="metrics">'+stat('축력·휨 검산','66,127건','선정 단면 실패 0건')+
  stat('기둥 최대 전단비',f(m.columnShear.ratio,5),'D22 외곽 두 가닥 가정')+stat('추가 응력비',f(m.columnReserve.ratio,5),'두 경로 각 1,940건 초과',true)+
  stat('기초 연장비',f(b.extensionRatio,5),'하부근 길이 부족',true)+'</div>'+
  card('부재·접합부 강도',grid(['검토 항목','직접 검산 수','최대비','초과','확대 검산 수','최대비','초과'],list.map(([name,k])=>[name,d[k].count,f(d[k].ratio,6),d[k].over,m[k].count,f(m[k].ratio,6),m[k].over]))+
  '<p>단면 검산 총계에는 지지면과 초과 구간의 검산점이 포함됩니다. 단부 예상 휨강도와 탄성 비틀림을 결합한 추가 검토에서 콘크리트 단면응력이 지배합니다. 횡철근을 더 배치해도 이 응력은 변하지 않습니다.</p>'+
  '<p class="warning">전단에 Vc와 내부 후프, 연결철근의 기여를 산입하지 않았습니다. 경사 후프의 정착·폐쇄 자격, 면별 네 가닥의 유효성, 슬래브 참여는 확인이 필요합니다.</p>')+
  '<div class="pair">'+card('불연속 D16 끝단 120개',grid(['별도 형상','간격 충족','채택'],[
   ['수평 90° 외향','0개','보류'],['180° 및 후프 반사','120개','보류'],['확대머리·후프 이동','120개','보류']])+
   '<p>D16 비교 대상은 테두리보 96개와 내부보 24개입니다. 전체 보의 직선 정착 300개와 관통 60쌍은 길이를 검산했습니다. 갈고리의 환산 직선 길이와 확대머리 제품 자격은 별도 확인이 필요합니다.</p>')+
  card('독립기초 6개',grid(['항목','검토값'],[['하부근 필요 / 가용','1,090 / '+f(b.available)+' mm'],
   ['대안 철근망 최소 간격',f(b.minGap)+' mm'],['부분접촉','강도 100조건 × 6개 중 해석별 16건']])+
   '<p>비균일 D25 상부망은 간섭 검토안입니다. 위험단면 밖 하부근 연장 길이가 부족합니다. 해당 건물의 지반 자료가 없어 사용하중의 지지력·침하는 판정하지 않았습니다.</p>')+'</div>';
}

export function basisView(){
 return card('KDS 14 20 20의 1.4배 비교',
  '<p>4.4.2(2)는 압축부재와 구속 보, 기타 지지부재의 전체 2차 모멘트를 탄성 1차 모멘트의 1.4배와 비교합니다. (3)과 (4)는 압축부재의 양단 사이 위치와 주축별 구속을 다룹니다.</p>'+
  '<p class="warning">공개 자료에서 보의 정확한 비교 위치와 변곡점 제외를 허용하는 소관 부처 회신을 확인하지 못했습니다. 이 검산은 두 축의 전 길이를 보수적으로 비교하며, 생략이나 영점 주변 면제를 적용하지 않습니다.</p>'+
  grid(['검토 항목','결과','처리'],[['층·방향 Q','산정 '+e.q.known+' / '+e.q.rows,'미정의 '+e.q.undefined+'건 유지'],
   ['구속 가정 세장비',e.limits.braced.map(n=>f(n)).join(' ~ '),'구속 조건 미확정'],
   ['비구속 추정 세장비',e.limits.sway.map(n=>f(n)).join(' ~ '),'생략 미적용'],
   ['직접해 단부 5%','0 / 7,200','식 (4.4-7)의 EI를 쓴 확대법에서 8건 초과'],
   ['기둥 강성 +1%','단부 1.4배 · 각 15,600개 중 직접 6건, 확대 6건','지지면은 직접 4건, 확대 8건 초과']])+
  '<p>국가건설기준센터에서 확인한 2022.01.11 표시본과 2026.04.09 공개 의견조회안을 비교했습니다. 2026년 학회 해설집의 해당 조항 전문과 최종 개정 적용일은 미확인입니다.</p>'+
  '<p><a href="https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2020%3A2022-01-11" target="_blank" rel="noopener noreferrer">공개 기준 ↗</a>　<a href="https://www.kcsc.re.kr/support/qna" target="_blank" rel="noopener noreferrer">질의회신 안내 ↗</a></p>')+
  card('공칭 골재 조건과 외부 대조',
   '<p>KDS 14 20 01 3.1.1(2)④ 다에서 굵은 골재 공칭치수를 최소 순간격의 3/4 이하로 제한합니다. G20 조건을 서로 다른 철근의 직교부에도 적용했습니다. 각 교차부에 대한 의무 범위와 제작 공차는 확인이 필요합니다.</p>'+
   '<p>동일한 C38 입력에서 OpenSeesPy 3.8.0과 SciPy 1.17.0으로 각각 직접 6,296구간과 확대 3,728구간을 대조했습니다. 경계 위치의 최대 차이는 0.00281 mm 이내였습니다.</p>'+
   '<p>재검산할 때 모델·형상·내력의 요약값을 대조합니다. 앱의 재검산은 외부 해석기를 다시 실행하지 않습니다.</p>'+
   '<p class="hash">C38　'+s.source+'<br>배치　'+g.schedule+'</p>');
}
