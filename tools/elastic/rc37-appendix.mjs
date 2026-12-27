// Printable supplement for this fixed example only. Use --json from
// the three independent checks, then compare with the checked-in page.
import assert from 'node:assert/strict';
import {readFileSync,lstatSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DANB_TEMPLATE,framePages,header,keyValues,note,table,standaloneReport} from '../../src/report/danb/reportKit.js';
import {report37} from '../../src/report/danb/rc37Report.js';
import {read37} from '../../src/design/rc31/rc37Packet.js';
import {trial37} from '../../src/design/rc31/rc37Model.js';
import {panelPaths36} from '../../src/design/rc31/rc36TiePanels.js';

const fixed=(v,d=3)=>v.toFixed(d);
const cat=(a,b)=>a+' / '+b;
const tf=(v,d=2)=>Number(v.toFixed(d));
const mix=(a,b)=>'<div style="display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:16px">'+
 '<div style="min-width:0">'+a+'</div><div style="min-width:0">'+b+'</div></div>';
const svg=(body,title,w,h)=>'<svg xmlns="http://www.w3.org/2000/svg" role="img" viewBox="0 0 '+w+' '+h+
 '" style="display:block;width:100%;height:auto"><title>'+title+'</title>'+body+'</svg>';
const text=(x,y,v,c='#243c4a',d=14,anchor='middle')=>'<text x="'+x+'" y="'+y+'" font-size="'+d+
 '" font-weight="700" text-anchor="'+anchor+'" fill="'+c+'">'+v+'</text>';
