// node tools/elastic/rc31-schedules.mjs <RC31 run folder> <new schedule folder>
// Read-only review schedules, not fabrication or shop drawings.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {verifyRows,summarizeRows,rowKey} from '../../src/design/rc31/review.js';
import {compareReanalysis,proposeCorrections,RC31_REQUEST,RC31_VERSION} from '../../src/design/rc31/workflow.js';
import {footingBarLayout} from '../../src/design/foundation/footingBarLayout.js';
import {rebarCatalogProduct} from '../../src/materials/rebarProductCatalog.js';

const [input,out,...extra]=process.argv.slice(2);
assert.ok(input&&out&&!extra.length,'Expected a run folder and a new output folder');
const read=name=>fs.readFileSync(path.join(input,name),'utf8');
const packet=JSON.parse(read('review.json'));
assert.equal(packet.version,RC31_VERSION);
assert.deepEqual(packet.request,RC31_REQUEST);
assert.equal(packet.designTransferAllowed,false);
assert.equal(packet.selected,'trial','requires an accepted trial');
assert.deepEqual(packet.changes,proposeCorrections(packet.before.rows));
assert.deepEqual(packet.comparison,compareReanalysis(packet.before,packet.trial,packet.changes));
assert.equal(packet.comparison.accepted,true);

function source(name,run){
 const model=extractProductModel(read(name+'-book.json'));
 assert.equal(frameHash(model),run.sourceHash);
 assert.deepEqual(verifyRows(model,run.rows),run.coverage);
 assert.deepEqual(summarizeRows(run.rows),run.summary);
 return model;
}
const before=source('before',packet.before),model=source('selected',packet.trial);
const changes=new Set(packet.comparison.resolved);
const rows=packet.trial.rows,details=model.designDetails;
const mm=v=>{assert.ok(Number.isFinite(v));return Number((1000*v).toFixed(5));};
const sqmm=v=>{assert.ok(Number.isFinite(v));return Number((1e6*v).toFixed(3));};
const lookup=(list,predicate)=>{
 const a=list.filter(predicate);assert.equal(a.length,1);return a[0];
};
const one=(type,id)=>lookup(details[type],v=>v.memberId===id);
const unique=values=>[...new Set(values)];
const group=list=>Object.entries(list.reduce((acc,v)=>{acc[v]=(acc[v]??0)+1;return acc;},Object.create(null)))
 .map(([name,n])=>n+'-'+name).join(' / ');
