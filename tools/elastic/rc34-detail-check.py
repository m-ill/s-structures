"""Independent RC34 schedule audit. Standard library only, in m, kg and MPa.

Usage: python tools/elastic/rc34-detail-check.py detail-book.json detail-review.json
The second argument can also be detail-shapes.json for geometry only.
The input defines the bars, the report supplies the proposed shape paths.
This script never changes a design, performs load analysis or approves work.
"""
import hashlib
import json
import runpy
import math
import sys
from pathlib import Path

EPS = 1e-9
PAIRS = ["2:7","3:8","4:9","11:12","13:14","15:16"]
SOURCE_PLANES = [-.019]*3 + [.019]*3
PROPOSED_PLANES = [-.018,-.018,-.019,.020,.020,.020]


def require(test, label):
    if not test:
        raise ValueError("RC34 independent audit " + label)


def close(x, y, label, tol=EPS):
    require(math.isfinite(x) and math.isfinite(y) and abs(x-y) < tol, label)


def diff(a, b):
    return tuple(x-y for x, y in zip(a, b))


def shift(a, k, b):
    return tuple(x+k*y for x, y in zip(a, b))


def dot(a, b):
    return sum(x*y for x, y in zip(a, b))


def unit(a):
    return tuple(x/math.hypot(*a) for x in a)


def point_distance(pt, a, b):
    v = diff(b, a)
    w = dot(v, v)
    t = min(1., max(0., dot(diff(pt,a), v)/w)) if w else 0.
    return math.dist(pt, shift(a, t, v))


def segments(a, b, c, d):
    # Interior stationary point, otherwise one of the four boundaries.
    u, v, w = diff(b, a), diff(d, c), diff(c, a)
    A, B, C = dot(u, u), dot(u, v), dot(v, v)
    det = A*C-B*B
    if det > 1e-14*A*C:
        s = (C*dot(u,w)-B*dot(v,w))/det
        t = (B*dot(u,w)-A*dot(v,w))/det
        if 0 < s < 1 and 0 < t < 1:
            return math.dist(shift(a,s,u), shift(c,t,v))
    return min(point_distance(a,c,d), point_distance(b,c,d),
               point_distance(c,a,b), point_distance(d,a,b))


def chords(piece, divisions=48):
    # Independently approximate arcs at <=3.75 degrees with a sagitta
    # allowance. Never infer a pass from an unbounded polyline.
    offset = piece["planeOffset"]
    result, length, last = [], 0., None
    for p in piece["primitives"]:
        if p["kind"] == "line":
            points, sag = [p["start"], p["end"]], 0.
            length += math.dist(*points)
        else:
            require(p["kind"] == "arc", "arc or line")
            u, v, c, r, angle = (p[k] for k in ("u","v","center","radius","sweep"))
            close(dot(u,v), 0, "arc orthogonality")
            close(dot(u,u), 1, "arc u")
            close(dot(v,v), 1, "arc v")
            close(r, .00953*2.5, "D10 centreline radius")
            n = math.ceil(abs(angle)/(math.pi/divisions))
            points = [shift(shift(c,r*math.cos(t),u),r*math.sin(t),v)
                      for t in (angle*j/n for j in range(n+1))]
            sag = r*(1-math.cos(angle/(2*n)))
            length += abs(angle)*r
        if last is not None:
            close(math.dist(last, points[0]),0,"path continuity")
        last = points[-1]
        pts = [(x+offset,y,z) for x,y,z in points]
        result.extend((a,b,sag) for a,b in zip(pts,pts[1:]))
    close(length,piece["length"],"path length")
    return result


def path_gap(A, B, limit=.03):
    lo = hi = limit
    for a,b,e in A:
        for c,d,f in B:
            if any(max(a[i],b[i])+hi+e+f < min(c[i],d[i]) or
                   max(c[i],d[i])+hi+e+f < min(a[i],b[i]) for i in range(3)):
                continue
            delta = segments(a,b,c,d)
            lo, hi = min(lo,delta-e-f), min(hi,delta+e+f)
    return lo, hi


