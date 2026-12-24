"""Audit RC31 row coverage and trace unresolved, failed and method-review checks.

Uses synthetic Books, review.json, check ledgers and any paired first-order.json.
This verifies evidence consistency. Equation verification, code qualification
and design approval are outside its scope.

The trace contains one row per stage and check with an unresolved basis,
incompleteness, method review or NG. Missing and failed links may overlap.
The first-order comparison never changes the direct disposition.
"""
import argparse
import csv
import hashlib
import json
import math
import re
import runpy
from collections import Counter, defaultdict
from pathlib import Path

book = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
need = book["need"]
STATUSES = ("OK", "NG", "N_A", "WARN", "FAILED", "NOT_CHECKED")
PARENTS = {"rc-code-compliance", "foundation-code-compliance"}
GROUND = {"foundation-ground-review", "foundation-settlement", "foundation-differential-settlement"}
STRENGTH = set("""rc-stability rc-section-strength rc-shear-y rc-shear-z rc-torsion
    joint-shear joint-probable-forces foundation-flexure foundation-one-way-shear
    foundation-punching foundation-reinforcement foundation-column-transfer""".split())
# The pilot's Coulomb sliding check also requires a service combination.
SERVICE = GROUND | {"rc-deflection", "rc-serviceability", "foundation-bearing", "foundation-sliding"}
# Independent inventory of the checks required by this pilot. Derive the
# multiplicity and the two optional scopes from each actual Book.
MEMBER = set("""rc-section-strength rc-stability rc-shear-y rc-shear-z rc-spacing rc-cover
    rc-reinforcement-ratio rc-confinement rc-anchorage rc-splices rc-deflection
    rc-serviceability rc-torsion rc-code-compliance""".split())
JOINT = set("""joint-equilibrium joint-probable-forces joint-shear joint-confinement
    joint-hoop-detail joint-bar-congestion joint-member-strength-ratio
    joint-anchorage joint-stiffness""".split())
FOOTING = set("""foundation-bearing foundation-ground-review foundation-sliding
    foundation-overturning foundation-flexure foundation-one-way-shear foundation-punching
    foundation-reinforcement foundation-spacing foundation-depth foundation-distribution
    foundation-anchorage foundation-column-transfer foundation-settlement
    foundation-code-compliance""".split())
COLUMNS = ("comboId", "entityId", "checkId", "status", "ratio", "x", "demand",
           "capacity", "reason", "incomplete", "review", "codeStatus")
NUMBERS = ("ratio", "x", "demand", "capacity")


def read(path):
    return json.loads(path.read_bytes(), object_pairs_hook=book["unique"],
                      parse_constant=lambda v: need(False, "invalid number " + v))


def identifier(value):
    need(isinstance(value, str) and value and "|" not in value, "bad identifier")
    return value


def inventory(model):
    details = model["designDetails"]
    rules, purposes, bars = {}, {}, defaultdict(list)
    for item in model["loadCombinations"]:
        cid = identifier(item["id"])
        need(cid not in purposes and item["type"] in ("service", "strength"), "bad combination " + cid)
        purposes[cid] = item["type"]
    for item in model["members"]:
        eid = identifier(item["id"])
        need(eid not in rules and ":" not in eid, "bad member " + eid)
        rules[eid] = MEMBER
    for detail in details["reinforcement"]:
        bars[detail["memberId"]].append(detail)
    for item in details["connections"]:
        eid = "joint:" + identifier(item["nodeId"])
        need(eid not in rules, "duplicate " + eid)
        rules[eid] = JOINT
    for item in details["foundations"]:
        eid = "foundation:" + identifier(item["nodeId"])
        need(eid not in rules, "duplicate " + eid)
        rules[eid] = FOOTING.copy()
        if "differentialSettlementBasis" in item:
            rules[eid].add("foundation-differential-settlement")
        if "footprintClearance" in item or "footprintClearanceReference" in item:
            rules[eid].add("foundation-plan-clearance")
    need(all((purposes, model["members"], details["connections"], details["foundations"])), "empty scope")
    # A column crack check is owned by the sustained service combination.
    # Other service rows may only defer to a real owner in the same Book.
    spliced = {s["memberId"] for s in details.get("splices", [])}
    exclusions = {}
    for eid, records in bars.items():
        need(eid in rules, "reinforcement without member " + eid)
        if eid not in spliced and all(d.get("lapRequired") is False for d in records):
            for cid in purposes:
                exclusions[cid, eid, "rc-splices"] = "EXPLICIT_NO_LAP_DECLARATION"
        if all(d.get("crackControlStandard", "").endswith("-appendix") for d in records):
            owners = {d.get("serviceSustainedComboId") for d in records}
            if len(owners) == 1 and purposes.get(next(iter(owners))) == "service":
                for cid, purpose in purposes.items():
                    if purpose == "service" and cid not in owners:
                        exclusions[cid, eid, "rc-serviceability"] = "CRACK_WIDTH_OWNED_BY_SUSTAINED_COMBINATION"
    special = any(p.get("structuralSystem") == "special-rc-frame" for p in details.get("profiles", []))
    return purposes, rules, exclusions, special


