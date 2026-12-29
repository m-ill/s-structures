"""Recheck raw DEFLATE, deterministic ZIP writing and member cache isolation."""
import io
from pathlib import Path
import random
import runpy
import zipfile
import zlib

codec = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools' / 'publication_zip.py'))
reparse, write_member = codec['reparse'], codec['write_member']
runtime, cache = {}, {}
rng = random.Random(39)
mixed = b''.join(rng.choice([b'const ', b'function ', b'form ', b'value=', b'let ', b'get ', b'\n', b'x=1;'])
                 + str(rng.randrange(96)).encode() for _ in range(1400))
samples = [b'', b'a', b'a'*950, b'a'*8000, bytes(range(256))*199, mixed, mixed+mixed[:258]*2,
           rng.randbytes(4000), rng.randbytes(65000), mixed*14]
samples.extend(rng.randbytes(9)*35 + rng.randbytes(95) + mixed[:n]
               for n in (640,1000,3110,5990))
hits = 0
for sample in samples:
    for strategy in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED, zlib.Z_FIXED):
        stream = zlib.compressobj(9, zlib.DEFLATED, -15, 8, strategy)
        packed = stream.compress(sample)+stream.flush()
        out = reparse(sample,packed)
        reader = zlib.decompressobj(-15)
        if len(out)>len(packed) or reader.decompress(out)!=sample or not reader.eof or reader.unused_data:
            raise ValueError('raw stream mismatch')
        if reparse(sample,packed)!=out:
            raise ValueError('nondeterminism')
        if len(out)<len(packed):
            hits += 1
if not hits:
    raise ValueError('no candidate tested')
runtime['main.js'] = mixed
def pack(rows):
    output = io.BytesIO()
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as z:
        for name,data in rows.items():
            info = zipfile.ZipInfo(name)
            info.compress_type = 8
            write_member(z, info, data, runtime, cache)
    with zipfile.ZipFile(output) as z:
        if z.testzip() is not None or z.namelist()!=list(rows):
            raise ValueError('invalid archive')
        for name, original in rows.items():
            if z.getinfo(name).compress_type != 8 or z.read(name)!=original:
                raise ValueError('archive mismatch')
    return output.getvalue()
rows = {'main.js':mixed, 'evidence.json':mixed*6, 'table.csv':mixed*7,
        'table.html':mixed*7, 'report.pdf':rng.randbytes(40000), 'empty.txt':b''}
if pack(rows)!=pack(rows):
    raise ValueError('archive differs on reuse')
# Shared cache must not shadow evidence of the same name with other data.
pack({'main.js':mixed[::-1]})
print('passed',len(samples)*3,'raw cases,',hits,'improvements, 3 archive checks')
