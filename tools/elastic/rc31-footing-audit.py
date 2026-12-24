"""Numerical cross-check of the RC31 example's assumed footing model.

Test this scenario with standard Python using the Books and the review packet
from tools/rc31.mjs or the corresponding browser downloads. No site information
is inferred from other buildings. The assumptions remain unverified even when
all the numerical comparisons succeed.
"""
import argparse
import json
import math
from pathlib import Path


def need(ok, detail):
    if not ok:
        raise ValueError(detail)


def verify(model, run):
    details = model["designDetails"]
    soil, = details["ground"]
    need(soil["basisStatus"] == "assumed" and soil["bearingBasis"] == "gross"
         and soil["allowableBearing"] == 150 and soil["settlementLimit"] == .025
         and soil["settlementLayers"] == ["2:25000:1", "4:45000:1"], "unknown ground assumption")
    material, = [x for x in model["materials"] if x["id"] == "concrete" and x["version"] == 1]
    need(material["density"] == 2.4, "footing density")
    footings = {f["id"]: f for f in details["foundations"]}
    fixed = {n["id"]: (n["x"], n["y"]) for n in model["nodes"] if n.get("support") == "fixed"}
    need(len(footings) == len(details["foundations"]) == len(fixed) == 6
         and {f["nodeId"] for f in footings.values()} == set(fixed), "footing scope")
    combos = {c["id"]: c for c in model["loadCombinations"]}
    responses = {c["id"]: c["reactions"] for c in run["responses"]}
    inputs = run["footingReview"]["rows"]
    records = {(c["comboId"], c["footingId"]): c for c in inputs}
    need(len(combos) == len(run["responses"]) == 21 and set(combos) == set(responses)
         and len(records) == len(inputs) == 126, "load cases")
    axis = ("rx", "ry", "rz", "rmx", "rmy", "rmz")
    max_error = {}
    scopes, pairs, service, strength = set(), {}, [], []
    clearances = []
    def compare(key, calc, recorded):
        err = abs(calc - recorded)
        need(math.isfinite(err) and err <= 1.e-9, f"{key} mismatch {calc} / {recorded}")
        max_error[key] = max(max_error.get(key, 0.), err)

    for cid, combo in combos.items():
        settlements = {}
        reactions = {p["node"]: p for p in responses[cid]}
        need(len(responses[cid]) == 6 and set(reactions) == set(fixed), "support scope")
        for name, f in footings.items():
            node = f["nodeId"]
            row = records[cid, name+"@1"]
            need(row["entityId"] == "foundation:"+node and row["purpose"] == combo["type"]
                 and row["groundId"] == "RC31-G@1", "scope identity")
            need((f["B"], f["L"], f["thickness"]) == (3.15, 3.15, .6)
                 and f["materialId"] == "concrete@1" and f["reactionBasis"] == "superstructure-only"
                 and f["reactionVerticalReference"] == "footing-top" and f["footingWeightCaseId"] == "D"
                 and f["differentialRotationLimit"] == .002 and f["differentialSettlementLimit"] == .015
                 and f["footprintClearance"] == .2, "unsupported footing or assumptions")
            check = {x["checkId"].removeprefix("foundation-"): x for x in row["checks"]}
            need(len(check) == len(row["checks"]), "duplicate check")
            reaction = reactions[node]
            for k in axis:
                compare("reactionKN" if len(k)==2 else "reactionKNm", reaction[k], row["reaction"][k])
            width, h = f["B"], f["thickness"]
            area = width**2
            weight = material["density"] * 9.80665 * area * h * combo["factors"]["D"]
            # Move the column force to the base before finding the pressure plane.
            n = weight + reaction["rz"]
            mx = reaction["rmx"] - h * reaction["ry"]
            my = reaction["rmy"] + h * reaction["rx"]
            ledger = row["loadLedger"]
            compare("selfWeightKN", weight, ledger["distributedN"])
            compare("baseForceKN", n, ledger["totalN"])
            for k, value in zip(("totalMx", "totalMy", "totalMz"), (mx, my, reaction["rmz"])):
                compare("baseMomentKNm", value, ledger[k])
            # Evaluate all four corners. Verify force and signed moments by
            # integrating that same field with a separate 2 x 2 Gauss rule.
            plane = row["contact"]["pressurePlane"]
            a, b, c = plane
            half = width/2
            corners = [a+b*x+c*y for x in (-half,half) for y in (-half,half)]
            need(row["contact"]["contact"] == "full" and min(corners)>0, "full contact required")
            radius = half / math.sqrt(3)
            gauss = [(x, y, (a+b*x+c*y)*area/4) for x in (-radius,radius) for y in (-radius,radius)]
            compare("pressureForceKN", n, sum(q for x,y,q in gauss))
            compare("pressureMomentKNm", mx, sum(y*q for x,y,q in gauss))
            compare("pressureMomentKNm", my, -sum(x*q for x,y,q in gauss))
            compare("pressureKPa", min(corners), row["contact"]["qmin"])
            compare("pressureKPa", max(corners), row["contact"]["qmax"])
            compare("resultantPosition", max(abs(mx),abs(my))/(n*half), check["overturning"]["ratio"])
            xy = fixed[node]
            clear = min(math.hypot(*(max(abs(v-w)-width,0.) for v,w in zip(xy,other)))
                        for key,other in fixed.items() if key != node)
            clearances.append(clear)
            compare("clearanceM", clear, check["plan-clearance"]["minimumClearance"])
            compare("clearanceRatio", .2/clear, check["plan-clearance"]["ratio"])
            if combo["type"] != "service":
                strength.extend(corners)
                continue
            service.extend(corners)
            scopes.add(row["scopeHash"])
            for field in ("ground-review", "settlement", "differential-settlement"):
                need(check[field]["status"] == "NOT_CHECKED", "external review remains required")
            compare("bearingRatio", max(corners)/150, check["bearing"]["ratio"])
            settlement = max(corners) * (2/25000 + 4/45000)
            compare("settlementM", settlement, check["settlement"]["demand"])
            compare("settlementRatio", settlement/.025, check["settlement"]["ratio"])
            settlements[name] = (xy, settlement, check["differential-settlement"])
        for name, (xy, val, diff) in settlements.items():
            targets = {v["peerId"]: v for v in diff["pairs"]}
            need(len(diff["pairs"]) == 5 and set(targets) == set(footings)-{name}, "pair scope")
            high = 0.
            for peer, record in targets.items():
                coords, other, _ = settlements[peer]
                dist = math.dist(xy, coords)
                delta = abs(val-other)
                ratio = max(delta/.015, delta/dist/.002)
                compare("separationM", dist, record["distance"])
                compare("differenceM", delta, record["difference"])
                compare("rotation", delta/dist, record["rotation"])
                compare("differentialRatio", ratio, record["ratio"])
                high = max(high, ratio)
                pairs[cid, *sorted((name,peer))] = (delta, delta/dist)
            compare("differentialRatio", high, diff["ratio"])
    need(len(scopes) == 18 and len(pairs) == 45, "incomplete settlement report")
    return {"footingCombinations": len(records), "serviceScopes": len(scopes),
            "distinctServicePairs": len(pairs), "minimumClearanceM": min(clearances),
            "grossContactKPa": {"service": [min(service), max(service)],
                                "strength": [min(strength), max(strength)]},
            "maxAssumedSettlementM": max(service)*(2/25000 + 4/45000),
            "maxAssumedDifferenceM": max(p[0] for p in pairs.values()),
            "maxAssumedRotation": max(p[1] for p in pairs.values()),
            "maximumErrors": max_error, "absoluteTolerance": 1.e-9}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    def read(name):
        return json.loads((args.folder/name).read_text(encoding="utf-8"))
    packet = read("review.json")
    need(packet["version"] in ("rc31-elastic-pilot-v1","rc31-elastic-pilot-v2") and packet["selected"] == "trial"
         and packet["designTransferAllowed"] is False, "accepted pilot required")
    result = {"scope": "rc31-footing-numeric-v1", "designTransferAllowed": False,
              "groundBasis": "assumed", "externalGroundReviewRequired": True,
              "sourceHashes": {key: packet[key]["sourceHash"] for key in ("before", "trial")}}
    for key, filename in (("before","before-book.json"), ("trial","selected-book.json")):
        model = read(filename)["pages"][0]["model"]
        need(model["meta"]["projectId"] == "RC31-THREE-STOREY-V1", "RC31 required")
        result[key] = verify(model, packet[key])
    result["ok"] = True
    print(json.dumps(result,allow_nan=False))
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as stream:
            json.dump(result, stream, indent=2, allow_nan=False)
            stream.write("\n")


if __name__ == "__main__":
    main()
