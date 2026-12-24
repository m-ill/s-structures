"""Independent arithmetic replay for the public S40 or C675 footing grid, from repository root.

python -B tools/elastic/rc34-grid/audit.py FIT OFF RUN [--reference DETAIL]
                                         [--expect SUMMARY.json] [--save NEW.json]
No frame solves. The compact summary carries no raw reactions or site values.
"""
from pathlib import Path
from hashlib import sha256
from math import ceil, floor, sqrt, fsum, isfinite
import argparse
import json
import runpy

slide=runpy.run_path("tools/elastic/rc34-slide.py")
engine,book=slide["loads"],slide["book"]
layout=runpy.run_path(str(Path(__file__).with_name("layout.py")))
need,index=book["need"],engine["index"]
grid,development=layout["grid"],layout["development"]
SOURCE="8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358"
BASE="eb0e05a4ed9e8167789289c35126eb77fcb6f0c71b7393acca255e00d977ccca"
CASES={"base":[4240,3178,585],"d00":[4244,3176,583],"dnn":[4242,3174,583],
       "dnp":[4242,3178,583],"dpn":[4246,3174,583],"dpp":[4246,3178,583]}
CHECKS=["anchorage","distribution","depth","spacing","column-transfer","punching",
        "flexure","one-way-shear","reinforcement","overturning"]
C675="9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3"
DIMS675={"d00":[4244,3177,580],"dnn":[4242,3175,580],"dnp":[4242,3179,580],
         "dpn":[4246,3175,580],"dpp":[4246,3179,580]}
AX=engine["AXES"]
POS=engine["POSITIONS"]
# Layout-probe identifiers, not force results or design approvals.
LAYOUT675={
    "d00":"f9981f314ff3732b5f14084fbc37c974fa8ce2da36f281cd3bd0d412a917199f",
    "dnn":"935327a9e1fe7dee7c75d632b483b82c76faadb744b37d7f22b9b50cb385862f",
    "dnp":"6c6383bdb2665273c6c7956c2a38b3054093ea4b8e19915fdf2f43c826b44afe",
    "dpn":"85f024f22062237f57ab481ae560e56913a34518ed21dfd5ddb4d8a5d946df42",
    "dpp":"ccc75252e66f0d975cdb6cefa90e9828d46e5a6ae010098aecbd83a407b41968",
}


def read(path,verified=False):
    data=path.read_bytes()
    if verified:
        raw=json.loads(data,parse_float=book["Literal"],object_pairs_hook=book["unique"])
        digest=raw.pop("digest")
        checksum=lambda x:sha256(book["canonical"](x).encode()).hexdigest()
        need(checksum(raw)==digest,"changed raw output "+path.name)
        if "bases" in raw:
            need(checksum(raw["bases"])==raw["optionHash"] and raw["selected"] is False,"option id")
        need(raw["sourceHash"]==SOURCE and raw["designTransferAllowed"] is raw["soilApproved"] is False,
             "study status")
    return json.loads(data,object_pairs_hook=book["unique"])


def diff(x,y):
    return max(abs(a-b) for a,b in zip(x,y,strict=True))


