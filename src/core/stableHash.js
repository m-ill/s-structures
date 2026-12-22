export function stableHash(value, options = {}) {
  const normalized = canonicalValue(value);
  if (isOmitted(normalized)) throw new TypeError('Stable hash input must be JSON-serializable.');
  const {push, finish} = createByteHasher();
  const writer = writeCanonical(normalized, utf8Sink(push, options?.onBytes));
  writer.next(); // synchronous mode has no yield points
  return finish();
}

// Use the same canonical bytes and digest as stableHash. Long UI publications
// can yield between blocks without copying or retaining a second JSON document.
export function cooperativeStableHash(value, options = {}) {
  return hashInTurns(value, options);
}

async function hashInTurns(value, {signal, onBytes, yieldControl, throwIfCancelled}) {
  signal?.throwIfAborted();
  throwIfCancelled?.();
  const normalized = canonicalValue(value);
  if (isOmitted(normalized)) throw new TypeError('Stable hash input must be JSON-serializable.');
  const {push, finish} = createByteHasher();
  const writer = writeCanonical(normalized, utf8Sink(push, onBytes), 128 * 1024);
  let lastYield = performance.now();
  for (const bytes of writer) {
    if (performance.now() - lastYield >= 9) {
      if (yieldControl) await yieldControl(bytes);
      // A boosted scheduler.yield continuation can repeatedly outrank
      // animation frames in Chromium. Use a normal task on the UI thread.
      else if (typeof document === 'undefined' && globalThis.scheduler?.yield) await globalThis.scheduler.yield();
      else await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
    signal?.throwIfAborted();
    throwIfCancelled?.();
  }
  signal?.throwIfAborted();
  throwIfCancelled?.();
  return finish();
}

function canonicalValue(value) {
  let seen;
  while (value !== null && typeof value === 'object' && typeof value.toJSON === 'function') {
    seen ||= new Set();
    if (seen.has(value)) throw new TypeError('Stable hash input must not contain circular toJSON references.');
    seen.add(value);
    value = value.toJSON();
  }
  return value;
}

function isOmitted(value) {
  const type = typeof value;
  return type === 'undefined' || type === 'function' || type === 'symbol';
}

const CANONICAL_CHUNK_UNITS = 4096;

function utf8Sink(push, onBytes) {
  let processed = 0;
  let encoder, buffer;
  // push consumes each view synchronously. Keep the buffer private to this
  // writer so nested calls and concurrent publications can never share it.
  function encode(text) {
    if (buffer) {
      const {read, written} = encoder.encodeInto(text, buffer);
      if (read === text.length) return written === buffer.length ? buffer : buffer.subarray(0, written);
    } else {
      // A full block can end one code unit early to keep a surrogate pair intact.
      if (text.length < CANONICAL_CHUNK_UNITS - 1 || typeof TextEncoder !== 'function'
          || typeof TextEncoder.prototype?.encodeInto !== 'function') return utf8Bytes(text);
      encoder = new TextEncoder();
    }
    // Encode the whole block on the first write or when UTF-8 needs more room.
    buffer = encoder.encode(text);
    return buffer;
  }
  return text => {
    const bytes = encode(text);
    push(bytes);
    processed += bytes.length;
    onBytes?.(processed);
    return processed;
  };
}

// Most result rows have only a few fields. Sort those key lists in place
// without allocating a general-purpose sort workspace for every record.
function orderedKeys(value) {
  const keys = Object.keys(value);
  if (keys.length > 16) return keys.sort();
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    let j = i;
    while (j && keys[j - 1] > k) {
      keys[j] = keys[j - 1];
      j--;
    }
    keys[j] = k;
  }
  return keys;
}