def screening(model, run, purposes, exclusions):
    """Bind first-order exclusions to the same frame and reported screen.

    rc33-independent.py separately checks the solution, forces and drifts.
    """
    screen = run["screen"]
    nodes = {n["id"]: n for n in model["nodes"]}
    sections = {s["id"] + "@" + str(s["version"]): s for s in model["sections"]}
    beams, columns = set(), {}
    for m in model["members"]:
        a, b = nodes[m["n1"]], nodes[m["n2"]]
        if m["id"].startswith("C"):
            dims = sections[m["secId"]]["params"]
            need(a["x"] == b["x"] and a["y"] == b["y"] and a["z"] < b["z"] and
                 dims["B"] == dims["H"] > 0, "column geometry")
            columns[m["id"]] = (b["z"] - a["z"], .3*dims["B"]/1000)
        else:
            need(m["id"].startswith(("BX", "BY")) and a["z"] == b["z"] and
                 (a["x"] == b["x"] or a["y"] == b["y"]) and any(d["type"] == "rigid"
                 and {m["n1"], m["n2"]} <= set(d["nodeIds"]) for d in model["diaphragms"]),
                 "unsupported beam exclusion")
            beams.add(m["id"])
    pending = {(eid, axis) for eid in columns for axis in ("X", "Y")}
    for c in screen["columns"]:
        key = c["memberId"], c["axis"]
        length, radius = columns[key[0]]
        need(key in pending and c["length"] == length and c["radius"] == radius and c["k"] == 1
             and c["slenderness"] == length/radius and c["limit"] == screen["limitSlenderness"] == 22,
             "invalid column evidence " + str(key))
        pending.remove(key)
    need(not pending and run["extra"], "missing screen cases")
    axial = 0
    for case in run["responses"] + run["extra"]:
        present = set(beams)
        for force in case["forces"]:
            if force["id"] in beams:
                present.remove(force["id"])
                axial = max(axial, abs(force["N"]), abs(force["end"][0]), abs(force["end"][6]))
        need(not present, "missing beam force")
    need(axial == screen["maxBeamAxial"] and axial <= 1e-8, "beam axial exclusion")
    ratios = {eid: length/radius for eid, (length, radius) in columns.items()}
    # Preserve the distinction between observed storey ratios and envelopes
    # for unsheared directions. A fabricated zero is not a measured ratio.
    elevations = {nodes[m["n2"]]["z"] for m in model["members"] if m["id"] in columns}
    locations = {(level, axis) for level in range(1, len(elevations)+1) for axis in ("X", "Y")}
    need(len(screen["floors"]) == len(locations) and
         {(r["level"], r["axis"]) for r in screen["floors"]} == locations, "missing storey directions")
    expected = {(c["id"], level, axis): next((k for k, v in c["factors"].items() if v and
                k.startswith(("E"+axis, "W"+axis))), None)
                for c in model["loadCombinations"] if c["type"] == "strength" for level, axis in locations}
    observed = 0
    for row in screen["stories"]:
        key = row["comboId"], row["level"], row["axis"]
        need(key in expected and row["pattern"] == expected.pop(key), "wrong story " + str(key))
        if row["pattern"] is None:
            need(row["q"] is None and row["flexibility"] is None and row["shear"] == 0,
                 "unexpected unsheared Q " + str(key))
        else:
            observed += 1
            need(abs(row["shear"]) > 1e-8 and row["height"] > 0 and row["q"] > 0
                 and row["flexibility"] == row["drift"]/(abs(row["shear"])*row["height"])
                 and row["q"] == row["sumPu"]*row["flexibility"], "invalid observed Q " + str(key))
    need(not expected and screen["observed"] == observed and
         screen["undefinedQ"] == len(screen["stories"])-observed, "missing story ratios")
    q = max(t["q"] for t in screen["stories"] if t["q"] is not None)
    envelope = max(t["envelope"] for t in screen["stories"])
    eligible = q <= .05 and envelope <= .05 and max(ratios.values()) <= 22
    need(screen["eligible"] is eligible and screen["globalStabilityQualified"] is False and
         screen["maxQ"] == q and screen["limitQ"] == .05 and screen["maxEnvelope"] == envelope
         and screen["maxSlenderness"] == max(ratios.values()), "unsupported first-order eligibility")
    for row in run["rows"]:
        cid, eid = row["comboId"], row["entityId"]
        if row["checkId"] != "rc-stability" or purposes[cid] != "strength":
            continue
        if not eligible:
            need(row["status"] == "NOT_CHECKED" and row["reason"] == "RC33_FIRST_ORDER_ELIGIBILITY_REQUIRED",
                 "ineligible first-order study")
        elif eid in beams:
            exclusions[cid, eid, "rc-stability"] = "RC33_DIAPHRAGM_BEAM_AXIAL_COMPATIBILITY"
        else:
            need(row["status"] == "OK" and row["review"] and row["reason"] == "RC33_SHORT_COLUMN_SCREEN_SATISFIED"
                 and row["demand"] == ratios[eid] and row["capacity"] == 22 and row["ratio"] == ratios[eid]/22,
                 "invalid first-order column " + eid)


