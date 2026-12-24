"""RC34 rectangular option. Conditional bearing, edge moments and Coulomb demand.

python -B tools/elastic/rc34-slide.py RUN --report NEW.json [--rows NEW.csv]

Standard library. Uses the repository's Python helper for book verification
and the pure load reaction basis. All sliding calculations are independent.
"""
import argparse
import csv
from hashlib import sha256
import json
from math import hypot, sqrt, atan2, degrees
from pathlib import Path
import runpy

HERE = Path(__file__).resolve().parent
TOOLS = HERE
book = runpy.run_path(str(TOOLS / "rc31-book.py"))
loads = runpy.run_path(str(TOOLS / "rc34-ground-envelope.py"))
need = book["need"]
index = loads["index"]


def cells(B,L,ex,ey,ux,uy,m):
    # q=(N/BL)*(1+12*ex*x/B²+12*ey*y/L²). Integrate each rectangular
    # patch exactly. a,b are torques per unit shear along H and +90° from H,
    # about the pressure centroid. variance is the local polar variance.
    m2=m*m
    for i in range(m):
        x=B*((i+.5)/m-.5)
        for j in range(m):
            y=L*((j+.5)/m-.5)
            q=1+12*(ex*x/B**2+ey*y/L**2)
            dx,dy=ex/(q*m2),ey/(q*m2)
            X,Y=x+dx-ex,y+dy-ey
            variance=(B**2+L**2)/(12*m2)-dx*dx-dy*dy
            need(q>0 and variance>0,"contact domain")
            yield q/m2,X*uy-Y*ux,X*ux+Y*uy,variance


def dual(tiles,t):
    # Seek a virtual velocity (1-t*omega, u) and rotation omega. The
    # normalized external work is identically H. Newton only tightens a
    # bound. A separate admissible field establishes the upper bound.
    u=w=0.
    for _ in range(12):
        G=K=A=B=C=0.
        for p,a,b,_ in tiles:
            x,y=1+w*(a-t),u+w*b
            g=hypot(x,y)
            z=b-u*(a-t)
            G+=p*y/g
            K+=p*((a-t)*x+b*y)/g
            h=p/(g**3)
            A+=h*x*x
            B+=h*x*z
            C+=h*z*z
        if max(abs(G),abs(K))<2e-12:
            return u,w
        det=A*C-B*B
        need(det>1e-10,"degenerate slip field")
        u-=(C*G-B*K)/det
        w-=(A*K-B*G)/det
    raise ValueError("slip field convergence")


def bound(B,L,N,ex,ey,hx,hy,T,m):
    H=hypot(hx,hy)
    need(H>0 and abs(T/H)<.25,"RC34 combined shear domain")
    t=T/H
    tiles=list(cells(B,L,ex,ey,hx/H,hy/H,m))
    u,w=dual(tiles,t)
    avg=rms=J=0.
    for p,a,b,s in tiles:
        g2=(1+w*(a-t))**2+(u+w*b)**2
        avg+=p*sqrt(g2)
        # Cell RMS upper-bounds the continuous mean speed by Cauchy.
        rms+=p*sqrt(g2+w*w*s)
        J+=p*(a*a+b*b)
    lower=max(H/N,H/(N*rms))
    amp=H/(N*avg)
    P=Q=Z=0.
    field=[]
    for p,a,b,_ in tiles:
        x,y=1+w*(a-t),u+w*b
        g=hypot(x,y)
        x,y=amp*x/g,amp*y/g
        field.append((p,a,b,x,y))
        P+=p*x
        Q+=p*y
        Z+=p*(x*a+y*b)
    # Correct even tiny residuals. The constant traction ratio on each
    # tile reproduces all three resultants over the continuous q field.
    da,db,dw=H/N-P,-Q,(T/N-Z)/J
    P=Q=Z=upper=0.
    for p,a,b,x,y in field:
        x+=da+dw*a
        y+=db+dw*b
        upper=max(upper,hypot(x,y))
        P+=p*x
        Q+=p*y
        Z+=p*(x*a+y*b)
    rf,rm=hypot(N*P-H,N*Q),abs(N*Z-T)
    need(lower<=upper+1e-11 and max(rf,rm)<1e-8,"traction balance")
    return dict(muLower=lower,muUpper=max(lower,upper),cells=m*m,
                shearResidualKN=rf,torsionResidualKNm=rm)


def couple_capacity(width,center):
    # Unit-friction torque per unit normal. Opposing half-plane shear
    # resultants split at the pressure centroid. The two first moments
    # about that cut have equal magnitude for the linear pressure strip.
    d=width/2-center
    b=12*center/width**2
    p=1+b*center
    fraction=(p*d+b*d*d/2)/width
    first=(p*d*d/2+b*d**3/3)/width
    return first/max(fraction,1-fraction)


