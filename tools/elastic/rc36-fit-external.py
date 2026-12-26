"""Replay the separate FIT36 Book through the RC36 solver adapters, offline.

Only new local raw files are written. Exact numerical identity is narrower
than engineering equivalence and is never an approval of the new details.
"""

import argparse
import hashlib
import json
from pathlib import Path
import runpy

# Run from the repository root, including when reviewing a staging copy.
entry = Path("tools/elastic/rc36-alt.py").resolve()
lib = runpy.run_path(str(entry))
need = lib["need"]
NAME = "FIT36"
SOURCE = "e1ab2fc9b750414b8c1f8f2f1b9fb321ec1866e115b5132ff1adddae5198ccb7"
SCHEMA = "rc36-standalone-fit-tracking-v1"
# Each reference digest was measured after checking the original solver
# output against the raw SHA-256 in the published ALT3 summary.
ORIGINAL = {
    "opensees": "b224df61efb256198d7f1217f34181e78ca12e7ff2273e4086ac1cf78fde8df0",
    "scipy": "377877d5088aaba801655da09d21fc0a70be1810adf9f3feff1f6338ff2d0e4d",
}
NORMALIZED = {
    "opensees": "c8e4374250500a7c1fb6c0fbea02d420e7add65433b44eb02361c2da7dda8c53",
    "scipy": "3c32b239d346fa7d40db5fdc2c756aec5c10665fdf4069b17cdac40a250aef1d",
}


def sha(b):
    return hashlib.sha256(b).hexdigest()


def read(data):
    return json.loads(data, object_pairs_hook=lib["BOOK"]["unique"])


def normalized(d):
    # Ignore only trial identity and wrapper metadata, after verifying their
    # binding separately. Keep every number, sign, decimal and interval order.
    fields = {k: d[k] for k in ("solver", "cases", "residuals")}
    for mode in lib["METHODS"]:
        need(all(len(row) == 8 and row[0] == d["trial"] for row in d[mode]), "wrong interval label")
        fields[mode] = [row[1:] for row in d[mode]]
    payload = json.dumps(fields, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha((payload + "\n").encode("ascii"))


def reference(folder=None):
    record = read(Path("verification/evidence/rc36/ALT3-summary.json").read_bytes())
    need(
        record["trial"] == "ALT3"
        and record["sourceHash"] == lib["STUDIES"]["ALT3"]
        and record["rawSHA256"] == ORIGINAL
        and record["solverVersions"] == lib["SOLVERS"],
        "ALT3 anchor",
    )
    if folder:
        for solver, digest in ORIGINAL.items():
            data = (folder / (solver + ".json")).read_bytes()
            need(
                sha(data) == digest and normalized(read(data)) == NORMALIZED[solver],
                "original raw mismatch",
            )


def solve(model, folder, engine, target):
    # A new name is registered only in this process. No historical model
    # or archived force file supplies any of the new solution fields.
    target.mkdir(exist_ok=True, parents=True)
    path = target / (engine + ".json")
    need(not path.exists(), "new output required")
    out = dict(
        schema=SCHEMA,
        trial=NAME,
        sourceHash=SOURCE,
        solver=lib["SOLVERS"][engine],
        sourceCasesReclassified=0,
        designTransferAllowed=False,
        cases={},
        direct=[],
        sway=[],
        residuals={},
    )
    lib[engine](folder, NAME, model, out)
    need(out["cases"].keys() == lib["required"](model)[1], "strength coverage")
    lib["dump"](path, out)
    print(NAME, engine, len(out["cases"]), normalized(out))


def check(model, target):
    data = {}
    expected = lib["required"](model)[1]
    result = dict(
        trial=NAME,
        sourceHash=SOURCE,
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        reference="ALT3",
        referenceSourceHash=lib["STUDIES"]["ALT3"],
        referenceRawSHA256=ORIGINAL,
        solverVersions=lib["SOLVERS"],
        newRawSHA256={},
        matchedNumericalSHA256={},
    )
    for solver, version in lib["SOLVERS"].items():
        raw = (target / (solver + ".json")).read_bytes()
        d = data[solver] = read(raw)
        need(
            d["trial"] == NAME
            and d["sourceHash"] == SOURCE
            and d["schema"] == SCHEMA
            and d["solver"] == version
            and d["designTransferAllowed"] is False
            and d["sourceCasesReclassified"] == 0,
            "wrong FIT36 record",
        )
        need(d["cases"].keys() == expected, "missing or unknown combinations")
        digest = normalized(d)
        need(
            digest == NORMALIZED[solver],
            solver + " exact archival match failed, inspect runtime and numerical differences",
        )
        result["newRawSHA256"][solver] = sha(raw)
        result["matchedNumericalSHA256"][solver] = digest
    op, sc = data["opensees"], data["scipy"]
    result["solverDifferences"] = lib["differences"](op, sc, model, same=True)
    for mode, tol in (("direct", 2e-5), ("sway", 1e-7)):
        a, b = [lib["ledger"](d, model, NAME, mode) for d in (op, sc)]
        bounds = lib["V"]["compare"](a, b, tol, same_model=True)[NAME]
        block = result[mode] = dict(
            intervals=len(a), maxBoundaryMM=1000 * max(v["maxErrorM"] for v in bounds.values())
        )
        for f, k in ((1.05, "columnFive"), (1.4, "allForty")):
            left, right = [lib["events"](d, mode, f) for d in (op, sc)]
            need(left == right, "end event mismatch")
            block[k] = len(left)
    lib["write_once"](
        target / "fit-summary.json",
        (json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n").encode(),
    )
    print("FIT36 and ALT3 match exactly after independent label checks. No qualification transferred.")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--book", type=Path, required=True, help="FIT36 Book file named test-book.json")
    p.add_argument("--dir", type=Path, required=True, help="local solver output directory")
    p.add_argument("--reference", type=Path, help="optional original ALT3 raw folder, verification only")
    task = p.add_mutually_exclusive_group(required=True)
    task.add_argument("--solve", choices=lib["SOLVERS"])
    task.add_argument("--check", action="store_true")
    args = p.parse_args()
    need(NAME not in lib["STUDIES"] and SOURCE not in lib["STUDIES"].values(), "distinct trial required")
    lib["STUDIES"][NAME] = SOURCE
    need(args.book.name == "test-book.json" and args.book.is_file(), "expected DIR/test-book.json")
    model = lib["model_from"](args.book.parent, NAME)
    if args.solve:
        need(args.reference is None, "reference verification only belongs to --check")
        solve(model, args.book.parent, args.solve, args.dir)
    else:
        reference(args.reference)
        check(model, args.dir)


if __name__ == "__main__":
    main()