def outer_length(d, B, H):
    # Rebuild the nominal unfilleted vertices from the original bar book.
    db = d["stirrups"]["diameter"]
    radius = d["tieBendInsideRadius"] + db/2
    bend = d["tieClosureSeparation"]/2
    Y,Z = [dim/2-d["cover"]-db/2 for dim in (H,B)]
    points = [(bend,Y-radius,Z),(0,-Y,Z),(0,-Y,-Z),(0,Y,-Z),(-bend,Y,Z-radius)]
    vectors = [diff(b,a) for a,b in zip(points, points[1:])]
    length = sum(math.hypot(*v) for v in vectors)
    for u,v in zip(vectors,vectors[1:]):
        angle = math.acos(dot(unit(u),unit(v)))
        length += radius*(angle-2*math.tan(angle/2))
    return length+2*d["tieHookTail"]+1.5*math.pi*radius


def check_shape(d, shape, offsets):
    db = d["stirrups"]["diameter"]
    close(db,.00953,"D10")
    close(shape["diameter"],db,"schedule diameter")
    B,H = shape["B"], shape["H"]
    close(d["cover"],shape["cover"],"cover")
    bars = d["bars"]
    require(len(bars)==len(shape["bars"]),"bar count")
    for a,b in zip(bars,shape["bars"]):
        for key in ("diameter","y","z"):
            close(a[key],b[key],"bar coordinates")
    outer = outer_length(d,B,H)
    close(outer,shape["hoop"]["length"],"analytical hoop")
    close(shape["hoop"]["planeOffset"],0,"hoop datum")
    p = chords(shape["hoop"])
    radius = d["tieBendInsideRadius"]
    tail = d["tieHookTail"]
    close(radius,2*db,"inside bend")
    require(tail>=max(.075,6*db)-EPS,"seismic hook")
    pairs = [list(map(int,t.split(":"))) for t in d["crossTieBarPairs"]]
    inner, original = 0., 0.
    branches = []
    for i,(a,b) in enumerate(pairs):
        u, v = bars[a-1], bars[b-1]
        length = math.hypot(u["y"]-v["y"],u["z"]-v["z"])
        span = length-2*radius+(u["diameter"]+v["diameter"])/2
        base = span+1.25*math.pi*(radius+db/2)+tail+6*db
        inner += base
        original += span+1.5*math.pi*(radius+db/2)+2*tail
        for phase,ends in enumerate(((135,90),(90,135))):
            piece = shape["phases"][phase][i]
            require(piece["bars"]==[a,b] and piece["hookAngles"]==list(ends),"hook alternation")
            close(piece["planeOffset"],offsets[i],"plane")
            close(piece["length"],base,"analytical cross tie")
            primitives=piece["primitives"]
            close(math.dist(primitives[2]["start"],primitives[2]["end"]),span,"straight body")
            for j,theta in enumerate(ends):
                arc, line = primitives[1+2*j], primitives[4*j]
                bar = [u,v][j]
                pos=(bar["y"],bar["z"])
                close(abs(arc["sweep"]),math.radians(theta),"hook angle")
                close(math.dist(line["start"],line["end"]),tail if theta==135 else 6*db,"tail")
                close(math.dist(arc["center"][1:],pos)+bar["diameter"]/2,radius,"end contact")
                body = primitives[2]["start" if j==0 else "end"]
                side = 1 if phase==0 else -1
                norm = unit((u["z"]-v["z"],v["y"]-u["y"]))
                close(dot(diff(body[1:],pos),norm),side*(radius+db/2),"hook body side")
    gap = reported = float("inf")
    hoop7 = chords(shape["hoop"],24)
    for phase in shape["phases"]:
        require(len(phase)==len(pairs),"complete pair count")
        pieces = [chords(t) for t in phase]
        for t in pieces:
            lower, upper = path_gap(p,t)
            require(lower>=db-EPS,"hoop cross-tie collision")
            gap=min(gap,lower-db)
        for piece in phase:
            reported=min(reported,path_gap(hoop7,chords(piece,24))[0]-db)
        branches.append([p,*pieces])
    return outer,original,inner,gap,branches,reported

