"""Independent OpenSees check for the three declared R35 service cases.

Run in the source root with OpenSeesPy 3.8.0.0. The only analysis input
is test-book.json. Read the app packet after all six solves have finished.
"""
import argparse
import copy
import json
import math
import os
from pathlib import Path
import runpy

os.environ["OMP_NUM_THREADS"] = os.environ["OPENBLAS_NUM_THREADS"] = "1"
SW = runpy.run_path("tools/elastic/rc35-sway.py")
OP, SHIFT, need = SW["OP"], SW["SHIFT"], SW["need"]
VERSION = "rc35-service-opensees-v1"
CASES = {"D-ONLY": {"D": 1}, "SLS-DL": {"D": 1, "L": 1},
         "SLS-G": {"D": 1, "L": 1, "S": 1}}
FIELDS = ["rx", "ry", "rz", "rmx", "rmy", "rmz"]
METHODS = ("first", "direct")
TOL, BALANCE, HALF = 1e-8, 1e-7, 1e-10
GRID = {f"N0{i}{j}": (x, y, 0) for i, x in enumerate((0, 4.6))
        for j, y in enumerate((0, 3.4, 6.8))}


def numeric(value):
    return type(value) in (int, float) and math.isfinite(value)


def near(key, actual, expected, tolerance=TOL):
    need(numeric(actual) and numeric(expected) and abs(actual-expected) < tolerance,
         f"{key}: {actual!r} vs {expected!r}")
    return abs(actual-expected)


def vector(row):
    need(type(row) is list and len(row) == 6 and all(map(numeric, row)), "six finite components")
    return row


def inventory(model):
    need(model["analysisSettings"]["includeSelfWeight"] is False, "automatic self weight")
    cases = [c for c in model["loadCombinations"] if c["type"] == "service"]
    need([c["id"] for c in cases] == list(CASES) and
         all(c["factors"] == CASES[c["id"]] for c in cases), "service cases")
    types = {c["id"]: c["type"] for c in model["loadCases"]}
    need([types[k] for k in "DLS"] == ["dead", "live", "snow"], "load types")
    xyz = {r["id"]: tuple(r[a] for a in "xyz") for r in model["nodes"]}
    need({n["id"]: xyz[n["id"]] for n in model["nodes"] if n.get("support") == "fixed"}
         == GRID, "fixed support geometry")
    members = {m["id"]: m for m in model["members"]}
    areas = {s["id"]+"@"+str(s["version"]): s["properties"]["A"]
             for s in model["sections"] if "properties" in s}
    footings = model["designDetails"]["foundations"]
    need([f["nodeId"] for f in footings] == list(GRID), "foundation inventory")
    bases = []
    for f in footings:
        node = f["nodeId"]
        m = members[f["columnMemberId"]]
        need(m["id"] == "C1"+node[-2:] and m["n1"] == node and
             xyz[m["n2"]] == (*GRID[node][:2], 3.6) and
             f["reactionBasis"] == "superstructure-only" and
             f["reactionVerticalReference"] == "footing-top" and
             f["reactionMomentReference"] == "column-center" and
             not f.get("columnOffsetX") and not f.get("columnOffsetY") and
             f["footingWeightCaseId"] == "D", "reaction location "+node)
        half = 24*areas[m["secId"]]*math.dist(xyz[m["n2"]], xyz[node])/2
        rows = [r for r in model["loads"] if r.get("node") == node]
        need(len(rows) == 1 and rows[0]["type"] == "nodal" and
             rows[0]["case"] == "D" and rows[0]["dir"] == "-z", "one half-weight "+node)
        near(node, rows[0]["P"], half, HALF)
        near(node, half, 19.683, HALF)
        bases.append(dict(node=node, member=m["id"], halfD=half))
    # Vertical forces and their moments at the global origin, by basic action.
    by_load = {}
    for name, count in zip("DLS", (63, 6, 3)):
        loads = []
        for r in model["loads"]:
            if r["case"] != name:
                continue
            need(r["dir"] == "-z", "non-gravity action")
            if r["type"] == "nodal":
                (x, y, _), w = xyz[r["node"]], r["P"]
            else:
                m = members[r["member"]]
                a, b = xyz[m["n1"]], xyz[m["n2"]]
                need(r["type"] == "udl" and not r.get("shape") and a[2] == b[2], "beam UDL")
                x, y, _ = [(u+v)/2 for u, v in zip(a, b)]
                w = r["w"]*math.dist(a, b)
            need(numeric(w) and w > 0, "gravity magnitude")
            loads.append([0, 0, -w, -y*w, x*w, 0])
        need(len(loads) == count, "load count "+name)
        by_load[name] = list(map(math.fsum, zip(*loads)))
    return cases, bases, by_load


