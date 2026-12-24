"""Independent check of the RC31/RC33 synthetic three-storey confinement screens.

Usage: python tools/elastic/rc33-confinement.py RUN [--output CHECK.json]
       [--csv DETAILS.csv] [--sensitivity TRIALS.csv]

RUN contains before-book.json, selected-book.json, review.json and
first-order.json. If present, review-causes.csv is checked as well.
The CSV tables use metres unless another unit is shown.

The input Books and both review packets stay read-only. Only the Python
standard library and the sibling rc31-book.py reader are required.
This reproduces selected implementation formulas. It neither validates the
design method nor approves the detailing, fabrication or design transfer.
"""
import argparse
import csv
import hashlib
import json
import math
import re
import runpy
from collections import Counter
from functools import lru_cache
from pathlib import Path

reader_path = Path(__file__).resolve().with_name("rc31-book.py")
reader = runpy.run_path(str(reader_path))
need, unique, book_model = reader["need"], reader["unique"], reader["book_model"]
STAGES = ("before", "trial")
METHODS = ("direct", "firstOrder")
CHECK = "rc-confinement"
PARENT = "rc-code-compliance"
BEAM = "flexural-member"
COLUMN = "compression-member"
FIRST_LIMIT = .05
TOL = {"m": 1e-10, "mm2": 1e-7, "MPa": 1e-10, "bars": 0,
       "kN.m": 1e-6, "kN": 1e-8, "ratio": 1e-9}
PENDING = ("material ductility and certificates", "capacity-design shear",
           "inelastic deformation", "seismic hook alternation and fabrication",
           "member-to-joint cage interfaces", "cross-tie credit and actual path contact")
LIMITS = ("Nominal planes and straight tie bodies only. No 3D interference, hook path, "
          "development, construction tolerance, concrete cover or assembly verification. "
          "No changed Book or reanalysis. Not for fabrication or design transfer.")


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def check_near(actual, expected, unit, label):
    need(number(actual) and number(expected) and abs(actual-expected) <= TOL[unit],
         f"{label}: {actual!r} vs {expected!r} {unit}")
    return abs(actual-expected)


def indexed(rows, key, label):
    out = {}
    for row in rows:
        k = key(row)
        need(k not in out, f"duplicate {label} {k}")
        out[k] = row
    return out


def criterion(key, value, limit, unit, minimum=False, side="", **extra):
    need(number(value) and value >= 0 and number(limit) and limit > 0 and (not minimum or value > 0),
         "invalid criterion input " + key)
    ratio = limit/value if minimum else value/limit
    return dict(checkId=key, side=side, relation="minimum" if minimum else "maximum", unit=unit,
                provided=value, limit=limit, ratio=ratio, status="NG" if ratio > 1+1e-10 else "OK", **extra)


def ordinary_limits(detail, width, height, db, tie):
    # Six ordinary dimensional ratios contribute to the combined check.
    # The compact export does not expose individual contact/assembly records.
    spacing, diameter = tie["spacing"], tie["diameter"]
    need(max(b["diameter"] for b in detail["bars"]) <= .032 and diameter <= .016,
         "unsupported bar size")
    return max(.00953/diameter, spacing/min(16*db, 48*diameter, width, height),
               2*detail["tieFirstStart"]/spacing, 2*detail["tieFirstEnd"]/spacing,
               6*diameter/detail["tieHookTail"], 2*diameter/detail["tieBendInsideRadius"])


def stations(length, d):
    """Book distribution uses fixed end offsets with a possible short last gap."""
    start, stop = d["tieFirstStart"], length-d["tieFirstEnd"]
    step = d["stirrups"]["spacing"]
    need(0 <= start < stop <= length and step > 0, "invalid tie extent")
    count = 1 + math.ceil((stop-start-1e-10)/step)
    need(2 <= count <= 200, "unsupported position count")
    positions = [min(start+i*step, stop) for i in range(count)]
    need(abs(positions[-1]-stop) < 1e-9 and all(a < b for a, b in zip(positions, positions[1:])),
         "invalid tie stations")
    return positions


def tie_lines(d, width, height):
    """Resolve straight bodies from directed one-based bar pairs and hook sides.

    A B-directed leg is located on the H coordinate (local y), and vice
    versa. The straight portion sits one bend centreline radius off its pair.
    """
    bars, tie = d["bars"], d["stirrups"]
    pairs, sides, offsets = d["crossTieBarPairs"], d["crossTieHookSides"], d["crossTiePlaneOffsets"]
    need(0 < len(pairs) == len(sides) == len(offsets) <= 20, "cross-tie declarations")
    r = d["tieBendInsideRadius"] + tie["diameter"]/2
    dims = {"B": height-2*d["cover"]-tie["diameter"], "H": width-2*d["cover"]-tie["diameter"]}
    positions = {axis: [-v/2, v/2] for axis, v in dims.items()}
    used = set()
    for pair, side, offset in zip(pairs, sides, offsets):
        i, j = (int(v)-1 for v in pair.split(":"))
        need(0 <= i < len(bars) and 0 <= j < len(bars) and i != j and
             not {i, j} & used and side in ("left", "right") and math.isfinite(float(offset)),
             "invalid pair, duplicate support or side " + pair)
        used.update((i, j))
        a, b = bars[i], bars[j]
        dy, dz = b["y"]-a["y"], b["z"]-a["z"]
        sign = 1 if side == "left" else -1
        if abs(dy) < 1e-12 and a["z"]*b["z"] < 0:
            axis, p = "B", a["y"] - sign*math.copysign(r, dz)
        elif abs(dz) < 1e-12 and a["y"]*b["y"] < 0:
            axis, p = "H", a["z"] + sign*math.copysign(r, dy)
        else:
            raise ValueError("expected orthogonal opposing bar pair " + pair)
        need(abs(p) < dims[axis]/2 and p not in positions[axis], "tie body outside core or duplicate")
        positions[axis].append(p)
    need(len(bars)-len(used) == 4, "expected four unpaired corner bars")
    return {axis: sorted(v) for axis, v in positions.items()}


