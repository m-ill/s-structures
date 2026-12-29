// Review-only schedules and blank observations. Values are in mm unless
// labelled otherwise. Never generate a cutting list or change a project.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {C39} from '../../src/design/rc39/model.js';
import {beamSchedule39} from '../../src/design/rc39/anchor.js';

function observationRows(model,t,g){
 const tails=[],gaps=[],checks=[];
 const beams=model.members.filter(b=>b.id.startsWith('B'));
 assert.equal(beams.length,21);
 for(const b of beams){
  const axis=b.id[1],floor=Number(b.id[2]),key=axis+floor;
  const {n}=beamSchedule39(axis,900);
  for(let i=1;i<=n;i++)for(let c=1;c<=3;c++){
   const fixed=key==='X1'&&c!==2;
   const [lo,mid,hi]=fixed?t.ranges.old:t.ranges.retain;
   tails.push([b.id,b.n1,b.n2,i,c,fixed?'기존 유지':'보수안 검토',lo,mid,hi,'','','미확인']);
  }
 }
 const seen=new Set();
 for(const row of t.cases){
  const group=tails.filter(r=>r[0].slice(1,3)===row.key);
  assert.equal(group.length,row.sets*3);
  assert.equal(group.filter(r=>r[5]==='기존 유지').length,row.fixed);
 }
 assert.equal(tails.length,3186);
 const pt=g.conditional5.mm;
 assert.deepEqual(pt,[94,390,459.5,529,598.5,720]);
 // A line runs the length of the raft. Individual observations at
 // different piers share a pair ID and are not extra reinforcing bars.
 for(const axis of ['X','Y'])for(const layer of ['하부','상부']){
  const longitudinal=axis==='X',coord=longitudinal?'y':'x';
  const labels=longitudinal?[-3400,0,3400]:[-2300,2300];
  for(const [i,c] of labels.entries())for(const side of [-1,1])for(let k=0;k<4;k++){
   const id=[axis,layer,i+1,side===1?'P':'N',k+1].join('-');
   const marks=[c+side*pt[k],c+side*pt[k+1]],bound=k?[66.5,79.5]:[286,299];
   const nodes=model.designDetails.foundations.map(p=>model.nodes.find(n=>n.id===p.nodeId))
    .filter(n=>Math.abs(n[coord]*1000-(longitudinal?3400:2300)-c)<1e-6);
   assert.equal(nodes.length,longitudinal?2:3);
   assert(!seen.has(id));seen.add(id);
   gaps.push([id,axis,layer,coord.toUpperCase(),c,...marks,5,...bound,nodes.length,'미채택']);
   for(const n of nodes)checks.push([id,n.id,...marks,5,...bound,'','','','','미확인']);
  }
 }
 assert.deepEqual([gaps.length,checks.length],[80,192]);
 assert.equal(gaps.filter(r=>r[8]===286).length,20);
 return {tails,gaps,checks};
}

