"""Cross-check the fixed 8-element OpenSees field with the continuous solution.

Run after rc35-sway-stations.py and rc35-length.py --extended --intervals.
Only the standard library is used here. Inputs are public pilot records.
"""
import argparse
import csv
import json
import math
from pathlib import Path
import runpy

TEST = runpy.run_path(str(Path(__file__).with_name("rc35-sway-tests.py")))
need, unique, read, digest = (TEST[k] for k in ("need", "unique", "read", "digest"))
# These limits are cross-method tolerances. Neither field is reclassified.
LIMITS = dict(firstEndKNm=1e-8, secondEndKNm=1e-6,
              startM=.00005, endM=.00005, peakM=1e-8,
              firstKNm=1e-8, secondKNm=.001, excessKNm=.001)


def compare(data, length, rows):
    need(data["version"] == "rc35-opensees-stations-v1" and data["mesh"] == 8 and
         length["version"] == "rc35-length-100-v1" and length["sourceHash"] == data["sourceHash"]
         and length["trial"] == data["trial"] and data["methodReviewRequired"] is
         length["methodReviewRequired"] is True and data["designTransferAllowed"] is
         length["designTransferAllowed"] is False, "incompatible studies")
    cases = unique([((t["comboId"], t["offset"]), t) for t in data["combinations"]])
    ends = unique([((t["combo"], t["offset"]), t["memberEndsKNm"]) for t in length["loads"]])
    need(len(ends) == 100 and cases.keys() == ends.keys(), "combinations")
    axes = unique([((r["comboId"], r["offset"], r["memberId"], r["axis"]), r) for r in data["rows"]])
    keys = {(*case, member, axis) for case, members in ends.items() for member in members for axis in ("My", "Mz")}
    need(axes.keys() == keys and len(axes) == 7800 and all(len(v) == 39 for v in ends.values()),
         "axis inventory")
    fields = unique([((*key, i), t) for key, r in axes.items() for i, t in enumerate(r["intervals"], 1)])
    stations = unique([((r["combo"], float(r["offset"]), r["member"], r["axis"], int(r["index"])), r)
                       for r in rows])
    need(stations.keys() == fields.keys() and len(fields) == data["total"]["intervals"] ==
         length["coverage"]["zones"], "interval identity")
    errors = {k: 0. for k in LIMITS}

    def check(name, a, b):
        err = abs(a-b)
        need(math.isfinite(err) and err < LIMITS[name], name + " mismatch")
        errors[name] = max(errors[name], err)

    failures = set()
    for key, r in axes.items():
        combo, offset, member, axis = key
        moments = ends[combo, offset][member]
        need(len(moments) == 8 and [p["end"] for p in r["ends"]] == ["i", "j"], "end inventory")
        for index, p in enumerate(r["ends"], 2 if axis == "Mz" else 0):
            first, second = moments[index], moments[index+4]
            check("firstEndKNm", first, p["first"])
            check("secondEndKNm", second, p["second"])
            flag = abs(second)-1.4*abs(first) > 1e-9*(1+max(abs(first), abs(second)))
            need(p["overLimit"] is flag, "end classification")
        if r["intervals"]:
            failures.add((combo, offset, member))
    need(len(failures) == data["total"]["cases"] == length["coverage"]["overLimit"], "failure count")
    for key, station in stations.items():
        ref = fields[key]
        for name in ("firstZero", "physicalEnd"):
            need(type(ref[name]) is bool and station[name] == str(ref[name]), "interval classification")
        for left, right in (("startM", "start"), ("endM", "end"), ("peakM", "x"),
                            ("firstKNm", "first"), ("secondKNm", "second"), ("excessKNm", "maxExcess")):
            check(left, float(station[left]), ref[right])
    return dict(version="rc35-opensees-continuum-v1", trial=data["trial"], sourceHash=data["sourceHash"],
                combinations=len(ends), axes=len(axes), ends=2*len(axes), overLimit=len(failures),
                intervals=len(fields), errors=errors, crossMethodLimits=LIMITS, designTransferAllowed=False,
                methodReviewRequired=True, engineeringQualification="NOT_ESTABLISHED")


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("stations", "length", "intervals", "report"):
        parser.add_argument("--"+name, type=Path, required=True)
    args = parser.parse_args()
    need(not args.report.exists() and args.report.parent.is_dir(), "use a new output file")
    with args.intervals.open(encoding="utf-8-sig", newline="") as f:
        result = compare(read(args.stations), read(args.length), csv.DictReader(f))
    result["sha256"] = {s: digest(getattr(args, s)) for s in ("stations", "length", "intervals")}
    with args.report.open("x", encoding="utf-8", newline="\n") as f:
        json.dump(result, f, allow_nan=False, indent=2)
        f.write("\n")
    print(result["trial"], result["ends"], "ends,", result["intervals"], "intervals", result["errors"])


if __name__ == "__main__":
    cli()
