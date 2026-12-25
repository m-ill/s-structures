import { sha256 } from '../../core/stableHash.js';
import { retainedBytes,createBoundedQueue } from '../../core/resourceBudget.js';
export const WORKFLOW_CHECKPOINT_VERSION='p21-workflow-checkpoint-v2';
const LEGACY='p21-workflow-checkpoint-v1';
const failure=code=>Object.assign(new Error(code),{code});

// Preserve v1/v2 files. Use a separate version only when a large value needs
// more than one record, so old readers never mistake a suffix for the whole.
export const PARTITIONED_CHECKPOINT_VERSION = 'p21-workflow-checkpoint-v3';
const segmented = version => [WORKFLOW_CHECKPOINT_VERSION, PARTITIONED_CHECKPOINT_VERSION].includes(version);
const MAX_SEGMENTS = 1024;
const MAX_PATH = 12;
const PART_CHARS = 8 * 1024 * 1024;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// The catalog and report stores retain their immutable payloads under their own
// budgets. Account for newly allocated metadata, wrappers and mutable copies
// here. The repository reserves serialization and IDB read-back per segment.
export function checkpointStagingBytes(bundle) {
  const shared = new Set();
  for (const row of bundle.catalog.analyses) if (Object.isFrozen(row.result)) shared.add(row.result);
  for (const row of bundle.catalog.designs) if (Object.isFrozen(row)) shared.add(row);
  for (const [, report] of bundle.reports) if (Object.isFrozen(report)) shared.add(report);
  return retainedBytes(bundle, shared) * 2 + 65536;
}

// Count serialized characters before allocating the JSON string. Aliases count
// each time they occur in JSON; only ancestor cycles are rejected.
export function checkpointJsonLength(value, stack = new Set(), arrayItem = false, decoded = null) {
  // A JSON round trip expands shared references. Estimate the decoded tree
  // during this walk, before allocating the encoded string or parsing a copy.
  if (decoded && (value === null || typeof value !== 'object')) {
    decoded.bytes += retainedBytes(value, stack);
  }
  if(value===null)return 4;
  const type=typeof value;
  if(type==='string') {
    let n=2;
    for(let i=0;i<value.length;i++) {
      const c=value.charCodeAt(i);
      if(c===34||c===92||[8,9,10,12,13].includes(c))n+=2;
      else if(c<32)n+=6;
      else if(c>=0xd800&&c<=0xdbff&&value.charCodeAt(i+1)>=0xdc00&&value.charCodeAt(i+1)<=0xdfff){n+=2;i++;}
      else if(c>=0xd800&&c<=0xdfff)n+=6;
      else n++;
    }
    return n;
  }
  if(type==='number')return Number.isFinite(value)?String(value).length:4;
  if(type==='boolean')return value?4:5;
  if(['undefined','function','symbol'].includes(type))return arrayItem?4:undefined;
  if(type==='bigint')throw failure('CHECKPOINT_JSON_INVALID');
  if(stack.has(value))throw failure('CHECKPOINT_JSON_CYCLE');
  if (typeof value.toJSON === 'function') {
    stack.add(value);
    const size = checkpointJsonLength(value.toJSON(), stack, arrayItem, decoded);
    stack.delete(value);
    return size;
  }
  if (decoded) decoded.bytes += 64;
  stack.add(value);let n=2,count=0;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (decoded) decoded.bytes += retainedBytes(String(i), stack);
      n += checkpointJsonLength(value[i], stack, true, decoded) + (count++ ? 1 : 0);
    }
  } else for (const key of Object.keys(value)) {
    const size = checkpointJsonLength(value[key], stack, false, decoded);
    if (size !== undefined) {
      if (decoded) decoded.bytes += retainedBytes(key, stack);
      n += checkpointJsonLength(key) + 1 + size + (count++ ? 1 : 0);
    }
  }
  stack.delete(value);return n;
}
// Upper bound on retainedBytes(JSON.parse(text)) for a valid JSON segment.
// Older checkpoints may count aliases once. Charge each serialized occurrence
// while the I/O buffers are still reserved, before expanding the tree. This
// is a size pass only: JSON.parse still validates syntax and supplies values.
// Repeated object keys overestimate. The stack stores only array indices
// and object sentinels, and no string tokens are copied.
function decodedFootprint(text) {
  const stack = [];
  const objectBytes = retainedBytes({}), stringBytes = retainedBytes(''), scalarBytes = retainedBytes(null);
  let size = 0, i = 0;
  while (i < text.length) {
    const c = text[i++];
    if (c <= ' ' || c === ',' || c === ':') continue;
    if (c === '}' || c === ']') { stack.pop(); continue; }
    const parent = stack.length - 1;
    if (stack[parent] >= 0) size += stringBytes + 2 * String(stack[parent]++).length;
    if (c === '[' || c === '{') {
      size += objectBytes;
      stack.push(c === '[' ? 0 : -1);
    } else if (c === '"') {
      size += stringBytes;
      while (i < text.length) {
        const ch = text[i++];
        if (ch === '"') break;
        // One JSON escape decodes to one UTF-16 unit, including each half
        // of a surrogate pair. Raw strings are already indexed by unit.
        if (ch === '\\' && text[i++] === 'u') i += 4;
        size += 2;
      }
    } else {
      size += scalarBytes;
      // Only numbers, null, true and false can start here in valid JSON.
      while (i < text.length && text[i] !== ',' && text[i] !== ']' && text[i] !== '}') i++;
    }
  }
  return size;
}