const columns=(widths,head,rows)=>{
 assert(widths.length===head.length&&widths.reduce((s,t)=>s+t,0)===100);
 const group=widths.map(w=>'<col style="width:'+w+'%">').join('');
 return table(head,rows).replace('<thead>','<colgroup>'+group+'</colgroup><thead>');
};
function qPage(q){
 const {basic:b,all:a}=q;
 const names=['Q 산정 가능','Q 미정 · 횡이동 성분 미소','Q 미정 · 단부 5% 초과','Q 미정 · 그 밖의 경우'];
 const keys=['Q','QUIET','OVER5','WITHIN5'];
 const rows=keys.map((group,i)=>{
  const x=b.strata[i],y=a.strata[i];
  assert.equal(group,x.group);assert.equal(group,y.group);
  return [names[i],...['stories','axes','hitAxes','My','Mz'].map(k=>cat(x[k],y[k]))];
 });
 assert.deepEqual([b.over,a.over,b.columnHitAxes,a.columnHitAxes,b.overFive,a.overFive],[692,3868,550,3076,4,8]);
 assert.deepEqual([b.overlap.ownAxis,a.overlap.ownAxis,b.overlap.sameStoryDirection,a.overlap.sameStoryDirection],[0,0,16,32]);
 assert(q.events.length===8&&q.events.every(t=>t.axis==='My'&&t.end==='i'&&t.x===0&&t.offset===0&&t.Vu===0&&t.Q===null));
 const x0=116,w=518;
 const bands=[['#1d566e',250,'Q 산정'],['#49887e',240,'미소'],['#b34930',16,''],['#a07129',44,'기타']];
 let x=x0,bars=text(12,31,'초과 550축','#243c4a',15,'start');
 for(const [col,n,label]of bands){
  const width=w*n/550;
  bars+='<rect x="'+tf(x)+'" y="8" width="'+tf(width)+'" height="34" fill="'+col+'"/>';
  if(label)bars+=text(tf(x+width/2),30,(n>100?label+'  ':label)+n,'#fff',n>100?14:10.5);
  else bars+=text(tf(x+width/2),62,'5% 초과 층·방향 16축',col,13);
  x+=width;
 }
 return header(12,'층 안정성과 기둥 단부의 대조','부록 A  /  KDS 14 20 20 · 예제 적용판 4.4')+
 note('기본 18조합에서 1.4배를 넘긴 기둥 314쌍 중 78쌍은 한 축, 236쌍은 두 축에서 초과했다. 구속 보 378쌍은 모두 Mz에서 초과했다. 부재·조합 692쌍의 판정을 유지한다.',true)+
 header(0,'기둥 1.4배 초과축이 속한 층과 방향','직접 2차 · 8분할 · 기본 18조합')+
 svg(bars,'초과한 기둥 550축을 층 안정지수와 단부 증가로 구분',666,69)+
 columns([32,15,15,14,12,12],['근거별 분류','층·방향','전체 축','초과축','초과 My','초과 Mz'],
  [...rows,['합계','108 / 600','648 / 3600','550 / 3076','252 / 1440','298 / 1636']])+
 note('각 칸은 기본 18조합 / 전체 100조건이다. Q는 ΣPu·Δ₀ / (|Vu|·층고)로 계산했다. Q가 정의된 264개의 최대는 0.003733이다. 층전단력이 0인 336개는 미정으로 뒀다. 횡이동 성분 미소는 한 층·방향의 여섯 기둥 모두 1차 횡이동 단부모멘트가 10⁻⁹ kN·m 이하인 경우다.')+
 header(0,'전체 100조건에서 단부 5%를 넘긴 위치','무편심 · Y방향 My · i단 · kN·m')+
 columns([27,9,9,14,14,14,13],['조합','기둥','절점','탄성 1차','총 2차','끝단 비','면의 비'],q.events.map(t=>[
  t.combo,t.member,t.node,fixed(t.first,6),fixed(t.second,6),fixed(t.ratio,5),fixed(t.face.ratio,5)]))+
 note('MAX 두 조합의 네 단부가 기본 18조합에 속한다. 1층 i단은 고정 지점, 3층 i단은 절점 중심이다. 3층 지지면은 i단에서 0.4175 m 떨어져 있다. 면을 쓴 민감도 시험에서는 5% 초과가 기본 8곳과 전체 20곳이다. 두 위치의 수를 더하지 않는다.')+
 header(0,'장주효과 생략을 보류한 이유','단부 5%와 전 길이 1.4배의 검토 단위')+
 keyValues([['같은 기둥·조건·축','단부 5% 초과와 전 길이 1.4배 초과가 겹친 축은 0개다.'],
 ['같은 층·방향의 다른 기둥','기본 16축과 전체 32축이 1.4배를 넘었다. 해당 층·방향에서 Q는 미정이다.'],
 ['적용 범위','18개 압축 기둥과 21개 구속 보를 포함했다. 보의 전 위치·축 비교는 보수적 검토다.']])+
 note('5%를 넘긴 층·방향의 다른 기둥 중 1층은 C100·C102·C110·C112, 3층은 C300·C302·C310·C312에서 My가 1.4배를 넘는다. 4.4.5의 단부 5% 검토와 4.4.2의 전 위치 대조는 적용 단위가 다르다.')+
 note('층과 기둥을 따로 검토한다. 일부 조합의 단부 결과만으로 나머지 부재의 장주효과를 생략하거나 전 골조의 유효길이계수를 정하지 않았다.',true);
}