export function exportField39(out,model,packet,t,g,a,j){
 const files=new Map(),entries={};
 assert.equal(packet.sourceHash,C39);
 for(const o of [a,t,g,j,packet]){
  assert.equal(o.adopted,false);
  assert.equal(o.designTransferAllowed,false);
  assert.equal(o.sourceRowsReclassified,0);
 }
 const {tails,gaps,checks}=observationRows(model,t,g);
 function add(name,s,rows=null){
  const blob=Buffer.from(s);
  assert.ok(!files.has(name)&&/^[A-Za-z0-9.-]+$/.test(name));
  files.set(name,blob);
  entries[name]={bytes:blob.length,sha256:createHash('sha256').update(blob).digest('hex'),rows};
 }
 function csv(name,head,values){
  const cell=x=>{
   if(typeof x==='number'){assert.ok(Number.isFinite(x));return String(x);}
   if(x===null)return '';
   assert.ok(typeof x==='string'&&!/^[\s]*[=+@-]|[\r\n]/.test(x));
   return '"'+x.replaceAll('"','""')+'"';
  };
  const matrix=[head,...values];
  assert.ok(matrix.every(r=>r.length===head.length));
  add(name+'.csv','\ufeff'+matrix.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n',values.length);
 }
 csv('beam-tails',['보','시점','종점','시점부터 단 번호','아래부터 연결근 번호','구분','최소','비교 중심','최대','실측','불확도','상태'],tails);
 csv('mat-pairs',['검측쌍','철근 방향','층','좌표축','축선','안쪽','바깥쪽','위치오차 한도','최소 간격','최대 간격','측정 위치 수','판정'],gaps);
 csv('mat-positions',['검측쌍','기둥 하단','목표 안쪽','목표 바깥쪽','위치오차 한도','최소 간격','최대 간격',
  '실측 안쪽','실측 바깥쪽','실측 간격','불확도','상태'],checks);
 const ends=a.stories.flatMap(s=>s.ends.map(e=>[s.comboId,100*s.offset,+s.base,s.story,s.direction,s.route,s.Q,
  e.memberId,e.axis,e.end?'종점':'시점',e.m1,e.m2,+e.tiny,e.ratio,e.change,e.tiny?null:e.margin,
  e.bracedSlenderness,e.limit,e.estimatedSwaySlenderness,'보류']));
 assert.equal(ends.length,7200);
 csv('end-moments',['조합','편심 %','기본','층','방향','근거','Q','기둥','축','단부','1차 kNm','직접 2차 kNm','미소',
  '크기 비','차이 절댓값 비','5% 여유 kNm','구속가정 세장비','구속가정 한계','비구속 추정 세장비','판정'],ends);
 csv('column-pairs',['기둥','조합','편심 %','기본','1.4 추적','구간 수','X 근거','Y 근거','층 자료 구분','면제'],
  a.pairs.map(v=>[v.memberId,v.comboId,100*v.offset,+v.base,+v.over,v.zones,v.X,v.Y,v.evidence,'없음']));
 csv('jig-depth',['지그 내부 j','축력 경계 kN','공통 깊이 미입증','최소 입력 kN','판정'],
  j.depthCases.map(v=>[v.j,v.P,v.unproved,j.least,'감도 검토']));
 add('README.txt',`C39 합성 예제 · 단비 부록 검측표 및 민감도 원장
미채택 대안의 검토 기록이다. 제작·가공·시공·설계 전송은 금지한다. 각 대안을 합산하거나 동시 적용하지 않는다.
길이는 mm, 좌표와 간격의 오차는 계측 불확도를 포함한다. 표의 공란은 실측하지 않은 항목이다.
beam-tails는 보 시점부터의 단 번호와 단 안에서 아래부터 센 번호를 사용한다. 보수안에서 변경을 검토한 90도 자유단만 구분한다.
mat-pairs와 mat-positions는 9.70 × 11.90 m 전면기초를 가정하고 판 중심을 원점으로 한다. 안쪽·바깥쪽은 해당 축선에서 가까운 순서다.
동일한 검측쌍을 서로 다른 기둥에서 검사한다. 각 절대 위치 ±5와 해당 중심거리 범위를 동시에 확인한다. 전 길이 확인은 별도다.
end-moments 및 column-pairs의 기본·미소·추적은 1이면 해당한다. Q 미정과 미소 모멘트의 비는 비워 둔다.
BOTH는 Q와 단부, ENDS는 단부만, NO_EXCITATION은 횡이동 모멘트가 미소한 층·방향이다.
TINY는 같은 층·방향에 1·2차 미소점이 있는 경우, QUIET은 그 외 횡이동 성분이 미소한 경우다.
DELTA_ONLY는 그 외 Q가 없는 방향에 5% 초과 감소가 있는 경우, TWO_ROUTES는 나머지 양축 근거다.
jig-depth의 미입증 건수는 공통 유효깊이 하한에 대한 반례다. 전단강도 미달로 바꾸지 않는다.
원래 직접해석 기본 686쌍은 재분류하지 않았다. 시공, 지반, 구속, 부재 분류와 판정 범위는 확인되지 않았다.
`);
 const manifest={schema:'rc39-field-ledger-v1',source:C39,status:packet.status,contentHash:packet.contentHash,
  adopted:false,fabricationApproved:false,designTransferAllowed:false,sourceRowsReclassified:0,entries};
 mkdirSync(out);
 for(const [name,blob]of files)writeFileSync(join(out,name),blob,{flag:'wx'});
 writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
}
