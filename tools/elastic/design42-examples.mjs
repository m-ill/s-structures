import assert from 'node:assert/strict';
import {designExample} from '../../src/ui/design/examples.js';
import {detail,memberTable} from '../../src/ui/design/views.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {runDesign,verifyDesign} from '../../src/design/engine/index.js';
import {appendTable,table} from '../../src/report/danb/reportKit.js';
import {designReport} from '../../src/report/danb/designReport.js';
import {designInput} from '../../src/design/engine/input.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {createLayout} from '../../src/design/engine/layout.js';
import {sweepColumns} from '../../src/design/engine/columnSweep.js';
import {solve,frameBinding} from '../../src/design/engine/state.js';
import {objective} from '../../src/design/engine/score.js';

// Preserve the sign and printed precision for dense DANB columns, also on continuation sheets.
{
 const pages=[],head=['부재','εt 최소','한계'];
 const row=['C-01','-0.00037746','143352.15348'];
 appendTable(pages,1,'강도','',head,[row,row],'',1,1,[20,40,40]);
 assert.equal(pages.length,2);
 for(const page of pages){
  assert(page.includes('<colgroup><col style="width:20%"><col style="width:40%"><col style="width:40%"></colgroup>'));
  for(const v of row)assert(page.includes('>'+v+'</td>'));
 }
 const narrow=[];
 const long=['column-123456789','1','2'];
 appendTable(narrow,1,'강도','',head,[long,long],'',1,2,[10,45,45]);
 assert.equal(narrow.length,2);
 assert(!table(head,[row]).includes('<colgroup>'));
 for(const invalid of [[10,90],[1,1,1],[0,50,50],[20,40,'40'],[20,40,40.5],[20,,80],'css']){
  assert.throws(()=>table(head,[row],true,invalid),/REPORT_COLUMN_WIDTHS_INVALID/);
 }
}
const examples={
 column:['기둥 주근 수와 철근량','최소 인장변형률 적용 범위','주근 횡지지 추가 확인'],
 deep:['깊은 보 전단과 집중하중 구역','스트럿·타이와 절점','타이 정착과 재하 조건'],
 torsion:['강관 비틀림강도','강관 동시작용','H형강 비틀림과 뒴','비틀림 복합응력','강재 사용조합 안정 검토']
};
for(const [key,titles] of Object.entries(examples)){
 const q=designExample(key),r=runDesign(q);
 verifyDesign(JSON.parse(JSON.stringify(r)),q);
 const report=designReport(r),html=report.pages.join('');
 const ui=r.after.rows.map((_,i)=>detail(r,i)).join('');
 assert(report.pages.length>=5);assert.equal(report.designTransferAllowed,false);
 const sheets=[...html.matchAll(/<table[^>]*><colgroup>(.*?)<\/colgroup><thead><tr>(.*?)<\/tr>/g)];
 assert(sheets.some(([,cols,head])=>head.includes('<th>한계</th>')&&cols.split('width:13%').length>=3));
 if(key==='column')assert(sheets.some(([,cols,head])=>head.includes('<th>εt 최소</th>')&&cols.includes('width:13%')));
 for(const t of titles){assert(html.includes(t),t);assert(ui.includes(t),t);}
 assert(!/undefined|\bNaN\b|\bInfinity\b/.test(html+ui));
 if(key==='torsion'){
  assert.equal(r.status,'NOT_CHECKED');
  const h=r.after.rows.find(x=>x.id==='H');
  assert(h.checks.some(c=>c.id==='steel-torsion-buckling'&&c.status==='NOT_CHECKED'));
  assert.equal(alternativeBook(q,r).limit,'UNRESOLVED_CHECKS');
  const closed=r.after.rows.filter(x=>x.id!=='H');
  assert(closed.every(x=>x.status==='OK'&&x.checks.some(c=>c.id==='steel-torsion-strength'&&c.ratio>0)));
 }else{
  assert.equal(r.status,'OK');assert.equal(r.after.summary.ng,0);
  const {book}=alternativeBook(q,r);assert(book);
  const reopened=runDesign(importRequest(JSON.parse(JSON.stringify(book))));
  assert.equal(reopened.status,'OK');
  if(key==='deep')assert.deepEqual(reopened.after.rows[0].spec.deepBeam,r.after.rows[0].spec.deepBeam);
  else{
   assert.notEqual(r.after.rows[0].spec.top,r.before.rows[0].spec.top);
   assert.notEqual(r.after.rows[0].spec.b,r.before.rows[0].spec.b);
   assert(memberTable({},r,'','LATERAL').includes('data-row="0"'));
  }
 }
}

// Isolate the coordinate pass after a hypothetical exhausted first pass.
// Each independent column violates the explicit catalog. A solution for
// the first group must remain available when the other one still fails.
{
 const q=designExample('column'),{model}=q;
 model.nodes.push(...model.nodes.map(x=>({...x,id:x.id+'2',x:3})));
 model.members.push({...model.members[0],id:'C2',n1:'A2',n2:'B2'});
 model.loads.push(...model.loads.map(d=>({...d,id:d.id+'2',node:'B2'})));
 q.settings.grouping='member';
 q.catalog.column={b:[300],h:[300],top:[2],side:[0],diameter:[19],tie:[10],cover:[45],spacing:[150]};
 const input=designInput(q),base=analyzeFrame(model,[],input.analysis);
 const {specs,groups}=createLayout(model,base,input);
 const env={...input,base,model,groups,context:{},price:objective(q.settings),binding:frameBinding(base),solves:1};
 const initial=solve(env,specs,base);
 assert.equal(initial.snapshot.summary.ng,2);
 const pass=sweepColumns(env,initial,{current:initial,history:[],stop:'ITERATION_LIMIT'},()=>{});
 assert.equal(pass.columnReview.changed,2);
 assert(pass.columnReview.items[0].partialStep);
 assert.equal(pass.current.snapshot.summary.ng,0);
 assert.equal(pass.current.snapshot.summary.unchecked,0);
 assert.equal(env.solves,3);
}
console.log('Three application examples, DANB evidence, proposal replay, and multi-group repair passed.');
