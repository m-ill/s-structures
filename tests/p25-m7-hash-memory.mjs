import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {sha256Bytes,sha256,stableHash,cooperativeStableHash} from '../src/core/stableHash.js';
const expected=b=>createHash('sha256').update(b).digest('hex');
for(const n of [0,1,55,56,63,64,65,119,120,127,128,129,4096,1048576]){
 const backing=Uint8Array.from({length:n+17},(_,i)=>(i*73+11)%256), bytes=backing.subarray(7,7+n), before=bytes.slice();
 assert.equal(sha256Bytes(bytes),expected(bytes),`length ${n}`);
 assert.deepEqual(bytes,before);
 assert.equal(sha256Bytes(bytes.slice().buffer),expected(bytes));
}
assert.equal(sha256('한글 😀'),expected(Buffer.from('한글 😀')));
assert.equal(stableHash({b:2,a:1}),expected(Buffer.from('{"a":1,"b":2}')));
// Instrument allocations in the real module, independently of heap/GC timing.
const allocations=[];
const TrackedBytes=new Proxy(Uint8Array,{construct(target,args){
 const result=Reflect.construct(target,args); allocations.push(result.byteLength);return result;
}});
const context=vm.createContext({Uint8Array:TrackedBytes,Uint32Array,DataView,TextEncoder});
vm.runInContext(readFileSync(new URL('../src/core/stableHash.js',import.meta.url),'utf8').replaceAll('export function','function'),context);
assert.equal(vm.runInContext('typeof process',context),'undefined');
for (const n of [0,1,55,56,63,64,65,120,4097]) {
  context.view=Uint8Array.from({length:n+11},(_,i)=>(i*73+11)%256).subarray(7,7+n);
  assert.equal(vm.runInContext('sha256Bytes(view)',context),expected(context.view), 'browser fallback '+n);
}
context.deep = 0;
for(let n=0;n<9000;n++) context.deep = [context.deep];
assert.equal(vm.runInContext('stableHash(deep)',context), expected('['.repeat(9000)+'0'+']'.repeat(9000)));

const input=new Uint8Array(1024*1024+63);context.input=input;
assert.equal(vm.runInContext('sha256Bytes(input)',context),expected(input));
assert.ok(allocations.every(n=>n<=128),`hash scratch allocations must be bounded: ${allocations}`);
console.log('PASS SHA256 independent crypto equivalence, block/padding boundaries, offset views, immutable input and bounded scratch allocation');

const encodedLengths=[];
class TrackedEncoder extends TextEncoder { encode(text){encodedLengths.push(text.length);return super.encode(text);} }
context.TextEncoder=TrackedEncoder;
context.longText='가'.repeat(4095)+'😀'+'x'.repeat(4095)+'\ud800'+'나'.repeat(200000);
assert.equal(vm.runInContext('sha256(longText)',context),expected(Buffer.from(context.longText)));
assert.ok(encodedLengths.every(n=>n<=4096),`UTF8 encode chunks must be bounded: ${encodedLengths.slice(0,5)}`);
for(const text of ['','a'.repeat(55),'a'.repeat(56),'a'.repeat(63),'a'.repeat(64),'a'.repeat(65),'😀'.repeat(2049),'\ud800','\udfff','x\ud800y']){
 assert.equal(sha256(text),expected(Buffer.from(text)));
 context.text=text;context.TextEncoder=undefined;
 assert.equal(vm.runInContext('sha256(text)',context),expected(Buffer.from(text)),'fallback UTF8');
}
console.log('PASS bounded UTF8 hashing, chunk-spanning surrogate pairs and native/fallback replacement equivalence');

const {stableStringify}=await import('../src/core/stableHash.js');
// Independent short-document oracle, including lexical ordering of numeric keys.
function canonical(value) {
 if (value && typeof value.toJSON === 'function') return canonical(value.toJSON());
 if (Array.isArray(value)) return '['+Array.from(value, v=>canonical(v) ?? 'null').join(',')+']';
 if (value && typeof value === 'object') return '{'+Object.keys(value).sort().flatMap(k=>{
   const v=canonical(value[k]); return v===undefined ? [] : [JSON.stringify(k)+':'+v];
 }).join(',')+'}';
 return JSON.stringify(value);
}
assert.equal(stableStringify(undefined),undefined);
const sparse=[];sparse.length=3;sparse[1]='한글';
const samples=[null,1,NaN,'\ud800',{a:undefined,z:Infinity,b:[undefined,NaN]},sparse,new Date('2026-09-12T00:00:00Z'),{c:{toJSON(){return undefined;}},a:1},new String('hi'),{text:'😀한"\\'.repeat(10000)}];
for(const sample of samples){
 assert.equal(stableStringify(sample),canonical(sample));
 assert.equal(stableHash(sample),expected(Buffer.from(canonical(sample))));
}
assert.throws(()=>stableHash(undefined),/JSON-serializable/);
assert.throws(()=>stableHash({n:1n}),/BigInt/);
const cyclic={};cyclic.self=cyclic;assert.throws(()=>stableHash(cyclic),/circular/);
context.TextEncoder=TrackedEncoder;context.sample={text:'한'.repeat(100000),other:[1,2,3]};
// Stable hashing must not construct the complete canonical JSON string.
vm.runInContext('stableStringify = () => { throw Error("WHOLE_CANONICAL_STRING"); }',context);
assert.equal(vm.runInContext('stableHash(sample)',context),expected(Buffer.from(stableStringify(context.sample))));
console.log('PASS streamed canonical identity equivalence and no complete canonical string');

