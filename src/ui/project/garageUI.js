import {capStudy} from '../../design/garage/capStudy.js';
import {sectionCard} from '../../report/danb/garageSections.js';
import {precastLoads} from '../../design/garage/precast.js';
import {renderDetails} from './garageDetails.js';
import { garageSheets,garagePlan,legend } from '../../report/danb/garageSheets.js';
import { esc } from '../../report/danb/reportKit.js';
import { garageRows,category,controls,governing,panelStudyRows } from '../../design/garage/summary.js';
import { garageTrace } from '../../design/garage/trace.js';
import { stationText } from '../../design/garage/repair.js';

const types={beam:'보',column:'기둥',slab:'바닥판',joint:'접합부',wall:'벽체',foundation:'기초'};
const families={beamColumn:'RC 보·기둥',precast:'PC·중공판',slab:'데크·RC판',cap:'말뚝기초',wall:'벽체',mat:'매트',ground:'지반판'};
const state={NG:'NG',NOT_CHECKED:'미검토',REVIEW:'확인',OK:'OK'};
const cases={service:'사용',strength:'강도',dead:'고정',erection:'시공'};
const n=(x,p=2)=>Number.isFinite(x)?Number(x.toFixed(p)).toLocaleString('en-US',{maximumFractionDigits:p}):'—';
const e=esc;
const cta=(key,title)=>'<button data-action="'+key+'">'+title+'</button>';
const tail=(key,title,html)=>'<details><summary>'+e(key)+' · '+e(title)+'</summary>'+html+'</details>';
const tbl=(head,rows)=>'<div class="grid"><table><thead><tr>'+head.map(a=>'<th>'+e(a)+'</th>').join('')+
  '</tr></thead><tbody>'+rows.map(v=>'<tr>'+v.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const lines=(a,v)=>tbl(a,v.map(q=>q.map(e)));
const cards=rows=>'<div class="metrics">'+rows.map(([k,x,j])=>'<div class="card">'+e(k)+'<b>'+e(x)+'</b>'+(j?'<em>'+e(j)+'</em>':'')+'</div>').join('')+'</div>';
const notice=x=>'<div class="attention">'+e(x)+'</div>';
const tally=(v,k)=>v.summary.families[k]?.counts??{total:0,NG:0,NOT_CHECKED:0};
const badge=s=>'<b class="pg-'+(state[s]?s:'NOT_CHECKED')+'">'+e(state[s])+'</b>';
const link=(i,k)=>i==null?e(k):'<button class="pg-link" data-row="'+i+'">'+e(k)+'</button>';
// A solved revision is read-only. Keep navigation labels separate from
// the result, so switching members does not rebuild thousands of options.
const navigation=new WeakMap();
function viewIndex(v){
  let stored=navigation.get(v);
  if(!stored){
    const rows=garageRows(v);
    stored={index:new Map(rows.map((r,i)=>[r.id,i])),
      choices:rows.map(x=>'<option value="'+e(x.id)+'">'+e(x.mark)+'</option>').join('')};
    navigation.set(v,stored);
  }
  return stored;
}
const idx=v=>v?viewIndex(v).index:null;
const nav=(a,v)=>Object.entries(a).map(([k,t])=>'<option value="'+e(k)+'"'+(v===k?' selected':'')+'>'+e(t)+'</option>').join('');
const no=s=>String(s).padStart(2,'0');

export function garageOverview(req,v,i=0) {
  const g=req.garage,sheets=garageSheets(g);
  const p=sheets[i]??sheets[0];
  const index=idx(v),a=g.layout.levels;
  const pick=sheets.map((q,j)=>'<option value="'+j+'"'+(q===p?' selected':'')+'>'+e(q.code+'　'+q.title)+'</option>').join('');
  const piles=[...g.piles.caps,...g.piles.mats,...g.piles.walls].reduce((s,f)=>s+(f.spec??f).piles.length,0);
  const count=k=>a.reduce((s,l)=>s+l[k].length,0);
  const head=cards([['보 · 기둥',n(count('beams'))+' · '+n(count('columns'))],['벽체',n(count('walls'))],
    ['바닥판',n(count('slabs')),'계단 별도'],['말뚝',n(piles)+' 본']]);
  const metrics=v?lines(['범위','전체','NG','미검토'],Object.keys(types).map(k=>{
    const {total,NG,NOT_CHECKED}=tally(v,k);return [types[k],n(total),n(NG),n(NOT_CHECKED)];
  })):lines(['층','표고 mm','보','기둥','판'],a.map(l=>[l.id,n(l.z),l.beams.length,l.columns.length,l.slabs.length]));
  const status=v?notice('부족과 외부 확인 항목이 남아 있는 검토용 계산서입니다. 부재별 대표 상태는 NG를 먼저 표시합니다.'):
    '<p class="callout">도면을 확인하고 하중과 기존 상세를 검토하세요. 시공 단계부터 바닥판·접합부·말뚝 반력까지 한 번에 계산합니다.</p>';
  return '<div class="drawing-top"><h2>'+e(req.context?.name??'주차장')+'</h2>'+
    '<select id="drawingSheet" aria-label="구조 도면">'+pick+'</select></div>'+
    '<div class="split"><div><div class="plan pg-plan">'+garagePlan(p,{live:true,index})+
    '</div><small>'+legend+'</small><p>'+e(p.tiles?.length?'구역을 누르면 확대 도면으로 이동합니다.':v?'도면의 부재를 선택하면 검토 경로를 표시합니다.':'실행 후 검토 경로를 볼 수 있습니다.')+'</p></div>'+
    '<section><h3>'+e(p.title)+'</h3><small>기둥과 벽체는 하부 층 기준 · 단위 mm</small>'+head+metrics+
    status+cta('loads','하중·해석')+' '+cta('edits','단면·배근')+(v?' '+cta('results','부재 검토')+' '+cta('paper','계산서 열기'):'')+'</section></div>';
}

const fields=['wet','finish','soil','live','designLive','work'];
export function garageLoads(req,v) {
  const g=req.garage;
  const slabs=g.layout.levels.flatMap(l=>[...l.slabs,...l.stairs??[]]);
  const weights=new Map(g.precast.slabs.map(d=>[d.id,precastLoads(d)?.wetKPa]));
  const input=(z,i,k)=>{
    if(k==='wet'){
      const direct=g.piles.ground?.rooms?.some(r=>r.parts?.some(p=>p.loadZone===z.id));
      if(direct)return '기초 별도';
      const group=slabs.filter(s=>s.zone===z.id);
      if(group.length&&group.every(s=>['HCS','PC'].includes(s.material))){
        const values=[...new Set(group.map(s=>n(weights.get(s.calc),4)))];
        return '<span title="제품 순단면과 덧침에서 산정">'+values.join(' / ')+'</span>';
      }
    }
    return v?n(z[k],3):'<input type="number" step="any" min="0" style="width:82px" aria-label="'+e(z.id+' '+k)+'" value="'+e(z[k])+
   '" data-zone="'+i+'" data-param="'+k+'">';
  };
  let html='<h2>용도별 하중 산정</h2><p>단위 kN/m² · 판 타설분과 보 중복 체적을 제외해 골조에 전달합니다. 중공판은 공제 단면으로 자중을 재계산합니다.</p>'+
    tbl(['구역','용도','타설·자중','마감','토사','골조 L','판 L','작업 W'],
      g.zones.map((z,i)=>[e(z.id),e(z.title),...fields.map(k=>input(z,i,k))]));
  if(!v)return html+notice('골조 활하중과 국부설계 활하중을 구분하세요. 평면과 판 형상은 단면·배근 탭의 입력에서 수정할 수 있습니다.');
  const a=v.ledger,f=v.foundations.totals;
  return html+cards([['전달 판 면적',n(a.area)+' m²'],['경계 편심',n(a.offsetArea)+' m²'],['미연결',n(a.openArea)+' m²'],
    ['기초 할당',n(f.assigned)+' kN'],['인접동 경계',n(f.tower)+' kN']])+
    (a.overlap?tail('기둥·벽체와 중복되는 자중 공제',n(a.overlap.count)+'개 · '+n(a.overlap.total,3)+' kN',
      '<p>중복 부피 '+n(a.overlap.volume,3)+' m³</p>'+a.overlap.holds.map(notice).join('')):'')+
    (v.gaps.length?tail('연결 높이 추가 확인',n(v.gaps.length)+'곳',
      lines(['층','하부','상부','하부 상단 mm','상부 하단 mm','차이 mm'],v.gaps.map(x=>
        [x.level,x.low,x.high,n(x.lowerTop),n(x.upperBottom),n(x.gap)]))):'')+
    '<h3>단계별 평형과 수직 변위</h3>'+lines(['활성 층','하중','자유도','재하 kN','지점 kN','상대 오차','최대 |Z| mm'],
    v.diagnostics.flatMap(p=>p.cases.map(c=>[p.level??p.stage,c.key,n(p.free),n(-c.applied[2]),n(c.support[2]),c.rel.toExponential(2),n(c.maxNodalUzMm,3)])))+
    notice('시공 단계별 증분 변위입니다. 거치·타설 E, 작업 W, 마감·상재 D, 골조 활하중 L을 구분합니다. P-Δ·횡력과 기초 상호작용은 별도 검토합니다.');
}
export function updateZone(d,t) {
  const z=d.req.garage.zones[t.dataset.zone],k=t.dataset.param;
  if(!z||!fields.includes(k))throw new Error('하중 항목 확인');
  z[k]=t.valueAsNumber;
}

export function garageEdits(req,result,v) {
  if(!v) {
    const {design={},rc}=req.garage;
    const lock=(key,label)=>'<label><input data-lock="'+key+'" style="width:auto" type="checkbox" '+(design[key]?'checked':'')+'> '+label+'</label>';
    return '<h2>원형 보존과 배근 보완</h2>'+lock('lockBeams','보 배근 고정')+lock('lockPanels','판 배근 고정')+
      '<p>보는 기존 단면·지름·철근 층을 유지하고 같은 일람을 사용하는 전체 구간에서 주근 개수와 전단근 간격을 비교합니다. 판은 등록된 대안만 검토합니다.</p>'+
      '<div id="pgEdit">'+renderDetails(req.garage)+'</div><h3>RC 보 일람</h3>'+
      lines(['RC 보','폭×춤','구간','상부 / 하부 / 전단근'],rc.beams.flatMap(r=>r.stations.map(s=>[r.id,r.widthMm+'×'+r.depthMm,s.name,stationText(s)])))+
      '<details><summary>상세 입력 편집</summary><p>단위 mm · 각 부재와 상세의 ID를 유지하세요. 적용하면 형상 및 하중 연결을 다시 검사합니다.</p>'+
      '<button data-action="expandModel">입력 불러오기</button><textarea id="garageRaw" style="width:100%" rows="15" hidden></textarea>'+
      cta('applyGarage','입력 적용')+' '+cta('undoGarage','편집 취소')+'</details>';
  }
  const d=result.comparison;
  return '<h2>변경 근거와 재해석</h2>'+(!d?'<p>원안 단독 검토입니다.</p>':cards([
    ['변경한 상세',result.changes.length],['NG → OK',d.resolved.length],['악화·누락',d.regressions.length],
    ['원안 NG',d.base.NG],['변경안 NG',d.trial.NG]]))+
    '<label>검토 의견<textarea id="comment" maxlength="600" rows="2"></textarea></label>'+
    (d?lines(['일람·위치','구간','원안','보완안','선정 근거'],result.changes.map(r=>[r.id,r.position??r.detail,r.from,r.to,r.reason])):'')+
    (result.issues.length?tail('보완 보류',result.issues.length+'건',lines(['위치','사유'],result.issues.map(r=>[r.id,r.reason]))):'')+
    (d?.regressions.length?notice('악화·누락 발생. 선택 개정을 보류하고 원안을 확인하세요.')+lines(['대상','검토'],d.regressions.map(r=>[r.id,r.check])):'');
}

function stripPanel(s){
  return tail('벽체 하부 지지 대조 '+s.id,s.connected+' · 사용 조합 · 미채택',
    notice(s.source)+
    lines(['벽체','지점','X mm','Y mm','상부 N kN'],s.added.map(x=>[
      x.sourceId,x.id,n(x.x),n(x.y),n(x.N)]))+
    lines(['독립군','산정 / 본','원안 N','대안 N','원안 최대','대안 최대'],s.after.groups.map((x,i)=>{
      const b=s.before.groups[i];
      return [x.id,x.calculated+' / '+x.count,n(b.N),n(x.N),n(b.max),n(x.max)];
    }))+
    lines(['연결판 두께 mm','원안 탄성 최대','대안 탄성 최대','대안 최소','기준 kN'],s.after.plates.map((x,i)=>[
      x.depth,n(s.before.plates[i].fine,3),n(x.fine,3),n(x.low,3),n(x.limit)]))+
    lines(['두께 mm','원안 강체 최소','대안 강체 최소','원안 탄성 최소','대안 탄성 최소','축강성 배율'],s.after.plates.map((x,i)=>[
      x.depth,n(s.before.plates[i].rigidMin),n(x.rigidMin),n(s.before.plates[i].low),n(x.low),n(x.ratio)]))+
    notice('세분 탄성판은 기준 축강성의 한 조합입니다. 음수는 인발이며 두부 정착과 접촉을 점검해야 합니다. 사용 반력과 축력 단위는 kN입니다. 연결판과 독립군은 별도 가정입니다. 전달 경로, 판의 두께·휨·전단·정착과 지반 조건은 미확정입니다.'));
}

function diagnostics(s,v){
  if(!s)return '';
  const {spans,strands,pins,boundary}=s;
  if(!(spans.length||strands.length||pins||boundary.length||s.strips?.length))return '';
  const {index}=viewIndex(v),jump=id=>link(index.get(id),id);
  const marks=rows=>[...new Set(rows)].map(jump).join(' ');
  const count=spans.reduce((sum,r)=>sum+r.matched,0);
  return '<h3>원안 추가 대조 · 미채택</h3>'+
    cards([['단순보 지표 일치',count+' / '+spans.reduce((sum,r)=>sum+r.total,0)],
      ['회전 해제 대조',pins?.rows.length??0],['강연선 배치 대조',strands.length],
      ['매트 경계 대안',boundary.reduce((n,r)=>n+r.variants.length,0)]])+
    '<p>아래 위치를 선택하면 원안 기준의 추가 검산을 확인할 수 있습니다. 선택한 개정의 설계 판정에는 합산하지 않습니다.</p>'+
    (spans.length?tbl(['경간','원표','적용 위치'],spans.map(x=>[e(x.detail||x.id),e(x.page),marks(x.memberIds)])):'')+
    (strands.length?tail('강연선 배치',strands.length+'곳',marks(strands.map(r=>r.id))):'')+
    (boundary.length?'<p>매트 경계 대조　'+marks(boundary.map(r=>r.id))+'</p>':'')+
    (s.strips??[]).map(stripPanel).join('')+
    (pins&&!pins.rows.length?notice(pins.holds.join(' · ')):'');
}
const stressRange=x=>x?n(x[0],3)+' ~ '+n(x[1],3):'—';
function diagnosticPath(s,id){
  if(!s)return '';
  const q=s.strands.find(r=>r.id===id);
  const pin=s.pins?.rows.find(r=>r.id===id);
  const matches=s.spans.filter(r=>r.memberIds.includes(id));
  const boundary=s.boundary.find(r=>r.id===id);
  const strips=(s.strips??[]).filter(t=>t.after.groups.some(g=>g.id===id)||t.added.some(x=>x.sourceId===id));
  if(!q&&!pin&&!matches.length&&!boundary&&!strips.length)return '';
  let body='<h3>원안 추가 대조 · 미채택</h3><p>설계력 대체와 자동 보완에 사용하지 않은 가정입니다.</p>';
  if(pin){
    body+='<h3>양단 회전 해제 전후</h3>'+lines(['완성 단계','M+ kN·m','M− kN·m','V kN'],[['원안',pin.before],['회전 자유',pin.after]]
      .map(([label,d])=>[label,n(d.positiveKNm),n(d.negativeKNm),n(d.shearKN)]))+
      notice('강축 단부 회전 조건만 함께 변경한 별도 해석 · '+s.pins.source);
  }
  const cuts=s.distribution?.flatMap(r=>r.rows).find(r=>r.id===id);
  if(cuts)body+=tail('회전 해제안의 원표 차이 분해','강도 조합 · kN·m, kN',
    lines(['항목','원표','표시차','하중차','위치차','해제안','차이'],cuts.fields.map(q=>[q.label,n(q.printed),n(q.grossDelta,3),
      n(q.weightDelta,3),n(q.locationDelta,3),n(q.pinned,3),n(q.delta,3)]))+
    notice('총단면 계산식에서 순자중과 판 하중, 기둥면과 순경간 검토 위치 순으로 대조합니다. 별도 해제안 골조와의 검산 오차는 계산서에 표시합니다.'));
  for(const z of matches)body+=tail('중심간 단순보 검산',z.detail+' · p.'+z.page,
    lines(['항목','원표','단순보','단위중량 변경','형식 포락','위치'],z.fields.map(r=>[r.label,n(r.printed),n(r.computed),n(r.project),n(r.frame),r.member]))+
    notice('kN·m, kN · 골조는 같은 일람 및 하중 구역의 구간별 포락입니다. '+z.holds.join(' · ')));
  if(q){
    const values=[['계산 상세',q.base],['도면 배치',q.study]];
    body+='<h3>강연선 배치 비교</h3>'+
      lines(['배치','가닥','중심 mm','유효 kN','휨강도 kN·m','사용응력 MPa','대조'],
        values.map(([label,d])=>[label,d?.count,n(d?.bottomY),n(d?.pe),n(d?.positiveKNm),stressRange(d?.serviceMPa),state[d?.status??'NOT_CHECKED']]))+
      notice([q.source,...q.holds].join(' · '));
  }
  body+=strips.map(stripPanel).join('');
  if(boundary)body+='<h3>매트 경계와 직접하중 대조</h3>'+notice(boundary.source)+
    lines(['가정','지점 수','경계점','원표점 합','경계 반력','평균 절대차','차이율 중앙값'],boundary.variants.map(q=>[
      q.label,q.points,q.edgePoints,n(q.pileN),n(q.edgeN),n(q.meanAbs),
      Number.isFinite(q.medianRelative)?n(100*q.medianRelative)+'%':q.holds?.join(' · ')]))+
    notice('단위 kN · 경계점은 가상 지지입니다. 경계와 실별 하중, 점당 강성은 미확정입니다. 외곽을 넓힌 대안은 인접 구조와 겹칠 수 있습니다.');
  return body;
}

export function garageResults(result,v) {
  const s=result.reference.summary;
  const common=result.reference.rows.flatMap(r=>{
    const a=r.comparisons.filter(c=>c.commonCentroid);
    if(!a.length)return [];
    const c=a[0],x=c.commonCentroid,t=c.inputResolution[0];
    return [[t.page,r.mark,t.value.toFixed(t.digits),x.count,n(x.mm,9),x.verified,x.moved,a.length,x.hits]];
  });
  const resistance=result.reference.rows.filter(r=>r.overturning?.some(x=>x.factor!==x.reactionFactor));
  return '<h2>부재별 검토와 원표 대조</h2>'+cards([['검토 대상',n(v.summary.counts.total)],['NG',n(v.summary.counts.NG)],
    ['미검토',n(v.summary.counts.NOT_CHECKED)],['말뚝 반력',n(v.summary.calculated)+' / '+n(v.summary.linked)]])+
    (s.some(a=>a.printed)?tail('원표 검산','동일 입력 대조',lines(['분류','출력값','일치','추정 방식','반올림 범위','차이','제외'],
      s.map(a=>[families[a.family],a.printed,a.matched,a.method,a.resolution,a.different+a.missing,a.duplicate+a.fitted]))+
      notice('중복·계수 역산은 제외합니다. 표의 출력 정밀도와 입력 반올림 범위, 추정 계산법의 재현은 구분합니다.')):'')+
    (common.length?tail('PC 보 강선 도심의 표시 정밀도','원표 재계산만',
      lines(['원표','형식','표시 mm','가닥','예시 mm','전체','변동','입력폭','예시 수'],common)+
      notice('변동은 예시 도심으로 바뀐 수치, 예시 수는 표 전체에 맞는 표본 수입니다. 실제 강선 배치는 제작도 확인이 필요합니다. 설계 입력과 직접 일치 건수는 그대로입니다.')):'')+
    (resistance.length?tail('원표의 자중계수가 다른 기초',resistance.length+'개 형식',
      lines(['원표','형식','조합','반력계수','전도계수','자중 kN','저항 X / Y · kN·m'],resistance.flatMap(r=>r.overturning.map(c=>
        [r.page,r.mark,cases[c.purpose],n(c.reactionFactor),n(c.factor),n(c.weight),n(c.Rx)+' / '+n(c.Ry)])))+
      notice('원표의 반력·전도 계수는 실제 배치의 기초 입력과 따로 취급합니다.')):'')+
    diagnostics(result.studies,v)+
    '<div class="bar"><input aria-label="부재 검색" id="query" placeholder="ID, 부호, 검토 항목"><select id="category" aria-label="검토 대상">'+
    nav({'':'모든 부재',...types})+'</select><select id="filter" aria-label="판정">'+nav({'':'모든 판정',...state})+'</select>'+
    cta('prev','이전')+cta('more','다음')+'</div><div id="resultRows"></div>';
}
export function garageList(v,filter,type,q,offset) {
  const test=q.trim().toLowerCase();
  const rows=garageRows(v).map((x,i)=>({x,i})).filter(({x})=>(!type||category(x)===type)&&(!filter||x.status===filter)&&
    (!test||[x.id,x.mark,x.detail,x.level,x.method,x.peak?.label,governing(x)?.label,...x.holds].join(' ').toLowerCase().includes(test)));
  const start=Math.max(0,Math.min(offset,Math.floor((rows.length-1)/40)*40));
  return {start,total:rows.length,html:'<small>'+n(rows.length)+'건 중 '+(rows.length?n(start+1)+'–'+n(Math.min(start+40,rows.length)):'해당 없음')+'</small>'+
    tbl(['위치','부호','유형','대표 상태','대표 비','항목·확인 사항'],rows.slice(start,start+40).map(({x,i})=>
      [link(i,x.id),e(x.mark),types[category(x)],badge(x.status),n(governing(x)?.ratio,3),e(governing(x)?.label??x.holds[0])]))};
}

function panelEvidence(row) {
  const b=row.seatBand,q=row.detailStudy;
  if (b) {
    const c=b.covered,z=b.loads;
    return '<h3>지지띠 하중</h3>'+notice((b.verified?'전달 면적 확인 · 순경간 제외':b.reason)+' / '+b.label)+
      lines(['내부 판','지지띠 m²','보 m²','벽 m²','기둥 m²','지지 밖 m²','전달 m²'],[
        [b.interior,n(b.area,3),n(c?.beam,3),n(c?.wall,3),n(c?.column,3),n(b.uncovered,4),n(b.transferredArea,3)]])+
      lines(['거치 E · kN','추가 D · kN','활하중 L · kN','작업 W · kN'],[[n(z?.E,3),n(z?.D,3),n(z?.L,3),n(z?.W,3)]])+
      '<small>'+e(b.source)+'</small>';
  }
  if (!q) return '';
  return '<h3>중공판 단부 · 이력 상세 미채택</h3>'+notice(q.revision)+
    '<p>'+e(q.assumptions.join(' / '))+'</p>'+
    tbl(['조건','PC MPa','위치','소요','한계','단위','비','판정'],panelStudyRows(row).map(({source,fc,check:c})=>
      [e(source),n(fc),e(c.label),n(c.demand,4),n(c.capacity,4),e(c.unit),n(c.ratio,4),badge(c.status)]))+
    (q.fill?'<p>공 채움 자중 '+n(q.fill.weightKN,3)+' kN · 한쪽 반력 증가 '+n(q.fill.reactionKN,3)+' kN</p>':'')+
    notice(q.holds.join(' / '))+'<small>'+e(q.source)+'</small>';
}

const capStudies=new WeakMap();
function studyFor(g,v,id) {
  if(!g?.piles?.references?.length)return;
  let cached=capStudies.get(v);
  if(!cached||cached.source!==g){
    cached={source:g,map:new Map(capStudy(g,v).map(q=>[q.id,q]))};
    capStudies.set(v,cached);
  }
  return cached.map.get(id);
}

function foundationEvidence(f,p,combo,cases,study) {
  let detail=cards([['반력 계산 / 배치',p.piles.length+' / '+f.count+' 본'],['최소 kN',n(p.min)],['최대 kN',n(p.max)],['선택 조합',state[p.status]]]);
  if(p.lineRestraint) {
    const u=p.lineRestraint;
    detail+=notice('회전 구속 미확정 · 말뚝별 축력 산정 보류')+
      lines(['필요 Mx · kN·m','필요 My · kN·m','본당 평균 모멘트 · kN·m'],[
        [n(u.requiredMx),n(u.requiredMy),n(u.meanHeadMoment)]]);
  }
  if(p.piles.length)detail+=tail('PHC 말뚝별 반력',f.id+' · '+cases[combo]+' · 강체 분배',
    lines(['합계 kN','입력 N','기초 자중 포함분','반력 합 잔차 kN'],
      [[n(p.N,3),n(p.input?.N,3),n(p.factoredWeight,3),n(p.piles.reduce((s,v)=>s+v.reaction,0)-p.N,6)]])+
    lines(['순번',f.kind==='cap'?'기초 기준 X mm':'X mm',f.kind==='cap'?'기초 기준 Y mm':'Y mm','반력 kN'],
      p.piles.map((q,i)=>[i+1,n(q.x),n(q.y),n(q.reaction,3)])));
  if(study&&combo==='service'){
    const q=study;
    detail+=tail('파일캡 형식별 최대 사용반력 차이',q.mark+' · '+(q.bySchedule?'기둥 일람 연결':'도면 부호')+(q.page?' · 원표 p.'+q.page:''),
      lines(['원표 N','현재 N','인쇄값','재현차','Δ자중','Δ축력','Δ모멘트','현재 최대','총 차이'],[
        [q.originalN,q.N,q.printed,q.residual,q.weight,q.axial,q.moments,q.computed,q.delta].map(v=>n(v,2))])+
      notice('단위 kN · 원표 재현 후 자중 조건과 작용점, 기둥 축력, 양축 모멘트 순으로 바꾸고 본당 최댓값을 다시 구합니다. 형식 대조만으로 원표의 위치·하중은 확정할 수 없습니다.'));
  }
  const variants=[['점',f.plate],['면',f.spread]].flatMap(([label,d])=>(d?.passes??[]).flatMap(s=>s.rows.map(c=>
    [label,n(s.h,3),s.cells,n(c.k,1),n(c.min),n(c.max),n(c.peakMm,3)])));
  if(variants.length)detail+=tail('매트 탄성해석','사용하중 · 강성 및 접촉 조건',
    lines(['접촉','격자 m','요소','강성 kN/m','최소 kN','최대 kN','변위 mm'],variants)+
    notice('강성·접촉 가정에 따른 민감도입니다. 본당 축강성과 지반 지지조건을 확인해야 합니다.'));
  const bars=[...f.anchorage?.rows??[],...f.upper?.rows??[]];
  if(bars.length)detail+=tail('정착과 연장',bars.length+'개 단부',
    lines(['지지점','면','방향','배근','직선 여유 mm','소요 mm','검토'],bars.map(a=>[a.supportId,
      a.face==='top'?'상':'하',String(a.axis??'').toUpperCase()+(a.side??''),'D'+n(a.bar),n(a.availableStraight),n(a.straightRequired),
      ({straight:'직선',hook:'갈고리 필요',conditionalHook:'조건부',short:'길이 부족'})[a.branch]??'확인 필요']))+
    notice('직선 경로의 가용 길이를 표시합니다. 정착 성능과 갈고리·간섭 및 피복은 별도 검토가 필요합니다.'));
  return detail;
}

export function garagePath(v,focus,g,studies) {
  const t=garageTrace(v,focus),r=t.start,combo=t.comboId,a=r.actions,k=category(r);
  const cases={service:'사용',strength:'강도',dead:'고정',erection:'시공'};
  for (const [id,level] of Object.entries(v.scope.stageLevels??{}))
    if(level)cases[id]=level+' 거치';
  const {choices,index}=viewIndex(v);
  const links=keys=>keys.map(id=>link(index.get(id),id)).join(' ');
  const facts=t.rows.map(x=>[link(index.get(x.id),x.id),e(types[category(x)]),e(x.mark),badge(x.status),
    n(governing(x)?.ratio,3),e(governing(x)?.label??x.holds[0])]);
  const d=k==='beam'&&v.design.beams.find(d=>r.material==='RC'&&d.id===r.detail);
  let detail='';
  if (r.paths)detail=lines(['순면적 m²','지지 경간 m','단계 E','완성 D','골조 L','판 설계 L'],[
    [n(r.area),n(r.spanM),n(r.load.values.E),n(r.load.values.D),n(r.load.values.L),n(r.load.designLive)]])+
    tbl(['전달 대상','분담 m²','경간 m'],r.paths.map(q=>[link(index.get(q.id),q.id),n(q.area),n(q.spanM)]));
  if (k==='beam') detail=lines(['폭×춤 mm','경간 m','M− kN·m','M+ kN·m','V kN','T kN·m'],
    [[r.width+'×'+r.depth,n(r.length),n(a.negativeKNm),n(a.positiveKNm),n(a.shearKN),n(a.torsionKNm)]])+
    (d?lines(['구간','상부 / 하부 / 전단근'],d.stations.map(s=>[s.name,stationText(s)])):'')+
    (r.deep?lines(['깊은 보 후보','상한 kN','수직근 간격 / 한계','스트럿·타이'],r.deep.map(x=>[x.position,n(x.limitKN),n(x.pitch)+' / '+n(x.target),'별도 필요'])):'');
  if (k==='column'||k==='wall') detail=lines(['조합','단부','P kN','Mx kN·m','My kN·m','Vx kN','Vy kN'],
    a.map(x=>[cases[x.combo]??x.combo,x.side===1?'위':'아래',n(x.compressionKN),n(x.mxKNm),n(x.myKNm),n(x.shearXKN),n(x.shearYKN)]));
  if (k==='column'&&a.length)detail+='<p>검토 길이 '+n(a[0].spanM,3)+' m · 모델 구간 '+n(r.length,3)+' m</p>';
  if (r.cases) detail=lines(['조합','N kN','Mx','My','최소 반력','최대 반력'],
    Object.entries(r.cases).map(([id,q])=>[cases[id]??id,n(q.N),n(q.Mx),n(q.My),n(q.min),n(q.max)]));
  if (r.load&&k==='joint')detail=lines(['전달력·조건','값'],Object.entries(r.load).map(([id,x])=>[id,n(x,3)]));
  if (r.paths)detail+=panelEvidence(r);
  if (r.ground&&v.foundations.ground) {
    const f=v.foundations.ground,g=f.loads;
    detail+='<h3>지반판 전체 수압 검산　'+badge(v.summary.ground.status)+'</h3>'+
      lines(['순면적 m²','자중 kPa','수압 kPa','순 상향 kPa','모델 면적 대조'],[
        [n(g.area,3),n(g.self,3),n(g.pressure,3),n(g.net,3),g.groundMatched?'일치':'확인 필요']])+notice(f.holds.join(' / '));
  }
  if (r.evidence?.vertical) {
    const z=r.evidence.vertical,what={full:'전 높이',partial:'일부',gap:'이격',face:'면 접촉',unknown:'미확인'};
    detail+='<h3>수직 접합 범위 · '+e(what[z.state])+'</h3>'+
      lines(['기둥','보 하단 mm','보 상단 mm','기둥 상단 mm','겹침 mm','이격 mm'],[
        [r.evidence.columnId,n(z.beamBottomMm),n(z.beamTopMm),n(z.columnTopMm),n(z.overlapMm),n(z.gapMm)]])+
      lines(['구간','상부 내 / 전체','하부 내 / 전체','절곡 여유 상한 mm'],r.evidence.stations.map(s=>{
        const d=s.vertical;
        return [s.name,n(d?.topInside)+' / '+n(d?.topBars),n(d?.bottomInside)+' / '+n(d?.bottomBars),n(d?.bendAvailableMm)];
      }))+notice('철근 단면이 공통 높이 안에 있는지 확인합니다. 접합부 정착과 시공 상세는 별도로 확인해야 합니다.');
  }
  detail+=diagnosticPath(studies,r.id);
  const comparisons=k==='beam'?(v.demand.companions??[]).filter(q=>q.link.id===r.detail):[];
  if(comparisons.length)detail+=tail('별도 부호 대조','같은 원안 배근 · 적용 제외',
    notice(comparisons[0].link.source)+lines(['표 부호','원표','구간','성분','원표값','배치 포락','최대 위치'],
      comparisons.flatMap(q=>q.fields.map(x=>[q.mark,q.page,q.position,
        {negativeKNm:'M−',positiveKNm:'M+',shearKN:'V'}[x.key],n(x.reference),n(x.computed),x.member]))));
  const cap=g&&k==='foundation'&&g.piles.caps.find(q=>q.id===r.id);
  const unit=g&&['PC','HCS'].includes(r.material)&&g.precast[k+'s']?.find(q=>q.id===r.detail);
  if(cap?.spec||unit)detail+='<div class="pg-unit" style="max-width:400px;padding:12px 18px">'+
    sectionCard(cap?.spec??unit,cap?'cap':k,(cap||unit).id+' · 검토 형상 / mm')+
    '<small>입력 치수 도식 · 제작·시공용 사용 불가</small></div>';
  const p=t.footing;
  return '<h2>'+e(r.id)+'　'+e(r.mark)+'　'+badge(r.status)+'</h2><div class="bar">'+
    '<input id="member" list="pgMembers" aria-label="위치 ID" value="'+e(r.id)+'"><datalist id="pgMembers">'+
    choices+'</datalist>'+
    '<select id="combo" aria-label="기초 반력 조합">'+nav(cases,combo)+'</select>'+
    '<select id="end" aria-label="경로 우선순위">'+nav({i:'시작측 우선',j:'끝측 우선'},focus.end)+'</select>'+
    (t.path.reachable.length?'<select id="support" aria-label="연결 기초">'+nav(Object.fromEntries(t.path.reachable.map(k=>[k,k])),t.path.base)+'</select>':'')+
    ' '+cta('results','검토 목록')+'</div><p>'+e(types[k])+'　'+e(r.level)+'　'+e(r.detail??r.method)+
    (r.page?' · 원표 '+e(r.page)+'쪽':'')+'</p>'+detail+
    '<h3>지지 경로</h3><p>연결된 지점 중 한 경로입니다. 아래 반력은 선택 조합의 전체 하중을 반영합니다.</p>'+
    tbl(['위치','유형','부호','상태','대표 비','검토 항목'],facts)+
    (p?foundationEvidence(t.rows.at(-1),p,combo,cases,studyFor(g,v,t.rows.at(-1).id)):notice('기초까지 연결되는 지지 경로 확인 필요'))+
    (t.sources.length?tail('이 위치로 전달',t.sources.length+'개',links(t.sources.map(x=>x.id))):'')+
    (t.path.alternatives.length?tail('직접 연결',t.path.alternatives.length+'개',links(t.path.alternatives)):'')+
    '<h3>세부 검토</h3>'+tbl(['항목','소요','한계','단위','비','판정'],controls(r).map(c=>[
      e((c.combo?(cases[c.combo]??c.combo)+' · ':'')+c.label),n(c.demand,4),n(c.capacity,4),e(c.unit),n(c.ratio,4),badge(c.status)]))+
    (r.holds.length?notice(r.holds.join(' / ')):'');
}