def validate(row, key, purpose, na, special, first_order):
    check = key[2]
    label = "|".join(key)
    status, code, reason = row["status"], row["codeStatus"], row["reason"]
    need(status in STATUSES and code in ("CLAUSE_APPLIED", "NOT_ESTABLISHED")
         and type(row["incomplete"]) is bool and type(row["review"]) is bool
         and (reason is None or isinstance(reason, str)), "bad row " + label)
    for field in NUMBERS:
        n = row[field]
        need(n is None or type(n) in (int, float) and math.isfinite(n), "bad number " + label)
    if status in ("WARN", "FAILED", "NOT_CHECKED") or row.get("incompleteReasons"):
        need(row["incomplete"], "concealed incomplete " + label)
    if row["review"] or row["incomplete"]:
        need(code != "CLAUSE_APPLIED", "premature clause claim " + label)
    expected = "strength" if check in STRENGTH else "service" if check in SERVICE else None
    if expected and purpose != expected:
        na = "CHECK_REQUIRES_" + expected.upper() + "_COMBINATION"
    if na or status == "N_A":
        need(na and status == "N_A" and reason == na and row["ratio"] is None and
             not row["incomplete"], "false exclusion " + label)
    if check not in PARENTS:
        need(not row.get("missing") and not row.get("failed"), "misplaced links " + label)
    if check == "rc-confinement" and special and status in ("OK", "NG"):
        need(row.get("specialFrame"), "missing special frame checks " + label)
    if status == "OK":
        need(row["ratio"] is None or row["ratio"] <= 1 + 1e-9, "excess marked OK " + label)
        need(all(v["status"] == "OK" and (v["ratio"] is None or v["ratio"] <= 1 + 1e-9)
                 for v in row.get("specialFrame", [])),
             "hidden frame failure " + label)
    if check == "rc-stability" and status in ("NG", "OK") and not first_order:
        axes = row["moments"]
        need([a["axis"] for a in axes] == ["My", "Mz"] and
             all(type(a["exceedances"]) is int and a["exceedances"] >= 0 and
                 bool(a["exceedances"]) == bool(a["diagnostic"]["intervals"]) for a in axes)
             and (status == "NG") == any(a["exceedances"] for a in axes), "stability mismatch " + label)


def match_ids(ids, expected, label):
    need(isinstance(ids, list) and len(ids) == len(expected) and set(ids) == expected, label)


def aggregate(children, parent, label):
    active = {k: v for k, v in children.items() if k not in PARENTS and v["status"] != "N_A"}
    missing = {k for k, v in active.items() if v["incomplete"] or v["status"] not in ("OK", "NG")
               or v["codeStatus"] != "CLAUSE_APPLIED"}
    failed = {k for k, v in active.items() if v["status"] == "NG"}
    match_ids(parent.get("missing", []), missing, "wrong missing checks " + label)
    match_ids(parent.get("failed", []), failed, "wrong failed checks " + label)
    if missing or not active:
        status, reason = "NOT_CHECKED", "REQUIRED_KDS_CHECKS_INCOMPLETE"
    elif failed:
        status, reason = "NG", "REQUIRED_KDS_CHECK_FAILED"
    else:
        status, reason = "OK", None
    need(parent["status"] == status and parent["reason"] == reason and
         parent["incomplete"] == (status == "NOT_CHECKED"), "wrong aggregate " + label)
    return missing, failed


