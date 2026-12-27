"""Independent decimal checks for the six J37 CSVs exported with --with-strength.

No solver packages. This tests arithmetic, grouping and blocked statuses of
the fixed public example. It never promotes a review to an approved design.
"""
import csv
from collections import Counter, defaultdict
from decimal import Decimal as D
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
from statistics import median
import sys

ORIGINAL = "2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59"
PROPOSED = "ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69"
SCHEDULE = "66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6"
PAIR = "3c9666020daf388257a6ec824441c56657c6d5cb0864df71aba2201ef752d2ee"


def near(actual, expected):
    assert abs(D(actual) - expected) < D("1e-8"), (actual, expected)


def excess(row, prefix):
    a = abs(D(row[prefix + "m1_knm"]))
    b = abs(D(row[prefix + "m2_knm"]))
    change = b - D("1.4") * a
    near(row[prefix + "excess_knm"], change)
    if prefix:
        assert a > D("1e-9")
        near(row[prefix + "ratio"], b / a)
    return change > D("1e-9") * (1 + max(a, b))


def tables(folder):
    receipt = json.loads((folder / "manifest.json").read_bytes())
    assert receipt["schema"] == "rc37-csv-v1" and receipt["status"] == "REVIEW_REQUIRED"
    assert not receipt["designTransferAllowed"] and not receipt["fabricationApproved"]
    assert receipt["sourceRowsReclassified"] == receipt["ctShearKN"] == 0
    assert receipt["engineeringQualification"] == "NOT_ESTABLISHED"
    assert receipt["sectionAnalysis"] == "SAMPLED"
    assert receipt["sectionFailures"] == {"direct": 0, "sway": 0}
    assert (receipt["source"], receipt["reference"], receipt["pair"], receipt["schedule"]) == (
        PROPOSED, ORIGINAL, PAIR, SCHEDULE)
    specs = {e["file"]: e for e in receipt["files"]}
    assert len(specs) == len(receipt["files"]) == 6

    def read(name, expected):
        path = folder / ("rc37-" + name + ".csv")
        meta = specs[path.name]
        assert not path.is_symlink() and path.stat().st_size == meta["bytes"] < 2**21
        raw = path.read_bytes()
        assert raw.startswith(b"\xef\xbb\xbf") and raw.count(b"\r\n") == expected + 1
        assert sha256(raw).hexdigest() == meta["sha256"]
        reader = csv.DictReader(StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
        assert len(reader.fieldnames) == len(set(reader.fieldnames))
        rows = list(reader)
        assert len(rows) == meta["rows"] == expected
        for r in rows:
            assert None not in r and None not in r.values()
            assert r["review"] == "설계·시공 미승인" and r["source_rows_reclassified"] == "0"
            assert r["design_transfer_allowed"] == r["fabrication_approved"] == "FALSE"
            assert r["engineering_qualification"] == "NOT_ESTABLISHED"
            if name != "joints":
                assert r["pair_id"] == PAIR and D(r["ecc_fraction"]) == 0
            if name != "faces":
                assert r["j37_sha256"] == PROPOSED
                if name != "joints":
                    assert r["r35_sha256"] == ORIGINAL
        return rows

    return read


def intervals(read, method, expected):
    members = read("members-" + method, 702)
    zones = read("zones-" + method, expected[0])
    pairs = {(m["member"], m["combo"]): m for m in members}
    assert len(pairs) == 702
    assert len({k[0] for k in pairs}) == 39 and len({k[1] for k in pairs}) == 18
    by_key = defaultdict(list)
    widths = []
    for row in zones:
        key = row["member"], row["combo"]
        parent = pairs[key]
        assert row["member_change"] == parent["change"]
        for k in ("role", "method", "length_m"):
            assert parent[k] == row[k]
        start, end = D(row["start_m"]), D(row["end_m"])
        assert 0 <= start < D(row["witness_m"]) < end <= D(row["length_m"])
        assert start <= D(row["max_excess_m"]) <= end
        width = (end - start) * 1000
        near(row["width_mm"], width)
        widths.append(width)
        assert row["axis"] in ("My", "Mz") and row["contains_first_zero"] == "TRUE"
        assert abs(D(row["m1_knm"])) < D("1e-9")
        assert excess(row, "") and excess(row, "witness_")
        for p in ("", "witness_"):
            assert row[p + "pm_status"] == "OK" and 0 <= D(row[p + "pm_ratio"]) <= 1
        by_key[key].append(row)
    roles = Counter()
    inside = 0
    for key, member in pairs.items():
        entries = by_key.get(key, [])
        assert member["method"] == method
        assert int(member["j37_zones"]) == len(entries)
        assert sorted(int(r["zone"]) for r in entries) == list(range(1, len(entries) + 1))
        assert member["j37_over_14"] == member["r35_over_14"] == str(bool(entries)).upper()
        clear = any(r["clear_overlap"] == "TRUE" for r in entries)
        assert member["j37_clear_over_14"] == str(clear).upper()
        inside += clear
        if entries:
            assert member["j37_governing_pm_status"] == "OK"
            roles[member["role"]] += 1
    assert (len(by_key), roles["COMPRESSION"], roles["RESTRAINING_BEAM"], inside) == expected[1:5]
    assert sum(t < 1 for t in widths) == expected[5]
    return dict(pairs=len(by_key), zones=len(widths), clear=inside,
                belowOneMm=sum(t < 1 for t in widths),
                widthsMm=[float(x) for x in (min(widths), median(widths), max(widths))])


def cages(rows):
    columns = defaultdict(list)
    panels = Counter()
    steps = changes = short = 0
    for r in rows:
        columns[r["grid"]].append(r)
    assert len(columns) == 6
    for grid, stack in columns.items():
        prev = None
        for i, row in enumerate(sorted(stack, key=lambda v: D(v["z_mm"]))):
            assert row["schedule_sha256"] == SCHEDULE and row["phase"] == str(i % 2)
            assert row["zone"][2:] == grid[1:] and row["floor"] == row["zone"][1]
            z = D(row["z_mm"])
            near(z, D(row["base_mm"]) + D(row["local_z_mm"]))
            panel = row["kind"] == "접합부"
            if panel:
                panels[row["zone"]] += 1
            assert panel == row["zone"].startswith("N")
            if prev is not None:
                pitch = z - D(prev["z_mm"])
                assert 0 < pitch <= D("114.6")
                near(row["below_mm"], pitch)
                near(prev["above_mm"], pitch)
                near(row["orthogonal_below_mm"], pitch - D("43.9"))
                assert row["alternate_below"] == "TRUE"
                changed = prev["zone"] != row["zone"]
                assert row["interface_below"] == str(changed).upper()
                changes += changed
                if panel and not changed:
                    steps += 1
                    short += pitch < 2 * (D("12.7") + D(80) / 3)
            else:
                assert not row["below_mm"]
            s = max(D(row[k] or 0) for k in ("below_mm", "above_mm"))
            near(row["governing_mm"], s)
            factor = s * D("582.3") * 40 / 500
            required = max(D(".3") * factor * (D(675)**2 / D(595)**2 - 1), D(".09") * factor)
            for axis, shift, pairs in [("x", D("15.6"), "CT1_2:7/CT2_3:8/CT3_4:9"),
                                       ("y", D("-15.6"), "CT4_11:12/CT5_13:14/CT6_15:16")]:
                near(row[axis + "_required_mm2"], required)
                near(row[axis + "_provided_mm2"], 5 * D("126.7"))
                near(row[axis + "_ratio"], required / D("633.5"))
                assert (row[axis + "_outer_only"] == "NG") == (required > D("253.4")) == panel
                assert row[axis + "_ct_pairs"] == pairs
                near(row[axis + "_ct_z_mm"], z + shift)
                near(row[axis + "_ct_offset_mm"], shift)
                for k, suffix in enumerate(("_first_hook_deg", "_second_hook_deg")):
                    assert int(row[axis + suffix]) == (90 if (i + k) % 2 else 135)
            near(row["orthogonal_same_mm"], D("18.5"))
            near(row["individual_bar_limit_mm"], D(80) / 3)
            assert row["individual_ct_screen"] == "NG" and row["compaction_waiver"] == "FALSE"
            assert D(row["ct_shear_credit_kn"]) == 0 and row["placement"] == "시공성 미확인"
            prev = row
        assert not prev["above_mm"]
    assert len(panels) == 18 and set(panels.values()) == {12}
    assert (steps, changes, short) == (198, 30, 180)
    return dict(levels=len(rows), panels=len(panels), transitions=changes, short=short)


if __name__ == "__main__":
    if not __debug__ or len(sys.argv) != 3 or sys.argv[1] != "--check":
        raise SystemExit("python -I -B -S tools/elastic/rc37-ledger.py --check CSV_DIRECTORY")
    read = tables(Path(sys.argv[2]))
    faces = read("faces", 8)
    face_keys = {(r["method"], r["member"], r["side"]) for r in faces}
    assert face_keys == {(k, m, "i" if m.endswith("0") else "j") for k in ("direct", "sway")
                         for m in ("BY200", "BY210", "BY201", "BY211")}
    for r in faces:
        assert r["axis"] == "Mz" and excess(r, "r35_") and not excess(r, "j37_")
        assert r["r35_over_14"] == "TRUE" and r["j37_over_14"] == "FALSE"
    print(json.dumps(dict(direct=intervals(read, "direct", (1184, 692, 314, 378, 690, 802)),
                          sway=intervals(read, "sway", (620, 474, 246, 228, 456, 304)),
                          cages=cages(read("joints", 1010)), status="REVIEW_REQUIRED")))
