// Reproduce only from the exact, independently checked Node model identities.
// Do not run as a browser fallback. The file contains coordinates, not checks.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {studyOptions,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
const [target,...rest]=process.argv.slice(2);
assert(target&&!rest.length,'Expected --check or new file');
const ids={},coordinates=[];
for(const name of Object.keys(RC35_FRAMES)){
 const m=createRc31Model(studyOptions(name));
 assert.equal(frameHash(m),RC35_FRAMES[name]);
 const groups={};
 for(const {memberId:id,bars} of m.designDetails.reinforcement){
  const k=id.startsWith('C')?'C':id.slice(0,3);
  const value=JSON.stringify(bars.map(b=>[b.y,b.z]));
  if(!coordinates.includes(value))coordinates.push(value);
  const index=coordinates.indexOf(value);
  if(Object.hasOwn(groups,k))assert.equal(groups[k],index);
  groups[k]=index;
 }
 ids[name]=groups;
}
const content='// Exact bar centres in metres for the four public study fixtures.\n'+
 '// Generated with tools/elastic/rc35-fixtures.mjs from the original SHA-256 identities.\n'+
 'const indices='+JSON.stringify(ids)+';\nconst centres=[\n '+coordinates.join(',\n ')+'\n];\n'+
 'export function referenceCentres(name,id){\n'+
 " const key=id.startsWith('C')?'C':id.slice(0,3);\n"+
 ' return centres[indices[name]?.[key]]?.map(p=>p.slice());\n}\n';
if(target==='--check'){
 const source=readFileSync(new URL('../../src/design/rc31/rc35Centres.js',import.meta.url),'utf8');
 assert.equal(content,source.replace(/\r\n/g,'\n'));
}else writeFileSync(target,content,{flag:'wx'});
console.log('RC35 canonical groups',coordinates.length);