@lru_cache(maxsize=64)
def nominal_moment(B, H, bars, fc, fy, Es, face):
    # Solve independent N=My=0 for a nearly horizontal rectangular block.
    # u=face*y+slope*z, h(z)=h0+slope*z is the compressed depth at z.
    # No angle sampling, general polygon kernel or design phi is needed.
    def solve(slope):
        tilt = abs(slope)*B/2
        edge = H/2 + tilt
        cells = [(face*y + slope*z, y, z, area, physical) for y, z, area, physical in bars]

        def response(c):
            h = .8*c - tilt
            # The two limiting depths below keep h(z) in [0,H] across
            # the entire width. Integrate its area and first moments.
            force = -.85*fc*1000*B
            n = force*h
            my = -force*slope*B*B/12
            mz = face*force*((H-h)*h - (slope*B)**2/12)/2
            for u, y, z, a, p in cells:
                stress = max(-fy, min(fy, Es*.0033*((edge-u)/c-1)))
                f = 1000*(a*stress + (.85*fc*p if u >= edge-.8*c else 0))
                n += f
                my -= f*z
                mz += f*y
            return n, my, mz

        lo, hi = max(1e-9, 2*tilt/.8), H/.8
        need(lo < hi and response(lo)[0] > 0 > response(hi)[0], "axial equilibrium not bracketed")
        for _ in range(55):
            c = (lo+hi)/2
            n, my, mz = response(c)
            if abs(n) < 1e-11:
                break
            if n > 0:
                lo = c
            else:
                hi = c
        need(abs(n) < 1e-8, "failed force equilibrium")
        return my, mz

    left, right = -.005, .005
    a = solve(left)[0]
    need(a*solve(right)[0] < 0, "minor moment equilibrium not bracketed")
    for _ in range(48):
        slope = (left+right)/2
        my, mz = solve(slope)
        if abs(my) < 1e-11:
            break
        if my*a > 0:
            left = slope
        else:
            right = slope
    need(abs(my) < 1e-8 and face*mz < 0, "failed minor moment equilibrium")
    return abs(mz)


def beam_checks(g, bars, steel):
    B, H, fc, fy = g["B"], g["H"], g["fc"], g["fy"]
    supports, db, diameter = g["supports"], g["db"], g["diameter"]
    clear = g["length"] - sum(supports)/2
    # The restored fixture has no member axial loading on these horizontal
    # beams. Both end nodes belong to the same rigid diaphragm. The compact
    # output stores only an absolute axial envelope with its governing sign.
    checks = [criterion("beam-axial-load", 0, 100*fc*B*H, "kN"),
              criterion("beam-width", B, .25, "m", True),
              criterion("beam-width-to-depth", B/H, .30, "ratio", True),
              criterion("beam-width-at-support", B, min(supports)+1.5*H, "m")]
    central = [bar for bar in bars if bar[0] == 0]
    need(not central or len(central) == 2 and central[0][1]*central[1][1] < 0
         and central[0][2] == central[1][2], "ambiguous beam midplane steel")
    depths, strengths = [], []
    for sign, side in ((-1, "bottom"), (1, "top")):
        group = [(sign*y, area) for y, z, area, physical in bars
                 if sign*y > 0 or y == 0 and sign*z > 0]
        need(group, "empty beam face")
        As = math.fsum(a for y, a in group)
        depth = H/2 + math.fsum(y*a for y, a in group)/As
        extreme = max(y for y, a in group)
        n = sum(abs(y-extreme) < 1e-9 for y, a in group)
        depths.append(depth)
        strengths.append(nominal_moment(B, H, bars, fc, fy, steel["elastic"]["E"], sign))
        checks.extend((criterion("beam-continuous-face-bars", n, 2, "bars", True, side),
                       criterion("beam-minimum-face-steel", As*1e6, 1.4*B*depth/fy*1e6,
                                 "mm2", True, side, effectiveDepthM=depth),
                       criterion("beam-maximum-face-ratio", As/(B*depth), .025, "ratio", False, side)))
    maximum = min(min(depths)/4, 8*db, 24*diameter, .3)
    checks.extend((criterion("beam-reversal-capacity", min(strengths), .5*max(strengths), "kN.m", True),
                   criterion("beam-continuous-capacity", min(strengths), .25*max(strengths), "kN.m", True),
                   criterion("beam-clear-span", clear, 4*max(depths), "m", True),
                   criterion("beam-hoop-spacing", g["spacing"], maximum, "m")))
    for end, support in enumerate(supports):
        distances = [(g["length"]-x if end else x)-support/2 for x in g["stations"]]
        first = min(p for p in distances if 0 <= p <= clear)
        checks.append(criterion("beam-first-hoop", first, FIRST_LIMIT, "m", False,
                                "end" if end else "start", faceEdgeMarginM=first-diameter/2))
    return checks