def match_checks(path, index, columns=COLUMNS, key_length=3):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        records = csv.DictReader(stream, strict=True)
        need(records.fieldnames == list(columns), "bad columns " + path.name)
        pending = set(index)
        for record in records:
            key = tuple(record[k] for k in columns[:key_length])
            need(key in pending and None not in record, "missing or duplicate CSV key " + str(key))
            pending.remove(key)
            for field in columns[key_length:]:
                value = index[key][field]
                got = record[field]
                if value is None:
                    value = ""
                elif type(value) in (int, float):
                    got = float(got)
                elif type(value) is bool:
                    value = str(value).lower()
                need(value == got, f"CSV mismatch {key} {field}")
        need(not pending, "missing CSV rows " + path.name)


def footing_evidence(run, index, purposes, model):
    review, details = run["footingReview"], model["designDetails"]
    need(review["designTransferAllowed"] is False, "footing approval")
    ground = [{k: v for k, v in g.items() if not k.startswith("review")} for g in details["ground"]]
    need(review["footings"] == details["foundations"] and review["ground"] == ground
         and review["combinations"] == model["loadCombinations"], "footing source changed")
    source = {"foundation:" + f["nodeId"]: (f"{f['id']}@{f['version']}", f["groundId"])
              for f in details["foundations"]}
    reactions = {}
    for response in run["responses"]:
        for r in response["reactions"]:
            key = response["id"], "foundation:" + r["node"]
            need(key not in reactions, "duplicate reaction " + str(key))
            reactions[key] = {k: v for k, v in r.items() if k != "node"}
    pending = {k for k, v in index.items() if k[1].startswith("foundation:") and v["status"] != "N_A"}
    cases = {k[:2] for k in pending}
    blockers, scopes = {}, set()
    counts, reasons, code = Counter(), Counter(), Counter()
    for case in review["rows"]:
        scope = case["comboId"], case["entityId"]
        need(scope in cases and case["purpose"] == purposes[scope[0]], "unexpected footing " + str(scope))
        cases.remove(scope)
        need((case["footingId"], case["groundId"]) == source[scope[1]]
             and case["reaction"] == reactions.pop(scope), "wrong footing source " + str(scope))
        if case["purpose"] == "service":
            token = case["scopeHash"]
            need(re.fullmatch("[a-f0-9]{64}", token) and token not in scopes, "invalid ground scope")
            scopes.add(token)
        for check in case["checks"]:
            key = (*scope, check["checkId"])
            label = "footing mismatch " + "|".join(key)
            need(key in pending, label)
            pending.remove(key)
            row = index[key]
            for field in ("status", "codeStatus", "reason", "ratio", "demand", "capacity"):
                need(check.get(field) == row[field], label + " " + field)
            for field in ("missing", "failed"):
                match_ids(check.get(field + "CheckIds", []), set(row.get(field, [])), label)
            flags = check.get("codeBlockers", [])
            need(check.get("methodReviewRequired", False) is row["review"] and
                 ("METHOD_REVIEW_REQUIRED" in flags) == row["review"] and
                 bool(flags) == (row["codeStatus"] != "CLAUSE_APPLIED"), label + " code basis")
            blockers[key] = flags
            if row["incomplete"]:
                reasons[row["reason"] or "CHECK_INCOMPLETE"] += 1
            if flags and key[2] not in PARENTS and key[2] != "foundation-ground-review":
                code[key[2]] += 1
            counts["failedCheckCount"] += row["status"] == "NG"
            counts["uncheckedCount"] += row["status"] == "NOT_CHECKED"
            counts["externalReviewCount"] += key[2] == "foundation-ground-review" and row["status"] == "NOT_CHECKED"
    need(not cases and not pending and not reactions, "incomplete foundation evidence")
    expected = dict(counts, footingCount=len(source), combinationCount=len(purposes), scopeCount=len(scopes),
                    pendingByReason=reasons, codeReviewByCheck=code)
    summary = review["summary"]
    status = "NG" if counts["failedCheckCount"] else "INPUT_REQUIRED" if summary["missingInputCount"] else "PENDING_REVIEW"
    need(all(summary[k] == v for k, v in expected.items()) and review["status"] == status,
         "wrong footing summary")
    return blockers


def external(row):
    return row["incomplete"] and row["checkId"] in GROUND and bool(re.search(
        "GROUND|SETTLEMENT|SOIL|GEOTECH|DIFFERENTIAL_METHOD", row["reason"] or ""))


