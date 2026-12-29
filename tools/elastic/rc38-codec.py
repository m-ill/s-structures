"""Quantized cut actions and intervals for the two independent solvers.

Each instance binds a trial tag, exact row counts and physical scales.
"""
import base64
from types import SimpleNamespace
import struct
import zlib


def codec(A, TAG, EXPECTED_DIRECT, EXPECTED_SWAY, SCALE, DIVISOR):
    V, need = A["V"], A["need"]
    METHODS = ("direct", "sway")
    EXPECTED = 57600 + 2 * (EXPECTED_DIRECT + EXPECTED_SWAY)

    def ordered(state, cases, model):
        names = dict(ends=sorted(m["id"] for m in model["members"]),
                     supports=sorted(n["id"] for n in model["nodes"] if n.get("support") == "fixed"))
        for key in sorted(cases):
            for route in ("first", *METHODS):
                for attr, ids in names.items():
                    for member in ids:
                        yield state[key][route][attr][member]

    def intervals(d, model):
        return {k: {key: bounds for key, bounds in A["ledger"](d, model, TAG, k).items()
                    if key[3] != "vector"} for k in METHODS}

    def compare(left, right, model, *, same_mesh=False):
        ends = A["differences"](left, right, model, same=True)
        # OpenSees and the app use identical subdivisions. The independent
        # continuous column field has a different discretization error.
        for mode, metrics in ends.items():
            limit = 3e-7 if mode == "direct" and not same_mesh else 1e-8
            need(all(value <= limit for value in metrics.values()), "cut or reaction tolerance")
        a, b = intervals(left, model), intervals(right, model)
        bounds = {}
        for k in METHODS:
            need(len(a[k]) == (EXPECTED_DIRECT if k == "direct" else EXPECTED_SWAY), "inventory")
            for factor in (1.05, 1.4):
                need(A["events"](left, k, factor) == A["events"](right, k, factor), "end flags")
            tol = 4e-6 if k == "direct" and not same_mesh else 1e-8
            errors = V["compare"](a[k], b[k], tol, same_model=True)
            bounds[k] = max(x["maxErrorM"] for x in errors[TAG].values())
        return dict(ends=ends, boundsM=bounds)

    def encode(run, cases, model):
        rows = [round(x*SCALE) for values in ordered(run["cases"], cases, model) for x in values]
        checks = intervals(run, model)
        for k in METHODS:
            rows.extend(round(x*DIVISOR) for key, bounds in sorted(checks[k].items()) for x in bounds)
        need(len(rows) == EXPECTED, "numeric coverage")
        return rows

    def unroll(rows, native, cases, model):
        it = iter(rows)
        out = dict(cases={k: {r: {a: {i: [None]*len(values) for i, values in group.items()}
                          for a, group in route.items()} for r, route in case.items()}
                          for k, case in native["cases"].items()})
        for values in ordered(out["cases"], cases, model):
            for i in range(len(values)):
                values[i] = next(it)/SCALE
        checks = intervals(native, model)
        for k in METHODS:
            out[k] = [[*key[:5], next(it)/DIVISOR, next(it)/DIVISOR, key[5]] for key in sorted(checks[k])]
        need(next(it, None) is None, "trailing records")
        return out

    def compress(items):
        # Byte planes keep common leading zeros compressible.
        raw = struct.pack(f"<{EXPECTED}q", *items)
        planes = b"".join(raw[i::8] for i in range(8))
        return base64.b64encode(zlib.compress(planes, level=9)).decode("ascii")

    def read_payload(encoded):
        raw = base64.b64decode(encoded, validate=True)
        decoder = zlib.decompressobj()
        data = decoder.decompress(raw, EXPECTED*8+1)
        need(len(data) == EXPECTED*8 and decoder.eof and not decoder.unused_data, "corrupt stream")
        packed = bytearray(len(data))
        for i in range(8):
            packed[i::8] = data[i*EXPECTED:(i+1)*EXPECTED]
        return struct.unpack(f"<{EXPECTED}q", packed)

    return SimpleNamespace(ordered=ordered, intervals=intervals, compare=compare, encode=encode,
                           unroll=unroll, compress=compress, read_payload=read_payload)
