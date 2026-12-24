import {DANB_TEMPLATE,esc,cover,header,note,keyValues,table,appendTable,framePages} from './reportKit.js';
import {createRc31Model} from '../../design/rc31/model.js';
import {frameHash} from '../../design/rc31/analysis.js';
import {finishRc31} from '../../design/rc31/workflow.js';
import {summarizeRows} from '../../design/rc31/review.js';
import {stableHash} from '../../core/stableHash.js';
import {rc34Pages} from './rc34Pages.js';
import {validateRc34} from '../../design/rc31/rc34Workflow.js';
import {firstOrderPages} from './firstOrderPages.js';

const fmt=(v,n=3)=>Number.isFinite(v)?Number(v.toFixed(n)):'—';
const mm=v=>fmt(1000*v,2);
const names={
 'rc-section-strength':'단면 강도','rc-stability':'2차 모멘트 확대','rc-shear-y':'전단 Y','rc-shear-z':'전단 Z',
 'rc-spacing':'철근 간격','rc-cover':'피복','rc-reinforcement-ratio':'철근비','rc-confinement':'구속 상세',
 'rc-anchorage':'부재 정착','rc-splices':'이음','rc-deflection':'처짐','rc-serviceability':'균열·사용성',
 'rc-torsion':'비틀림','rc-code-compliance':'부재 기준 종합',
 'joint-equilibrium':'접합부 평형','joint-probable-forces':'예상 내력','joint-shear':'접합부 전단',
 'joint-confinement':'접합부 구속','joint-hoop-detail':'후프 상세','joint-bar-congestion':'철근 간섭',
 'joint-member-strength-ratio':'기둥·보 내력비','joint-anchorage':'접합부 정착','joint-stiffness':'강성 대응',
 'foundation-bearing':'지지력','foundation-ground-review':'지반 독립 확인','foundation-sliding':'활동',
 'foundation-overturning':'전도','foundation-flexure':'기초 휨','foundation-one-way-shear':'일방향 전단',
 'foundation-punching':'뚫림 전단','foundation-reinforcement':'기초 철근량','foundation-spacing':'기초 철근 간격',
 'foundation-depth':'기초 두께','foundation-distribution':'철근 분배','foundation-anchorage':'기초 정착',
 'foundation-column-transfer':'기둥 하중 전달','foundation-settlement':'침하','foundation-code-compliance':'기초 기준 종합',
 'foundation-differential-settlement':'부등침하','foundation-plan-clearance':'기초 간격'
};
export const rc31CheckLabel=id=>names[id]??id;
const label=rc31CheckLabel;
const caption=id=>id.replace(/^(joint|foundation):/,'');
function cage(r,b,h,title){
 const scale=Math.min(184/b,230/h),w=b*scale,d=h*scale,ox=112-w/2,oy=141-d/2;
 const tie=scale*(r.cover+r.stirrups.diameter/2);
 const bars=r.bars.map(p=>'<circle cx="'+(112+p.z*scale)+'" cy="'+(141-p.y*scale)+'" r="'+(p.diameter*scale/2)+'" fill="#0c3450" stroke="#0c3450"/>').join('');
 return '<g><rect x="'+ox+'" y="'+oy+'" width="'+w+'" height="'+d+'" fill="#f1f6f8" stroke="#52758c"/>'+
  '<rect x="'+(ox+tie)+'" y="'+(oy+tie)+'" width="'+(w-2*tie)+'" height="'+(d-2*tie)+'" rx="5" fill="none" stroke="#007e77" stroke-width="'+(scale*r.stirrups.diameter)+'"/>'+bars+
  '<text x="112" y="278" font-size="13" text-anchor="middle" fill="#12374c">'+esc(title)+'</text></g>';
}
function sections(model,o){
 const get=id=>model.designDetails.reinforcement.find(r=>r.memberId===id);
 const specs=[['C100',o.columnWidth,o.columnWidth,'기둥'],['BX10',o.beamWidth,o.beamDepthX,'X 보'],['BY100',o.beamWidth,o.beamDepthY,'Y 보']];
 const svg='<svg role="img" aria-label="실제 입력 좌표의 대표 배근 단면" viewBox="0 0 684 294" style="width:100%;height:272px">'+specs.map(([id,b,h,title],i)=>
  '<g transform="translate('+228*i+' 0)">'+cage(get(id),b,h,title+' · '+mm(b)+' × '+mm(h))+'</g>').join('')+'</svg>';
 return svg+table(['부재','종방향 철근','횡철근','피복 mm'],specs.map(([id,,,title])=>{
  const r=get(id),sizes={};
  for(const b of r.bars)sizes[b.designation]=(sizes[b.designation]??0)+1;
  return [title,Object.entries(sizes).map(([k,v])=>v+'-'+k).join(' + '),
   'D'+(id.startsWith('C')?o.columnHoop:10)+' @ '+mm(r.stirrups.spacing),mm(r.cover)];
 }));
}
const topRatio=rows=>rows.filter(r=>Number.isFinite(r.ratio)).reduce((m,r)=>!m||r.ratio>m.ratio?r:m,null);
const message='3층 복원 예제의 수치 검토입니다. 실제 사업의 설계 적합성, 지반 확인 및 제작 승인은 별도입니다.';

