"""Compare archived Direct example responses at all physical nodes and ends.

Usage: python tools/elastic/rc33-direct-audit.py RUN ENDPOINTS [--alternative DETAIL_TRIAL] [--output NEW_JSON]
Requires NumPy and SciPy. Reads the small extracts made by rc33-direct-sets.mjs.
This numerical comparison never grants design approval.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import runpy

audit = runpy.run_path(str(Path(__file__).with_name("rc31-independent.py")))
need, limits = audit["need"], audit["TOLERANCES"]
book_model = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))["book_model"]
units = set(audit["UNITS"])


def integer_or_real(value):
    return type(value) in (int, float) and math.isfinite(value)


def unique(pairs):
    result = dict(pairs)
    need(len(pairs) == len(result), "duplicate JSON key")
    return result


def load(path):
    return json.loads(path.read_bytes(), object_pairs_hook=unique)


def vector(values, count):
    need(isinstance(values, list) and len(values) == count
         and all(map(integer_or_real, values)), "invalid coordinate or endpoint")


def check_files(folder, meta, model, saved):
    nodes = {n["id"] for n in model["nodes"]}
    fixed = {n["id"] for n in model["nodes"] if n.get("support") == "fixed"}
    members = {m["id"] for m in model["members"]}
    need(len(nodes) == len(model["nodes"]) == 24 and len(fixed) == 6
         and len(members) == len(model["members"]) == 39, "unexpected model")
    ids = saved["comboIds"]
    need(len(set(ids)) == len(ids) == 21 and all(re.fullmatch("[A-Z][A-Z0-9-]*", c) for c in ids),
         "unexpected cases")
    need(saved["sourceHash"] == meta["sourceHash"] and set(meta["files"]) == set(ids),
         "wrong source or case inventory")
    need({p.name for p in folder.iterdir()} == {c + ".json" for c in ids}, "extra or missing case file")
    total = 0
    for case in ids:
        path = folder / (case + ".json")
        need(not path.is_symlink() and path.is_file(), "expected regular extract")
        data = path.read_bytes()
        total += len(data)
        need({"sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)} == meta["files"][case],
             "case digest mismatch")
        row = json.loads(data, object_pairs_hook=unique)
        need(set(row["disp"]) == nodes and set(row["reactions"]) == fixed
             and set(row["memberResults"]) == members, "physical coverage")
        for d in row["disp"].values():
            vector(d, 6)
        for r in row["reactions"].values():
            need(set(r) == units and all(map(integer_or_real, r.values())), "support components")
        for member in row["memberResults"].values():
            vector(member["end"], 12)
    return {"bytes": total, "combinations": len(ids),
            "translations": len(ids)*len(nodes)*3, "rotations": len(ids)*len(nodes)*3,
            "supportComponents": len(ids)*len(fixed)*6, "endComponents": len(ids)*len(members)*12}


def compare(folder, meta, book, saved):
    need(saved["designTransferAllowed"] is False, "unexpected design transfer status")
    count = check_files(folder, meta, book["pages"][0]["model"], saved)
    cases = audit["check"](book, saved, folder)
    need(len(cases) == count["combinations"], "comparison coverage")
    worst = {}
    for item in cases:
        for key, err in item["maximumErrors"].items():
            need(math.isfinite(err) and 0 <= err <= limits[key], f"independent tolerance: {key} {err!r}")
            worst[key] = max(worst.get(key, 0), err)
        need({"translationM", "rotationRad", "memberEndForceKN", "memberEndMomentKNm",
              "reactionForceKN", "reactionMomentKNm"} <= set(item["maximumErrors"]), "missing raw comparison")
    need(set(worst) == set(limits), "error inventory")
    ng = sum(len(x["amplificationNG"]) for x in cases)
    axes = sum(x["exceedingAxes"] for x in cases)
    need(ng == saved["stability"]["memberCases"] and axes == saved["stability"]["exceedingAxes"],
         "stability result mismatch")
    return {"sourceHash": saved["sourceHash"], "coverage": count, "maxAbsoluteDifferences": worst,
            "stabilityNG": ng, "exceedingAxes": axes}


def verify(run, root, alternative):
    packet = load(run / "review.json")
    need(packet["version"] == "rc31-elastic-pilot-v2", "wrong example version")
    need(packet["selected"] == "trial" and packet["designTransferAllowed"] is False, "expected trial selection")
    samples = {"before": (run / "before-book.json", packet["before"]),
               "trial": (run / "selected-book.json", packet["trial"])}
    if alternative:
        proposal = load(alternative / "result.json")
        direct = load(alternative / "direct.json")
        need(proposal["version"] == "rc33-detail-study-v1", "wrong trial version")
        need(proposal["selected"] is False and proposal["designTransferAllowed"] is False
             and proposal["baselineHash"] == packet["trial"]["sourceHash"]
             and proposal["sourceHash"] == direct["sourceHash"], "unrelated alternative")
        samples["alternative"] = (alternative / "test-book.json", direct)
    manifest = load(root / "endpoints.json")
    need(manifest["schema"] == "rc33-direct-endpoints-v1" and manifest["designTransferAllowed"] is False
         and set(manifest["stages"]) == set(samples), "extract inventory mismatch")
    result = {}
    for name, (book, record) in samples.items():
        version = "rc33-detail-study-v1" if name == "alternative" else packet["version"]
        book_model(book, record, version)
        result[name] = compare(root / name, manifest["stages"][name], load(book), record)
    totals = {key: sum(row["coverage"][key] for row in result.values())
              for key in result["trial"]["coverage"]}
    return {"scope": "rc33-fixed-frame-direct-endpoints-v1", "ok": True,
            "solver": "Independent Gauss quadrature / sparse LU / axial fixed point",
            "inputs": hashlib.sha256((root / "endpoints.json").read_bytes()).hexdigest(),
            "designTransferAllowed": False, "engineeringQualification": "NOT_ESTABLISHED",
            "coverage": totals, "absoluteTolerances": limits, "stages": result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("endpoints", type=Path)
    parser.add_argument("--alternative", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = verify(args.run, args.endpoints, args.alternative)
    text = json.dumps(result, allow_nan=False, indent=2)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as file:
            file.write(text + "\n")
    print(text)


if __name__ == "__main__":
    main()
