import {esc} from '../../report/danb/reportKit.js';
import {dim,bars,ties,label,fmt,ratio,scopeLine,serviceReference,catalogTable} from '../../report/danb/designLabels.js';
import {designTables,columnTables} from '../../report/danb/designAudit.js';
import {drawSection} from '../../report/danb/designShapes.js';
const grid=(titles,rows)=>'<table><thead><tr>'+titles.map(x=>'<th>'+esc(x)+'</th>').join('')+
  '</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
const table=(titles,rows)=>'<div class="scroll-table">'+grid(titles,rows)+'</div>';
const cells=items=>items.map(v=>'<td>'+esc(v)+'</td>').join('');
const line=values=>'<tr>'+cells(values)+'</tr>';
const tag=r=>r.status==='OK'&&r.strainAudit?.formerFailures?
  '<span class="tag NOT_CHECKED">조건부 충족</span>':'<span class="tag '+esc(r.status)+'">'+esc(label(r.status))+'</span>';
const note=text=>'<div class="callout">'+esc(text)+'</div>';
const back='<button class="small" data-back>부재 목록</button>';

export function metrics(form,r) {
  const {rows,inventory,source}=form;
  const s=r?.after.summary;
  const card=([caption,value,unit])=>'<div><small>'+esc(caption)+'</small><b>'+esc(value)+'</b><small>'+esc(unit)+'</small></div>';
  return (s?[
    ['검토 대상',s.members,'변경 '+r.changed.length+'개'],['불충족 / 미검토',s.ng+' / '+s.unchecked,s.conditionalColumns?'저압축 조건부 '+s.conditionalColumns+'개 기둥 별도':'검토 항목·조합별'],
    ['콘크리트',fmt(s.concreteM3,2)+' m³','전 '+fmt(r.before.summary.concreteM3,2)+' m³'],
    ['철근 + 강재',fmt(s.rebarKg+s.steelKg,1)+' kg','전 '+fmt(r.before.summary.rebarKg+r.before.summary.steelKg,1)+' kg']
  ]:[
    ['대상 부재',rows.length+'개','제외 '+inventory.excluded.length+'개'],
    ['보 / 기둥',rows.filter(x=>x.kind==='beam').length+' / '+rows.filter(x=>x.kind==='column').length,'형상과 부재 역할'],
    ['하중조합',source.model?.loadCombinations?.length??new Set(rows.flatMap(s=>s.comboIds)).size,'입력 기준'],
    ['계산 기준',form.fixed?'설계력 고정':source.model.analysisSettings.pDeltaMethod==='direct'?'직접 2차':'1차 탄성',form.fixed?'지정 위치만':'자중·강성 갱신']
  ]).map(card).join('');
}

export function memberTable(form,r,query='',filter='') {
  const rows=[],key=query.trim().toLowerCase();
  const visible=(id,group)=>(id+' '+(group??'')).toLowerCase().includes(key);
  if(!r) {
    const rules=new Map(form.rules.map(rule=>[rule.id,rule]));
    for(const [i,m] of form.rows.entries()) {
      const rule=rules.get(m.id);
      if(!visible(m.id,rule?.group))continue;
      const locked=rule?.locked?' checked':'';
      const link=m.detailChannels?.length?' · 연결 상세':'';
      rows.push('<tr>'+cells([m.id])+
        '<td><button data-rule="'+i+'" aria-label="'+esc(m.id)+' 조건">'+
        (rule?.deepBeam?'깊은 보':rule?.warping||rule?.fabrication?'비틀림':rule?.locks?.length?'부분 잠금':'조건')+
        '</button></td>'+cells([label(m.kind)+link,m.fc?'RC '+m.fc+' MPa':'강재 '+m.fy+' MPa',
        m.fc?m.b+' × '+m.h:m.sectionId,fmt(m.length)])+
        '<td><input type="text" aria-label="'+esc(m.id)+' 그룹" maxlength="60" data-group="'+i+
        '" value="'+esc(rule?.group??'')+'" placeholder="자동"></td><td><input type="checkbox" data-lock="'+i+
        '" aria-label="'+esc(m.id)+' 잠금"'+locked+'></td></tr>');
    }
    return grid(['부재','상세','역할','재료','규격','길이 m','그룹','잠금'],rows)+
      '<article>'+note('잠근 부재도 모든 조합에서 다시 검토합니다. 동일한 그룹명은 한 규격으로 묶습니다. 조건에서 단면·주근 일부를 잠그거나 깊은 보 하중 경로, 강재의 뒴·제작 조건을 입력할 수 있습니다.')+
      (form.inventory.excluded.length?'<h3>최적화에서 제외</h3>'+table(['부재','사유'],form.inventory.excluded.map(e=>line([e.id,label(e.reason)]))):'')+'</article>';
  }
  const changed=new Set(r.changed);
  for(const [i,row] of r.after.rows.entries()) {
    const {id,spec,group}=row;
    const conditional=!!row.strainAudit?.formerFailures;
    const selected=!filter||({
      changed:changed.has(id),NG:row.status==='NG',CONDITIONAL:conditional,
      LATERAL:row.columnLateral?.requiresAdditionalReview!==false&&!!row.columnLateral,NOT_CHECKED:row.incomplete||conditional
    })[filter];
    if(!visible(id,group)||!selected)continue;
    const prev=r.before.rows[i].spec;
    rows.push('<tr><td><button data-row="'+i+'">'+esc(id)+'</button></td>'+
      cells([group,dim(prev),dim(spec),bars(spec),ties(spec),ratio(row.forceRatio)])+
      '<td>'+tag(row)+(row.incomplete&&row.status==='NG'?' · 미검토':'')+'</td></tr>');
  }
  return grid(['부재 상세','그룹','입력','검토안','주근 또는 강재','횡철근','강도비','상태'],rows)+
    '<article>'+(rows.length?'':'<p>조건에 맞는 부재가 없습니다.</p>')+note(scopeLine(r))+
    (r.after.summary.columnCount?note('횡지지 추가 확인 '+r.after.summary.lateralReview+'개 · 저압축 조건부 '+
      r.after.summary.conditionalColumns+'개 기둥. 표 위의 필터로 해당 부재를 볼 수 있습니다.'):'')+
    '<p class="muted">주근은 위 / 아래 + 측면당 개수 × 2, 횡철근은 다리 수와 호칭 및 간격(mm)입니다. 상태에는 강도 외의 제약도 포함합니다.</p></article>';
}

