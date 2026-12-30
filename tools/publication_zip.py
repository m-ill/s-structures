"""Lossless ZIP members. The opt-in release builder also tries Zopfli."""
import os
import zlib
from itertools import groupby
from heapq import heapify, heappop, heapreplace


# Start with zlib's dynamic Huffman header and look for a cheaper sequence of
# equivalent literals and copies (RFC 1951 sections 3.2.2, 3.2.5, 3.2.7).
# Only called on streams just produced here, never on downloaded ZIP input.
def ranges(extra, first):
    base, symbol = [], [0] * first
    for code, bits in enumerate(extra):
        base.append(len(symbol))
        symbol.extend([code] * (1 << bits))
    return base, symbol


L_EXTRA = [0] * 8 + [i for i in range(1, 6) for _ in range(4)] + [0]
D_EXTRA = [0] * 4 + [i for i in range(1, 14) for _ in range(2)]
L_BASE, L_CODE = ranges(L_EXTRA, 3)
L_BASE[-1], L_CODE[258] = 258, 28  # 285, never the unused top value of 284
D_BASE, D_CODE = ranges(D_EXTRA, 1)


def codes(widths):
    """Canonical codes, reversed for writing to a low-bit-first stream."""
    result = [0] * len(widths)
    code = 0
    for n in range(1, max(widths) + 1):
        code *= 2
        for k, width in enumerate(widths):
            if width == n:
                result[k] = int(f'{code:0{n}b}'[::-1], 2)
                code += 1
    return result


def dynamic_header(raw, offset=0):
    bit = 3 + offset

    def read(n):
        nonlocal bit
        j = bit // 8
        value = int.from_bytes(raw[j:j+3], 'little') >> (bit % 8)
        bit += n
        return value & ((1 << n) - 1)

    nl, nd, nc = 257 + read(5), 1 + read(5), 4 + read(4)
    widths = [0] * 19
    for k in [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][:nc]:
        widths[k] = read(3)
    table = {(w, v): k for k, (w, v) in enumerate(zip(widths, codes(widths))) if w}
    values = []
    while len(values) < nl + nd:
        v = 0
        for n in range(1, 8):
            v |= read(1) << (n - 1)
            if (n, v) in table:
                k = table[n, v]
                break
        else:
            raise ValueError('Invalid zlib header')
        if k < 16:
            values.append(k)
        elif k == 16:
            values.extend([values[-1]] * (3 + read(2)))
        elif k == 17:
            values.extend([0] * (3 + read(3)))
        else:
            values.extend([0] * (11 + read(7)))
    return bit, values[:nl] + [0] * (286 - nl), values[nl:] + [0] * (30 - nd)


def huffman(weights, limit=15):
    # Deterministic length-limited tree. Rescale positive frequencies if
    # an extremely skewed member would exceed RFC 1951's depth limit.
    weights = list(weights)
    if sum(bool(x) for x in weights) < 2:
        weights[:2] = [max(1, w) for w in weights[:2]]
    size = len(weights)
    while True:
        heap = [(w, i) for i, w in enumerate(weights) if w]
        heapify(heap)
        parent = [0] * (size+len(heap)-1)
        for k in range(size, len(parent)):
            a, i = heappop(heap)
            b, j = heap[0]
            parent[i] = parent[j] = k
            heapreplace(heap, (a+b, k))
        levels = [0]*len(parent)
        for i in range(len(parent)-2, -1, -1):
            if parent[i]:
                levels[i] = levels[parent[i]]+1
        if max(levels) <= limit:
            return levels[:size]
        weights = [(v+1)//2 for v in weights]


def grouped(weights, tol):
    out=list(weights)
    n=max(i for i,x in enumerate(weights) if x)+1
    i=0
    while i<n:
        if i+4<=n and not any(weights[i:i+4]):
            while i<n and weights[i]==0:
                i+=1
            continue
        j=i+1
        lo=hi=weights[i]
        while j<n:
            a=weights[j]
            lo,hi=min(lo,a),max(hi,a)
            if hi-lo>tol or (not a and not any(weights[j:j+4])):
                break
            j+=1
        if j-i>=4:
            avg=max(1,round(sum(weights[i:j])/(j-i)))
            out[i:j]=[avg]*(j-i)
        i=j
    return out


def new_header(lit, dist):
    # Run lengths of the code widths. 16 repeats the previous code,
    # 17 and 18 encode short and long sequences of zeros.
    order = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]
    L = max(i for i,v in enumerate(lit) if v)+1
    D = max(i for i,v in enumerate(dist) if v)+1
    seq = []
    for code, group in groupby(lit[:L]+dist[:D]):
        count = len(list(group))
        if code:
            count -= 1
            seq.append((code,0,0))
        while count >= 3:
            if code:
                sym, start, bits = 16, 3, 2
            elif count < 11:
                sym, start, bits = 17, 3, 3
            else:
                sym, start, bits = 18, 11, 7
            v = min(count-start, (1<<bits)-1)
            seq.append((sym, v, bits))
            count -= v+start
        seq.extend([(code,0,0)]*count)
    freq = [0]*19
    for sym, _, _ in seq:
        freq[sym] += 1
    tree = huffman(freq,7)
    enc = codes(tree)
    count = max(4, max(i for i,s in enumerate(order) if tree[s])+1)
    parts = [(5,3),(L-257,5),(D-1,5),(count-4,4)]
    parts += [(tree[s],3) for s in order[:count]]
    parts += [(enc[s]+(v<<tree[s]), tree[s]+bits) for s,v,bits in seq]
    return parts


