"""Recompute square footing quantities for the synthetic RC34 examples.
Run from the repository root with Python 3.11 or later.
python tools/elastic/rc34-base-audit.py detail-book.json detail-review.json
Only the standard library and the adjacent rc31-book.py are used.
No files are written and the checks do not establish site suitability.
"""
import argparse
import runpy
import itertools
import json
import math
from pathlib import Path

def require(test, why):
    if not test:
        raise ValueError(why)

def close(a, b, why):
    require(math.isclose(a,b,rel_tol=2e-9,abs_tol=1e-9), f"{why} {a} != {b}")

def compare(record, **expected):
    for key,value in expected.items():
        close(record[key],value,key)

def dot(a,b):
    return sum(x*y for x,y in zip(a,b))

def minimum_norm(cols, target):
    # All bars in this example have the same area. Solve B B^T x = rhs.
    r=list(zip(*cols))
    mat=[[dot(i,j) for j in r]+[t] for i,t in zip(r,target)]
    for k,p in enumerate(mat):
        pivot=p[k]
        require(pivot>1e-8,"singular bar group")
        p[:]=[x/pivot for x in p]
        for j,a in enumerate(mat):
            if j!=k:
                a[:]=[x-a[k]*y for x,y in zip(a,p)]
    coeff=[a[-1] for a in mat]
    return [dot(c,coeff) for c in cols]

def transfer(detail,foot,r,proof,fc):
    bars=detail["bars"]
    require(all(b["designation"]=="D19" and b["area"]==.0002865 for b in bars),"D19")
    pts=[(b["y"],b["z"]) for b in bars]
    normal=minimum_norm([(1,y,-x) for x,y in pts], [0,r["rmx"],r["rmy"]])
    forces=minimum_norm([c for x,y in pts for c in [(1,0,-y),(0,1,x)]],
                        [r["rx"],r["ry"],r["rmz"]])
    core=1
    bearing=1000*.65*.85*fc
    shear=750*min(.2*fc,3.3+.08*fc,11)
    steel=local=0
    for i,(x,y) in enumerate(pts):
        v=math.hypot(*forces[2*i:2*i+2])
        radius=max(abs(x),abs(y))
        outer=min(foot["columnWidth"]/2-radius,
                  min(math.dist((x,y),p) for j,p in enumerate(pts) if i!=j)/2)
        core=min(core,2*(radius-outer))
        ring=math.pi*(outer**2-.0191**2)
        steel=max(steel,(abs(normal[i])+v/.75)/(.65*.2865*400))
        local=max(local,v*(1/(.75*bearing)+1/shear)/ring)
    require(core>0,"core")
    compare(proof,steel=steel,local=local,compression=r["rz"]/(core**2*bearing))
    require(0<=proof["residual"]<1e-8,"six component balance")

def pressure(side,n,mx,my):
    # Corner ordinates computed from the section modulus rather than the
    # program's gradients. y gives +Mx, x gives -My.
    return lambda x,y:n/side**2+(mx*y-my*x)*12/side**4

def pressure_limits(side,n,p,mx,my,record):
    # Intersect all four nonnegative corner-pressure half-planes in mm.
    # The limiting radii follow from the norm of each plane's gradient.
    corners=list(itertools.product((-side/2,side/2),repeat=2))
    def ordinates(dx,dy):
        q=pressure(side,n,mx+p*dy/1000,my-p*dx/1000)
        return [q(x,y) for x,y in corners]
    gradients=[]
    for q,x,y in zip(ordinates(0,0),ordinates(1000,0),ordinates(0,1000)):
        require(q>0,"no full contact at centre")
        gradients.append((q,(x-q)/1000,(y-q)/1000))
    axis=min(q/(abs(a)+abs(b)) for q,a,b in gradients)
    radius=min(q/math.hypot(a,b) for q,a,b in gradients)
    single=min(q/max(abs(a),abs(b)) for q,a,b in gradients)
    compare(record,perAxisMm=axis,radiusMm=radius,oneAxisMm=single)
    for key,i in [("xRangeMm",1),("yRangeMm",2)]:
        lo=max(-g[0]/g[i] for g in gradients if g[i]>0)
        hi=min(-g[0]/g[i] for g in gradients if g[i]<0)
        for expected,value in zip((lo,hi),record[key],strict=True):
            close(value,expected,key)
            close(min(ordinates(value,0) if i==1 else ordinates(0,value)),0,key)
    def worst(t):
        return min(min(ordinates(x,y)) for x,y in itertools.product((-t,t),repeat=2))
    close(worst(axis),0,"simultaneous offset limit")
    require(worst(axis-.0001)>0>worst(axis+.0001),"wrong contact transition")
    return axis