def supported_clear(shape):
    # Find contact against each physical line or bend in the transverse
    # projection. Recover the corresponding station along the spatial hoop.
    stations=[]
    distance=0.
    for p in shape["hoop"]["primitives"][1:-1]:
        if p["kind"]=="line":
            a,end=p["start"],p["end"]
            length=math.dist(a,end)
            def at(t):
                return shift(a,t,diff(end,a))[1:]
        else:
            u,v,c,r,angle=(p[k] for k in ("u","v","center","radius","sweep"))
            length=r*abs(angle)
            def at(t):
                return shift(shift(c,r*math.cos(angle*t),u),r*math.sin(angle*t),v)[1:]
        for i,b in enumerate(shape["bars"]):
            pos=(b["y"],b["z"])
            def gap(t):
                return math.dist(at(t),pos)-(shape["diameter"]+b["diameter"])/2
            j=min(range(33),key=lambda k:gap(k/32))
            lo,hi=max(0,(j-1)/32),min(1,(j+1)/32)
            for _ in range(44):
                s,t=(2*lo+hi)/3,(lo+2*hi)/3
                if gap(s)<gap(t):
                    hi=t
                else:
                    lo=s
            t=(lo+hi)/2
            require(gap(t)>-EPS,"longitudinal bar penetration")
            if gap(t)<EPS:
                stations.append((distance+length*t,i,b["diameter"]/2))
        distance+=length
    stations.sort()
    ids=[x[1] for x in stations]
    require(len(ids)==len(shape["bars"])+1 and ids[0]==ids[-1] and
            len(set(ids))==len(shape["bars"]),"full hoop support")
    return max(b[0]-a[0]-a[2]-b[2] for a,b in zip(stations,stations[1:]))

def beam_bar_paths(nodes,arms,details,j):
    # Cut the actual straight beam bars to the physical panel. Return
    # coordinates in the lower column axes (height from panel bottom,x,y).
    result=[]
    for m in arms:
        if m["id"].startswith("C"):
            continue
        d=details[m["id"]]
        a,b=(nodes[m[k]] for k in ("n1","n2"))
        axis_x=a["x"]!=b["x"]
        start=m["n1"]==j["nodeId"]
        half=j["jointWidth"]/2
        x0=-(d["startExtension"]-d["endSetbackStart"]) if start else -half
        x1=half if start else d["endExtension"]-d["endSetbackEnd"]
        for i,bar in enumerate(d["bars"]):
            h=bar["y"]+j["jointPanelHeight"]/2
            points=[(h,x,-bar["z"]) if axis_x else (h,bar["z"],x) for x in (x0,x1)]
            result.append((m["id"]+":B"+str(i+1),bar["diameter"],points))
    return result


def panel_clearance(paths,row,phases,cache):
    minimum=float("inf")
    count=0
    for _,diameter,(a,b) in paths:
        key=(a,b,diameter,row["shapeId"],row["count"],row["spacing"])
        if key not in cache:
            best=.02
            for k in range(row["count"]):
                x=row["first"]+row["spacing"]*k
                p=(a[0]-x,*a[1:])
                q=(b[0]-x,*b[1:])
                if abs(p[0])>.065:
                    continue
                for part in phases[k%2]:
                    lo,_=path_gap([(p,q,0)],part,best+(diameter+.00953)/2)
                    best=min(best,lo-(diameter+.00953)/2)
            cache[key]=best
        minimum=min(minimum,cache[key])
        count+=1
    return minimum,count


# Reuse the Book exporter's canonical JavaScript number spelling.
BOOK = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
VERSION = "rc34-kds-candidate-v1"


def digest(data):
    return hashlib.sha256(BOOK["canonical"](data).encode("utf-8")).hexdigest()


def load_inputs(book_path, result_path):
    """Read an RC34 detail-book and either detail-review or detail-shapes."""
    book, result = Path(book_path), Path(result_path)
    raw = result.read_text(encoding="utf-8-sig")
    encoded = json.loads(raw, parse_float=BOOK["Literal"], object_pairs_hook=BOOK["unique"])
    review = encoded.get("details", encoded)
    trial = review["candidate"]
    require(digest([review["sourceHash"],trial["schedule"],trial["shapes"]]) ==
            trial["scheduleHash"], "schedule hash")
    if "version" in encoded:
        require(encoded["version"]==VERSION and encoded.get("selected") is False and
                encoded.get("designTransferAllowed") is False, "candidate packet")
        if "digest" in encoded:
            recorded = encoded.pop("digest")
            require(encoded.get("engineeringQualification")=="NOT_ESTABLISHED" and
                    encoded.get("disposition")=="REVIEW_REQUIRED" and
                    recorded==digest(encoded), "packet digest")
        else:
            require(encoded.get("scope")=="numerical preflight, no receipt", "missing packet digest")
    data = json.loads(book.read_bytes(),parse_float=BOOK["Literal"],object_pairs_hook=BOOK["unique"])
    if "pages" in data:
        version=data["fixtureVersion"]
        require(version in {VERSION,"rc33-detail-study-v1"} and
                ("version" not in encoded or version==VERSION), "detail Book version")
        model=BOOK["book_model"](book,review,version)
    else:
        for case in data.get("analysisCases",[]):
            for field in ("status","lastRun","staleReason"):
                case.pop(field,None)
        require(digest(data)==review["sourceHash"],"raw model source")
        model=json.loads(book.read_bytes())
    source=data["pages"][0]["model"] if "pages" in data else data
    keys=("nodes","members","designDetails","sections","globalSections","officeSections",
          "materials","globalMaterials","officeMaterials")
    require(digest({k:source[k] for k in keys if k in source})==trial["placement"]["geometryInputHash"],
            "original geometry")
    return model,json.loads(raw)