def forces(model,direct,linear,offsets,feet):
    nodes=set(feet)
    load=lambda c:engine["reactions"](c,nodes)
    refs=index(linear["responses"]+linear["extra"],"id")
    need(all(r["mesh"]["converged"] and r["profileHash"]==refs["D-ONLY"]["profileHash"]
             for r in refs.values()),"linear analysis profile")
    cases=index(model["loadCombinations"],"id")
    N={(mode,r["id"],0):load(r) for mode,result in (("direct",direct),("linear",linear))
       for r in result["responses"]}
    need(len(cases)==21 and len(N)==42,"nominal solutions")
    for r in offsets["rows"]:
        for mode in ("direct","linear"):
            key=mode+"Eccentric",r["comboId"],r["offset"]
            need(key not in N and abs(r["offset"])==.05,"shifted key")
            N[key]=load(r[mode])
    need(len(N)==74,"offset solutions")
    d,dl,g=[load(refs[k]) for k in engine["SERVICE"]]
    sub=lambda x,y,k=1:{node:[a-k*b for a,b in zip(x[node],y[node],strict=True)] for node in nodes}
    basis={("D",0):d,("L",0):sub(dl,d),("S",0):sub(g,dl)}
    for k in engine["LATERAL"]:
        need(refs[k]["factors"]=={k:1},"unfactored lateral pattern")
        basis[k,0]=load(refs[k])
    err=0.
    for r in offsets["rows"]:
        if not r["comboId"].startswith("MIN-"):
            continue
        key=r["pattern"],r["offset"]
        mini=r["comboId"]
        maxi="MAX-"+mini[4:]
        need(cases[mini]["factors"]=={"D":.9,key[0]:1} and
             cases[maxi]["factors"]=={"D":1.2,"L":1,key[0]:1},"earthquake factors")
        one=sub(N["linearEccentric",mini,key[1]],d,.9)
        two=sub(sub(N["linearEccentric",maxi,key[1]],dl),d,.2)
        err=max(err,max(diff(one[n],two[n]) for n in nodes))
        basis[key]=one
    need(len(basis)==19,"basis coverage")
    total=lambda terms,t,n:[fsum(c*basis[k,t if k.startswith("E") else 0][n][i]
                                      for k,c in terms.items()) for i in range(6)]
    for k,c in cases.items():
        err=max(err,max(diff(total(c["factors"],0,n),N["linear",k,0][n]) for n in nodes))
    for (k,t),values in basis.items():
        arm=t*(7.2 if k.startswith("EX") else 5)
        err=max(err,engine["equilibrium"](model,k,values,arm)[1])
    need(err<1e-7,"linear reconstruction and force equilibrium")
    service={}
    for eq,k,t,terms in engine["combinations"]():
        label={0:"0",-.05:"N5",.05:"P5"}[t]
        c=f"ASD-{eq}-{k or 'G'}-{label}"
        for n in sorted(nodes):
            service[c,n]=eq,k,t,terms["D"],total(terms,t,n)
    need(len(service)==312,"ASD range")
    return N,service,cases


def original_checks(stage):
    review=stage["footingReview"]
    need(review["designTransferAllowed"] is False,"original review")
    keys=set()
    for r in review["rows"]:
        for q in r["checks"]:
            if q["status"]=="NOT_CHECKED":
                keys.add((r["entityId"],r["comboId"],q["checkId"]))
    counts=lambda k:sum(kind==k for _,_,kind in keys)
    pending=sum(counts(k) for k in ("foundation-ground-review","foundation-settlement",
                                     "foundation-differential-settlement"))
    if SOURCE!=C675:
        need(review["status"]=="PENDING_REVIEW" and len(keys)==180 and
             counts("foundation-code-compliance")==126 and pending==54,"original S40 scope")
    return dict(status=review["status"],pending=len(keys),ground=pending,
                aggregate=counts("foundation-code-compliance"),
                failed=sum(q["status"]=="NG" for r in review["rows"] for q in r["checks"]))


def scoped_pressure(bases,scopes,N,cases,used):
    fs=index(bases,"nodeId")
    seen=set()
    values=[]
    for q in scopes:
        n,c=q["node"],q["caseId"]
        need((n,c) not in seen and q["scope"] not in used and cases[c]["type"]=="service","scope reuse")
        used.add(q["scope"])
        seen.add((n,c))
        f=fs[n]
        B,L,h=f["B"],f["L"],f["thickness"]
        hx,hy,p,mx,my,_=N["direct",c,0][n]
        F=p+B*L*h*2.4*9.80665*cases[c]["factors"]["D"]
        field=engine["contact"](B,L,F,mx-h*hy,my+h*hx)[0]
        pair=field["qMinKPa"],field["qMaxKPa"]
        need(diff([F,*pair],[q["N"],q["pressureMin"],q["pressureMax"]])<1e-7,"original pressure")
        values.extend(pair)
    need(len(seen)==18,"original service exposure")
    return [min(values),max(values)]