def column_checks(g, bars, lines, cover, nominal):
    B, H, fc, fyt = g["B"], g["H"], g["fc"], g["fyt"]
    spacing = g["spacing"]
    rho = math.fsum(b[2] for b in bars)/(B*H)
    hx = max(right-left for coords in lines.values() for left, right in zip(coords, coords[1:]))
    sx = min(.15, max(.10, .10+(.35-hx)/3))
    out = [criterion("column-dimension", min(B, H), .30, "m", True),
           criterion("column-aspect", min(B, H)/max(B, H), .40, "ratio", True),
           criterion("column-minimum-ratio", rho, .01, "ratio", True),
           criterion("column-maximum-ratio", rho, .06, "ratio"),
           criterion("column-unconfined-cover", cover, .10, "m"),
           criterion("column-horizontal-support-spacing", hx, .35, "m"),
           criterion("column-hoop-spacing", spacing, min(B/4, H/4, 6*g["db"], sx), "m")]
    core = (B-2*cover)*(H-2*cover)
    for axis, coords in lines.items():
        hc = coords[-1]-coords[0]
        per_leg = nominal*1e6
        base = spacing*hc*fc/fyt*1e6
        eq3, eq4 = .30*base*(B*H/core-1), .09*base
        out.append(criterion("column-nominal-hoop-area", len(coords)*per_leg, max(eq3, eq4),
                             "mm2", True, axis, coreDimensionM=hc, legs=len(coords),
                             eq453mm2=eq3, eq454mm2=eq4, governingEquation="4.5-3" if eq3 >= eq4 else "4.5-4",
                             outerTwoLegsMm2=2*per_leg,
                             extraNominalMm2=(len(coords)-2)*per_leg, seismicCreditEstablished=False))
    return out


def build_cages(model):
    details = model["designDetails"]
    nodes = indexed(model["nodes"], lambda r: r["id"], "node")
    members = indexed(model["members"], lambda r: r["id"], "member")
    details_by_member = indexed(details["reinforcement"], lambda r: r["memberId"], "cage")
    def ref(r):
        return f"{r['id']}@{r['version']}"

    sections = indexed(model["sections"], ref, "section")
    materials = indexed(model["materials"], ref, "material")
    need(len(members) == 39 and members.keys() == details_by_member.keys() and
         len(details["profiles"]) == 1 and details["profiles"][0]["structuralSystem"] == "special-rc-frame"
         and not details.get("splices"), "expected the unspliced three-storey special-frame fixture")
    need(all(l["type"] == "nodal" or l["type"] == "udl" and l["dir"] == "-z" for l in model["loads"]),
         "unsupported member loading")
    supports = {}
    for mid, member in members.items():
        if details_by_member[mid]["memberRole"] == COLUMN:
            section = sections[member["secId"]]["params"]
            need(section["B"] == section["H"] and member["n2"] not in supports, "square column below required")
            supports[member["n2"]] = section["B"]/1000
    need(len(supports) == 18, "unexpected column layout")
    cages = {}
    for mid, member in members.items():
        d, sec = details_by_member[mid], sections[member["secId"]]
        role = d["memberRole"]
        need(re.fullmatch(r"C[1-3][01][012]" if role == COLUMN else r"B(X[1-3][012]|Y[1-3][01][01])", mid),
             "unexpected pilot member ID")
        need(role in (BEAM, COLUMN) and member["type"] == "frame" and not member.get("taper")
             and sec["shape"] == "RECT" and sec["dimensionUnit"] == "mm" and d["start"] == 0
             and d["end"] == 1 and d["concreteWeight"] == "normal" and d["lapRequired"] is False
             and d["tieClosure"] == "standard-135" and d["stirrupForm"] == "closed-rectangular-two-leg"
             and d["topAnchorBolts"] is False and d["barStockLength"] > 0, "unsupported cage " + mid)
        a, b = nodes[member["n1"]], nodes[member["n2"]]
        length = math.dist(tuple(a[k] for k in "xyz"), tuple(b[k] for k in "xyz"))
        B, H = sec["params"]["B"]/1000, sec["params"]["H"]/1000
        steel = materials[d["barMaterialId"]]
        fc = materials[member["matId"]]["strength"]["concrete"]["fck"]
        fy = steel["strength"]["steel"]["Fy"]
        fyt = materials[d["stirrupMaterialId"]]["strength"]["steel"]["Fy"]
        need(0 < fc <= 40 and 0 < fy <= 600 and fyt > 0 and steel["elastic"]["E"] > 0,
             "unsupported material range " + mid)
        tie = d["stirrups"]
        need(tie["legs"] == 2 and tie["areaBasis"] == "specified-nominal" and
             0 < tie["diameter"] <= .016 and tie["area"] > 0 and 0 < d["cover"] < min(B,H)/2,
             "unsupported transverse steel " + mid)
        check_near(tie["area"]*1e6, d["stirrupNominalAreaMm2"], "mm2", "tie nominal area")
        bars = tuple((v["y"], v["z"], v["area"], v.get("physicalArea", v["area"])) for v in d["bars"])
        need(4 < len(bars) <= 100 and all(abs(y) < H/2 and abs(z) < B/2 and p >= area > 0
                                         for y, z, area, p in bars)
             and all(v["area"] == v["nominalArea"] and v["diameter"] > 0 for v in d["bars"]),
             "invalid longitudinal bars " + mid)
        db = min(v["diameter"] for v in d["bars"])
        offsets = sorted(set(float(p) for p in d["crossTiePlaneOffsets"]))
        lines = tie_lines(d, B, H)
        g = dict(role=role, B=B, H=H, fc=fc, fy=fy, fyt=fyt, db=db, diameter=tie["diameter"],
                 spacing=tie["spacing"], length=length, stations=stations(length, d), offsets=offsets,
                 crossTieCount=len(d["crossTieBarPairs"]))
        g["ordinary"] = ordinary_limits(d, B, H, db, tie)
        need(g["ordinary"] <= 1+1e-10, "ordinary dimensional exception " + mid)
        extra = [criterion("seismic-hook-tail", d["tieHookTail"], max(.075, 6*tie["diameter"]), "m", True),
                 criterion("tie-yield-strength", fyt, 500, "MPa"),
                 criterion("concrete-strength", fc, 21, "MPa", True)]
        if role == BEAM:
            need(a["z"] == b["z"] and (a["x"] == b["x"]) != (a["y"] == b["y"]) and
                 any(f["type"] == "rigid" and {a["id"], b["id"]} <= set(f["nodeIds"])
                     for f in model["diaphragms"]), "unsupported horizontal beam " + mid)
            g["supports"] = supports[a["id"]], supports[b["id"]]
            extra.extend(beam_checks(g, bars, steel))
        else:
            need(a["x"] == b["x"] and a["y"] == b["y"] and a["z"] < b["z"], "unaligned column " + mid)
            extra.extend(column_checks(g, bars, lines, d["cover"], tie["area"]))
        g["checks"] = extra
        cages[mid] = g
    return cages