def strength_rows(model,packet,report):
    """Cross-check the unmodified strength rows in a full review."""
    combos={r["id"] for r in model["loadCombinations"] if r["type"]=="strength"}
    members={d["memberId"]:d for d in model["designDetails"]["reinforcement"]}
    expected={(combo,member) for combo in combos for member in members}
    require(len(expected)==702,"strength scope")
    stats={}
    for run_key,ties_key in (("direct","ties"),("linear","linearTies")):
        run,ties=packet[run_key],packet[ties_key]
        require(run["sourceHash"]==ties["sourceHash"]==packet["sourceHash"]==report["sourceHash"]
                and ties["scheduleHash"]==report["candidate"]["scheduleHash"]
                and ties["modelDetailHash"]==report["modelDetailHash"]
                and ties["sourceRowsReclassified"]==0 and ties["geometryStatus"]=="OK"
                and ties["methodReviewRequired"] and not ties["designTransferAllowed"]
                and not ties["qualifiedSeismicCredit"] and not ties["fabricationApproved"],"analysis provenance")
        rows=[r for r in run["rows"] if r["checkId"]=="rc-confinement" and r["comboId"] in combos]
        require(len(rows)==702 and {(r["comboId"],r["entityId"]) for r in rows}==expected,"strength rows")
        for r in rows:
            member=r["entityId"]
            column=member.startswith("C")
            checks=r["specialFrame"]
            require(r["status"]=="OK" and r["review"] and not r["incomplete"] and
                    r["ratio"]<=1+EPS and len(checks)==(12 if column else 19) and
                    all(q["status"]=="OK" and q["ratio"]<=1+EPS for q in checks),"numeric status")
            pitch=[q for q in checks if q["id"]==("column-hoop-spacing" if column else "beam-hoop-spacing")]
            require(len(pitch)==1,"pitch criterion")
            close(pitch[0]["provided"],members[member]["stirrups"]["spacing"],"input pitch")
        total=ties["total"]
        require(all(total[x]==702 for x in ("rows","numericPass","geometryCovered","methodReview")),
                "strength totals")
        stats[run_key]=len(rows)
    return stats


