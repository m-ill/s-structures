import {comparisonHead,comparisonRow,comparisonNote} from '../../report/danb/projectStability.js';
import {memberDiagram} from '../../report/danb/projectPath.js';
import {keyOf} from '../../design/project/contract.js';
import {projectDrawing} from '../../report/danb/projectPlans.js';
import {esc} from '../../report/danb/reportKit.js';
import {projectImpacts,stiffnessChanges,momentChanges} from '../../design/project/impacts.js';
import {projectTrace,changedMarks} from '../../design/project/inspect.js';
import {fmt,label,terms,mark,detailText,expression,explain,decisions,kinds,methods,groups,fmtRatio} from '../../report/danb/projectLabels.js';
import {options,grid} from './inputs.js';

const metrics=entries=>'<div class="metrics">'+entries.map(([label,value,info,red])=>'<div class="card">'+esc(label)+
 '<b'+(red?' class="red"':'')+'>'+esc(value)+'</b><em>'+esc(info)+'</em></div>').join('')+'</div>';
const message=(msg,hold=false)=>'<div class="'+(hold?'attention':'callout')+'">'+esc(msg)+'</div>';
const button=(action,text)=>'<button data-action="'+action+'">'+esc(text)+'</button>';
const primary=revision=>metrics([['활성 조합',revision.scope.combos+'개',methods[revision.method]],
 ['검토 범위',revision.summary.total+'행',revision.summary.entities.length+'개 대상'],
 ['불충족',revision.summary.counts.NG+'행','중복 대상 포함',revision.summary.counts.NG],
 ['미검토',revision.summary.counts.NOT_CHECKED+'행','종합 판정 포함',revision.summary.pending]]);
