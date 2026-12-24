"""RC34 geometry and joint sensitivity on the unadopted synthetic proposal.

python tools/elastic/rc34-tie-sensitivity.py --book detail-book.json \
    --compare detail-review.json [--report sensitivity.json]
Optional --piece-mm and --extra-kn are user scenarios only. All bounds are
local conditional checks. None are tolerances, slab design or authorization.
"""
import argparse
from itertools import combinations
import json
import math
from pathlib import Path
import runpy

# Reuse the independent Python geometry and plane solvers, never app verdicts
# as geometry or member-demand inputs. Standard library, no network access.
GEOM = runpy.run_path(str(Path(__file__).with_name("rc34-detail-check.py")))
PLANE = runpy.run_path(str(Path(__file__).with_name("rc34-plane.py")))
check, close = PLANE["check"], GEOM["close"]
chords, gap = GEOM["chords"], GEOM["path_gap"]
EPS = 1e-9


def clearance(lo, hi, piece):
    """Two bounded Euclidean steel-surface movements, allowing adverse signs."""
    check(0 < lo <= hi+EPS, "positive gap interval")
    result = dict(lowerMm=lo, equalPerPieceBoundaryMm=lo/2,
                  equalPerAxisSufficientBoundaryMm=lo/(2*math.sqrt(3)))
    if piece is not None:
        margin = lo-2*piece
        state = ("SEPARATED" if margin>EPS else
                 "CONTACT_POSSIBLE" if hi<2*piece-EPS else "SEPARATION_NOT_ESTABLISHED")
        result.update(signedLowerAfterMm=margin, scenario=state)
    return result


def local_shape(shape):
    # Refine only line-to-bend pairs that the 3.75 degree filter cannot
    # exclude. Every other pair has a lower bound above the incumbent upper.
    hoop, db = chords(shape["hoop"]), shape["diameter"]
    pairs, cross = [], math.inf
    for phase in shape["phases"]:
        parts = [chords(t) for t in phase]
        for tie, path in zip(phase, parts):
            lo, hi = gap(hoop, path)
            pairs.append((lo, hi, tie, path))
        for a, b in combinations(parts, 2):
            cross = min(cross, gap(a,b,.2)[0]-db)
    upper = min(h for _,h,_,_ in pairs)
    refined = []
    for lo, hi, tie, path in pairs:
        if lo > upper+EPS:
            continue
        if hi-lo > EPS:
            segments = [v for v in hoop if gap([v], path)[0] <= upper+EPS]
            check(segments and all(v[2] == 0 for v in segments), "straight hoop branch")
            lo, hi = gap(segments, chords(tie,1800))  # <=0.1 degree
        refined.append((lo, hi, tie["mark"]))
    lo, hi = min(x[0] for x in refined), min(x[1] for x in refined)
    marks = [m for a,_,m in refined if a <= hi+EPS]
    # Axial envelope proves separation from all other levels in the same zone.
    axial = [p[0]+sign*e for a,b,e in hoop for p in (a,b) for sign in (-1,1)]
    axial += [t["planeOffset"] for phase in shape["phases"] for t in phase]
    return dict(refinedIntervalMm=[1000*(lo-db),1000*(hi-db)], criticalMarks=marks,
                sameLevelTiePairLowerMm=1000*cross, width=max(axial)-min(axial)+db)