def punch(f,r,q,weight,mx,my,record,fc):
    h=f["thickness"]
    db=.0127
    d=h-f["cover"]-db
    b=d+f["columnWidth"]
    strip=b+2*h
    k=f["reinforcement"]["bottomB"]["spacing"]
    start=f["cover"]+db/2-f["B"]/2
    count=sum(abs(start+i*k)<=strip/2+1e-10 for i in range(100) if start+i*k<=-start+1e-10)
    rho=count*.0001267/strip*(1/(d+db/2)+1/(d-db/2))/2
    eta=max(.005,rho)/fc
    cu=25*math.sqrt(eta)-300*eta
    ft=.2*math.sqrt(fc)
    v=ft*math.sqrt(1+2*fc/(3*ft))*cu*(.3/d)**.25*min(1.25,4/math.sqrt(4*b/d))
    limit=.75e3*min(v,.58*fc*cu,.63*math.sqrt(fc),.25*fc)
    # Tensor-product Gauss integration recovers the net force, weight,
    # and the two moments at the critical perimeter.
    V=r["rz"]
    half=b/2
    pts=[-half/math.sqrt(3),half/math.sqrt(3)]
    for x,y in itertools.product(pts,repeat=2):
        df=(q(x,y)-weight)*half**2
        V-=df
        mx-=df*y
        my+=df*x
    direct=V/(4*b*d)
    slope=(limit-direct)/half
    ms=mt=0
    for face in [-half,half]:
        for t in pts:
            ms+=slope*face**2*half*d
            mt+=slope*t**2*half*d
    I=sum((face**2+t**2)*half*d for face in [-half,half] for t in pts)
    stress=max(abs(direct+(x*my+y*mx)/I) for x,y in itertools.product([-half,half],repeat=2))
    compare(record,V=V,Mx=mx,My=my,direct=direct,MS=ms,MT=mt,
            interaction=(abs(mx)+abs(my))/(ms+mt),shearRatio=stress/limit)
    compare(record,ratio=max(stress/limit,(h+.3)/(f["B"]/2-half-f["cover"])))

def boundary_shear(f,r,n,mx,my,weight,fc,bounds):
    # Eight corner cases per support. Integrate shifted pressure over both
    # one-way cuts and the critical square using coordinates at the column.
    side,c=f["B"],f["columnWidth"]
    w=side/2
    ft=.2*math.sqrt(fc)
    cu=25*math.sqrt(.005/fc)-300*.005/fc
    for x,y,dt in itertools.product([-.01,.01],[-.01,.01],[-.013,.013]):
        q=pressure(side,n,mx+y*r["rz"],my-x*r["rz"])
        d=f["thickness"]-f["cover"]-.0127+dt
        a=(c+d)/2
        pts=[-a/math.sqrt(3),a/math.sqrt(3)]
        v,ax,ay=r["rz"],mx,my
        for u,t in itertools.product(pts,repeat=2):
            df=(q(x+u,y+t)-weight)*a*a
            v-=df
            ax-=df*t
            ay+=df*u
        nominal=math.sqrt(ft*(ft+2*fc/3))*cu*(.3/d)**.25*min(1.25,4/math.sqrt(8*a/d))
        cap=750*min(nominal,.58*fc*cu,.63*math.sqrt(fc),.25*fc)
        stress=abs(v)/(8*a*d)+3*(abs(ax)+abs(ay))/(16*a*a*d)
        require(stress/cap<=bounds["punching"]+1e-10,"punching envelope")
        for i,shift,depth in [(0,x,d+.00635),(1,y,d-.00635)]:
            for sign in [-1,1]:
                length=w-c/2-depth-sign*shift
                mid=sign*(w-length/2)
                net=(q(mid,0) if i==0 else q(0,mid))-weight
                ratio=abs(net)*length/(125*math.sqrt(fc)*depth)
                require(ratio<=bounds["oneWay"]+1e-10,"one-way envelope")