def evaluate(B,L,G,raw,reference):
    n=raw["P"]+G
    hx,hy,mx,my,mz=[raw[k] for k in ("Hx","Hy","Mx","My","Mz")]
    ex,ey=-my/n,mx/n
    T=mz-ex*hy+ey*hx
    H=hypot(hx,hy)
    # Remaining force and extra adverse moment to the first zero corner.
    reserve=n-6*(abs(mx)/L+abs(my)/B)
    lo,hi=reserve/(B*L),(2*n-reserve)/(B*L)
    need(lo>0 and reference["partial"] is False and
         max(abs(n-reference["N"]),abs(lo-reference["qMinKPa"]),
             abs(hi-reference["qMaxKPa"]))<1e-7,"option pressure mismatch")
    # Positive contact edge moments, *not* an overturning safety factor.
    edge=[n*B/2-my,n*B/2+my,n*L/2+mx,n*L/2-mx]
    J=n*((B*B+L*L)/12-ex*ex-ey*ey)
    corners=[(x,y) for x in (-B/2,B/2) for y in (-L/2,L/2)]
    # Distinct trial fields. An affine traction/pressure RATIO is not
    # the application's affine TRACTION. Never infer slip from either.
    ratio=max(hypot(hx/n-T*(y-ey)/J,hy/n+T*(x-ex)/J) for x,y in corners)
    polar=(B*B+L*L)/12
    app=max(hypot(hx-mz*y/polar,hy+mz*x/polar)/
            (n+12*(mx*y/L**2-my*x/B**2)) for x,y in corners) if abs(T)>1e-8 else H/n
    couple=H/n+abs(T)/(n*max(couple_capacity(B,ex),couple_capacity(L,ey)))
    values=bound(B,L,n,ex,ey,hx,hy,T,6)
    need(values["muLower"]<=min(ratio,app,couple)+1e-9,"trial bounds")
    action="gravity" if not raw["pattern"] else "wind" if raw["pattern"][0]=="W" else "earthquake"
    return dict(combo=reference["comboId"],action=action,node=raw["node"],dx=raw["dxMm"],dy=raw["dyMm"],
                offset=raw["offset"],P=raw["P"],weight=G,N=n,H=H,Hx=hx,Hy=hy,
                Mx=mx,My=my,Mz=mz,T=T,absT=abs(T),ex=ex,ey=ey,
                resultantKN=hypot(H,n),inclinationDeg=degrees(atan2(H,n)),
                translation=H/n,pressureRatio=ratio,appAffine=app,appCouple=couple,
                qMin=lo,qMax=hi,normalMargin=reserve,normalFraction=reserve/n,
                minEdgeLever=min(B/2-abs(ex),L/2-abs(ey)),minEdgeMoment=min(edge),
                edgeNegX=edge[0],edgePosX=edge[1],edgeNegY=edge[2],edgePosY=edge[3],
                extraMx=reserve*L/6,extraMy=reserve*B/6,extraVector=reserve/(6*hypot(1/B,1/L)),
                **values)

def key(row):
    return tuple(row[k] for k in ("comboId","node","dxMm","dyMm"))