// A single bounded writer avoids resuming every ancestor generator for each
// punctuation token in a deeply nested analysis result.
function* writeCanonical(root, writeChunk, quantum = Infinity) {
  let nextBoundary = quantum;
  const stack = new Set();
  let pending = '';
  let processed = 0;
  function flush(end) {
    processed = writeChunk(pending.slice(0, end));
    pending = pending.slice(end);
  }
  function append(token) {
    pending += token;
    while (pending.length >= CANONICAL_CHUNK_UNITS) {
      let end = CANONICAL_CHUNK_UNITS;
      const last = pending.charCodeAt(end - 1), next = pending.charCodeAt(end);
      if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end--;
      flush(end);
    }
  }
  function quoted(value) {
    if (value.length <= CANONICAL_CHUNK_UNITS) return append(JSON.stringify(value));
    append('"');
    for (let start = 0; start < value.length;) {
      let end = Math.min(start + CANONICAL_CHUNK_UNITS, value.length);
      const last = value.charCodeAt(end - 1), next = value.charCodeAt(end);
      if (end < value.length && last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end--;
      append(JSON.stringify(value.slice(start, end)).slice(1, -1));
      start = end;
    }
    append('"');
  }
  // Short field names recur across thousands of member records. Cache only
  // their JSON spelling, after the first block, with fixed bounds per writer.
  let quotedKeys;
  function writeKey(name) {
    if (!processed || typeof name !== 'string' || name.length > 64) {
      quoted(name);
      append(':');
      return;
    }
    quotedKeys ||= new Map();
    let token = quotedKeys.get(name);
    if (token === undefined) {
      token = JSON.stringify(name) + ':';
      if (quotedKeys.size < 128) quotedKeys.set(name, token);
    }
    append(token);
  }
  // Only nested containers need a traversal frame. Yield at real work
  // boundaries, not at every JSON token in large arrays of numeric results.
  function writeScalar(value) {
    if (value === null) { append('null'); return true; }
    const type = typeof value;
    if (type === 'string') { quoted(value); return true; }
    if (type === 'number') { append(Number.isFinite(value) ? String(value) : 'null'); return true; }
    if (type === 'boolean') { append(value ? 'true' : 'false'); return true; }
    if (type === 'bigint') throw new TypeError('Stable hash input must not contain BigInt values.');
    return false;
  }
  // Real reports contain large arrays of short records. A single explicit
  // path keeps their traversal off the JS call stack in both writer modes.
  const frames = [];
  function enter(value) {
    if (stack.has(value)) throw new TypeError('Stable hash input must not contain circular references.');
    stack.add(value);
    const array = Array.isArray(value);
    append(array ? '[' : '{');
    const keys = array ? null : orderedKeys(value);
    // Plain arrays can be indexed without allocating a next() result per item.
    // Use the declared iterator for custom arrays, including its cleanup path.
    let iterator = null;
    if (array) {
      const read = value[Symbol.iterator];
      if (read !== Array.prototype.values) {
        iterator = Reflect.apply(read, value, []);
        if (!iterator) throw new TypeError('Invalid array iterator.');
      }
    }
    frames.push({ value, array, keys, index: 0, iterator, first: true });
  }
  if (!writeScalar(root)) enter(root);
  try {
    while (frames.length) {
      const frame = frames[frames.length - 1];
      let value, done;
      if (frame.iterator) ({ value, done } = frame.iterator.next());
      else {
        const list = frame.array ? frame.value : frame.keys;
        done = !(frame.index < list.length);
        if (!done) value = list[frame.index++];
      }
      if (done) {
        append(frame.array ? ']' : '}');
        stack.delete(frame.value);
        frames.pop();
      } else {
        let item = canonicalValue(frame.array ? value : frame.value[value]);
        if (isOmitted(item)) {
          if (!frame.array) continue;
          item = null;
        }
        if (!frame.first) append(',');
        frame.first = false;
        if (!frame.array) writeKey(value);
        if (!writeScalar(item)) enter(item);
      }
      if (processed >= nextBoundary) {
        nextBoundary = processed + quantum;
        yield processed;
      }
    }
  } finally {
    // Match for-of cleanup on cancellation or an invalid nested value.
    while (frames.length) frames.pop().iterator?.return?.();
  }
  if (pending) flush(pending.length);
}

export function stableStringify(value) {
  const normalized = canonicalValue(value);
  if (isOmitted(normalized)) return undefined;
  const chunks = [];
  writeCanonical(normalized, text => chunks.push(text)).next();
  return chunks.join('');
}

export function sha256(value) {
  return hashByteChunks(utf8Chunks(String(value)));
}

function* utf8Chunks(value) {
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + 4096, value.length);
    const last = value.charCodeAt(end - 1), next = value.charCodeAt(end);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end--;
    yield utf8Bytes(value.slice(start, end));
    start = end;
  }
}