function intervalPage(packet,result){
 const a=packet.before.stability,b=result.stability;
 const changes=packet.selected==='trial'?packet.comparison.localChanges:[];
 const columns=['단부 확대 초과','초과 축','초과 구간','영점 포함','최대 폭 mm','최대 단부 배율'];
 const values=r=>[r.ends.length,r.exceedingAxes,r.intervals,r.firstZeroIntervals,mm(r.maximumWidth),fmt(r.maximumEndAmplification,5)];
 const checks=result.rows.filter(c=>c.checkId==='rc-stability'&&c.moments);
 const ends=a.ends.map(p=>{
  const row=checks.find(c=>c.entityId===p.id&&c.comboId===p.combo);
  const now=row.moments.find(m=>m.axis===p.axis).diagnostic.ends[p.x===0?0:1];
  return [p.id,p.combo,p.axis,p.x===0?'시작':'끝',fmt(p.firstOrder,5),fmt(p.secondOrder,5),
   fmt(now.firstOrder,5),fmt(now.secondOrder,5),now.exceeds?'초과':'해소',row.status];
 });
 const intervals=checks.flatMap(r=>r.moments.flatMap(m=>m.diagnostic.intervals.map(z=>({
  ...z,id:r.entityId,combo:r.comboId,axis:m.axis,width:z.end-z.start
 })))).sort((a,b)=>b.width-a.width);
 return header(null,'단부와 내부 초과 구간','KDS 14 20 20 · 4.4.2 검토 자료')+
  table(['대상',...columns],[['초기',...values(a)],['선택',...values(b)]])+
  note('부재별 두 축과 강도조합 18개를 묶은 '+b.comparedAxes+'개 축 검토입니다. 한 축에 여러 초과 구간이 있을 수 있습니다. 최대 단부 배율은 1차 모멘트 절댓값이 10⁻⁹ kN·m보다 큰 양 끝에서 |2차 / 1차|로 계산합니다.')+
  header(null,'초기 단부 초과의 재검토','kN·m')+
  table(['부재','조합','축','단부','초기 1차','초기 2차','선택 1차','선택 2차','단부','부재·조합'],ends)+
  note('같은 부재의 다른 축이나 내부에서 초과하면 단부가 개선돼도 그 부재·조합의 NG는 유지됩니다. 전체 행에서 해소된 안정성 NG는 '+(a.memberCases-b.memberCases)+'건입니다.')+
  header(null,'폭이 큰 초과 구간 8개','부재 시작점 기준 · mm')+
  table(['부재','조합','축','시작','끝','폭','1차 영점','최대 초과 kN·m'],
   intervals.slice(0,8).map(z=>[z.id,z.combo,z.axis,mm(z.start),mm(z.end),fmt(z.width*1000,4),
    z.firstZero?mm(z.firstZeroX):'—',fmt(z.maxExcess,6)]))+
  note('상세 검토표의 x는 부재 시작점으로부터의 거리입니다. 각 구간의 최대 초과량은 |2차| − 1.4 × |1차|입니다. 경계는 계산 허용오차를 적용해 구합니다. 초과 구간 CSV에 두 안의 위치와 모멘트를 모두 기록했습니다.')+
  header(null,'영점 부근의 해석')+
  note('초기안과 비교해 초과 구간의 폭 합계가 늘어난 축은 '+changes.filter(x=>x.wider).length+'개, 최대 초과량이 커진 축은 '+changes.filter(x=>x.higher).length+'개입니다. 같은 축이 중복될 수 있습니다. 세부 대상은 검토 JSON의 comparison.localChanges에 기록했습니다.')+
  note('1차·2차 모멘트가 0이 되는 위치가 다르면 영점 주위에서 배율이 매우 커집니다. 1차가 0인 곳에서는 비율로 나누지 않고 같은 단면의 모멘트 차이를 확인합니다. 양 끝, 두 모멘트의 부호별 극값과 각 구간 내부를 함께 검토했습니다.')+
  note('선택안에서 각 부호별 극값 위치의 동일 단면 초과는 '+b.peakCases+'건입니다. 유한한 분모를 가진 조사점에서도 초과한 부재·조합은 '+b.finiteSampleCases+'건이며, 분할점은 물리적 단부와 구분했습니다. 영점 주변 초과도 NG로 남아 있습니다.',true);
}