const review=id=>{
 const own=rows.filter(r=>r.entityId===id);
 assert.equal(unique(own.map(r=>r.comboId)).length,21);
 return [own.filter(r=>changes.has(rowKey(r))).length,own.filter(r=>r.status==='NG').length,
  own.filter(r=>r.incomplete).length,own.filter(r=>r.review).length,'설계 이관 차단'];
};
const limits=['해소 NG','잔여 NG','미검토','방법 확인(중복 가능)','설계 상태'];
const hoop=bar=>{
 const match=[10,13,16].map(diameter=>rebarCatalogProduct({diameter})).find(x=>Math.abs(x.diameterMm-1000*bar.diameter)<1e-7);
 assert.ok(match,'hoop diameter');
 return [match.designation,bar.legs,mm(bar.spacing)];
};
const members=[],positions=[],joints=[],footings=[],grid=[],pending=[],methods=[];
for(const m of model.members){
 const section=lookup(model.sections,s=>s.id+'@'+s.version===m.secId);
 assert.equal(section.dimensionUnit,'mm');
 const old=lookup(before.designDetails.reinforcement,v=>v.memberId===m.id),rebar=one('reinforcement',m.id);
 const names=rec=>group(rec.bars.map(x=>x.designation));
 const area=rec=>sqmm(rec.bars.reduce((s,b)=>s+b.nominalArea,0));
 assert.equal(rebar.start,0);assert.equal(rebar.end,1);
 const groups=new Map();
 for(const layer of rebar.barLayerGroups??[]){
  const [face,index]=layer.split(':');
  for(const key of index.split('/')){assert.ok(!groups.has(+key));groups.set(+key,face);}
 }
 assert.equal(old.bars.length,rebar.bars.length);
 if(rebar.barLayerGroups)assert.equal(groups.size,rebar.bars.length);
 for(const [i,bar] of rebar.bars.entries()){
  const layer=groups.get(i+1)??'column';
  assert.ok(groups.has(i+1)||m.id.startsWith('C'));
  positions.push([m.id,i+1,layer,old.bars[i].designation,bar.designation,rebar.barProductGrade,
   mm(bar.diameter),sqmm(bar.nominalArea),mm(bar.y),mm(bar.z)]);
 }
 members.push([m.id,m.n1,m.n2,section.params.B,section.params.H,mm(rebar.cover),rebar.barProductGrade,
  names(old),names(rebar),area(old),area(rebar),rebar.stirrupProductGrade,...hoop(rebar.stirrups),
  mm(rebar.tieFirstStart),mm(rebar.tieFirstEnd),rebar.tieClosure,mm(rebar.tieHookTail),
  rebar.crossTieBarPairs.join(' / '),rebar.crossTiePlaneOffsets.map(v=>mm(+v)).join(' / '),
  rebar.startFabricationShape,rebar.endFabricationShape,mm(rebar.startExtension-rebar.endSetbackStart),
  mm(rebar.endExtension-rebar.endSetbackEnd),...review(m.id)]);
}
for(const j of details.connections){
 const id='joint:'+j.nodeId;
 const peak=check=>{
  const measured=rows.filter(r=>r.entityId===id&&r.checkId==='joint-'+check&&Number.isFinite(r.ratio));
  assert.ok(measured.length,check);
  const value=Math.max(...measured.map(r=>r.ratio));
  return [value,measured.filter(x=>x.ratio===value).map(x=>x.comboId).join(' ')];
 };
 joints.push([j.nodeId,j.columnMemberId,j.memberIds.join(' '),mm(j.jointWidth),mm(j.jointDepth),
  mm(j.jointPanelHeight),mm(j.jointCover),j.barProductGrade,...hoop(j.reinforcement),
  mm(j.jointFirstStart),mm(j.jointFirstEnd),j.jointTieClosure,mm(j.jointHookTail),
  j.jointCrossTieBarPairs.join(' / '),mm(j.jointMinimumClearance),j.jointAnchorageMode,
  ...peak('shear'),...peak('member-strength-ratio'),...peak('anchorage'),...review(id)]);
}
for(const f of details.foundations){
 const old=lookup(before.designDetails.foundations,v=>v.id===f.id);
 const entries=[];
 for(const face of ['bottom','top'])for(const axis of ['B','L']){
  const layer=face+axis,bar=f.reinforcement[layer],prev=old.reinforcement[layer];
  const layout=footingBarLayout(f,face,axis),initial=footingBarLayout(old,face,axis);
  assert.equal(layout.status,'OK');assert.equal(initial.status,'OK');
  assert.equal(layout.count,layout.positions.length);
  entries.push(prev.designation,mm(prev.spacing),initial.count,bar.designation,mm(bar.spacing),layout.count,
   sqmm(layout.area),mm(layout.minimumSpacing),mm(layout.maximumSpacing));
  for(const [i,pos] of layout.positions.entries())grid.push([f.id,face,axis,i+1,bar.designation,mm(pos),mm(layout.bodyLength)]);
 }
 footings.push([f.id,f.nodeId,f.columnMemberId,mm(f.B),mm(f.L),mm(f.thickness),mm(f.cover),
  mm(f.columnEmbedmentLength),mm(f.columnDevelopmentAbove),f.barProductGrade,...entries,...review('foundation:'+f.nodeId)]);
}
const byKey=new Map(rows.map(r=>[rowKey(r),r]));
for(const r of rows){
 if(r.incomplete){
  const codes=r.missing??[r.checkId];
  for(const id of codes){
   const base=byKey.get(rowKey({...r,checkId:id}));assert.ok(base,id);
   pending.push([r.entityId,r.comboId,r.checkId,r.reason,id,base.status,base.ratio,base.codeStatus,base.review,base.reason]);
  }
 }
 if(r.review)methods.push([r.entityId,r.comboId,r.checkId,r.status,r.ratio,r.reason,r.codeStatus,r.incomplete]);
}
assert.equal(methods.length,packet.trial.summary.methodReview);
assert.equal(new Set(pending.map(r=>JSON.stringify(r.slice(0,3)))).size,packet.trial.summary.incomplete);
assert.deepEqual([members.length,joints.length,footings.length],[39,18,6]);

