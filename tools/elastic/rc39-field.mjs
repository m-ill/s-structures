// A separate DANB annex. All four checks run on the frozen synthetic Book.
// Nothing here changes the analysis, bar paths, quantities or approval state.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {C39} from '../../src/design/rc39/model.js';
import {reference39} from '../../src/design/rc39/reference.js';
import {validate39} from '../../src/design/rc39/packet.js';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {DANB_TEMPLATE,esc,cover,framePages,header as head,keyValues,note,table} from '../../src/report/danb/reportKit.js';
import {exportField39} from './rc39-field-ledger.mjs';
import {axes39} from './rc39-axes.mjs';
import {gridAudit39} from './rc39-grid.mjs';

const fixed=(x,n=2)=>{assert.ok(Number.isFinite(x));return x.toFixed(n)};
const kv=rows=>keyValues(rows).replaceAll('<td class="k">','<td class="k" style="width:23%">')
 .replaceAll('<td class="v">','<td class="v" style="width:77%;text-align:left">');
const entries=(caption,rows)=>note(caption)+table(['확인 항목','기준 또는 조건','실측 범위','근거·기기 번호'],
 rows.map(row=>[...row,'','']));
const num=x=>x.toLocaleString('en-US');
const flag=v=>note(v,true);
const hash=x=>createHash('sha256').update(x).digest('hex');
const ink='#16344b',muted='#446077',accent='#006b62',amber='#99451d',line='#b8cbd4';
const text=(x,y,v,anchor='middle',color=ink,size=13)=>
 '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+color+'" font-weight="600" font-size="'+size+'">'+esc(v)+'</text>';
const bar=(x,y,w,h,color)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+color+'"/>';
const chart=(height,label,body)=>'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+esc(label)+
 '" style="width:100%;display:block" viewBox="0 0 680 '+height+'">'+bar(0,0,680,height,'#f2f7f9')+body+'</svg>';

function endReview(s,d){
 const {basic:b,all:t}=s.summary[1];
 const bands=[['양축 근거','TWO_ROUTES','두 축에 단부 또는 층 지수 근거가 있다.'],
  ['감소 확인','DELTA_ONLY','Q가 없고 모멘트 크기가 5% 넘게 감소한 단부가 있다.'],
  ['횡이동 미소','QUIET','한 방향에서 횡이동에 따른 성분만 미소하다.'],
  ['미소점','TINY','같은 층·방향의 단부 중 1·2차 값이 모두 미소한 점이 있다.']];
 const groups=bands.map(([tag,k])=>[tag,b.collated[k]]);
 const comp=d.comparison.direct;
 return cover({title:'시공오차와 횡구속 · 추가 검산',badge:'대안별 검토 · 미채택',project:'S-Structures  /  C39 부록',key:'검토 범위',value:'3층 RC 합성 골조',
  big:[['1.4배 초과',comp.before.basic.over+' → '+comp.after.basic.over,'쌍','직접 2차 · 기본 18조합'],
   ['기둥 추적',b.tracked,'쌍','보 '+comp.after.basic.beams+'쌍은 별도']],
  sub:[['5% 증가 초과',t.increasesOver5,'점'],['미소 단부',t.nearZero,'점'],['기본 구간',num(comp.after.basic.intervals),'개'],['구간 증가',comp.after.basic.intervals-comp.before.basic.intervals,'개'],['자동 면제','없음','']]})+
  head(1,'기둥에서 추가로 확인할 근거','KDS 14 20 20 · 4.4.1, 4.4.2, 4.4.5')+
  note('단위는 부재와 하중·편심 조건의 쌍이다. 기본 18조합은 전체 100조건에 포함된다. 미소점, 횡이동 미소, 감소 확인, 양축 근거 순으로 한 번씩만 집계했다. 보의 판정으로 확대하지 않는다.')+
  table(['기둥 분류','기본','전체','해당 부재가 속한 층의 두 방향'],bands.map(([label,k,txt])=>[label,b.collated[k],t.collated[k],txt]),false)+
  chart(70,'기본 조합 기둥 308쌍의 근거 구분',(()=>{
   let x=12,out='';
   for(const [i,[title,n]]of groups.entries()){
    if(!n)continue;
    const w=656*n/b.tracked;
    out+=bar(x,12,w-2,14,[accent,amber,'#35659b',amber][i])+text(x+w/2,50,title+' '+n+'쌍');
    x+=w;
   }
   return out;
  })())+
  head(2,'단부의 증가와 감소','기둥 18개 × 두 축 × 양단 × 100조건')+
  kv([['단부 5%','|M₂| − 1.05 |M₁|로 비교했다. 기본 '+num(b.ends)+'점, 전체 '+num(t.ends)+'점이다.'],
   ['미소점 분리','두 값이 모두 10⁻⁹ kN·m 이하인 '+t.nearZero+'점은 비율을 만들지 않았다. 나머지 '+num(t.ends-t.nearZero)+'점의 최대비는 '+fixed(t.maxRatio,6)+'이다.'],
   ['변화량 대조','|M₂ − M₁|이 1차 크기의 5%를 넘은 '+t.absoluteChangesOver5+'점은 전부 감소다. 이 중 '+t.absoluteChangesOver5WithoutQ+'점은 층전단력이 0에 가까워 Q가 미정이다.'],
   ['층·방향','600건 중 Q와 단부 근거가 함께 있는 '+t.both+'건, 단부만 있는 '+t.endsOnly+'건, 횡이동 모멘트가 미소한 '+t.unexcited+'건이다.']])+
  table(['모멘트 크기 비교','단부 수','미소점','최대 2차 / 1차','5% 초과 감소'],
   [b,t].map(e=>[e.base?'기본 18조합':'전체 100조건',num(e.ends),e.nearZero,fixed(e.maxRatio,6),e.absoluteChangesOver5]))+
  note('모멘트와 단부 수치는 8분할 값이다. 전체 구간의 1.4배 추적은 별도다. 기본 686쌍의 초과 구간은 1,140개로 이전보다 6개 늘었다. 1차 모멘트 영점 밖에서도 초과하는 비교점이 있다.')+
  flag('4·8·16분할에서 분류가 같았다. 횡구속 가정에서 세장비는 최대 '+fixed(t.maxBracedSlenderness,3)+'이지만 실제 구속조건과 1.4배 비교 위치의 공식 해석은 미확정이다. 부재 내부 초과를 해제하지 않는다.');
}