def summarize(rows):
    counts = Counter({k: 0 for k in STATUSES})
    reasons, failures, by_check, entities = Counter(), Counter(), {}, set()
    methods = ground = aggregates = 0
    for row in rows:
        check, status = row["checkId"], row["status"]
        counts[status] += 1
        entry = by_check.setdefault(check, dict(applicable=0, ng=0, incomplete=0, na=0, max=None))
        entry["na" if status == "N_A" else "applicable"] += 1
        methods += row["review"]
        if status == "NG":
            entities.add(row["entityId"])
            entry["ng"] += 1
            failures[check] += 1
        if row["incomplete"]:
            entry["incomplete"] += 1
            reasons[row["reason"] or "UNSPECIFIED"] += 1
            ground += external(row)
            aggregates += check in PARENTS
        if row["ratio"] is not None and (entry["max"] is None or row["ratio"] > entry["max"]["ratio"]):
            entry["max"] = {k: row[k] for k in ("ratio", "entityId", "comboId", "x")}
    pending = sum(reasons.values())
    return dict(total=len(rows), counts=counts, incomplete=pending, independentGround=ground,
                aggregates=aggregates, otherOpen=pending-ground-aggregates, methodReview=methods,
                failedEntities=len(entities), failedMembers=sum(":" not in e for e in entities),
                byReason=reasons, ngByCheck=failures, byCheck=by_check)


def trace(stage, groups, blockers, records):
    # These flags overlap. Count a detail once in the trace even if its
    # aggregate lists it as both a failure and a missing code application.
    patterns = Counter()
    parents, checks = defaultdict(Counter), defaultdict(Counter)
    total = Counter(tracedRows=0)
    for (cid, eid), group in groups.items():
        aggregate_ids = PARENTS & group.keys()
        parent = next(iter(aggregate_ids), None)
        missing, failed = set(), set()
        if parent:
            missing, failed = aggregate(group, group[parent], f"{cid}|{eid}|{parent}")
            status = group[parent]["status"]
            parents[parent].update(total=1, missingLinks=len(missing), failedLinks=len(failed),
                                   failedOutsideMissing=len(failed - missing), withFailure=int(bool(failed)),
                                   incompleteWithFailure=int(bool(failed) and group[parent]["incomplete"]))
            parents[parent][status] += 1
            patterns[parent, status, tuple(sorted(missing))] += 1
        for check, row in group.items():
            status = row["status"]
            detail = check not in PARENTS
            active = status != "N_A"
            applied = row["codeStatus"] == "CLAUSE_APPLIED"
            flags = dict(incomplete=row["incomplete"], independentGround=external(row),
                         methodReview=row["review"], methodExcluded=row["review"] and not active,
                         methodIncomplete=row["review"] and row["incomplete"],
                         methodLinked=row["review"] and check in missing,
                         detailNG=detail and status == "NG", aggregateNG=not detail and status == "NG",
                         missingLink=check in missing, failedLink=check in failed,
                         applicableDetails=detail and active, excludedDetails=detail and not active,
                         applied=detail and active and applied,
                         noClause=detail and active and not applied,
                         noParent=detail and active and not applied and parent is None)
            for k, value in flags.items():
                total[k] += value
                if value:
                    checks[check][k] += 1
            if not (row["incomplete"] or row["review"] or status == "NG" or flags["noClause"]):
                continue
            total["tracedRows"] += 1
            if records is not None:
                proof = blockers.get((cid, eid, check), row.get("codeBlockers", []))
                records.append([stage, cid, eid, check, status, row["ratio"], row["reason"],
                                row["codeStatus"], " ".join(proof), row["review"], row["incomplete"],
                                external(row), parent if detail else None,
                                group[parent]["status"] if parent and detail else None,
                                check in missing, check in failed])
    return dict(totals=total, parents=parents, checks=checks,
                patterns=[dict(parent=p, status=s, missing=list(m), count=n)
                          for (p, s, m), n in sorted(patterns.items())])