function phasePage(n,j){
 const a=n.native,b=n.counterfactualPhaseReset;
 assert.deepEqual([a.panelCollision,a.columnCollision,b.affectedLevels,b.tailWitnesses],[18,16,62,124]);
 const records=[...j.panels,...j.columns];
 const items=b.rows.map(row=>{
  const k=records.find(t=>t.id===row.id);
  assert.equal(k.firstPhase,1);assert.equal(k.count,row.levels);
  assert(row.clashMm.every(x=>Math.abs(x+4.463703)<1e-5));
  return [row.id,k.count,'90° → 135°',row.affectedLevels,fixed(row.firstHoopMm),fixed(row.ct3Mm),fixed(row.ct6Mm)];
 });
 const levels=j.panels.filter(p=>p.id==='N201'||p.id==='N200').sort((x,y)=>x.id.localeCompare(y.id));
 assert.deepEqual(levels.map(p=>p.firstPhase),[0,1]);
 let image='';
 for(const [i,row] of levels.entries()){
  const y=i*43+7;
  image+=text(14,y+22,row.id,'#243c4a',16,'start');
  for(let k=0;k<12;k++){
   const x=87+k*46,v=(k+row.firstPhase)%2;
   image+='<rect x="'+x+'" y="'+y+'" width="40" height="32" rx="4" fill="'+(v?'#8c5b28':'#1c566e')+'"/>'+
     text(x+20,y+21,(v?'B':'A')+(k+1),'white',13);
  }
 }
 return header(13,'배치표 복원과 갈고리 순서','부록 B  /  기둥 18개 · 접합부 18곳')+
 note('일반 골조 파일은 해석 입력이다. J37의 횡구속 검산은 전용 배치표를 함께 사용한다. 일반 파일의 기본 상세와 이 계산서의 배치를 혼용하면 충돌이 발생한다.',true)+
 header(0,'패널 첫 단에 이어지는 갈고리','각 묶음의 A·B는 두 끝의 순서')+
 svg(image,'N200은 A로 시작. N201은 B로 시작하며 두 형식이 매 단 바뀐다.',654,94)+
 table(['형식','CT1~3 첫 방향','CT4~6 첫 방향','첫 주근','둘째 주근','꼬리 길이'],
 [['A','오른쪽','왼쪽','135°','90°','76.2 mm'],['B','왼쪽','오른쪽','90°','135°','76.2 mm']])+
 note('CT1~3은 기준면 위 15.6 mm, CT4~6은 아래 15.6 mm에 있다. 각 수직열은 기초에서 시작해 30번의 구역 경계를 지나도록 연속 배치했다. 총 1,010단의 끝 접촉 12,120개와 교대 6,024개를 확인했다.')+
 header(0,'첫 단의 갈고리 각도만 잘못 되돌리는 반례','표의 높이는 구역 하단 기준 · mm')+
 table(['구역','전체 단','첫 주근 각도','영향 단','두 번째 후프','CT3','CT6'],items)+
 note('시작 방향만 복사하고 135° 쪽을 첫 주근으로 고정한 경우다. 6개 구역 짝수 62단에서 CT3·CT6의 꼬리 124가닥이 외곽 후프와 약 4.464 mm 겹친다. 계산서에 쓰인 교대 배치에서는 이 잘못된 순서를 제외했다.')+
 header(0,'일반 골조 파일만 복원한 반례','전용 배치표 검산과 구분')+
 columns([17,30,34,19],['대상','일반 파일 기본 상세','J37 전용 상세','일반 파일 충돌'],
 [['패널 18곳','균등 12단 · 두 끝 135°','비균등 12단 · 135°와 90° 교대','18곳'],
 ['기둥 18개','층별 52 / 43 / 43단','56 / 38 또는 39 / 38단','16개'],
 ['후프 절곡','중간 굽힘 내반지름 25.4 mm','중간 굽힘 내반지름 38.1 mm','별도 합산 없음']])+
 note('C301·C311은 일반 파일의 외곽–CT 충돌만 검출되지 않았다. 이 반례와 위상 초기화 반례의 개수를 합산하지 않는다. 일반 입력 검산만으로 전용 배치표의 구속량을 사용할 수 없다.')+
 header(0,'골조와 횡구속 배치를 함께 확인하기','검토용 파일 2개')+
 keyValues([['test-book.json','부재력, 반력, 좌표와 단면을 재현하는 해석 입력'],
  ['j37-confinement.json','단별 위치, 물림 주근, 두 방향 오프셋, A·B 갈고리 각도'],
  ['복원 검사','배치표에서 두 번째 형식으로 시작하는 패널 네 곳과 기둥 두 개를 추적한다.']])+
 note('골조 '+j.source.slice(0,16)+'  /  배치표 '+j.schedule.slice(0,16)+'  ·  두 파일을 한 쌍으로 검증한다. 실물 고정과 설계 이관, 제작은 보류한다.',true);
}

