// Static, synthetic report only. No browser, uploads, solver or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';

const read=f=>readFileSync(f);
const root='verification/evidence/rc35/';
const data=id=>JSON.parse(read(root+id+'.json'));
const sha=s=>createHash('sha256').update(s).digest('hex');
const eq=(a,b)=>assert.deepEqual(a,b);
const near=(x,y,t=1e-8)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<t,[x,y].join(' != '));
const {max,min,abs}=Math;
const page=read('reports/rc35/index.html').toString('utf8').replaceAll('\r\n','\n');
assert.ok(Buffer.byteLength(page)<1000000);
assert.ok(page.includes("default-src 'none'")&&page.includes("connect-src 'none'"));
assert.ok(page.includes('기술 검토 필요 · 설계 미반영')&&page.includes('지반 6곳 미확인'));
assert.doesNotMatch(page,/<iframe\b|<script\s|https?:\/\/|\bfetch\s*\(|\bXMLHttpRequest\b|innerHTML|\.eval\(|\bInfinity\b|\bNaN\b/i);
eq(Array.from(page.matchAll(/href="([^"]+)"/g),m=>m[1]),[
 '../../verification/evidence/rc35/r35-danb.pdf','../../src/ui/rc35/index.html',
 '../../docs/elastic/RC35.md','../rc34/index.html','../../index.html'
]);
const scripts=Array.from(page.matchAll(/<script>([\s\S]*?)<\/script>/g));
eq(scripts.length,1);
new Script(scripts[0][1]); // Parse the script without running document code.
const raw=scripts[0][1].split('const data=')[1].split(';\nconst db=')[0];
eq(sha(raw),'26a51327846a91d122154d65a34c1259f6b76a58405fa421e8b3f7b8225d1ce1');
const rows={};
for(const [id,s]of Object.entries(JSON.parse(raw))){
 assert.doesNotMatch(s,/[\r"<>]/);
 const [head,...items]=s.split('\n').map(line=>line.split(','));
 for(const r of items){
  eq(r.length,head.length);
  assert.ok(r.every(t=>!t||Number.isFinite(Number(t))||!/^[\s=+@-]/.test(t)));
 }
 rows[id]=items.map(r=>r.map(v=>v===''?null:Number.isFinite(Number(v))?Number(v):v));
}
eq(Object.values(rows).map(a=>a.length),[58,692,1166,6,108,216,32,36,1224]);
const {ends,old,comp,ties,panel,levels,base,service,press}=rows;
const origins=data('sample-detail'),trial=data('sample-R35'),five=data('five-R35');
assert.ok(page.includes(origins.sourceHash)&&page.includes(trial.sourceHash));
const unique=(items,keys)=>{const set=new Set(items.map(r=>keys.map(i=>r[i]).join('|')));eq(set.size,items.length);return set;};
const sum=(a,i)=>a.reduce((n,row)=>n+row[i],0);
const highest=(a,i)=>max(...a.map(r=>r[i]));
// Keep the human-readable claims bound to the full interval audit as well.
{
 const cross=data('section-checks'),parts=[cross.detail,cross.R35];
 const columns=parts.map(v=>v.columns),beams=parts.map(v=>v.beams);
 eq(beams.map(v=>v.sourceHash),[origins.sourceHash,trial.sourceHash]);
 const c=sum(columns,'checked'),b=sum(beams,'tested'),fmt=n=>n.toLocaleString('en-US');
 eq(sum(beams,'multiple'),0);
 for(const label of [
  `기둥 ${fmt(c)}회와 보 ${fmt(b)}회`,
  `구간 내 ${fmt(c+b)}회 평가`,
  `맞지 않았던 ${fmt(sum(columns,'changed'))}건`,
  `초기 방향이 맞은 ${fmt(sum(columns,'lower'))}건`,
  '미검토 항목과 설계 승인 여부는 그대로입니다.'
 ])assert.ok(page.includes(label),label);
}
unique(ends,[1,2,3,6,7]);
for(const r of ends){
 eq([r[9],r[10],r[24]],[0,'산정 불가','검토 필요']);
 near(r[12],r[17]+r[18]);near(r[14],r[17]+r[19]*r[18]);
 for(const i of [13,14])near(r[i+2],abs(r[i])-1.05*abs(r[12]));
 eq(r[15]>0,r[0]==='직접 2차');eq(r[16]>0,r[0]==='주 확대');
 eq((r[15]>0)!==(r[16]>0),true);
}
for(const [method,k]of [['직접 2차','direct'],['주 확대','deltaS']]){
 const hit=ends.filter(r=>r[0]===method);
 eq(hit.length,five.ends.over[k]);
 eq(sha(JSON.stringify([...unique(hit,[1,2,3,6,7])].sort())),five.ids[k]);
}
const affected=unique(old,[0,1]);unique(comp,[0,1,2]);
eq([affected.size,sum(old,3),sum(old,4)],[origins.direct.memberCases,origins.direct.zones,origins.direct.tests]);
for(const [i,key]of [[14,'section'],[15,'shearY'],[16,'shearZ'],[17,'torsion']])
 near(highest(old,i),origins.direct.sampled[key].value);
for(const r of old){
 eq(r.slice(-3),['전 구간 포함','표본 한도 내','원 판정 유지']);
 assert.ok(r[6]<=r[8]&&r[8]<=r[7]&&r[3]>=1&&r[4]>=9*r[3]);
 near(abs(r[10])-1.4*abs(r[9]),r[11]);
}
const prev=new Map(old.map(r=>[r[0]+'|'+r[1],r]));
for(const [label,key]of [['직접 2차','direct'],['횡이동 확대','sway']]){
 const sub=comp.filter(r=>r[0]===label),q=data('review-R35').frame.groups.base[key];
 eq(sub.length,q.memberCases);eq(sum(sub,4),q.intervals);eq(sum(sub,3),origins[key].zones);
 eq(sub.filter(r=>r[3]!==r[4]).map(r=>[r[1],r[2]]).sort(),[['MIN-EX-N','BX31'],['MIN-EX-P','BX31']]);
 for(const r of sub){
  const v=prev.get(r[1]+'|'+r[2]),d=key==='direct';assert.ok(v);
  eq(r[3],v[d?3:18]);near(r[7],v[d?14:19]);near(r[9],r[8]-r[7]);
  eq(r[16],'유지');assert.ok(r[4]>0&&r[6]>0&&r[8]<=1);
  if(d)near(r[5],v[11]);
 }
}
const planes=data('planes-R35');
eq(ties.length,planes.results.length);unique(panel,[0,1]);
for(const [i,v]of planes.results.entries()){
 const x=ties[i];
 eq(x.slice(0,10),[v.name,...v.planesMm,...v.floors]);
 eq(x.slice(10,14),[...['column','joint','beam'].map(k=>v.summary[k].minHoopTieMm),v.minMm]);
 assert.ok(x[16]<0);eq(x.slice(-2),['미채택',v.scheduleHash]);
 eq(panel.filter(r=>r[0]===v.name),v.panels.map(p=>[v.name,p.node,p.bar,p.mark,p.stationIndex+1,
  p.hoopMm,p.minMm,p.upperMm,'미채택']));
}
// Independent of the cage generator, confirm the visible heights, gaps,
// virtual translations and critical beam-bar pairs at all 18 panels.
{
 unique(levels,[0,1]);
 const panels=planes.results[0].panels.map(x=>x.node);
 const elevations=[
  [32,102,170,237,304,371,438,505,573,641,709,778],
  [34,104,174,244,314,383,453,523,593,663,732,801],
  [35,105,175,245,315,385,455,525,595,665,735,805]
 ];
 for(const node of panels){
  const story=Number(node[1])-1,v=levels.filter(r=>r[0]===node);
  const h=elevations[story];
  eq(v.map(r=>r[2]),h);eq(v.length,12);
  for(const [i,r] of v.entries()){
   eq(r[1],i+1);eq(r[3],i?h[i]-h[i-1]:null);
   assert.ok((i===0||r[3]>0&&r[3]<=70)&&r[6]>2);
   near(r[6]-2,r[7]);eq(r.slice(8),[2.152903,.152903,'미채택']);
  }
  eq(min(...v.map(r=>r[6])),[2.220079,2.684485,3.189862][story]);
  eq(v[10][5],'CT3-1');eq(v[10][6],min(...v.map(r=>r[6])));
 }
 assert.ok(page.includes('0.533 → 2.153 mm')&&page.includes('72 mm')&&page.includes('계산서와 설계에는 적용하지 않았습니다.'));
}
const corners=data('corners-R35');
eq(base,corners.results.map(v=>[v.id,...v.dimensions,v.planClearance,v.minQ,v.maxQ,...v.peak,
 v.fixed[1],v.regenerated[1],'미확인','미채택']));
const external=data('service-opensees-R35'),gravity=data('service-R35');
unique(service,[1,2,4]);unique(press,[0,6,7,8]);
const methods={'1차':'first','직접 2차':'direct'};
function components(label,id,node){
 const c=external.cases.find(q=>q.comboId===id);
 return c[methods[label]][node];
}
for(const row of service){
 const v=components(row[1],row[2],row[4]);
 v.forEach((q,i)=>near(row[6+i],q));
 eq(row[12],gravity.halfEachKN);
 assert.ok(row[13]<1e-8&&row[14]<1e-8);eq(row[15],'미확인');
}
eq(press.length,gravity.rows);
for(const [id,dims,lo,hi]of [
 ...Object.entries(gravity.dimensionsMm).map(([k,v])=>[k,v,...gravity.results[k].values.slice(0,2)]),
 ...gravity.cornerRows.map(r=>[r[0],r.slice(1,6),r[6],r[7]])
]){
 const group=press.filter(r=>r[0]===id);eq(group.length,36);
 near(min(...group.map(r=>r[16])),lo,1e-7);near(highest(group,17),hi,1e-7);
 for(const r of group){
  eq(r.slice(1,6),dims);eq(r[23],'미확인');
  const [B,L,h,x,y]=dims.map(v=>v/1000),[fx,fy,fz,mx,my,mz]=components(r[6],r[7],r[8]);
  near(r[9],fz);near(r[10],B*L*h*gravity.footingWeightDensityTm3*gravity.gravity);
  near(r[11],r[10]+fz);near(r[12],mx-h*fy+y*fz);near(r[13],my+h*fx-x*fz);
  near(r[14],mz+x*fy-y*fx);near(r[15],Math.hypot(fx,fy));
  const q=r[11]/(B*L),e=6*(abs(r[12])/L+abs(r[13])/B)/(B*L);
  near(r[16],q-e);near(r[17],q+e);near(r[18],-1000*r[13]/r[11]);near(r[19],1000*r[12]/r[11]);
  near(r[20],r[15]/r[11]);assert.ok(r[21]+1e-12>=r[20]&&r[22]>0&&r[16]>0);
 }
}
console.log('RC35 page verified against signed actions, samples, placements and reactions. 3538 rows.');