function segmentsFor(bundle) {
  const rows=[{path:['modelBook'],value:bundle.modelBook},{path:['inputIdentity'],value:bundle.inputIdentity},{path:['interruptedJobs'],value:bundle.interruptedJobs||[]}];
  if(bundle.inputModel)rows.push({path:['inputModel'],value:bundle.inputModel});
  for(const kind of ['analyses','designs'])bundle.catalog[kind].forEach((value,i)=>rows.push({path:['catalog',kind,i],value}));
  bundle.reports.forEach(([id,report],i)=>{
    rows.push({path:['reports',i,0],value:id});
    for(const [key,value] of Object.entries(report))if(value!==undefined)rows.push({path:['reports',i,1,key],value});
  });
  for(const scope of ['practical','inputHistory','rcService','rcSplice'])if(bundle[scope])for(const [key,value] of Object.entries(bundle[scope])) {
    if(Array.isArray(value)&&value.length)value.forEach((entry,i)=>rows.push({path:[scope,key,i],value:entry}));
    else rows.push({path:[scope,key],value});
  }
  return rows;
}
// Partition large structures at JSON value boundaries. Array chunks contain
// whole records, and string parts are separately JSON-escaped before storage.
// In particular, no full JSON string is built for a large report snapshot.
function partitionRows(rows) {
  const result = [];
  let partitioned = false;
  function add(row) {
    if (result.length >= MAX_SEGMENTS) throw failure('CHECKPOINT_SEGMENT_LIMIT');
    result.push(row);
  }
  function split(path, value, characters) {
    if (characters <= PART_CHARS || characters == null) return add({path, value, characters});
    partitioned = true;
    if (typeof value === 'string' || Array.isArray(value)) {
      const kind = typeof value === 'string' ? 'string' : 'array';
      const first = result.length;
      for (let from = 0; from < value.length;) {
        let to = from;
        if (kind === 'string') {
          // Worst-case escape length is six characters per UTF-16 code unit.
          to = Math.min(value.length, from + Math.floor((PART_CHARS - 2) / 6));
        } else {
          let size = 2;
          while (to < value.length) {
            const n = checkpointJsonLength(value[to], new Set(), true);
            if (n + 2 > PART_CHARS) {
              // A single entry cannot be an oversized "part". Switch this
              // array to indexed paths and recursively partition that entry.
              result.length = first;
              if (path.length >= MAX_PATH || first + value.length > MAX_SEGMENTS) {
                throw failure('CHECKPOINT_SEGMENT_LIMIT');
              }
              for (let i = 0; i < value.length; i++) {
                const child = value[i], length = checkpointJsonLength(child);
                split([...path, i], length === undefined ? null : child, length ?? 4);
              }
              return;
            }
            if (size + n + (to > from ? 1 : 0) > PART_CHARS) break;
            size += n + (to > from ? 1 : 0);
            to++;
          }
        }
        add({path, value: value.slice(from, to), part: result.length - first, kind});
        from = to;
      }
      for (let i = first; i < result.length; i++) result[i].parts = result.length - first;
      return;
    }
    if (!value || typeof value !== 'object' || typeof value.toJSON === 'function' || path.length >= MAX_PATH) {
      throw failure('CHECKPOINT_SEGMENT_LIMIT');
    }
    for (const [key, child] of Object.entries(value)) {
      if (UNSAFE_KEYS.has(key)) throw failure('CHECKPOINT_MANIFEST_INVALID');
      const n = checkpointJsonLength(child);
      if (n !== undefined) split([...path, key], child, n);
    }
  }
  for (const {path, value} of rows) split(path, value, checkpointJsonLength(value));
  return {rows:result, partitioned};
}

