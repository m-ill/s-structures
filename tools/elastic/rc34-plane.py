"""Numerically audit the synthetic RC34 special-frame proposal, Python 3.11+.

Run with --book detail-book.json --compare detail-review.json [--report out.json].
Reconstruct signed principal-plane sections from physical bars, with no import
of the application section solver. The measured demands here are the exported
analysis responses. They are not a further independent structural analysis.
Units are m, MPa, kN and kN.m. No fabrication or design authorization.
"""

import argparse
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path
import runpy


def check(condition, detail):
    if not condition:
        raise ValueError(detail)


def keyed(rows, key):
    values = {r[key]: r for r in rows}
    check(len(values) == len(rows), "duplicate " + key)
    return values


def inputs(book, path):
    common = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
    raw = path.read_bytes()
    literal = json.loads(raw, parse_float=common["Literal"], object_pairs_hook=common["unique"])

    def digest(obj):
        return hashlib.sha256(common["canonical"](obj).encode()).hexdigest()

    version = json.loads(book.read_bytes())["fixtureVersion"]
    check(version in {"rc34-kds-candidate-v1", "rc33-detail-study-v1"}, "example version")
    m = common["book_model"](book, literal, version)
    source = literal["sourceHash"]
    candidate = literal["details"]["candidate"]
    schedule_hash = digest([source, candidate["schedule"], candidate["shapes"]])
    check(
        source == literal["details"]["sourceHash"] == candidate["sourceHash"]
        and candidate["scheduleHash"] == schedule_hash
        and candidate["status"] == "OK"
        and candidate["appliedToModel"] is False,
        "unverified cage source or status",
    )
    for response, design in (("direct", "joints"), ("linear", "linearJoints")):
        ref = literal[design]
        check(
            ref["sourceHash"] == literal[response]["sourceHash"] == source
            and ref["responseHash"] == digest(literal[response]["responses"])
            and ref["scheduleHash"] == schedule_hash
            and ref["status"] == "NOT_CHECKED"
            and ref["methodReviewRequired"] is True
            and ref["designTransferAllowed"] is False
            and ref["appliedToModel"] is False,
            "joint input or scope",
        )
        evidence = keyed(ref["evidence"], "id")
        check(
            all(evidence[key]["status"] == "NOT_CHECKED" for key in ("steel", "panel", "detailing")),
            "unresolved evidence reclassified",
        )
    return m, json.loads(raw)


@lru_cache(maxsize=8192)
def capacity(b, h, bars, Pu, probable):
    """Solve compression-positive section equilibrium by bisection.

    KDS 14 20 20 4.1.1-2 for fck=40 MPa. Opposite strain sign is
    accounted for by mirroring bar depths. Compression bars within
    the equivalent rectangular block displace concrete.
    """

    def state(c):
        a = min(0.8 * c, h)
        n = 0.85 * 40 * b * a * 1000
        moment = n * (h - a) / 2
        tensile = 0.0
        for depth, area in bars:
            eps = 0.0033 * (1 - depth / c)
            tensile = max(tensile, -eps)
            stress = max(-500 if probable else -400, min(400, 200000 * eps))
            force = (stress - (0.85 * 40 if depth <= a else 0)) * area * 1000
            n += force
            moment += force * (h / 2 - depth)
        phi = 1 if probable else 0.65 + 0.20 * min(1, max(0, (tensile - 0.002) / 0.003))
        return n * phi, moment * phi

    lo, hi = 1e-7, h
    for _ in range(57):
        c = (lo + hi) / 2
        if state(c)[0] < Pu:
            lo = c
        else:
            hi = c
    n, m = state(c)
    check(abs(n - Pu) < 1e-6 and m > 0, "axial equilibrium")
    if probable:
        check(
            all(0.0033 * (1 - d / c) * 200000 <= 400 + 1e-8 for d, _ in bars), "compression steel yield"
        )
    tension = [(d, a) for d, a in bars if d > c]
    area = sum(a for _, a in tension)
    d = sum(z * a for z, a in tension) / area
    return m, d, len(tension), area


