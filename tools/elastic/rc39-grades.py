"""Independent optional replay of the zoned-strength comparison.
No solver package is required for ordinary CI. Only use local installations.
"""
import argparse
import hashlib
import struct
import json
from pathlib import Path
import runpy

HERE = Path(__file__).resolve().parent
A = runpy.run_path(str(HERE / "rc36-alt.py"))
need = A["need"]
TAG = "C39"
SOURCE = "4447a41f6b62a9f90b87cbba937a635a95d546c5faaa1c0389817af1416d3fcc"
A["STUDIES"][TAG] = SOURCE


ARCHIVE = "168efe0f520a60210cc2a365a290318bd72b907de7f5cbc3056d7b828ac0bc9a"
ENGINES = ("opensees", "scipy")
N = 57600 + 2*(6234 + 3730)


def checksum(rows):
    return hashlib.sha256(struct.pack(f"<{N}q", *rows)).hexdigest()


def equilibrium(model, cases, runs):
    # Check every reaction and recover boundaries again from the signed cuts.
    details = {c["id"]: c["factors"] for c in model["loadCombinations"] if c["type"] == "strength"}
    extra = json.loads(A["W"]["EXTRA"].read_bytes())
    factors = {A["key"](c["comboId"], c["offset"]): c["factors"] for c in extra}
    for k in sorted(cases - factors.keys()):
        factors[k] = details[k.split("|")[0]]
    need(factors.keys() == cases, "case inventory")
    e = {r["id"]: 1000*(32217 if r["id"].startswith("C1") else 35878)
         for r in model["members"] if r["id"].startswith("C")}
    eq = runpy.run_path(str(HERE / "rc38-equilibrium.py"))
    for name, run in runs.items():
        peak = eq["audit"](model, factors, name, run, inventory=(3598, 3730, 2636), column_moduli=e)
        print(name, "equilibrium", peak)


def main():
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("folder", type=Path)
    action = arg.add_mutually_exclusive_group(required=True)
    action.add_argument("--solve", choices=["opensees", "scipy"])
    action.add_argument("--check", action="store_true")
    action.add_argument("--verify", type=Path)
    action.add_argument("--export", type=Path)
    args = arg.parse_args()
    folder = args.folder
    model = A["model_from"](folder, TAG)
    for m in model["members"]:
        upper = m["id"].startswith(("C2", "C3"))
        need(m["matId"] == ("RC39-FC69p2@1" if upper else "RC39-FC49p5@1"), "material mapping")
    d = model["designDetails"]
    joints = d["connections"]
    rods = [r for r in d["reinforcement"] if r["memberId"].startswith("C")]
    need(len(rods) == len(joints) == 18, "detail count")
    need(all(j["jointMaterialId"] == "RC39-FC49p5@1" and j["reinforcement"]["legs"] == 2
             for j in joints), "panel material or outer hoop")
    need(all(r["stirrups"]["legs"] == 2 and
             abs(r["stirrups"]["spacing"] - (0.09, 2.3115/33, 0.07)[int(r["memberId"][1])-1]) < 1e-9
             for r in rods), "shaft spacing or outer hoop")
    need(all(f["materialId"] == "RC31-FC40@1" for f in d["foundations"]), "foundation grade")
    _, cases = A["required"](model)
    need(len(cases) == 100, "case inventory")
    k = args.solve
    if k:
        target = folder / (k + ".json")
        need(not target.exists(), "choose a new replay directory")
        result = dict(schema=A["SCHEMA"], trial=TAG, sourceHash=SOURCE, solver=A["SOLVERS"][k],
                      cases={}, direct=[], sway=[], residuals={})
        A[k](folder, TAG, model, result)
        need(result["cases"].keys() == cases, "case coverage")
        A["dump"](target, result)
        return
    native = json.loads((folder / "native.json").read_bytes(), object_pairs_hook=A["BOOK"]["unique"])
    need(native["sourceHash"] == SOURCE and native["cases"].keys() == cases, "wrong reference")
    codec = runpy.run_path(str(HERE / "rc38-codec.py"))["codec"](A, TAG, 6234, 3730, 10**10, 10**11)
    base = codec.encode(native, cases, model)
    need(len(base) == N == 77528, "incomplete application results")
    info = dict(schema="rc39-graded-forces-v1", sourceHash=SOURCE, extraSHA256=A["EXTRA_SHA"],
                nativeSHA256=checksum(base), solverVersions=A["SOLVERS"], numbersPerRun=N,
                cases=100, actionScale=10**10, boundaryScale=10**11, adopted=False,
                engineeringQualification="NOT_ESTABLISHED", designTransferAllowed=False)
    if args.verify:
        payload = args.verify.read_bytes()
        need(hashlib.sha256(payload).hexdigest() == ARCHIVE, "published evidence changed")
        report = json.loads(payload, object_pairs_hook=A["BOOK"]["unique"])
        need(report["basis"] == info and report["runs"].keys() == set(ENGINES), "archive scope")
    else:
        report = {"basis": info, "runs": {}}
    runs = {"native": native}
    for key in ENGINES:
        if not args.verify:
            data, h = A["read_data"](folder, TAG, key, cases)
            values = codec.encode(data, cases, model)
            metrics = codec.compare(data, native, model, same_mesh=key == "opensees")
            report["runs"][key] = dict(rawSHA256=h, absoluteSHA256=checksum(values), metrics=metrics,
                                       diff=codec.compress([a-b for a, b in zip(values, base, strict=True)]))
            print(key, "original", metrics)
        packet = report["runs"][key]
        rows = [a+b for a, b in zip(base, codec.read_payload(packet["diff"]), strict=True)]
        need(checksum(rows) == packet["absoluteSHA256"], "wrong reconstructed solver result")
        runs[key] = decoded = codec.unroll(rows, native, cases, model)
        print(key, "decoded", codec.compare(decoded, native, model, same_mesh=key == "opensees"))
        if not args.verify:
            codec.compare(decoded, data, model, same_mesh=True)
    print("between solvers", codec.compare(runs["opensees"], runs["scipy"], model))
    equilibrium(model, cases, runs)
    if args.export:
        need(not args.export.exists(), "use a new archive path")
        A["dump"](args.export, report)
        print("archive", args.export.stat().st_size, hashlib.sha256(args.export.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