function plan(j,points){
 const frame=trial37(),conn=frame.designDetails.connections.find(t=>t.nodeId==='N100');
 const bars=frame.designDetails.reinforcement.find(t=>t.memberId===conn.columnMemberId);
 const {beams}=panelPaths36(frame,conn,bars);
 const {phases,hoop,bars:column}=j.proof.plan;
 const line=(pts,c,w)=>'<polyline points="'+pts.map(([y,z])=>tf(y)+','+tf(-z)).join(' ')+
  '" stroke="'+c+'" stroke-width="'+w+'" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
 let shape='<rect x="-337.5" y="-337.5" width="675" height="675" stroke="#355663" stroke-width="3" fill="#f6fafa"/>';
 for(const b of beams)for(const seg of b.segments)shape+=line(seg.map(v=>v.slice(0,2).map(q=>q*1000)),'#b2c6cc',12.7);
 for(const [i,p] of phases.entries())for(const body of p)shape+=line(body,i?'#bb874d':'#658694',12.7);
 shape+=line(hoop,'#233e51',12.7);
 for(const [y,z] of column)shape+='<circle cx="'+y+'" cy="'+(-z)+'" r="9.55" fill="#142e40"/>';
 shape+='<path d="M-284.8 -284.8H284.8V284.8H-284.8ZM0 -284.8V284.8M-284.8 0H284.8" stroke="#204857" stroke-width="2" stroke-dasharray="6 6" fill="none"/>';
 for(const [i,{y,z}] of points.entries()){
  assert(Number.isFinite(y)&&Number.isFinite(z)&&Math.max(Math.abs(y),Math.abs(z))<260);
  shape+='<circle cx="'+y+'" cy="'+(-z)+'" r="25" fill="'+(i?'#176854':'#a4422d')+'"/>'+text(y,-z+10,i+1,'white',29);
 }
 return svg('<g transform="translate(354 386)">'+shape+text(0,-353,'+z', '#526772',25)+
  text(365,8,'+y','#526772',25)+'</g>','N100 주근, 보 주근, 두 갈고리 위상의 투영과 지름 50 mm 원 네 개',754,744);
}
function passagePage(p,j){
 assert.equal(p.checks.length,18);
 assert.deepEqual(p.checks.map(k=>k.id).sort(),j.panels.map(k=>k.id).sort());
 const t=p.checks[0],cols=k=>[k.y,k.z,k.lower,k.upper];
 for(const row of p.checks){
  const match=j.panels.find(x=>x.id===row.id);
  assert(Math.abs(row.height-match.lengthMm)<1e-7&&row.phases.length===12);
  assert(row.phases.every((v,i)=>v===(match.firstPhase+i)%2));
  for(const key of ['sectors','flatSectors']){
   assert(row[key].length===4&&row[key].every(k=>k.lower>25&&k.lower<=k.witnessRadius&&k.witnessRadius<k.upper));
   assert.deepEqual(row[key].map(cols),t[key].map(cols));
  }
 }
 const bound=q=>fixed(q.lower,2)+' ≤ R < '+fixed(q.upper,2);
 const rows=t.sectors.map((s,i)=>[i+1,fixed(s.y),fixed(s.z),fixed(s.witnessRadius-25),
  bound(s),bound(t.flatSectors[i])]);
 assert(t.sectors[0].upper<26.5&&t.flatSectors[0].lower>26.5);
 return header(14,'접합부 내부의 수직 공간','부록 C  /  18개 패널 · 공칭 형상 · 단위 mm')+
 note('패널 안에서만 높이 방향으로 평행한 원통을 시험했다. 지정된 네 영역에서 지름 50의 원통 72개가 철근과 겹치지 않았다. 이 결과로 골재 검사 미달 18곳을 해제할 수 없다.',true)+
 header(0,'두 갈고리 형식을 겹쳐 본 평면','N100 · 표의 번호와 대응')+
 mix(plan(j,t.sectors),keyValues([['시험 영역','중심에서 국부 y, z 각각 ±284.8 이내의 네 사분면'],
 ['철근 경로','기둥 주근 16개, 보 주근 22개, 후프와 CT 12단 모두 투영'],
 ['점선','각 사분면의 경계. 원판 전체를 사분면 안으로 제한했다.'],
 ['색 원','반지름 25의 시험 위치다. 1번에 가장 작은 공칭 여유가 남는다.'],
 ['단부 가정','철근 끝을 반구로 감싼 경우와 축에 직각으로 자른 경우를 분리했다.']]))+
 header(0,'모든 패널에 공통으로 들어맞는 범위','각 사분면에서 가능한 최대 반지름 R')+
 columns([8,14,14,12,26,26],['위치','y','z','여유','반구 끝','평절단 끝'],rows)+
 note('표의 중심과 여유는 반구 끝의 시험점 값이다. 1번 평절단은 (199.970, 199.970)에서 별도로 검산했다. 같은 사분면 내에서 중심 이동을 전 방향 1.5까지 허용하면 반지름 26.5가 필요하다. 1번은 끝 모양에 따라 결과가 달라진다.')+
 note('수치 반례로 1번 중심을 (199.815, 198.395)로 옮기면 CT3 직선 몸통과 약 0.009 겹친다. 이 이동과 시험 지름은 민감도 가정이다. 시공 허용오차나 장비 선정 기준으로 사용하지 않는다.')+
 header(0,'철근 사이 거리와 수직 통로의 구분','설계 이관과 제작 보류')+
 note('표의 하한은 원판 중심에서 모든 투영 경로까지의 거리로 계산했다. 곡선 근사 오차를 차감했다. 상한은 어느 중심을 택해도 원판 전체가 들어가지 않도록 직선부가 후보 영역을 빠짐없이 막는지 확인했다.')+
 note('개별 철근 기준을 직교부까지 적용하면 굵은 골재 20에 필요한 순간격은 26.667이다. 같은 단 직교 CT의 공칭 순거리 18.5는 그대로다. 패널 위아래 접근, 슬래브 철근, 정착과 결속, 실제 마디 외경, 타설과 다짐은 별도 확인한다. 무공극 다짐 예외는 적용하지 않았다.',true)+
 note('근거 문서    RC37-q-map · RC37-passages · RC37-detail    /    KDS 14 20 01, 14 20 20, 14 20 80 예제 적용판');
}