def probe(g, count):
    """Compare half-step stations with both support planes along the local beam axis.

    Retain every station on the full centre-to-centre span. In particular,
    a tie just inside the support can overlap the face even when the first
    hoop inside the clear span has enough room. The cross-tie plane offset
    is signed along the beam and reverses in the inward end coordinate.
    """
    L, radius = g["length"], g["diameter"]/2
    pitch = L/count
    stations = [(i+.5)*pitch for i in range(count)]
    clear = L-sum(g["supports"])/2
    # Straight bodies only. End containment is measured to the full member
    # extent, so this is not a local concrete cover or anchorage check.
    extent = min(min(x+offset, L-x-offset) for x in stations for offset in [0]+g["offsets"])-radius
    ends = []
    for end, width in enumerate(g["supports"]):
        distances = [(L-x if end else x)-width/2 for x in stations]
        first, first_id = min((x, i) for i, x in enumerate(distances, 1) if 0 <= x <= clear)
        nearest, hoop_id = min((abs(x), i) for i, x in enumerate(distances, 1))
        body, tie_id, offset = min((abs(x + (-v if end else v)), i, v)
                                   for i, x in enumerate(distances, 1) for v in g["offsets"])
        hoop, tie = nearest-radius, body-radius
        ends.append(dict(end="end" if end else "start", supportWidthM=width,
                         firstCenterM=first, firstFarEdgeM=first+radius, firstStation=first_id,
                         nearestHoopStation=hoop_id, nearestHoopSignedCenterM=distances[hoop_id-1],
                         nearestCrossTieStation=tie_id, nearestCrossTieOffsetM=offset,
                         nearestCrossTieSignedCenterM=distances[tie_id-1] + (-offset if end else offset),
                         hoopPlaneMarginM=hoop, crossTiePlaneMarginM=tie,
                         faceMarginM=min(hoop, tie)))
    worst_center = max(v["firstCenterM"] for v in ends)
    hoop_margin = min(v["hoopPlaneMarginM"] for v in ends)
    face_margin = min(v["faceMarginM"] for v in ends)
    # Only the 50 mm centreline limit is in the special-frame check.
    # The edge and projected-body conditions below are sensitivity filters.
    base = pitch <= g["spacing"]+1e-12 and extent >= 0 and hoop_margin >= 0
    center = base and worst_center <= FIRST_LIMIT
    edge = center and worst_center+radius <= FIRST_LIMIT
    projected = edge and face_margin >= 0
    return dict(stations=count, countFactor=count/len(g["stations"]), pitchM=pitch,
                endOffsetM=pitch/2, radiusM=radius,
                minFullLengthMarginM=extent, minHoopMarginM=hoop_margin,
                minProjectedFaceMarginM=face_margin, maxFirstCenterM=worst_center,
                maxFirstFarEdgeM=worst_center+radius, hoopAndCenter=center, hoopAndEdge=edge,
                allBodyProjections=projected, ends=ends)