def verify_layers(f,detail,assembly):
    h,cover=f["thickness"],f["cover"]
    require(assembly["siteToleranceVerified"] is False and assembly["endClassificationVerified"] is False,
            "unsupported construction claim")
    count=0
    for layer in assembly["layers"]:
        face,axis=layer["face"],layer["axis"]
        bar=f["reinforcement"][face+axis]
        db=bar["diameter"]
        k=bar["spacing"]
        n=math.floor((f["B"]-2*cover-db)/k+1e-10)+1
        edge=cover+db/2
        depth=edge+(db if axis=="L" else 0)
        if face=="bottom":
            depth=h-depth
        gap=math.inf
        for col in detail["bars"]:
            transverse=col["z" if axis=="B" else "y"]
            start=transverse+f["B"]/2-edge
            offset=max(0,min(abs(start-k*i) for i in range(n))-col["diameter"]/2)
            gap=min(gap, math.hypot(offset,max(0,depth-f["columnEmbedmentLength"]))-db/2)
        count+=n*len(detail["bars"])
        compare(layer,count=n,depth=depth,minClear=gap)
    compare(assembly,crossings=count,totalCrossings=count*6)
    require(assembly["clearanceMet"] is True,"column mat clearance")

def concrete(model,f):
    mat,=[m for m in model["materials"] if m["id"]+"@"+str(m["version"])==f["materialId"]]
    fc=mat["strength"]["concrete"]["fck"] if "strength" in mat else mat["Fy"]
    require(fc in (24,36,40),"material scope")
    return fc

def geometry(model):
    details=model["designDetails"]
    supports=[n for n in model["nodes"] if n.get("support")=="fixed"]
    feet=details["foundations"]
    require(len(supports)==len(feet)==6,"six bases")
    f=feet[0]
    fc=concrete(model,f)
    B,c,h,cover,e=[f[k]*1000 for k in ["B","columnWidth","thickness","cover","columnEmbedmentLength"]]
    require((B,c,h,cover,e,fc) in {(3178,660,585,90,400,40),(3175,660,580,90,396,36)},
            "unsupported footing geometry")
    target=400*.9*19.1*.8/(2.5*math.sqrt(fc))
    place=80/3
    minimum=1e9
    crosses=0
    for a in feet:
        detail,=[d for d in details["reinforcement"] if d["memberId"]==a["columnMemberId"] and d["start"]==0]
        close(e,1000*(detail["startExtension"]-detail["endSetbackStart"]),"projection")
        for face,axis in itertools.product(["top","bottom"],["B","L"]):
            bar=a["reinforcement"][face+axis]
            db,k=1000*bar["diameter"],1000*bar["spacing"]
            count=math.floor((B-2*cover-db)/k)+1
            require((db,k,count)==((15.9,142 if fc==40 else 141.8,22) if face=="top" else (12.7,95,32)),"mat")
            z=cover+db*(1.5 if axis=="L" else .5)
            if face=="bottom":z=h-z
            for p in detail["bars"]:
                require(p["designation"]=="D19","column")
                coord=p["z" if axis=="B" else "y"]*1000
                for i in range(count):
                    dist=abs(cover+db/2+i*k-B/2-coord)
                    minimum=min(minimum,math.hypot(max(0,dist-9.55),max(0,z-e))-db/2)
                    crosses+=1
    require(crosses==10368,"crossings")
    gap=min(math.hypot(*[max(0,abs(a[k]-b[k])*1000-B) for k in ["x","y"]])
            for a,b in itertools.combinations(supports,2))
    close(gap,3400-B,"nominal plan")
    bounds=[]
    for db in [9.53,12.7,15.9,19.1]:
        ld=max(300,.9*400*.8*db/(2.5*math.sqrt(fc)))
        for end in (25,50):
            low=cover+2*db+place+target+2*end+13
            high=(B-c-cover+db-2*ld-20-2*end-13)/3
            if end==50:require(low>high,"50 mm feasible")
            bounds.append(dict(db=db,end=end,minHeight=low,maxHeight=high))
    nominal=(B-c-(h-cover-12.7))/2-cover-h-300
    return dict(designTransferAllowed=False,minimumClearMm=minimum,
                planGapMm=gap,totalCrossings=crosses,requiredColumnMm=target,
                topReserveAfterOffset=minimum-place-10,planReserveAfterOffset=gap-220,
                scenarios=[dict(end=t,extension=nominal-10-6.5-t,column=e-target-t,
                                lowerMat=h-cover-25.4-e-place-t-13) for t in [25,50]],bounds=bounds)

