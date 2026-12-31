import {latestDetails} from '../../design/evaluation/practicalEvaluation.js';
import {focusMember,projectTrace} from '../../design/project/inspect.js';
import {governing} from '../../design/project/scope.js';
import {header,esc,note,table,short,grids,rule,stats,vector,vectorHead,vectorWidths,cutRow,cutHead,
 pathLine,alertLine,scientific} from './projectLayout.js';
import {fmt,fmtRatio,mark,label,terms,mm,explain} from './projectLabels.js';
const controlRow=r=>[label(terms,r.checkId),r.comboId,fmt(r.x,3),fmt(r.demand,3),fmt(r.capacity,3),fmtRatio(r.ratio),mark(r)];
const head=['항목','조합','x (m)','소요','내력·한계','검토비','판정'];
const widths=[21,18,11,12,13,11,14];

export function memberDiagram(member){
 const all=member.cuts;
 const keys=all.some(c=>Math.abs(c.My)>1e-8||Math.abs(c.Vz)>1e-8)?['Mz','Vy','My','Vz','N','T']:['Mz','Vy','N','T'];
 const pitch=192/keys.length;
 const graphs=keys.map((k,j)=>{
  const y=2+(j+.5)*pitch;
  const peak=all.reduce((a,b)=>Math.abs(a[k])>=Math.abs(b[k])?a:b);
  const max=Math.abs(peak[k]);
  const points=all.map(d=>[58+448*d.x/member.length,y-(max>1e-8?pitch*.375*d[k]/max:0)]);
  const path=points.map(([x,v])=>fmt(x,2)+','+fmt(v,2)).join(' ');
  const [x0,y0]=points[all.indexOf(peak)];
  const glyph='<polygon points="58,'+y+' '+path+' 506,'+y+'" fill="#daf0ec"/>'+
   '<polyline points="'+path+'" fill="none" stroke="#0a726f" stroke-width="1.5"/>'+
   (max>1e-8?'<circle cx="'+x0+'" cy="'+y0+'" r="3" fill="#b83d1c"/>':'');
  return '<text x="12" y="'+(y+4)+'" font-weight="bold">'+k+'</text><path d="M58 '+y+'h448" stroke="#9aafb6"/>'+
   glyph+'<text x="526" y="'+(y-1)+'" fill="#973f21">'+fmt(peak[k],3)+'</text>'+
   '<text x="526" y="'+(y+11)+'" fill="#496773" font-size="10">'+(max>1e-8?'x = '+fmt(peak.x,3)+' m':'')+'</text>';
 });
 return '<svg viewBox="0 0 650 213" width="100%" role="img" aria-label="국부 부재력도" font-size="12" fill="#1c3e52">'+
 '<rect width="650" height="213" fill="#f6f9fa"/>'+graphs.join('')+
 '<text x="58" y="206">i　0 m</text><text x="506" y="206" text-anchor="end">'+fmt(member.length,3)+' m　j</text></svg>';
}
export function pathPages(ctx){
 ctx.start('부재에서 기초까지');
 const {model}=ctx.current,focus={...focusMember(ctx.current,ctx.result.journal),...ctx.focus};
 const t=projectTrace(ctx.current,focus),{memberId,comboId,path}=t;
 const member=t.members.find(m=>m.id===memberId),n=t.nodes[0];
 const end=n.actions.find(a=>a.memberId===memberId&&a.end===path.end);
 const name=short(memberId,22),ref=short(comboId,23)+' · '+t.runId.slice(0,10);
 const ids=[name+' '+path.end,short(n.nodeId,18),...path.steps.map(s=>short(s.memberId,16)),
  path.base?short(t.footing?.detail||path.base,18):'지점 경로 확인'];
 const checks=t.rows.filter(r=>r.entityId===memberId);
 const rc=checks.find(r=>r.checkId==='rc-section-strength');
 const actions=checks.filter(r=>r.concurrentDemand&&['rc-section-strength','rc-shear-y','rc-shear-z','rc-torsion'].includes(r.checkId));
 const location=actions.map(r=>[label(terms,r.checkId),...cutRow(r.concurrentDemand)]);
 const title=header(7,'부재력과 지배 단면 · '+name,ref)+pathLine(ids.length<=9?ids:[...ids.slice(0,3),'…',ids.at(-1)])+
  note('선택한 끝과 지배 단면 위치는 다를 수 있습니다. 반력은 전체 구조의 응답입니다.')+
  memberDiagram(member)+note('국부축 측점과 극값을 직선으로 연결한 도식입니다. 축별 눈금은 독립적이고 오른쪽은 절댓값 최대 측점의 부호 있는 값입니다. kN · kN·m');
 const sample=location.length?header(null,'선택 조합의 동시 단면력','부재 국부축')+
  table(['검토',...cutHead],location,true,[15,13,12,12,12,12,12,12]):header(null,'부재 양단의 단면력','국부축')+
  table(cutHead,[cutRow(member.cuts[0]),cutRow(member.cuts.at(-1))],true,vectorWidths);
 const detail=rc?.sectionDemand?rule('단면 입력','N = '+fmt(rc.sectionDemand.N)+' kN　My = '+fmt(rc.sectionDemand.My)+
  '　Mz = '+fmt(rc.sectionDemand.Mz)+' kN·m　·　국부 Mz 부호 반전')+
  note('상세 '+short(rc.detailId,28)+' v'+(rc.detailVersion??'—')+' · 강도감소계수 '+fmt(rc.phi,3)+' · 인장변형률 '+
   fmt(rc.tensionStrain,6)+' · 최소 요구 '+fmt(rc.minStrain,6)):'';
 const controls=t.controls.filter(c=>['rc-section-strength','rc-stability','rc-shear-y','rc-shear-z','rc-torsion'].includes(c.checkId));
 ctx.add(title+sample+detail+(controls.length?header(null,'항목별 지배 조합','전체 활성 조합')+
  table(head,controls.map(controlRow),true,widths)+note('소요·내력에 단일 수치가 없는 상호작용 검토는 검토비와 동시 작용력을 확인하세요. 명시 수치는 검토별 kN 또는 kN·m입니다.'):''));
 const incident=n.actions.map(a=>vector(short(a.memberId,25)+' '+a.end,a.global));
 const forces=[...incident,vector('직접 외력',n.direct),vector('구속력',n.constraint),
  ...(n.reaction?[vector('반력',n.reaction)]:[]),vector('평형 잔차',n.residual)];
 const joint=t.rows.filter(r=>r.entityId==='joint:'+n.nodeId&&r.category==='connection');
 const jointSummary=header(null,'접합부 판정','* 검토법 확인')+
  (joint.length?table(['항목','소요','내력','검토비','결과'],joint.map(r=>[label(terms,r.checkId),fmt(r.demand),fmt(r.capacity),fmtRatio(r.ratio),mark(r)]),true,[29,18,18,16,19]):
   note('이 절점에 대응하는 RC 접합부 판정 행은 없습니다. 접속 부재와 적용 범위를 확인하세요.'));
 const direct=header(7,'접합부로 전달된 힘 · '+short(n.nodeId,21),ref)+
  note('각 부재의 저항 단력을 전체 좌표계로 옮겼습니다. 부재 끝힘 합에서 절점 외력·구속력·반력을 뺀 값이 잔차입니다. 단위 kN · kN·m')+
  rule('선택한 단부',name+' '+end.end+'　Fz '+fmt(end.global[2],3)+' kN　Mx '+fmt(end.global[3],3)+'　My '+fmt(end.global[4],3)+' kN·m');
 if(forces.length>12)grids(ctx,7,'절점의 전 부재 끝힘',ref,vectorHead,forces,vectorWidths);
 ctx.add(direct+(forces.length<=12?table(vectorHead,forces,true,vectorWidths):'')+jointSummary+
  (n.residual?note('절점 잔차 최댓값　'+scientific(Math.max(...n.residual.slice(0,3).map(Math.abs)))+' kN · '+
   scientific(Math.max(...n.residual.slice(3).map(Math.abs)))+' kN·m',true):alertLine('절점의 구속·연결 조건을 별도로 대조하세요.')));
 if(!path.base){
  ctx.add(header(7,'지점 연결 확인',ref)+alertLine('선택한 단부에서 같은 높이 또는 더 낮은 절점으로 이어지는 지점 경로가 없습니다. 접속과 경계조건을 확인하세요.'));
  return;
 }
 const route=[];
 for(const [i,s] of path.steps.entries()){
  const start=t.nodes[i].actions.find(a=>a.memberId===s.memberId);
  const finish=t.nodes[i+1].actions.find(a=>a.memberId===s.memberId);
  route.push([s.memberId,s.from,s.to,fmt(start.global[2]),fmt(finish.global[2]),
   fmt(finish.global[3]),fmt(finish.global[4])]);
 }
 const rh=['부재','절점 A','절점 B','A의 Fz','B의 Fz','B의 Mx','B의 My'],rw=[17,14,14,13,14,14,14];
 if(route.length>7)grids(ctx,7,'선택한 지점까지의 경로',ref,rh,route,rw);
 const f=t.footing,g=latestDetails(model,'foundations').find(a=>a.id+'@'+a.version===f.detail);
 const records=ctx.current.traces.flatMap(q=>q.foundations.filter(v=>v.nodeId===path.base));
 const applications=records.map(a=>[a.comboId,fmt(a.reaction[2]),fmt(a.ledger?.distributedN),fmt(a.ledger?.totalN),
  fmt(a.ledger?.totalMx),fmt(a.ledger?.totalMy),fmt(a.contact?.qmin),fmt(a.contact?.qmax)]);
 const pressure=governing(ctx.current.rows.filter(r=>r.entityId===f.entityId&&r.checkId==='foundation-bearing'&&r.status!=='N_A'));
 const selected=records.find(v=>v.comboId===pressure?.comboId);
 const field=header(7,'지점 반력과 기초 저면 · '+short(f.detail||path.base,18),ref)+
  (route.length&&route.length<=7?table(rh,route,true,rw):'')+
  note('연결된 경로에서 내려가는 부재 끝힘을 표시합니다. 여러 지점이 연결되면 경로를 하나만 예시합니다. 전체 지점은 항목별 검토표에서 확인합니다.')+
  header(null,'상부 구조의 지점 반력','전체축 · kN · kN·m')+table(vectorHead,[vector(short(path.base),f.reaction)],true,vectorWidths);
 const ledger=f.ledger;
 const text=ledger?.ok?rule('저면 연직력',ledger.reactionBasis==='superstructure-only'?
  fmt(f.reaction[2],3)+' + '+fmt(ledger.distributedN,3)+' = '+fmt(ledger.totalN,3)+' kN':
  '기초 중량을 포함하는 반력 '+fmt(ledger.totalN,3)+' kN')+
  note('저면까지의 높이 '+fmt(ledger.reactionHeightAboveBase,3)+' m · 편심과 수평력에 의한 모멘트를 반영한 저면 Mx '+
   fmt(ledger.totalMx,3)+' / My '+fmt(ledger.totalMy,3)+' kN·m')+
  stats([['선택 조합 qmin',fmt(f.contact?.qmin),'kPa'],['선택 조합 qmax',fmt(f.contact?.qmax),'kPa'],
   ['지지력 지배 검토비',fmtRatio(pressure?.ratio),short(pressure?.comboId,21),!!pressure?.incomplete]]):
  alertLine(explain(f));
 const ph=['조합','반력 Rz','분포 하중','저면 N','저면 Mx','저면 My','qmin','qmax'],pw=[18,12,12,12,12,12,11,11];
 const proof=selected?.scope?note('사용조합 '+short(pressure.comboId)+' · 지반 대조 범위 '+selected.scope.slice(0,24)+' · 적용 검토서의 기초 치수와 반력 조건을 대조하세요.',true):'';
 const shape=g?note('기초 B × L × 두께　'+[g.B,g.L,g.thickness].map(mm).join(' × ')+' mm · '+short(g.groundId,27)):'';
 const compact=applications.length<=8&&applications.every(v=>v[0].length<=17)&&route.length<4;
 ctx.add(field+shape+text+(compact?table(ph,applications,true,pw):'')+proof);
 if(!compact)grids(ctx,7,'조합별 저면 작용력과 접지압','kN · kN·m · kPa',ph,applications,pw,
  '지지력 판정에는 사용조합을 적용합니다. 강도조합의 저면값은 단면 검토에 쓰는 작용력입니다.');
}