def support_pair(shape):
    # Locate the top-right bend and its first contact down the side. Check
    # this witness against the independent all-contacts sweep in GEOM.audit.
    bars = shape["bars"]
    arc, line = shape["hoop"]["primitives"][1:3]
    i, corner = max(enumerate(bars,1), key=lambda x:x[1]["y"]+x[1]["z"])
    j, side = max(((k,b) for k,b in enumerate(bars,1)
                   if abs(line["start"][2]-b["z"]-(shape["diameter"]+b["diameter"])/2)<EPS),
                  key=lambda x:x[1]["y"])
    lo, hi = 0., arc["sweep"]
    for _ in range(52):
        a = (lo+hi)/2
        c, s = math.cos(a), math.sin(a)
        delta = [arc["center"][k]+arc["radius"]*(c*arc["u"][k]+s*arc["v"][k])-corner[d]
                 for k,d in ((1,"y"),(2,"z"))]
        if sum(e*(c*arc["v"][k]-s*arc["u"][k]) for k,e in enumerate(delta,1)) < 0:
            lo = a
        else:
            hi = a
    close(math.hypot(*delta), (shape["diameter"]+corner["diameter"])/2, "corner tangency")
    p,q = line["start"], line["end"]
    length = (arc["sweep"]-a)*arc["radius"]+math.dist(p,q)*(side["y"]-p[1])/(q[1]-p[1])
    witness = length-(corner["diameter"]+side["diameter"])/2
    close(witness, GEOM["supported_clear"](shape), "governing contact pair", 1e-6)
    return [i,j], 1000*witness


def shapes(a, candidate, piece):
    groups = []
    for shape in candidate["shapes"]:
        rows = [r for r in a.cages.values() if r["shapeId"] == shape["shapeId"]]
        local = local_shape(shape)
        width = local.pop("width")
        vertical = min(r["spacing"] for r in rows)-width
        mixed = min(r["detail"]["hoopCrossTieClearanceLowerBound"] for r in rows)*1000
        low, high = local["refinedIntervalMm"]
        check(mixed <= low+EPS and 1000*vertical > high and local["sameLevelTiePairLowerMm"] > high,
              "independent controlling pair")
        pair, witness = support_pair(shape)
        screen = max(r["detail"]["maxSupportedClear"] for r in rows)*1000
        close(witness, screen, "support screen", .001)
        check(screen < 150 and all(r["hoopCrossTie"]["mark"] in local["criticalMarks"] for r in rows),
              "support or minimum mark")
        groups.append(dict(zones=[r["id"] for r in rows], levels=sum(r["count"] for r in rows),
            hoopToTie=clearance(mixed,high,piece), **local, adjacentLevelLowerMm=1000*vertical,
            alongHoop=dict(barPair=pair, maximumMm=screen, growthTo150Mm=150-screen,
                           equalStationChangeMm=(150-screen)/2)))
    check(len(groups)==3 and sum(len(g["zones"]) for g in groups)==57, "57 scheduled zones")
    return groups

def panel_paths(a, candidate, piece):
    definitions = PLANE["keyed"](candidate["shapes"],"shapeId")
    minima = []
    for panel in candidate["joints"]:
        node, w = panel["node"], panel["witness"]
        j, row = a.joints[node], a.cages[node]
        shape = definitions[row["shapeId"]]
        i = w["level"]
        station = row["first"]+row["spacing"]*i
        check(0 <= i < row["count"] and w["id"] == node,"joint tie level")
        close(w["station"],station,"datum")
        ties = PLANE["keyed"](shape["phases"][i%2],"mark")
        tie = ties[w["mark"]]
        arms = [a.members[k] for k in j["memberIds"]]
        bars = GEOM["beam_bar_paths"](a.nodes, arms, a.bars, j)
        _,diameter,points = next(b for b in bars if b[0]==w["bar"])
        path = [(h-station,x,y) for h,x,y in points]
        radius = (diameter+shape["diameter"])/2
        lo,hi = gap([(*path,0)], chords(tie))
        lo,hi = lo-radius,hi-radius
        close(lo,w["lowerBound"],"panel lower witness")
        close(hi,w["upperBound"],"panel upper witness")
        close(lo,panel["beamClearanceLowerBound"],"panel minimum")
        # In this frame the closest pair has overlapping horizontal projections.
        x = station+tie["planeOffset"]
        close(abs(points[0][0]-x)-radius,lo,"normal separation")
        minima.append(dict(node=node, beamBar=w["bar"], mark=tie["mark"], level=i+1,
                           hoopMm=1000*station, tieMm=1000*x, barMm=1000*points[0][0],
                           lowerMm=1000*lo, upperMm=1000*hi))
    value = min(m["lowerMm"] for m in minima)
    active = [m for m in minima if m["lowerMm"] <= value+EPS]
    # Use the same representative as the drawings when several nodes tie.
    example = min(candidate["joints"], key=lambda p:p["beamClearanceLowerBound"])["node"]
    return dict(**clearance(value,min(m["upperMm"] for m in minima),piece),
                criticalNodes=[m["node"] for m in active], example=next(m for m in active if m["node"]==example))