def inverse_placement(model,data,offsets,envelope):
    f=model["designDetails"]["foundations"][0]
    limits=data["assembly"]["limits"]
    compare(limits["trialMm"],position=10,depth=13,barEnd=25)
    contact=limits["contact"]
    governing=min(offsets.values())
    compare(contact,limitMm=governing,reserveMm=governing-10,tieToleranceMm=1e-6)
    close(offsets[contact["comboId"],contact["entityId"]],governing,"governing contact")
    ties={(r["comboId"],r["entityId"]) for r in contact["ties"]}
    require(ties=={k for k,v in offsets.items() if v-governing<=1e-6},"contact ties")
    B,h,e=[f[k]*1000 for k in ("B","thickness","columnEmbedmentLength")]
    top_ld=.9*400*.8*15.9*1.3/(2.5*math.sqrt(concrete(model,f)))
    def margins(position,depth,bar):
        d_max=h-90-12.7+depth
        projection=(B-660)/2-position
        return dict(contact=governing-position,plan=envelope["planGapMm"]-200-2*position,
                    topCrossing=envelope["minimumClearMm"]-80/3-position,cover=90-75-depth,
                    columnDevelopment=e-bar-envelope["requiredColumnMm"],
                    bottomCrossing=h-90-25.4-e-depth-bar-80/3,
                    matDevelopment=projection-90-bar-top_ld,
                    punchingExtension=projection-90-bar-d_max/2-h-300)
    trial=(10,13,25)
    baseline=margins(*trial)
    for i,name in enumerate(("position","depth","barEnd")):
        # Find each zero by sign change, independent of the inverse formula.
        def at(x):
            args=list(trial)
            args[i]=x
            return margins(*args)
        extreme=at(4000)
        values={}
        for k,v in baseline.items():
            if extreme[k]==v:
                continue
            require(v>0>extreme[k],"placement root")
            lo,hi=0,4000
            for _ in range(50):
                mid=(lo+hi)/2
                if at(mid)[k]>0:
                    lo=mid
                else:
                    hi=mid
            values[k]=(lo+hi)/2
        key=min(values,key=values.get)
        check=limits[name]
        require(check["governing"]==key and values.keys()==check["limitsMm"].keys(),name)
        compare(check["limitsMm"],**values)
        compare(check,limitMm=values[key],reserveMm=values[key]-trial[i])
    compare(data["summary"],contactLimitMm=governing,positionLimitMm=limits["position"]["limitMm"],
            endLimitMm=limits["barEnd"]["limitMm"],depthLimitMm=limits["depth"]["limitMm"])
    return {k:limits[k]["limitMm"] for k in ("contact","position","barEnd","depth")}

