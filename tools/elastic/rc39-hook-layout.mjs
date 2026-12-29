// Run from the repository root under Node 24. Independent geometry only.
// The fixed query imports an in-memory candidate. The ordinary module
// and its dependencies retain their normal identities. Nothing is written.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const file=pathToFileURL(resolve('src/design/rc39/anchor.js'));
const target=new URL('?c39-levels=127-v1',file);
const folders=[new URL('.',file),new URL('.',import.meta.url)];
const inventory=()=>folders.map(url=>readdirSync(url).sort());
const files=inventory(),bytes=readFileSync(file);
const normalize=s=>Buffer.from(s).toString('utf8').replaceAll('\r\n','\n');
const hash=s=>createHash('sha256').update(s).digest('hex');
const source=normalize(bytes),base=hash(source);
assert.equal(base,'84d591074cb078e86ceae1dbe2bf7d673606de466888b27b28a889e35ba4498a');
const from="  return {y,z:s*(floor===1&&axis==='X'?58.5:barHalfWidth),diameter,area,designation};";
const to="  return {y:i===0||i===4?Math.sign(y)*(axis==='X'?[277.95,273.55,274.85]:[265.25,260.85,262.15])[floor-1]:y,z:s*(floor===1&&axis==='X'?58.5:barHalfWidth),diameter,area,designation};";
const rows=source.split('\n');
assert.deepEqual(rows.flatMap((v,i)=>v===from?[i+1]:[]),[24]);
assert(!rows.includes(to));
rows[23]=to;
const overlay=rows.join('\n'),candidate=hash(overlay);
assert.equal(candidate,'7e3267473a7f07880b1cf0121455de483056c5cec968443c5a407e8f78e13dd3');

const original=await import(file.href);
const {C39,dims39,detail39}=await import(new URL('model.js',file));
const {columns39}=await import(new URL('cage.js',file));
assert.equal(C39,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
const shapes=dims39.flatMap(([bx,hx,by,hy],i)=>[['X',i+1,bx,hx],['Y',i+1,by,hy]]);
const positions=a=>shapes.map(([axis,f])=>a.bars39(axis,f));
const before=positions(original);
let loads=0,a;
const hook=registerHooks({load(url,context,next){
 const result=next(url,context);
 if(url!==target.href)return result;
 assert.equal(++loads,1);
 assert.equal(result.format,'module');
 assert.equal(normalize(result.source),source);
 return {...result,source:overlay};
}});
try{a=await import(target.href);}finally{hook.deregister();}
assert.equal(loads,1);
assert.notEqual(a,original);
export {file,original,positions,before,shapes,base,a,candidate,loads,bytes,files,inventory,C39,columns39,dims39,detail39};
