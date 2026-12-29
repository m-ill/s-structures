// Generate a C40 product book and signed cuts from the fresh C40 solutions.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {C40,trial40} from './rc40-model.mjs';
import {frame40} from './rc40-frame.mjs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {ledger39} from '../../src/design/rc39/ledger.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';

const [dir,...extra]=process.argv.slice(2);
assert.ok(dir&&!extra.length,'provide a new output directory');
const model=trial40(),run=ledger39(model);
assert.equal(frameHash(model),C40);
const cases={};
const forces=state=>Object.fromEntries([...state.end].map(([id,v])=>{
 assert(v.length===12&&[...v].every(Number.isFinite));return [id,[...v]];
}));
const data=run.finish(frame40(model,C40,{observe(record){
 run.observe(record);
 const {c,method,a,state}=record;
 const key=c.comboId+'|'+Math.round(c.offset*100);
 const row=cases[key]??={first:forces(a.first)};
 assert(!row[method]);row[method]=forces(state);
}}));
assert.equal(data.sourceHash,C40);
assert.deepEqual([data.direct.length,data.sway.length],[6302,3770]);
// The shared ledger writes a literal display tag in field 0. Neither
// the signed cuts nor the interval keys and boundaries are modified.
for(const method of ['direct','sway'])data[method]=data[method].map(([tag,...row])=>{
 assert.equal(tag,'C39');
 return ['C40',...row];
});
const book=JSON.stringify({...createProductBook(model,{fixtureVersion:'rc34-column-study-v1',
 title:'C40 합성 골조 독립 해석 검산 · 기초 별도 · 설계 전송 금지'}),savedAt:'2026-12-29T00:00:00.000Z'});
assert.equal(frameHash(extractProductModel(book)),C40);
const native=JSON.stringify(data,(k,v)=>{
 if(typeof v==='number')assert.ok(Number.isFinite(v));return v;
});
mkdirSync(dir);
writeFileSync(join(dir,'test-book.json'),book,{flag:'wx'});
writeFileSync(join(dir,'native.json'),native,{flag:'wx'});
writeFileSync(join(dir,'native-cuts.json'),JSON.stringify({trial:'C40',sourceHash:C40,cases}),{flag:'wx'});
console.log('C40',C40,data.direct.length,data.sway.length);