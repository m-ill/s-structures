"""RC35 direct elastic column extrema on each of the public 3-storey Books.

No transferred end forces are substituted. All reported pairs are concurrent
at the stated distance from end i. See docs/elastic/RC35-length.md.
"""
import argparse
import json
import math
from pathlib import Path
import runpy

T = runpy.run_path(str(Path(__file__).with_name("rc35-length.py")))
import numpy as np
from scipy.optimize import brentq
from scipy.sparse.linalg import splu

F, SW, R, check = T["F"], T["SW"], T["RESPONSE"], T["check"]
NAMES = ("My", "Mz", "resultant")
DIV = 8
GRID = tuple(i/DIV for i in range(DIV+1))


def greater(x, y):
    return x-y > 1e-9*(1+max(abs(x),abs(y)))


def coordinates(v):
    return float(abs(v[0])), float(abs(v[1])), math.hypot(*v)


def ends(v):
    """Paired physical moments, consistent with rc35Stories.physicalEnds."""
    return np.array([[v[4],-v[5]],[-v[10],v[11]]])


def stationary(a, b, w):
    """Solve -a sin(w t) + b cos(w t) = 0. At most one internal root."""
    if a==b==0:
        return []
    t = (math.atan2(b,a) % math.pi)/w
    return [t] if 0.<t<1. else []


def maxima_at(m, w):
    """Continuous solution and exact extrema of each absolute component and norm.

    Both axes of these square columns have the same wave number. The derivative
    of |M|² has twice that frequency. A second implementation in endpoint
    coordinates brackets its roots without using the phase angles.
    """
    check(0<w<math.pi/2 and np.isfinite(m).all(), "unsupported column wave")
    a = m[0]
    b = (m[1]-a*math.cos(w))/math.sin(w)
    def value(t):
        return a*math.cos(w*t)+b*math.sin(w*t)
    def alternative(t):
        i,j = m
        return (i*math.sin(w*(1-t))+j*math.sin(w*t))/math.sin(w)
    def derivative(t, axis):
        i,j = m
        v = (j*math.cos(w*t)-i*math.cos(w*(1-t)))*(w/math.sin(w))
        return v[axis] if axis<2 else float(v @ alternative(t))

    roots = [stationary(x,y,w) for x,y in zip(a,b)]
    roots.append(stationary(a@a-b@b,2*(a@b),2*w))
    peaks = []
    for axis,points in enumerate(roots):
        t = max([0.,1.,*points],key=lambda u: coordinates(value(u))[axis])
        v = coordinates(value(t))[axis]
        def slope(u):
            return derivative(u,axis)
        alt = [0.,1.]
        if slope(0.)*slope(1.)<0:
            alt.append(brentq(slope,0.,1.,xtol=1e-14))
        u = max(alt,key=lambda x: coordinates(alternative(x))[axis])
        check(abs(v-coordinates(alternative(u))[axis])<1e-9, "stationary value verification")
        if greater(v,max(coordinates(m[0])[axis],coordinates(m[1])[axis])):
            check(0<t<1 and 0<u<1 and abs(t-u)<1e-8, "stationary location verification")
        peaks.append(t)
    return value, peaks


def discrete(solver, case, du):
    """Reconstruct all nodal moments from independently assembled 8-part elements."""
    f, mesh = solver.frame, solver.mesh
    force = solver.load(case["factors"])
    force[:63] += f.F.T @ (f.K@du) * solver.factor[:63]
    state = mesh.solve(force)
    p = solver.axial(state)
    for _ in range(12):
        K = mesh.K-mesh.geometric(p)
        state = splu(K).solve(force)
        now = solver.axial(state)
        if R["maximum"](p-now)<1e-9:
            break
        p = now
    else:
        raise ValueError("8-element axial iteration")
    check(R["maximum"](K@state-force)<1e-9, "8-element equilibrium")
    physical = state*solver.factor
    movement = f.F@physical[:63]
    result = {}
    for name,(rotation,k,g,*_) in solver.col.items():
        i = solver.corner[name]
        ext = movement[f.data[name][0]]
        nodes = np.r_[ext[:6],physical[i:i+6*(DIV-1)],ext[6:]].reshape(DIV+1,6)
        values = np.column_stack([nodes[:-1],nodes[1:]])
        K = k-p[solver.native[name]]*g
        local = values@(K@rotation).T
        check(R["maximum"](local[1:,:6]+local[:-1,6:])<1e-7, "internal nodal balance")
        result[name] = np.vstack([local[0,[4,5]]*[1,-1],local[:,[10,11]]*[-1,1]])
    return result


def point(cid, offset, name, h, p, w, one, two, discrete):
    value, ts = maxima_at(two,w)
    grid = np.vstack([value(t) for t in GRID])
    mesh_error = R["maximum"](grid-discrete)
    check(mesh_error<1e-6, "8-part node comparison")
    info = []
    for axis,t in enumerate(ts):
        exact = value(t)
        first = (1-t)*one[0]+t*one[1]
        peak = coordinates(exact)[axis]
        end = max(coordinates(two[0])[axis],coordinates(two[1])[axis])
        grid_values = [coordinates(v)[axis] for v in grid]
        mesh_values = [coordinates(v)[axis] for v in discrete]
        gi = max(range(DIV+1), key=lambda i:grid_values[i])
        mi = max(range(DIV+1), key=lambda i:mesh_values[i])
        check(peak>=grid_values[gi]-1e-9 and peak>=end-1e-9, "internal maximum")
        check(abs(peak-grid_values[gi])<=peak*(1-math.cos(w/(2*DIV)))+1e-9, "nodal bound")
        info.append(dict(comboId=cid,offset=offset,memberId=name,axis=NAMES[axis],
            xM=t*h,H=h,PuKN=float(p),wave=w,firstMy=float(first[0]),firstMz=float(first[1]),
            My=float(exact[0]),Mz=float(exact[1]),resultant=math.hypot(*exact),
            peak=peak,endPeak=end,gain=peak-end,grid8XM=GRID[gi]*h,grid8Peak=grid_values[gi],
            mesh8XM=GRID[mi]*h,mesh8Peak=mesh_values[mi]))
    return info,mesh_error


