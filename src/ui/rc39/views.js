import {esc} from '../../report/danb/reportKit.js';
import {jointDiagram39,beamDiagram39,raftDiagram39,barsPlot39} from '../../report/danb/rc39Draw.js';
import {routes39} from '../../design/rc39/packet.js';

const {min,max}=Math;
const f=(n,d=3)=>n.toFixed(d),mm=x=>f(1e3*x,2),num=x=>x.toLocaleString('en-US');
const p=t=>'<p>'+t+'</p>',note=t=>'<div class="note">'+t+'</div>';
const title=t=>'<h2>'+t+'</h2>',sub=t=>'<h3>'+t+'</h3>';
const card=t=>'<article class="panel">'+t+'</article>';
const draw=s=>'<div class="drawing">'+s+'</div>';
const row=s=>'<div class="row">'+s+'</div>',split=(a,b)=>'<div class="split">'+card(a)+card(b)+'</div>';
const sel=(id,label,v,list)=>'<label>'+label+'<select id="'+id+'">'+list.map(([x,t])=>
 '<option value="'+esc(x)+'"'+(String(x)===String(v)?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
const name=t=>'N'+t.floor+t.nx+t.ny;
const dataTable=(head,body)=>'<div class="scroll"><table><thead><tr>'+head.map(t=>'<th>'+t+'</th>').join('')+
 '</tr></thead><tbody>'+body+'</tbody></table></div>';
const tr=(cells,active=false)=>'<tr'+(active?' class="active"':'')+'>'+cells.map(text=>'<td>'+text+'</td>').join('')+'</tr>';
const table=(h,rows)=>dataTable(h,rows.map(t=>tr(t)).join(''));
const ratio=x=>'<b class="'+(x>1?'bad':'good')+'">'+f(x,4)+'</b>';
const metric=(key,value,extra,color='')=>'<div class="metric"><span>'+key+'</span><b class="'+color+'">'+value+'</b><small>'+extra+'</small></div>';
const pick=(d,k)=>routes39.map(m=>d.strength[m][k]);
const worst=(d,k,t)=>max(...pick(d,k).map(r=>r[t]));
const adjust=(id,val,a,b)=>'<input type="number" id="'+id+'" min="'+a+'" max="'+b+'" step="0.1" value="'+val+'">';
const button=(id,label)=>'<button id="'+id+'">'+label+'</button>';

export function metrics(d){
 const v=d.cage.clearance,a=d.comparison.direct,m=d.mat.geometry.bottom;
 return metric('접합부 간격',d.cage.panels.length+' / 18곳','보–기둥망 최소 '+f(v.panel,2)+' mm','good')+
  metric('직접해 1.4배 초과',a.before.basic.over+' → '+a.after.basic.over+'쌍','기본 18조합 · 702쌍','bad')+
  metric('기둥 전단·비틀림',f(worst(d,'column','stress'),4),'예상강도 기준 · 조건부')+
  metric('하부근 연장 여유','+'+mm(m.deepestMargin)+' mm','전면기초 최심층 · 지반 미확인');
}

export function joint(d,a){
 const c=d.cage,q=c.confinement,panels=c.panels,v=panels.find(t=>name(t)===a.node);
 const linked=d.planes.filter(t=>t.node===a.node);
 return split(row(title(a.node+' · '+v.floor+'층 배근')+sel('node','절점',a.node,panels.map(t=>[name(t),name(t)])))+
  p('기둥 900 × 900 mm · 모서리 4-D29와 나머지 12-D25 · D16 횡근')+
  draw(jointDiagram39({floor:v.floor,nx:v.nx,ny:v.ny}))+p('선택한 절점의 상부 배근입니다. '+(v.ny===1?'Y방향 철근이 연속으로 통과합니다.':'바깥쪽 두 방향 철근은 기둥 안에서 정착합니다.'))+
  note('지그 내부 ±1 mm와 최종 이동 5 mm 한도를 함께 지켜야 합니다. 두 오차를 더하면 순간격 조건을 만족하지 못합니다.'),
  title('시공오차와 간격')+table(['항목','최소 또는 상한'],[
   ['G20 요구 순간격',f(c.clearance.required)+' mm'],['조립체 내부',f(c.clearance.station)+' mm'],
   [a.node+' 보–횡근 ±5',f(v.nominalTies-10)+' mm'],['패널 전체 독립 ±5',f(v.independent5)+' mm'],
   ['조립체 독립 ±5',f(c.clearance.independent5)+' mm'],['지배 횡구속 피치',f(c.pitch.worst)+' mm'],
   ['횡구속 피치 허용',f(q.pitchLimit)+' mm'],['Ash 투영 / 요구',f(q.projectedMinimum,1)+' / '+f(q.need,1)+' mm²']
  ])+sub('접합부 설계비')+table(['방향','전단','휨강도 관계'],linked.map(t=>[t.axis,ratio(t.shear),ratio(t.relation)]))+
  p('패널 횡근의 위치는 ±5 mm, 이웃한 단 사이의 간격 증가는 3 mm 이내입니다. 실측과 정착 확인이 남았습니다.'))+
  card(row(title('18곳 시공오차 비교')+button('layout','배근 좌표 저장'))+
   p('보–횡근 21,600쌍에서 각각 ±5 mm로 움직일 때의 간격 미달이 초안 364쌍에서 0쌍으로 줄었습니다. 1층 X보 주근은 중심에서 ±58.5 mm, 패널 횡근 간격은 137.4 mm입니다.')+
   p('<a id="joints3d" href="'+(location.protocol==='file:'?'rc39-joints.html':'https://m-ill.github.io/s-structures/docs/checks/rc39-joints.html')+'#'+a.node+'" target="_blank" rel="noopener">3D로 '+a.node+'의 간격 확인하기 ↗</a>')+
   dataTable(['절점','보–축근 mm','보–횡근 mm','독립 ±5 mm','여유 mm','미달 쌍'],
    panels.map(t=>tr(['<button data-node="'+name(t)+'">'+name(t)+'</button>',f(t.nominalAxial),f(t.nominalTies),
     '<span class="'+(t.independent5<c.clearance.required?'bad':'')+'">'+f(t.independent5)+'</span>',
     f(t.clear-c.clearance.required),t.independent5Failures],t===v)).join('')));
}

export function beam(d,a){
 const {counts:n,beam:b,ends:e}=d.anchors,o=d.columns;
 return split(row(title('보·기둥 정착')+sel('floor','층',a.floor,[1,2,3].map(i=>[i,i+'층']))+sel('axis','방향',a.axis,[['X','X'],['Y','Y']]))+
  draw(beamDiagram39({axis:a.axis,floor:a.floor}))+p('보의 단부 '+n.beamEnds+'개를 대조했습니다. 갈고리의 외면과 직선 끝을 실측한 반대편 후프 내면에 맞춥니다.')+
  note('반대면과 독립적으로 ±5 mm 이동하면 300개 끝에서 미도달 또는 돌출이 가능합니다. 입력의 직선 정보만으로는 일체성 검토가 NG입니다.'),
  title('보 전체 정착 길이')+table(['구분','요구 mm','가용 mm','비'],[
   ['갈고리 '+n.hook,e.hook],['직선 '+n.straight,e.straight],['관통 '+n.through+'쌍',e.through]
  ].map(([k,v])=>[k,f(v.required,1),f(v.available,1),ratio(v.ratio)]))+
  sub('보 횡보강')+table(['구분','검토값'],[
   ['후프와 연결철근',num(n.hoops)+'조 · '+num(n.crossTies)+'본'],['최소 피복',f(b.coverAt5)+' mm'],
   ['최소 순간격',f(b.minClearAt5)+' mm'],['지지 간격 상한',f(b.supportAt2)+' mm'],
   ['135° / 90° 꼬리 길이','80 ±5 / 57.7 ±0.3 mm'],['폐합부 상대변위','1 mm 이내']
  ])+p('지그 내부 ±2 mm와 최종 이동 5 mm를 함께 제한합니다. 1층 X보는 굽힘 구간을 10 mm 앞당겨 후프 자체 간섭을 피했습니다. 리브와 실제 가공 치수는 미확인입니다.'))+
  card(title('기둥선 6개 · 연속근 '+o.count+'본')+
   table(['제품','개수','일반 인장 mm','기초 여유 mm','지붕 여유 mm','기초 1.25배 여유 mm'],o.groups.map(g=>
    [g.designation,g.count,f(g.ld),f(g.baseMargin),f(g.roofMargin),f(g.extendedBaseMargin)]))+
   note('D29 하단 총오차가 ±25 mm이면 일반 정착 여유는 '+f(o.groups[1].measured25Margin)+' mm입니다. ±40 mm에서는 '+f(o.groups[1].measured40Margin)+' mm입니다. 1.25배 가정은 두 경우 모두 미달합니다. 기초 하부근 탭에서 총오차에 따른 값을 확인할 수 있습니다.'));
}

export function shear(d,a){
 const sets=pick(d,'transfer'),v=d.strength.sway.column.at;
 const metrics=(k,label)=>[label,...['column','beam'].map(g=>ratio(worst(d,g,k)))];
 const list=[['fy400','공칭 fy 기준'],['minus13','공칭 도심 −13'],['allSteel','일괄 d = 437'],['joint','437 + 접합부 상한'],['reversalTrial','추가 역전단 제한 가정']];
 const values=k=>[0,1,2].map(i=>max(...sets.map(r=>r[k][i].ratio)));
 return split(title('기둥 유효깊이 감도')+p('전단 수요는 예상강도로 유지하고 인장근을 분류하는 가정을 바꿉니다.')+
  sel('trial','가정',a.trial,list)+draw(barsPlot39('층별 지배비',values(a.trial).map((n,i)=>[(i+1)+'층',n])))+
  table(['감도','1층','2층','3층','초과 행'],list.map(([k,title])=>[title,...values(k).map(ratio),
   num(sets.reduce((s,z)=>s+z[k].reduce((x,t)=>x+t.over,0),0))]))+
  note('공칭 항복 400 MPa에서 d를 산정하면 접합부 전달 상한 적용 후에도 2층 2,400행이 남습니다. 마지막 행의 역전단 15 kN 가정은 설계에 적용하지 않았습니다.'),
  title('예상강도 도심 · 조건부')+p('Mpr 계산 시 인장 항복 500 MPa, Vc = 0, θ = 45°')+
  table(['검토비','기둥','보'],[metrics('stress','전단·비틀림'),metrics('flow','철근 분담'),metrics('threshold','비틀림 문턱'),metrics('residual','잔여 전단'),metrics('closedOnly','외곽만 인정'),metrics('ratio','적용 조건 최대')])+
  sub(v.member+' · '+v.axis+' 방향 지배')+p('기둥 연결철근 2본에 전단 기여를 인정하고 외곽 폐쇄부만 비틀림에 사용했습니다.')+
  table(['항목','값'],[['Pu',f(v.Pu)+' kN'],['Ve',f(v.Ve)+' kN'],['T',f(v.T)+' kN·m'],['유효깊이',f(v.d)+' mm'],['전단 투영면적',f(v.Av)+' mm²']]))+
  card(title('2·3층 횡근 조정안 · d = 437 mm')+
   p('2·3층 순기둥을 각 26구간에서 33구간으로 나눴습니다. 기존 부재력과 전단력 상한을 유지합니다. 두 경로에서 더 큰 비를 표시합니다.')+
   table(['층','공칭 mm','상한 mm','전단 단독','철근 분담','합성식 유지','외곽만 인정'],[0,1,2].map(i=>{
    const group=pick(d,'dense').map(t=>t.floors[i]);
    return [i+1,f(group[0].nominal),f(group[0].s),...['ratio','flow','combined','outer'].map(k=>ratio(max(...group.map(v=>v[k]))))];
   }))+
   sub('2층 간격 대안과 2·3층 총 추가량')+
   table(['구간 수','한계 mm','전단비','초과 행','철근 증량 kg'],d.supplement.spacing.map(t=>
    [t.n,f(t.s),ratio(t.shear),num(t.ng),num(t.addedKg)]))+
   p('32구간에서 철근 분담비가 1에 가까워 33구간을 검토했습니다. 추가 자중과 기둥 단부·패널의 간격 일치 요구는 미확인입니다.')+
   note('동시 탄성 토크에 비틀림 무시 조건을 적용하고 4가닥 전단 기여를 인정하면 전단 단독 초과는 4,800행에서 0행으로 줄어듭니다. 합성식을 유지하면 4,800행이 남습니다. 배근 좌표에 대안을 분리해 저장합니다.'))+
  card(title('재료와 시공오차를 바꾼 경우')+
   table(['보 전단 감도','최대비','초과 행'],[[ '국소 최장 간격을 전체에 적용',d.supplement.fullInterval],
    ['같은 조건에서 유효면적 95%',d.supplement.credit95]].map(([k,u])=>[k,ratio(u.ratio),u.over]))+
   p('기둥 콘크리트를 70 MPa로 가정해 고정 축력에서 단면 평형을 다시 풀었습니다. 2층 33구간에서 공칭 '+d.supplement.material.overNom+'행, 좌표 ±5 mm 상한 '+d.supplement.material.overBox+'행이 초과합니다. 현재 횡구속량도 부족해 채택을 보류했습니다.'))+
  card(title('강막과 변형 적합을 고려한 추가 비교')+
   table(['층','전단 kN','토크 kN·m','합성비','추가 종근 mm²'],d.supplement.diaphragm.map((t,i)=>
    [i+1,f(t.shear,2),f(t.twist,2),ratio(t.stress),num(Math.ceil(t.addLongitudinal))]))+
   note('축력과 하중을 고정한 탄성 기둥 조건에서 2층의 단면 및 횡근 검토가 개선됩니다. 비틀림 추가 종근과 축휨 철근의 중복 사용을 배제하려면 별도 검토가 필요해 기존 NG를 유지합니다.'))+
  card(title('저축력 휨부재의 순경간 검토')+table(['층','순높이 mm','450 + 13','568.17 + 13','바깥 열 + 13'],d.lowAxial.map(t=>[t.floor,t.span,...[t.all,t.other,t.outer].map(ratio)]))+
  p('표는 4d / 순높이입니다. 전단에 유리한 큰 깊이가 순경간에는 불리합니다. 적용 기준과 저축력 상세를 함께 확인해야 합니다.'));
}

export function mat(d){
 const m=d.mat,g=m.geometry,x=m.reference,t=m.loads,p0=g.placement;
 return split(title('전면기초 대안 · 9.70 × 11.90 m')+p('두께 840 mm · D19 상하부 · 기둥 배근은 같은 고정단 반력 사용')+
  draw(raftDiagram39(m))+table(['위치','h + ld','가용','평균 여유','최심층 여유'],[['하부',g.bottom],['상부',g.top]].map(([k,b])=>
   [k,mm(b.required),mm(b.available),mm(b.margin),mm(b.deepestMargin)]))+
  note('기존 독립기초 '+x.extensionCount+'곳은 연장 검토비 '+f(x.extension)+'로 기각했습니다. 전면기초 대안은 실제 입력이나 지반 조건에 적용되지 않았습니다.'),
  title('기둥근 매입 오차 확인')+
  '<label class="block">총오차 한도 (mm) '+adjust('tip',50,0,50)+'</label><div id="embed"></div>'+
  sub('배치와 접촉')+table(['검토 항목','값'],[['수평 ±3 최소 간격',mm(p0.jig3Gap)+' mm'],['수평 ±5 간격',mm(p0.clear5)+' mm'],
   ['지압 범위',f(t.minGrossKPa,1)+' ~ '+f(t.maxGrossKPa,1)+' kPa'],['필요 마찰계수',f(t.requiredFriction,4)],
   ['띠 전단비',ratio(m.checks.stripShear)],['2방향 전단비',ratio(m.checks.punching)]])+
  p('계수하중에 대한 평면 지압입니다. 해당 부지의 허용 지내력, 침하, 부력, 마찰과 균열폭은 확인이 필요합니다.'))+
  card(title('D29 정착을 늘린 별도 전면기초 대안')+
   table(['두께 mm','매입 mm','하단 여유 mm','망 여유 mm','직사각 판 검토비','정사각 판 검토비'],
   d.supplement.thick.map(v=>[v.h,v.e29,f(v.tip29,2),f(v.margin50,2),ratio(v.rectangle),ratio(v.square)]))+
   p('D13·D16 혼합망과 6단 후프 가정입니다. 하단은 1.25배 정착길이와 총오차 ±25 mm, 망은 끝 오차 ±50 mm 감도입니다. 5단을 유지하면 3.85 mm 간섭이 발생합니다.')+
   note('6단으로 바꾸더라도 후프 아래 비구속 구간과 D29 상부 연속길이 검토가 남습니다. 지반 확인 전까지 모든 전면기초 대안의 설계 적용을 보류합니다.'));
}

export function tipValue(d,x){
 const b=d.columns.groups[1];
 if(!Number.isFinite(x)||x<0||x>50)return note('0부터 50 mm 이내의 총오차를 입력하세요.');
 return '<div class="result">'+f(705-x-b.ld,2)+' mm 여유</div>'+
  p('D29 최단 '+f(705-x,1)+' mm, 필요 '+f(b.ld,2)+' mm, 하단 피복 '+f(135-x,1)+' mm')+
  p('길이 감도입니다. 단부 허용오차와 피복은 별도 확인합니다. 하부망의 수평 이격 조건은 그대로 유지합니다.');
}

const labels={removed:'해소',added:'신규',kept:'유지',clearBoth:'양쪽 미초과'};
export function moment(d,a){
 const z=d.comparison[a.method],b=z.after[a.scope],v=z.change[a.scope];
 return card(row(title('1.4배 초과 이력')+
  sel('method','방법',a.method,[['direct','직접 2차'],['sway','횡변위 확대']])+
  sel('scope','조건',a.scope,[['basic','기본 18조합'],['all','전체 100조건']]))+
  table(['C38','해소','신규','유지','C39','순경간 안','전체'],[[z.before[a.scope].over,v.removed,v.added,v.kept,b.over,b.clear,b.pairs]])+
  p('같은 부재·조합·편심에서 두 축과 전 길이를 비교합니다. 1차 모멘트 영점 밖에서도 초과가 확인된 구간은 '+num(b.finiteWitnesses)+'개입니다.')+
  note('1.4배를 적용하는 위치와 변곡점 처리에 관한 공식 회신이 없어 초과를 유지합니다. 단부와 지지면의 초과는 각각 '+b.endOver+'건과 '+b.faceOver+'건입니다.'))+
  card(row(title('부재·조합별 원장')+sel('change','분류',a.change,[['any','전체'],...Object.entries(labels)])+
   '<input type="search" class="filter" id="search" placeholder="부재 또는 조합 검색" aria-label="부재 또는 조합 검색" value="'+esc(a.search)+'">')+
   '<div id="sheet"></div>');
}

export function visibleRows(a){
 return a.rows?.[a.method].filter(t=>(a.scope==='all'||t.base)&&(a.change==='any'||a.change===t.type)&&
  (t.member+' '+t.combo).toUpperCase().includes(a.search.trim().toUpperCase()))??[];
}
export function ledgerView(a){
 if(!a.rows)return p('저장된 요약값을 표시 중입니다. 변경 원장을 계산하면 7,800쌍의 이력을 검색할 수 있습니다.')+button('load','원장 계산 시작');
 const hits=visibleRows(a);
 const per=12,n=Math.ceil(hits.length/per);
 a.page=max(0,min(a.page,n-1));
 if(!hits.length)return p('일치하는 부재·조합이 없습니다.');
 const start=a.page*per,list=hits.slice(start,start+per);
 const current=list[a.index]??list[0];
 const offset=t=>(t.offset>0?'+':'')+t.offset*100+'%';
 const loc=(t,k)=>t[k].length===0?'—':t[k].map(b=>b.axis).join(', ');
 const before=hits.length>per?'<button id="prev"'+(!a.page?' disabled':'')+'>이전</button> '+(a.page+1)+' / '+n+
  ' <button id="next"'+(a.page+1>=n?' disabled':'')+'>다음</button>':'';
 const cells=[['C38',current.before],['C39',current.zones]].flatMap(([k,z])=>z.map(u=>{
  const w=u.witness;
  return [k,u.axis,mm(u.start),mm(u.end),w?mm(w.x):'—',w?w.first.toPrecision(5):'—',w?w.second.toPrecision(5):'—',
   w?.capacityRatio==null?'별도 재검산':f(w.capacityRatio,7)];
 }));
 return '<div class="row actions"><strong>'+num(hits.length)+'쌍</strong>'+before+
  button('pairs','필터 결과 CSV')+button('zones','초과 구간 CSV')+'</div>'+
  dataTable(['부재','조합','편심','변화','C38 축','C39 축'],list.map((t,i)=>tr([
   '<button data-id="'+i+'">'+esc(t.member)+'</button>',esc(t.combo),offset(t),labels[t.type],
   loc(t,'before'),loc(t,'zones')],current===t)).join(''))+
  sub(esc(current.member+' · '+current.combo+' · '+offset(current)))+
  (cells.length?table(['입력','축','시작 mm','끝 mm','내부점 mm','M₁','M₂','단면비'],cells)+
   p('M₁과 M₂는 내부점의 1차 및 전체 모멘트(kN·m)입니다. 강도 포함 재검산으로 C39의 단면비를 확인할 수 있습니다.'):
   p('두 모델에서 모두 초과가 없습니다.'));
}
