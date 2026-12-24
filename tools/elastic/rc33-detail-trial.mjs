import {DANB_TEMPLATE,framePages,cover,header,note,keyValues,table,standaloneReport} from '../../src/report/danb/reportKit.js';
import {detailGeometry,adverseChange} from './rc33-detail-summary.mjs';
// Optional sensitivity study, separate from accepted RC31/RC33 examples.
// Usage: node tools/elastic/rc33-detail-trial.mjs BASE_RUN NEW_DIRECTORY [WORKERS]
import {Worker} from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {validateModel} from '../../src/core/model.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash,solveRc31Combo} from '../../src/design/rc31/analysis.js';
import {reviewFrame,rowKey,verifyRows,summarizeRows} from '../../src/design/rc31/review.js';
import {auditResultants,finishRc31,rc31Csv} from '../../src/design/rc31/workflow.js';
import {withShortFrameAnalysis} from '../../src/design/rc/shortFrameProof.js';
import {auditDirectReferences} from '../../src/design/rc31/linearActions.js';
import {validateFirstOrder} from '../../src/design/rc31/linearWorkflow.js';

const [source,out,n='1',...rest]=process.argv.slice(2),count=Number(n);
if(!source||!out||rest.length||!Number.isInteger(count)||count<1||count>8)throw Error('Expect BASE_RUN NEW_DIRECTORY [WORKERS=1..8]');
const read=file=>JSON.parse(fs.readFileSync(path.join(source,file)));
const input=read('review.json'),original=finishRc31(input.before,input.trial);
assert.equal(original.selected,'trial');
assert.equal(original.disposition,'NG');
const reference=validateFirstOrder(original,read('first-order.json'));
const base=createRc31Model(original.proposed);
assert.equal(frameHash(base),original.trial.sourceHash);
assert.equal(frameHash(extractProductModel(read('selected-book.json'))),frameHash(base));
const detail={footingWidth:3.2,divisions:{BX:74,BY:55}};
const model=createRc31Model({...original.proposed,footingWidth:detail.footingWidth});
const nodes=new Map(model.nodes.map(p=>[p.id,p]));
let changed=0;
for(const d of model.designDetails.reinforcement){
 const k=d.memberId.slice(0,2);
 if(!(k in detail.divisions))continue;
 const member=model.members.find(m=>m.id===d.memberId);
 const a=nodes.get(member.n1),b=nodes.get(member.n2),length=Math.hypot(b.x-a.x,b.y-a.y);
 const pitch=length/detail.divisions[k];
 assert.ok(pitch<d.stirrups.spacing&&pitch/2>.025+d.stirrups.diameter/2);
 d.stirrups.spacing=pitch;
 d.tieFirstStart=pitch/2;
 d.tieFirstEnd=pitch/2;
 d.sourceNote='후프·기초 너비의 영향 비교용 시험안. 제작·설계 승인 불가.';
 changed++;
}
assert.equal(changed,21);
const valid=validateModel(model);
assert.ok(valid.ok,JSON.stringify(valid.errors));
const sourceHash=frameHash(model);
assert.notEqual(sourceHash,frameHash(base));
const book=createProductBook(model,{fixtureVersion:'rc33-detail-study-v1',title:'3층 RC 추가 상세 시험안 · 미채택'});
assert.equal(frameHash(extractProductModel(JSON.stringify(book))),sourceHash);
fs.mkdirSync(out);
const write=(f,x)=>fs.writeFileSync(path.join(out,f),typeof x==='string'?x:JSON.stringify(x),{flag:'wx'});
write('test-book.json',book);
const queue=model.loadCombinations.map(c=>c.id),sets={},workers=new Set();
function worker(id){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('../rc31.mjs',import.meta.url),{workerData:{model,id}});
  workers.add(w);
  w.once('message',resolve);w.once('error',reject);
  w.once('exit',code=>{workers.delete(w);reject(Error('RC33_WORKER_EXIT '+code+' '+id));});
 });
}
const onProgress=msg=>console.error(JSON.stringify(msg));
async function consume(){
 while(queue.length){
  const id=queue.shift();
  sets[id]=await(count===1?solveRc31Combo(model,id):worker(id));
  assert.equal(sourceHash,frameHash(model));onProgress({id,done:Object.keys(sets).length});
 }
}
try{await Promise.all(Array.from({length:count},consume));}finally{await Promise.all([...workers].map(w=>w.terminate()));}
const ordered=Object.fromEntries(model.loadCombinations.map(c=>[c.id,sets[c.id]]));
const direct=await reviewFrame(model,ordered,{onProgress});
write('direct.json',direct);
write('direct.csv',rc31Csv(direct));
const linear=await withShortFrameAnalysis(model,{pass:'detail',profileHash:direct.responses[0].profileHash,onProgress},
 byCombo=>reviewFrame(model,byCombo,{onProgress}));
