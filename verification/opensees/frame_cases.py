"""Translate the archived frame inputs into OpenSees domains (kN, m, s)."""
import json
import math
from pathlib import Path
import openseespy.opensees as ops


def domain(m, case):
    ops.wipe()
    ops.model("basic", "-ndm", 3, "-ndf", 6)
    nodes = {n["id"]:n for n in m["nodes"]}
    tags = {}
    for tag, (name, n) in enumerate(nodes.items(), 1):
        tags[name] = tag
        ops.node(tag, n["x"], n["y"], n["z"])
        fix = n.get("fix", [n.get("support") == "fixed"]*6)
        if any(fix):
            ops.fix(tag, *map(int, fix))
        if any(n.get("mass", [])):
            ops.mass(tag, *n["mass"])
    mats = {a["id"]:a for a in m["materials"]}
    secs = {a["id"]:a for a in m["sections"]}
    elements = {}
    for tag,b in enumerate(m["members"], 1):
        a, z = b["n1"], b["n2"]
        s, mat = secs[b["secId"]], mats[b["matId"]]
        e, g = mat["E"]*1000, mat["G"]*1000
        elements[b["id"]] = tag
        if b["type"] == "truss":
            ops.uniaxialMaterial("Elastic", tag, e)
            ops.element("Truss", tag, tags[a], tags[z], s["A"], tag)
            continue
        # Align local y with global vertical for horizontal members (strong Iz).
        vertical = all(abs(nodes[a][v]-nodes[z][v]) < 1e-10 for v in ["x","y"])
        dx,dy = nodes[z]["x"]-nodes[a]["x"], nodes[z]["y"]-nodes[a]["y"]
        normal = (0,1,0) if vertical else (dy,-dx,0)
        ops.geomTransf("Linear", tag, *normal)
        if b.get("shearDeformation"):
            ops.element("ElasticTimoshenkoBeam", tag,tags[a],tags[z],e,g,s["A"],s["J"],
                        s["Iy"],s["Iz"],s["Ay"],s["Az"],tag)
        else:
            ops.element("elasticBeamColumn",tag,tags[a],tags[z],s["A"],e,g,s["J"],s["Iy"],s["Iz"],tag)
    masters = []
    for level, diaphragm in enumerate(m["diaphragms"],1):
        slaves = diaphragm["nodeIds"]
        if case == "SR2b":
            master = len(nodes)+level
            ops.node(master,10.16,10.16,nodes[slaves[0]]["z"])
            ops.fix(master,0,0,1,1,1,0)
        else:
            master = tags["CM"+str(level)]
            slaves = [name for name in slaves if tags[name]!=master]
        ops.rigidDiaphragm(3,master,*[tags[name] for name in slaves])
        masters.append(master)
    ops.constraints("Transformation")
    ops.numberer("RCM")
    ops.system("UmfPack")
    return nodes,tags,elements,masters


def combine(values, eigenvalues, damping):
    cqc = nrc = 0
    for i,x in enumerate(values):
        for j,y in enumerate(values):
            b = math.sqrt(eigenvalues[j]/eigenvalues[i])
            rho = 8*damping**2*(1+b)*b**1.5 / ((1-b*b)**2+4*damping**2*b*(1+b)**2)
            cqc += rho*x*y
            if max(b,1/b) <= 1.1:
                nrc += abs(x*y)
    return math.hypot(*values), math.sqrt(max(0,cqc)), sum(map(abs,values)), math.sqrt(nrc)


def spectrum(t, periods, ordinates):
    for i,p in enumerate(periods):
        if t <= p:
            if i == 0:
                return ordinates[0]
            ratio=(t-periods[i-1])/(p-periods[i-1])
            return ordinates[i-1]+ratio*(ordinates[i]-ordinates[i-1])
    return ordinates[-1]