function cageStudy(j,d){
 const both=[d.strength.direct,d.strength.sway],dense=both.flatMap(r=>r.dense.floors);
 const peak=(rows,k)=>Math.max(...rows.map(t=>t[k]));
 const over=(rows,k)=>num(rows.reduce((a,t)=>a+t[k],0));
 const cols=both.map(r=>r.column);
 assert.ok(both.every(x=>x.dense.depth===437&&!x.dense.applied&&!x.dense.qualified));
 assert.equal(over(dense,'combinedOver'),'4,800');
 const a=j.aggregate;
 const rows=j.depthCases.filter(r=>r.j<1.25);
 return head(3,'기둥 한 단의 이격과 조립 오차','KDS 14 20 01 · 3.1.1 / 14 20 50 · 4.2.2')+
  note('단위 mm. 기둥 900 × 900, 횡근 D16, 주근 4-D29 및 12-D25. 18개 접합부에 적용한 기본 가정은 골재 20과 지그 안의 각 점 이동 반경 j = 1이다. 최종 위치오차는 조립 오차까지 포함해 5 이내다.')+
  kv([['지배하는 두 철근','중앙 연결철근의 135° 꼬리 끝과 면 중간 연결철근 몸통이 '+fixed(j.controlling[0].angle,3)+'°로 만난다. 의도된 결속점은 제외했다.'],
   ['간격 하한',fixed(j.nominal,4)+' − 2 × 1 = '+fixed(j.nominal-2,4)+'이다. 두 점의 이동을 이미 반영했다.'],
   ['비교 기준','골재 조건 4G/3과 25 중 큰 값으로 비교한다. 비평행 철근까지 25를 적용한 것은 추가 가정이다.']])+
  chart(149,'골재 최대치에 따른 j 1 mm에서 간격 여유',text(15,23,'골재 최대치', 'start',muted)+text(655,23,'여유 mm','end',muted)+a.map((g,i)=>{
   const y=36+27*i;
   return text(16,y+12,'G'+g.G,'start')+bar(116,y,435,14,'#e2ebef')+
    bar(116,y,435*g.margin/2,14,i?accent:amber)+text(653,y+12,fixed(g.margin,4),'end',i?ink:amber);
  }).join(''))+
  table(['골재 G','4G/3','비교 하한','간격만 본 j 상한','j = 1 여유'],a.map(g=>
   [g.G,fixed(g.grain,3),fixed(g.blanket,3),fixed(g.clearanceOnlyLimit,4),fixed(g.margin,4)]))+
  head(4,'유효깊이가 먼저 달라지는 경계','축력 최소 '+fixed(j.least,5)+' kN')+
  note('공통 지그 오차를 바꿔 예상강도 인장근에서 d 하한 약 555.17을 입증하지 못하는 행을 셌다. 입증이 안 되는 행을 전단강도 초과로 단정할 수 없다.')+
  table(['j mm','인장 전환 경계 kN','하한 미입증 / 7,200행'],rows.map(v=>[fixed(v.j,3),fixed(v.P,5),v.unproved]))+
  kv([['C312 단면','MIN-EY-N, 편심 +5%, 직접해 X축에서 j = 1.035 → 1.036으로 바꾸면 인장근은 '+j.sections.map(s=>s.tensile).join(' → ')+'본, 인장근 도심은 '+j.sections.map(s=>fixed(s.d,2)).join(' → ')+'로 변한다.'],
   ['기준안 유지','G19로 바꾸는 가정에서 남는 이격은 '+fixed(a[1].margin,4)+'이나 지그를 풀 수 없다. 공급 배합, 입도, 강도, 다짐, 결속부 및 리브 외경을 확인해야 한다.']])+
  table(['기둥 가정','비교 항목','최대비','초과 행'],[
   ['예상강도 · 기존','전단·비틀림',fixed(peak(cols,'stress'),5),over(cols,'over')],
   ['d = 437 · 조밀','전단 단독',fixed(peak(dense,'ratio'),5),over(dense,'over')],
   ['d = 437 · 조밀','전단·비틀림',fixed(peak(dense,'combined'),5),over(dense,'combinedOver')]])+
  note('조밀안은 2·3층 순기둥을 각 33등분한 별도 계산이다. 단독 비교는 비틀림 문턱 적용과 연결철근 2지의 기여를 가정한다. 같은 7,200행의 비교 결과를 합산하지 않는다.')+
  entries('검측 기록용 빈칸 · 측정값에 기기 불확도와 가공·조립 오차를 포함한다.',[
   ['조립 지그 / 최종','점별 1 / 총 5 이내'],['패널 간격 증가','3 이내'],['G20 비접촉 순격','80/3 이상']])+
  flag('기둥 연결철근의 중앙 가닥은 전단에 산입하지 않았다. 외곽 폐합과 면 중간 두 가닥의 유효성, 횡구속 상세 인정 및 실제 시공 정밀도가 미확인이다.');
}