def pressure(f,service,reference=None):
    B,L,h=f["B"],f["L"],f["thickness"]
    refs={slide["key"](r):r for r in reference} if reference else {}
    rows=[]
    fields={}
    for (c,n),(eq,k,t,D,v) in service.items():
        w=h*B*L*2.4*9.80665*D
        for dx,dy in POS:
            r=engine["evaluate"](B,L,h,v,w,dx,dy)
            r.update(equation=eq,pattern=k,offset=t,node=n,comboId=c)
            if reference:
                z=refs.pop(slide["key"](r))
                need(max(abs(z[j]-r[j]) for j in ("N","Mx","My","Mz"))<1e-7,"concurrent base moments")
                r.update(slide["evaluate"](B,L,w,r,z))
                fields[c,n,dx,dy]=r["qMin"],r["qMax"]
            rows.append(r)
    need(not refs and len(rows)==1560,"pressure cases")
    if not reference:
        return dict(partial=sum(r["partial"] for r in rows),trialMin=min(r["trialMinKPa"] for r in rows),
                    peak=max(r["qMaxKPa"] for r in rows))
    for m in (16,48,128):
        threshold=max(r["muLower"] for r in rows)
        for r in rows:
            if r["muUpper"]>=threshold-1e-12:
                r.update(slide["bound"](B,L,*(r[k] for k in ("N","ex","ey","Hx","Hy","T")),m))
    env=slide["envelope"](rows)
    limits=engine["plan_bounds"](rows,B,L)
    lower=floor(1e6*env["muLower"][0])/1e6
    upper=ceil(1e6*env["muUpper"][0])/1e6
    return dict(count=1560,partial=0,minKPa=env["qMin"],maxKPa=env["qMax"],muBounds=[lower,upper],
                affineOverOne=env["appOverOne"],zeroPressureWidthMm=limits["minimumWidthM"]*1000,
                zeroPressureShiftMm=limits["fullContactPerAxisMm"]),fields

