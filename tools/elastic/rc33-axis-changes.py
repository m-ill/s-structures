"""List local changes hidden by the improved overall envelope of the RC example.

Read the two saved Direct interval sets. No solver is rerun. A larger interval
or peak on one axis is distinct from a new failed member / combination pair.
"""
import argparse
from collections import Counter
import csv
import hashlib
import itertools
import json
import math
from pathlib import Path
import re


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate key")
    return result


def number(x):
    require(type(x) in (float, int) and math.isfinite(x), "invalid measurement")
    return x


def axis_data(moment):
    diagnostic = moment["diagnostic"]
    length = number(diagnostic["length"])
    require(length > 0, "non-positive length")
    segments = diagnostic["intervals"]
    total = end = 0.0
    for segment in segments:
        left, right, x = (number(segment[k]) for k in ("start", "end", "x"))
        require(end <= left <= x <= right <= length, "overlap or invalid station")
        end = right
        total += right - left
        first, second, peak = (number(segment[k]) for k in ("firstOrder", "secondOrder", "maxExcess"))
        require(peak > 0 and abs(peak - (abs(second)-1.4*abs(first))) <= 1e-9, "peak consistency")
        require(type(segment["physicalEnd"]) is bool and type(segment["firstZero"]) is bool, "flags")
    worst = max(segments, key=lambda v: v["maxExcess"], default=None)
    return dict(width=total, peak=worst["maxExcess"] if worst else 0,
                position=worst["x"] if worst else None, length=length, count=len(segments),
                ends=sum(z["physicalEnd"] for z in segments), zeros=sum(z["firstZero"] for z in segments))


def axes(stage):
    records = {}
    cases = set()
    members = set()
    combinations = set()
    require(stage["designTransferAllowed"] is False and re.fullmatch(r"[a-f0-9]{64}", stage["sourceHash"]),
            "unexpected design release or identifier")
    for r in stage["rows"]:
        if r["checkId"] != "rc-stability" or r["status"] == "N_A":
            continue
        combo, member = r["comboId"], r["entityId"]
        require(re.fullmatch(r"[A-Z][A-Z0-9-]+", combo) and re.fullmatch(r"(?:C|BX|BY)[0-9]+", member),
                "unexpected example identifier")
        members.add(member)
        combinations.add(combo)
        require([m["axis"] for m in r["moments"]] == ["My", "Mz"], "axis coverage")
        failed = False
        for m in r["moments"]:
            key = (combo, member, m["axis"])
            require(key not in records, "duplicate member axis")
            a = records[key] = axis_data(m)
            failed |= a["count"] > 0
        require(r["status"] == ("NG" if failed else "OK"), "member status")
        if failed:
            cases.add((combo, member))
    require(len(combinations) == 18 and len(members) == 39
            and set(records) == set(itertools.product(combinations, members, ("My", "Mz"))), "matrix coverage")
    values = records.values()
    result = dict(comparedAxes=len(records), memberCases=len(cases),
                  exceedingAxes=sum(v["count"] > 0 for v in values), intervals=sum(v["count"] for v in values),
                  firstZeroIntervals=sum(v["zeros"] for v in values), physicalEndIntervals=sum(v["ends"] for v in values))
    summary = stage["stability"]
    require(all(summary[k] == n for k, n in result.items()), "stability totals")
    require(abs(number(summary["totalWidth"])-sum(v["width"] for v in values)) <= 1e-9 and
            number(summary["maximumExcess"]) == max(v["peak"] for v in values), "stability extrema")
    return records, result, cases


def compare(raw):
    packet = json.loads(raw, object_pairs_hook=unique)
    require(packet["version"] == "rc31-elastic-pilot-v2" and packet["selected"] == "trial"
            and packet["comparison"]["accepted"] is True and packet["disposition"] == "NG"
            and packet["designTransferAllowed"] is False and packet["engineeringQualification"] == "NOT_ESTABLISHED",
            "expected a paired RC example with outstanding NG")
    original, initial, old = axes(packet["before"])
    revised, trial, new = axes(packet["trial"])
    require(original.keys() == revised.keys() and new <= old and new, "matrix mismatch or unexpected NG set")
    rows, flagged = [], {}
    for key, a in original.items():
        b = revised[key]
        require(a["length"] == b["length"] and b["count"] <= a["count"], "length or interval regression")
        combo, member, axis = key
        wider, higher = b["width"] > a["width"]+1e-9, b["peak"] > a["peak"]+1e-9
        if wider or higher:
            flagged["|".join((combo, member, "rc-stability", axis))] = (wider, higher)
        rows.append(dict(combo=combo, member=member, axis=axis, wider=wider, higher=higher,
                         member_length_m=b["length"], before_intervals=a["count"], trial_intervals=b["count"],
                         before_width_mm=a["width"]*1000, trial_width_mm=b["width"]*1000,
                         change_width_mm=(b["width"]-a["width"])*1000,
                         before_peak_kNm=a["peak"], trial_peak_kNm=b["peak"], change_peak_kNm=b["peak"]-a["peak"],
                         before_peak_x_m=a["position"], trial_peak_x_m=b["position"],
                         trial_case_status="NG" if key[:2] in new else "OK"))
    source = packet["comparison"]["localChanges"]
    require(all(type(r["wider"]) is bool and type(r["higher"]) is bool for r in source)
            and len(flagged) == len(source)
            and flagged == {r["key"]: (r["wider"], r["higher"]) for r in source}, "local changes mismatch")
    changed = [r for r in rows if r["wider"] or r["higher"]]
    changed.sort(key=lambda r: (-r["change_peak_kNm"], -r["change_width_mm"], r["combo"], r["member"], r["axis"]))
    def top(column):
        if not changed:
            return []
        high = max(r[column] for r in changed)
        return [r for r in changed if high-r[column] <= (1e-6 if column.endswith("_mm") else 1e-9)]
    report = dict(scope="rc33-axis-changes-v1", reviewSha256=hashlib.sha256(raw).hexdigest(),
                  sourceHash=packet["trial"]["sourceHash"], designTransferAllowed=False,
                  engineeringQualification="NOT_ESTABLISHED", disposition="NG",
                  before=initial, trial=trial, newFailedCases=len(new-old), resolvedCases=len(old-new),
                  increasedAxes=len(changed), increasedCases=len({(v["combo"], v["member"]) for v in changed}),
                  increasedMembers=len({v["member"] for v in changed}),
                  wider=sum(v["wider"] for v in changed), higher=sum(v["higher"] for v in changed),
                  both=sum(v["wider"] and v["higher"] for v in changed),
                  byMember=Counter(v["member"] for v in changed), byCombination=Counter(v["combo"] for v in changed),
                  largestWidthIncrease=top("change_width_mm"), largestPeakIncrease=top("change_peak_kNm"))
    return report, rows, changed


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    summary, all_axes, changed = compare((args.run/"review.json").read_bytes())
    args.output.mkdir(parents=True, exist_ok=False)
    for key, values in (("axes", all_axes), ("increases", changed)):
        with (args.output/(key+".csv")).open("x", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(all_axes[0]))
            writer.writeheader()
            writer.writerows(values)
    with (args.output/"summary.json").open("x", encoding="utf-8", newline="\n") as f:
        json.dump(summary, f, indent=2, allow_nan=False)
        f.write("\n")
    print("Compared", len(all_axes), "axes. Local increases", len(changed), "NG retained.")


if __name__ == "__main__":
    run()
