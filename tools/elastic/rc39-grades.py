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
RAISED_SOURCE = "82ad787cd3ea616123220d05ab76cba6bd5c219616340e367e9705b336e2e881"


ARCHIVE = "168efe0f520a60210cc2a365a290318bd72b907de7f5cbc3056d7b828ac0bc9a"
ENGINES = ("opensees", "scipy")
RAISED_ARCHIVE = "ef6ed5965e04cda87584c2215df51cf64194cb8e05ad4057c23c878f57eb5a6b"


def checksum(rows, n):
    return hashlib.sha256(struct.pack(f"<{n}q", *rows)).hexdigest()


def equilibrium(model, cases, runs, raised):
    # Check every reaction and recover boundaries again from the signed cuts.
    details = {c["id"]: c["factors"] for c in model["loadCombinations"] if c["type"] == "strength"}
    extra = json.loads(A["W"]["EXTRA"].read_bytes())
    factors = {A["key"](c["comboId"], c["offset"]): c["factors"] for c in extra}
    for k in sorted(cases - factors.keys()):
        factors[k] = details[k.split("|")[0]]
    need(factors.keys() == cases, "case inventory")
    e = {r["id"]: 1000*(32217 if not raised and r["id"].startswith("C1") else 35878)
         for r in model["members"] if r["id"].startswith("C")}
    eq = runpy.run_path(str(HERE / "rc38-equilibrium.py"))
    inventory = (3598, 3770, 2704) if raised else (3598, 3730, 2636)
    for name, run in runs.items():
        peak = eq["audit"](model, factors, name, run, inventory=inventory, column_moduli=e)
        print(name, "equilibrium", peak)


def main():
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("folder", type=Path)
    arg.add_argument("--raised", action="store_true", help="Use 69.2 MPa on all frame members, 49.5 MPa panels")
    action = arg.add_mutually_exclusive_group(required=True)
    action.add_argument("--solve", choices=["opensees", "scipy"])
    action.add_argument("--check", action="store_true")
    action.add_argument("--verify", type=Path)
    action.add_argument("--export", type=Path)
    args = arg.parse_args()
    folder = args.folder
    raised = args.raised
    source = RAISED_SOURCE if raised else SOURCE
    direct, sway = (6302, 3770) if raised else (6234, 3730)
    n = 57600 + 2*(direct + sway)
    A["STUDIES"][TAG] = source
    model = A["model_from"](folder, TAG)
    for m in model["members"]:
        high = raised or m["id"].startswith(("C2", "C3"))
        need(m["matId"] == ("RC39-FC69p2@1" if high else "RC39-FC49p5@1"), "material mapping")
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
        result = dict(schema=A["SCHEMA"], trial=TAG, sourceHash=source, solver=A["SOLVERS"][k],
                      cases={}, direct=[], sway=[], residuals={})
        A[k](folder, TAG, model, result)
        need(result["cases"].keys() == cases, "case coverage")
        A["dump"](target, result)
        return
    native = json.loads((folder / "native.json").read_bytes(), object_pairs_hook=A["BOOK"]["unique"])
    need(native["sourceHash"] == source and native["cases"].keys() == cases, "wrong reference")
    codec = runpy.run_path(str(HERE / "rc38-codec.py"))["codec"](A, TAG, direct, sway, 10**10, 10**11)
    base = codec.encode(native, cases, model)
    need(len(base) == n == (77744 if raised else 77528), "incomplete application results")
    info = dict(schema="rc39-raised-forces-v1" if raised else "rc39-graded-forces-v1", sourceHash=source, extraSHA256=A["EXTRA_SHA"],
                nativeSHA256=checksum(base, n), solverVersions=A["SOLVERS"], numbersPerRun=n,
                cases=100, actionScale=10**10, boundaryScale=10**11, adopted=False,
                engineeringQualification="NOT_ESTABLISHED", designTransferAllowed=False)
    if args.verify:
        payload = args.verify.read_bytes()
        need(hashlib.sha256(payload).hexdigest() == (RAISED_ARCHIVE if raised else ARCHIVE), "published evidence changed")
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
            report["runs"][key] = dict(rawSHA256=h, absoluteSHA256=checksum(values, n), metrics=metrics,
                                       diff=codec.compress([a-b for a, b in zip(values, base, strict=True)]))
            print(key, "original", metrics)
        packet = report["runs"][key]
        rows = [a+b for a, b in zip(base, codec.read_payload(packet["diff"]), strict=True)]
        need(checksum(rows, n) == packet["absoluteSHA256"], "wrong reconstructed solver result")
        runs[key] = decoded = codec.unroll(rows, native, cases, model)
        print(key, "decoded", codec.compare(decoded, native, model, same_mesh=key == "opensees"))
        if not args.verify:
            codec.compare(decoded, data, model, same_mesh=True)
    print("between solvers", codec.compare(runs["opensees"], runs["scipy"], model))
    equilibrium(model, cases, runs, raised)
    if args.export:
        need(not args.export.exists(), "use a new archive path")
        A["dump"](args.export, report)
        print("archive", args.export.stat().st_size, hashlib.sha256(args.export.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