def bar_ends(a, candidate):
    summary = {"straight":0,"throughPairs":0}
    rows = []
    for node,j in a.joints.items():
        check(j["concreteWeight"]=="normal","normal-weight joint")
        core = j["jointDepth"]-2*(j["jointCover"]+j["reinforcement"]["diameter"])
        for k in j["memberIds"]:
            if k.startswith("C"):
                continue
            d = a.bars[k]
            check(d["barCoating"]=="uncoated" and d["concreteWeight"]=="normal","beam development")
            start = a.members[k]["n1"] == node
            if k[1] == j.get("jointThroughAxis"):
                if start:
                    summary["throughPairs"] += len(d["bars"])
                continue
            side = "start" if start else "end"
            reach = d[side+"Extension"]-d["endSetback"+side.title()]
            close(reach,core/2,"far face")
            summary["straight"] += len(d["bars"])
            rows.append((node,k,side,reach,core))
    check(summary=={"straight":336,"throughPairs":60}, "bar-end count")
    check(all(abs(r[3]-rows[0][3])<EPS for r in rows), "uniform core")
    # Every member and bar has been checked for 40 MPa concrete, fy=400
    # and a normal-weight uncoated straight bar. Verify the lengths too.
    check(all(not k.startswith("B") or all(abs(b["diameter"]-.0127)<EPS for b in d["bars"])
              for k,d in a.bars.items()), "D13 beams")
    db, core = .0127, rows[0][4]
    depth = min(j["jointDepth"] for j in a.joints.values())
    required = 3.5*max(.15,8*db,400*db/(5.4*math.sqrt(40)))
    available = core+(depth-core)/3.2
    compression = max(.2,.25*400*db/math.sqrt(40),.043*400*db)
    for key in ("joints","linearJoints"):
        an = candidate[key]["summary"]["anchorage"]
        t,c,z = (an[k] for k in ("tension","compression","crossing"))
        for u,v in ((t["available"],available),(t["tension"],required),(c["core"],core),
                    (c["compression"],compression),(z["columnDepth"],depth),(z["required"],20*db)):
            close(u,v,"anchorage length")
    summary.update(farFaceMm=round(1000*core/2,8), example=rows[0][:3], zeroShorteningEnds=summary["straight"],
        tensionLengthSurplusMm=1000*(available-required),
        compressionLengthSurplusMm=1000*(core-compression), throughDepthSurplusMm=1000*(depth-20*db),
        coreRule="Full crossing required. Overreach is also outside the app's contained-core model.",
        throughRule="Continuous bar at the interface. Column depth surplus is not a splice allowance.")
    return summary


def axial_extrema(shape):
    ends = []
    for p in shape["hoop"]["primitives"]:
        if p["kind"] == "line":
            ends += [p["start"][0],p["end"][0]]
        else:
            x,y = p["u"][0],p["v"][0]
            lo,hi = sorted([0,p["sweep"]])
            for t in [lo,hi]+[math.atan2(y,x)+i*math.pi for i in range(-2,3)]:
                if lo<=t<=hi:
                    ends.append(p["center"][0]+p["radius"]*(x*math.cos(t)+y*math.sin(t)))
    return min(ends),max(ends)