function validateSegments(manifest) {
  const v3 = manifest.version === PARTITIONED_CHECKPOINT_VERSION;
  const invalid = () => { throw failure('CHECKPOINT_MANIFEST_INVALID'); };
  if (!Array.isArray(manifest.segments) || manifest.segments.length > MAX_SEGMENTS) invalid();
  const paths = new Set(), keys = new Set();
  let pending = null, generation;
  for (const s of manifest.segments) {
    if (typeof s?.key !== 'string' || !s.key.startsWith('p21:segment:') || keys.has(s.key)
      || !Array.isArray(s.path) || !s.path.length || s.path.length > (v3 ? MAX_PATH : 5)
      || s.path.some(p => UNSAFE_KEYS.has(p) || !(typeof p === 'string' || Number.isSafeInteger(p) && p >= 0))
      || !Number.isSafeInteger(s.characters) || s.characters < 0
      || !Number.isSafeInteger(s.retainedBytes) || s.retainedBytes < 0) invalid();
    if (v3 && s.characters > PART_CHARS) invalid();
    let ref;
    try { ref = JSON.parse(s.key.slice('p21:segment:'.length)); } catch { invalid(); }
    if (!Array.isArray(ref) || ref.length !== 3 || ref[0] !== manifest.projectId ||
        typeof ref[1] !== 'string' || !ref[1] || ref[2] !== keys.size) invalid();
    generation ??= ref[1];
    if (ref[1] !== generation) invalid();
    keys.add(s.key);
    const path = JSON.stringify(s.path);
    if (!pending && paths.has(path)) invalid();
    paths.add(path);
    if (s.part != null || s.kind != null || s.parts != null || pending) {
      if (!v3 || !['array','string'].includes(s.kind) || !Number.isInteger(s.parts)
        || s.parts < 1 || s.parts > MAX_SEGMENTS) invalid();
      pending ??= {path, kind:s.kind, parts:s.parts, next:0};
      if (pending.path !== path || s.part !== pending.next || pending.parts !== s.parts || pending.kind !== s.kind) invalid();
      if (++pending.next === pending.parts) pending = null;
    }
  }
  if (pending) invalid();
}

function attachSegment(bundle, s, value) {
  let cursor = bundle;
  for (let i = 0; i < s.path.length - 1; i++) {
    const p = s.path[i];
    if (!Object.hasOwn(cursor, p)) cursor[p] = typeof s.path[i + 1] === 'number' ? [] : {};
    cursor = cursor[p];
    if (!cursor || typeof cursor !== 'object') throw failure('CHECKPOINT_MANIFEST_INVALID');
  }
  const key = s.path.at(-1);
  if (s.kind === 'string') {
    if (typeof value !== 'string') throw failure('CHECKPOINT_MANIFEST_INVALID');
    cursor[key] = s.part === 0 ? value : cursor[key] + value;
  } else if (s.kind === 'array') {
    if (!Array.isArray(value)) throw failure('CHECKPOINT_MANIFEST_INVALID');
    if (s.part === 0) cursor[key] = value;
    else for (const item of value) cursor[key].push(item);
  } else cursor[key] = value;
}