const evidence=list=>list.map(([title,ref,head,body,desc])=>
  '<h3>'+esc(title)+' · '+esc(ref)+'</h3>'+table(head,body.map(line))+note(desc)).join('');

export function detail(r,i) {
  const row=r.after.rows[i],prev=r.before.rows[i];
  const service=row.checks.find(c=>c.id==='service-chord'&&c.at?.basis)?.at;
  const shape=(title,x)=>'<div><b>'+title+'</b>'+drawSection(x)+'<div>'+esc(bars(x.spec))+' · '+esc(ties(x.spec))+
    '</div><small>'+esc(x.spec.material==='rc'?'피복 '+fmt(x.spec.cover,2)+' mm · 여유 '+x.spec.tolerance+' mm':'항복강도 '+x.spec.fy+' MPa')+
    '</small></div>';
  return '<article><div class="bar">'+back+'<h2 class="grow">'+esc(row.id)+' · '+esc(row.group)+'</h2>'+tag(row)+'</div>'+
    '<div class="compare">'+shape('입력 · '+esc(label(prev.spec.basis)),prev)+shape('검토안',row)+'</div>'+
    table(['항목','상태','조합','위치 m','소요','한계','비율','사유'],row.checks.map(c=>
      '<tr>'+cells([label(c.id)])+'<td>'+tag(c)+'</td>'+
        cells([c.at?.comboId,fmt(c.at?.x),fmt(c.demand,5),fmt(c.capacity,5)+' '+(c.unit??''),ratio(c.ratio),label(c.reason)])+'</tr>'))+
    (service?note('상대변위 기준 · '+serviceReference(service.basis)+(service.span?
      ' · 연속 측정 구간 '+service.span.n1+' – '+service.span.n2+' · '+fmt(service.span.length)+' m · 표의 위치는 부재 시작점 기준':'')):'')+
    evidence(designTables(r,i))+
    '<h3>지배 위치의 동시력 · kN, kN·m</h3>'+
    table(['검토','조합','위치 m','N','Vy','Vz','T','My','Mz'],row.checks.filter(c=>Number.isFinite(c.at?.N)).map(c=>
      line([label(c.id),c.at.comboId,fmt(c.at.x),...['N','Vy','Vz','T','My','Mz'].map(k=>fmt(c.at[k]))])))+
    note('국부축 +y가 위, +z가 오른쪽입니다. 단면도는 개별 축척입니다. 외곽 띠만 표시하며 갈고리·이음·정착과 지점 상세는 별도 검토합니다.')+'</article>';
}