def boundaries(a, candidate):
    # These are directional reserves, not additional isotropic collision limits.
    extrema = {s["shapeId"]:axial_extrema(s) for s in candidate["shapes"]}
    for r in a.cages.values():
        lo,hi = extrema[r["shapeId"]]
        close(r["clearStart"],r["spacing"]/2+min(lo,*r["offsets"])-.00953/2,"zone start")
        close(r["clearEnd"],r["spacing"]/2-max(hi,*r["offsets"])-.00953/2,"zone end")
        close(r["tail90"],6*.00953,"nominal D10 tail")
        close(r["tail135"],.075,"nominal 135 tail")
    faces = candidate["faces"]
    for f in faces:
        k = f["member"]
        r = a.cages[k]
        lo,hi = extrema[r["shapeId"]]
        forward = f["node"]==a.members[k]["n1"]
        close(f["first"],r["spacing"]/2,"beam first")
        close(f["farthest"],f["first"]+(hi if forward else -lo),"bent envelope")
        close(min(f["hoop"],f["crossTie"]),r["clearStart" if forward else "clearEnd"],"face")
    edge = max(faces,key=lambda f:f["farthest"])
    links = []
    for j in candidate["joints"]:
        for l in j["links"]:
            x,y = a.cages[l["member"]],a.cages[j["node"]]
            if not l["below"]:
                x,y = y,x
            close(l["pitch"],(x["spacing"]+y["spacing"])/2,"interface pitch")
            close(l["separation"],x["clearEnd"]+y["clearStart"],"interface envelope")
            links.append(l)
    check(len(faces)==42 and len(links)==30,"boundaries")
    return dict(beamFaces=len(faces), maxFirstStationTo50Mm=50-1000*max(f["first"] for f in faces),
        bentEnvelopeTo50Mm=50-1000*edge["farthest"], bentExample=[edge["member"],edge["node"]],
        beamFaceProjectionMm=1000*min(min(f["hoop"],f["crossTie"]) for f in faces),
        columnPanelInterfaces=len(links), interfaceProjectionMm=1000*min(l["separation"] for l in links),
        pitchIncreaseUntil70Mm=max(0,70-1000*max(l["pitch"] for l in links)),
        fullPitchPanels=sum(abs(a.cages[n]["spacing"]-.07)<EPS for n in a.joints),
        hook90TailMinus6dbMm=0, hook135TailMinus75Mm=0)

class Inverse(PLANE["Audit"]):
    """Reuse verified Python Mpr demands and recover the critical load case."""
    def check_joint(self, row, actions):
        verified = super().check_joint(row, actions)
        node,axis = row["node"],row["axis"]
        j = self.joints[node]
        beams = [k for k in j["memberIds"] if k.startswith("B"+axis)]
        columns = [k for k in j["memberIds"] if k.startswith("C")]
        shear,member,combo = max((q["Ve"],k,c) for k in columns for c,q in actions[k,axis].items())
        # As in Audit, verified 40 MPa, 400 MPa bars, no enhanced confinement.
        cap = .75*math.sqrt(40)*j["jointWidth"]*j["jointDepth"]*1000
        steel = sum(b["area"] for k in beams for b in self.bars[k]["bars"])*1.25*400*1000
        p = row["panel"]
        close(p["envelope"], p["allForce"]+p["adjacent"], "adverse panel envelope")
        old, independent = p["capacity"]-p["envelope"], cap-steel-shear
        self.rows.append(dict(node=node,axis=axis,beams=beams,adjacentMember=member,combo=combo,
                              packetKN=old,independentKN=independent,boundaryKN=min(old,independent),
                              capacityKN=cap,allBarsKN=steel,adjacentKN=shear))
        return verified

    def inverse(self, run, design, extra):
        self.rows = []
        self.compare_run(run,design)
        limit = min(v["boundaryKN"] for v in self.rows)
        active = [v for v in self.rows if v["boundaryKN"] <= limit+EPS]
        check(len(self.rows)==36 and limit > 0,"positive panel residual")
        result = dict(planes=len(self.rows),boundaryKN=limit,critical=[v["node"]+":"+v["axis"] for v in active],
                      example=active[0], equalTwoSidesKN=limit/2 if len(active[0]["beams"])==2 else None)
        if extra is not None:
            result["signedRemainingKN"] = limit-extra
        return result