class Audit:
    def __init__(self, model, candidate):
        self.errors = {}
        self.model = model
        self.nodes = keyed(model["nodes"], "id")
        self.members = keyed(model["members"], "id")
        self.cases = {v["id"]: v for v in model["loadCombinations"] if v["type"] == "strength"}
        self.joints = keyed(model["designDetails"]["connections"], "nodeId")
        self.bars = keyed(model["designDetails"]["reinforcement"], "memberId")
        self.cages = keyed(candidate["schedule"], "id")
        self.shapes = {}
        self.spans = {}
        sections = {f"{r['id']}@{r['version']}": r for r in model["sections"]}
        materials = {f"{r['id']}@{r['version']}": r for r in model["materials"]}
        columns = keyed(candidate["columns"], "member")
        check(
            len(self.cases) == len(self.joints) == len(columns) == 18
            and len(self.members) == 39
            and self.bars.keys() == self.members.keys()
            and len(self.cages) == 57
            and not model.get("shells")
            and not model.get("links")
            and not model["designDetails"].get("splices"),
            "pilot frame only",
        )
        for k, m in self.members.items():
            r = self.bars[k]
            sec = sections[m["secId"]]
            b, h = [sec["params"][t] / 1000 for t in ("B", "H")]
            self.shapes[k] = b, h
            col = k.startswith("C")
            check(
                m["type"] == "frame"
                and m["localAxis"] == {"roll": 0, "strongAxis": "z"}
                and m["releases"] == {"i": "rigid", "j": "rigid"}
                and not m.get("taper")
                and sec["shape"] == "RECT"
                and sec["dimensionUnit"] == "mm"
                and materials[m["matId"]]["strength"]["concrete"]["fck"] == 40
                and materials[r["barMaterialId"]]["strength"]["steel"]["Fy"] == 400
                and materials[r["barMaterialId"]]["elastic"]["E"] == 200000
                and materials[r["stirrupMaterialId"]]["strength"]["steel"]["Fy"] == 500
                and r["stirrups"]["legs"] == 2
                and r["start"] == 0
                and r["end"] == 1
                and all(t["area"] == t["nominalArea"] > 0 for t in r["bars"]),
                "constant rectangular sections, 40 MPa concrete and nominal reinforcement only",
            )
            n1, n2 = m["n1"], m["n2"]
            delta = [self.nodes[n2][t] - self.nodes[n1][t] for t in "xyz"]
            length = math.hypot(*delta)
            check(delta[2 if col else 0 if k.startswith("BX") else 1] == length > 0, "frame axis")
            face = "jointPanelHeight" if col else "jointWidth"
            clear = length - sum(self.joints[n][face] / 2 for n in (n1, n2) if n in self.joints)
            self.spans[k] = clear
            s = self.cages[k]
            check(
                s["status"] == "OK"
                and s["kind"] == ("column" if col else "beam")
                and abs(s["count"] * s["spacing"] - clear) < 1e-8
                and abs(s["end"] - s["start"] - clear) < 1e-8,
                "cage span",
            )
            if col:
                q = columns[k]["amount"]
                check(
                    b == h
                    and len(r["crossTieBarPairs"]) == 6
                    and s["spacing"] <= 0.07 + 1e-10
                    and {x["axis"] for x in q["directions"]} == {"B", "H"}
                    and all(
                        x["legs"] == 5 and abs(x["nominal"] - 5 * r["stirrups"]["area"]) < 1e-10
                        for x in q["directions"]
                    )
                    and q["qualifiedSeismicCredit"] is False,
                    "five-leg nominal cage only",
                )

    def compare(self, key, computed, reference, tolerance=1e-8):
        gap = abs(computed - reference)
        check(gap <= tolerance, f"{key} mismatch {computed} vs {reference}")
        self.errors[key] = max(self.errors.get(key, 0), gap)

    def section(self, k, axis, Pu):
        b, h = self.shapes[k]
        transverse = axis == "Y" and k.startswith("C")
        if transverse:
            b, h = h, b
        result = {}
        for sign, label in [(-1, "negative"), (1, "positive")]:
            bars = tuple(
                (h / 2 + sign * (-t["z"] if transverse else t["y"]), t["area"])
                for t in self.bars[k]["bars"]
            )
            moment, d, n, area = capacity(b, h, bars, Pu, True)
            design = capacity(b, h, bars, Pu, False)[0]
            result[label] = dict(probable=moment, design=design, d=d, tensionBars=n, tensionArea=area)
        return result

    def action(self, k, axis, combo, f):
        col = k.startswith("C")
        Pu = -f["N"] if col else 0
        check(Pu > 0 if col else abs(f["N"]) < 1e-8, "axial demand")
        section = self.section(k, axis, Pu)
        b, h = self.shapes[k]
        clear = self.spans[k]
        d = min(v["d"] for v in section.values())
        w = sum(
            load["w"] * combo["factors"].get(load["case"], 0)
            for load in self.model["loads"]
            if load.get("member") == k
        )
        shear = abs(f["Vz"] if col and axis == "Y" else f["Vy"])
        Ve = max(shear, sum(v["probable"] for v in section.values()) / clear + w * clear / 2)
        detail = self.bars[k]
        tie = detail["stirrups"]
        cover = detail["cover"]
        T = abs(f["Tq"])
        pitch = 0.07 if col else self.cages[k]["spacing"]
        legs = 5 if col else 2
        limit = (
            0.75
            * math.sqrt(40)
            / 12
            * (b * h) ** 2
            / (2 * (b + h))
            * 1000
            * math.sqrt(1 + 3 * Pu / (1000 * b * h * math.sqrt(40)))
        )
        x, y = b - 2 * cover - tie["diameter"], h - 2 * cover - tie["diameter"]
        Aoh = x * y
        At = T * pitch / (0.75 * 2 * 0.85 * Aoh * 500000)
        maxVs = 0.2 * (1 - 40 / 250) * 40 * b * d * 1000
        residual = 0.75 * min(maxVs, (legs * tie["area"] - 2 * At) * 500000 * d / pitch)
        combined = math.hypot(Ve / (b * d), T * 2 * (x + y) / (1.7 * Aoh * Aoh)) / (
            0.75 * 2 * math.sqrt(40) / 3 * 1000
        )
        transverse = (Ve * pitch / (0.75 * 500000 * d) + 2 * At) / (legs * tie["area"])
        check(T < limit and At <= tie["area"] and residual > 0, "torsion outside scope")

        def ratio(count, spacing):
            vs = count * tie["area"] * 500000 * d / spacing
            interval = min(d / 2, 0.6) / (2 if vs > math.sqrt(40) / 3 * b * d * 1000 else 1)
            return max(Ve / (0.75 * min(vs, maxVs)), spacing / interval)

        proposed = max(ratio(legs, pitch), Ve / residual, At / tie["area"], transverse, combined)
        return dict(
            section=section,
            Ve=Ve,
            Pu=Pu,
            T=T,
            Tlimit=limit,
            residual=residual,
            ratio=proposed,
            perimeter=ratio(2, tie["spacing"]),
            axialLimit=b * h * 4000,
        )

    def check_member(self, row, actions):
        k = row["member"]
        g = row["governing"]
        a = actions[g["combo"]]
        check(
            row["cases"] == 18
            and row["status"] == "OK"
            and row["methodReviewRequired"] is True
            and row["torsionReview"] == 0
            and row["overLimit"] == 0,
            "member status",
        )
        self.compare("clearSpan", self.spans[k], row["clear"])
        for sign in ("negative", "positive"):
            val = a["section"][sign]
            target = g["section"][sign]
            # The app enforces zero orthogonal moment using a slightly rotated
            # neutral axis. Here we deliberately stay in a principal plane.
            self.compare("MprKNm", val["probable"], target["probable"], 0.002)
            self.compare("designKNm", val["design"], target["design"], 0.002)
            self.compare("dMetres", val["d"], target["d"])
            self.compare("tensionArea", val["tensionArea"], target["tensionArea"])
            check(val["tensionBars"] == target["tensionBars"], "tension set")
        self.compare("VeKN", a["Ve"], g["Ve"], 0.002)
        self.compare("PuKN", a["Pu"], g["axial"])
        self.compare("torsionKNm", a["T"], g["torsion"]["T"])
        self.compare("thresholdKNm", a["Tlimit"], g["torsion"]["limit"])
        self.compare("reserveKN", a["residual"], g["torsion"]["residual"])
        peak = max(v["ratio"] for v in actions.values())
        self.compare("caseRatio", a["ratio"], g["ratio"], 2e-6)
        self.compare("memberRatio", peak, row["ratio"], 2e-6)
        self.compare(
            "perimeterRatio",
            max(v["perimeter"] for v in actions.values()),
            row["maxPerimeterRatio"],
            3e-6,
        )
        self.compare(
            "torsionRatio", max(v["T"] / v["Tlimit"] for v in actions.values()), row["torsion"]["ratio"]
        )
        check(
            peak <= 1
            and sum(v["perimeter"] > 1 for v in actions.values()) == row["perimeterOverLimit"],
            "member envelope or perimeter count",
        )

    def check_joint(self, row, actions):
        node, axis = row["node"], row["axis"]
        connection = self.joints[node]
        attached = {k for k, m in self.members.items() if node in (m["n1"], m["n2"])}
        check(
            set(connection["memberIds"]) == attached
            and connection["restraint"] == "rigid"
            and connection["capacityBeamScope"] == "rectangular-no-slab-participation"
            and connection["jointDesignStandard"] == "KDS-142080-2021-special-frame",
            "panel scope",
        )
        columns = sorted(v for v in attached if v.startswith("C"))
        beams = sorted(v for v in attached if v.startswith("B" + axis))
        b, h = connection["jointWidth"], connection["jointDepth"]
        check(
            b == h
            and all(self.shapes[v] == (b, h) for v in columns)
            and all(self.shapes[v][0] < 0.75 * b for v in beams),
            "unconfined panel",
        )
        # Use all beam bars. Include adverse adjacent column shear and
        # explicitly exclude slab reinforcement and any confinement increase.
        strength = sum(t["area"] for v in beams for t in self.bars[v]["bars"]) * 500000
        adjacent = max(t["Ve"] for k in columns for t in actions[k, axis].values())
        capacity = 0.75 * math.sqrt(40) * b * h * 1000
        panel = (strength + adjacent) / capacity
        self.compare("panelSteelKN", strength, row["panel"]["allForce"])
        self.compare("panelShearKN", adjacent, row["panel"]["adjacent"], 0.002)
        self.compare("panelCapacityKN", capacity, row["panel"]["capacity"])
        self.compare("panel", panel, row["panel"]["ratio"], 2e-6)
        checks = {}
        for case in self.cases:
            col = [actions[k, axis][case] for k in columns]
            beam = [actions[k, axis][case] for k in beams]
            c = sum(min(v["design"] for v in a["section"].values()) for a in col)
            r = sum(max(v["design"] for v in a["section"].values()) for a in beam)
            check(all(t["Pu"] <= t["axialLimit"] for t in col), "axial criterion activated")
            checks[case] = 1.2 * r / c
        relation = max(checks.values())
        self.compare("columnBeam", relation, row["relation"]["ratio"], 2e-6)
        self.compare(
            "criticalRelation", checks[row["relation"]["combo"]], row["relation"]["ratio"], 2e-6
        )
        check(
            row["cases"] == 18
            and row["axialThresholdCases"] == 0
            and row["status"] == "OK"
            and row["methodReviewRequired"] is True
            and max(panel, relation) <= 1,
            "joint envelope",
        )
        return panel, relation

    def anchorage(self, summary):
        through, straight, compression = [], [], []
        for node, j in self.joints.items():
            beams = [k for k in j["memberIds"] if k.startswith("B")]
            pair = [k for k in beams if k[1] == j.get("jointThroughAxis")]
            depth = j["jointDepth"]
            outer = j["jointCover"] + j["reinforcement"]["diameter"]
            core = depth - 2 * outer
            if pair:
                check(
                    len(pair) == 2 and j["jointAnchorageMode"] == "special-frame-beam-mixed",
                    "through pair",
                )
                a, b = sorted(pair, key=lambda k: self.members[k]["n1"] == node)
                check(
                    self.members[a]["n2"] == node == self.members[b]["n1"]
                    and self.bars[a]["bars"] == self.bars[b]["bars"]
                    and self.bars[a]["endExtension"] == self.bars[b]["startExtension"] == 0,
                    "unmatched through bars",
                )
                through += [20 * t["diameter"] / depth for t in self.bars[a]["bars"]]
            for k in set(beams) - set(pair):
                d = self.bars[k]
                side = "start" if self.members[k]["n1"] == node else "end"
                reach = d[side + "Extension"] - d["endSetback" + side.title()]
                check(
                    d[side + "FabricationShape"] == "straight" and abs(2 * reach - core) < 1e-8,
                    "far core face",
                )
                for t in d["bars"]:
                    db = t["diameter"]
                    check(
                        abs(t["y"]) + db / 2 <= j["jointPanelHeight"] / 2
                        and abs(t["z"]) + db / 2 <= core / 2,
                        "bar outside panel",
                    )
                    straight.append(
                        3.5 * max(0.15, 8 * db, 400 * db / (5.4 * math.sqrt(40))) / (core + outer / 1.6)
                    )
                    compression.append(
                        max(0.2, 0.25 * 400 * db / math.sqrt(40), 0.043 * 400 * db) / core
                    )
        check(
            len(through) == summary["throughPairs"] == 60
            and len(straight) == summary["straightBars"] == 336
            and summary["ends"] == len(through) * 2 + len(straight)
            and summary["status"] == "OK",
            "anchorage coverage",
        )
        self.compare("straightTension", max(straight), summary["tension"]["ratio"])
        self.compare(
            "straightCompression", max(compression), summary["compression"]["compressionRatio"]
        )
        self.compare("throughDepth", max(through), summary["crossing"]["ratio"])

    def compare_run(self, run, design):
        self.errors = {}
        responses = keyed(run["responses"], "id")
        demands = {c: keyed(responses[c]["forces"], "id") for c in self.cases}
        check(all(v.keys() == self.members.keys() for v in demands.values()), "action coverage")
        axes = {(k, s) for k in self.members for s in ("XY" if k.startswith("C") else k[1])}
        planes = {(node, s) for node in self.joints for s in "XY"}
        check(
            len(design["members"]) == len(axes) == 57 and len(design["joints"]) == len(planes) == 36,
            "trial inventory",
        )
        actions = {}
        for row in design["members"]:
            k, axis = row["member"], row["axis"]
            axes.remove((k, axis))
            actions[k, axis] = {
                c: self.action(k, axis, self.cases[c], demands[c][k]) for c in self.cases
            }
            self.check_member(row, actions[k, axis])
        panels, relations = [], []
        for row in design["joints"]:
            planes.remove((row["node"], row["axis"]))
            p, r = self.check_joint(row, actions)
            panels.append(p)
            relations.append(r)
        s = design["summary"]
        check(
            s["status"] == "OK"
            and s["memberCases"] == 1026
            and s["panelCases"] == 648
            and s["perimeterExceeded"] == 648
            and s["candidateExceeded"] == s["torsionReview"] == 0,
            "numerical scope",
        )
        self.anchorage(s["anchorage"])
        self.compare("peakPanel", max(panels), s["panel"]["ratio"], 2e-6)
        self.compare("peakRelation", max(relations), s["columnBeam"]["ratio"], 2e-6)
        return dict(
            memberAxes=len(actions),
            memberCases=1026,
            sectionSignCases=2052,
            governingSignsCompared=114,
            planes=36,
            panelCases=648,
            beamBarEnds=456,
            maxPanel=max(panels),
            maxColumnBeam=max(relations),
            maxDifferences=self.errors,
        )