function compare(r){
 if(!r.comparison)return '';
 const stages=[['원안',r.base],...(r.loadRevision?[['하중 수정',r.loadRevision]]:[]),['변경안',r.trial]];
 const c=r.comparison,stability=momentChanges(r.base,r.trial);
 return '<h3>원안과 재해석 대조</h3>'+grid(['단계','고정 kN','질량 t','EX kN','최대변위 mm','NG','미검토'],
  stages.map(([k,v])=>[k,fmt(v.ledger.dead),fmt(v.ledger.mass,3),fmt(v.ledger.ex),
   fmt(Math.max(...v.traces.map(t=>t.maxMm)),4),v.summary.counts.NG,v.summary.counts.NOT_CHECKED]))+
  message('NG 해소 '+c.improved.length+'행 · 수치 개선 후 방법 확인 '+c.deferred.length+'행 · 추가 확인 '+c.regressions.length+'행 · 검토비 증가 '+c.worse.length+'행 · 검토 누락 '+c.lost.length+'행',!!c.regressions.length)+
  (stability.length?message('기존 2차 모멘트 NG 중 '+stability.length+'행에 초과점 증가·0 부근 신규 초과·유한 초과비 증가가 있습니다. 단면·배근에서 축별 변화를 확인하세요.',true):'');
}
function issues(r,v){
 const rows=[...r.issues,...v.issues];
 if(!rows.length)return '';
 return '<h3>입력 근거와 별도 확인</h3>'+grid(['대상','내용','항목'],rows.map(e=>[e.memberId||e.caseId||e.comboId||e.id||'프로젝트',explain(e),e.code]));
}
export function overview(req,r,choice,index=0){
 const v=r?.[choice],m=v?.model??req.model;
 const changedIds=choice==='trial'?changedMarks(r.journal):[];
 let plan='';
 try{
  const rowTargets=new Map();
  if(v){
   const rows=new Map(v.rows.map((c,i)=>[keyOf(c),i]));
   for(const e of v.summary.entities)if(rows.has(e.key))rowTargets.set(e.entityId,rows.get(e.key));
  }
  const view=projectDrawing(m,{changedIds,index,rowTargets});
  plan='<div class="drawing-top"><select id="drawingSheet" aria-label="검토 도면">'+
   options(view.views.map((name,i)=>[i,name]),view.index)+'</select>'+
   (v?'<small>기호 선택 → 지배 조합과 전달 경로</small>':'')+'</div>'+view.art;
 }
 catch(e){plan=message('도면에 필요한 부재와 절점을 확인하세요. '+e.message,true);}
 const details=m.designDetails;
 const phases=[
  ['층하중과 자중',(req.basis.mode==='derive'?'면압·면적과 부재 자중을 재산정합니다.':req.seedRequest?.analysis?.selfWeight==='add'?'외부 하중에 별도 자중을 추가합니다.':
   req.seedRequest?.analysis?.selfWeight==='delta'?'기존 고정하중에 자중 증감분만 반영합니다.':'원모델의 하중과 자동 자중 설정을 유지합니다.')],
  ['구조해석과 평형',m.loadCombinations.filter(c=>c.enabled!==false).length+'개 조합의 절점력과 반력을 확인합니다.'],
  ['단면·배근과 재해석','기존 배근 '+(details?.reinforcement?.length||0)+'건 · 연결된 상세와 변경 이력을 함께 검토합니다.'],
  ['접합부·기초 검토','접합부 '+(details?.connections?.length||0)+'건 · 기초 '+(details?.foundations?.length||0)+'건이 등록되어 있습니다.'],
  ['단비 계산서','구조도부터 검토 근거와 남은 확인사항까지 한 권으로 출력합니다.']
 ];
 const side=v?'<h3>프로젝트 발행 보류</h3>'+message(label(decisions,r.decision)+' · '+(choice==='trial'?'변경안':'원안')+'을 표시 중입니다.',true)+
  primary(v)+'<p>개정 '+esc(v.id.slice(0,16))+' · 전체 검토 결과와 지반 근거를 확인하세요.</p>'+
  '<div class="bar">'+button('path','전달 경로')+button('results','확인할 항목')+button('paper','계산서 열기')+'</div>':
  '<ol class="rail">'+phases.map(([text,desc])=>'<li>'+text+'<small>'+esc(desc)+'</small></li>').join('')+'</ol>';
 return '<h2>'+esc(req.context?.name||m.projectName||'현재 구조 모델')+'</h2>'+
  '<p>절점 '+m.nodes.length+'개 · 부재 '+m.members.length+'개 · 원본 보존 · 검토용</p>'+
  '<div class="split"><div class="plan">'+plan+'</div><div>'+side+'</div></div>'+
  (v?compare(r)+issues(r,v):'<div class="inline">'+button('loads','하중 조건 확인')+button('edits','단면·배근 편집')+'</div>');
}
export function loadResults(v){
 const l=v.ledger,rows=l.rows||[],strips=rows.flatMap(r=>r.strips.map(s=>[r.story,s.memberId,fmt(s.area),fmt(s.length),fmt(s.stemLine,3),fmt(s.deadLine,3),fmt(s.variableLine,3)]));
 return '<h2>하중과 해석</h2>'+message(l.reference||'하중 산정 출처 확인 필요',!l.reference)+
  (l.legacyWeight?.mode==='delta'?message('외부 고정하중의 자중 증감　'+fmt(l.legacyWeight.deltaKN,3)+' kN · '+l.legacyWeight.addedLoads+'건 반영'):
   l.mode==='external'?message(l.nativeSelfWeight?'모델 자동 자중 적용':'입력 외력 유지 · 자동 자중 미적용'):'')+
  metrics([['고정하중 kN',fmt(l.dead),'지점 배분 '+fmt(l.fixed)],['유효중량 kN',fmt(l.above),'질량 '+fmt(l.mass,3)+' t'],
  ['지진력 EX / EY',fmt(l.ex)+' / '+fmt(l.ey),'kN'],['풍하중 WX / WY',fmt(l.wx)+' / '+fmt(l.wy),'kN']])+
  (rows.length?grid(['층','표고 m','㎡','면압','보 자중','기둥','D (kN)','변동 kN','질량 t'],
   rows.map(r=>[r.story,fmt(r.z),fmt(r.area),fmt(r.deadPressure),fmt(r.beams),fmt(r.columns),fmt(r.dead),fmt(r.variable),fmt(r.mass,3)]))+
   '<h3>부담면적과 선하중</h3>'+grid(['층','부재','㎡','경간 m','보 자중 kN/m','D kN/m','변동 kN/m'],strips):'')+
  '<h3>조합별 해석 결과</h3>'+grid(['조합','계수와 패턴','최대변위 mm','Rz kN','잔차','절점 평형'],
   v.traces.map(c=>[c.id,expression(c),fmt(c.maxMm,4),fmt(c.reaction[2]),c.equilibrium.toExponential(2),c.checkedNodes?'대조':'추가 확인']))+
  '<p>유지한 외부 하중　'+esc(l.externalCases?.join(', ')||'없음')+'</p>';
}
export function differences(r,filter,offset=0,step='overall'){
 const types={stability:'2차 초과 변화',review:'추가 확인',resolved:'NG 해소',method:'수치 개선 · 방법 확인',higher:'검토비 증가'};
 const relation={direct:'직접 변경',linked:'연동',other:'그 외'};
 const rows=projectImpacts(r,step).filter(v=>filter==='all'||v.change===filter||v.action===filter||filter==='stability'&&v.axes?.length);
 const start=Math.min(Math.max(0,offset),Math.max(0,Math.floor((rows.length-1)/25)*25));
 const value=(row,k)=>{
  const t=row[k];
  if(row.axes)return row.axes.map(m=>m.axis+' '+m[k].count+'점'+(m[k].zero?' (0 부근)':'')+' · 유한비 '+fmtRatio(m[k].finite)).join(' / ');
  return t?mark(t)+' '+fmtRatio(t.ratio):'신규';
 };
 return {start,total:rows.length,html:'<p>'+rows.length+'행 중 '+(rows.length?start+1:0)+'–'+Math.min(rows.length,start+25)+
  '행 · 부재명을 누르면 표시 중인 개정에서 같은 조합의 전달 경로를 확인합니다.</p>'+
  grid(['변화','구분','대상','항목','조합',step==='optimization'?'하중 변경 후':'원안','재해석'],rows.slice(start,start+25).map(t=>[
   types[t.change],relation[t.action],'<button data-impact="'+t.index+'">'+esc(t.entityId)+'</button>',
   esc(label(terms,t.checkId)),esc(t.comboId),esc(value(t,'before')),esc(value(t,'after'))]),true)};
}
export function journal(r){
 const rigidity=stiffnessChanges(r);
 const impact=r.comparison?'<h3>변경 부재와 주변 영향</h3><div class="bar">'+
  '<select id="step" aria-label="대조할 단계">'+options([['overall','원안과 재해석'],...(r.loadRevision?[['optimization','같은 하중 조건에서 비교']]:[])],'overall')+'</select>'+
  '<select id="impact" aria-label="변경 영향">'+options([['all','모든 영향'],['review','추가 확인'],['resolved','NG 해소'],['method','수치 개선 · 방법 확인'],['stability','2차 초과 변화'],['higher','검토비 증가'],['direct','직접 변경'],['linked','연동 상세'],['other','직접 변경 밖']],'all')+
  '</select>'+button('diffPrev','이전')+button('diffNext','다음')+'</div><div id="differences"></div>':'';

 return '<h2>단면·배근과 연결 상세</h2>'+compare(r)+
  (r.search?.excludedLocks?.length?message('기존 잠금 유지 · 후보 제외　'+r.search.excludedLocks.join(' · ')):'')+
  (r.search?.attempts?'<h3>후보별 전체 재해석</h3>'+grid(['탐색','NG','미완료','추가 확인','변경안으로 표시'],
   r.search.attempts.map(a=>[a.stage==='initial'?'첫 후보':'단면 유지',a.counts.NG,a.pending,a.regressions,a.selected?'예':'제외']))+
   '<p>첫 후보의 불리한 변화로 단면을 유지한 대안을 추가 검토했습니다. 변경안 선정과 최종 발행은 구분합니다.</p>'+
   grid(['추가 확인','항목','행 수','대표 대상','조합','판정','검토비'],r.search.attempts.flatMap(a=>a.concerns.map(x=>[
    a.stage==='initial'?'첫 후보':'단면 유지',label(terms,x.checkId),x.count,x.example.entityId,x.example.comboId,
    mark(x.example),fmtRatio(x.example.ratio)]))):'')+impact+
  (rigidity.length?'<h3>단면 변경 · 전단면 휨강성 (kN·㎡)</h3>'+
   grid(['부재','이전 단면','이후 단면','EIy 이전','EIy 이후','EIz 이전','EIz 이후'],
    rigidity.map(({memberId,before:a,after:b})=>[memberId,a.sectionId,b.sectionId,fmt(a.EIy),fmt(b.EIy),fmt(a.EIz),fmt(b.EIz)]))+
    '<p>탄성계수와 단면 2차모멘트의 곱입니다. 조합별 강성 감쇄는 해석 과정에서 별도로 계산합니다.</p>':'')+
  (r.search?.comparisons?.length?'<h3>후보 탐색과 물량</h3>'+grid(['부재','후보','비교','원안 ㎥','대안 ㎥','원안 주근 kg','대안 주근 kg'],
   r.search.comparisons.map(c=>[c.memberIds.join(', '),c.variants,c.tried,fmt(c.basis?.concreteM3,3),fmt(c.quantity?.concreteM3,3),
    fmt(c.basis?.rebarKg),fmt(c.quantity?.rebarKg)]))+'<p>물량은 부재 콘크리트와 직선 주근에 한합니다.</p>':'')+
  (r.journal.length?'<h3>개정 이력</h3>'+grid(['구분','대상','원안','변경안','변경 사유'],r.journal.map(c=>[
   label(kinds,c.kind),c.detailId??c.memberId,detailText(c.kind,c.before),detailText(c.kind,c.after),c.reason])):
   '<p>이 실행에서 변경한 단면 또는 연결 상세가 없습니다.</p>')+
  '<h3>설계자 확인 기록</h3><label>직접 변경 및 연동 상세 검토 메모<textarea id="comment" rows="3" maxlength="500"></textarea></label>'+
  '<p>개정 사본과 계산서에 기록합니다. 메모는 판정이나 발행 상태를 바꾸지 않습니다.</p>'+
  button('next','선택 개정에서 새 검토');
}
export function resultView(v){
 return '<h2>검토 결과</h2>'+primary(v)+
  '<div class="bar"><label>부재·항목·사유<input id="query" type="search" placeholder="기호 또는 용어"></label>'+
  '<label>판정<select id="filter">'+options([['open','확인할 항목'],['NG','불충족'],['NOT_CHECKED','미검토'],['inspection','방법 확인'],['OK','충족'],['all','전체']],'open')+'</select></label>'+
  '<label>분류<select id="category">'+options([['all','모든 분류'],...Object.entries(groups)],'all')+'</select></label>'+
  '<button data-action="prev">이전</button><button data-action="more">다음</button></div><div id="resultRows"></div>';
}
export function results(v,filter,category,query,offset){
 const rows=v.rows.map((r,i)=>[r,i]).filter(([r])=>(filter==='all'||filter==='open'&&(r.incomplete||r.methodReviewRequired||r.status==='NG')||
  filter==='inspection'&&r.methodReviewRequired||filter===r.status)&&(category==='all'||category===r.category)&&
  (!query||[r.entityId,r.detailId,r.reason,r.checkId,r.comboId,explain(r),label(terms,r.checkId)].join(' ').toLowerCase().includes(query.toLowerCase())));
 const start=Math.min(Math.max(0,offset),Math.max(0,Math.floor((rows.length-1)/40)*40));
 return {start,total:rows.length,html:'<p>'+rows.length+'행 중 '+(rows.length?start+1:0)+'–'+Math.min(rows.length,start+40)+'행 · *는 검토법 확인</p>'+
  grid(['대상','조합','항목','검토비','판정','이유'],rows.slice(start,start+40).map(([r,i])=>[
   '<button data-row="'+i+'">'+esc(r.entityId)+'</button>',esc(r.comboId),esc(label(terms,r.checkId)),fmtRatio(r.ratio),
   '<span class="'+(r.status==='NG'?'ng':'')+'">'+esc(mark(r))+'</span>',esc(explain(r))]),true)};
}

