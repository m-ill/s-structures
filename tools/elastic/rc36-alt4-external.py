"""Separate elastic verification of the unadopted ALT4 trial.
Run from the repository root. No raw data or prior end actions are used
in solving the new trial. The optional --history compares earlier runs.
"""

import argparse
import csv
import io
import json
from pathlib import Path
import runpy

lib = runpy.run_path("tools/elastic/rc36-alt.py")
V, need, sha = lib["V"], lib["need"], lib["sha"]
TRIAL = "ALT4"
SOURCE = "5b0533f725befb1ad2cb10e43b821a3cf5d6731ea682a765f5b73be450ea1992"
PUBLIC = Path("verification/evidence/rc36")
BASES = ("R35", "ALT3")
ORDERS = ("direct", "sway")


def solve(engine, book, model, folder):
    _, expected = lib["required"](model)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / (engine + ".json")
    need(not path.exists(), "new output required")
    data = dict(
        schema=lib["SCHEMA"],
        trial=TRIAL,
        sourceHash=SOURCE,
        solver=lib["SOLVERS"][engine],
        cases={},
        direct=[],
        sway=[],
        residuals={},
        designTransferAllowed=False,
        sourceCasesReclassified=0,
    )
    lib[engine](book.parent, TRIAL, model, data)
    need(data["cases"].keys() == expected, "case inventory")
    lib["dump"](path, data)
    print(engine, TRIAL, len(expected), sha(path.read_bytes()))


# Full 100-condition region inventories, including the same-station resultant.
EXPECTED = {
    "direct": "4e94d6d1f44dd8d8eb994be7ed938352cbc0a7c3e758e935fe9d9d0aa53446f5",
    "sway": "b3e1b4d6c614147244b95230e957496898c4166edb1520923e1c6a5a3900cd6d",
}


def load(path):
    return json.loads(path.read_bytes(), object_pairs_hook=lib["BOOK"]["unique"])


def original(t, engine, nominal):
    if t == "R35":
        data = (PUBLIC / (engine + ".csv")).read_bytes()
        digest = load(PUBLIC / "external.json")[engine]["reference"]["sha256"]
    else:
        data = (PUBLIC / ("ALT3-" + engine + ".csv")).read_bytes()
        source = load(PUBLIC / "ALT3-summary.json")
        need(source["sourceHash"] == lib["STUDIES"][t], "ALT3 source")
        digest = source["csvSHA256"][engine]
    need(sha(data) == digest, "archived zone hash")
    reader = csv.reader(io.StringIO(data.decode("ascii"), newline=""), strict=True)
    need(next(reader) == list(V["HEADER"]), "header")
    rows = []
    for trial, cid, m, axis, num, x, y, area in reader:
        if trial != t:
            continue
        case = lib["key"](cid, 0)
        need(case in nominal and 0 <= float(x) < float(y) and axis in V["KINDS"], "archived row")
        rows.append((trial, case, m, axis, int(num), float(x), float(y), area))
    need(len(rows) == {"R35": 1862, "ALT3": 1840}[t], "archived rows")
    return {"direct": rows}


def changes(old, new, mode, group, *, keys):
    result = {}
    overlap = lib["common_locations"](old, new, mode, group)
    for name, comp, clear in (("component", True, False), ("clear", True, True), ("vector", False, False)):
        a, b = [lib["restricted"](source, mode, group, component=comp, clear=clear) for source in (old, new)]
        delta = lib["change"](a, b)
        stats = result[name] = dict(before=len(a), after=len(b), removed=len(a - b), added=len(b - a))
        if name == "component":
            stats.update(sameAxisOverlap=len(overlap), changedPosition=len(a & b) - len(overlap))
            if keys or len(a ^ b) <= 40:
                stats["keys"] = delta
    return result, overlap


def deltas(earlier, later, mode, group, *, keys=False):
    a, b = [changes(old, new, mode, group, keys=keys) for old, new in zip(earlier, later, strict=True)]
    need(a == b, "different change or same-axis overlap sets")
    return a[0]


def previous_runs(history, solver_outputs, model, nominal, full):
    result = {
        "trial": TRIAL,
        "sourceHash": SOURCE,
        "designTransferAllowed": False,
        "sourceCasesReclassified": 0,
    }
    for t in BASES:
        summary = load(history / t / "summary.json")
        need(summary["sourceHash"] == lib["STUDIES"][t] and summary["trial"] == t, "prior identity")
        previous = []
        for engine in lib["SOLVERS"]:
            old, digest = lib["read_data"](history / t, t, engine, full)
            need(summary["rawSHA256"][engine] == digest, "prior raw hash")
            for mode in ORDERS:
                identities = [(*r[:5], r[-1]) for r in old[mode]]
                need(V["key_hash"](identities) == lib["IDENTITIES"][t][mode], "prior region inventory")
            previous.append(old)
        block = result[t] = dict(
            sourceHash=summary["sourceHash"],
            rawSHA256=summary["rawSHA256"],
            maxAbsoluteChanges=lib["differences"](previous[1], solver_outputs[1], model, same=False),
        )
        for mode in ORDERS:
            block[mode] = {
                label: deltas(previous, solver_outputs, mode, group)
                for label, group in (("original18", nominal), ("extended100", full))
            }
    return result