def sensitivity(book, compare, piece=None, extra=None):
    for x in (piece,extra):
        check(x is None or (0<=x and math.isfinite(2*x)), "finite nonnegative scenarios only")
    model, packet = GEOM["load_inputs"](book,compare)
    check("details" in packet and "joints" in packet and "linearJoints" in packet,
          "full detail-review required")
    # Also verify both response hashes and the open seismic-evidence flags.
    PLANE["inputs"](book,compare)
    GEOM["audit"](model,packet)
    proposal = packet["details"]["candidate"]
    a = Inverse(model, proposal)
    modes = {run:a.inverse(packet[run],packet[key],extra)
             for run,key in (("direct","joints"),("linear","linearJoints"))}
    return dict(version="rc34-tie-sensitivity-v1", sourceHash=packet["sourceHash"],
        scheduleHash=proposal["scheduleHash"], status="NOT_CHECKED", appliedToModel=False,
        designTransferAllowed=False, fabricationApproved=False, methodReviewRequired=True,
        scenarioOnly=dict(perPieceMm=piece,totalAddedAdverseKN=extra),
        zones=shapes(a,proposal,piece), panelToBeam=panel_paths(a,proposal,piece),
        directionalScreens=boundaries(a,proposal), anchorage=bar_ends(a,packet), panel=modes,
        basis=[
            "Separate synthetic proposal. Surface movement includes centreline, shape and radius error.",
            "Independent adverse movements e1+e2 must be below the lower gap for strict separation.",
            "Equal boundary = gap/2 per piece. A sufficient three-axis component screen divides by sqrt(3).",
            "Common rigid translation cancels. Keep fabrication and radius uncertainty in the same budget.",
            "For a shared translation of one whole cage relative to fixed bars use the full gap.",
            "Failure of a lower bound is not proof of a collision. No allowance at intended contacts.",
            "150 mm tests along-hoop support stations. Bent 50 mm and 70 mm pitch are study screens.",
            "Fixed panel. Sum of extra adverse tension, extra adjacent shear and capacity loss <= boundary.",
            "Use one total per panel and direction, not per face. sum(A_mm2 * stress_MPa)/1000 gives kN.",
            "Take the smaller application and independent force reserve, no cancellation of column shear."],
        openItems=[
            "No prescribed fabrication tolerance. Recheck cover, support, hooks, anchorage and actual fit.",
            "No slab allowance or steel certification. Verify effective width, stress, development and signs.",
            "Changing slab, reinforcement or geometry requires new section, joint and frame analysis."],
        sources=["KDS 14 20 50 4.2.1-2 and 4.4.2(3)", "KDS 14 20 52 4.1.3",
                 "KDS 14 20 80 4.4.3, 4.5.2, 4.6.1-4", "KDS 14 20 10 3.3, 4.10"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book",type=Path,required=True)
    parser.add_argument("--compare",type=Path,required=True)
    parser.add_argument("--report",type=Path)
    parser.add_argument("--piece-mm",type=float)
    parser.add_argument("--extra-kn",type=float)
    args = parser.parse_args()
    result = sensitivity(args.book,args.compare,args.piece_mm,args.extra_kn)
    text = json.dumps(result,indent=2,allow_nan=False)
    if args.report:
        with args.report.open("x",encoding="utf-8",newline="\n") as out:
            print(text,file=out)
    else:
        print(text)