def audit_run(folder, stage, run, version, records, first_order=False):
    prefix = "before" if stage == "before" else "selected"
    model = book["book_model"](folder / (prefix + "-book.json"), run, version)
    purposes, rules, exclusions, special = inventory(model)
    assumed = {f"{g['id']}@{g['version']}" for g in model["designDetails"]["ground"]
               if g.get("basisStatus") == "assumed"}
    unverified = {"foundation:" + f["nodeId"] for f in model["designDetails"]["foundations"]
                  if f["groundId"] in assumed}
    if first_order:
        screening(model, run, purposes, exclusions)
    else:
        need("screen" not in run, "unexpected first-order evidence")
    need(run["globalMethodQualified"] is False and run["designTransferAllowed"] is False, "run approval")
    need(run["comboIds"] == list(purposes) == [r["id"] for r in run["responses"]], "combination scope")
    pending = {(c, e, k) for c in purposes for e, ids in rules.items() for k in ids}
    required = len(pending)
    groups, index = defaultdict(dict), {}
    for row in run["rows"]:
        key = tuple(identifier(row[k]) for k in COLUMNS[:3])
        cid, eid, check = key
        extra = (check == "foundation-footprint-fit" and eid in rules and eid.startswith("foundation:")
                 or check == "material-test-evidence" and eid not in rules)
        need(cid in purposes and key not in index and (key in pending or extra), "unexpected " + str(key))
        validate(row, key, purposes[cid], exclusions.get(key), special, first_order)
        if check in GROUND and eid in unverified and purposes[cid] == "service":
            need(external(row) and row["status"] != "OK", "assumed ground cleared " + "|".join(key))
        pending.discard(key)
        index[key] = row
        groups[cid, eid][check] = row
    need(not pending, "missing checks " + str(next(iter(pending), "")))
    coverage = dict(requiredRows=required, additionalRows=len(index)-required,
                    entities=len(rules), combinations=len(purposes))
    need(run["coverage"] == coverage, "coverage mismatch " + stage)
    blockers = footing_evidence(run, index, purposes, model)
    result = trace("firstOrder." + stage if first_order else stage, groups, blockers, records)
    summary = summarize(run["rows"])
    need(summary == run["summary"], "summary mismatch " + stage)
    csv_path = folder / (f"first-order-{stage}.csv" if first_order else prefix + "-checks.csv")
    if not first_order or csv_path.exists():
        match_checks(csv_path, index)
    result.update(sourceHash=run["sourceHash"], coverage=coverage,
                  counts=summary["counts"], ngByCheck=summary["ngByCheck"])
    return result, index


def match_exports(folder, study, direct, ledgers):
    ground = folder / "first-order-ground.json"
    if ground.exists():
        need(read(ground) == study[study["directSelected"]]["footingReview"], "wrong first-order ground review")
    story = folder / "storey-stability.csv"
    if story.exists():
        columns = ("stage", "comboId", "level", "axis", "height", "sumPu", "shear", "drift",
                   "gravityDrift", "totalDrift", "pattern", "qStatus", "q", "limitQ", "governingPattern", "envelope")
        expected = {}
        for stage in ledgers:
            screen = study[stage]["screen"]
            for row in screen["stories"]:
                key = stage, row["comboId"], str(row["level"]), row["axis"]
                need(key not in expected, "duplicate storey " + str(key))
                status = "UNDEFINED_ZERO_SHEAR" if row["q"] is None else "OBSERVED"
                expected[key] = dict(row, qStatus=status, limitQ=screen["limitQ"])
        match_checks(story, expected, columns, 4)
    causes = folder / "review-causes.csv"
    if causes.exists():
        columns = ("method", "stage", "entityId", "comboId", "aggregate", "checkId",
                   "status", "missing", "failed", "review", "codeStatus", "reason")
        expected = {}
        for method, stages in (("direct", direct), ("linear", ledgers)):
            for stage, index in stages.items():
                for (cid, eid, check), row in index.items():
                    if check not in PARENTS or not row["incomplete"]:
                        continue
                    # The parent links have already been recomputed from the details.
                    missing = set(row.get("missing", []))
                    for child in missing.union(row.get("failed", [])):
                        key = method, stage, eid, cid, check, child
                        detail = index[cid, eid, child]
                        expected[key] = dict(detail, missing=child in missing, failed=detail["status"] == "NG")
        match_checks(causes, expected, columns, 6)