def sensitivity(before, trial, records):
    families = {}
    projected_overlap = Counter()
    totals = Counter()
    for mid, g in trial.items():
        if g["role"] != BEAM:
            continue
        n0 = len(g["stations"])
        # 1.30 is a bounded integer search budget, not a design limit or
        # a statement that all installed bar lengths scale with the count.
        nmax = 13*n0//10
        for source in (before[mid], g):
            need(len(source["stations"]) == n0 and
                 all(abs(x-(i+.5)*source["length"]/n0) < 1e-10
                     for i, x in enumerate(source["stations"])), "baseline is not half-step " + mid)
        choices = [probe(g, n) for n in range(n0, nmax+1)]
        eligible = [v for v in choices if v["allBodyProjections"]]
        need(eligible, "no projected candidate within budget " + mid)
        selected = {"existing": choices[0],
                    "minimumHoopCenter": next(c for c in choices if c["hoopAndCenter"]),
                    "minimumHoopEdge": next(c for c in choices if c["hoopAndEdge"]),
                    "minimumWithCrossTies": eligible[0],
                    "maximumFaceMargin": max(eligible, key=lambda c: (c["minProjectedFaceMarginM"], -c["stations"]))}
        for key, candidate in selected.items():
            totals[key] += candidate["stations"]
            projected_overlap[key] += sum(e["faceMarginM"] < 0 for e in candidate["ends"])
        family = mid[:2]
        need(family in ("BX", "BY"), "unexpected beam family")
        compact = {k: {name: round(x, 12) if isinstance(x, float) else x
                       for name, x in v.items() if name != "ends"} for k, v in selected.items()}
        entry = families.setdefault(family, dict(members=0, maxStations=nmax, lengthM=g["length"],
                                                supportWidthsM=g["supports"], crossTieOffsetsM=g["offsets"],
                                                crossTiesPerStation=g["crossTieCount"], choices=compact))
        need(compact == entry["choices"], "mixed sensitivity geometry in " + family)
        entry["members"] += 1
        for candidate in choices:
            labels = " ".join(k for k, v in selected.items() if v is candidate)
            for end in candidate["ends"]:
                records.append(dict(memberId=mid, lengthM=g["length"], existingStations=n0,
                                    searchMaxStations=nmax, crossTiesPerStation=g["crossTieCount"],
                                    crossTieOffsetsM=" ".join(map(str, g["offsets"])),
                                    **{k: v for k, v in candidate.items() if k != "ends"},
                                    **end, chosenBy=labels, firstCenterLimitM=FIRST_LIMIT,
                                    analysisRepeated=False, designTransferAllowed=False,
                                    review="PROJECTED_BODIES_ONLY_HOOK_COVER_ASSEMBLY_ANCHORAGE_TOLERANCE_PENDING"))
    return dict(scope="trial beams, uniform pitch L/n and equal half-pitch end offsets",
                budget="integer n from current count through floor(1.30 times current count), "
                       "a search bound only. No mass estimate or design criterion.",
                objective="maximize worst projected face clearance over both ends, then minimize n",
                filters="No larger pitch. All projected bodies inside full member length. Hoop radius clear of "
                        "both support planes. First centre <= 0.05 m. Edge option adds full section inside 0.05 m. "
                        "Cross-tie options also require the offset bodies to clear both support faces.",
                coordinates="Stations are numbered from the member start. Positive signed distance is inward "
                            "from the named support face. Negative margins flag nominal plane overlap.",
                restrictions=LIMITS, analysisRepeated=False, designTransferAllowed=False,
                distinctBeamEnds=2*sum(v["members"] for v in families.values()),
                candidateEndRows=len(records), totalBeamHoopStations=totals,
                addedBeamHoopStations={k: n-totals["existing"] for k, n in totals.items()},
                endsWithProjectedPlaneOverlap=projected_overlap, families=families)