export function complete37(folder){
 const load=file=>{
  const path=join(folder,file+'.json'),stat=lstatSync(path);
  assert(stat.isFile()&&stat.size>0&&stat.size<5*1024**2,'Missing or oversized proof');
  return JSON.parse(readFileSync(path,'utf8'));
 };
 const q=load('q'),n=load('native'),p=load('passages'),core=report37(),j=read37().joints;
 assert.equal(core.template,DANB_TEMPLATE);
 assert.equal(core.pages.length,11);
 assert.equal(core.sourceHash,j.source);
 assert(q.source===j.source&&p.source===j.source&&n.frame===j.source&&p.schedule===j.schedule&&n.schedule===j.schedule);
 assert(q.method==='direct'&&!q.waiverApplied&&!q.bracingVerified&&!p.compactionWaiver&&p.spacingFailures===18);
 assert([q,p,n,core].every(x=>x.designTransferAllowed===false&&x.fabricationApproved===false));
 const more=[qPage(q),phasePage(n,j),passagePage(p,j)];
 const total=core.pages.length+more.length;
 const pages=core.pages.map((s,i)=>{
  const before='class="r">'+(i+1)+' / 11</span>',after=before.replace(' / 11',' / '+total);
  assert.equal(s.split(before).length,2);return s.replace(before,after);
 });
 pages.push(...framePages([...Array(11).fill(''),...more],j.source).slice(11));
 return {...core,pages,title:'3층 RC 골조 · 2차 효과와 접합부 / RC37 · 검산 부록 포함'};
}
export async function published37(folder){
 const report=complete37(folder),full=await standaloneReport(report,{preview:true});
 const path=new URL('../../assets/fonts/danb/',import.meta.url).href;
 assert.equal(full.split(path).length,4);
 const html=full.replaceAll(path,'../../assets/fonts/danb/')+'\n';
 assert.doesNotMatch(html,/NaN|undefined|Infinity/);
 assert.doesNotMatch(html,/file:\/\/|<(?:script|object|embed|iframe)\b|(?:href|src)=["']https?:/i);
 assert.equal(report.pages.length,14);
 for(let i=0;i<14;i++)assert(report.pages[i].includes('>'+(i+1)+' / 14<'));
 assert(html.includes('692 → 692')&&html.includes('부록 C')&&html.includes('설계 이관과 제작 보류'));
 return html;
}
if(import.meta.main){
 const [cmd,dir,output,...rest]=process.argv.slice(2);
 assert(dir&&rest.length===0&&((cmd==='--check'&&!output)||(cmd==='--export'&&output)));
 const html=await published37(dir);
 if(output)writeFileSync(output,html,{flag:'wx'});
 else {
  const file=new URL('../../docs/user-manual/rc37-complete.html',import.meta.url);
  assert(readFileSync(file,'utf8').replaceAll('\r\n','\n')===html,'RC37 14-page report has changed');
 }
 console.log('RC37 DANB 14 pages, '+Buffer.byteLength(html)+' bytes. Review only.');
}