function hookStudy(t){
 const x=t.summary,w=t.counterexamples;
 const regions=[['1층 X 보 상·하',t.ranges.old],['그 밖의 보수안',t.ranges.retain],['그 밖의 확대안',t.ranges.wide]];
 const at=v=>171+32*(v-57);
 return head(5,'보 연결철근의 90° 자유단','KDS 14 20 50 · 4.1 / 14 20 80 · 4.4.3')+
  note('단위 mm. D10의 공칭 지름 9.53에 6을 곱한 '+fixed(w.sixDb)+'을 비교 하한으로 가정했다. 135° 꼬리는 80±5, 보 지그 내부 각 점 ±2, 최종 이동 5와 폐합부 상대 이동 1을 함께 유지한다.')+
  kv([['1층 X 보 1·3번',num(x.fixed)+'본은 57.7±0.3을 유지한다. 전이부가 가깝고 지그 안에서 확보되는 상한은 약 '+fixed(w.upperWithReserve,3)+'이다.'],
   ['그 밖의 2,814본','1층 X 보 2번 186본과 나머지 보 2,628본을 별도로 계산했다. 검토한 두 안 모두 자유단 직선부만 바꾼다.']])+
  chart(153,'90도 꼬리의 길이 범위',text(16,23,'측정 구간','start',muted)+
   text(at(w.sixDb),23,'6db','middle',amber)+text(657,23,'기준 길이 ± 오차','end',muted)+
   bar(at(w.sixDb)-1,30,2,111,amber)+regions.map(([name,[lo,v,hi]],i)=>{
    const y=45+i*39;
    return text(16,y+9,name,'start')+bar(at(lo),y,at(hi)-at(lo),11,i?accent:amber)+
     bar(at(v)-1,y-5,2,21,ink)+text(655,y+10,v+' ± '+Number(fixed(hi-v,1)),'end');
   }).join(''))+
  table(['대상','하한','상한','6db 초과 여유','총 길이 변화'],regions.map(([v,[a,,b]],i)=>
   [v,a,b,fixed(a-w.sixDb),i?'+'+fixed(t.addedLengthM[i-1],3)+' m':'유지']))+
  head(6,'교대 배치와 비접촉 이격','보 21개 · 횡보강 '+num(x.sets)+'단')+
  table(['보','단수','기존 유지 본수','변경 검토 본수','보수안 최소','확대안 최소'],t.cases.map(c=>
   [c.key,c.sets,c.fixed,c.sets*3-c.fixed,fixed(c.retainInside,3),fixed(c.inside,3)]))+
  note('X1은 1층 X 보를 뜻한다. 같은 단의 비접촉 이격 하한을 두 안에서 비교했다. 교대 방향과 마주 보는 인접 단, 폐합, 피복, 주근 지지 및 결속점 '+num(x.contactPoints)+'곳을 함께 검토했다.')+
  kv([['보수안','61.5±4에서 여섯 단면의 기존 이격 하한을 모두 유지한다. 63±5 확대안은 X2·X3에서 여유가 줄어든다.'],
   ['미달 반례','1층 X 보 상·하까지 68로 바꾸면 지그 오차 차감 전에도 '+fixed(w.free68,3)+'으로 골재 요구 26.667에 미달한다.']])+
  entries('검측 기록용 빈칸 · 아래 두 범위는 혼용 대안의 해당 그룹에만 적용한다.',[
   ['X1 상·하 372본','57.4~58.0'],['기타 2,814본','57.5~65.5'],['폐합부 상대 이동','1 이내']])+
  flag('보에서의 6db 적용과 갈고리 교대, 일면 슬래브 구속, 실제 가공·검측이 미확정이다. 측정 불확도를 포함해야 한다. 물량 변화가 생기므로 대안을 최종 골조에 적용할 경우 자중과 강도를 다시 계산한다.');
}