def check_stage(run, cages, combos, stage, method, table):
    need(run["globalMethodQualified"] is False and run["designTransferAllowed"] is False and
         run["comboIds"] == list(combos), "wrong analysis scope " + method)
    relevant = [row for row in run["rows"] if row["checkId"] in (CHECK, PARENT)]
    rows = indexed(relevant, lambda r: (r["entityId"], r["comboId"], r["checkId"]), method)
    need(len(rows) == 2*len(combos)*len(cages), "confinement coverage " + method)
    sets = indexed(run["responses"], lambda r: r["id"], "response")
    need(sets.keys() == combos.keys(), "missing load response")
    forces = {cid: indexed(s["forces"], lambda f: f["id"], "force") for cid, s in sets.items()}
    need(all(v.keys() == cages.keys() for v in forces.values()), "wrong member response scope")
    failed, detail_ng, errors, checks = set(), Counter(), Counter(), Counter()
    max_ratio = max_axial = 0
    for mid, g in cages.items():
        criteria = g["checks"]
        problems = [v for v in criteria if v["status"] == "NG"]
        status = "NG" if problems else "OK"
        reason = "SPECIAL_FRAME_" + problems[0]["checkId"].replace("-", "_").upper() if problems else None
        combined = max(g["ordinary"], max(v["ratio"] for v in criteria))
        observed = [[] for v in criteria]
        for cid in combos:
            row, parent = rows[mid, cid, CHECK], rows[mid, cid, PARENT]
            key = f"{cid}|{mid}|{CHECK}"
            label = f"{method} {stage} {key}"
            need(row["review"] is True and row["codeStatus"] == "NOT_ESTABLISHED"
                 and row["incomplete"] is False and row["status"] == status and row["reason"] == reason,
                 "changed confinement verdict " + label)
            need(all(row.get(k, False) is False for k in
                     ("designTransferAllowed", "fabricationApproved", "qualifiedSeismicCredit")),
                 "invalid approval " + label)
            need(parent["status"] == "NOT_CHECKED" and parent["incomplete"] is True
                 and parent["reason"] == "REQUIRED_KDS_CHECKS_INCOMPLETE"
                 and parent["codeStatus"] == "NOT_ESTABLISHED"
                 and isinstance(parent["missing"], list) and isinstance(parent.get("failed", []), list)
                 and parent["missing"].count(CHECK) == 1
                 and parent.get("failed", []).count(CHECK) == int(bool(problems)),
                 "missing aggregate protection " + label)
            check_near(row["ratio"], combined, "ratio", "combined ratio " + label)
            max_ratio = max(max_ratio, row["ratio"])
            if problems:
                failed.add(key)
            if g["role"] == BEAM:
                axial = forces[cid][mid]["N"]
                check_near(axial, 0, "kN", "rigid beam axial force " + label)
                max_axial = max(max_axial, abs(axial))
            special = row["specialFrame"]
            need(len(special) == len(criteria), "wrong number of subchecks " + label)
            for i, (ref, raw) in enumerate(zip(criteria, special)):
                kind, side, unit = ref["checkId"], ref["side"], ref["unit"]
                ref_id = f"{label}|{i}|{kind}"
                face = side if side in ("top", "bottom") else None
                need(raw["id"] == kind and raw["face"] == face and raw["unit"] == unit and
                     raw["status"] == ref["status"] and raw["reason"] is None, "wrong subcheck " + ref_id)
                if kind == "beam-first-hoop":
                    need(raw.get("end", side) == side, "wrong support end " + ref_id)
                if kind == "column-nominal-hoop-area":
                    need(raw.get("direction", side) == side and raw.get("qualifiedSeismicCredit", False) is False,
                         "wrong direction or seismic credit " + ref_id)
                if kind == "beam-axial-load":
                    need(number(raw["provided"]) and 0 <= raw["provided"] <= abs(axial)+1e-12,
                         "beam compression exceeds absolute envelope " + ref_id)
                for field in ("provided", "limit", "ratio"):
                    dimension = "ratio" if field == "ratio" else unit
                    diff = check_near(raw[field], ref[field], dimension, ref_id + " " + field)
                    errors[dimension] = max(errors[dimension], diff)
                numerator, denominator = raw["provided"], raw["limit"]
                if ref["relation"] == "minimum":
                    numerator, denominator = denominator, numerator
                need(numerator >= 0 and denominator > 0 and abs(raw["ratio"]-numerator/denominator) <= 1e-12,
                     "inconsistent ratio " + ref_id)
                observed[i].append((raw["provided"], raw["limit"], raw["ratio"], cid))
                checks[kind] += 1
                if raw["status"] == "NG":
                    detail_ng[kind] += 1
        for i, ref in enumerate(criteria):
            key = stage, mid, i
            if key not in table:
                table[key] = dict(stage=stage, memberId=mid, role=g["role"], subcheckIndex=i+1,
                                  sectionWidthM=g["B"], sectionHeightM=g["H"], lengthM=g["length"],
                                  longitudinalBarMinM=g["db"], tieDiameterM=g["diameter"],
                                  stations=len(g["stations"]), pitchM=g["spacing"],
                                  centerlineFirstM=g["stations"][0], centerlineLastInsetM=g["length"]-g["stations"][-1],
                                  ordinaryMaxRatio=g["ordinary"], **ref,
                                  memberStatus=status, methodReviewRequired=True,
                                  codeStatus="NOT_ESTABLISHED", designTransferAllowed=False,
                                  pending="METHOD_CONTACT_ANCHORAGE_FABRICATION_JOINT_INTERFACE_REVIEW")
            vals, limits, ratios, cids = zip(*observed[i])
            table[key].update({method+"Cases": len(vals), method+"Min": min(vals), method+"Max": max(vals),
                               method+"Limit": max(limits), method+"MaxRatio": max(ratios),
                               method+"Governing": cids[ratios.index(max(ratios))]})
    summary = run["summary"]
    tally = summary["byCheck"][CHECK]
    count = len(cages)*len(combos)
    need(tally["applicable"] == count and tally["ng"] == len(failed) and
         tally["incomplete"] == tally["na"] == 0 and summary["ngByCheck"].get(CHECK, 0) == len(failed),
         "confinement summary mismatch")
    witness = tally["max"]
    need(witness["ratio"] == max_ratio == rows[witness["entityId"], witness["comboId"], CHECK]["ratio"],
         "wrong controlling ratio")
    return (dict(memberCases=count, ngMemberCases=len(failed), methodReviewCases=count,
                 missingAggregateLinks=count, failedAggregateLinks=len(failed),
                 subchecks=sum(checks.values()), ngSubchecks=sum(detail_ng.values()), ngById=detail_ng,
                 maxCombinedRatio=max_ratio, maxAbsBeamAxialKN=max_axial, maxAbsDifference=errors), failed)