export function createWorkflowCheckpointRepository({indexedDB=globalThis.indexedDB,storage,budget}={}) {
  const operations=createBoundedQueue({activeLimit:1,queueLimit:8});
  const io=budget?.nextOwner('checkpoint-io'),readOwner=budget?.nextOwner('checkpoint-read');
  const reserve=bytes=>budget?.reserve(io,bytes),release=()=>budget?.release(io);
  async function database(){
    if(!indexedDB)throw failure('CHECKPOINT_STORAGE_UNAVAILABLE');
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('SStructuresPhase21',1);let blocked=false;
      request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('checkpoints'))request.result.createObjectStore('checkpoints');};
      request.onsuccess=()=>{if(blocked)request.result.close();else resolve(request.result);};
      request.onerror=()=>reject(failure('CHECKPOINT_STORAGE_UNAVAILABLE'));
      request.onblocked=()=>{blocked=true;reject(failure('CHECKPOINT_STORAGE_BLOCKED'));};
    });
  }
  async function get(key){
    if(storage)return storage.get(key);
    const db=await database();
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction('checkpoints','readonly'),request=tx.objectStore('checkpoints').get(key);let value;
      request.onsuccess=()=>{value=request.result;};tx.oncomplete=()=>resolve(value);
      tx.onerror=tx.onabort=()=>reject(failure('CHECKPOINT_STORAGE_TRANSACTION_FAILED'));
    });}finally{db.close();}
  }
  function decodeHeader(saved, projectId) {
    if(!saved)throw failure('CHECKPOINT_NOT_FOUND');
    if(!(saved.version===LEGACY||segmented(saved.version))||typeof saved.content!=='string'||sha256(saved.content)!==saved.sha256)throw failure('CHECKPOINT_HASH_MISMATCH');
    const manifest=JSON.parse(saved.content);
    if(manifest.version!==saved.version||manifest.projectId!==projectId)throw failure('CHECKPOINT_IDENTITY_MISMATCH');
    if (segmented(saved.version)) validateSegments(manifest);
    return {saved,manifest};
  }
  async function header(projectId) {
    return decodeHeader(await get(projectId), projectId);
  }
  function previousSegments(previous, projectId) {
    if (!segmented(previous?.version)) return [];
    // A fresh save can recover from a broken header hash. Never trust that
    // header to name deletion targets outside this project's generation.
    let manifest;
    try { manifest = JSON.parse(previous.content); } catch { return []; }
    if (manifest?.projectId !== projectId || manifest.version !== previous.version) return [];
    validateSegments(manifest);
    return manifest.segments;
  }
  async function segment(s,retained=null){
    // A read owns one decoded tree. Reserve it before fetching, separately
    // from the transient string/hash buffers. Inspection has no read owner.
    if(retained!==null)budget?.reserve(readOwner,retained+s.retainedBytes);
    reserve(s.characters*12+4096+(retained===null?s.retainedBytes:0));
    try{
      const row=await get(s.key);
      if(typeof row?.content!=='string'||row.content.length!==s.characters||sha256(row.content)!==s.sha256)throw failure('CHECKPOINT_HASH_MISMATCH');
      if(retained===null)return;
      const decoded=budget?Math.max(s.retainedBytes,decodedFootprint(row.content)):s.retainedBytes;
      if(decoded>s.retainedBytes)budget.reserve(readOwner,retained+decoded);
      const value=JSON.parse(row.content);
      retained+=Math.max(decoded,retainedBytes(value));
      budget?.reserve(readOwner,retained);
      return {value,retained};
    }finally{release();}
  }
  async function inspect(projectId){
    const {saved,manifest}=await header(projectId);
    if(saved.version!==LEGACY)for(const s of manifest.segments)await segment(s);
    return {ok:true,projectId,sha256:saved.sha256,byteLength:manifest.byteLength??new TextEncoder().encode(saved.content).byteLength,savedAt:saved.savedAt,durable:true,designRunIds:manifest.designRunIds??manifest.reports.map(([id])=>id),interruptedJobs:manifest.interruptedJobs||[]};
  }
  async function read(projectId){
    const {saved,manifest}=await header(projectId);
    if(saved.version===LEGACY){budget?.reserve(readOwner,retainedBytes(manifest));return {bundle:manifest,sha256:saved.sha256,savedAt:saved.savedAt};}
    const bundle={version:WORKFLOW_CHECKPOINT_VERSION,projectId,catalog:{version:manifest.catalogVersion,analyses:[],designs:[]},reports:[]};let retained=4096;
    try{
      for(const s of manifest.segments){
        const decoded=await segment(s,retained);
        retained=decoded.retained;
        attachSegment(bundle,s,decoded.value);
      }
      budget?.reserve(readOwner, Math.max(retained, retainedBytes(bundle)));
      return {bundle,sha256:saved.sha256,byteLength:manifest.byteLength,savedAt:saved.savedAt};
    }catch(error){budget?.release(readOwner);throw error;}
  }
  async function save(projectId,bundle){
    if(typeof projectId!=='string'||!projectId.trim())throw failure('PROJECT_ID_REQUIRED');
    if (projectId.startsWith('p21:segment:[')) throw failure('CHECKPOINT_PROJECT_ID_RESERVED');
    const generation=globalThis.crypto?.randomUUID?.()||sha256(JSON.stringify({time:Date.now(),random:Math.random()})),savedAt=new Date().toISOString();
    const {rows, partitioned} = partitionRows(segmentsFor(bundle));
    const version = partitioned ? PARTITIONED_CHECKPOINT_VERSION : WORKFLOW_CHECKPOINT_VERSION;
    const manifest={version,projectId,catalogVersion:bundle.catalog.version,segments:[],byteLength:0,designRunIds:bundle.reports.map(([id])=>id),interruptedJobs:bundle.interruptedJobs||[]};
    function encode(row,index){
      const decoded = {bytes:0};
      const characters = checkpointJsonLength(row.value, new Set(), false, decoded);
      if (!Number.isSafeInteger(characters) || characters > PART_CHARS) throw failure('CHECKPOINT_SEGMENT_LIMIT');
      const retained = decoded.bytes;
      reserve(characters*12+retained+4096);
      const content=JSON.stringify(row.value),key=`p21:segment:${JSON.stringify([projectId,generation,index])}`;
      if (content.length !== characters) throw failure('CHECKPOINT_JSON_INVALID');
      const part = row.kind ? {kind:row.kind,part:row.part,parts:row.parts} : {};
      manifest.segments.push({key,path:row.path,sha256:sha256(content),characters,retainedBytes:retained,...part});
      manifest.byteLength+=new TextEncoder().encode(content).byteLength;
      return {key,value:{content}};
    }
    function finish(){validateSegments(manifest);const content=JSON.stringify(manifest);return {version,content,sha256:sha256(content),savedAt};}
    let saved;
    if(storage){
      // Test adapters publish the manifest last. Production uses one atomic IDB transaction.
      const previous=previousSegments(await storage.get(projectId), projectId);
      const staged = [];
      try {
        for (let i = 0; i < rows.length; i++) {
          const item = encode(rows[i], i);
          staged.push(item.key);
          await storage.put(item.key, item.value);
          release();
        }
        saved = finish();
        await storage.put(projectId, saved);
      } catch (error) {
        if (storage.delete) for (const key of staged) await storage.delete(key);
        throw error;
      } finally { release(); }
      if(storage.delete) for(const s of previous) await storage.delete(s.key);
    }else{
      const db=await database();
      try{await new Promise((resolve,reject)=>{
        const tx=db.transaction('checkpoints','readwrite'),store=tx.objectStore('checkpoints');let index=0,cause;
        tx.oncomplete=resolve;tx.onerror=()=>{};tx.onabort=()=>reject(cause||failure('CHECKPOINT_STORAGE_TRANSACTION_ABORTED'));
        const previous=store.get(projectId);
        previous.onsuccess=()=>{
          try{for(const s of previousSegments(previous.result, projectId))store.delete(s.key);next();}
          catch(error){cause=error;tx.abort();}
        };
        function next(){
          release();
          try{
            if(index===rows.length){saved=finish();store.put(saved,projectId);return;}
            const item=encode(rows[index],index++);store.put(item.value,item.key).onsuccess=next;
          }catch(error){cause=error;tx.abort();}
        }
      });}finally{release();db.close();}
    }
    const verified=await inspect(projectId);
    if(verified.sha256!==saved.sha256)throw failure('CHECKPOINT_READBACK_MISMATCH');
    return verified;
  }
  async function matches(projectId,bundle){
    const {saved,manifest}=await header(projectId);
    if(saved.version===LEGACY)return {matches:sha256(JSON.stringify(manifest.catalog))===sha256(JSON.stringify(bundle.catalog))&&sha256(JSON.stringify(manifest.reports))===sha256(JSON.stringify(bundle.reports)),sha256:saved.sha256};
    const current=segmentsFor({...bundle,modelBook:null,inputIdentity:null}).filter(r=>['catalog','reports','practical','inputHistory','rcService','rcSplice'].includes(r.path[0]));
    const rows = saved.version === PARTITIONED_CHECKPOINT_VERSION ? partitionRows(current).rows : current;
    const expected=manifest.segments.filter(s=>['catalog','reports','practical','inputHistory','rcService','rcSplice'].includes(s.path[0]));
    if(rows.length!==expected.length)return {matches:false};
    for(let i=0;i<rows.length;i++){
      const row=rows[i],s=expected[i];if(JSON.stringify(row.path)!==JSON.stringify(s.path)||row.part!==s.part||row.parts!==s.parts||row.kind!==s.kind)return {matches:false};
      reserve(checkpointJsonLength(row.value)*12+4096);
      try{if(sha256(JSON.stringify(row.value))!==s.sha256)return {matches:false};}finally{release();}
      await segment(s);
    }
    return {matches:true,sha256:saved.sha256};
  }
  return {save:(...args)=>operations.run(()=>save(...args)),read:(...args)=>operations.run(()=>read(...args)),inspect:(...args)=>operations.run(()=>inspect(...args)),matches:(...args)=>operations.run(()=>matches(...args)),releaseRead:()=>budget?.release(readOwner)};
}
