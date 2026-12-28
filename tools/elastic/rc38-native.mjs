// Unrounded JS comparator. The external engines re-read the sealed Book,
// solve independently, and never use these fields to generate forces.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {C38,trial38} from '../../src/design/rc31/rc38Model.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';

const [dir,...extra]=process.argv.slice(2);
assert.ok(dir&&!extra.length,'provide a new output directory');
const model=trial38();
// Stable timestamp for a generated fixture. This is not a measurement time.
const book=JSON.stringify({...createProductBook(model,{fixtureVersion:'rc34-column-study-v1',
 title:'3층 RC C38 탄성검산 · 좌표표 필수 · 설계 전송 금지'}),savedAt:'2026-12-28T00:00:00.000Z'});
assert.equal(frameHash(extractProductModel(book)),C38);
const cases={},intervals={direct:[],sway:[]};
const weights=new Map(model.loads.filter(l=>l.case==='D'&&l.node?.startsWith('N0')).map(l=>[l.node,l.P]));
assert.equal(weights.size,6);
function actions(forces,dead){
 const ends={},supports={};
 for(const [id,v]of forces){
  ends[id]=[v[4],-v[10],-v[5],v[11]];
  if(id.startsWith('C1')){
   const node=model.members.find(t=>t.id===id).n1;
   supports[node]=[v[1],v[2],v[0]+dead*weights.get(node),v[4],v[5],v[3]];
  }
 }
 assert.equal(Object.keys(ends).length,39);
 assert.equal(Object.keys(supports).length,6);
 return {ends,supports};
}
const result=frameScope(model,C38,{observe({c,method,rows,state,a}){
 const id=c.comboId+'|'+Math.round(c.offset*100),D=c.combo.factors.D;
 const item=cases[id]??={first:actions(a.first.end,D)};
 assert.ok(!item[method]);
 item[method]=actions(state.end,D);
 for(const r of rows){
  const ord={My:0,Mz:0};
  for(const t of r.zones){
   const region=t.end<=r.lo?'i':t.start>=r.hi?'j':
    (t.start<r.lo?'i+':'')+'span'+(t.end>r.hi?'+j':'');
   intervals[method].push(['C38',id,r.member,t.axis,++ord[t.axis],t.start,t.end,region]);
  }
 }
}});
assert.equal(Object.keys(cases).length,100);
for(const k of Object.keys(intervals))assert.equal(intervals[k].length,result[k].all.intervals);
mkdirSync(dir);
writeFileSync(join(dir,'test-book.json'),book,{flag:'wx'});
writeFileSync(join(dir,'native.json'),JSON.stringify({sourceHash:C38,cases,...intervals} ,(k,v)=>{
 if(typeof v==='number')assert.ok(Number.isFinite(v));
 return v;
}),{flag:'wx'});
console.log('C38',C38,'component intervals',intervals.direct.length,intervals.sway.length);