def reparse_block(data, raw, begin, start, ll, dd, budget, chain, rebuild):
    # Prefix bytes contribute match candidates, never output tokens.
    n = len(data)
    impossible = 1 << 28
    # A large block can introduce symbols only under a fresh header.
    missing = 14 if rebuild else impossible
    lit = [w or missing for w in ll[:256]]
    lengths = [0] * 3 + [(ll[257 + c] or missing) + L_EXTRA[c] for c in L_CODE[3:259]]
    distances = [(w or (8 if rebuild else impossible)) + e for w, e in zip(dd, D_EXTRA)]
    last, prev = {}, [-1] * n
    for i in range(n - 2):
        key = data[i:i+3]
        prev[i] = last.get(key, -1)
        last[key] = i
    del last

    # Minimum suffix cost over the candidates examined. Try the most
    # recent occurrences of each triple within the 32 KiB history window.
    cost, path = [0] * (n + 1), [None] * n
    for i in range(n - 1, begin - 1, -1):
        best = lit[data[i]] + cost[i+1]
        j = prev[i]
        if j >= 0:
            longest, end = 2, min(n - i, 258)
            stop = max(i - 32768, 0)
            for _ in range(chain):
                if j < stop:
                    break
                dist = i - j
                d = distances[D_CODE[dist]]
                if d < impossible and data[i+longest] == data[j+longest]:
                    k = 3
                    while k < end and data[i+k] == data[j+k]:
                        k += 1
                    for size in range(longest + 1, k + 1):
                        bits = d + lengths[size] + cost[i+size]
                        if bits < best:
                            best, path[i] = bits, (size, dist)
                    if k == end:
                        break
                    if k > longest:
                        longest = k
                j = prev[j]
        cost[i] = best
    old = start+cost[begin]+ll[256]
    if old >= impossible:
        return None
    i, extra = begin, 0
    fl, fd = [0]*286, [0]*30
    fl[256] = 1
    while i < n:
        if path[i]:
            length, dist = path[i]
            l, d = L_CODE[length], D_CODE[dist]
            fl[l+257] += 1
            fd[d] += 1
            extra += L_EXTRA[l]+D_EXTRA[d]
            i += length
        else:
            fl[data[i]] += 1
            i += 1
    def trial(f):
        a,b=huffman(f),huffman(fd)
        head=new_header(a,b)
        value=(sum(w for _,w in head)+extra+sum(w*v for w,v in zip(a,fl))+sum(w*v for w,v in zip(b,fd)))
        return value,a,b,head
    new,ll2,dd2,header=min([trial(fl)]+[trial(grouped(fl,t))for t in (1,2,3)],key=lambda t:t[0])
    if rebuild and (any(f and not w for f,w in zip(fl,ll)) or any(f and not w for f,w in zip(fd,dd))):
        old = impossible
    size = min(old, new)
    if size > budget:
        return None
    if new < old:
        ll, dd = ll2, dd2
        out = bytearray()
        bits = word = 0
    else:
        out = bytearray(raw[:start//8])
        bits = start % 8
        word = raw[start//8] & ((1 << bits) - 1)
    lc, dc = codes(ll), codes(dd)

    def put(value, width):
        nonlocal bits, word
        word |= value << bits
        bits += width
        while bits >= 8:
            out.append(word & 255)
            word >>= 8
            bits -= 8

    if new < old:
        for value, width in header:
            put(value, width)
    i = begin
    while i < n:
        if path[i]:
            length, dist = path[i]
            l, d = L_CODE[length], D_CODE[dist]
            put(lc[l+257], ll[l+257])
            put(length - L_BASE[l], L_EXTRA[l])
            put(dc[d], dd[d])
            put(dist - D_BASE[d], D_EXTRA[d])
            i += length
        else:
            put(lc[data[i]], ll[data[i]])
            i += 1
    put(lc[256], ll[256])
    if bits:
        out.append(word)
    if len(out) != (size+7)//8:
        raise ValueError('DEFLATE bit count mismatch')
    return out, size


def verify(out, data):
    check = zlib.decompressobj(-15)
    if check.decompress(out, len(data)+1) != data or not check.eof or check.unused_data:
        raise ValueError('Invalid DEFLATE candidate')
    return bytes(out)


def reparse(data, raw):
    n = len(data)
    if not 1024 <= n <= 96 * 1024 or (raw[0] & 7) != 5 or len(raw) * 8 < n:
        return raw
    start, ll, dd = dynamic_header(raw)
    result = reparse_block(data, raw, 0, start, ll, dd, (len(raw)-1)*8, 24, False)
    return verify(result[0], data) if result else raw


def decoder(widths):
    """Look up only zlib-generated codes, with at most 15 bits."""
    k = max(widths)
    t = [None] * (1 << k)
    for c, (v, b) in enumerate(zip(codes(widths), widths)):
        if b:
            t[v::1 << b] = [(c, b)] * (1 << (k - b))
    return t, (1 << k) - 1


def blocksize(raw, bit, ll, dd):
    """Count represented bytes without materializing a second expanded stream."""
    lt, lm = decoder(ll)
    dt, dm = decoder(dd)
    n = 0
    while True:
        # A length/distance pair needs at most 15 + 5 + 15 bits to
        # identify both codes. Skip the distance payload after that.
        j = bit // 8
        v = int.from_bytes(raw[j:j+6], 'little') >> (bit % 8)
        k, b = lt[v & lm]
        bit += b
        if k < 256:
            n += 1
        elif k == 256:
            return n, bit
        else:
            k -= 257
            e = L_EXTRA[k]
            n += L_BASE[k] + ((v >> b) & ((1 << e) - 1))
            l, r = dt[(v >> (b + e)) & dm]
            bit += e + r + D_EXTRA[l]


def take(raw, start, end):
    # Isolate a block whose first and last bytes may overlap neighbours.
    word = int.from_bytes(raw[start//8:(end+7)//8], 'little') >> (start % 8)
    return (word & ((1 << (end-start)) - 1)).to_bytes((end-start+7)//8, 'little')


def optimize(data, raw, chain=16, maxblock=180000):
    """Keep each original block boundary and history. Stored blocks require byte alignment."""
    out = bytearray()
    tail = bit = at = 0
    while True:
        x = raw[bit//8:bit//8+2]
        tag = (int.from_bytes(x, 'little') >> (bit % 8)) & 7
        if tag < 2:
            return raw  # Leave streams containing stored blocks intact.
        if tag & 4:
            pos, ll, dd = dynamic_header(raw, bit)
        else:
            # RFC 1951 section 3.2.6, including the unused fixed codes.
            pos, ll, dd = bit + 3, [8]*144 + [9]*112 + [7]*24 + [8]*8, [5]*32
        n, end = blocksize(raw, pos, ll, dd)
        bits = end - bit
        buf = take(raw, bit, end)
        if 1024 <= n <= maxblock and bits >= n:
            start = max(0, at - 32768)
            block = reparse_block(data[start:at+n], buf, at-start, pos-bit, ll, dd, bits-1, chain, True)
            if block:
                buf, bits = block
                buf[0] = (buf[0] & 254) | (tag & 1)  # Preserve BFINAL.
        # Rejoin without padding between Huffman blocks.
        if tail:
            word = out.pop() | (int.from_bytes(buf, 'little') << tail)
            bits += tail
            buf = word.to_bytes((bits+7)//8, 'little')
        out.extend(buf)
        tail = bits % 8
        bit = end
        at += n
        if tag & 1:
            break
    if at != len(data) or (bit+7)//8 != len(raw):
        raise ValueError('Incorrect DEFLATE block coverage')
    if len(out) >= len(raw):
        return raw
    return verify(out, data)


class Precompressed:
    """Write in one call. zipfile still owns the CRC, sizes and ZIP framing."""
    def __init__(self, data, raw):
        self.data, self.raw = data, raw

    def compress(self, data):
        if data != self.data:
            raise ValueError('Unexpected member chunk')
        self.data = None
        return self.raw

    def flush(self):
        return b''


def write_member(z, info, data, runtime, shared_streams):
    """Use the smallest verified representation and keep the usual ZIP format."""
    name = info.filename
    # Use identical bytes once for files shared by runtime and source.
    shared = runtime.get(name) is data and 1024 <= len(data) <= 96 * 1024
    # The optional source ZIP contains the complete scripts, regression
    # samples and review notes. Apply the same bounded, lossless pass as
    # runtime members without retaining these single-use streams.
    source_text = (not shared and 1024 <= len(data) <= 96 * 1024
                   and name.startswith(('docs/', 'tests/', 'tools/', 'verification/'))
                   and name.endswith(('.py', '.mjs', '.js', '.md', '.yml', '.html', '.txt',
                                      '.css', '.ts', '.csv', '.json', '.ps1', '.svg')))
    table = len(data) >= 32 * 1024 and name.endswith(('.json', '.csv', '.html'))
    pdf = len(data) >= 32 * 1024 and name.endswith('.pdf')
    large = 96 * 1024 < len(data) <= 3 * 1024 * 1024 and name.endswith(
        ('.js', '.json', '.csv', '.html', '.md', '.ttf', '.wasm'))
    cache = shared or (large and runtime.get(name) is data)
    if not (cache or source_text or table or pdf or large):
        z.writestr(info, data, compresslevel=9)
        return
    raw = shared_streams.get(name) if cache else None
    if raw is None:
        def encode(memory=8, strategy=zlib.Z_DEFAULT_STRATEGY):
            stream = zlib.compressobj(9, zlib.DEFLATED, -15, memory, strategy)
            return stream.compress(data) + stream.flush()

        raw = encode()
        if table:
            for mem in (8, 6):
                raw = min(raw, encode(mem, zlib.Z_FILTERED), key=len)
            raw = min(raw, encode(6), key=len)
        elif pdf:
            raw = min(raw, encode(7), key=len)
        if shared or source_text:
            raw = reparse(data, raw)
        if large and len(raw) * 8 >= len(data):
            for mem, strategy in ((9, 0), (9, 1), (6, 0), (6, 1)):
                if not table or mem == 9:
                    raw = min(raw, encode(mem, strategy), key=len)
            raw = optimize(data, raw)
        # Compression runs only in the publication job. Readers need no
        # codec or extra files. Bound the work to larger text/font streams
        # and compare against the original lossless result member by member.
        if (os.environ.get('SSTRUCTURES_PACK_ZOPFLI') == '1'
                and 16 * 1024 <= len(data) <= 3 * 1024**2
                and len(raw) * 15 >= len(data)
                and name.endswith(('.js', '.mjs', '.py', '.md', '.json', '.html',
                                   '.txt', '.ttf', '.css', '.csv', '.yml', '.svg'))):
            import zopfli.zlib as encoder
            candidate = encoder.compress(data, numiterations=3)[2:-4]
            if len(candidate) < len(raw):
                raw = verify(candidate, data)
        if cache:
            shared_streams[name] = raw
    # Streams come only from zlib or a byte-verified re-encoding above.
    # zipfile has no public strategy argument. Leave its own encoder in
    # place on implementations without the CPython hook.
    if hasattr(info, '_compresslevel'):
        info._compresslevel = 9
    with z.open(info, 'w') as member:
        if hasattr(member, '_compressor'):
            member._compressor = Precompressed(data, raw)
        member.write(data)