def geometry_summary(cages):
    beams = [g for g in cages.values() if g["role"] == BEAM]
    columns = [g for g in cages.values() if g["role"] == COLUMN]
    def bounds(key, field):
        values = [v[field] for g in cages.values() for v in g["checks"] if v["checkId"] == key]
        return [min(values), max(values)]
    first = [v for g in beams for v in g["checks"] if v["checkId"] == "beam-first-hoop"]
    area = [v for g in columns for v in g["checks"] if v["checkId"] == "column-nominal-hoop-area"]
    return dict(beams=len(beams), columns=len(columns), beamEnds=len(first),
                beamHoopPitchM=bounds("beam-hoop-spacing", "provided"),
                beamFirstCenterM=bounds("beam-first-hoop", "provided"),
                beamFirstEdgeMarginM=bounds("beam-first-hoop", "faceEdgeMarginM"),
                beamEndsWithNegativeEdgeMargin=sum(v["faceEdgeMarginM"] < 0 for v in first),
                beamSteelPerFaceMm2=bounds("beam-minimum-face-steel", "provided"),
                beamRequiredPerFaceMm2=bounds("beam-minimum-face-steel", "limit"),
                columnHoopPitchM=bounds("column-hoop-spacing", "provided"),
                columnMaximumPitchM=bounds("column-hoop-spacing", "limit"),
                columnMaxSupportGapM=bounds("column-horizontal-support-spacing", "provided"),
                columnDirectionalCases=len(area),
                columnRequiredMm2=bounds("column-nominal-hoop-area", "limit"),
                columnOuterOnlyMm2=bounds("column-nominal-hoop-area", "outerTwoLegsMm2"),
                columnExtraNominalMm2=bounds("column-nominal-hoop-area", "extraNominalMm2"),
                columnTotalNominalMm2=bounds("column-nominal-hoop-area", "provided"),
                directionsDependingOnCrossTies=sum(v["outerTwoLegsMm2"] < v["limit"] for v in area))


def verify_models(direct, first, models):
    need(direct["version"] == "rc31-elastic-pilot-v2" and direct["selected"] == "trial"
         and direct["comparison"]["accepted"] is True and direct["designTransferAllowed"] is False
         and direct["engineeringQualification"] == "NOT_ESTABLISHED" and direct["disposition"] == "NG",
         "expected original Direct pilot with unresolved checks")
    need(first["version"] == "rc33-first-order-study-v1" and first["directSelected"] == "trial"
         and first["disposition"] == "REVIEW_REQUIRED" and first["designTransferAllowed"] is False
         and first.get("engineeringQualification", "NOT_ESTABLISHED") == "NOT_ESTABLISHED"
         and first["request"] == dict(direct["request"], version=2, firstOrderStudy=True)
         and first["diaphragmCollectorTransfer"] == "NOT_CHECKED", "first-order study status")
    result = dict(scope="rc33-confinement-v1", firstOrderDigest=first["digest"],
                  designTransferAllowed=False, fabricationApproved=False,
                  engineeringQualification="NOT_ESTABLISHED", methodReviewRequired=True,
                  seismicCreditEstablished=False, separateReview=list(PENDING),
                  directDisposition=direct["disposition"], firstOrderDisposition=first["disposition"],
                  diaphragmCollectorTransfer=first["diaphragmCollectorTransfer"], absoluteTolerance=TOL,
                  implementation=["specialFrameConfinement.js", "rectangularTieRequirements.js",
                                  "stirrupDistribution.js", "jointCrossTieTopology.js", "kdsJointHoopQuantity.js"],
                  notes=["Independent reconstruction of the special-frame subchecks and six ordinary tie ratios. "
                         "Successful agreement does not resolve the method review.",
                         "Beam nominal moments use an independently integrated rectangular block, solving "
                         "axial force and minor-axis moment equilibrium with both bending signs.",
                         "Rigid diaphragm beam axial demand is bounded by the reported absolute envelope. "
                         "The signed compression maximum at every station is not separately exported.",
                         "Beam start and end and column B and H labels are inferred from export order. "
                         "The compact checks retain the face label only for longitudinal beam steel.",
                         "Nominal area includes cross-ties, with no determination of seismic eligibility.",
                         "One detail CSV row spans all load combinations checked separately by both methods."])
    table, probes, cages = {}, [], {}
    failures = {name: {} for name in METHODS}
    for stage in STAGES:
        model = models[stage]
        combinations = indexed(model["loadCombinations"], lambda c: c["id"], "combination")
        need(len(combinations) == 21 and all(re.fullmatch("[A-Z][A-Z0-9_-]*", c["id"]) and
                                             c["type"] in ("service", "strength") for c in combinations.values()),
             "unexpected pilot combinations")
        need(direct[stage]["sourceHash"] == first[stage]["sourceHash"] and
             first[stage]["screen"]["globalStabilityQualified"] is False, "paired Book mismatch")
        cages[stage] = build_cages(model)
        result[stage] = dict(sourceHash=direct[stage]["sourceHash"], combinations=len(combinations),
                             geometry=geometry_summary(cages[stage]))
        for method, packet in zip(METHODS, (direct, first)):
            report, failed = check_stage(packet[stage], cages[stage], combinations, stage, method, table)
            failures[method][stage] = failed
            result[stage][method] = report
        need(failures["direct"][stage] == failures["firstOrder"][stage], "different confinement failures")
    need(cages["before"].keys() == cages["trial"].keys() and
         direct["before"]["comboIds"] == direct["trial"]["comboIds"] and
         result["before"]["sourceHash"] != result["trial"]["sourceHash"], "changed study scope")
    for method, packet in zip(METHODS, (direct, first)):
        old, now = failures[method]["before"], failures[method]["trial"]
        need(now <= old, "confinement regression " + method)
        for field, expected in (("resolved", old-now), ("remaining", now)):
            keys = [k for k in packet["comparison"][field] if k.endswith("|"+CHECK)]
            need(len(keys) == len(expected) and set(keys) == expected, "wrong confinement " + field)
    result["sensitivity"] = sensitivity(cages["before"], cages["trial"], probes)
    result.update(ok=True, memberCases=sum(result[s][m]["memberCases"] for s in STAGES for m in METHODS),
                  subchecks=sum(result[s][m]["subchecks"] for s in STAGES for m in METHODS),
                  detailCsvRows=len(table))
    return result, list(table.values()), probes