export function sha256Bytes(value) {
  return hashByteChunks([value instanceof Uint8Array ? value : new Uint8Array(value)]);
}

function hashByteChunks(chunks) {
  const {push, finish} = createByteHasher();
  for (const bytes of chunks) push(bytes);
  return finish();
}

// Node supplies a streaming implementation. Browsers and isolated environments
// without a built-in module loader use the same bounded UTF-8 blocks below.
const createNodeHash = globalThis.process?.getBuiltinModule?.('node:crypto')?.createHash;

function createByteHasher() {
  if (createNodeHash) {
    const hash = createNodeHash('sha256');
    return { push(bytes) { hash.update(bytes); }, finish() { return hash.digest('hex'); } };
  }
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);

  function compress(view, blockOffset) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(blockOffset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const x = words[index - 15];
      const y = words[index - 2];
      const s0 = rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3);
      const s1 = rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10);
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = state;
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + SHA256_CONSTANTS[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }

  const carry = new Uint8Array(64);
  const carryView = new DataView(carry.buffer);
  let used = 0, length = 0;
  function push(bytes) {
    length += bytes.length;
    let offset = 0;
    if (used) {
      const take = Math.min(64 - used, bytes.length);
      carry.set(bytes.subarray(0, take), used);
      used += take; offset += take;
      if (used === 64) { compress(carryView, 0); used = 0; }
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (; offset + 64 <= bytes.length; offset += 64) compress(view, offset);
    if (offset < bytes.length) {
      carry.set(bytes.subarray(offset), used);
      used += bytes.length - offset;
    }
  }
  return {push, finish};
  function finish() {
    // Only carry and final padding are retained, independent of input size.
    const tail = new Uint8Array(used < 56 ? 64 : 128);
    tail.set(carry.subarray(0, used)); tail[used] = 0x80;
    const tailView = new DataView(tail.buffer), bitLength = length * 8;
    tailView.setUint32(tail.length - 8, Math.floor(bitLength / 0x100000000), false);
    tailView.setUint32(tail.length - 4, bitLength >>> 0, false);
    for (let offset = 0; offset < tail.length; offset += 64) compress(tailView, offset);

    return [...state].map((word) => word.toString(16).padStart(8, '0')).join('');
  }
}

function rotateRight(value, count) {
  return (value >>> count) | (value << (32 - count));
}

function utf8Bytes(value) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(value);
  const bytes = [];
  for (const character of value) {
    const rawPoint = character.codePointAt(0);
    const point = rawPoint >= 0xd800 && rawPoint <= 0xdfff ? 0xfffd : rawPoint;
    if (point <= 0x7f) bytes.push(point);
    else if (point <= 0x7ff) bytes.push(0xc0 | (point >>> 6), 0x80 | (point & 0x3f));
    else if (point <= 0xffff) bytes.push(0xe0 | (point >>> 12), 0x80 | ((point >>> 6) & 0x3f), 0x80 | (point & 0x3f));
    else bytes.push(0xf0 | (point >>> 18), 0x80 | ((point >>> 12) & 0x3f), 0x80 | ((point >>> 6) & 0x3f), 0x80 | (point & 0x3f));
  }
  return Uint8Array.from(bytes);
}

const SHA256_CONSTANTS = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