def solve(book):
    need(book.name == "test-book.json" and OP["ops"].version() == "3.8.0", "book or solver")
    model, _ = SW["read_model"](book.parent, "R35")
    cases, bases, loads = inventory(model)
    rows = []
    for case in cases:
        factors = case["factors"]
        applied = [math.fsum(f*loads[k][i] for k, f in factors.items()) for i in range(6)]
        row = dict(comboId=case["id"], offset=0, factors=factors, applied=applied,
                   iterations={}, equilibrium={})
        for method in METHODS:
            second = method == "direct"
            answer = OP["solve"](model, case, 8, second, mixed_beams=True)
            need(0 < answer["iterations"] <= 30 and answer["supports"].keys() == GRID.keys(),
                 "convergence or fixed-node inventory")
            row["iterations"][method] = answer["iterations"]
            row[method] = answer["supports"]
            # Includes the lower column nodal weight already. Do not add
            # it again to nodeReaction. The local end force excludes it.
            for b in bases:
                r = vector(row[method][b["node"]])
                p = answer["segments"][b["member"]][0][0]
                near(b["node"]+" weight", r[2]-p, b["halfD"], HALF)
            near("vertical equilibrium", math.fsum(v[2] for v in row[method].values()),
                 -applied[2], BALANCE)
            eq = SHIFT["equilibrium"](model, case, answer, second)
            for key, value in eq.items():
                near(method+" "+key, value, 0, BALANCE)
            row["equilibrium"][method] = eq
            if second:
                u = answer["displacements"]
                moments = []
                for m in model["members"]:
                    p = answer["segments"][m["id"]][0][0]
                    if not m["id"].startswith("C"):
                        near("rigid floor beam axial", p, 0)
                        continue
                    a, b = u[m["n1"]], u[m["n2"]]
                    moments.append([-p*(b[1]-a[1]), p*(b[0]-a[0])])
                row["secondary"] = [0, 0, 0, *map(math.fsum, zip(*moments)), 0]
        rows.append(row)
    OP["ops"].wipe()
    return dict(version=VERSION, solver="OpenSees 3.8.0", trial="R35", sourceHash=SW["R35_SHA"],
                domain="service-gravity", fields=FIELDS, divisions=8, designTransferAllowed=False,
                units=dict(force="kN", moment="kN.m", pressure="kPa", length="m"),
                reference="fixed support on frame at column center on footing top, including half D column load",
                xyzM=GRID, bases=bases, cases=rows,
                tolerances=dict(component=TOL, equilibrium=BALANCE, halfD=HALF))