def audit(folder):
    src=(folder/"detail-review.json").read_bytes()
    opts=dict(parse_float=book["Literal"],object_pairs_hook=book["unique"])
    raw=json.loads(src,**opts)
    digest=raw.pop("digest")
    hashof=lambda x:sha256(book["canonical"](x).encode()).hexdigest()
    need(hashof(raw)==digest,"review digest")
    option=raw["option"]
    need(hashof(option["proposal"]["foundations"])==option["optionHash"],"option hash")
    del raw,option
    data=json.loads(src)
    option=data["option"]
    need(data["sourceHash"]==option["sourceHash"]==data["linear"]["sourceHash"]==data["seismic"]["sourceHash"]
         and data["version"]=="rc34-kds-candidate-v1" and data["selected"] is False and
         "scope" not in data and data["designTransferAllowed"] is False and
         option["designTransferAllowed"] is option["soilApproved"] is option["appliedToModel"] is False,
         "scope")
    model=book["book_model"](folder/"detail-book.json",data,data["version"])
    bases=index(option["proposal"]["foundations"],"nodeId")
    feet=index(model["designDetails"]["foundations"],"nodeId")
    need(feet.keys()==bases.keys() and len(feet)==6,"support set")
    (B,L,h,mat),={(g["B"],g["L"],g["thickness"],g["materialId"]) for g in bases.values()}
    for node,f in feet.items():
        g=bases[node]
        need((B,L,h,mat)==(g["B"],g["L"],g["thickness"],g["materialId"]) and
             g["columnMemberId"]==f["columnMemberId"] and g["reactionBasis"]=="superstructure-only"
             and g["reactionVerticalReference"]=="footing-top" and g["footingWeightCaseId"]=="D"
             and g["reactionMomentReference"]=="column-center"
             and not any(g.get(k) for k in ("uniformOverburdenPressure","uniformBuoyancyPressure",
                                              "columnOffsetX","columnOffsetY")),"forces")
    material,=[m for m in model["materials"] if m["id"]+"@"+str(m["version"])==mat]
    need(material["propertyUnits"]["rho"]=="t/m3" and material["elastic"]["rho"]==2.4,"unit weight")
    weight=B*L*h*2.4*9.80665
    generated,patterns,proof=loads["assemble"](model,data,bases,weight)
    service={key(s):s for s in option["service"]}
    need(len(service)==len(option["service"])==1560,"service count")
    rows=[]
    for r in generated:
        suffix={-.05:"N5",0:"0",.05:"P5"}[r["offset"]]
        r["comboId"]=f'ASD-{r["equation"]}-{r["pattern"] or "G"}-{suffix}'
        G=weight*(.6 if r["equation"]>=14 else 1)
        rows.append(evaluate(B,L,G,r,service.pop(key(r))))
    need(not service and len(patterns)==52,"unique scope")
    # Refine the global envelope only. Every other row retains its own
    # conservative interval, including distinct ±5% and ±10 mm samples.
    levels=[]
    for m in (16,48,128):
        threshold=max(r["muLower"] for r in rows)
        contenders=[r for r in rows if r["muUpper"]>=threshold-1e-12]
        for row in contenders:
            v=bound(B,L,*(row[k] for k in ("N","ex","ey","Hx","Hy","T")),m)
            need(v["muLower"]<=row["muUpper"]+1e-10 and
                 row["muLower"]<=v["muUpper"]+1e-10,"refinement")
            row.update(v)
        levels.append(dict(m=m,rows=len(contenders),lower=max(r["muLower"] for r in rows),
                           upper=max(r["muUpper"] for r in rows)))
    return dict(sourceHash=data["sourceHash"],reviewDigest=digest,optionHash=option["optionHash"],
                B=B,L=L,h=h,weight=weight,proof=proof,levels=levels),rows


def envelope(rows):
    def pick(k,fn):
        r=fn(rows,key=lambda x:x[k])
        return [r[k],r["combo"],r["node"],r["dx"],r["dy"]]
    mins="qMin normalMargin normalFraction minEdgeLever minEdgeMoment extraMx extraMy extraVector"
    maxs="H absT resultantKN inclinationDeg translation pressureRatio appAffine appCouple muLower muUpper qMax"
    return dict(count=len(rows),appOverOne=sum(r["appAffine"]>1 for r in rows),**{k:pick(k,min) for k in mins.split()},
                **{k:pick(k,max) for k in maxs.split()})


def report(folder):
    info,rows=audit(folder)
    info["all"]=envelope(rows)
    info["actions"]={a:envelope([r for r in rows if r["action"]==a]) for a in ("gravity","wind","earthquake")}
    info["perNode"]={node:envelope([r for r in rows if r["node"]==node]) for node in sorted({r["node"] for r in rows})}
    info["groups"]={p+"-"+s:envelope([r for r in rows if bool(r["offset"])==e and bool(r["dx"])==j])
                    for p,e in (("restricted28",False),("eccentric24",True))
                    for s,j in (("nominal",False),("shift",True))}
    for k in ("shearResidualKN","torsionResidualKNm"):
        info[k]=max(r[k] for r in rows)
    info["note"]="Conditional demand on mu/FS. Uniform isotropic Coulomb friction, full gross pressure and static balance only. Water, uplift, passive pressure and adhesion omitted. Edge moments are net resultants. Support, sliding and site stability are unverified."
    info["units"]="m, kN, kN.m, kPa. dx and dy in mm. Each extreme reports [value, combination, node, dx, dy]."
    info["conditions"]="Confirm construction stage, soil profile and groundwater, gross vs net bearing, cyclic interface resistance, safety factors, stability moments and total/differential settlement. Re-evaluate all loads before any use."
    info["designTransferAllowed"]=info["soilApproved"]=False
    return info,rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("run", type=Path)
    ap.add_argument("--report", type=Path, required=True)
    ap.add_argument("--rows", type=Path, help="Optional CSV with all 1,560 conditions")
    a = ap.parse_args()
    if a.report.exists() or a.rows and (a.rows.exists() or a.rows.resolve() == a.report.resolve()):
        ap.error("use different new output files")
    out, rows = report(a.run)
    with a.report.open("x", encoding="utf8") as file:
        print(json.dumps(out, indent=2, allow_nan=False), file=file)
    if a.rows:
        with a.rows.open("x", encoding="utf8", newline="") as file:
            writer = csv.DictWriter(file, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)
    print(json.dumps(dict(all=out["all"], refine=out["levels"], shear=out["shearResidualKN"],
                          torsion=out["torsionResidualKNm"])))