def max_column(data, mode, group):
    # All end checks use the inequality directly. A small denominator only
    # suppresses display of the quotient, never the threshold evaluation.
    ratio, cid, member, j, x, y = max(
        (abs(y / x), cid, m, j, x, y)
        for cid in group
        for m, first in data["cases"][cid]["first"]["ends"].items()
        if m.startswith("C")
        for j, (x, y) in enumerate(zip(first, data["cases"][cid][mode]["ends"][m], strict=True))
        if abs(x) > 1e-9 * (1 + max(abs(x), abs(y)))
    )
    return dict(
        ratio=ratio,
        case=cid,
        member=member,
        axis=("My", "Mz")[j // 2],
        end="ij"[j % 2],
        firstKNm=x,
        secondKNm=y,
    )


def check(model, folder, history):
    nominal, full = lib["required"](model)
    loaded = {s: lib["read_data"](folder, TRIAL, s, full) for s in lib["SOLVERS"]}
    pair = [entry[0] for entry in loaded.values()]
    op, sc = pair
    need(
        all(not d["designTransferAllowed"] and d["sourceCasesReclassified"] == 0 for d in pair), "study only"
    )
    report = dict(
        schema="rc36-alt4-audit-v1",
        trial=TRIAL,
        sourceHash=SOURCE,
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        solverVersions=lib["SOLVERS"],
        rawSHA256={s: digest for s, (_, digest) in loaded.items()},
        maxSolverDifferences=lib["differences"](op, sc, model, same=True),
    )
    for mode in ORDERS:
        tables = [lib["ledger"](d, model, TRIAL, mode) for d in pair]
        need(V["key_hash"](tables[0]) == EXPECTED[mode], "unexpected interval identity")
        result = report[mode] = {}
        for label, group in (("original18", nominal), ("extended100", full)):
            left, right = [{k: v for k, v in tab.items() if k[1] in group} for tab in tables]
            limit = (1e-5 if label == "original18" else 2e-5) if mode == "direct" else 1e-7
            bounds = V["compare"](left, right, limit, same_model=True)[TRIAL]
            counts = V["summary"]([tuple(v) for v in sc[mode] if v[1] in group])[TRIAL]
            block = result[label] = dict(
                **counts,
                intervals=len(left),
                intervalIdentity=V["key_hash"](left),
                maxBounds=bounds,
                maxColumn=max_column(sc, mode, group),
            )
            for k, factor in (("columnFive", 1.05), ("allForty", 1.4)):
                a, b = [lib["events"](d, mode, factor) for d in pair]
                need(a == b, "inconsistent end events")
                block[k] = sum(v.rsplit("|", 3)[0] in group for v in a)
                if label == "extended100":
                    result[k + "Keys"] = sorted(a)
            print(
                TRIAL,
                mode,
                label,
                block["memberCases"],
                block["clearSpanCases"],
                block["columnFive"],
                block["allForty"],
            )
    report["original18DirectVs"] = {}
    for t in BASES:
        sources = [original(t, s, nominal) for s in loaded]
        stats = deltas(sources, pair, "direct", nominal, keys=True)
        report["original18DirectVs"][t] = dict(sourceHash=lib["STUDIES"][t], **stats)
    if history:
        hist = previous_runs(history, pair, model, nominal, full)
        for t in BASES:
            for key in ("component", "clear", "vector"):
                need(
                    report["original18DirectVs"][t][key] == hist[t]["direct"]["original18"][key],
                    "archived comparison changed",
                )
        lib["write_once"](
            folder / "history.json",
            (json.dumps(hist, sort_keys=True, indent=2, allow_nan=False) + "\n").encode(),
        )
    csvs = {s: lib["nominal_csv"](d, nominal) for s, (d, _) in loaded.items()}
    report["csvSHA256"] = {s: sha(data) for s, data in csvs.items()}
    for s, data in csvs.items():
        lib["write_once"](folder / (s + ".csv"), data)
    lib["write_once"](
        folder / "summary.json",
        (json.dumps(report, sort_keys=True, indent=2, allow_nan=False) + "\n").encode(),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path, required=True, help="ALT4 test-book.json")
    parser.add_argument("--dir", type=Path, required=True, help="local ALT4 outputs")
    parser.add_argument("--history", type=Path, help="optional parent of R35/ and ALT3/ raw solver runs")
    task = parser.add_mutually_exclusive_group(required=True)
    task.add_argument("--solve", choices=lib["SOLVERS"])
    task.add_argument("--check", action="store_true")
    args = parser.parse_args()
    need(args.book.name == "test-book.json" and args.book.is_file(), "ALT4 Book path")
    need(TRIAL not in lib["STUDIES"] and SOURCE not in lib["STUDIES"].values(), "new trial label and hash")
    # This runpy namespace exists only in the current interpreter.
    lib["STUDIES"][TRIAL] = SOURCE
    model = lib["model_from"](args.book.parent, TRIAL)
    if args.solve:
        need(not args.history, "history only applies to checks")
        solve(args.solve, args.book, model, args.dir)
    else:
        check(model, args.dir, args.history)


if __name__ == "__main__":
    main()
