"""C39 solver comparison. Recompute with each external engine independently.
The verification path needs only Python's standard library and the native replay.
"""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import struct

A = runpy.run_path(str(Path(__file__).with_name("rc36-alt.py")))
V, need = A["V"], A["need"]
TAG = "C39"
SOURCE = "012047c881846560bce017b1b48305055979a6cbea8e3952b6f3baddac3946f1"
A["STUDIES"][TAG] = SOURCE
METHODS = ("direct", "sway")
LABELS = ("opensees", "scipy")


def solve(folder, solver):
    model = A["model_from"](folder, TAG)
    _, required = A["required"](model)
    path = folder / (solver + ".json")
    need(not path.exists(), "solver result exists")
    out = dict(schema=A["SCHEMA"], trial=TAG, sourceHash=SOURCE,
               solver=A["SOLVERS"][solver], cases={}, direct=[], sway=[], residuals={})
    A[solver](folder, TAG, model, out)
    need(out["cases"].keys() == required, "case coverage")
    A["dump"](path, out)
    for method in METHODS:
        print(TAG, solver, method, V["summary"](out[method]))


ARCHIVE = "8f0a46b48b67dbbc8df63e509588c8082b69d158dc355af5ac383eed4069246d"
EXPECTED_DIRECT, EXPECTED_SWAY = 6302, 3770
SCALE, DIVISOR = 10**10, 10**11
EXPECTED = 57600 + 2 * (EXPECTED_DIRECT + EXPECTED_SWAY)
codec = runpy.run_path(str(Path(__file__).with_name("rc38-codec.py")))["codec"](
    A, TAG, EXPECTED_DIRECT, EXPECTED_SWAY, SCALE, DIVISOR)
ordered, intervals, compare, encode = codec.ordered, codec.intervals, codec.compare, codec.encode
unroll, compress, read_payload = codec.unroll, codec.compress, codec.read_payload


def checksum(values):
    return hashlib.sha256(struct.pack(f"<{EXPECTED}q", *values)).hexdigest()


def audit(model, cases, runs):
    eq = runpy.run_path(str(Path(__file__).with_name("rc38-equilibrium.py")))
    factors = {c["id"]: c["factors"] for c in model["loadCombinations"] if c["type"] == "strength"}
    extra = json.loads(A["W"]["EXTRA"].read_bytes())
    all_cases = {A["key"](c["comboId"], c["offset"]): c["factors"] for c in extra}
    for k in sorted(cases - all_cases.keys()):
        all_cases[k] = factors[k.split("|")[0]]
    need(all_cases.keys() == cases, "case inventory")
    for name, run in runs.items():
        result = eq["audit"](model, all_cases, name, run, inventory=(3598, 3770, 2704))
        print(name, "physical equilibrium and boundary errors", result)


def validate(folder, path, export):
    """Delta-code each solver against the independent JS run only after solving.

    A reference checksum and a separate absolute checksum per solver make a
    wrong baseline, missing entry or different quantized solution detectable.
    """
    model = A["model_from"](folder, TAG)
    nominal, cases = A["required"](model)
    native = json.loads((folder / "native.json").read_bytes(), object_pairs_hook=A["BOOK"]["unique"])
    need(native["sourceHash"] == SOURCE and native["cases"].keys() == cases, "wrong reference")
    checks = intervals(native, model)
    base = encode(native, cases, model)
    desc = dict(schema="rc39-signed-residuals-v1", sourceHash=SOURCE, cases=len(cases),
                referenceSHA256=checksum(base), extraSHA256=A["EXTRA_SHA"],
                solverVersions=A["SOLVERS"], numbersPerRun=EXPECTED, units=["kN", "m", "kN.m"],
                actionScale=SCALE, boundaryScale=DIVISOR, rawEndAndReactionCount=57600,
                engineeringQualification="NOT_ESTABLISHED", designTransferAllowed=False,
                keySHA256={k: V["key_hash"](checks[k]) for k in METHODS},
                intervals={k: len(checks[k]) for k in METHODS},
                nominal={k: len(A["restricted"](native, k, nominal)) for k in METHODS},
                extended={k: len(A["restricted"](native, k, cases)) for k in METHODS})
    need(len(cases) == 100 and len(nominal) == 18 and
         desc["nominal"] == {"direct": 686, "sway": 432} and
         desc["extended"] == {"direct": 3796, "sway": 2636} and
         desc["intervals"] == {"direct": EXPECTED_DIRECT, "sway": EXPECTED_SWAY}, "wrong C39 coverage")
    if export:
        data, digests = zip(*(A["read_data"](folder, TAG, k, cases) for k in LABELS))
        metrics = {k: compare(item, native, model, same_mesh=k == "opensees")
                   for k, item in zip(LABELS, data, strict=True)}
        external = compare(*data, model)
        print("independent runs", metrics, external)
        packet = dict(desc, rawSHA256=dict(zip(LABELS, digests, strict=True)), external=external,
                      againstJS=metrics, solvers={})
        for key, run in zip(LABELS, data, strict=True):
            values = encode(run, cases, model)
            packet["solvers"][key] = dict(absoluteSHA256=checksum(values), residuals=run["residuals"],
                                           diff=compress([a-b for a, b in zip(values, base, strict=True)]))
    else:
        payload = path.read_bytes()
        need(hashlib.sha256(payload).hexdigest() == ARCHIVE, "published evidence changed")
        packet = json.loads(payload, object_pairs_hook=A["BOOK"]["unique"])
    need(all(packet[k] == v for k, v in desc.items()), "reference or coverage mismatch")
    runs = {"native": native}
    for i, key in enumerate(LABELS):
        record = packet["solvers"][key]
        delta = read_payload(record["diff"])
        rows = [a+b for a, b in zip(base, delta, strict=True)]
        need(checksum(rows) == record["absoluteSHA256"], "incorrect signed actions or boundaries")
        runs[key] = item = unroll(rows, native, cases, model)
        print(key, "replayed", compare(item, native, model, same_mesh=i == 0))
        if export:
            compare(data[i], item, model, same_mesh=True)
    compare(runs["opensees"], runs["scipy"], model)
    audit(model, cases, runs)
    if export:
        need(not path.exists(), "use a new file")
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
