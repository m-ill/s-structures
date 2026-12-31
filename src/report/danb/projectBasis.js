import {resolveSectionRecord,resolveMaterialRecord} from '../../materials/registry.js';
import {latestDetails} from '../../design/evaluation/practicalEvaluation.js';
import {header,note,table,short,grids,stats,rule,vector,vectorHead,vectorWidths,scientific,alertLine} from './projectLayout.js';
import {fmt,methods,label,expression,purposes,mm,bars,area} from './projectLabels.js';

export function loadPages(ctx){
 const {model,ledger:l}=ctx.current,rows=l.rows||[],b=l.basis??ctx.basis;
 ctx.start('하중 산정');
 const code=l.generatedCases?.join(' · ')||'없음',delta=l.legacyWeight;
 const caseList=model.loadCases.filter(c=>c.enabled!==false).map(c=>[
  c.id,c.name||c.id,c.type??'—',l.generatedCases?.includes(c.id)?'재산정':delta?.caseId===c.id?'자중 증감':'입력 유지',
  model.loads.filter(v=>v.case===c.id).length,ctx.current.traces.filter(t=>t.factors[c.id]).length]);
 const widths=[16,26,16,18,12,12];
 const setup=header(2,'하중 조건과 산정 근거','kN · m · kN/㎡')+
  stats([['고정하중 합계',fmt(l.dead),'기초 자중 별도'],['지상 유효중량',fmt(l.above),'지점 배분 '+fmt(l.fixed)+' kN 제외'],
   ['유효질량',fmt(l.mass,3)+' t','지상층 합계']])+
  note(short(l.reference||'입력 하중 출처 확인 필요',260),true)+
  (rows.length?table(['단위중량 (kN/㎥)','슬래브 중복 제외','기둥 상단 연장','고정하중 케이스'],
   [[fmt(b.unitWeight),mm(b.slab)+' mm',mm(b.roofHead??0)+' mm',b.deadCase]],true,[27,26,24,23])+
   rule('면하중 → 선하중','보의 고정 선하중 = 총 고정 면하중 × 부담면적 / 경간 + 슬래브 아래 보 자중')+
   note('기둥의 자중을 양단에 절반씩 배분합니다. 기초 저면 검토에서는 반력 기준에 따라 기초 자중과 상재하중을 따로 정산합니다.')+
   note('층별 질량과 높이로 주어진 횡력의 분포를 계산합니다. 풍압과 지진계수의 부지별 적합성은 검토 대상입니다.'):
   delta?.mode==='delta'?alertLine('외부 고정하중에 부재 자중 증감분만 반영했습니다. 기존 하중에 포함된 원래 자중의 범위를 확인하세요.')+
    rule('자중 증감',delta.caseId+' · '+fmt(delta.beforeKN,3)+' → '+fmt(delta.afterKN,3)+' kN　·　증감 '+fmt(delta.deltaKN,3)+' kN, '+delta.addedLoads+'건 반영'):
   alertLine('원모델 외력을 유지했습니다. 면적·질량 산정값이 없는 칸은 — 로 표시합니다. 자동 자중 '+(l.nativeSelfWeight?'적용':'미적용')+' · 단면 수정 시 외부 산정 근거를 확인하세요.'))+
  header(null,'패턴과 조합 연결','활성 하중')+
  note('재산정 패턴　'+short(code,120))+
  (l.externalCases?.length?note('유지 근거　'+short(l.externalReference||l.reference||'미입력',200)):'');
 const head=['기호','이름','분류','처리','하중 행','사용 조합'];
 const small=caseList.length<=13&&caseList.every(r=>r.every(v=>String(v).length<16));
 ctx.add(setup+(small?table(head,caseList,true,widths):note('다음 장에 패턴별 상세를 수록합니다.')));
 if(!small)grids(ctx,2,'하중 패턴','입력 케이스',head,caseList,widths);
 if(rows.length){
  const weights=rows.map(r=>[r.story,r.superimposed!=null?'부가':'총량',fmt(r.superimposed),fmt(r.slabPressure),
   fmt(r.deadPressure),fmt(r.variable),fmt(r.massFactor,3),fmt(r.effectiveWeight),fmt(r.mass,3)]);
  const wh=['층','기준','부가','슬래브','총 D/㎡','변동 kN','참여율','W kN','질량 t'],ww=[6,9,10,12,11,14,10,14,14];
  const how='총량 입력은 슬래브 자중을 포함합니다. 부가 입력은 부가 면압과 슬래브 자중을 합산합니다. W = 층 고정하중 + 변동하중 × 참여율.';
  const floor=rows.map(r=>[r.story,fmt(r.z),fmt(r.area),fmt(r.deadPressure),fmt(r.beams),fmt(r.columns),
   fmt(r.dead),r.variableCase||'—',fmt(r.variable),fmt(r.effectiveWeight)]);
  const strips=rows.flatMap(r=>r.strips.map(s=>[r.story,s.memberId,fmt(s.length),fmt(s.area),fmt(s.variable),
   fmt(s.stemLine,3),fmt(s.deadLine,3),fmt(s.variableLine,3)]));
  const summary=header(3,'층별 하중과 보의 부담면적','지상부 · kN')+
   note('층 고정하중은 슬래브 포함 면하중과 보·기둥 자중의 합입니다. 변동하중은 보별 면압을 반영한 합계입니다. W는 질량 산정용 중량입니다.')+
   table(['층','Z (m)','㎡','D/㎡','보 자중','기둥','층 D','변동','합계','W'],floor,true,[6,8,10,9,11,11,12,9,11,13]);
  const h=['층','부재','길이 m','부담 ㎡','변동/㎡','보 자중','고정 합계','변동 합계'],w=[6,18,10,12,12,13,15,14];
  const s=rows.flatMap(r=>r.strips.map(x=>({...x,d:r.deadPressure}))).find(r=>r.area>0);
  const line=s?rule('산정 예　'+short(s.memberId),fmt(s.d)+' × '+fmt(s.area)+' / '+fmt(s.length)+
   ' + '+fmt(s.stemLine,3)+' = '+fmt(s.deadLine,3)+' kN/m'):'';
  if(floor.length<=4&&strips.length<=9&&strips.every(v=>v[1].length<16))ctx.add(summary+
   header(null,'면하중 기준과 질량','kN/㎡ · t')+table(wh,weights,true,ww)+note(how)+
   header(null,'보별 선하중','kN/m')+line+table(h,strips,true,w)+note('부담면적이 0인 보에도 보 자중은 적용됩니다.'));
  else{
   grids(ctx,3,'층별 하중과 중량','kN',['층','Z (m)','㎡','D/㎡','보 자중','기둥','층 D','변동','합계','W'],
    floor,[6,8,10,9,11,11,12,9,11,13],'변동은 하중 기호, 합계는 층별 변동하중입니다. W는 지진질량 산정용 중량입니다.');
   grids(ctx,3,'면하중 기준과 질량','kN/㎡ · t',wh,weights,ww,how);
   grids(ctx,3,'보별 선하중','kN/m',h,strips,w,'고정 합계는 총 고정 면하중에 부담면적을 곱해 경간으로 나눈 값과 보 자중의 합입니다.');
  }
  const lat=rows.flatMap(r=>(r.lateral||[]).map(x=>[r.story,x.caseId,fmt(r.mass),fmt(x.force),fmt(x.line),fmt(x.shear),
   fmt(x.moment),fmt(x.torsion),label({'rigid-centroid':'강막','nodal-mass':'질량',uniform:'균등'},x.method)]));
  const coeff=(l.patterns||[]).map(p=>p.caseId+' '+p.coefficient).join(' · ');
  grids(ctx,3,'횡력 배분과 층전단','kN · kN·m',['층','패턴','질량 t','작용력','작용선 m','층전단','전도','비틀림','분배'],
   lat,[5,13,10,12,12,12,12,14,10],'지진력은 입력계수 × ΣW를 층별 W·높이의 비율로 배분합니다. 풍하중은 입력 풍압, 투영 폭과 층고를 적용합니다. 기저 Z = '+
    fmt(l.baseOrigin?.z)+' m. X 힘의 작용선은 Y 좌표, Y 힘은 X 좌표입니다. 패턴별 계수·풍압　'+short(coeff,170)+
    (b.wind?' · 풍압 적용 폭 X '+fmt(b.wind.widthX)+' / Y '+fmt(b.wind.widthY)+' m':''));
 }
 if(!rows.length||l.externalCases?.length){
  const loads=model.loads.filter(r=>!rows.length||l.externalCases.includes(r.case));
  const list=loads.map(r=>[r.id,r.case,r.node??r.member??'—',r.type,r.dir??r.axis??'—',fmt(r.P??r.w??r.M,4)]);
  grids(ctx,3,'기존 하중 내역','입력 유지',['하중','패턴','절점·부재','구분','방향','입력 크기'],list,[16,15,19,17,13,20],
   '절점력 kN, 등분포 kN/m, 모멘트 kN·m. 추가 구간·비균등 성분은 입력 원장을 확인하세요. 자동 자중은 해석에 별도 반영됩니다.');
 }
}
export function analysisPages(ctx){
 ctx.start('해석과 평형');
 const {traces,method}=ctx.current;
 grids(ctx,4,'하중조합과 해석 결과',methods[method],['조합','용도','계수와 하중 패턴','최대변위 mm','반복','상대 잔차'],
  traces.map(c=>[c.id,label(purposes,c.type),expression(c),fmt(c.maxMm,4),c.iterations??'—',scientific(c.equilibrium)]),
  [17,9,37,14,8,15],'모든 활성 조합을 개별로 해석합니다. 최대변위는 조합별 값이고 각 검토의 지배 위치와 조합은 다를 수 있습니다. · '+ctx.current.modelHash.slice(0,16));
 const rows=traces.map(c=>vector(c.id,c.reaction));
 const checks=traces.map(c=>[c.id,c.checkedLoad?'대조':'별도 확인',c.checkedNodes?'대조':'별도 확인',scientific(c.maxForce),
  scientific(c.maxMoment),c.refinement?.divisions??'—']);
 const head=['조합','외력 합력','절점 평형','힘 잔차 kN','모멘트 kN·m','분할 수'],w=[20,15,15,17,19,14];
 const info='지점 반력은 해석의 기준점에 대한 합력입니다. 부재의 국부축 끝힘은 전체축으로 변환하고 절점 외력, 구속력 및 지점 반력과 대조합니다.';
 if(traces.length<=11&&traces.every(t=>t.id.length<18)){
  ctx.add(header(4,'조합별 반력과 절점 평형','kN · kN·m')+note(info)+
   table(['조합',...vectorHead.slice(1)],rows,true,vectorWidths)+header(null,'절점별 최대 절대 잔차','구속력 포함')+
   table(head,checks,true,w)+note('정밀해석의 분할 수는 마지막 수렴 단계의 부재당 요소 수입니다. 비선형 효과와 설계기준의 적합성은 별개로 확인합니다.',true));
 }else{
  grids(ctx,4,'지점 반력의 합력','kN · kN·m',['조합',...vectorHead.slice(1)],rows,vectorWidths,info);
  grids(ctx,4,'절점 평형 대조','최대 절대 잔차',head,checks,w,info);
 }
}
export function sectionPages(ctx){
 const m=ctx.current.model,regs=latestDetails(m,'reinforcement');
 ctx.start('단면과 배근');
 const list=[];
 for(const member of m.members){
  const section=resolveSectionRecord(m,member.secId),material=resolveMaterialRecord(m,member.matId);
  const p=section?.params,s=p?.B?p.B+'×'+(p.H??p.B):member.secId;
  const details=regs.filter(v=>v.memberId===member.id);
  for(const d of details.length?details:[null]){
   const t=d?.stirrups;
   list.push([member.id,s,material?.strength?.concrete?.fck??material?.strength?.steel?.Fy??'—',d?fmt(d.start)+'–'+fmt(d.end):'—',bars(d),
    fmt(area(d),1),t?(t.designation||'Ø'+mm(t.diameter))+' @'+mm(t.spacing):'—',mm(d?.cover),d?'v'+d.version:'—']);
  }
 }
 grids(ctx,5,'부재별 단면과 배근','mm · ㎟ · MPa',['부재','폭×높이','강도','상대구간','주근','면적','횡보강','피복','개정'],list,
  [13,14,7,12,15,11,14,7,7],'개정의 실제 배근 구간입니다. 면적은 해당 구간 전체 주근의 합입니다. 강도는 콘크리트 압축강도 또는 강재 항복강도입니다. 누락한 상세는 미입력으로 남깁니다.');
}