function matStudy(g){
 const sel=g.conditional5,x=sel.mm,loc=v=>40+v*.82;
 const options=[['기존 ±3',g.reference],['기존 독립 ±5',g.old5],['조정 독립 ±4',g.independent4],['조정 독립 ±5',g.independent5],['조정 ±5 및 국부 관리',sel]];
 const v=g.unchanged.ratios;
 return head(7,'전면기초 수평 철근망의 배치 대안','9.70 × 11.90 × 0.84 m · D19')+
  note('독립기초 6곳은 하부근 연장비 1.545로 미달한다. 아래는 별도 전면기초안의 직선망으로 길이 단위는 mm다. 각 축선에서 양쪽으로 같은 거리에 놓고, 절대 위치 ±5와 국부 실측 조건을 동시에 확인한다.')+
  chart(129,'축선 한쪽의 조정 좌표와 인접 간격',bar(40,58,599,2,muted)+bar(39,34,2,47,ink)+text(40,24,'축선')+
   x.map((a,i)=>bar(loc(a)-4,44,8,31,i===5?muted:accent)+text(loc(a),27,a)).join('')+
   text((loc(x[0])+loc(x[1]))/2,99,'296 → 286~299')+
   text((loc(x[1])+loc(x[4]))/2,99,'69.5 × 3 → 각 66.5~79.5')+text(loc(720),99,'기존 유지'))+
  table(['비교안','최소 중심거리','최대 중심거리','1 m 창','하부 여유','상부 여유'],options.map(([k,o])=>
   [k,o.pitch,o.pitchMax,num(o.window),fixed(o.bottom.deepest),fixed(o.top.deepest)]))+
  note('끝오차 50과 더 깊은 철근층을 사용했다. 공통 최소 중심거리로 반간격을 구하므로 특정 하부 한 쌍이 달라져도 모든 상부가 실제로 미달한다는 뜻은 아니다. 조정 독립 ±4의 좌표는 그림과 다르다.')+
  head(8,'국부 간격과 하부근 연장','상·하부 직선망 294본 중 100본 위치 조정')+
  table(['방향','한 면 본수','위치 변경 본수','296 구간','69.5 구간','경계·반례'],sel.cuts.map(c=>
   [c.axis,c.lines,c.changed,c.upper,c.lower,c.witnesses]))+
  kv([['간격 검측','서로 다른 간격 80쌍을 확인한다. 6개 기둥에서 중복 관측하면 192곳이다. 전 길이의 직진성과 순격도 별도 확인한다.'],
   ['하부근','h + ld = 840 + '+fixed(sel.bottom.ld)+'이다. 보수적 가용 1,551에서 '+fixed(sel.bottom.deepest)+' 남는다. 상부 가용 1,531에서 '+fixed(sel.top.deepest)+' 남는다.'],
   ['고정 지점 반력',num(g.unchanged.placements)+'개 배치에서 국부 전단 '+fixed(v.stripShear,5)+', 뚫림 '+fixed(v.punching,5)+'이다. 지점 강성 변화는 반영하지 않았다.']])+
  note('X 방향 망은 Y축선 3개, Y 방향 망은 X축선 2개에서 거리를 잰다. 양면과 축선 양쪽을 포함한다. 수평 절대위치 ±5에 더해 아래 두 구간의 중심거리를 동시에 지켜야 한다. 조정 독립 ±4안은 96.4, 388.2, 459.7, 531.2, 602.7에서 검토했다.')+
  entries('검측 기록용 빈칸 · 위치, 중심거리 및 높이는 독립 항목이다.',[
   ['긴 구간 20쌍','286~299'],['짧은 구간 60쌍','66.5~79.5'],
   ['망·후프 높이','각 ±5'],['위험단면부터 연장','양단 h + ld 이상']])+
  flag('지반 지지력·침하·수압·지반과 골조의 상호작용은 미확인이다. 이 부록의 대안은 따로 검산했다. d = 437에서 2·3층 전단·비틀림 합성식 4,800행 초과는 그대로다. 통합 재해석과 검측 전에는 설계·제작·시공에 전송할 수 없다.');
}