def keep(container, key, row, field):
    if key not in container or greater(row[field],container[key][field]):
        container[key]=row


def count():
    return dict(columnCases=0, My=0, Mz=0, resultant=0)


def analyze(trial,book):
    model=T["read_model"](book,trial)
    frame=F["Frame"](model)
    rows=T["geometry"](frame,model)
    frame.cases.update(T["extra_cases"](frame.cases))
    system=T["Continuous"](frame,rows)
    mesh=SW["Response"](frame,DIV)
    groups={k:count() for k in ("nominal","eccentric","added","addedEccentric")}
    maxima, interior, split = {}, [], {}
    max_error=max_wave=max_gap=0.
    distinct=0
    for cid,offset,p,_,first,u0,du,_ in T["load_states"](frame,rows):
        a,b=("added","addedEccentric") if cid.startswith("K") else ("nominal","eccentric")
        group=groups[b if offset else a]
        second,wave,*_=R["direct"](frame,system,p,u0,first)
        finite=discrete(mesh,frame.cases[cid],du)
        for name in frame.columns:
            h=frame.data[name][3]
            pair=ends(second[name])
            info,err=point(cid,offset,name,h,second[name][0],wave[name],ends(first[name]),
                           pair,finite[name])
            max_error=max(max_error,err)
            max_wave=max(max_wave,wave[name])
            group["columnCases"]+=1
            for item in info:
                axis=item["axis"]
                keep(maxima,axis,item,"peak")
                max_gap=max(max_gap,item["peak"]-item["grid8Peak"])
                if greater(item["peak"],item["endPeak"]):
                    group[axis]+=1
                    interior.append(item)
            # Combining peaks from unrelated locations is intentionally used
            # only to measure the error of that operation.
            y,z,both=info
            fictitious=math.hypot(y["peak"],z["peak"])
            if greater(fictitious,both["peak"]):
                distinct+=1
                entry=dict(comboId=cid,offset=offset,memberId=name,
                    xMyM=y["xM"],maxAbsMy=y["peak"],xMzM=z["xM"],maxAbsMz=z["peak"],
                    combinedIndependentPeaks=fictitious,actualPeak=both["peak"],
                    actualXM=both["xM"],actualMy=both["My"],actualMz=both["Mz"],
                    overstatement=fictitious-both["peak"])
                keep(split,"worst",entry,"overstatement")
    check([g["columnCases"] for g in groups.values()]==[n*18 for n in (18,16,42,24)],"coverage")
    counts={k:sum(g[k] for g in groups.values()) for k in NAMES}
    check(len(interior)==sum(counts.values()) and len(maxima)==3 and distinct>0, "peak summary")
    return dict(version="rc35-length-peaks-v1",trial=trial,sourceHash=T["NAMES"][trial],
        scope="direct-elastic-only",methodReviewRequired=True,designTransferAllowed=False,
        status="NOT_CHECKED",pmmMaximumEstablished=False,sourceRowsReclassified=0,
        coverage=dict(cases=100,columnCases=1800,axisCases=3600,stationPairs=1800*(DIV+1)),
        groups=groups,interiorCounts=counts,maxWave=max_wave,
        mesh8MaxComponentErrorKNm=max_error,grid8MaxPeakLossKNm=max_gap,
        nonConcurrentCases=distinct,nonConcurrentWorst=split["worst"],maxima=maxima,interior=interior)

def verify(expected,actual,where="summary"):
    if isinstance(expected,dict):
        check(type(actual) is dict and expected.keys()==actual.keys(),"evidence keys at "+where)
        for k,v in expected.items():
            verify(v,actual[k],where+"."+k)
    elif isinstance(expected,list):
        check(type(actual) is list and len(actual)==len(expected),"evidence list at "+where)
        for i,(x,y) in enumerate(zip(expected,actual,strict=True)):
            verify(x,y,where+"["+str(i)+"]")
    elif type(expected) in (int,float):
        check(type(actual) in (int,float) and
              math.isclose(expected,actual,abs_tol=1e-9,rel_tol=1e-8),"evidence value at "+where)
    else:
        check(type(expected)==type(actual) and expected==actual,"evidence entry at "+where)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--trial",choices=sorted(T["NAMES"]),required=True)
    parser.add_argument("--book",type=Path,required=True)
    out=parser.add_mutually_exclusive_group(required=True)
    out.add_argument("--report",type=Path)
    out.add_argument("--expect",type=Path)
    args=parser.parse_args()
    result=analyze(args.trial,args.book)
    data=json.dumps(result,separators=(",",":"),allow_nan=False)
    if args.report:
        with args.report.open("x",encoding="utf-8",newline="\n") as stream:
            print(data,file=stream)
    else:
        verify(T["BASE"]["read"](args.expect),json.loads(data))
    print(args.trial,result["interiorCounts"],"largest 8-part grid loss",result["grid8MaxPeakLossKNm"])