def verify(args):
    model, packet = inputs(args.book, args.compare)
    audit = Audit(model, packet["details"]["candidate"])
    result = dict(
        version="rc34-plane-v1",
        sourceHash=packet["sourceHash"],
        methodReviewRequired=True,
        designTransferAllowed=False,
        appliedToModel=False,
        status="NOT_CHECKED",
        scope="Principal-plane check of 40 MPa concrete, 1.25fy tension, phi=1 and Vc=0.",
        clauses=[
            "KDS 14 20 80 1.5, 4.4.4, 4.5.1-2, 4.5.5, 4.6.1, 4.6.3-4",
            "KDS 14 20 20 4.1.1-2",
            "KDS 14 20 22 4.3-5",
            "KDS 14 20 52 4.1.3",
        ],
        limitations=[
            "Slab bars, signed panel equilibrium, actual seismic steel certificates",
            "Shear and elastic torsion sensitivity only, no torsion detailing credit",
            "Numerical candidate only, physical assembly and approval pending",
        ],
    )
    for key, design in (("direct", "joints"), ("linear", "linearJoints")):
        result[key] = audit.compare_run(packet[key], packet[design])
    text = json.dumps(result, indent=2, allow_nan=False)
    if args.report:
        with args.report.open("x", encoding="utf-8", newline="\n") as output:
            print(text, file=output)
    else:
        print(text)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path, required=True)
    parser.add_argument("--compare", type=Path, required=True)
    parser.add_argument("--report", type=Path)
    verify(parser.parse_args())
