import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {C39,trial39} from '../../src/design/rc39/model.js';
import {ledger39} from '../../src/design/rc39/ledger.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';

export function writeNative39(dir,model,native){
 const book=JSON.stringify({...createProductBook(model,{fixtureVersion:'rc34-column-study-v1',
  title:'C39 합성 골조 검산 · 독립기초 기각 · 좌표표 필수 · 설계 전송 금지'}),savedAt:'2026-12-29T00:00:00.000Z'});
 assert.equal(frameHash(extractProductModel(book)),native.sourceHash);
 const data=JSON.stringify(native,(k,v)=>{
  if(typeof v==='number')assert.ok(Number.isFinite(v));return v;
 });
 mkdirSync(dir);
 writeFileSync(join(dir,'test-book.json'),book,{flag:'wx'});
 writeFileSync(join(dir,'native.json'),data,{flag:'wx'});
 console.log('C39',native.sourceHash,native.direct.length,native.sway.length);
}

if(import.meta.main){
 const [dir,...extra]=process.argv.slice(2);
 assert.ok(dir&&!extra.length,'provide a new output directory');
 const model=trial39(),run=ledger39(model);
 const data=run.finish(frameScope(model,frameHash(model),{observe:run.observe}));
 writeNative39(dir,model,data);
}