def audit(model,run,data):
    need_hash=run["sourceHash"]
    require(need_hash==data["sourceHash"] and run["designTransferAllowed"] is False and
            data["designTransferAllowed"] is False and data["methodReviewRequired"] is True and
            data["siteFitVerified"] is False and data["overturningFactorVerified"] is False,"run")
    require(data["assembly"]["fullContactAtOffset"] is True and
            data["assembly"]["exposureVerified"] is False,"placement assumptions")
    envelope=geometry(model)
    close(data["assembly"]["minClear"]*1000,envelope["minimumClearMm"],"minimum clearance")
    close(data["strengthEvidence"]["transfer"]["below"]*1000,envelope["requiredColumnMm"],"development")
    for a,b in zip(data["assembly"]["scenarios"],envelope["scenarios"],strict=True):
        compare(a,endMm=b["end"])
        compare(a["marginsMm"],punchingExtension=b["extension"],columnDevelopment=b["column"],
                bottomCrossing=b["lowerMat"],topCrossing=envelope["topReserveAfterOffset"],
                plan=envelope["planReserveAfterOffset"])
        require(sorted(a["negativeMargins"])==sorted(k for k,v in a["marginsMm"].items() if v<0),
                "negative margins")
        require(bool(a["negativeMargins"])==(a["endMm"]==50),"bar-end tolerance class")
    details=model["designDetails"]
    ground,=details["ground"]
    require(ground["basisStatus"]=="assumed" and ground["settlementLayers"]==["2:25000:1","4:45000:1"],"site")
    feet=details["foundations"]
    for f in feet:
        detail,=[d for d in details["reinforcement"] if d["memberId"]==f["columnMemberId"] and d["start"]==0]
        verify_layers(f,detail,data["assembly"])
    coords={n["id"]:(n["x"],n["y"]) for n in model["nodes"] if n.get("support")=="fixed"}
    combos=model["loadCombinations"]
    cases={(z["id"],x["node"]):x for z in run["responses"] for x in z["reactions"]}
    records={(o["comboId"],o["entityId"]):o for o in data["rows"]}
    require(len(coords)==len(feet)==6 and len(combos)==len(run["responses"])==21 and
            len(records)==len(data["rows"])==len(cases)==126,"scope")
    require(len(data["widths"])==9 and len({w["sideMm"] for w in data["widths"]})==9,"width coverage")
    signs=list(itertools.product([-1,1], repeat=2))
    qmin=math.inf
    strength=services=0
    tests=[]
    offsets={}
    for combo in combos:
        settlement={}
        outputs={}
        cid=combo["id"]
        for f in feet:
            node=f["nodeId"]
            row=records[cid,"foundation:"+node]
            r=cases[cid,node]
            B=f["B"]
            weight=2.4*9.80665*f["thickness"]*combo["factors"]["D"]
            n=r["rz"]+weight*B**2
            mx=r["rmx"]-r["ry"]*f["thickness"]
            my=r["rmy"]+r["rx"]*f["thickness"]
            q=pressure(B,n,mx,my)
            corners=[q(x*B/2,y*B/2) for x,y in signs]
            edges=[n*B/2+t*m for t in [-1,1] for m in [mx,my]]
            compare(row,N=n,mx=mx,my=my,qMin=min(corners),qMax=max(corners),edgeMoment=min(edges))
            offsets[cid,row["entityId"]]=pressure_limits(B,n,r["rz"],mx,my,row["contactLimit"])
            qmin=min(qmin,min(corners))
            require(row["aggregate"]=="NOT_CHECKED","aggregate status")
            tests.append((r["rz"],mx,my,weight))
            if combo["type"]=="strength":
                strength+=1
                detail,=[d for d in details["reinforcement"] if d["memberId"]==f["columnMemberId"] and d["start"]==0]
                fc=concrete(model,f)
                transfer(detail,f,r,row["transfer"],fc)
                punch(f,r,q,weight,mx,my,row["punching"],fc)
                if data["assembly"]["fullContactAtOffset"]:
                    boundary_shear(f,r,n,mx,my,weight,fc,row["shearBounds"])
            else:
                require(combo["type"]=="service" and
                        {"foundation-ground-review","foundation-settlement",
                         "foundation-differential-settlement"}.issubset(row["missing"]),"missing site review")
                services+=1
                settlement[node]=max(corners)*(2/25000+4/45000)
                outputs[node]=row["service"]
                compare(outputs[node],bearing=max(corners)/ground["allowableBearing"],settlement=settlement[node])
        for node,s in settlement.items():
            use=max(abs(s-so)/min(.015,.002*math.dist(coords[node],coords[other]))
                    for other,so in settlement.items() if other!=node)
            compare(outputs[node],differentialRatio=use)
    require(strength==108 and services==18,"purpose")
    elevations={n["id"]:n["z"] for n in model["nodes"]}
    moments=data["storyOverturning"]
    require(moments["seismicTau"]==1 and len(moments["results"])==16,"seismic scope")
    for case in moments["results"]:
        combo,=[c for c in combos if c["id"]==case["comboId"]]
        floor_shear=moment=0
        bounds=[s["baseZ"] for s in model["stories"]]+[model["stories"][-1]["topZ"]]
        for i in [2,1,0]:
            floor_shear+=sum(p["P"]*combo["factors"].get(p["case"],0)*(1 if p["dir"][0]=="+" else -1)
                             for p in model["loads"] if p["dir"][-1]==case["axis"]
                             and math.isclose(elevations[p["node"]],bounds[i+1]))
            moment+=floor_shear*(bounds[i+1]-bounds[i])
            close(moment,case["moments"][i],"story overturning")
        compare(case,shear=floor_shear)
        if "screen" in run:
            close(case["recovered"],case["gravity"]+moment,"first order moment")
    for w in data["widths"]:
        B=w["sideMm"]/1000
        def shifted(t):
            return min(pressure(B,n+g*B**2,mx+t*n*y,my-t*n*x)(B*i/2,B*j/2)
                       for n,mx,my,g in tests for x,y in signs for i,j in signs)
        compare(w,qMin=shifted(0),qMinAt10mm=shifted(.01),qMinAt15mm=shifted(.015))
    compare(data["summary"],strength=strength,service=services,externalGround=54,
            aggregatePending=126,sourceFailures=0,minPressure=qmin)
    require(data["assembly"]["qMinAtOffset"]>0,"loss of full bearing at 10 mm")
    actual,=[w for w in data["widths"] if w["isInput"]]
    compare(actual,sideMm=feet[0]["B"]*1000,qMin=qmin,qMinAt10mm=data["assembly"]["qMinAtOffset"])
    limits=inverse_placement(model,data,offsets,envelope)
    return dict(strength=strength,service=services,storyMoments=48,
                inverseContactTests=len(offsets),limitsMm=limits,
                shearPerturbations=strength*8 if data["assembly"]["fullContactAtOffset"] else 0,
                offsetCorners=len(tests)*16*3*len(data["widths"]),
                minPressure=qmin,groundOpen=54,designTransferAllowed=False)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("book",type=Path,help="detail-book.json")
    parser.add_argument("review",type=Path,help="detail-review.json")
    args=parser.parse_args()
    reader=runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
    detail=json.loads(args.review.read_bytes(),object_pairs_hook=reader["unique"])
    require("scope" not in detail and detail["disposition"]=="REVIEW_REQUIRED" and
            detail["engineeringQualification"]=="NOT_ESTABLISHED" and
            len(detail["digest"])==64,"review scope")
    require(detail["version"]=="rc34-kds-candidate-v1" and
            detail["sourceHash"]==detail["direct"]["sourceHash"]==detail["linear"]["sourceHash"] and
            detail["designTransferAllowed"] is False and detail["selected"] is False,"review identity")
    model=reader["book_model"](args.book,detail,detail["version"])
    for response in detail["direct"]["responses"]:
        raw=detail["physical"][response["id"]]
        require(raw["combo"]["id"]==response["id"] and raw["method"]=="direct","combination")
        for r in response["reactions"]:
            compare(raw["reactions"][r["node"]],**{k:r[k] for k in ("rx","ry","rz","rmx","rmy","rmz")})
    direct=audit(model,detail["direct"],detail["base"])
    linear=audit(model,detail["linear"],detail["linearBase"])
    print(json.dumps(dict(direct=direct,linear=linear,geometry=geometry(model)),allow_nan=False))

if __name__=="__main__":
    main()