def load_inputs(folder):
    def reject_constant(text):
        raise ValueError("invalid JSON number " + text)

    direct = json.loads((folder/"review.json").read_bytes(), object_pairs_hook=unique,
                        parse_constant=reject_constant)
    raw = (folder/"first-order.json").read_bytes()
    # Preserve JS number literals during the digest check. The existing reader
    # also independently binds each Book hash and verifies units and project.
    literal = json.loads(raw, object_pairs_hook=unique, parse_float=reader["Literal"],
                         parse_constant=reject_constant)
    digest = literal.pop("digest")
    need(hashlib.sha256(reader["canonical"](literal).encode()).hexdigest() == digest,
         "stale first-order packet")
    del literal
    first = json.loads(raw)
    models = {stage: book_model(folder/name, direct[stage], direct["version"])
              for stage, name in (("before", "before-book.json"), ("trial", "selected-book.json"))}
    return direct, first, models


def check_causes(records, direct, first):
    # A numerically OK confinement check remains a method blocker. An NG is
    # both a blocker and a failure, but appears only once per aggregate.
    expected = {(name, stage, r["entityId"], r["comboId"]): r
                for name, source in (("direct", direct), ("linear", first))
                for stage in STAGES for r in source[stage]["rows"] if r["checkId"] == CHECK}
    total = len(expected)
    for record in records:
        if record["checkId"] != CHECK:
            continue
        key = tuple(record[k] for k in ("method", "stage", "entityId", "comboId"))
        need(key in expected, "unexpected or repeated cause " + str(key))
        raw = expected.pop(key)
        need(record["aggregate"] == PARENT and record["status"] == raw["status"]
             and record["reason"] == (raw["reason"] or "") and record["missing"] == "true"
             and record["review"] == "true" and record["codeStatus"] == raw["codeStatus"]
             and record["failed"] == ("true" if raw["status"] == "NG" else "false"),
             "changed method cause " + str(key))
    need(not expected, "missing method causes")
    return total


def audit(folder):
    direct, first, models = load_inputs(folder)
    result, details, probes = verify_models(direct, first, models)
    causes = folder/"review-causes.csv"
    result["confinementCausesCompared"] = None
    if causes.exists():
        with causes.open(encoding="utf-8-sig", newline="") as file:
            result["confinementCausesCompared"] = check_causes(csv.DictReader(file, strict=True), direct, first)
    return result, details, probes


def write_table(path, rows):
    fields = list(dict.fromkeys(k for row in rows for k in row))
    with path.open("x", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--output", type=Path, help="new JSON summary")
    parser.add_argument("--csv", type=Path, help="new per-member detail table for both runs")
    parser.add_argument("--sensitivity", type=Path, help="new per-beam station sensitivity table")
    args = parser.parse_args()
    paths = [p for p in (args.output, args.csv, args.sensitivity) if p]
    if len(set(p.resolve() for p in paths)) != len(paths):
        parser.error("use different paths for each output")
    for path in paths:
        if path.exists() or not path.parent.is_dir():
            parser.error("provide a new filename in an existing folder: " + str(path))
    try:
        result, details, probes = audit(args.folder)
        output = json.dumps(result, allow_nan=False, indent=2)
        if args.csv:
            write_table(args.csv, details)
        if args.sensitivity:
            write_table(args.sensitivity, probes)
        if args.output:
            with args.output.open("x", encoding="utf-8", newline="\n") as file:
                file.write(output+"\n")
    except (ValueError, TypeError, LookupError, ArithmeticError, OSError, AttributeError, csv.Error) as exc:
        parser.error(str(exc))
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()