def audit(raw,review):
    packet=review if "details" in review else None
    if packet is not None:
        review=packet["details"]
    model=raw["pages"][0]["model"] if "pages" in raw else raw
    runs=strength_rows(model,packet,review) if packet is not None else {}
    c=review["candidate"]
    require(review["sourceHash"]==c["sourceHash"] and not c["appliedToModel"],"source")
    for q in (review,c):
        require(q["methodReviewRequired"] and not q["qualifiedSeismicCredit"] and
                not q["designTransferAllowed"] and not q["fabricationApproved"],"scope")
    nodes={n["id"]:n for n in model["nodes"]}
    sections={s["id"]+"@"+str(s["version"]):s for s in model["sections"]}
    materials={m["id"]+"@"+str(m["version"]):m for m in model["materials"]}
    members={m["id"]:m for m in model["members"]}
    details={d["memberId"]:d for d in model["designDetails"]["reinforcement"]}
    joints={d["nodeId"]:d for d in model["designDetails"]["connections"]}
    shapes={s["shapeId"]:s for s in c["shapes"]}
    rows={s["id"]:s for s in c["schedule"]}
    require(len(rows)==len(c["schedule"])==57 and set(rows)==set(joints)|set(members),"schedule")
    require({r["shapeId"] for r in rows.values()}==set(shapes),"shape set")
    cache,paths={},{}
    levels=ties=overlap=contacts=column_axes=beam_paths=interfaces=0
    steel=original=0.
    clear_max=max(supported_clear(s) for s in shapes.values())
    require(clear_max<.150,"150 mm support screen")
    close(clear_max,c["summary"]["maxSupportedClear"],"support path",1e-6)
    place=c["placement"]
    planes=place["columnAndPanel"]
    require(place["appliedToModel"] is False and place["appliedToAnalysis"] is False and
            planes["pairs"]==PAIRS and planes["sourceOffsets"]==SOURCE_PLANES and
            planes["proposedOffsets"]==PROPOSED_PLANES,"proposal provenance")
    gap=beam_gap=reported_min=float("inf")
    for code,row in rows.items():
        j=joints.get(code)
        m=members[j["columnMemberId"] if j else code]
        d=details[m["id"]]
        key=row["shapeId"]
        shape=shapes[key]
        sec=sections[m["secId"]]["params"]
        close(shape["B"],sec["B"]/1000,"section width")
        close(shape["H"],sec["H"]/1000,"section depth")
        require(shape["bars"]==[{k:b[k] for k in ("y","z","diameter")} for b in d["bars"]],"all bar centres")
        require(row["pairs"]==d["crossTieBarPairs"],"tie indices")
        source=list(map(float,d["crossTiePlaneOffsets"]))
        if j:
            require(j["jointCrossTieBarPairs"]==PAIRS and
                    list(map(float,j["jointCrossTiePlaneOffsets"]))==source,"panel source")
        if j or code.startswith("C"):
            require(source==SOURCE_PLANES and row["pairs"]==PAIRS,"column source")
            require(row["offsets"]==PROPOSED_PLANES,"proposed column planes")
        else:
            require(row["offsets"]==source,"beam planes")
        if key not in cache:
            cache[key]=check_shape(d,shape,row["offsets"])
        outer,old,new,g,branches,reported=cache[key]
        gap=min(gap,g)
        reported_min=min(reported_min,reported)
        close(row["detail"]["hoopCrossTieClearanceLowerBound"],reported,"hoop lower bound")
        require(g>=reported-EPS,"finer chord check")
        n=row["count"]
        a,b=(nodes[m[k]] for k in ("n1","n2"))
        A,B=[a[k] for k in "xyz"],[b[k] for k in "xyz"]
        L=math.dist(A,B)
        ex=unit(diff(B,A))
        ey=(1,0,0) if ex[2] else (0,0,1)
        ez=(0,1,0) if ex[2] else (ex[1],-ex[0],0)
        for k,axis in zip("xyz",(ex,ey,ez)):
            close(math.dist(row["axes"][k],axis),0.,"global orientation")
        origin=shift(B,-j["jointPanelHeight"]/2,ex) if j else A
        close(math.dist(row["origin"],origin),0.,"local origin")
        if j:
            length=j["jointPanelHeight"]
            start,end=0.,length
            prev=round(length/j["reinforcement"]["spacing"])
            require(prev==n and n%2==0,"joint tier count")
            arms=[members[i] for i in j["memberIds"]]
            bars=beam_bar_paths(nodes,arms,details,j)
            clear,npaths=panel_clearance(bars,row,branches,paths)
            beam_paths+=npaths
            beam_gap=min(beam_gap,clear)
            q=next(k for k in c["joints"] if k["node"]==code)
            close(q["beamClearanceLowerBound"],clear,"beam to panel clearance",2e-5)
            for arm in [u for u in arms if u["id"].startswith("C")]:
                other=rows[arm["id"]]
                require(other["pairs"]==row["pairs"] and other["offsets"]==row["offsets"] and
                        other["count"]%2==0 and row["count"]%2==0,"hook continuity")
                require((row["spacing"]+other["spacing"])/2<=.070+EPS,"interface pitch")
                interfaces+=1
        else:
            column=code.startswith("C")
            start=(joints[m["n1"]]["jointPanelHeight"]/2 if m["n1"] in joints else 0.) if column else joints[m["n1"]]["jointWidth"]/2
            end=L-joints[m["n2"]]["jointPanelHeight" if column else "jointWidth"]/2
            length=end-start
            source_pitch=d["stirrups"]["spacing"]
            prev=round(L/source_pitch)
            overlap+=sum(not start<=source_pitch*(i+.5)<=end for i in range(prev))
            count=math.ceil(length/source_pitch-EPS)
            if column and count%2:
                count+=1
            require(count==n,"clear count")
            if not column:
                H=shape["H"]
                require(length>4*H and row["spacing"]<=min(H/8,8*min(b["diameter"] for b in d["bars"]),24*.00953,.3),"beam span and pitch")
                require(row["spacing"]/2<=.05 and length>=2*H,"beam end zone")
            else:
                q=next(k for k in c["columns"] if k["member"]==code)
                width=shape["B"]
                core=width-2*d["cover"]
                fck=materials[m["matId"]]["strength"]["concrete"]["fck"]
                fy=materials[d["stirrupMaterialId"]]["strength"]["steel"]["Fy"]
                required=max(.3*((width/core)**2-1),.09)*row["spacing"]*(core-.00953)*fck/fy
                for r in q["amount"]["directions"]:
                    close(r["required"],required,"directional demand")
                    close(r["nominal"],5*71.33e-6,"five-leg nominal")
                    require(2*71.33e-6<required<5*71.33e-6,"outer-only deficit")
                    column_axes+=1
        close(row["start"],start,"zone start")
        close(row["end"],end,"zone end")
        close(row["first"],start+length/n/2,"first hoop centre")
        close(row["last"],end-length/n/2,"last hoop centre")
        close(row["spacing"],length/n,"spacing")
        require(row["spacing"]/2>max(map(abs,row["offsets"]))+.00953/2,"cross tie placement")
        close(row["original"]["length"],(outer+old)*prev,"original length")
        close(row["proposed"]["length"],(outer+new)*n,"proposed length")
        levels+=n
        ties+=len(row["pairs"])*n
        contacts+=len(row["pairs"])*n*2
        steel+=(outer+new)*n
        original+=(outer+old)*prev
    require((interfaces,column_axes)==(30,36),"interfaces and directions")
    close(review["summary"]["quantity"]["levelsInPanels"],overlap,"overlap")
    close(review["summary"]["quantity"]["mass"],original*.56,"original mass")
    close(c["summary"]["quantity"]["mass"],steel*.56,"proposed mass")
    close(c["summary"]["hookContacts"],contacts,"hook counts")
    w=c["summary"]["criticalClearance"]
    close(reported_min,w["lowerBound"],"governing path")
    chord=place["criticalChord"]
    require(w["id"]==chord["id"] and w["mark"]==chord["mark"],"witness mark")
    row=rows[w["id"]]
    shape=shapes[row["shapeId"]]
    tie=next(t for t in shape["phases"][w["tieLevel"]%2] if t["mark"]==w["mark"])
    for name,piece in (("hoop",shape["hoop"]),("tie",tie)):
        a,b,error=chords(piece,24)[chord[name+"Segment"]]
        close(error,chord[name+"Sagitta"],"chord sagitta")
        offset=row["first"]+w[name+"Level"]*row["spacing"]
        delta=diff(chord[name+"ChordXYZ"],row["origin"])
        p=[dot(row["axes"][k],delta) for k in "xyz"]
        p[0]-=offset
        close(point_distance(p,a,b),0,"witness on chord")
    centre=math.dist(chord["hoopChordXYZ"],chord["tieChordXYZ"])-shape["diameter"]
    error=chord["hoopSagitta"]+chord["tieSagitta"]
    close(centre+error,w["upperBound"],"witness upper bound")
    require(centre-error>=reported_min-EPS and gap<=w["upperBound"]+EPS,"clearance interval")
    return dict(sourceHash=review["sourceHash"],strengthRows=runs,zones=len(rows),shapeCount=len(cache),
        overlapRemoved=overlap,hoops=levels,crossTies=ties,endContacts=contacts,
        memberPanelInterfaces=interfaces,beamFragments=beam_paths,
        nominalMassBeforeKg=original*.56,nominalMassProposedKg=steel*.56,
        minHoopCrossTieMm=reported_min*1000,refinedLowerMm=gap*1000,minPanelBeamMm=beam_gap*1000,
        maxHoopSupportClearMm=clear_max*1000,
        columnDirections=column_axes,designTransferAllowed=False,methodReviewRequired=True)


def read_arguments():
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("book",help="detail-book.json")
    parser.add_argument("review",help="detail-review.json or detail-shapes.json")
    options=parser.parse_args()
    return load_inputs(options.book,options.review)


if __name__=="__main__":
    source,report=read_arguments()
    print(json.dumps(audit(source,report),indent=2))
