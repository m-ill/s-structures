"""Lossless size reduction for the publication bundles, using only the standard library."""
import zlib


# Keep zlib's own dynamic Huffman header and look for a cheaper sequence of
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


def dynamic_header(raw):
    bit = 3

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


def reparse(data, raw):
    # One final dynamic block. Bound memory and skip highly repetitive inputs.
    n = len(data)
    if not 1024 <= n <= 96 * 1024 or (raw[0] & 7) != 5 or len(raw) * 8 < n:
        return raw
    start, ll, dd = dynamic_header(raw)
    # Missing codes cannot be introduced. Impossible exceeds all viable costs.
    impossible = 1 << 28
    lit = [w or impossible for w in ll[:256]]
    lengths = [0] * 3 + [(ll[257 + c] or impossible) + L_EXTRA[c] for c in L_CODE[3:259]]
    distances = [(w or impossible) + e for w, e in zip(dd, D_EXTRA)]
    last, prev = {}, [-1] * n
    for i in range(n - 2):
        key = data[i:i+3]
        prev[i] = last.get(key, -1)
        last[key] = i
    del last

    # Minimum suffix cost over the candidates examined. Try the 24 most
    # recent occurrences of each triple within the 32 KiB history window.
    cost, path = [0] * (n + 1), [None] * n
    for i in range(n - 1, -1, -1):
        best = lit[data[i]] + cost[i+1]
        j = prev[i]
        if j >= 0:
            longest, end = 2, min(n - i, 258)
            stop = max(i - 32768, 0)
            for _ in range(24):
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
    if start + cost[0] + ll[256] > (len(raw) - 1) * 8:
        return raw

    lc, dc = codes(ll), codes(dd)
    out = bytearray(raw[:start//8])
    bits = start % 8
    word = raw[start//8] & ((1 << bits) - 1)

    def put(value, width):
        nonlocal bits, word
        word |= value << bits
        bits += width
        while bits >= 8:
            out.append(word & 255)
            word >>= 8
            bits -= 8

    i = 0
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
    check = zlib.decompressobj(-15)
    if len(out) >= len(raw) or check.decompress(out, n+1) != data or not check.eof or check.unused_data:
        raise ValueError('Invalid DEFLATE candidate')
    return bytes(out)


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
    if not (shared or source_text or table or pdf):
        z.writestr(info, data, compresslevel=9)
        return
    raw = shared_streams.get(name) if shared else None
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
        if shared:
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
