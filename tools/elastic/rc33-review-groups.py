"""Produce one paired worklist row per unfinished trial check, including
independent ground reviews. The two methods are kept separate. No status is
changed, and a numerical pass cannot close a method or documentation gap."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import runpy

coverage = runpy.run_path(str(Path(__file__).with_name("rc31-coverage-audit.py")))
PARENTS, GROUND = coverage["PARENTS"], coverage["GROUND"]
need = coverage["need"]
FIELDS = ("entityId", "comboId", "checkId")


def references(folder):
    names = ("review.json", "first-order.json", "review-causes.csv")
    return {name: hashlib.sha256((folder / name).read_bytes()).hexdigest() for name in names}


def ledger(rows, summary):
    index = {tuple(r[k] for k in FIELDS): r for r in rows}
    need(len(index) == len(rows) == summary["coverage"]["requiredRows"], "wrong trial coverage")
    pending = {}
    links, failures = Counter(), Counter()
    for key, r in index.items():
        if r["status"] != "NOT_CHECKED":
            continue
        who, combo, check = key
        need(r["incomplete"] is True and check in PARENTS | GROUND, "unexpected open row")
        if check in GROUND:
            need(not r.get("missing") and r.get("reason"), "independent ground status")
            pending[key] = ((), (), r["reason"])
            continue
        required = tuple(sorted(r["missing"]))
        need(required and len(required) == len(set(required)), "empty or duplicate dependency")
        ng = []
        for child in required:
            ref = index.get((who, combo, child))
            need(child not in PARENTS and ref is not None and ref["status"] in ("OK", "NG", "NOT_CHECKED"),
                 "unknown or excluded dependency")
            if ref["status"] == "NG":
                ng.append(child)
        links.update(required)
        failures.update(ng)
        pending[key] = (required, tuple(ng), r["reason"])
    totals = summary["totals"]
    need(len(pending) == summary["counts"]["NOT_CHECKED"] == totals["incomplete"], "open count")
    need(sum(check in GROUND for _, _, check in pending) == totals["independentGround"], "ground count")
    need(sum(links.values()) == totals["missingLink"] and sum(failures.values()) == totals["failedLink"]
         and sum(failures.values()) == summary["counts"]["NG"], "unaccounted dependency or failure")
    return pending


def review(folder):
    hashes = references(folder)
    verified = coverage["audit"](folder, require_first_order=True)
    summaries = [verified["trial"], verified["firstOrder"]["trial"]]
    by_method = []
    for name, summary in zip(("review.json", "first-order.json"), summaries):
        run = coverage["read"](folder / name)["trial"]
        need(run["sourceHash"] == summary["sourceHash"] == summaries[0]["sourceHash"], "source mismatch")
        by_method.append(ledger(run["rows"], summary))
    left, right = by_method
    need(left.keys() == right.keys() and hashes == references(folder), "changed input files or open scope")
    grouped = {}
    for key in sorted(left):
        a, b = left[key], right[key]
        need(a[-1] == b[-1], "inconsistent method reason")
        signature = (key[2], a[-1], *a[:2], *b[:2])
        grouped.setdefault(signature, []).append(key)
    # An open ground check remains one record even when it is also a dependency.
    groups, records = [], []
    for signature, items in grouped.items():
        parent, reason, direct, ng, first, ng1 = signature
        item = dict(check=parent, reason=reason, direct=list(direct), directNG=list(ng),
                    firstOrder=list(first), firstOrderNG=list(ng1), count=len(items),
                    entities=len({x[0] for x in items}), combinations=len({x[1] for x in items}),
                    independentGround=parent in GROUND)
        groups.append(item)
        records.extend([(*key, reason, " ".join(direct), " ".join(ng), " ".join(first), " ".join(ng1))
                        for key in items])
    groups.sort(key=lambda g: (not bool(g["directNG"]), g["independentGround"], -g["count"], g["check"]))
    return dict(scope="rc33-paired-open-items-v1", sourceHash=summaries[0]["sourceHash"], inputs=hashes,
                total=len(records), aggregate=sum(x[2] in PARENTS for x in records),
                independentGround=sum(x[2] in GROUND for x in records), groups=groups,
                disposition=verified["disposition"], designTransferAllowed=False,
                engineeringQualification="NOT_ESTABLISHED"), sorted(records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--csv", type=Path, help="new paired CSV")
    parser.add_argument("--output", type=Path, help="new group summary JSON")
    args = parser.parse_args()
    summary, records = review(args.folder)
    if args.csv:
        with args.csv.open("x", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f, quoting=csv.QUOTE_ALL)
            writer.writerow((*FIELDS, "reason", "directMissing", "directNG", "firstOrderMissing", "firstOrderNG"))
            for row in records:
                writer.writerow("'" + x if x.lstrip().startswith(("=", "+", "-", "@")) else x for x in row)
    text = json.dumps(summary, indent=2, allow_nan=False)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as f:
            f.write(text + "\n")
    print(text)


if __name__ == "__main__":
    main()
