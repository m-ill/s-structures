"""Independent S40 and C675 plan geometry. All bar coordinates in this module are mm."""
from itertools import product
from math import ceil, floor, sqrt, inf

def need(test,message):
    if not test:
        raise ValueError(message)


def grid(f,layer,t=0):
    B,L,C=(f[k]*1000 for k in ("B","L","cover"))
    bar=f["reinforcement"][layer]
    pitch,db=(1000*bar[k] for k in ("spacing","diameter"))
    edge=C+db/2
    if layer[-1]=="B":
        n=1+floor((L-2*edge)/pitch+1e-9)
        origin=(L-(n-1)*pitch)/2 if layer=="topB" and f.get("experimentalTopBCentre") else edge
        return [origin+i*pitch-L/2 for i in range(n)]
    low,high=t-L/2,t+L/2
    left,right=low+B/2-edge,B/2-edge-high
    nl,nr=ceil(left/pitch),ceil(right/pitch)
    mid=max(ceil(L/pitch),ceil(2*L*(nl+nr)/(B-L)-1e-9))
    positions=[x+(i+.5)*span/n for x,span,n in
               ((edge-B/2,left,nl),(low,L,mid),(high,right,nr)) for i in range(n)]
    if layer=="topL" and f.get("experimentalTopLCenterPitchMm") is not None:
        need(f["experimentalTopLCenterPitchMm"]==136 and f["columnWidth"]==.675 and
             (nl,mid,nr)==(2,24,2),"independent central pitch")
        positions[2:-2]=[t+(i-11.5)*136 for i in range(24)]
    return positions


def development(pitch,db=12.7,top=False):
    # 40 MPa normal weight, uncoated SD400, no transverse steel credit.
    confinement=min(2.5,(75+db/2)/db,pitch/(2*db))
    return max(300,.9*db*400*.8*(1.3 if top else 1)/(sqrt(40)*confinement))


def cage(model,f):
    bars,=[r["bars"] for r in model["designDetails"]["reinforcement"]
           if r["memberId"]==f["columnMemberId"] and not r["start"]]
    return bars