const action=(name,values)=>[name,...(values??Array(6).fill(null)).map(x=>fmt(x,3))];
export function traceView(v,focus){
 const m=v.model,t=projectTrace(v,focus),f=t.footing,n=t.nodes[0];
 const picker=(key,title,items,value)=>'<label>'+title+'<select id="'+key+'">'+options(items,value)+'</select></label>';
 const pairs=items=>items.map(x=>[x,x]);
 const controls=t.controls.map(c=>[esc(label(terms,c.checkId)),'<button data-go="'+esc(c.comboId)+'">'+esc(c.comboId)+'</button>',
  fmt(c.x,3),fmtRatio(c.ratio),esc(mark(c))]);
 const actions=[...n.actions.map(a=>action(a.memberId+' '+a.end,a.global)),action('직접 외력',n.direct),action('구속력',n.constraint),
  ...(n.reaction?[action('반력',n.reaction)]:[]),action('평형 잔차',n.residual)];
 const moments=t.rows.find(r=>r.entityId===t.memberId&&r.checkId==='rc-stability')?.moments?.filter(m=>m.governing);
 const chosen=t.rows.filter(r=>r.entityId===t.memberId&&r.concurrentDemand).map(r=>{
  const d=r.concurrentDemand;
  return [label(terms,r.checkId),fmt(d.x,3),d.side,...[d.N,d.Vy,d.Vz,d.T,d.My,d.Mz].map(x=>fmt(x,3))];
 });
 return '<h2>하중 전달 경로</h2><div class="bar">'+picker('member','부재',pairs(m.members.map(x=>x.id)),t.memberId)+
  picker('end','연결부',[['i','i · 시단'],['j','j · 종단']],t.path.end)+picker('combo','하중조합',pairs(v.traces.map(x=>x.id)),t.comboId)+
  (t.path.supports.length?picker('support','지점',pairs(t.path.supports),t.path.base):'')+'</div>'+
  message([t.memberId,n.nodeId,...t.path.steps.map(s=>s.memberId),f?.detail??t.path.base??'지점 경로 확인'].join(' → '))+
  '<p>전달 경로는 선택한 부재 끝에서 시작합니다. 지배 단면 위치는 다를 수 있습니다. 반력은 전체 모델의 응답입니다. 해석 '+esc(t.runId.slice(0,16))+'</p>'+
  '<div style="max-width:850px;margin:12px auto">'+memberDiagram(t.members.find(m=>m.id===t.memberId))+'</div>'+
  '<p>국부축 측점과 극값을 연결한 도식입니다. 성분별 축척은 다르며 힘은 kN, 모멘트는 kN·m입니다.</p>'+
  (chosen.length?'<h3>선택 조합의 동시 단면력 · kN, kN·m</h3>'+grid(['항목','x (m)','단면','N','Vy','Vz','T','My','Mz'],chosen):'')+
  (moments?.length?'<h3>선택 조합의 1·2차 모멘트 · kN·m</h3>'+grid(comparisonHead,moments.map(comparisonRow))+
   '<p>'+comparisonNote+'</p>':'')+
  '<h3>절점 '+esc(n.nodeId)+'의 전체축 작용력 · kN, kN·m</h3>'+grid(['부재·항목','Fx','Fy','Fz','Mx','My','Mz'],actions)+
  (f?'<h3>지점 반력과 저면</h3>'+grid(['지점','Rz kN','기초 분포력','저면 N','Mx','My','qmin kPa','qmax kPa'],[
   [f.nodeId,fmt(f.reaction[2]),fmt(f.ledger?.distributedN),fmt(f.ledger?.totalN),fmt(f.ledger?.totalMx),
    fmt(f.ledger?.totalMy),fmt(f.contact?.qmin),fmt(f.contact?.qmax)]])+(f.reason?message(explain(f),true):''):'')+
  (controls.length?'<h3>항목별 지배 조합 · 선택해 이동</h3>'+grid(['항목','조합','x (m)','검토비','판정'],controls,true):'')+
  '<h3>경로 전체의 같은 조합 검토</h3>'+grid(['대상','상세','항목','검토비','판정','사유'],t.rows.filter(r=>r.status!=='N_A').map(r=>[
    r.entityId,r.detailId?r.detailId+' v'+r.detailVersion:'—',label(terms,r.checkId),fmtRatio(r.ratio),mark(r),explain(r)]));
}