export function rc31Report(packet,study,detail){
 const verified=finishRc31(packet.before,packet.trial),result=verified[verified.selected];
 const options=verified.selected==='trial'?verified.proposed:verified.initial;
 const model=createRc31Model(options),source=frameHash(model),s=result.summary,rows=result.rows;
 if(source!==result.sourceHash||stableHash(s)!==stableHash(summarizeRows(rows))||
    verified.selected!==packet.selected||result.responses.length!==21||packet.designTransferAllowed!==false)
  throw Error('RC31_REPORT_STALE');
 const pages=[],b=verified.before.summary,trial=verified.trial;
 const audit=verified.equilibrium[verified.selected];
 const title='3층 RC 탄성설계 검토서',disposition=s.counts.NG?'NG · 재검토':'외부 확인 필요';
 const outcome=verified.comparison?.accepted?'수치 개선안 채택':'초기안 유지';
 pages.push(cover({title,badge:disposition,project:'S-Structures · 3층 RC 시험 골조',key:'검토 범위',value:'39부재 / 21조합',
  big:[['NG 검토',s.counts.NG,'건','초기 '+b.counts.NG+'건'],['미완료',s.incomplete,'건','종합 판정 포함']],
  sub:[['조합',21],['부재',39],['접합부',18],['독립기초',6],['전체 검토',s.total]]
 })+header(1,'검토 결과','탄성 2차 해석')+
 keyValues([['자동보완',outcome+' · 보완 검토 '+(trial?1:0)+'회'],
  ['개선된 NG',(verified.comparison?.resolved.length??0)+'건 · 채택 여부는 위 결과 참조'],
  ['미완료 구성','지반·침하 등 '+s.independentGround+'건 / 기준 종합 '+s.aggregates+'건 / 기타 '+s.otherOpen+'건'],
  ['판정 구분','OK '+s.counts.OK+'건 / 해당 없음 '+s.counts.N_A+'건 / NG '+s.counts.NG+'건'],
  ['재검토 부재',s.failedMembers+'개 · 개별 위치와 조합은 뒤쪽 표 및 CSV 참조'],
  ['힘 평형 잔차',audit.maxImbalanceKN.toExponential(3)+' kN · 21개 조합의 최대 절댓값'],
  ['계산서 기준',source.slice(0,24)+(detail?' · 추가 후보 검산은 17절부터':'')],['설계 전달','차단 · 독립 검토 및 적용성 확인 필요']])+
  header(null,'초기안과 선택안의 NG 비교','부재·조합별 건수')+
  table(['검토','초기안','선택안','해소'],[...new Set([...Object.keys(b.ngByCheck),...Object.keys(s.ngByCheck)])].map(k=>{
   const first=b.ngByCheck[k]??0,final=s.ngByCheck[k]??0;
   return [label(k),first,final,first-final];
  }))+
  note('단면·배근 가정과 상세는 이 시험 모형에만 적용됩니다. 이전 Phase 21 원본과 동일한지는 확인되지 않았습니다.',true)+note(message));
 pages.push(header(2,'구조 모델과 설계 조건','m · kN · MPa')+
 keyValues([['평면','X 4.6 m × Y 3.4 m 2경간 · 바닥 하중면적 36 m²'],
  ['높이','1층 3.6 m / 2·3층 각 3.0 m · 층별 강체 다이어프램'],
  ['구속','기둥 하부 6점 고정 · 지반과 상부 구조의 연성 별도'],
  ['콘크리트','상부 '+options.fck+' MPa / 독립기초 24 MPa · 단위중량 24 kN/m³'],
  ['철근','주근·기초 SD400 / 띠철근·스터럽 SD500 · 가정 재료'],
  ['중량','바닥·보·기둥과 옥상 돌출부 반영 · 지진력은 층 중량 합의 15% 가정'],
  ['하중','D 고정 · L 활 · S 적설 · W 풍 · E 지진 / 방향별 정·부'],
  ['강성','기둥 0.70 Ig / 보 0.35 Ig · 지속 횡하중 비율 0'],
  ['해석','Direct P–Δ · 전단변형 고려 · 단면력과 상대처짐 분할 수렴 확인'],
  ['한계','장기처짐·기초 상호작용·특수 내진 상세 전체 및 현장 시공성 별도']])+
  header(null,'자동보완 이력')+table(['대상','초기','검토 후보','근거 건수'],[
   ['기둥 폭·깊이',mm(verified.initial.columnWidth)+' mm',mm(verified.proposed.columnWidth)+' mm',verified.changes.find(c=>c.area==='COLUMNS')?.triggers.length??0],
   ['X 보 주근·측면근','D10','D'+verified.proposed.mainX,verified.changes.find(c=>c.area==='BX')?.triggers.length??0],
   ['Y 보 측면근','D10','D'+verified.proposed.sideY,verified.changes.find(c=>c.area==='BY')?.triggers.length??0],
   ['기초 하부 간격','150 mm',verified.proposed.footingBottomSpacing+' mm',verified.changes.find(c=>c.area==='FOOTINGS')?.triggers.length??0]])+
  note('초기 '+verified.before.sourceHash.slice(0,16)+' / 후보 '+(trial?.sourceHash.slice(0,16)??'없음')+' · '+outcome)+
  note('단부 모멘트 확대를 줄이기 위해 기둥 단면을 검토합니다. 단면 변경에 따른 자중·층별 지진력과 배근·접합부·기초 상세를 함께 다시 계산합니다.',true));
 const joint=model.designDetails.connections[0],foot=model.designDetails.foundations[0],reinf=foot.reinforcement;
 pages.push(header(3,'대표 단면과 배근 상세','mm')+sections(model,options)+
  note('입력된 철근 중심 좌표와 직경을 표시했습니다. 단면별 축척은 다릅니다. 후크·크로스타이의 실제 절곡은 모델 상세를 참조하세요.')+
  header(null,'접합부와 독립기초')+keyValues([
   ['접합부',mm(joint.jointWidth)+' × '+mm(joint.jointDepth)+' · 후프 '+joint.reinforcement.designation+' @ '+mm(joint.reinforcement.spacing)+' · 135° 후크 · 직선 정착'],
   ['지붕','최상층 보 위 돌출 '+mm(options.roofHead)+' mm · 단부 피복 별도 반영'],
   ['독립기초',mm(foot.B)+' × '+mm(foot.L)+' × '+mm(foot.thickness)+' · 피복 '+mm(foot.cover)],
   ['하부 배근','양방향 D13 @ '+mm(reinf.bottomB.spacing)+' · 기둥 매입 '+mm(foot.columnEmbedmentLength)],
   ['상부 배근','D16 @ '+mm(reinf.topB.spacing)+' / '+mm(reinf.topL.spacing)],
   ['지반 가정','허용 총지지력 150 kPa · 마찰계수 0.4 · 지층 2 m + 4 m']])+
  note('주근 관통·단부 정착, 접합부 지지와 간섭은 입력된 경로 기준입니다. 가공도와 시공 오차는 별도 검토가 필요합니다.',true));
 appendTable(pages,4,'조합별 해석 및 수렴','직접 2차 해석',['조합','분할','반복','수렴비','수직반력 kN','층변위각 ‰','NG'],result.responses.map(r=>
  [r.id,r.mesh.divisions,r.iterations,fmt(r.mesh.maximumNormalizedChange,5),fmt(r.vertical,2),fmt(r.maximumDrift*1000,4),rows.filter(c=>c.comboId===r.id&&c.status==='NG').length]),
  '분할 수렴비 한계 1.0. 단면력 성분별 오차와 상대처짐 극값을 비교했습니다. 층변위각은 각 기둥 양단의 탄성 상대수평변위 크기를 층고로 나눈 최댓값입니다.');
 const by=Object.entries(s.byCheck);
 for(const [n,prefix,title] of [[5,'rc-','부재'],[6,'joint-','접합부'],[7,'foundation-','기초']]){
  appendTable(pages,n,title+' 검토 총괄','선택안',['검토','대상','해당 없음','NG','미완료','최대비','위치','조합'],
   by.filter(([id])=>id.startsWith(prefix)).map(([id,v])=>[label(id),v.applicable,v.na,v.ng,v.incomplete,id==='rc-stability'&&v.ng?'위치별 검토':fmt(v.max?.ratio,4),id==='rc-stability'&&v.ng?'11절':v.max?caption(v.max.entityId):null,id==='rc-stability'&&v.ng?'—':v.max?.comboId]),
   '대상은 해당 없음 제외 건수입니다. 개별 수치가 통과해도 산정법과 외부 확인이 남으면 기준 종합은 미완료로 유지합니다.');
 }
 const checks=new Map();
 for(const r of rows){const list=checks.get(r.entityId)??[];list.push(r);checks.set(r.entityId,list);}
 const memberRows=model.members.map(m=>{
  const list=checks.get(m.id),max=k=>fmt(topRatio(list.filter(r=>r.checkId===k))?.ratio,4);
  return [m.id,max('rc-section-strength'),max('rc-shear-y'),max('rc-shear-z'),max('rc-deflection'),max('rc-serviceability'),
   list.filter(r=>r.status==='NG').length];
 });
 appendTable(pages,8,'부재별 지배 검토비','39부재',['부재','강도','전단 Y','전단 Z','처짐','사용성','NG 건수'],memberRows,
  '각 검토 항목에서 조합별 최댓값을 표시했습니다. 서로 다른 하중조합의 단면력을 합산하지 않습니다.');
 appendTable(pages,9,'보·기둥 접합부','18곳',['절점','전단','내력비','정착','구속','간섭','NG 건수'],
  model.designDetails.connections.map(j=>{
   const list=checks.get('joint:'+j.nodeId);
   return [j.nodeId,...['shear','member-strength-ratio','anchorage','confinement','bar-congestion'].map(k=>{
    const group=list.filter(r=>r.checkId==='joint-'+k&&r.status!=='N_A');
    return topRatio(group)?fmt(topRatio(group).ratio,4):group.every(r=>r.status==='OK')?'OK':'확인';
   }),list.filter(r=>r.status==='NG').length];
  }),'접합부 내력비에는 보 예상강도와 기둥의 동시 축력 조건이 반영됩니다. 3차원 제작 상세의 독립 확인이 필요합니다.');
 const service=result.footingReview.rows.filter(r=>r.purpose==='service');
 appendTable(pages,10,'기초 반력과 지반 확인','사용하중',['기초','조합','Rz kN','총압축 kN','최대압 kPa','지지력비','검토 범위'],
  service.map(r=>[caption(r.entityId),r.comboId,fmt(r.reaction.rz,2),fmt(r.loadLedger?.totalN,2),fmt(r.contact?.qmax,2),
   fmt(r.checks.find(c=>c.checkId==='foundation-bearing')?.ratio,4),r.scopeHash?.slice(0,9)]),
  '기초 자중을 한 번만 더합니다. 기초 6곳에 대한 독립 지반 검토서가 없습니다. 근거 자료가 필요한 범위 식별값은 별도 검토 요청 파일에 기록했습니다.');
 const stability=rows.filter(r=>r.checkId==='rc-stability'&&r.status==='NG');
 if(stability.length){
  const groups=new Map();
  for(const c of stability)for(const m of c.moments??[]){
   if(!m.exceedances)continue;
   const p=m.control,old=groups.get(c.entityId);
   if(!old||p.excess>old.excess)groups.set(c.entityId,{...p,id:c.entityId,axis:m.axis,combo:c.comboId,peaks:m.peaks});
  }
  appendTable(pages,11,'2차 모멘트 확대 초과','kN·m',['부재','조합','축','x m','1차','2차','1차 최대','2차 최대'],
   [...groups.values()].map(g=>[g.id,g.combo,g.axis,fmt(g.x,4),fmt(g.firstOrder,6),fmt(g.secondOrder,6),
    ...['first','second'].map(k=>fmt(Math.max(...(g.peaks??[]).map(p=>p[k].value)),4))]),
   '동일 위치에서 2차 절댓값이 1차 절댓값의 1.4배를 넘은 경우입니다. 변곡점 이동 시 1차가 0에 가까울 수 있습니다. 우측 두 열은 같은 축의 별도 최대 절댓값으로, NG를 해제하지 않습니다.');
 }
 pages.push(intervalPage(verified,result));
 const blockers=rows.filter(r=>r.status==='NG'&&r.checkId!=='rc-stability');
 if(blockers.length)appendTable(pages,12,'기타 NG 검토','잔여 항목',['부재','검토','조합','비율','사유'],
  blockers.map(r=>[caption(r.entityId),label(r.checkId),r.comboId,fmt(r.ratio,4),r.reason]),'보완 후에도 기준을 만족하지 못한 모든 해당 행입니다.');
 const faceRows=[];
 for(const id of ['BX11','BY100'])for(const face of ['top','bottom']){
  const pick=run=>run.rows.find(c=>c.checkId==='rc-confinement'&&c.entityId===id)?.specialFrame
    ?.find(r=>r.id==='beam-minimum-face-steel'&&r.face===face);
  const a=pick(verified.before),b=pick(result);
  faceRows.push([id,face==='top'?'상부':'하부',fmt(a?.provided,2),fmt(a?.limit,2),fmt(b?.provided,2),fmt(b?.limit,2),b?.status]);
 }
 const critical=service.reduce((a,b)=>a.contact.qmax>=b.contact.qmax?a:b);
 const settlement=critical.checks.find(c=>c.checkId==='foundation-settlement');
 const selected=critical.loadLedger.totalN,area=foot.B*foot.L;
 pages.push(header(12,'배근과 기초 계산 근거','선택안')+header(null,'보 면별 최소 철근량','mm²')+
  table(['보','면','초기 배근','초기 최소','선택 배근','선택 최소','판정'],faceRows)+
  note('철근 좌표로 면별 단면적과 도심을 구합니다. 철근 직경이 바뀌면 유효깊이와 최소 철근량도 다시 산정합니다. 이 표는 특수골조의 면별 철근량 검토만 나타냅니다.')+
  header(null,'기초별 지배 검토비','강도조합')+
  table(['절점','휨','일방향 전단','뚫림','배근','전달'],model.designDetails.foundations.map(f=>
   [f.nodeId,...['flexure','one-way-shear','punching','reinforcement','column-transfer'].map(k=>
    fmt(topRatio(checks.get('foundation:'+f.nodeId).filter(r=>r.checkId==='foundation-'+k))?.ratio,4))]))+
  header(null,'최대 접지압 사례',caption(critical.entityId)+' · '+critical.comboId)+
  keyValues([['기초 면적',mm(foot.B)+' × '+mm(foot.L)+' mm = '+fmt(area,4)+' m²'],
    ['총 압축력',fmt(critical.reaction.rz)+' + '+fmt(selected-critical.reaction.rz)+' ≈ '+fmt(selected)+' kN'],
    ['평균 접지압',fmt(selected)+' / '+fmt(area,4)+' ≈ '+fmt(selected/area)+' kPa'],
    ['편심 반영',fmt(critical.contact.qmax)+' / 150 ≈ '+fmt(critical.contact.qmax/150,4)],
    ['가정 지층 침하',mm(settlement?.demand)+' mm / '+mm(settlement?.capacity)+' mm · 지반 확인 필요']])+
  note('접지압은 상부 반력과 기초 자중에 의한 평형을 고려합니다. 기초 간 영향, 실제 지층과 지하수위, 지지력·마찰계수의 근거는 독립 검토 대상입니다.',true));
 pages.push(header(13,'판정과 미완료 사유','독립 검토용')+
  keyValues([['최종 판정',disposition+' · '+outcome],['근거',source],['검토 방법 확인',s.methodReview+'건 · 미완료·NG와 중복 가능'],
   ['모델','단면·하중·기초가 명시된 3층 검증 예제. 다른 건물의 실제 자료는 별도 수치 대조용입니다.']])+
  table(['미완료 사유 코드','건수'],Object.entries(s.byReason))+
  note('위치별 확대 NG '+audit.stabilityNG+'건 중 1차 모멘트가 0에 가까운 사례 '+audit.withZeroReference+'건. 부호별 극값 대조 '+audit.peakCoverage+'건 중 한계 초과 '+audit.withSignedPeakExcess+'건. 극값 비교는 위치별 판정을 변경하지 않습니다.')+
  note('기준 참조는 KDS 14 20 20, 22, 30, 50, 52, 80 등의 구현 범위에 따릅니다. 하중조합의 프로젝트 적용성 및 특수모멘트골조 전체의 내진 적합성은 별도 확인이 필요합니다.',true)+
  note('모든 조합의 검토 행은 CSV, 지반 확인 범위는 기초 검토 요청 JSON, 변경 전후의 해석 결과와 남은 NG는 검토 데이터 JSON에서 확인할 수 있습니다.')+
  note(message));
 if(study)pages.push(...firstOrderPages(verified,study,label));
 const appendix=detail?{from:pages.length,sourceId:detail.sourceHash}:null;
 if(detail)pages.push(...rc34Pages(validateRc34(verified,study,detail,{live:true})));
 if(pages.length>400)throw Error('RC31_REPORT_PAGE_LIMIT');
 return {ok:true,title,template:DANB_TEMPLATE,pages:framePages(pages,source,appendix),sourceHash:source,designTransferAllowed:false};
}