export function audit(r) {
  const a=r.after.analysis,w=a.selfWeight,comp=r.comparison;
  const unit={balanced:'지수',concrete:'m³',steel:'kg',cost:'원'}[r.settings.goal];
  const review=catalogTable(r);
  const weights=r.history.flatMap(h=>h.attempts.filter(x=>x.phase==='weight').map(x=>
    line([h.iteration,x.groups[0],x.change.b+'×'+x.change.h,fmt(x.localPeak,5),fmt(x.actualPeak,5),
      fmt(x.deltaKN,4),x.accept?'채택':label(x.reason)])));
  return '<article><div class="bar">'+back+'<h2>검토 기록</h2></div>'+
    note(scopeLine(r)+' '+label(r.stop)+(r.truncated?' · 정밀검토 범위를 제한했습니다.':' · 선언한 범위에서 비교했습니다.'))+
    (r.after.summary.columnCount?note('횡지지 상세 추가 확인 '+r.after.summary.lateralReview+'개 · 치수 미산정 '+
      r.after.summary.lateralUnknown+'개 · 저압축 P–M 선택에 따른 조건부 '+r.after.summary.conditionalColumns+'개 기둥. 개별 부재에서 근거를 확인하세요.'):'')+
    (review?'<h3>지정 후보 전체 골조 대조</h3>'+table(review.head,[line(review.values)])+note(review.caption):'')+
    (w?'<p>'+esc(label(w.mode)+' · '+w.caseId+' · '+fmt(w.beforeKN)+' → '+fmt(w.afterKN)+' kN · 전체 계산 '+r.solves+'회')+'</p>':'')+
    '<div class="chips">'+[...a.warnings,...r.missing].map(x=>'<span>'+esc(label(x))+'</span>').join('')+'</div>'+
    (r.after.problems.length?'<h3>불충족과 확인 필요</h3>'+table(['부재','검토','조합','상태','사유'],r.after.problems.map(p=>
      line([p.memberId,label(p.id),p.comboId,label(p.status),label(p.reason)]))):
      '<p>선택한 검토 범위에서 불충족과 미검토 항목이 없습니다.</p>')+
    (r.conflicts?.length?'<h3>후보 범위에서 최소·최대 중심 간격 충돌</h3>'+
      table(['그룹','주근·띠 조합 수','주근','띠','피복 mm','최소 mm','최대 mm','부족 mm'],r.conflicts.map(c=>
        line([c.group,c.pairs,'D'+c.diameter,'D'+c.tie,fmt(c.cover),fmt(c.low),fmt(c.high),fmt(c.gap)])))+
      note('실내 피복을 만족하는 조합 중 간격 차이가 가장 작은 경우입니다. 노출 조건, 사용하중 철근응력과 대체 균열 검증 방법을 확인하세요.'):'')+
    (comp?'<h3>목표별 대안 교차검토</h3>'+
      note('전체 배치를 '+label(comp.requested)+' 기준으로 다시 평가했습니다. 선택한 탐색 경로는 '+label(comp.chosen)+'입니다.')+
      table(['탐색 기준','콘크리트 m³','철근 kg','강재 kg','요청 목표값 '+unit,'불충족 / 미검토','선택'],comp.trials.map(t=>
        line([label(t.goal),fmt(t.summary.concreteM3,3),fmt(t.summary.rebarKg),fmt(t.summary.steelKg),
          fmt(t.summary.objective,5),t.summary.ng+' / '+t.summary.unchecked,
          t.selected?(t.eligible?'선택':'원래 경로 유지'):t.eligible?'비교':'보류']))):'')+
    (weights.length?'<h3>자중 감소 후보 재해석</h3>'+
      table(['회차','그룹','단면 mm','기존력 기준','재해석 후','자중 증감 kN','결정'],weights)+
      note('수치는 배근 검토의 축력·휨비와 목표 강도비에 대한 비율 중 큰 값입니다. 판정은 모든 검토 항목에 따릅니다.'):'')+
    evidence(columnTables(r))+
    '<h3>탐색과 재검토</h3>'+table(['회차','그룹','열거','정밀','후보','자중 재해석/대상','판단'],r.history.flatMap(h=>
      h.search.map(g=>line([h.iteration,g.group,g.enumerated,g.exact,g.eligible,(g.weightTried??0)+'/'+(g.weightEligible??0),label(g.reason)]))))+
    table(['회차','그룹','결정','사유','영향 부재'],r.history.flatMap(h=>h.attempts.map(a=>
      line([h.iteration,a.groups.join(', ')+(a.phase==='weight'?' · 자중':''),a.accept?'채택':'보류',label(a.reason),a.problem?.memberId]))))+
    note('입력 '+r.sourceHash+' · 결과 '+r.proof)+'</article>';
}