linear.referenceAudit=auditDirectReferences(direct,linear);
write('linear.json',linear);
write('linear.csv',rc31Csv(linear));
function compare(previous,next){
 assert.equal(next.sourceHash,sourceHash);
 assert.equal(next.designTransferAllowed,false);
 assert.equal(next.globalMethodQualified,false);
 assert.deepEqual(next.coverage,verifyRows(model,next.rows));
 assert.deepEqual(next.summary,summarizeRows(next.rows));
 const rows=new Map(previous.rows.map(r=>[rowKey(r),r])),changes=[],adverseChanges=[];
 for(const r of next.rows){
  const id=rowKey(r),p=rows.get(id);assert.ok(p&&rows.delete(id));
  if(p.status!==r.status||p.incomplete!==r.incomplete||p.review!==r.review||p.codeStatus!==r.codeStatus){
   const facts=r=>({status:r.status,code:r.codeStatus,incomplete:r.incomplete,review:r.review});
   changes.push({id,before:facts(p),after:facts(r),reason:r.reason});
   if(adverseChange(p,r))adverseChanges.push(id);
  }
 }
 assert.equal(rows.size,0);
 const governing=run=>run.footingReview.rows.map(r=>{
  assert.ok(r.contact.ok&&r.contact.contact==='full','Pressure comparison needs full contact');
  return {id:r.comboId+'/'+r.entityId,qmin:r.contact.qmin,qmax:r.contact.qmax};
 });
 const pressure=governing(next);assert.ok(pressure.length===126&&pressure.every(r=>Number.isFinite(r.qmin)&&Number.isFinite(r.qmax)));
 const minQ=r=>Math.min(...r.map(p=>p.qmin)),maxQ=r=>Math.max(...r.map(p=>p.qmax));
 return {counts:next.summary.counts,changes,adverseChanges,coverage:next.coverage,
  ngByCheck:next.summary.ngByCheck,incomplete:next.summary.incomplete,externalGround:next.summary.independentGround,
  equilibrium:auditResultants(model,next).maxImbalanceKN,
  minimumPressureKPa:[minQ(governing(previous)),minQ(pressure)],maximumPressureKPa:[maxQ(governing(previous)),maxQ(pressure)],
  governingMin:pressure.filter(p=>Math.abs(p.qmin-minQ(pressure))<1e-8).map(p=>p.id)};
}
const result={version:'rc33-detail-study-v1',detail,sourceHash,baselineHash:original.trial.sourceHash,
 scope:'Changed projection and spacing trial only. No fabrication, soil, bearing, collector, interaction or construction approval.',
 geometry:{before:detailGeometry(base),trial:detailGeometry(model)},
 contactComparison:'full-contact-only',direct:compare(original.trial,direct),linear:compare(reference.trial,linear),
 selected:false,disposition:direct.summary.counts.NG||linear.summary.counts.NG?'NG':'REVIEW_REQUIRED',designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED'};
assert.equal(sourceHash,frameHash(model));
write('result.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify([result.direct.counts,result.linear.counts,result.direct.adverseChanges.length,result.linear.adverseChanges.length]));

// A separate sheet for the freshly evaluated trial. Never issued from an
// imported trial JSON and never substituted for the pilot's original report.
function buildTrialReport(){
 const title='보 양단과 독립기초 추가 시험안';
 const format=(v,n=3)=>Number.isFinite(v)?v.toFixed(n):'—';
 const mm=v=>format(v*1000);
 const stages=[['보완',base,result.geometry.before],['시험',model,result.geometry.trial]];
 const pressure=(name,r)=>{
  const p=r.footingReview.rows;
  const service=p.filter(a=>a.purpose==='service');
  assert.equal(service.length,18);
  const v=p.reduce((a,b)=>a.contact.qmin<=b.contact.qmin?a:b);
  return [name,format(v.contact.qmin,4),v.comboId,v.entityId.split(':')[1],
   format(Math.max(...service.map(a=>a.contact.qmax)),3),r.summary.counts.NG,r.summary.incomplete];
 };
 const head=['방식','전체 최소','대표 조합','절점','사용 최대','NG','미완료'];
 const pages=[];
 pages.push(cover({title,badge:'미채택 · 설계 이관 차단',project:'3층 RC 복원 예제',key:'검토 범위',value:'21조합 / 별도 시험',
  big:[['2차 해석 NG',result.direct.counts.NG,'건','시험안'],['1차 해석 NG',result.linear.counts.NG,'건','선별 검토']],
  sub:[['부재',39,'개'],['접합부',18,'곳'],['독립기초',6,'개'],['경로별 검토',direct.rows.length,'행']]})+
  header(1,'보완안과 시험안 비교','동일 하중 · 고정 지점')+
  keyValues([['보 후프 배치','양단을 반 간격으로 두고 1경간을 X '+detail.divisions.BX+'칸, Y '+detail.divisions.BY+'칸으로 재분할'],
   ['기초 한 변','6개 모두 '+base.designDetails.foundations[0].B*1000+' → '+detail.footingWidth*1000+' mm · 두께 고정'],
   ['분석 대상','직접 2차 21조합과 별도 1차 21조합 + 하중 분리 11건 · 조합마다 810행'],
   ['보완안 입력',result.baselineHash],['시험안 입력',result.sourceHash]])+
  header(null,'수치 검토 결과','접지압 kPa')+
  table(head,[pressure('보완 2차',original.trial),pressure('시험 2차',direct),
   pressure('보완 1차',reference.trial),pressure('시험 1차',linear)])+
  note('전체 최소는 강도·사용 조합의 전면 접촉 가정에서 가장 작은 모서리 압력입니다. 동률은 대표 절점 하나를 표시합니다. 사용 최대는 사용 조합만 비교합니다.')+
  table(['시험안','상태 변화','악화 표지','하중 불평형 kN','지반 확인'],[['2차',result.direct],['1차',result.linear]].map(([k,v])=>
   [k,v.changes.length,v.adverseChanges.length,v.equilibrium,v.externalGround]))+
  note('상태 변화는 수치 판정, 미완료 여부, 방법 확인 표시와 조항 적용 상태를 대조합니다. 검토비 증감과 별개입니다. 세부 판정은 direct.csv 및 linear.csv에서 확인합니다.')+
  note('시험안은 자동 채택하지 않습니다. 지반은 가정값이며 수집재·정착·시공 간섭·크로스타이 인정과 2차 모멘트 초과를 별도로 확인해야 합니다.',true));
 const ranges=[];
 for(const [stage,m,g] of stages)for(const axis of ['BX','BY']){
  const ds=m.designDetails.reinforcement.filter(d=>d.memberId.startsWith(axis));
  const faces=g.members.filter(r=>r.member.startsWith(axis));
  assert.equal(faces.length,ds.length*2);
  assert.ok(ds.every(d=>d.stirrups.spacing===ds[0].stirrups.spacing));
  const edge=d=>Math.min(d.tieFirstStart,d.tieFirstEnd)-d.stirrups.diameter/2-
   Math.max(...d.crossTiePlaneOffsets.map(x=>Math.abs(Number(x))));
  ranges.push([stage+' '+axis,ds.length,mm(ds[0].stirrups.spacing),mm(Math.max(...faces.map(r=>r.first))),
   mm(Math.min(...faces.map(r=>Math.min(r.hoop,r.crossTie)))),mm(Math.min(...ds.map(edge))),
   faces.filter(r=>r.projectionCrosses).length]);
 }
 const stationRows=[];
 for(const d of model.designDetails.reinforcement.filter(r=>r.memberId.startsWith('B'))){
  const faces=result.geometry.trial.members.filter(f=>f.member===d.memberId);
  assert.equal(faces.length,2);
  stationRows.push([d.memberId,detail.divisions[d.memberId.slice(0,2)],mm(d.stirrups.spacing),
   ...faces.map(p=>mm(p.first)),...faces.map(p=>mm(Math.min(p.hoop,p.crossTie)))]);
 }
 pages.push(header(2,'보 양단 지점면과 횡보강근의 위치','mm')+
  table(['구분','부재','피치','첫 중심 최대','지점면 최소','끝단 최소','교차 단부'],ranges)+
  note('하부 정사각 기둥에 직교한 보에서 지점면과 각 후프·크로스타이 몸통 중심의 절대거리에서 반지름을 뺍니다. 음수는 투영 단면이 면을 가로지른다는 뜻입니다. 기둥 안팎, 갈고리, 다른 철근과의 3차원 간섭은 판정하지 않습니다.')+
  header(null,'시험안 위치표','21개 보 · 42개 단부')+
  table(['부재','분할 수','간격','첫 중심 i','첫 중심 j','최소 투영 i','최소 투영 j'],stationRows)+
  note('첫 중심은 지점면에서 경간 안쪽 첫 후프 중심까지의 거리입니다. 끝단 최소는 전체 중심선 길이의 끝과 크로스타이 오프셋까지 고려한 보수적 축방향 남는 거리입니다. 피복·제작 공차는 별도 확인합니다.',true));
 const pairs=result.geometry.trial.pairs;
 const old=new Map(result.geometry.before.pairs.map(v=>[v.id+'|'+v.peerId,v]));
 const min=next=>next.footingReview.rows.reduce((a,b)=>a.contact.qmin<=b.contact.qmin?a:b);
 const footprint=next=>next.footingReview.footings[0].B;
 pages.push(header(3,'독립기초 평면 순거리와 모서리 접지압','15쌍 · mm')+
  table(['기초 A','기초 B','보완안','시험안','입력 하한','추가 여유','수치 판정'],pairs.map(v=>
   [v.id,v.peerId,mm(old.get(v.id+'|'+v.peerId).clearance),mm(v.clearance),mm(v.required),mm(v.clearance-v.required),v.status]))+
  note('기초 외곽을 전역 좌표에 평행한 사각형으로 투영해 거리를 구합니다. 경계값은 입력 십진수로 비교합니다. 굴착·시공 오차와 현장 적합성은 반영하지 않았습니다.')+
  header(null,'시험안 최소 접지압','전면 압축 가정')+
  table(['해석','지배 조합','한 변 m','평균 kPa','최소 kPa','최대 kPa'],[['직접 2차',direct],['별도 1차',linear]].map(([k,run])=>{
   const r=min(run);
   return [k,r.comboId,footprint(run),format(r.contact.q0),format(r.contact.qmin),format(r.contact.qmax)];
  }))+
  note('각 해석의 최소 모서리 접지압이 발생한 조합·기초에서 평균과 최대 접지압을 함께 읽습니다. 압축합력 위치와 개별 조합에서의 완전 접촉은 규정상 전도 안전율을 보장하지 않습니다.',true)+
  note('3층 복원 예제의 비교용 수치입니다. 지반자료는 가정값이며 내력·침하·기초 간 상호작용과 실제 시공 적합성은 확인되지 않았습니다.'));
 return {ok:true,title,template:DANB_TEMPLATE,pages:framePages(pages,sourceHash),designTransferAllowed:false};
}
const sheet=buildTrialReport();
write('danb.html',await standaloneReport(sheet));
write('summary.json',JSON.stringify({report:{template:sheet.template,pages:sheet.pages.length},sourceHash,
 selected:false,disposition:result.disposition,designTransferAllowed:false},null,2)+'\n');