def compare(result, app):
    for key in ("trial", "sourceHash", "domain", "fields", "divisions", "units", "reference"):
        need(result[key] == app[key], "app "+key)
    need(app.get("designTransferAllowed", False) is False, "design transfer")
    need(len(app["bases"]) == len(GRID), "base count")
    for base, other in zip(result["bases"], app["bases"]):
        need(all(base[k] == other[k] for k in ("node", "member")), "base identity")
        near("half D", base["halfD"], other["halfD"], HALF)
    need(len(app["cases"]) == len(CASES), "service count")
    counts = dict.fromkeys(METHODS, 0)
    errors = {m: dict(forceKN=0., momentKNm=0.) for m in METHODS}
    for row, other in zip(result["cases"], app["cases"]):
        cid = row["comboId"]
        need(other["comboId"] == cid and other["factors"] == CASES[cid] and
             all(map(numeric, other["factors"].values())) and numeric(other["offset"]) and
             other["offset"] == 0, "app service case "+cid)
        for key in ("applied", "secondary"):
            for a, b in zip(row[key], vector(other[key])):
                near(cid+" "+key, a, b)
        for method in METHODS:
            need(other[method].keys() == GRID.keys(), "support inventory")
            for node, values in row[method].items():
                for i, (a, b) in enumerate(zip(values, vector(other[method][node]))):
                    delta = near(f"{cid} {method} {node} {FIELDS[i]}", a, b)
                    tag = "forceKN" if i < 3 else "momentKNm"
                    errors[method][tag] = max(errors[method][tag], delta)
                    counts[method] += 1
            for value in vector(other["residual"][method]):
                near("app equilibrium", value, 0, BALANCE)
    need(counts == {"first": 108, "direct": 108}, "component count")
    return dict(counts=counts, maxAbsoluteError=errors)


def check_saved(expected, saved, path=""):
    """Compare reruns by component. Exact inventories and tolerances."""
    if isinstance(expected, dict):
        need(type(saved) is dict and expected.keys() == saved.keys(), "keys "+path)
        for key, value in expected.items():
            check_saved(value, saved[key], path+"/"+key)
    elif isinstance(expected, (tuple, list)):
        need(type(saved) is list and len(saved) == len(expected), "length "+path)
        for i, value in enumerate(expected):
            check_saved(value, saved[i], path+"/"+str(i))
    elif type(expected) is float and not path.startswith(("/tolerances/", "/xyzM/")):
        near(path, saved, expected, HALF if path.endswith("/halfD") else TOL)
    else:
        need(type(saved) is type(expected) and saved == expected, "changed "+path)


def negative_tests(result, app):
    cases = app["cases"]
    v = cases[0]["direct"]["N000"]
    invalid = [
        (("trial",), "C675"), (("sourceHash",), "0"*64), (("divisions",), 4),
        (("fields",), FIELDS[::-1]), (("reference",), "footing bottom"),
        (("bases", 0, "member"), "C101"), (("bases", 0, "halfD"), 0),
        (("cases",), cases[:2]), (("cases", 2), cases[1]), (("cases", 0, "offset"), .05),
        (("cases", 2, "factors", "S"), True), (("cases", 0, "factors", "D"), 1.2),
        (("cases", 1, "applied", 2), -10.), (("cases", 1, "secondary", 3), 0.),
        (("cases", 0, "first"), cases[0]["direct"]),
        (("cases", 0, "direct", "N000"), v[:5]),
        (("cases", 0, "direct", "N000", 0), -v[0]),
        (("cases", 0, "direct", "N000", 2), v[2]+19.683),
        (("cases", 0, "direct", "N000", 2), v[2]-19.683),
        (("cases", 0, "direct", "N000", 4), -v[4]),
        (("cases", 0, "direct", "N000", 5), math.nan),
        (("cases", 0, "direct", "N000", 5), 2*TOL),
    ]
    for path, value in invalid:
        packet = copy.deepcopy(app)
        parent = packet
        for key in path[:-1]:
            parent = parent[key]
        parent[path[-1]] = value
        try:
            compare(result, packet)
        except ValueError:
            continue
        raise ValueError("undetected mutation "+str(path))
    return len(invalid)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path, required=True)
    parser.add_argument("--app", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--report", type=Path)
    mode.add_argument("--check", type=Path)
    parser.add_argument("--test", action="store_true")
    args = parser.parse_args()
    result = solve(args.book)
    app = OP["load"](args.app)
    result["comparison"] = compare(result, app)
    if args.test:
        print("rejected mutations:", negative_tests(result, app))
    if args.check:
        check_saved(result, OP["load"](args.check))
    if args.report:
        encoded = (json.dumps(result, allow_nan=False, separators=(",", ":"))+"\n").encode()
        need(len(encoded) <= 25000, "report size")
        with args.report.open("xb") as stream:
            stream.write(encoded)
    print(json.dumps(result["comparison"], allow_nan=False))


if __name__ == "__main__":
    main()