def assembly(f,bars,original=None,edge=False,central_pitch=None):
    """Without original, examine the rebuilt grid and the grid fixed at nominal x,y.
    Otherwise retain the original grid and cut lengths, at centre or either edge.
    """
    layout=original or f
    h=1000*f["thickness"]
    cover=1000*f["cover"]
    column=1000*f["columnWidth"]
    d=h-cover-12.7
    values={}
    def record(k,v):
        values[k]=min(values.get(k,inf),v)
    for name,count in (("topB",22),("topL",28),("bottomB",32),("bottomL",56)):
        axis=name[-1]
        cross="L" if axis=="B" else "B"
        ordinate="z" if axis=="B" else "y"
        db=1000*f["reinforcement"][name]["diameter"]
        span,width=1000*f[axis],1000*f[cross]
        dc=(width-1000*layout[cross])/2 if edge else 0
        da=(span-1000*layout[axis])/2 if edge else 0
        cut=1000*layout[axis]-2*cover
        record("endCover",(span-cut)/2-abs(da))
        for t in (-10,0,10):
            for origin in ([0] if original else {0,t}):
                pts=grid(layout,name,origin)
                if central_pitch is not None and name=="topL":
                    pts[2:-2]=[origin+(i-11.5)*central_pitch for i in range(24)]
                gaps=[y-x for x,y in zip(pts,pts[1:])]
                need(len(pts)==count and min(gaps)-db-5>=80/3 and
                     max(gaps)<=1000*f["reinforcement"][name]["spacing"]+1e-8,"bar count or spacing")
                need(count*f["reinforcement"][name]["area"]*1e6>=.002*width*h,"minimum steel")
                record("pitchClosingMargin",min(gaps)-db-5-80/3)
                if name[-1]=="L":
                    values["opened"+name]=max(values.get("opened"+name,0),max(gaps)+5)
                if name.startswith("bottom"):
                    extension=(cut-column-d-13)/2-h-abs(t)-abs(da)-25-development(min(gaps)-5)
                    record("extension"+axis,extension)
                for shift in {-dc,dc}:
                    record("sideCover",width/2-max(abs(p+shift) for p in pts)-db/2)
                    if axis=="L":
                        inside=sum(abs(p+shift-t)<=span/2-2.5 for p in pts)
                        need(inside==count*6//7 and inside/count+1e-12>=2*span/(width+span),"band")
                    if name.startswith("top"):
                        gap=min(abs(x+shift-t-1000*r[ordinate])-(db+1000*r["diameter"])/2
                                for x in pts for r in bars)
                        record(name,gap-80/3)
    values["extraApproach"]=min(values["topB"],values["topL"])-5
    values["bottom"]=h-cover-2*12.7-400-13-25-80/3
    if f["columnWidth"]==.675:
        values["verticalCover"]=cover-75-13
    values["plan"]=min(4600-1000*f["B"],3400-1000*f["L"])-200-20
    return values


def verify_layout(record,model,original):
    f=record["bases"][0]
    bars=cage(model,f)
    c675=f["columnWidth"]==.675
    if c675:
        need(f.get("experimentalTopBCentre") is True and f.get("experimentalTopLCenterPitchMm")==136 and
             f["thickness"]==.58 and f["cover"]==.089,"C675 trial definition")
        for name,dia,pitch in (("topB","D16",.136),("topL","D16",.225),
                               ("bottomB","D13",.095),("bottomL","D13",.115)):
            r=f["reinforcement"][name]
            need(r["designation"]==dia and r["spacing"]==pitch,"C675 bar inputs")
    need(f["cover"]==(.089 if c675 else .09) and f["columnWidth"]==f["columnDepth"]==(.675 if c675 else .66) and
         f["aggregateMaxSize"]==.02 and f["columnEmbedmentLength"]==.4 and
         f["materialId"]=="RC31-FC40@1" and f["barProductGrade"]=="SD400" and
         f["barCoating"]=="uncoated" and f["barDistribution"]=="kds-centered-band","geometry scope")
    for q in record["bases"]:
        need(cage(model,q)==bars,"nonidentical cage")
        if c675:
            region,=[r for r in model["designDetails"]["reinforcement"]
                     if r["memberId"]==q["columnMemberId"] and r["start"]==0]
            need(abs(region["startExtension"]-region["endSetbackStart"]-q["columnEmbedmentLength"])<1e-9,
                 "starter projection")
            need(q.get("experimentalTopBCentre") is True and q.get("experimentalTopLCenterPitchMm")==136,
                 "declared C675 center rules")
        for k in ("B","L","thickness","reinforcement","cover","columnEmbedmentLength","materialId"):
            need(q[k]==f[k],"nonuniform footing")
    for item in record["mats"]:
        for layer,coords in item["layout"].items():
            width=f["L" if layer[-1]=="B" else "B"]*1000
            points=grid(f,layer,item["dx"])
            need(max(abs(x+width/2-y) for x,y in zip(points,coords,strict=True))<1e-7,"grid coordinates")
    out=assembly(f,bars)
    if original:
        center=assembly(f,bars,original)
        edge=assembly(f,bars,original,edge=True)
        out.update(fixedCenter=center["extraApproach"],fixedEdge=edge["extraApproach"],
                   fixedEndCover=edge["endCover"],fixedExtension=edge["extensionL"])
    if c675:
        need(min(out[k] for k in ("verticalCover","plan","bottom","extraApproach","extensionL",
                                   "extensionB","fixedCenter","fixedEdge","fixedExtension"))>=0,
             "C675 trial clearance required")
        out["endCoverIf25Longer"]=out["fixedEndCover"]-25
        out["extensionLIf50Shorter"]=out["extensionL"]-25
        out["bottomIf50Longer"]=out["bottom"]-25
    return out


def screen(model,records):
    """Geometric necessity with D16 top Y, h=583, all other details held.
    Count search tests a necessary condition only. No capacity at a new pitch.
    """
    nominal=records["d00"]["bases"][0]
    bars=cage(model,nominal)
    ys=[b["y"]*1000 for b in bars]
    db=1000*nominal["reinforcement"]["topL"]["diameter"]
    need(abs(db-15.9)<1e-8 and all(abs(1000*r["diameter"]-19.1)<1e-8 for r in bars),"diameters")
    required=(db+19.1)/2+80/3+10+5+1
    # Y floor from +13 depth, 25 shorter, h + 300 development, -2 plan.
    ymin=660+480.3+13+2*(90+583+10+25+300)+2
    ymax=3400-20-200-2
    xmax=4600-20-200-2
    area=1e6*nominal["reinforcement"]["topL"]["area"]
    minbars=ceil(.002*ymin*583/area)
    first=ceil(minbars*2*ymin/(xmax+ymin))
    upper={}
    for n in range(first,101):
        # Every individual pair has an affine signed separation in Y.
        # Its maximum absolute distance is at an endpoint. Even allowing
        # each pair to choose its own endpoint cannot save a negative bound.
        upper[n]=min(max(abs((i+.5-n/2)*Y/n-y) for Y in (ymin,ymax))
                     for i in range(n) for y in ys)-required
    best=max(upper,key=upper.get)
    need(best==24 and upper[best]<0,"edge-control screen")
    # A different central pitch requires an independent layout rule.
    fixed=min(assembly(records[k]["bases"][0],bars,nominal,edge=True,central_pitch=133)["extraApproach"]
              for k in records if k!="base")
    need(fixed>0,"independent centre-pitch trial")
    return dict(minY=ymin,maxY=ymax,firstCount=first,lastCount=100,bestCount=best,
                bestPossibleUpperGap=upper[best],requiredY=24*(max(ys)+required)/2.5,
                independentPitch=133,independentFixedGap=fixed,
                independentPitchSupported=False,independentPitchStrengthChecked=False)