def strength(record,N,cases):
    f=record["bases"][0]
    B,L,h=(f[k] for k in ("B","L","thickness"))
    need(f["punchingMomentMethod"]=="conservative-perimeter-shear" and
         f["punchingPerimeterScope"]=="interior-solid-no-openings","perimeter method")
    A=B*L
    cover=f["cover"]
    column=f["columnWidth"]
    need(column==f["columnDepth"]==(.675 if SOURCE==C675 else .66) and
         cover==(.089 if SOURCE==C675 else .09),"section scope")
    cache={}
    def section(dx,dy,delta):
        key=(dx,dy,delta)
        if key in cache:
            return cache[key]
        d=h-cover-.0127+delta/1000
        s=column+d
        half=500*s+1000*h
        need(half+max(abs(dx),abs(dy))<500*min(B,L),"interior perimeter")
        rho=0.
        for layer,t,depth in (("bottomB",dy,1000*d+6.35),("bottomL",dx,1000*d-6.35)):
            pts=grid(f,layer,t)
            pitch=min(y-x for x,y in zip(pts,pts[1:]))
            db=1000*f["reinforcement"][layer]["diameter"]
            need(abs(db-12.7)<1e-8 and development(pitch,db)==development(pitch-5,db)==300,"bottom ld")
            count=sum(abs(x-t)<=half+1e-7 for x in pts)
            rho+=.5*count*f["reinforcement"][layer]["area"]*1e6/(2*half*depth)
        need(0<rho<.005,"effective reinforcement branch")
        # The S40 input uses 40 MPa normal concrete. All cases use the 0.005 branch.
        ft=.2*sqrt(40)
        neutral=25*sqrt(.005/40)-300*.005/40
        size=max(.75,min(1.1,(.3/d)**.25))
        shape=min(1.25,4*sqrt(d/(4*s)))
        vc=size*shape*sqrt(ft*(ft+80/3))*neutral
        resistance=750*min(vc,.58*40*neutral,.63*sqrt(40),.25*40)
        available=(L-s)*500-1000*cover-abs(dy)
        need((B-L)*500>abs(dx)-abs(dy),"short side controls")
        cache[key]=s,d,resistance,(1000*h+300)/available,(1000*h+300)/(available-25),rho
        return cache[key]
    peak=[0.]*len(CHECKS)
    pressure={}
    shear={k:0. for k in (-13,0,13)}
    error=ext=0.
    governed=0
    admissible={(*key,n,x,y) for key,forces in N.items() if cases[key[1]]["type"]=="strength"
                for n in forces for x,y in POS}
    for r in record["rows"]:
        key=tuple(r["key"])
        admissible.remove(key)
        method,c,t,node,dx,dy=key
        x,y=dx/1000,dy/1000
        hx,hy,p,mx,my,_=N[method,c,t][node]
        baseX,baseY=mx-h*hy,my+h*hx
        Mx,My=baseX+y*p,baseY-x*p
        normal=p+cases[c]["factors"]["D"]*A*h*2.4*9.80665
        shift=6*(abs(Mx)/L+abs(My)/B)
        pressure[key]=((normal-shift)/A,(normal+shift)/A)
        need(normal>shift and diff(pressure[key],(r["qmin"],r["qmax"]))<1e-7,"normal pressure")
        ratios=r["ratios"]
        need(all(0<=v<=1+1e-10 for v in ratios),"strength")
        peak=[max(a,b) for a,b in zip(peak,ratios,strict=True)]
        error=max(error,abs(ratios[1]-7*L/(3*(B+L))),abs(ratios[9]-max(2*abs(Mx)/(L*normal),2*abs(My)/(B*normal))))
        # Integrate q inside a complete square. Centred self-weight cancels in V.
        gx,gy=-12*My/(A*B*B),12*Mx/(A*L*L)
        for delta in shear:
            s,d,R,extension,shorter,rho=section(dx,dy,delta)
            V=p-(p/A+gx*x+gy*y)*s**2
            Qx=baseX-gy*s**4/12
            Qy=baseY+gx*s**4/12
            tau=abs(V)/(4*s*d)+.75*(abs(Qx)+abs(Qy))/(d*s**2)
            ratio=tau/R
            shear[delta]=max(shear[delta],ratio)
            if delta==13:
                ext=max(ext,shorter)
            if delta==0:
                error=max(error,diff(r["shear"],(V,Qx,Qy,tau,R,ratio,extension,rho)),
                          abs(ratios[5]-max(ratio,extension)))
                governed+=extension>ratio
    need(not admissible and len(pressure)==2040 and error<1e-8,"strength replay coverage")
    return dict(count=2040,checks=10,peakRatios=dict(zip(CHECKS,peak)),minKPa=min(v[0] for v in pressure.values()),
                maxKPa=max(v[1] for v in pressure.values()),governedByExtension=governed,pureShear=shear[0],
                shearMinus13=shear[-13],shearPlus13=shear[13],extension13and25=ext),pressure


def box(fields):
    # u=1/B, v=1/L. The minimum pressure c+Puv-6|Mx|uv²-6|My|u²v
    # is separately concave. The maximum pressure is separately convex.
    # Check the reciprocal-length interpolation identity on every row.
    u,v=(1000/x for x in CASES["d00"][:2])
    un,vn=(1000/x for x in CASES["dnn"][:2])
    up,vp=(1000/x for x in CASES["dpp"][:2])
    a,b=(u-up)/(un-up),(v-vp)/(vn-vp)
    w={"dnn":a*b,"dnp":a*(1-b),"dpn":(1-a)*b,"dpp":(1-a)*(1-b)}
    low,high=float("inf"),0.
    for key,(lo,hi) in fields["d00"].items():
        z={name:fields[name][key] for name in w}
        low=min(low,*(r[0] for r in z.values()))
        high=max(high,*(r[1] for r in z.values()))
        gap=lo-sum(z[k][0]*w[k] for k in w)
        opposite=sum(z[k][1]*w[k] for k in w)-hi
        half={k:(q[1]-q[0])*CASES[k][0]*CASES[k][1]/12e6 for k,q in z.items()}
        mx=(half["dnn"]-half["dnp"])/(vn-vp)
        my=(half["dnn"]-half["dpn"])/(un-up)
        expected=6*(mx*u*(vn-v)*(v-vp)+my*v*(un-u)*(u-up))
        need(min(gap,opposite)>-1e-9 and diff((gap,opposite),(expected,expected))<1e-8,"pressure interpolation")
    return dict(minKPa=low,maxKPa=high)