const selfJson={toJSON(){return this;}};assert.throws(()=>stableHash(selfJson),/circular toJSON/);
const x={},y={};x.toJSON=()=>y;y.toJSON=()=>x;assert.throws(()=>stableHash(x),/circular toJSON/);
assert.throws(()=>stableStringify(selfJson),/circular toJSON/);
assert.throws(()=>stableStringify(x),/circular toJSON/);
assert.throws(()=>stableStringify(cyclic),/circular/);
// Both sides of the short-row sorting threshold follow the same UTF-16
// key order, including index-like strings and omitted properties.
for (let width = 0; width <= 32; width++) {
  const row = Object.fromEntries(['😀','한글','3','22','__proto__','Z','a','z','\udfff',
    ...Array.from({length:32},(_,i)=>'q'+(32-i))].slice(0,width)
    .map((key,i)=>[key,i % 7===6 ? undefined : i]));
  assert.equal(stableStringify(row),canonical(row));
}
const dynamic=[1,2];
Object.defineProperty(dynamic,0,{get(){dynamic.push('last');return 1;}});
assert.equal(stableStringify(dynamic),'[1,2,"last"]');
const custom=[1,2];
custom[Symbol.iterator]=function*(){yield 3;yield undefined;yield 4;};
assert.equal(stableStringify(custom),'[3,null,4]');
custom[Symbol.iterator]=()=>null;
assert.throws(()=>stableStringify(custom),TypeError);
let seed=12345;
const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
for(let i=0;i<100;i++){
 const obj={};for(let j=0;j<20;j++)obj[String(rnd())]=[rnd()/3,String.fromCharCode(rnd()%65536),j%2?undefined:null];
 assert.equal(stableStringify(obj),canonical(obj));
 assert.equal(stableHash(obj),expected(Buffer.from(canonical(obj))));
}
console.log('PASS canonical randomized Unicode/key ordering and cyclic toJSON rejection');

// Keep a separate oracle for byte boundaries, including UTF-16 pairs split
// across a 4096-unit boundary and a change in encoded width between blocks.
function byteOffsets(text) {
  const offsets = [];
  let bytes = 0;
  for (let start=0; start<text.length;) {
    let end = Math.min(start+4096,text.length);
    if (text.codePointAt(end-1) > 0xffff) end--;
    bytes += Buffer.byteLength(text.slice(start,end));
    offsets.push(bytes);
    start = end;
  }
  return offsets;
}
const records = Array.from({length:180},(_,i)=>({
  'quote"😀':i/7, ['id'+i]:-i, active:i%2===0,
  values:[-0,Number.MIN_VALUE,Number.MAX_VALUE,1e-7,1e-6,1e20,1e21,Infinity,NaN],
  extra:{toJSON(){return i%3===0 ? undefined : '한글';}},
}));
const mixed = ['x'.repeat(4093)+'😀'+'한'.repeat(8000), records, '🙂'.repeat(30000)];
const json = canonical(mixed), offsets = byteOffsets(json);
const digest = expected(json), syncBytes = [], asyncBytes = [];
assert.equal(stableStringify(mixed),json);
assert.equal(stableHash(mixed,{onBytes:n=>{
  syncBytes.push(n);
  if (syncBytes.length===2) assert.equal(stableHash(records),expected(canonical(records)));
}}),digest);
assert.equal(await cooperativeStableHash(mixed,{onBytes:n=>asyncBytes.push(n)}),digest);
assert.deepEqual(syncBytes,offsets);
assert.deepEqual(asyncBytes,offsets);

// The first encoded block is local to each writer. Count its actual backing
// stores rather than relying on memory counters or garbage collection timing.
const stores = new Set();
class CountingEncoder extends TextEncoder {
  encode(text) {
    const output = super.encode(text);
    stores.add(output.buffer);
    return output;
  }
  encodeInto(text,destination) {
    stores.add(destination.buffer);
    return super.encodeInto(text,destination);
  }
}
context.TextEncoder = CountingEncoder;
assert.equal(vm.runInContext("stableHash('x')",context),expected('"x"'));
assert.deepEqual([...stores].map(b=>b.byteLength),[3]);
stores.clear();
context.blocks = ['a','b'].map(ch=>Array(40).fill(ch.repeat(3500)));
let clock = 0;
context.performance = {now:()=>clock+=10};
const turns = [];
context.pause = bytes=>{turns.push(bytes);};
const simultaneous = await vm.runInContext(
  'Promise.all(blocks.map(value=>cooperativeStableHash(value,{yieldControl:pause})))',context);
assert.deepEqual([...simultaneous],context.blocks.map(value=>expected(canonical(value))));
assert.deepEqual(turns,[128*1024,128*1024]);
assert.deepEqual([...stores].map(b=>b.byteLength),[4096,4096]);

context.mixed = mixed;
let partial = 0;
class PartialEncoder extends TextEncoder {
  encodeInto(text,destination) {
    partial++;
    return super.encodeInto(text,destination.subarray(0,1));
  }
}
class BasicEncoder {
  encode(text){return new TextEncoder().encode(text);}
}
for (const encoder of [PartialEncoder,BasicEncoder,undefined]) {
  context.TextEncoder = encoder;
  assert.equal(vm.runInContext('stableHash(mixed)',context),digest);
}
assert.ok(partial>0);
console.log('PASS canonical byte offsets, nested and interleaved writers, bounded encoding and partial-write fallback');
