"""C38 external analyses. Run each solver in its own process from the repo root.
The compact comparison is replayable without an installed external solver.
"""

import argparse
import base64
import hashlib
import json
from pathlib import Path
import runpy
import struct
import zlib

A = runpy.run_path(str(Path(__file__).with_name("rc36-alt.py")))
V, need = A["V"], A["need"]
TAG = "C38"
SOURCE = "99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83"
A["STUDIES"][TAG] = SOURCE
METHODS = ("direct", "sway")


def solve(folder, solver):
    model = A["model_from"](folder, TAG)
    _, required = A["required"](model)
    path = folder / (solver + ".json")
    need(not path.exists(), "solver result already exists")
    out = dict(schema=A["SCHEMA"], trial=TAG, sourceHash=SOURCE,
               solver=A["SOLVERS"][solver], cases={}, direct=[], sway=[], residuals={})
    A[solver](folder, TAG, model, out)
    need(out["cases"].keys() == required, "case coverage")
    A["dump"](path, out)
    for method in METHODS:
        print(TAG, solver, method, V["summary"](out[method]))


ARCHIVE = "50bda43db21b071330b5e3be5ffe6c7236ca8d2ef2ba45b711deb1b43462c1ec"
EXPECTED_DIRECT, EXPECTED_SWAY = 6296, 3728
# Keep all signed cut actions and support forces at 1e-10 kN or kN.m,
# interval ends at 1e-11 m. Match keys and strict, nonempty overlaps before
# and after rounding. Delta-code the second solver against the first.
SCALE = 10**10
DIVISOR = 10**11
LABELS = ("opensees", "scipy")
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


def validate(folder, path, export):
    model = A["model_from"](folder, TAG)
    nominal, cases = A["required"](model)
    native = json.loads((folder / "native.json").read_bytes(), object_pairs_hook=A["BOOK"]["unique"])
    need(native["sourceHash"] == SOURCE and native["cases"].keys() == cases, "wrong reference")
    checks = intervals(native, model)
    desc = dict(schema="rc38-cuts-v1", sourceHash=SOURCE, cases=len(cases),
                extraSHA256=A["EXTRA_SHA"], solverVersions=A["SOLVERS"], numbersPerRun=EXPECTED,
                units=["kN", "m", "kN.m"], actionScale=SCALE, boundaryScale=DIVISOR,
                rawEndAndReactionCount=57600, engineeringQualification="NOT_ESTABLISHED",
                keySHA256={k: V["key_hash"](checks[k]) for k in METHODS},
                intervals={k: len(checks[k]) for k in METHODS},
                nominal={k: len(A["restricted"](native, k, nominal)) for k in METHODS},
                extended={k: len(A["restricted"](native, k, cases)) for k in METHODS})
    need(len(cases) == 100 and len(nominal) == 18 and
         desc["nominal"] == {"direct": 690, "sway": 432} and
         desc["extended"] == {"direct": 3842, "sway": 2694} and
         desc["intervals"] == {"direct": 6296, "sway": 3728}, "wrong C38 coverage")
    if export:
        data, digests = zip(*(A["read_data"](folder, TAG, k, cases) for k in LABELS))
        metrics = {k: compare(item, native, model, same_mesh=k == "opensees")
                   for k, item in zip(LABELS, data)}
        cross = compare(*data, model)
        left, right = [encode(d, cases, model) for d in data]
        delta = [b-a for a,b in zip(left, right, strict=True)]
        packet = dict(desc, rawSHA256=dict(zip(LABELS, digests)), external=cross, againstJS=metrics,
                      residuals={k: d["residuals"] for k,d in zip(LABELS,data)},
                      opensees=compress(left), scipyDelta=compress(delta))
        print("before quantization", metrics)
    else:
        payload = path.read_bytes()
        need(hashlib.sha256(payload).hexdigest() == ARCHIVE, "published evidence changed")
        packet = json.loads(payload, object_pairs_hook=A["BOOK"]["unique"])
    need(all(packet[k] == v for k,v in desc.items()), "coverage or solver mismatch")
    left, delta = read_payload(packet["opensees"]), read_payload(packet["scipyDelta"])
    right = [a+b for a,b in zip(left,delta,strict=True)]
    decoded = [unroll(side, native, cases, model) for side in (left, right)]
    for k, item in zip(LABELS, decoded):
        cmp = compare(item, native, model, same_mesh=k == "opensees")
        print(k, "replayed", cmp)
        if export:
            compare(data[LABELS.index(k)], item, model, same_mesh=True)
    compare(*decoded, model)
    if export:
        A["dump"](path, packet)
        print("archive", path.stat().st_size, hashlib.sha256(path.read_bytes()).hexdigest())
    print(desc)


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    op = parser.add_mutually_exclusive_group(required=True)
    op.add_argument("--solve", choices=A["SOLVERS"])
    op.add_argument("--export", type=Path)
    op.add_argument("--verify", type=Path)
    args = parser.parse_args()
    if args.solve:
        solve(args.folder, args.solve)
    else:
        validate(args.folder, args.export or args.verify, bool(args.export))


if __name__ == "__main__":
    cli()