const run=(file,...args)=>{
 const script=fileURLToPath(new URL(file,import.meta.url));
 const cwd=fileURLToPath(new URL('../../',import.meta.url));
 return JSON.parse(execFileSync(process.execPath,['--no-maglev','--single-threaded-gc',script,...args],
  {cwd,encoding:'utf8',maxBuffer:1024*1024,windowsHide:true}));
};
export function field39(dir,actionFile,out=null){
 const d=validate39(reference39);
 const read=k=>readFileSync(join(dir,k+'.json'),'utf8');
 const model=extractProductModel(read('test-book'));
 const g=gridAudit39(model,JSON.parse(read('native')));
 const j=run('rc39-jig.mjs',resolve(actionFile)),t=run('rc39-tail.mjs'),a=axes39({rows:!!out});
 for(const data of [a,g,j,t]){
  assert.equal(data.source,C39);
  assert.equal(data.designTransferAllowed,false);
  assert.equal(data.sourceRowsReclassified,0);
  assert.equal(data.adopted,false);
  assert.equal(data.fabricationApproved,false);
 }
 assert.ok(!a.waiverApplied&&!a.bracingVerified&&!g.groundVerified);
 assert.equal(a.summary[1].basic.tracked,d.comparison.direct.after.basic.columns);
 assert.equal(a.summary[1].all.tracked,d.comparison.direct.after.all.columns);
 const content=[endReview(a,d),cageStudy(j,d),hookStudy(t),matStudy(g)];
 const pages=framePages(content,C39);
 assert.equal(pages.length,4);
 const body=pages.join('');
 assert.doesNotMatch(body,/NaN|undefined|Infinity|file:\/\//);
 for(const txt of ['미채택','4,800행','1.4265','0.0931','61.5±4','7,200점','308','211.38','41.50','80쌍'])assert.ok(body.includes(txt),txt);
 const report={ok:true,template:DANB_TEMPLATE,title:'시공오차와 횡구속 · 추가 검산 / C39 단비 부록',pages,
  sourceHash:C39,reviewHash:reference39.digest,contentHash:hash(body),adopted:false,
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0,
  designTransferAllowed:false,fabricationApproved:false,groundVerified:false};
 if(out)exportField39(out,model,report,t,g,a,j);
 return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [book,actions,mode,out,...rest]=process.argv.slice(2);
 assert.ok(book&&actions&&!rest.length&&(mode==='--ledger'?out:out===undefined&&(!mode||mode==='--check')),'BOOK_DIRECTORY ACTIONS_RAW_JSON [--check | --ledger NEW_DIRECTORY]');
 const {pages,...summary}=field39(book,actions,out);
 if(mode==='--check'){
  const pdf=readFileSync(new URL('../../reports/rc39/rc39-field.pdf',import.meta.url));
  assert.ok(pdf.length<1024**2&&pdf.toString('ascii',0,5)==='%PDF-');
  assert.equal(hash(pdf),'72e4a73877706ec53d4f4ff0c1a4d0669d0caf92b66109fcc20ce050ca2dfd21');
  assert.equal(summary.contentHash,'e7be40136822f2d43f8de953358ce18d21bb1475d45d1d66f01ccab3245d5310');
 }
 console.log(JSON.stringify({...summary,pages:pages.length}));
}
