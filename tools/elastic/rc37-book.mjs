// Standalone analysis inputs. The fabrication schedule is never written
// implicitly into a Book that does not represent explicit panel stations.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {trial37,basis37,sameFrame37,J37,R35_D13} from '../../src/design/rc31/rc37Model.js';
import {studyFrame,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {validateModel} from '../../src/core/model.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {readPair,writePair,testPair} from './rc37-companion.mjs';

const [cmd,id,dir,...extra]=process.argv.slice(2);
const cases={R35:[()=>studyFrame('R35'),RC35_FRAMES.R35],J37:[trial37,J37]};
const [r,j]=[sameFrame37(),basis37()];
assert.equal(frameHash(r),R35_D13);
assert.notEqual(frameHash(j),J37);
if(cmd==='--verify'){
 assert.ok(id==='J37'&&dir&&!extra.length,'--verify J37 DIR');
 console.log(JSON.stringify(readPair(dir)));
}else if(cmd==='--book')assert.ok(Object.hasOwn(cases,id)&&dir&&!extra.length);
else assert.deepEqual(process.argv.slice(2),['--check']);
for(const [tag,[make,identity]] of Object.entries(cases)){
 if(cmd==='--verify'||(id&&tag!==id))continue;
 const m=make(),test=validateModel(m);
 assert.ok(test.ok,JSON.stringify(test.errors));
 const book=JSON.stringify(createProductBook(m,{fixtureVersion:tag==='R35'?'rc35-column-study-v1':'rc34-column-study-v1',
  title:'3층 RC '+tag+' 탄성검산 · 상세표 별도 · 설계 전송 금지'}));
 assert.equal(frameHash(extractProductModel(book)),identity);
 let proof={};
 if(dir){
  mkdirSync(dir);
  if(tag==='J37')proof=writePair(dir,book);
  else writeFileSync(join(dir,'test-book.json'),book,{flag:'wx'});
 }else if(tag==='J37')proof={rejectedMutations:testPair(book)};
 console.log(JSON.stringify({tag,identity,scheduleInBook:false,designTransferAllowed:false,...proof}));
}