def audit_first_order(path, packet, direct, records):
    raw = path.read_bytes()
    literal = json.loads(raw, parse_float=book["Literal"], object_pairs_hook=book["unique"])
    digest = literal.pop("digest")
    need(hashlib.sha256(book["canonical"](literal).encode()).hexdigest() == digest,
         "stale first-order evidence")
    del literal
    study = json.loads(raw)
    need(study["version"] == "rc33-first-order-study-v1" and study["designTransferAllowed"] is False
         and study["directSelected"] == packet["selected"] and study["disposition"] == "REVIEW_REQUIRED"
         and study["request"] == dict(packet["request"], version=2, firstOrderStudy=True)
         and study["diaphragmCollectorTransfer"] == "NOT_CHECKED",
         "wrong first-order study")
    result = dict(scope="rc33-first-order-coverage-v1", designTransferAllowed=False,
                  disposition=study["disposition"], digest=digest,
                  diaphragmCollectorTransfer=study["diaphragmCollectorTransfer"])
    ledgers = {}
    for stage in ("before", "trial"):
        run = study[stage]
        result[stage], rows = audit_run(path.parent, stage, run, packet["version"], records, first_order=True)
        result[stage]["screen"] = {k: run["screen"][k] for k in
                                   ("eligible", "observed", "undefinedQ", "globalStabilityQualified")}
        ledgers[stage] = rows
        need(direct[stage].keys() == rows.keys() and run["sourceHash"] == packet[stage]["sourceHash"],
             "first-order scope changed")
        need([r["profileHash"] for r in run["responses"]] ==
             [r["profileHash"] for r in packet[stage]["responses"]], "first-order profile changed")
        need(run["equilibrium"]["stabilityNG"] == result[stage]["ngByCheck"].get("rc-stability", 0),
             "wrong first-order stability count")
        # An exclusion under a different method is not a correction of a
        # direct-analysis failure. Keep these transitions out of resolved.
        transitions = defaultdict(Counter)
        for key, row in rows.items():
            prev = direct[stage][key]
            if prev["status"] == "NG":
                transitions[key[2]][row["status"]] += 1
            if key[2] in GROUND and external(prev):
                need(external(row) and row["status"] == prev["status"] and row["reason"] == prev["reason"],
                     "lost external review " + "|".join(key))
            if key[2] != "rc-stability":
                need((row["status"] == "N_A") == (prev["status"] == "N_A"), "new exclusion " + "|".join(key))
        result[stage]["firstOrderStatusForDirectNG"] = transitions
    match_exports(path.parent, study, direct, ledgers)
    resolved, regressions, remaining = set(), set(), set()
    for key, old in ledgers["before"].items():
        new = ledgers["trial"][key]
        a, b = old["status"], new["status"]
        if a == "NG" and b == "OK" and not new["incomplete"]:
            resolved.add("|".join(key))
        if b in ("NG", "FAILED"):
            remaining.add("|".join(key))
        worse = b == "NG" and (a != "NG" or old["ratio"] is not None and
                                (new["ratio"] is None or new["ratio"] > old["ratio"] + 1e-9))
        if (worse or b == "FAILED" or (new["incomplete"] and not old["incomplete"])
                or (a == "N_A") != (b == "N_A") or (b == "N_A" and old["reason"] != new["reason"])
                or (a == "NG" and b != "NG" and new["incomplete"])):
            regressions.add("|".join(key))
    for name, expected in (("resolved", resolved), ("remaining", remaining), ("regressions", regressions)):
        match_ids(study["comparison"][name], expected, "wrong first-order " + name)
    need(not regressions, "first-order regression")
    summary_path = path.parent / "summary.json"
    if summary_path.exists():
        summary = read(summary_path)
        if "firstOrder" in summary or (path.parent / "review-causes.csv").exists():
            selected = study[study["directSelected"]]["screen"]
            expected = {k: selected[k] for k in
                        ("maxQ", "maxEnvelope", "maxSlenderness", "observed", "undefinedQ", "eligible")}
            expected.update(version=study["version"], digest=digest, before=study["before"]["summary"],
                            trial=study["trial"]["summary"], resolved=len(resolved), regressions=len(regressions),
                            diaphragmCollectorTransfer=study["diaphragmCollectorTransfer"], designTransferAllowed=False)
            need(summary["firstOrder"] == expected and summary["firstOrder"]["designTransferAllowed"] is False,
                 "wrong first-order summary")
    result.update(resolvedCount=len(resolved), remainingCount=len(remaining), regressionCount=len(regressions))
    return result