const csv=(header,data)=>{
 const cell=v=>{
  assert.ok(v!==undefined,'missing data cell');
  if(typeof v==='number')assert.ok(Number.isFinite(v));
  const text=String(v??'');
  const safe=typeof v==='string'&&/^\s*[=+@-]/.test(text)?"'"+text:text;
  return '"'+safe.replaceAll('"','""')+'"';
 };
 return '\uFEFF'+[header,...data].map(row=>{
  assert.equal(row.length,header.length);return row.map(cell).join(',');
 }).join('\r\n')+'\r\n';
};
const files=new Map();
function table(key,cols,data){
 files.set(key+'.csv',{bytes:csv(cols,data),rows:data.length});
}
const hoopColumns=['횡근 강종','횡근','다리 수','간격 mm','첫 간격 시작 mm','첫 간격 끝 mm','폐쇄 방식','갈고리 꼬리 mm','보조띠철근 번호쌍'];
table('members',['부재','시작','끝','폭 mm','높이 mm','피복 mm','주근 강종','초기 종근','보완 종근','초기 합계 mm²','보완 합계 mm²',
 ...hoopColumns,'보조띠철근 오프셋 mm','시작 형상','끝 형상','시작 순연장 mm','끝 순연장 mm',...limits],members);
table('bars',['부재','번호','배근 위치','초기 규격','보완 규격','강종','지름 mm','공칭면적 mm²','국부 y mm','국부 z mm'],positions);
table('joints',['절점','기둥','연결 부재','폭 mm','깊이 mm','패널 높이 mm','피복 mm',...hoopColumns,
 '요구 순이격 mm','정착 방식','최대 전단비','전단 조합','최대 내력비','내력 조합','최대 정착비','정착 조합',...limits],joints);
const grids=['하부 B','하부 L','상부 B','상부 L'].flatMap(layer=>
 ['초기 규격','초기 간격 mm','초기 개수','보완 규격','보완 간격 mm','보완 개수','공칭 합계 mm²','최소 중심간격 mm','최대 중심간격 mm'].map(k=>layer+' '+k));
table('footings',['기초','절점','기둥','B mm','L mm','두께 mm','피복 mm','기둥근 매입 mm','기둥근 접합면 위 정착 확보길이 mm','강종',...grids,...limits],footings);
table('footing-bars',['기초','상하','방향','번호','규격','직교방향 시작단에서 거리 mm','몸통 길이 mm'],grid);
table('pending-links',['대상','조합','미검토행','사유','연결 항목','수치 판정','검토비','기준 적용','방법 검토','항목 사유'],pending);
table('method-review',['대상','조합','항목','판정','검토비','사유','기준 적용','미검토와 중복'],methods);
const info={version:RC31_VERSION,model:packet.trial.sourceHash,designTransferAllowed:false,
 note:'선택안 검토용. 제작·시공 자료로 사용할 수 없음. 단면 좌표는 부재 국부축 기준이며 간격은 중심 간격임.',
 rows:Object.fromEntries([...files].map(([key,v])=>[key,v.rows]))};
fs.mkdirSync(out);
for(const [key,item] of files)fs.writeFileSync(path.join(out,key),item.bytes,{flag:'wx'});
fs.writeFileSync(path.join(out,'scope.json'),JSON.stringify(info,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(info));