def modal(m, case):
    nodes,tags,elements,masters = domain(m,case)
    count = {"SM6":8,"SR1":2,"SR2":4,"SR2b":2}[case]
    # Dense generalized eigenanalysis also resolves all finite mass modes of SR1.
    eigenvalues = ops.eigen("-fullGenLapack",count)
    if any(not math.isfinite(v) or v<=0 for v in eigenvalues):
        raise ValueError("Invalid eigenvalue for "+case)
    if case=="SM6":
        return eigenvalues
    periods=[2*math.pi/math.sqrt(v) for v in eigenvalues]
    modes=[]
    for mode,(period,lam) in enumerate(zip(periods,eigenvalues),1):
        shapes = {key:ops.nodeEigenvector(tag,mode) for key,tag in tags.items()}
        masses = {key:n["mass"] for key,n in nodes.items() if any(n.get("mass",[]))}
        gamma = sum(m[0]*shapes[k][0] for k,m in masses.items())/sum(
            sum(m[j]*shapes[k][j]**2 for j in range(6)) for k,m in masses.items())
        if case=="SR1":
            sa = spectrum(period,[0,.03,.125,.5868,.66,1.562,4.12,10],
                          [.5,.5,1.355,1.355,1.355,.576,.218,.037])*9.80665
            ops.reset()
            ops.timeSeries("Constant",mode)
            ops.pattern("Plain",mode,mode)
            for k,mass in masses.items():
                ops.load(tags[k],mass[0]*gamma*shapes[k][0]*sa,0,0,0,0,0)
            ops.algorithm("Linear")
            ops.integrator("LoadControl",1)
            ops.analysis("Static")
            if ops.analyze(1) != 0:
                raise RuntimeError("SR1 modal load solve failed")
            modes.append([ops.nodeDisp(tags[k],1)*1000 for k in ["1-0","2-0"]]
                         + [ops.eleResponse(elements[k],"globalForce")[4] for k in ["C10","C20","B11","B21"]])
            ops.remove("loadPattern",mode)
        elif case=="SR2":
            modes.append([gamma*.4*9.80665/lam*shapes["CM2"][0]*1000])
        else:
            sa=spectrum(period,[.320640,.326887],[.794273,.810009])*9.80665
            factor=gamma*sa/lam
            roof=ops.nodeEigenvector(masters[-1],mode)
            values=[roof[0]*factor*1000,roof[1]*factor*1000,roof[5]*factor]
            for key in ["E1-0-0-0","E1-0-1-0","E1-0-0-1"]:
                b=next(b for b in m["members"] if b["id"]==key)
                a,z=b["n1"],b["n2"]
                vec=[nodes[z][d]-nodes[a][d] for d in ["x","y","z"]]
                strain=sum(v*(shapes[z][j]-shapes[a][j]) for j,v in enumerate(vec))/sum(v*v for v in vec)
                values.append(m["materials"][0]["E"]*1000*m["sections"][0]["A"]*strain*factor)
            modes.append(values)
    if case=="SR1":
        return periods+[math.hypot(*v) for v in zip(*modes)]
    if case=="SR2":
        return periods+list(combine([x[0] for x in modes],eigenvalues,.04))
    values=[1/p for p in periods]
    for v in zip(*modes):
        srss,cqc,absolute,_=combine(v,eigenvalues,.05)
        values.extend([cqc,srss,absolute])
    return values


def portal(m):
    _,tags,elements,_=domain(m,"SB9")
    ops.timeSeries("Linear",1)
    ops.pattern("Plain",1,1)
    for load in m["loads"]:
        assert load["type"]=="udl" and load["dir"]=="-z"
        ops.eleLoad("-ele",elements[load["member"]],"-type","-beamUniform",-load["w"],0)
    ops.algorithm("Linear")
    ops.integrator("LoadControl",1)
    ops.analysis("Static")
    if ops.analyze(1) != 0:
        raise RuntimeError("SB9 static solve failed")
    return 1000*ops.nodeDisp(tags["T4"],3)


def frame_result(case):
    path=Path(__file__).resolve().parent/"models"/(case+".json")
    models=json.loads(path.read_text("utf8"))
    if case=="SB9":
        return [portal(model) for model in models]
    return modal(models[0],case)