def audit(folder, records=None, require_first_order=False):
    packet = read(folder / "review.json")
    need(packet["version"].startswith("rc31-elastic-pilot-") and packet["selected"] == "trial"
         and packet["designTransferAllowed"] is False
         and packet["engineeringQualification"] == "NOT_ESTABLISHED", "expected RC31 pilot with selected trial")
    result = dict(scope="rc31-coverage-audit-v1", designTransferAllowed=False,
                  engineeringQualification="NOT_ESTABLISHED", selected=packet["selected"])
    result["before"], previous = audit_run(folder, "before", packet["before"], packet["version"], records)
    result["trial"], current = audit_run(folder, "trial", packet["trial"], packet["version"], records)
    for stage in ("before", "trial"):
        need(packet["equilibrium"][stage]["stabilityNG"] == result[stage]["ngByCheck"].get("rc-stability", 0),
             "wrong direct stability count")
    need(previous.keys() == current.keys() and result["before"]["sourceHash"] != result["trial"]["sourceHash"],
         "before/trial scope mismatch")
    comparison = packet["comparison"]
    need(comparison["accepted"] is True and comparison["regressions"] == [] and
         comparison["uncorrected"] == [], "trial selection mismatch")
    resolved, remaining = set(), set()
    for key, old in previous.items():
        new = current[key]
        a, b = old["status"], new["status"]
        if a == "NG" and b == "OK" and not new["incomplete"]:
            resolved.add("|".join(key))
        if b == "NG":
            remaining.add("|".join(key))
        need((a == "N_A") == (b == "N_A") and (a != "N_A" or old["reason"] == new["reason"])
             and (a != "OK" or b == "OK") and (a != "NG" or b in ("NG", "OK"))
             and (b != "NG" or (a == "NG" and old["reason"] == new["reason"]))
             and (old["incomplete"] or not new["incomplete"]) and b not in ("FAILED", "WARN"),
             "trial regression " + "|".join(key))
    match_ids(comparison["resolved"], resolved, "wrong resolved rows")
    match_ids(comparison["remaining"], remaining, "wrong remaining rows")
    disposition = "NG" if remaining else "REVIEW_REQUIRED"
    need(packet["disposition"] == disposition, "wrong disposition")
    summary = {}
    if (folder / "summary.json").exists():
        summary = read(folder / "summary.json")
        need(all(summary[k] == packet[k] for k in ("version", "selected", "disposition", "engineeringQualification"))
             and summary["designTransferAllowed"] is False and summary["completed"] is True
             and summary["coverage"] == result["trial"]["coverage"]
             and summary["sourceHash"] == result["trial"]["sourceHash"]
             and summary["stability"] == dict(before=packet["before"]["stability"], selected=packet["trial"]["stability"])
             and summary["resolvedCount"] == len(resolved) and summary["regressionCount"] == 0
             and all(summary[k] == packet[k]["summary"] for k in ("before", "trial")), "summary.json mismatch")
    if (folder / "ground-review.json").exists():
        need(read(folder / "ground-review.json") == packet["trial"]["footingReview"], "ground-review.json mismatch")
    study = folder / "first-order.json"
    sidecars = ("first-order-before.csv", "first-order-trial.csv", "first-order-ground.json",
                "storey-stability.csv", "review-causes.csv")
    if any((folder / name).exists() for name in sidecars):
        need(study.exists() and all((folder / name).exists() for name in sidecars),
             "incomplete paired export")
    if require_first_order or study.exists() or "firstOrder" in summary:
        result["firstOrder"] = audit_first_order(study, packet, dict(before=previous, trial=current), records)
    result.update(ok=True, resolvedCount=len(resolved), remainingCount=len(remaining), disposition=disposition)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--output", type=Path, help="new JSON summary file")
    parser.add_argument("--csv", type=Path, help="new trace of unresolved and failed checks")
    parser.add_argument("--require-first-order", action="store_true", help="also require paired first-order.json")
    args = parser.parse_args()
    for path in (args.output, args.csv):
        if path and path.exists():
            parser.error("output already exists " + str(path))
    if args.output and args.csv and args.output.resolve() == args.csv.resolve():
        parser.error("supply different output paths")
    records = []
    try:
        result = audit(args.folder, records if args.csv else None, args.require_first_order)
    except (ValueError, LookupError, TypeError, OSError, csv.Error, AttributeError, OverflowError) as exc:
        parser.error(str(exc))
    if args.csv:
        with args.csv.open("x", encoding="utf-8-sig", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(("stage", "comboId", "entityId", "checkId", "status", "ratio", "reason",
                             "codeStatus", "codeBlockers", "methodReview", "incomplete", "independentGround",
                             "parentCheckId", "parentStatus", "missingLink", "failedLink"))
            for record in records:
                writer.writerow("'" + x if isinstance(x, str) and x.lstrip().startswith(("=", "+", "-", "@"))
                                else x for x in record)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as stream:
            json.dump(result, stream, indent=2, allow_nan=False)
            stream.write("\n")
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()