def compact(obj):
    if isinstance(obj,dict):
        return {k:compact(v) for k,v in obj.items()}
    if isinstance(obj,(list,tuple)):
        return [compact(v) for v in obj]
    if isinstance(obj,float):
        need(isfinite(obj),"nonfinite value")
        return round(obj,6)
    return obj


def audit(args):
    load=lambda name:read(args.run/(name+".json"),True)
    meta=load("inputs")
    paths=dict(fit=args.fit,off=args.offset,ref=args.reference)
    need(bool(args.reference)==("ref/detail-book" in meta["files"]),"reference scope")
    for key,digest in meta["files"].items():
        folder,label=key.split("/")
        need(label.replace("-","").isalnum() and folder in paths and
             sha256((paths[folder]/(label+".json")).read_bytes()).hexdigest()==digest,"source file "+key)
    single={"d00":CASES["d00"]} if SOURCE==C675 else {"base":CASES["base"]}
    need(meta["baseHash"]==BASE and meta["checks"]==CHECKS and set(map(tuple,meta["positions"]))==set(POS)
         and meta["physicalError"]<1e-7 and (meta["cases"]==CASES or meta["cases"]==single),
         "source scope")
    model=book["book_model"](args.fit/"test-book.json",meta,"rc34-column-study-v1")
    feet=index(model["designDetails"]["foundations"],"nodeId")
    supportXY={(n["x"],n["y"]) for n in model["nodes"] if n["id"] in feet}
    need(supportXY=={(x,y) for x in (0,4.6) for y in (0,3.4,6.8)}," support grid")
    direct,linear=(read(args.fit/(p+".json")) for p in ("direct","linear"))
    offsets=read(args.offset/"offsets.json")
    required={"fit/test-book","fit/direct","fit/linear","fit/physical","off/offsets"}
    required.update("off/"+q["comboId"]+"-"+q["sourceHash"] for q in offsets["rows"])
    if args.reference:
        required.update(("ref/detail-book","ref/detail-review"))
    need(set(meta["files"])==required and len(offsets["rows"])==16 and
         all(q["sourceHash"]==SOURCE and q["designTransferAllowed"] is False for q in (direct,linear,offsets)),
         "input coverage or model identity")
    mat,=[v for v in model["materials"] if v["id"]+"@"+str(v["version"])=="RC31-FC40@1"]
    need(mat["elastic"]["rho"]==2.4 and mat["strength"]["concrete"]["fck"]==40 and
         mat["propertyUnits"]["rho"]=="t/m3","footing material or density units")
    history=dict(direct=original_checks(direct),linear=original_checks(linear))
    N,service,cases=forces(model,direct,linear,offsets,feet)
    native=load("bearing")
    need(len(native["vectors"])==len(service)==312 and native["forceError"]<1e-7,"basis size")
    keys=set(service)
    for v in native["vectors"]:
        k=v["comboId"],v["node"]
        keys.remove(k)
        need(diff(service[k][-1],v["reaction"])<1e-7,"supplemental actions")
    used=set()
    square=pressure(next(iter(feet.values())),service)
    square["originalServiceKPa"]=scoped_pressure(list(feet.values()),meta["square"],N,cases,used)
    if SOURCE!=C675:
        need(square["partial"]==60,"registered square comparison")
    schema="rc34-c675-isolated-footing-grid-v1" if SOURCE==C675 else "rc34-s40-isolated-footing-grid-v1"
    result=dict(schema=schema,sourceHash=SOURCE,
                units="mm, kN, kN.m, kPa",selected=False,designTransferAllowed=False,soilApproved=False,
                methodReviewRequired=True,fabricationApproved=False,
                originalGroundPending=history["direct"]["ground"],
                originalAggregatePending=history["direct"]["aggregate"],
                square=square,options={})
    if SOURCE==C675:
        result["originalReview"]=history
        result["trialOnly"]="Experimental upper mats, 136 mm X and 136 mm inside central Y strip"
    records={k:load(k) for k in meta["cases"]}
    nominal=records.get("d00",{}).get("bases",[None])[0]
    strength_box,service_box={},{}
    for k,v in records.items():
        f=v["bases"][0]
        need(v["name"]==k and v["reactionHash"]==meta["reactionHash"] and
             set(index(v["bases"],"nodeId"))==set(feet) and
             diff([f["B"]*1000,f["L"]*1000,f["thickness"]*1000],CASES[k])<1e-8,
             "foundation identity")
        need(v["methodReviewRequired"] is True and
             all(g["columnMemberId"]==feet[g["nodeId"]]["columnMemberId"] and
                 g["reactionBasis"]=="superstructure-only" and g["reactionVerticalReference"]=="footing-top" and
                 g["reactionMomentReference"]=="column-center" and g["footingWeightCaseId"]=="D" and
                 not any(g.get(field) for field in ("uniformOverburdenPressure","uniformBuoyancyPressure",
                                                     "columnOffsetX","columnOffsetY")) for g in v["bases"]),
             "unsupported load transfer basis")
        need(k!="base" or v["optionHash"]==BASE,"baseline")
        need(len(v["mats"])==5 and {(r["dx"],r["dy"]) for r in v["mats"]}==set(POS)
             and all(set(r["layout"])=={"topB","topL","bottomB","bottomL"} for r in v["mats"]),"bar coverage")
        original=scoped_pressure(v["bases"],v["scopes"],N,cases,used)
        s,strength_box[k]=strength(v,N,cases)
        ps,service_box[k]=pressure(f,service,native["data"][k])
        detail=layout["verify_layout"](v,model,nominal if k!="base" else None)
        if SOURCE==C675:
            need(v["optionHash"]==LAYOUT675[k],"C675 preflight identifier")
        result["options"][k]=dict(size=CASES[k],optionHash=v["optionHash"],originalServiceKPa=original,
                                   strength=s,supplemental=ps,detail=detail)
    if nominal and len(records)>1:
        result["continuousPressureOnly"]=dict(strength=box(strength_box),supplemental=box(service_box))
        if SOURCE!=C675:
            result["edgeControlScreen"]=layout["screen"](model,records)
    return compact(result)


if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    for param in ("fit","offset","run","--reference","--save","--expect"):
        ap.add_argument(param,type=Path)
    args=ap.parse_args()
    if read(args.run/"inputs.json")["sourceHash"]==C675:
        SOURCE,CASES,BASE=C675,DIMS675,None
    result=audit(args)
    if args.expect:
        expected=read(args.expect)
        if len(result["options"])==1 and "base" in result["options"]:
            expected["options"]={"base":expected["options"]["base"]}
            expected.pop("continuousPressureOnly",None)
            expected.pop("edgeControlScreen",None)
        need(expected==result,"summary mismatch")
    if args.save:
        with args.save.open("x",encoding="utf8") as stream:
            json.dump(result,stream,indent=2,allow_nan=False)
            stream.write("\n")
    for name,x in result["options"].items():
        print(name,"strength",x["strength"]["count"],"supplementary",x["supplemental"]["count"],
              "qmin",x["supplemental"]["minKPa"][0],"extra clearance",x["detail"]["extraApproach"])
