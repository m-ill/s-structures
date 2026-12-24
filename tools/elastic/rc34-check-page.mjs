// Check the static review data without starting a browser or loading user files.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {dirname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';

const [where='reports/rc34/index.html',...rest]=process.argv.slice(2);
assert.equal(rest.length,0);
const root=resolve('verification/evidence/rc34');
const json=id=>JSON.parse(readFileSync(join(root,id+'.json'),'utf8'));
const h=readFileSync(where,'utf8'),run=json('run');
assert.ok(h.includes(run.sourceHash)&&h.includes(run.digest));
assert.ok(h.includes("default-src 'none'")&&h.includes('설계 전달 보류'));
assert.doesNotMatch(h,/<script[^>]+\bsrc=|<iframe\b|\bfetch\s*\(|\bNaN\b|\bInfinity\b/i);
const links=Array.from(h.matchAll(/href="([^"]+)"/g),m=>m[1]);
assert.equal(links.length,3);
for(const [i,id] of ['three-storey-danb.pdf','s40-danb.pdf','c675-danb.pdf'].entries()){
 const file=resolve(dirname(where),links[i]);
 assert.equal(file,join(root,id));
 assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),run.files[id]);
}
const read=id=>JSON.parse(h.split('id="'+id+'">')[1].split('</script>')[0]);
const data=read('data'),spans=read('spans');
assert.deepEqual(data.map(x=>x[3].length),[18,1186,57,36,1560,999,7,1004,2040,8,11,1150,18,4]);
assert.equal(Object.keys(spans).length,39);
for(const [,header,,rows] of data)for(const r of rows)assert.equal(r.length,header.split('|').length);
const tab=i=>data[i][3];
for(const [index,id,a,b,x] of [[1,0,4,5,6],[7,0,6,7,8],[11,3,9,10,8]])for(const row of tab(index)){
 assert.ok(row[a]>=0&&row[a]<=row[x]&&row[x]<=row[b]&&row[b]<=spans[row[id]]);
}
const set=i=>new Set(tab(i).filter(r=>i!==5||r[3]==='직접 NG').map(r=>r[0]+'/'+r[1]));
assert.equal(set(1).size,692);
assert.deepEqual(set(1),set(5));
assert.equal(tab(5).filter(r=>r[3]==='외부 확인').length,72);
assert.equal(tab(7).filter(r=>r[4]==='단부 1.4배 초과').length,8);
assert.equal(tab(4).filter(r=>r[9]==='부분 접촉').length,60);
for(const [label,ng,n,extra] of tab(6)){
 const key=label==='상세 후보'?'detail':label,trial=json('restraint-'+key);
 assert.deepEqual([ng,n,extra],[trial.direct.counts.NG,trial.linear.counts.NG,trial.meshes[8].strength.overFive]);
}
for(const [name,k] of [['상세 후보','detail'],['S40','S40'],['C675','C675']]){
 const study=json('moments-'+k);
 for(const [cases,key] of [[18,'nominal'],[34,'combined']]){
  const sel=tab(11).filter(r=>r[0]===name&&r[1]===cases);
  const val=study.sectionChecks[key];
  for(const [what,group] of [['포락 최대',val],['공동 최대',val.ties],['개별 최대',val.individual]]){
   const rows=sel.filter(r=>r[2]===what);
   assert.equal(rows.length,group.stations);
   if(rows.length)for(const [i,type] of ['section','shearY','shearZ','torsion'].entries()){
    assert.ok(Math.abs(Math.max(...rows.map(r=>r[20+i]))-group.maximum[type].ratio)<1e-6);
   }
  }
 }
}
new Script(h.split('<script>')[1].split('</script>')[0]);
console.log('RC34 public review verified. 14 data sets, same 692 flagged member-cases, 3 DANB PDF links.');
